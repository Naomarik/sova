// Run: pnpm test server/fireworks/keys.test.ts. A Fireworks key from the paste to the page: the check before the save
// (§app.provider-keys/check-before-save), then Settings' status and Check Now over the very list the models come from
// (§app.fireworks-provider/settings-group, /key-binding, /failures), wired as server/app.ts wires them. The stand-in
// Fireworks is this process's fetch; every key is fake.
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { Hono } from "hono";
import type { FireworksCheckStatus, ModelInfo, ProviderKeyRow } from "../../shared/protocol";
import { createFireworksStub, FAKE_KEY_PREFIX, model, router } from "../fireworks-stub.test.helper";

process.env.SOVA_MODELS_FETCH = "on";
delete process.env.PI_OFFLINE;
delete process.env.FIREWORKS_API_KEY;
const stub = createFireworksStub();
const realFetch = globalThis.fetch;
globalThis.fetch = stub.fetch;
after(() => {
  globalThis.fetch = realFetch;
  dropScratchAgentDir();
});
const { CHECKERS, linkFireworksReading, ProviderKeysService, takeFireworksKey } = await import("../provider-keys");
const { registerFireworksRoutes } = await import("./routes");
const { fireworksCheck, fireworksKeyChanged } = await import("../harness/pi/fireworks");
const { listModels } = await import("../models");
type KeyCheck = import("../provider-keys").KeyCheck;

const PATH = "/api/settings/models/check/fireworks";
const env: Record<string, string> = {};
const keys = linkFireworksReading(new ProviderKeysService({ takeKey: takeFireworksKey, env: () => env, signIns: async () => ({ claude: false, openai: false }), meshSharesLogins: () => false }));
const app = new Hono();
registerFireworksRoutes(app, keys);
const read = async () => (await (await app.request(PATH)).json()) as FireworksCheckStatus;
const row = async () => (await keys.info(false)).rows.find((r) => r.provider === "fireworks") as ProviderKeyRow;
const offered = async () => (await listModels()).filter((m) => m.provider === "fireworks");
const authFile = join(scratchAgentDir, "auth.json");
const saved = () => (existsSync(authFile) ? (JSON.parse(readFileSync(authFile, "utf8")) as { fireworks?: { key: string } }).fireworks?.key : undefined);
const save = async (key: string) => (await keys.set("fireworks", { key })).body as { saved: boolean; refused?: string; row: ProviderKeyRow };
/** The check a new key started, finished. */
const checked = async (): Promise<FireworksCheckStatus> => {
  if (fireworksCheck().checking()) await fireworksCheck().checkNow();
  return read();
};
const named = (s: FireworksCheckStatus, state: string) => s.models.filter((m) => m.state === state).map((m) => m.name);

beforeEach(async () => {
  for (const f of ["auth.json", "sova/fireworks-models.json", "sova/provider-keys.json"]) rmSync(join(scratchAgentDir, f), { force: true });
  await fireworksKeyChanged();
  stub.clear();
});

test("a Fireworks key is refused on a 401 alone; every other provider's list still refuses on a 403 too", async () => {
  const answer = async (provider: string, status: number, body = "{}"): Promise<KeyCheck & { to?: string[]; redirect?: string }> => {
    const to: string[] = [];
    let redirect: string | undefined;
    const request = (async (url: string, init: RequestInit) => {
      to.push(new URL(url).origin);
      redirect = init.redirect;
      return new Response(status === 204 ? null : body, { status, headers: { location: "https://elsewhere.invalid/" } });
    }) as unknown as typeof fetch;
    return { ...(await CHECKERS[provider]!("fake-key", request)), to, redirect };
  };
  for (const [status, want] of [[200, "accepted"], [403, "accepted"], [401, "refused"], [302, "unreachable"], [404, "unreachable"], [429, "unreachable"], [500, "unreachable"]] as const) {
    const got = await answer("fireworks", status, '{"data":[],"object":"list"}');
    assert.equal(got.result, want, `HTTP ${status}`);
    assert.deepEqual([got.to, got.redirect], [["https://api.fireworks.ai"], "manual"], "asked once, at Fireworks, and never sent on");
  }
  for (const provider of ["openai", "anthropic", "deepseek", "zai"]) for (const status of [401, 403]) assert.equal((await answer(provider, status)).result, "refused", `${provider}, HTTP ${status}`);
});

test("saving: a refused key writes nothing and leaves the old one; a limited or empty-listed key is saved and Connected; unreachable is saved, Not checked yet", async () => {
  const limited = await save(stub.account("limited", { lists: { openai: "forbidden", serverless: "forbidden", account: "forbidden" } }));
  assert.deepEqual([limited.saved, limited.row.status, limited.row.tab, limited.row.envName], [true, "connected", "fireworks", "FIREWORKS_API_KEY"]);
  const before = readFileSync(authFile, "utf8");
  const bad = await save(stub.account("revoked", { revoked: true }));
  assert.deepEqual([bad.saved, bad.refused, bad.row.last4, bad.row.status], [false, "Fireworks refused this key (HTTP 401).", "ited", "connected"]);
  assert.equal(readFileSync(authFile, "utf8"), before);
  assert.equal((await save(stub.account("empty", { lists: { openai: "empty" } }))).row.status, "connected");
  const down = await save(stub.account("down", { lists: { openai: "down" } }));
  assert.deepEqual([down.saved, down.row.status, down.row.lastCheck?.reason], [true, "unchecked", "Couldn't reach Fireworks: HTTP 503."]);
  await checked();
});

