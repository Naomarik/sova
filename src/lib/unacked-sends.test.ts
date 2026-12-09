// Run: pnpm test -- src/lib/unacked-sends.test.ts. What a pane hands back when its chat goes from under it (F14).
import assert from "node:assert/strict";
import { test } from "node:test";
import { type HelloRow, keptAtHello, UnackedSends } from "./unacked-sends";

const texts = (sends: { text: string }[]) => sends.map((u) => u.text);

test("an unacknowledged /btw comes back once when the chat reloads; an acknowledged send never does", () => {
  const u = new UnackedSends();
  const handedBack = new Set<string>();
  u.sent("c1", "/btw x");
  u.sent("c2", "say hi");
  u.settled("c2"); // its send_ack
  assert.deepEqual(u.takeAll(handedBack), [{ id: "c1", text: "/btw x" }]);
  assert.deepEqual(u.takeAll(handedBack), [], "once");
  // A refusal that still arrives later pastes nothing a second time.
  assert.equal(u.take("c1", handedBack), null);
});

test("a refusal naming a send hands its text back once, and the reconnect then has nothing more", () => {
  const u = new UnackedSends();
  const handedBack = new Set<string>();
  u.sent("c1", "/btw y");
  assert.deepEqual(u.take("c1", handedBack), { id: "c1", text: "/btw y" });
  assert.deepEqual(u.takeAll(handedBack), []);
  // Something else already handed it back (a queue departure): never twice.
  u.sent("c2", "z");
  handedBack.add("c2");
  assert.deepEqual(u.takeAll(handedBack), []);
});

test("takeFrom: only the sends of the connection named, oldest first, each once; the rest stay", () => {
  const u = new UnackedSends();
  const handedBack = new Set<string>();
  u.sent("a", "on the first connection", 1);
  u.sent("b", "on the second", 2);
  u.sent("c", "also on the second", 2);
  assert.deepEqual(texts(u.takeFrom(2, handedBack)), ["on the second", "also on the second"]);
  assert.deepEqual(u.takeFrom(2, handedBack), []);
  assert.deepEqual(texts(u.takeAll(handedBack)), ["on the first connection"]);
});

test("of: the sends of one connection still unanswered, by id, oldest first, kept (a closing view hands them to a courier)", () => {
  const u = new UnackedSends();
  u.sent("a", "first", 1);
  u.sent("b", "second", 2);
  u.sent("c", "third", 2);
  u.settled("c");
  assert.deepEqual([...u.of(2)], [["b", "second"]]);
  assert.deepEqual([...u.of(2)], [["b", "second"]], "kept");
  assert.deepEqual([...u.of(3)], []);
});

test("keptAtHello: each Sending… row of this connection stays through a hello by how it stands, unless the hello lists it", () => {
  // Every case a row can be in at a hello, and whether it stays: the rule over its edges.
  type Case = { row: HelloRow; before?: boolean; unacked?: boolean; stays: boolean; why: string };
  const user = (id: string, text: string, o: Partial<HelloRow> = {}): HelloRow => ({ kind: "user", id, text, state: "sending", ...o });
  const cases: Case[] = [
    { row: user("u1", "unacked after the hello"), unacked: true, stays: true, why: "unacknowledged on this connection: the server sends it again after the link dropped" },
    { row: user("u2", "acked after the hello"), stays: false, why: "acknowledged: the chat has it, and its hello or queue shows it" },
    { row: user("u3", "held before the hello"), before: true, stays: true, why: "written before this connection's hello: the chat takes it after the hello" },
    { row: user("u4", "held, acked first"), before: true, stays: true, why: "before the hello, acknowledged or not (a starting chat's acks can come first)" },
    { row: user("u5", "listed by its words"), unacked: true, stays: false, why: "the hello lists it: that row is it now" },
    { row: user("u6", "started", { started: true }), unacked: true, stays: false, why: "its own start applied: the hello carries it" },
    { row: user("u7", "delivered", { state: "delivered" }), unacked: true, stays: false, why: "delivered" },
    { row: { kind: "user", text: "no id", state: "sending" }, unacked: true, stays: false, why: "no id: not one of this connection's sends" },
    { row: { kind: "assistant", id: "u9", text: "a reply" }, unacked: true, stays: false, why: "not a user row" },
  ];
  const rows = cases.map((c) => c.row);
  const beforeHello = new Set(cases.flatMap((c) => (c.before && c.row.id ? [c.row.id] : [])));
  const unacked = new Map(cases.flatMap((c) => (c.unacked && c.row.id ? [[c.row.id, c.row.text ?? ""] as const] : [])));
  const kept = keptAtHello(rows, { listed: ["listed by its words"], beforeHello, unacked });
  for (const c of cases) assert.equal(kept.includes(c.row), c.stays, c.why);
  assert.deepEqual(kept.map((r) => r.id), ["u1", "u3", "u4"], "oldest first, as on screen");
});

test("keptAtHello: each message the hello lists accounts for one row of the same words, so two sends of them are two rows", () => {
  const rows: HelloRow[] = [
    { kind: "user", id: "a", text: "again", state: "sending" },
    { kind: "user", id: "b", text: "again", state: "sending" },
  ];
  const unacked = new Map([["a", "again"], ["b", "again"]]);
  assert.deepEqual(keptAtHello(rows, { listed: ["again"], beforeHello: new Set(), unacked }).map((r) => r.id), ["b"]);
  assert.deepEqual(keptAtHello(rows, { listed: [], beforeHello: new Set(), unacked }).map((r) => r.id), ["a", "b"]);
});
