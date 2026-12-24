// Run: pnpm test -- server/extension-pass.test.ts
// A mode tool's pass (§app.extensions/tool-address): whose it is, when it ends, and that the gate (server/auth.ts) lets
// it into its own extension's /api/ and nowhere else, in any spelling, and never into a socket.
import "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import { beforeEach, describe, test } from "node:test";
import { Hono } from "hono";

const { ExtensionPasses, passOpens } = await import("./extension-pass");
const { AUTH_COOKIE, authGate, passHolder, setAuthPort, setExtensionPassCheck, sovaToken, upgradeAllowed } = await import("./auth");

setAuthPort(4999);
const HOST = "127.0.0.1:4999";
let now = 0;
let active = new Set<string>();
let running = new Set<string>(); // "<chat> <process>"
let passes: InstanceType<typeof ExtensionPasses>;
beforeEach(() => {
  now = 1_000_000;
  active = new Set(["notes", "other", "notes2"]);
  running = new Set(["c1 p1", "c2 p1"]);
  passes = new ExtensionPasses({ now: () => now, active: (id) => active.has(id), running: (chat, process) => running.has(`${chat} ${process}`) });
  setExtensionPassCheck({ holderOf: (v) => passes.holderOf(v), opens: passOpens });
});
const c1 = { ext: "notes", chat: "c1", process: "p1" };
const mint = (ms = 30_000) => passes.mint(c1, ms)!;

describe("whose, and how long", () => {
  test("it names its extension and chat, and two calls never share one", () => {
    const [a, b] = [mint(), mint()];
    assert.notEqual(a, b);
    assert.deepEqual(passes.holderOf(a), { ext: "notes", chat: "c1" });
    passes.end(a, "c1");
    assert.equal(passes.holderOf(a), null, "its call ended");
    assert.ok(passes.holderOf(b), "another call's goes on");
  });
  test("another chat can't end it", () => {
    const p = mint();
    passes.end(p, "c2");
    assert.ok(passes.holderOf(p));
  });
  test("it ends at its call's limit and a short grace, and never outlives the longest call", () => {
    const p = mint(30_000);
    now += 59_999;
    assert.ok(passes.holderOf(p));
    now += 1;
    assert.equal(passes.holderOf(p), null);
    for (const ms of [Number.MAX_SAFE_INTEGER, Number.POSITIVE_INFINITY, Number.NaN, -5]) {
      now = 1_000_000;
      const q = mint(ms);
      now += 630_000;
      assert.equal(passes.holderOf(q), null, String(ms));
    }
  });
  test("an extension turned off, or a chat whose process ended, ends it and gets none", () => {
    const p = mint();
    active.delete("notes");
    assert.equal(passes.holderOf(p), null);
    assert.equal(passes.mint(c1, 1000), null);
    active.add("notes");
    running.delete("c1 p1");
    assert.equal(passes.holderOf(p), null);
    assert.equal(passes.mint(c1, 1000), null);
  });
  test("another process of the same chat never takes it over", () => {
    const old = mint();
    running = new Set(["c1 p2"]);
    assert.equal(passes.holderOf(old), null, "its own process ended, though the chat runs");
    assert.equal(passes.mint(c1, 1000), null);
    assert.ok(passes.holderOf(passes.mint({ ...c1, process: "p2" }, 1000)!), "the one that runs gets its own");
  });
  test("with nothing registered, none is made", () => assert.equal(new ExtensionPasses().mint(c1, 1000), null));
});

describe("the gate", () => {
  const app = new Hono();
  app.all("*", (c) => authGate(c) ?? c.text("in"));
  const status = async (path: string, headers: Record<string, string>, method = "GET") => (await app.fetch(new Request(`http://${HOST}${path}`, { method, headers: { host: HOST, ...headers } }), { incoming: { socket: {}, headers: {} } } as never)).status;

  test("it opens its extension's API, any method, and nothing else", async () => {
    const h = { "x-sova-token": mint() };
    for (const path of ["/ext/notes/api/rows", "/ext/notes/api/rows?x=../../y", "/ext/notes/api/a%20b"]) {
      assert.equal(await status(path, h), 200, path);
      assert.equal(await status(path, h, "POST"), 200, path);
      assert.equal(await status(path, {}), 401, `${path} with nothing: the gate asks`);
    }
    const closed = [
      "/ext/other/api/rows", "/ext/notes2/api/rows", "/ext/notes/api", "/ext/notes/", "/ext/notes/index.html", "/ext/notes/ws/live", "/ext/NOTES/api/rows",
      "/api/sessions", "/api/extensions", "/api/auth/reveal", "/peer/b/ext/notes/api/rows",
      "/ext/notes/api/../../other/api/rows", "/ext/notes/api/%2e%2e/%2e%2e/other/api/rows", "/ext/notes/api/..%2f..%2fother/api/rows", "/ext/notes/api/%2E%2E%2f..%2fapi/sessions",
      "/ext/notes/api/..%5c..%5cother", "/ext/notes/api/%252e%252e%252fother", "/ext/n%6ftes/api/rows", "/%65xt/notes/api/rows", "//ext/notes/api/rows", "/ext//notes/api/rows", "/ext/other/..%2fnotes/api/rows",
    ];
    for (const path of closed) for (const method of ["GET", "POST"]) assert.equal(await status(path, h, method), 401, `${method} ${path}`);
  });
  test("only in the token's header, and only from this machine's names", async () => {
    const p = mint();
    for (const h of [{ authorization: `Bearer ${p}` }, { cookie: `${AUTH_COOKIE}=${p}` }, { "x-sova-caller": p }] as Record<string, string>[]) assert.equal(await status("/ext/notes/api/rows", h), 401);
    assert.equal(await status("/ext/notes/api/rows", { "x-sova-token": p, origin: "https://evil.example" }), 403);
  });
  test("refused once its call ended, after its time, and once its extension is off", async () => {
    const [ended, late, off] = [mint(), mint(1000), mint()];
    const at = (p: string) => status("/ext/notes/api/rows", { "x-sova-token": p });
    passes.end(ended, "c1");
    assert.equal(await at(ended), 401);
    now += 31_000;
    assert.equal(await at(late), 401);
    assert.equal(await at(off), 200, "the other call still runs");
    active.delete("notes");
    assert.equal(await at(off), 401);
  });
  test("never a socket, on any path", () => {
    const p = mint();
    const up = (url: string, token: string) => upgradeAllowed({ url, headers: { host: HOST, "x-sova-token": token } } as unknown as IncomingMessage);
    for (const url of ["/ext/notes/ws/live", "/ext/notes/api/rows", "/ws/chat", "/ws/events"]) {
      assert.equal(up(url, p), false, url);
      assert.equal(up(url, sovaToken()), true, `${url} with the token: the check above can fail`);
    }
  });
  test("whose it is, only where it opens", () => {
    const p = mint();
    assert.deepEqual(passHolder(p, "/ext/notes/api/x"), { ext: "notes", chat: "c1" });
    assert.equal(passHolder(p, "/ext/other/api/x"), null);
  });
});