test("the page after a save: the key's own check, the US address, names, refusals with reasons, and the same models the picker offers", async () => {
  const s0 = await read();
  assert.deepEqual(s0, { provider: "fireworks", enabled: true, checking: false, hasKey: false, models: [] });
  assert.equal((await app.request(PATH, { method: "POST" })).status, 409, "nothing to check without a key");

  assert.equal((await save(stub.account("us", { us: true }))).saved, true);
  const first = await read();
  assert.deepEqual([first.hasKey, first.checking, first.checkedAt, first.models], [true, true, undefined, []]);
  const s = await checked();
  assert.ok(s.checkedAt && s.last?.ok && s.usOnly && !s.checking && !s.keyRefused);
  assert.ok(named(s, "usable").includes("GLM 5.3 Flash (US)") && named(s, "usable").includes("Muse Spark Open"));
  const refused = s.models.filter((m) => m.state === "refused");
  assert.ok(refused.some((m) => m.name === "Ember 1") && refused.every((m) => m.reason?.startsWith("region not allowed")));
  assert.ok(!s.models.some((m) => /Spot|Ultrafast/.test(m.name)));
  assert.ok(s.models.every((m) => m.firstSeenAt === undefined), "nothing is New at a key's first check");
  const picker = await offered();
  assert.deepEqual(new Map(picker.map((m: ModelInfo) => [m.ref, m.name])), new Map(s.models.filter((m) => m.state === "usable").map((m) => [m.ref, m.name])));
  assert.ok(picker.every((m) => (m.contextWindow ?? 0) > 0));

  // The limit is lifted: the standard versions take over, and a US version still usable is neither offered nor refused.
  stub.account("us", { verdicts: { [router("glm-5p3-us")]: "usable" } });
  const lifted = (await (await app.request(PATH, { method: "POST" })).json()) as FireworksCheckStatus;
  assert.equal(lifted.usOnly, undefined);
  assert.deepEqual(lifted.models.filter((m) => m.name.startsWith("GLM 5.3") && !/Flash|Fast/.test(m.name)).map((m) => [m.name, m.state]), [["GLM 5.3", "usable"]]);
  assert.ok(!(await offered()).some((m) => m.name === "GLM 5.3 (US)"));
});

test("another key: nothing of the old one's by the time the save answers, and the key and the line agree when Fireworks stops knowing it", async () => {
  await save(stub.account("old", {}));
  assert.ok((await checked()).models.length > 0);
  const held = stub.hold({ call: "check", key: "new" });
  await save(stub.account("new", {}));
  const during = await read();
  assert.deepEqual([during.checking, during.checkedAt, during.models, await offered()], [true, undefined, [], []]);
  held.release();
  const list = await checked();
  assert.ok(list.checkedAt);

  // A 401 at a check of the models: both screens say so, and the key's list stays.
  stub.account("new", { revoked: true });
  const failed = (await (await app.request(PATH, { method: "POST" })).json()) as FireworksCheckStatus;
  assert.deepEqual([failed.keyRefused, failed.last?.ok, failed.checkedAt, failed.models], [true, false, list.checkedAt, list.models]);
  assert.equal((await offered()).length, list.models.filter((m) => m.state === "usable").length);
  assert.deepEqual([(await row()).status, (await row()).lastCheck?.at, (await row()).lastCheck?.reason], ["refused", failed.last?.at, "Fireworks refused this key (HTTP 401)."]);
  // Checks that reach nobody, however many, leave Fireworks' last word on the key as it was.
  stub.account("new", { verdicts: { "*": "down" } });
  const refused = await row();
  for (const n of [1, 2]) {
    const down = (await (await app.request(PATH, { method: "POST" })).json()) as FireworksCheckStatus;
    assert.deepEqual([down.last?.error, down.keyRefused, await row()], ["Service unavailable", true, refused], `check ${n}`);
  }
  // Test asks about the key alone, and its newer word counts on both screens.
  stub.account("new", {});
  stub.clear();
  while (Date.now() <= failed.last!.at) await new Promise((r) => setImmediate(r));
  await keys.test("fireworks");
  assert.deepEqual(stub.requests.map((r) => r.call), ["list-openai"], "no model was asked about");
  assert.deepEqual([(await row()).status, (await read()).keyRefused], ["connected", undefined]);
  // Nor does a key that took over take that word with it.
  stub.account("new", { revoked: true });
  await app.request(PATH, { method: "POST" });
  assert.equal((await row()).status, "refused");
  await save(stub.account("third", { verdicts: { "*": "down" }, lists: { openai: "down" } }));
  assert.equal((await checked()).last?.ok, false);
  assert.deepEqual([(await row()).status, (await read()).keyRefused], ["unchecked", undefined]);

  await keys.remove("fireworks");
  assert.deepEqual([await read(), await offered()], [{ provider: "fireworks", enabled: true, checking: false, hasKey: false, models: [] }, []]);
});

test("no state file but pi's auth.json ever holds a key", async () => {
  const key = stub.account("secret", { verdicts: { "*": "policy" } });
  await save(key);
  await checked();
  assert.equal(saved(), key);
  const dir = join(scratchAgentDir, "sova");
  for (const f of readdirSync(dir, { recursive: true, withFileTypes: true })) if (f.isFile()) assert.ok(!readFileSync(join(f.parentPath, f.name), "utf8").includes(FAKE_KEY_PREFIX), f.name);
  assert.ok(!JSON.stringify([await read(), await keys.info(false)]).includes(key));
  assert.deepEqual(stub.strays.filter((s) => s.carriesKey), []);
});
