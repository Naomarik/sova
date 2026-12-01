// The share listener's port for each tunnel (§mesh/tunnel, §mesh.public/where-links-open), on real sockets with
// in-process tunnels (no cloudflared program): with the share port taken by another program, Free's links run on a
// spare port, and that door stays where it is while a preview tunnel starts and while an Account Verify runs. The
// Account candidate asks for exactly the share port (its dashboard points there): taken, its Verify fails naming that
// port, never a spare one; free again, the candidate gets a second socket there while Free's door stays open, a failed
// Verify closes it, and a passed one makes it the listener, closing the spare door only then. The share port is a
// private one found at run time, never Sova's default.
import { dropScratchAgentDir, scratchAgentDir } from "../../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { connect, createServer, type Server } from "node:net";
import { join } from "node:path";
import { after, test } from "node:test";
import { Hono } from "hono";
import type { PublicLinksInfo, VerifyResult } from "../../../shared/public-links";

process.env.SOVA_QUICK_TUNNEL = "on";
for (const k of ["SOVA_SHARE_PUBLIC_URL", "SOVA_SHARE_HOST", "SOVA_SHARE_PORT"]) delete process.env[k];

const store = await import("../../public-links");
const listener = await import("../listener");
const { awaitShareLinks } = await import("../links-events");
const batonLinks = await import("../../baton-links");
const manager = await import("./manager");
const wiring = await import("./wiring");
const { writeAccountToken } = await import("./account-token");
const { mountPublicLinks } = await import("../../public-links-routes");
const { pageHeaders } = await import("../../testing/page");
const { fakeTunnels, isAccount, urlPort } = await import("./fake-tunnels.test.helper");

/** Another program on the share port: a plain socket on a port the system picks. */
const holder: Server = createServer();
await new Promise<void>((ok) => holder.listen(0, "127.0.0.1", ok));
const SHARE_PORT = (holder.address() as { port: number }).port;

const dir = join(scratchAgentDir, "sova", "tunnels");
mkdirSync(dir, { recursive: true });
const fake = fakeTunnels({ dir, base: manager.realTunnelDeps(), dashboard: `http://127.0.0.1:${SHARE_PORT}` });
manager.resetTunnelsForTest(fake.deps);

after(async () => {
  wiring.stopTunnelWiring();
  for (const kind of ["candidate", "share"] as const) await manager.stopTunnel({ kind }, "test over").catch(() => undefined);
  listener.stopShareListener();
  if (holder.listening) await new Promise<void>((ok) => holder.close(() => ok()));
  dropScratchAgentDir();
});

/** Whether something accepts connections on 127.0.0.1:<port>. */
const accepts = (port: number) =>
  new Promise<boolean>((ok) => {
    const s = connect(port, "127.0.0.1", () => {
      s.destroy();
      ok(true);
    });
    s.once("error", () => ok(false));
  });

/** The outside check: answers as the test says; while it runs, notes the listener's port and whether the
    share port accepts connections. */
let answers = true;
const during: { listener: number | null; sharePortOpen: boolean }[] = [];
const app = new Hono();
mountPublicLinks(app, {
  routed: async () => [],
  gateways: async () => [],
  verify: async () => {
    during.push({ listener: listener.shareListenerState()?.port ?? null, sharePortOpen: await accepts(SHARE_PORT) });
    return answers ? { ok: true, status: 404 } : { ok: false, error: "Couldn't connect" };
  },
});
let door = 0;
const call = async (method: string, url: string, body?: unknown) =>
  (await app.request(url, { method, headers: { "Content-Type": "application/json", ...pageHeaders() }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })).json();

test("Free on a spare port keeps it through a preview and an Account Verify; the Account candidate asks for exactly the share port, taken here", async () => {
  assert.ok(!("error" in store.patchPublicLinks({ route: "quick", gateway: { publicUrl: "https://gw.example.com", front: "caddy", sharePort: SHARE_PORT } })));
  await listener.startShareListener(process.env);
  await wiring.startTunnelWiring({ env: process.env });
  store.recordTunnelConsent();
  await awaitShareLinks(() => batonLinks.mintLink({ orgId: "o1", sessionId: "s1", n: 1, personId: "p1" }));
  const free = manager.tunnelStatus({ kind: "share" });
  door = listener.shareListenerState()?.port ?? 0;
  assert.equal(free.state, "up", "control: Free's tunnel is up");
  assert.ok(door && door !== SHARE_PORT, "control: the share port is taken, so Free runs on a spare one");
  assert.equal(urlPort(fake.starts[0]!), door, "Free's tunnel forwards to that door");

  // A preview tunnel starting while links are live lands on the same door.
  const preview = { kind: "preview", port: 5173 } as const;
  assert.equal((await manager.ensureTunnel(preview)).state, "up");
  assert.equal(urlPort(fake.starts.at(-1)!), door, "the preview forwards to Free's door");
  assert.equal(listener.shareListenerState()?.port, door, "the door didn't move for the preview");
  await manager.stopTunnel(preview, "test");

  // An Account address waits for its Verify; the share port is still taken.
  writeAccountToken(Buffer.from(JSON.stringify({ a: "acct", t: "tunnel", s: "secret-value" })).toString("base64"));
  const put = (await call("PUT", "/api/public-links", { route: "account", account: { publicUrl: "https://share.example.com" } })) as PublicLinksInfo;
  assert.equal(put.candidate?.route, "account", "control: a candidate waits");
  const failed = (await call("POST", "/api/public-links/verify")) as VerifyResult;
  assert.equal(failed.ok, false);
  assert.match(failed.error ?? "", new RegExp(`Another program is already using 127\\.0\\.0\\.1:${SHARE_PORT}\\.`), "the reason names the share port");
  assert.ok(!(failed.error ?? "").includes(String(door)), "never a spare port to point the dashboard at");
  assert.equal(fake.starts.filter(isAccount).length, 0, "no Account tunnel ran on another port");
  assert.equal(listener.shareListenerState()?.port, door, "Free's door is where it was");
  assert.deepEqual([manager.tunnelStatus({ kind: "share" }).state, manager.tunnelStatus({ kind: "share" }).origin], ["up", free.origin], "Free's links keep opening");
  assert.equal(fake.starts.filter((s) => !isAccount(s)).length, 2, "Free's tunnel never restarted");
});

