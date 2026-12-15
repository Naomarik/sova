// Moving a Claude login between two plain linked Sovas (§app.claude-logins/move-to-linked), no extension anywhere:
// two hermetic servers paired through the mesh (a LAN pairing on loopback, each granting the other `sessions`).
// Each adds a login through Settings → Accounts' sign-in (the stand-in `claude`), moves it to the other and takes it
// back. The receiving side refuses (reservations off, no such group, a group that doesn't list the caller) with
// nothing stored, and accepts only a linked computer its named group lists.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { type HermeticServer, startHermeticServer } from "../testing/hermetic-server";
import { RESERVATIONS_ROUTE as R } from "../login-reservations";

let A: HermeticServer;
let B: HermeticServer;
/** Each computer as the other records it: the caller its group lists. */
let bOnA = "";
let aOnB = "";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, fn: () => Promise<T | undefined | null | false>, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => undefined);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(200);
  }
}
const freePort = () =>
  new Promise<number>((ok, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });
async function call(hs: HermeticServer, method: string, path: string, body?: unknown): Promise<{ status: number; text: string; json: () => any }> {
  const res = await fetch(`${hs.base}${path}`, {
    method,
    headers: { "x-sova-token": hs.token, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return { status: res.status, text, json: () => JSON.parse(text) };
}
async function ok(hs: HermeticServer, method: string, path: string, body?: unknown): Promise<any> {
  const r = await call(hs, method, path, body);
  assert.ok(r.status < 300, `${method} ${path} -> ${r.status} ${r.text}`);
  return r.text ? r.json() : null;
}
/** Who started the newest chat on `hs`, from its who-started record. */
const newestStarter = (hs: HermeticServer): string => {
  const lines = readFileSync(join(hs.agentDir, "sova", "session-started-by.jsonl"), "utf8").trim().split("\n");
  return (JSON.parse(lines.at(-1)!) as { by: string }).by;
};
/** A new login on `hs`, signed in through the stand-in `claude`. */
async function addLogin(hs: HermeticServer, name: string): Promise<string> {
  await ok(hs, "POST", "/api/claude/accounts/flow", {});
  const done = await ok(hs, "POST", "/api/claude/accounts/flow/code", { code: `ok-${name}#s` });
  assert.equal(done.state, "done", JSON.stringify(done));
  return done.login.id as string;
}
const loginsOf = async (hs: HermeticServer): Promise<Array<{ id: string; reservedFor?: { group: string; label: string } }>> => (await ok(hs, "GET", "/api/claude/accounts")).logins;

before(async () => {
  [A, B] = await Promise.all([startHermeticServer({ bootTimeoutMs: 90_000 }), startHermeticServer({ bootTimeoutMs: 90_000 })]);
  const aPin = (await ok(A, "POST", "/api/mesh/lan/key")).fingerprint as string;
  const bPin = (await ok(B, "POST", "/api/mesh/lan/key")).fingerprint as string;
  const relayPort = await freePort();
  await ok(A, "PUT", "/api/mesh/lan/relay", { relay: { host: "127.0.0.1", port: relayPort } });
  await ok(A, "POST", "/api/mesh/lan/pairings", { id: "b", label: "Copy B", role: "accept", pin: bPin, grant: "sessions" });
  await ok(B, "POST", "/api/mesh/lan/pairings", { id: "a", label: "Copy A", role: "dial", pin: aPin, host: "127.0.0.1", port: relayPort });
  await ok(B, "PUT", "/api/mesh/access", { peer: "a", grant: { preset: "sessions" } });
  await until("the pairing's channels", async () => {
    const p = ((await ok(B, "GET", "/api/mesh/lan")).pairings as { id: string; channels?: { answer?: { state: string }; ask?: { state: string } } }[]).find((x) => x.id === "a");
    return p?.channels?.answer?.state === "connected" && p?.channels?.ask?.state === "connected";
  });
  // Learn each computer's caller as the other records it: reservations on (no group yet), a chat started across.
  await ok(A, "PUT", R, { on: true });
  await ok(B, "PUT", R, { on: true });
  await until("B starts a chat on A", async () => (await call(B, "POST", "/peer/a/api/sessions", { cwd: A.work })).status === 201);
  await until("A starts a chat on B", async () => (await call(A, "POST", "/peer/b/api/sessions", { cwd: B.work })).status === 201);
  bOnA = newestStarter(A);
  aOnB = newestStarter(B);
  assert.match(bOnA, /^peer:/);
  assert.match(aOnB, /^peer:/);
}, { timeout: 240_000 });

after(async () => {
  await Promise.all([A?.stop(), B?.stop()]);
});

/** `from` moves a new login to `to` (its peer id there `peer`), refused first, then accepted and taken back. */
async function both(from: HermeticServer, to: HermeticServer, peer: string, fromCaller: string, name: string): Promise<void> {
  const id = await addLogin(from, name);
  const move = (group: string) => call(from, "POST", `/api/claude/accounts/${id}/hand-over`, { peer, group });
  const nothingStored = async (why: string) => {
    assert.equal((await loginsOf(to)).some((l) => l.id === id), false, `${why}: nothing stored there`);
    assert.equal(existsSync(join(to.agentDir, "claude-accounts", id)), false, `${why}: no files there`);
    assert.equal((await loginsOf(from)).some((l) => l.id === id), true, `${why}: still here`);
  };
  assert.equal((await call(from, "POST", `/api/claude/accounts/${id}/hand-over`, { peer })).status, 400, "a group is named");
  await ok(to, "PUT", R, { on: false });
  const off = await move("g");
  assert.deepEqual([off.status, off.json().code], [409, "reservations-off"]);
  await nothingStored("off");
  await ok(to, "PUT", R, { on: true });
  const none = await move("g");
  assert.deepEqual([none.status, none.json().code], [409, "not-in-group"]);
  await nothingStored("no such group");
  await ok(to, "PUT", `${R}/groups/g`, { label: "Group G", callers: ["peer:someone-else"] });
  const other = await move("g");
  assert.deepEqual([other.status, other.json().code], [409, "not-in-group"]);
  await nothingStored("a group that doesn't list it");

  await ok(to, "PUT", `${R}/groups/g`, { label: "Group G", callers: [fromCaller] });
  const moved = await ok(from, "POST", `/api/claude/accounts/${id}/hand-over`, { peer, group: "g" });
  assert.equal(moved.handedOver.group, "g");
  const there = (await loginsOf(to)).find((l) => l.id === id);
  assert.deepEqual(there?.reservedFor, { group: "g", label: "Group G" }, "reserved there from its arrival");
  const here = await ok(from, "GET", "/api/claude/accounts");
  assert.equal(here.logins.some((l: { id: string }) => l.id === id), false, "gone from here");
  assert.deepEqual(here.handedOver.map((h: { id: string; group: string; peer: string }) => [h.id, h.group, h.peer]), [[id, "g", peer]]);
  assert.equal("handOver" in here, false);
  assert.ok(!JSON.stringify(here).includes("fake"), "no credential in the answer");

  assert.deepEqual(await ok(from, "POST", `/api/claude/accounts/${id}/take-back`, {}), { ok: true });
  assert.equal((await loginsOf(from)).some((l) => l.id === id), true, "back here");
  await until("its copy there dropped", async () => !(await loginsOf(to)).some((l) => l.id === id));
  assert.equal((await ok(from, "GET", "/api/claude/accounts")).handedOver, undefined, "the note is gone");
  assert.equal((await ok(to, "GET", R)).reserved.claude?.[id], undefined, "and its reservation there");
}

describe("moving a login between two plain linked Sovas", { timeout: 240_000 }, () => {
  test("B to A: refused with nothing stored until A's group lists B; then moved, reserved, and taken back", async () => {
    await both(B, A, "a", bOnA, "bee");
  });
  test("A to B: the same the other way", async () => {
    await both(A, B, "b", aOnB, "ay");
  });
});
