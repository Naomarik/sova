// Who may use the review tool, whose call it is, and the seat of a reviewer: all from the server's own records.
// The registry here is the real one, over processes that never start.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { encodeMemberContext, MEMBER_ENV } from "../pi-config/extensions/subagents/mailbox.ts";
import type { WorkerSpec, WorkerStart } from "../shared/chat-runtime";
import type { ReviewSeat } from "../shared/spec-ledger";
import { type CallerSources, callerAt, type KnownChat, type SeatSource, type ServedStamp, stampOf, workerNamed, workerReviewWho } from "./review-callers";
import { type WorkerRecord, WorkerRegistry } from "./chat-workers";
import { scratchRoot } from "./test-scratch";

const root = scratchRoot("review-callers-");
const { rmSync } = await import("node:fs");
after(() => rmSync(root, { recursive: true, force: true }));
const work = join(root, "work");
mkdirSync(work, { recursive: true });

const member = (duty?: "coordinator" | "monitor", role = "builder") => ({ [MEMBER_ENV]: encodeMemberContext({ version: 1, teamId: "team_01", teamName: "Crew", workerId: "ag_09", role, orchestrator: false, dir: join(root, "m"), ...(duty ? { duty } : {}) }) });
const SEAT: ReviewSeat = { id: "seat_1", work: "wk_1", root: work, draft: "rules", duty: "reviewer" };
const spec = (over: Partial<WorkerSpec> = {}): WorkerSpec => ({
  kind: "worker", parent: { sessionId: "chat", path: join(root, "chat.jsonl"), workerId: "ag_01" }, cwd: work, model: null, thinking: null,
  builtins: null, extensions: [], flags: {}, appendSystemPrompt: null, env: {}, agentDir: null, lowered: true, ...over,
});
const on = (over: Partial<ServedStamp> = {}): { served: ServedStamp } => ({ served: { spec: true, ...over } });

test("what a worker is to the review tool comes from its own record alone, and one that may be a monitor has none", () => {
  const unreadable = member("monitor")[MEMBER_ENV]!.replace('"version":1', '"version":2');
  const rows: [string, Partial<WorkerSpec>, string | null][] = [
    ["an ordinary worker", on(), "worker"],
    ["a team member", { ...on(), env: member() }, "worker"],
    ["a building team's coordinator", { ...on(), env: member("coordinator") }, "coordinator"],
    ["a reviewer with no team", on({ seat: { ...SEAT, duty: "alone" } }), "reviewer"],
    ["the last reviewer", { ...on({ seat: { ...SEAT, duty: "last" } }), env: member() }, "reviewer"],
    ["a review team's coordinator", { ...on({ seat: { ...SEAT, duty: "coordinator" } }), env: member("coordinator") }, "review-coordinator"],
    ["a member only called reviewer", { ...on(), env: member(undefined, "reviewer") }, "worker"],
    ["a monitor", { ...on(), env: member("monitor") }, null],
    ["a monitor with a seat", { ...on({ seat: SEAT }), env: member("monitor") }, null],
    ["a team record that can't be read", { ...on(), env: { [MEMBER_ENV]: unreadable } }, null],
    ["an empty team record", { ...on(), env: { [MEMBER_ENV]: "" } }, null],
    ["Spec off", { served: { spec: false } }, null],
    ["a check's helper", { ...on(), check: { remove: [] } }, null],
    ["one on a remote target", { ...on(), flags: { target: "box" } }, null],
    ["a hidden chat", { ...on(), kind: "explain" }, null],
    ["a design session", { ...on(), kind: "design" }, null],
    ["recorded before the stamp, with spec's flag", { flags: { minor: "spec" } }, "worker"],
    ["recorded before the stamp, a spec writer", { extensions: ["/x/mode/spec-worker.ts"] }, "worker"],
    ["recorded before the stamp, neither", {}, null],
  ];
  for (const [name, over, want] of rows) assert.equal(workerReviewWho(spec(over)), want, name);
});

