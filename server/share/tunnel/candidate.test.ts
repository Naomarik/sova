// A new address waits for its Verify (§mesh.public/where-links-open), through the Public links routes, the tunnel
// wiring and the tunnel manager, in process: tunnels are in-memory fakes (fake-tunnels.test.helper.ts) that connect at
// once, the share listener is never bound (the tunnels' target port is a fixed number) and the outside check is
// injected. On Cloudflare Free with its tunnel up, a PUT to Account saves a candidate and links keep the Free
// address; a Verify that fails keeps everything as it is, with the reason; one that passes switches to Account. On a
// working Account, a pasted token runs only the trial tunnel until its Verify passes, and Cancel drops it.
import { dropScratchAgentDir, scratchAgentDir } from "../../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { Hono } from "hono";
import type { PublicLinksInfo, VerifyResult } from "../../../shared/public-links";

process.env.SOVA_QUICK_TUNNEL = "on";
for (const k of ["SOVA_SHARE_PUBLIC_URL", "SOVA_SHARE_HOST", "SOVA_SHARE_PORT"]) delete process.env[k];

const ACCOUNT = "https://share.example.com";
/** The port every tunnel forwards to here: only a number, nothing binds it. */
const TARGET = 48_123;

const store = await import("../../public-links");
const listener = await import("../listener");
const { awaitShareLinks } = await import("../links-events");
const batonLinks = await import("../../baton-links");
const manager = await import("./manager");
const wiring = await import("./wiring");
const { candidateTokenFile, tokenFile, writeAccountToken } = await import("./account-token");
const { mountPublicLinks } = await import("../../public-links-routes");
const { pageHeaders } = await import("../../testing/page");
const { fakeTunnels, isAccount } = await import("./fake-tunnels.test.helper");

const dir = join(scratchAgentDir, "sova", "tunnels");
mkdirSync(dir, { recursive: true });
const fake = fakeTunnels({ dir, base: manager.realTunnelDeps(), dashboard: `http://127.0.0.1:${TARGET}` });
manager.resetTunnelsForTest(fake.deps);

after(async () => {
  wiring.stopTunnelWiring();
  for (const kind of ["candidate", "share"] as const) await manager.stopTunnel({ kind }, "test over").catch(() => undefined);
  dropScratchAgentDir();
});

const SHARE = { kind: "share" } as const;
const accountStarts = () => fake.starts.filter(isAccount).length;
const isTrial = (unit: string) => unit.endsWith("-candidate");
const token = (t: string, s: string) => Buffer.from(JSON.stringify({ a: "acct", t, s })).toString("base64");

/** The outside check: whatever the test says the address answers now. While it runs, it notes the tokens
    the trial tunnel and the live one were started on. */
let answers = false;
const checked: string[] = [];
const during: { trial?: string; live?: string; liveStarts: number }[] = [];
const verify = async (url: string): Promise<VerifyResult> => {
  checked.push(url);
  const live = fake.starts.filter((s) => !isTrial(s.unit));
  during.push({ trial: fake.starts.filter((s) => isTrial(s.unit)).at(-1)?.env.TUNNEL_TOKEN, live: live.at(-1)?.env.TUNNEL_TOKEN, liveStarts: live.length });
  return answers ? { ok: true, status: 404 } : { ok: false, error: "Couldn't connect" };
};
const app = new Hono();
mountPublicLinks(app, { routed: async () => [], gateways: async () => [], verify });
const call = async (method: string, url: string, body?: unknown) =>
  (await app.request(url, { method, headers: { "Content-Type": "application/json", ...pageHeaders() }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })).json();
const pasteToken = (t: string) => app.request("/api/public-links/account-token", { method: "PUT", headers: { "Content-Type": "application/json", ...pageHeaders() }, body: JSON.stringify({ token: t }) });

