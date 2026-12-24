// Run: pnpm test server/extension-read-again.test.ts
// An extension asking to be read again (§app.extensions/read-again): who may ask, what a request may name, the limit,
// and what a listener and the session feed are told. In process, on a throwaway agent dir.
import "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { Hono } from "hono";
import { initAuthToken, setExtensionKeyCheck, sovaToken } from "./auth";
import { onReadAgain, readAgainFeed, registerReadAgainRoute, setReadAgainAsks } from "./extension-read-again";
import { READ_AGAIN_PER_MINUTE, type ReadAgain } from "../shared/extension-read-again";

const KEYS: Record<string, string> = { "key-alpha": "alpha", "key-beta": "beta" };
initAuthToken();
setExtensionKeyCheck({ idOf: (k) => KEYS[k] ?? null, isKey: (k) => k in KEYS, socket() {} });

const SCREENS: Record<string, string[]> = { alpha: ["session-tab"], beta: ["reply"] };
let at = 0;
let app: Hono;
let heard: ReadAgain[] = [];
let off = () => {};
beforeEach(() => {
  at = 1_000_000;
  heard = [];
  app = new Hono();
  registerReadAgainRoute(app, { screensOf: (id) => SCREENS[id] ?? [], now: () => at });
  off = onReadAgain((r) => heard.push(r));
});
afterEach(() => {
  off();
  setReadAgainAsks(null);
});

const post = async (body: unknown, headers: Record<string, string> = { "x-sova-token": "key-alpha" }, env: object = {}) => {
  const res = await app.fetch(new Request("http://sova/api/extensions/read-again", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }), env);
  return { status: res.status, retry: res.headers.get("retry-after"), body: (await res.json()) as { ok?: true; error?: string } };
};

describe("who may ask", () => {
  test("an extension's key, only for itself: a body can't name another", async () => {
    assert.equal((await post({ place: "session-tab", extension: "beta" })).status, 200);
    assert.deepEqual(heard, [{ extension: "alpha", place: "session-tab" }]);
  });
  test("no key, the operator's token, a bearer or a linked computer: 403, and nobody is told", async () => {
    for (const headers of [{}, { "x-sova-token": sovaToken() }, { "x-sova-token": "nobody" }, { authorization: "Bearer key-alpha" }] as Record<string, string>[]) assert.equal((await post({ place: "session-tab" }, headers)).status, 403, JSON.stringify(Object.keys(headers)));
    assert.equal((await post({ place: "session-tab" }, { "x-sova-token": "key-alpha" }, { meshPeer: { id: "b" } })).status, 403);
    assert.deepEqual(heard, []);
  });
});

describe("what it names", () => {
  test("a place it declares, with a session or with none", async () => {
    assert.equal((await post({ place: "session-tab", session: "s-1" })).status, 200);
    assert.equal((await post({ place: "session-tab" })).status, 200);
    assert.deepEqual(heard, [{ extension: "alpha", place: "session-tab", session: "s-1" }, { extension: "alpha", place: "session-tab" }]);
  });
  test("anything else is a 400 that reads nothing", async () => {
    const bad: unknown[] = [
      "not json",
      [],
      {},
      { place: "reply" },
      { place: "nowhere" },
      { place: 3 },
      { place: "session-tab", session: "../x" },
      { place: "session-tab", session: 1 },
      { place: "session-tab", project: "/w" },
      { place: "asks.edit" },
      { place: "asks.ready", project: "/w" },
    ];
    for (const b of bad) {
      const r = await post(b);
      assert.equal(r.status, 400, JSON.stringify(b));
      assert.match(r.body.error!, /Nothing was read\.$/);
    }
    assert.equal((await post({ place: "session-tab" }, { "x-sova-token": "key-beta" })).status, 400, "a place it doesn't declare");
    assert.deepEqual(heard, []);
  });
  test("an ask counts once what reads the `asks` key says the extension declares it; it takes a project, not a session", async () => {
    setReadAgainAsks((ext, ask) => ext === "alpha" && ask === "asks.edit");
    assert.equal((await post({ place: "asks.edit", project: "/work/shop" })).status, 200);
    assert.equal((await post({ place: "asks.edit" })).status, 200);
    assert.deepEqual(heard, [{ extension: "alpha", place: "asks.edit", project: "/work/shop" }, { extension: "alpha", place: "asks.edit" }]);
    for (const b of [{ place: "asks.ready" }, { place: "asks.edit", session: "s-1" }, { place: "asks.edit", project: "shop" }]) assert.equal((await post(b)).status, 400, JSON.stringify(b));
    assert.equal(heard.length, 2);
  });
});

test("30 a minute for each extension: past it 429 and nobody told, another extension unaffected, the next minute open", async () => {
  SCREENS.beta = ["session-tab"];
  for (let i = 0; i < READ_AGAIN_PER_MINUTE; i++) assert.equal((await post({ place: "session-tab" })).status, 200);
  at += 20_000;
  const over = await post({ place: "session-tab" });
  assert.deepEqual([over.status, over.retry], [429, "40"]);
  assert.equal(heard.length, READ_AGAIN_PER_MINUTE);
  assert.equal((await post({ place: "session-tab" }, { "x-sova-token": "key-beta" })).status, 200);
  at += 40_000;
  assert.equal((await post({ place: "session-tab" })).status, 200);
});

test("a listener that throws stops no other, and one that left hears nothing", async () => {
  const late: ReadAgain[] = [];
  const offBad = onReadAgain(() => {
    throw new Error("boom");
  });
  const offLate = onReadAgain((r) => late.push(r));
  assert.equal((await post({ place: "session-tab" })).status, 200);
  offLate();
  offBad();
  await post({ place: "session-tab" });
  assert.deepEqual([heard.length, late.length], [2, 1]);
});

test("the feed carries a screen place's request, by name alone; an ask never reaches a page", () => {
  assert.deepEqual(readAgainFeed({ extension: "alpha", place: "session-tab", session: "s-1" }), { type: "extension_read_again", extension: "alpha", place: "session-tab", session: "s-1" });
  assert.deepEqual(readAgainFeed({ extension: "alpha", place: "session-tab" }), { type: "extension_read_again", extension: "alpha", place: "session-tab" });
  assert.equal(readAgainFeed({ extension: "alpha", place: "asks.edit", project: "/w" }), null);
});