/** The registry over a fake host of processes, and what it asked for a seat. */
function registry(o: { specOn?: boolean; refuse?: string; failStart?: boolean } = {}) {
  const dir = join(scratchRoot("review-reg-"));
  const asked: unknown[] = [], released: string[] = [], started: { rec: WorkerRecord; onDisk: boolean }[] = [];
  let n = 0;
  const source: SeatSource & { release(s: ReviewSeat): Promise<void> } = {
    specOn: () => o.specOn ?? true,
    seat: async (parent, r) => {
      asked.push({ parent: parent.sessionId, ...r });
      return o.refuse ? { refused: o.refuse } : { seat: { id: `seat_${++n}`, work: "wk_1", root: r.root ?? work, draft: r.draft, duty: r.duty } };
    },
    release: async (s) => void released.push(s.id),
  };
  const workers = join(dir, "workers");
  const make = () => new WorkerRegistry({
    start: async (rec) => {
      const file = readdirSync(workers).find((f) => f.includes(rec.chatId));
      started.push({ rec, onDisk: !!file && JSON.stringify(JSON.parse(readFileSync(join(workers, file), "utf8")).spec) === JSON.stringify(rec.spec) });
      if (o.failStart) throw new Error("no process");
      return { mirror: { sessionId: rec.chatId, running: false, starting: false, compacting: false, model: null, thinking: "low", worker: { proc: "p", lastSettled: null } }, at: { pid: 1, unit: "u" }, closed: false, call: async () => ({ queued: false, turnId: null }), sendWorker() {} } as never;
    },
    stop: async () => {},
  }, { dir: () => workers, review: source, openParent: async () => {} });
  let key = 0;
  const start = (over: Partial<WorkerSpec>, session: WorkerStart["session"] = { new: { dir: join(dir, "sessions") } }): WorkerStart => ({ key: `k${++key}`, spec: spec(over), session, task: "go" });
  return { reg: make(), again: make, start, asked, released, started, stampOf: (r: WorkerRegistry, id: string) => stampOf(r.record(id)!.spec), dir };
}

test("a reviewer's seat is the server's own, on its record before its process starts; one put in the request is dropped", async () => {
  const t = registry();
  const forged = { ...SEAT, id: "seat_forged" };
  const builder = await t.reg.start(t.start({ served: { spec: true, seat: forged, took: ["someone"] } }));
  assert.deepEqual(t.stampOf(t.reg, builder.chatId), { spec: true }, "no seat for one that wasn't started for a review");
  assert.deepEqual(t.asked, []);
  const rev = await t.reg.start(t.start({ parent: { ...spec().parent, workerId: "ag_02" }, review: { draft: "rules", root: work, duty: "alone" }, served: { spec: true, seat: forged } }));
  assert.deepEqual(t.asked, [{ parent: "chat", draft: "rules", root: work, duty: "alone" }]);
  assert.equal(t.stampOf(t.reg, rev.chatId)!.seat!.id, "seat_1");
  assert.ok(t.started.every((s) => s.onDisk), "written before the process starts");
  assert.ok(!("review" in t.reg.record(rev.chatId)!.spec) && !("succeeds" in t.reg.record(rev.chatId)!.spec), "the request itself isn't kept");
  // A new server reads it back.
  assert.equal(t.stampOf(t.again(), rev.chatId)!.seat!.id, "seat_1");
});