test("on Free with its tunnel up, a move to Account waits for its Verify; a failed one changes nothing, a passed one switches", async () => {
  await wiring.startTunnelWiring({ env: process.env });
  // The tunnels' door is a number here: the share listener's ports are share-port.integration.test.ts's.
  manager.configureTunnels({ shareTarget: async () => TARGET });
  store.recordTunnelConsent();
  await awaitShareLinks(() => batonLinks.mintLink({ orgId: "o1", sessionId: "s1", n: 1, personId: "p1" }));
  const free = manager.tunnelStatus(SHARE).origin!;
  assert.equal(listener.shareState().publicUrl, free, "control: Free's tunnel is up and links use it");
  writeAccountToken(token("tunnel", "secret-value"));

  const put = (await call("PUT", "/api/public-links", { route: "account", account: { publicUrl: ACCOUNT } })) as PublicLinksInfo;
  assert.equal(put.file.route, "quick", "the route stays Free");
  assert.equal(put.share.publicUrl, free);
  assert.deepEqual([put.candidate?.route, put.candidate?.publicUrl], ["account", ACCOUNT]);
  assert.equal(listener.shareState().publicUrl, free, "links keep opening where they open now");

  // X doesn't answer: nothing changes, and the reason is kept for the page.
  const failed = (await call("POST", "/api/public-links/verify")) as VerifyResult;
  assert.deepEqual([failed.ok, failed.error], [false, "Couldn't connect"]);
  assert.deepEqual(checked, [ACCOUNT], "the candidate's address is what was checked");
  assert.equal(accountStarts(), 1, "its own Account tunnel ran for the check, beside Free's");
  assert.equal(listener.shareState().publicUrl, free);
  assert.equal(manager.tunnelStatus({ kind: "candidate" }).state, "stopped", "the candidate's tunnel ran only for the check");
  const after1 = (await call("GET", "/api/public-links")) as PublicLinksInfo;
  assert.equal(after1.candidate?.failure?.reason, "Couldn't connect");
  assert.equal(after1.file.route, "quick");

  // X answers: it becomes the route.
  answers = true;
  const passed = (await call("POST", "/api/public-links/verify")) as VerifyResult;
  assert.equal(passed.ok, true);
  const now = (await call("GET", "/api/public-links")) as PublicLinksInfo;
  assert.equal(now.file.route, "account");
  assert.equal(now.candidate, undefined, "no candidate left");
  assert.deepEqual([listener.shareState().publicUrl, listener.shareState().source, listener.shareState().state], [ACCOUNT, "account", "verified"]);
  assert.equal(manager.tunnelStatus(SHARE).mode, "account", "Account's tunnel took over");
});

test("on a working Account, a new token waits with its setup: the trial tunnel runs on it while the live one keeps its own token and address until Verify passes", async () => {
  assert.equal(listener.shareState().source, "account", "control: the first test left a verified Account");
  const tokenA = readFileSync(tokenFile(), "utf8");
  const liveToken = fake.starts.filter((s) => !isTrial(s.unit)).at(-1)!.env.TUNNEL_TOKEN!;
  assert.ok(liveToken && tokenA.includes(liveToken), "control: the live tunnel runs on the saved token");
  const startsBefore = accountStarts();
  const tokenB = token("tunnel-b", "other-secret");
  await pasteToken(tokenB);
  assert.equal(readFileSync(tokenFile(), "utf8"), tokenA, "the live token is untouched");
  assert.equal(accountStarts(), startsBefore, "nothing restarted");

  // A new address with it: waits.
  const moved = (await call("PUT", "/api/public-links", { route: "account", account: { publicUrl: "https://new.example.com" } })) as PublicLinksInfo;
  assert.deepEqual([moved.file.account?.publicUrl, moved.candidate?.publicUrl], [ACCOUNT, "https://new.example.com"]);
  assert.equal(listener.shareState().publicUrl, ACCOUNT);

  // The same address with the new token: waits too (a new tunnel to check), and a pass takes the token over.
  const same = (await call("PUT", "/api/public-links", { route: "account", account: { publicUrl: ACCOUNT } })) as PublicLinksInfo;
  assert.equal(same.candidate?.publicUrl, ACCOUNT, "a candidate even at the same address");
  assert.equal(readFileSync(tokenFile(), "utf8"), tokenA, "still the old token live");
  const liveStarts = fake.starts.filter((s) => !isTrial(s.unit)).length;
  answers = true;
  assert.equal(((await call("POST", "/api/public-links/verify")) as VerifyResult).ok, true);
  assert.deepEqual(during.at(-1), { trial: tokenB, live: liveToken, liveStarts }, "while checked: the trial tunnel on the pasted token, the live one on its own, not restarted");
  assert.notEqual(readFileSync(tokenFile(), "utf8"), tokenA, "the verified token is the live one now");
  assert.ok(readFileSync(tokenFile(), "utf8").includes(tokenB));
  assert.equal(fake.starts.at(-1)!.env.TUNNEL_TOKEN, tokenB, "the live tunnel restarted on it");
  assert.equal(listener.shareState().publicUrl, ACCOUNT);
  assert.equal(((await call("GET", "/api/public-links")) as PublicLinksInfo).candidate, undefined);
});

test("on a working Account, a pasted token then Cancel: the live token and tunnel are as they were", async () => {
  assert.equal(listener.shareState().source, "account", "control: a verified Account");
  const live = readFileSync(tokenFile(), "utf8");
  const startsBefore = accountStarts();
  await pasteToken(token("tunnel-c", "third-secret"));
  assert.ok(existsSync(candidateTokenFile()), "control: the pasted token waits");
  await call("PUT", "/api/public-links", { route: "account", account: { publicUrl: ACCOUNT } });
  assert.ok(((await call("GET", "/api/public-links")) as PublicLinksInfo).candidate, "control: a candidate waits");
  const cancelled = (await call("DELETE", "/api/public-links/candidate")) as PublicLinksInfo;
  assert.equal(cancelled.candidate, undefined);
  assert.equal(readFileSync(tokenFile(), "utf8"), live, "the live token file is byte-identical");
  assert.ok(!existsSync(candidateTokenFile()), "the pasted token is gone");
  assert.equal(accountStarts(), startsBefore, "the Account tunnel was never restarted");
  assert.equal(listener.shareState().publicUrl, ACCOUNT);
});