test("the share port free again while Free runs on its spare door: the candidate gets a second socket there; a failed Verify closes it, a passed one becomes the listener and the spare door closes then", async () => {
  const free = manager.tunnelStatus({ kind: "share" });
  assert.ok(door && free.state === "up", "control: the first test left Free up on its spare door");
  await new Promise<void>((ok) => holder.close(() => ok()));
  const freeStarts = () => fake.starts.filter((s) => !isAccount(s)).length;
  const startsBefore = freeStarts();

  // The address doesn't answer: the extra socket was there for the check, and is gone after it.
  answers = false;
  const failed = (await call("POST", "/api/public-links/verify")) as VerifyResult;
  assert.deepEqual([failed.ok, failed.error], [false, "Couldn't connect"]);
  assert.deepEqual(during, [{ listener: door, sharePortOpen: true }], "while checked: Free's door where it was, and the share port open beside it");
  assert.equal(fake.starts.filter(isAccount).length, 1, "the candidate's tunnel ran");
  assert.equal(await accepts(SHARE_PORT), false, "the extra socket closed with the failed Verify");
  assert.equal(listener.shareListenerState()?.port, door, "the listener is as it was");
  assert.equal(await accepts(door), true, "Free's door still open");
  assert.deepEqual([manager.tunnelStatus({ kind: "share" }).state, manager.tunnelStatus({ kind: "share" }).origin, freeStarts()], ["up", free.origin, startsBefore], "Free's links keep opening, its tunnel untouched");
  assert.equal(((await call("GET", "/api/public-links")) as PublicLinksInfo).file.route, "quick");

  // A preview runs on the spare door when Account takes over: that door stays open for it.
  const early = { kind: "preview", port: 5174 } as const;
  assert.equal((await manager.ensureTunnel(early)).state, "up");
  assert.equal(urlPort(fake.starts.at(-1)!), door, "control: the preview forwards to the spare door");
  const earlyOrigin = manager.tunnelStatus(early).origin;

  // It answers: Account takes over on the share port, and only then the spare door closes.
  answers = true;
  const passed = (await call("POST", "/api/public-links/verify")) as VerifyResult;
  assert.equal(passed.ok, true, passed.error);
  assert.deepEqual(during.at(-1), { listener: door, sharePortOpen: true }, "while checked: Free's door still where it was");
  assert.equal(((await call("GET", "/api/public-links")) as PublicLinksInfo).file.route, "account");
  const share = manager.tunnelStatus({ kind: "share" });
  assert.deepEqual([share.mode, share.state], ["account", "up"], share.reason);
  assert.equal(listener.shareListenerState()?.port, SHARE_PORT, "the listener is on the share port its dashboard names");
  assert.equal(await accepts(SHARE_PORT), true);
  assert.equal(await accepts(door), true, "the spare door stays open while a preview forwards to it");
  assert.deepEqual([manager.tunnelStatus(early).state, manager.tunnelStatus(early).origin], ["up", earlyOrigin], "the preview kept running, its address unchanged");

  // A preview started now forwards to the share port.
  const late = { kind: "preview", port: 5175 } as const;
  assert.equal((await manager.ensureTunnel(late)).state, "up");
  assert.equal(urlPort(fake.starts.at(-1)!), SHARE_PORT, "a new preview uses the listener as it is now");

  // The last preview on the spare door stops: the door closes then.
  await manager.stopTunnel(early, "test");
  await listener.shareListenerSettled();
  assert.equal(await accepts(door), false, "the spare door closed with the last preview on it");
  assert.equal(await accepts(SHARE_PORT), true, "the listener stays");
  await manager.stopTunnel(late, "test");
});