test("a seat refused, Spec off, a fork or a team's monitor: nothing starts, and the refusal is the start's, word for word", async () => {
  const why = "This chat has no draft called rules.";
  const review = { draft: "rules", duty: "reviewer" as const };
  const none = registry({ refuse: why });
  await assert.rejects(none.reg.start(none.start({ review })), (e: Error) => e.message === why);
  const off = registry({ specOn: false });
  await assert.rejects(off.reg.start(off.start({ review })), /needs Spec on/);
  const t = registry();
  writeFileSync(join(t.dir, "chat.jsonl"), "");
  await assert.rejects(t.reg.start(t.start({ review }, { fork: { from: join(t.dir, "chat.jsonl"), dir: t.dir } })), /leave fork out/);
  await assert.rejects(t.reg.start(t.start({ review, env: member("monitor") })), /can't review/);
  // Asked before anything starts, the server says the same.
  const parent = { sessionId: "chat", path: join(root, "chat.jsonl") };
  assert.equal(await none.reg.bind(parent).review!(review), why);
  assert.match((await off.reg.bind(parent).review!(review))!, /needs Spec on/);
  assert.equal(await t.reg.bind(parent).review!(review), null);
  for (const r of [none, off, t]) {
    assert.deepEqual(r.started, []);
    assert.ok(!existsSync(join(r.dir, "workers")), "no record");
  }
});

test("a resume keeps the seat without asking, a successor gets its own and the old one's work is free, and another chat gets neither", async () => {
  const t = registry();
  const review = { draft: "rules", root: work, duty: "last" as const };
  const first = await t.reg.start(t.start({ review }));
  const file = t.reg.record(first.chatId)!.path;
  const resumed = await t.reg.start(t.start({}, { resume: { file } }));
  assert.equal(resumed.chatId, first.chatId);
  assert.equal(t.stampOf(t.reg, first.chatId)!.seat!.id, "seat_1");
  assert.equal(t.asked.length, 1);
  // Another chat that names the same session file gets no seat with it.
  const other = await t.reg.start(t.start({ parent: { sessionId: "other", path: join(root, "other.jsonl"), workerId: "ag_01" } }, { resume: { file } }));
  assert.deepEqual(t.stampOf(t.reg, other.chatId), { spec: true });

  const u = registry();
  const old = await u.reg.start(u.start({ review }));
  assert.deepEqual(u.released, []);
  const next = await u.reg.start(u.start({ parent: { ...spec().parent, workerId: "ag_02" }, succeeds: "ag_01" }));
  assert.deepEqual(u.asked[1], { parent: "chat", draft: "rules", root: work, duty: "last" }, "the old one's draft, folder and part");
  assert.deepEqual(u.stampOf(u.reg, next.chatId), { spec: true, seat: { id: "seat_2", work: "wk_1", root: work, draft: "rules", duty: "last", replaces: "seat_1" }, took: [old.chatId] });
  assert.deepEqual(u.released, ["seat_1"]);
  const third = await u.reg.start(u.start({ parent: { ...spec().parent, workerId: "ag_03" }, succeeds: "ag_02" }));
  assert.deepEqual(u.stampOf(u.reg, third.chatId)!.took, [next.chatId, old.chatId], "newest first");
  // A builder's successor has no seat, and is known to have taken over.
  const b = await u.reg.start(u.start({ parent: { ...spec().parent, workerId: "ag_04" } }));
  const c = await u.reg.start(u.start({ parent: { ...spec().parent, workerId: "ag_05" }, succeeds: "ag_04" }));
  assert.deepEqual(u.stampOf(u.reg, c.chatId), { spec: true, took: [b.chatId] });
});

test("a successor whose process doesn't start leaves the old reviewer its work", async () => {
  const t = registry({ failStart: true });
  await assert.rejects(t.reg.start(t.start({ review: { draft: "rules", duty: "reviewer" } })));
  await assert.rejects(t.reg.start(t.start({ parent: { ...spec().parent, workerId: "ag_02" }, succeeds: "ag_01" })));
  assert.deepEqual(t.released, []);
});

const record = (session: string, workerId: string, over: Partial<WorkerSpec> = {}): WorkerRecord => {
  const s = spec({ ...on(), ...over, parent: { sessionId: "chat", path: "/chat", workerId } });
  return { v: 1, chatId: session, path: `/${session}`, key: session, kind: s.kind, parent: s.parent, spec: s, state: "open", startedAt: "" };
};
function sources(o: { chats?: Record<string, KnownChat>; workers?: WorkerRecord[]; lost?: string[] }): CallerSources {
  return {
    sessionAt: (path) => (o.lost?.includes(path) ? undefined : path.slice(1)),
    isWorker: (path) => path.startsWith("/w"),
    worker: (id) => o.workers?.find((w) => w.chatId === id),
    chat: (path) => o.chats?.[path],
    folders: async () => [work, "/tree"],
    workerName: (_parent, id) => (id === "ag_01" ? "Price builder" : undefined),
  };
}

test("a call is the chat's or the worker's whose link it came on, with its folders, its seat and what it took over", async () => {
  const chat: KnownChat = { sessionId: "chat", cwd: work, specOn: true, check: false };
  const s = sources({ chats: { "/chat": chat }, workers: [
    record("w1", "ag_01"),
    record("w2", "ag_12", { env: member(undefined, "Reviewer 1"), ...on({ seat: SEAT, took: ["w0"] }) }),
    record("w3", "ag_03", { env: member("coordinator", "coordinator") }),
    record("w4", "ag_14"),
    record("w5", "ag_05", { name: "Cleo" }),
  ] });
  assert.deepEqual(await callerAt("/chat", "call_1", s), { kind: "chat", session: "chat", chat: "chat", name: "Chat", roots: [work, "/tree"], call: "call_1" });
  assert.deepEqual(await callerAt("/w1", undefined, s), { kind: "worker", session: "w1", chat: "chat", name: "Price builder", worker: "ag_01", roots: [work, "/tree"] });
  assert.deepEqual(await callerAt("/w2", undefined, s), { kind: "worker", session: "w2", chat: "chat", name: "Reviewer 1", worker: "ag_12", took: ["w0"], seat: SEAT, roots: [work, "/tree"] });
  const c = await callerAt("/w3", undefined, s);
  assert.ok("kind" in c && c.coordinator === true && c.name === "coordinator");
  const nameless = await callerAt("/w4", undefined, s);
  assert.ok("kind" in nameless && nameless.name === "Worker 14");
  const early = await callerAt("/w5", undefined, s);
  assert.ok("kind" in early && early.name === "Cleo", "its chat's list doesn't have it yet: the name it was started with");
});

test("nobody without a record of their own is a caller, and each refusal says that nothing was saved", async () => {
  const chat: KnownChat = { sessionId: "chat", cwd: work, specOn: true, check: false };
  const s = sources({ lost: ["/gone"], chats: { "/off": { ...chat, sessionId: "off", specOn: false }, "/check": { ...chat, sessionId: "check", check: true }, "/swapped": chat }, workers: [record("w2", "ag_02", { env: member("monitor") })] });
  for (const [path, why] of [["/gone", /no record of this chat's process/], ["/w9", /no record of this worker/], ["/w2", /can't use/], ["/off", /Spec is off/], ["/check", /can't use/], ["/swapped", /no record of this chat/], ["/unknown", /no record of this chat/]] as const) {
    const c = await callerAt(path, "x", s);
    assert.ok("refused" in c, path);
    assert.match(c.refused, why, path);
    assert.match(c.refused, / Nothing was saved\.$/, path);
  }
});

test("a worker is named by its ag_NN or by a name only one of this chat's workers has", () => {
  const theirs = { ...record("w9", "ag_01"), parent: { sessionId: "other", path: "/other", workerId: "ag_01" } };
  const all = [record("w1", "ag_01"), record("w2", "ag_02", { env: member(undefined, "Fixer") }), record("w3", "ag_03", { env: member(undefined, "fixer") }), theirs];
  const find = (who: string) => workerNamed("chat", who, all, (id) => (id === "ag_01" ? "Price builder" : undefined));
  assert.deepEqual(find("ag_01"), { session: "w1", worker: "ag_01", name: "Price builder" });
  assert.deepEqual(find(" price BUILDER"), { session: "w1", worker: "ag_01", name: "Price builder" });
  all.push(record("w5", "ag_05", { name: "Cleo" }));
  for (const who of ["ag_05", "cleo"]) assert.deepEqual(find(who), { session: "w5", worker: "ag_05", name: "Cleo" }, "before its chat's list has it");
  for (const who of ["fixer", "ag_07", "nobody"]) assert.ok("refused" in find(who), who);
});
