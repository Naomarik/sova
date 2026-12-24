// Run: pnpm test server/check-chats.test.ts
// An extension's check chats (§app.extensions/check-chats), the keeper alone on a fake clock: how each one ends, that a
// helper keeps it open, the limit of 4, whose it is, a restart, and what a start leaves behind when it is refused. The
// loadout's rules beside it, over every capability.
import { scratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { appendFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CHECK_CHATS_MAX, parseCheckStart, type CheckStart } from "../shared/check-chats";
import { REMOVABLE, type Removable } from "../shared/profiles";
import { checkChatOf, isQuietChat } from "../shared/quiet-chats";
import { checkConfined, checkToolAllowed, checkToolGate, removals } from "./check-chat-loadout";
import { readReplyWritten, readTailEnding } from "./sessions-index";
import { CheckChats, CheckRefusal, checkSnapshot, ENDED_KEPT, endingOfReply, HELPER_GRACE_MS, helperEnd, lastToldEnd, ModelRefused, standing, type CheckDeps, type CheckReading, type HelperFacts } from "./check-chats";
import { foldersToSearch } from "./schedule-routes";

const FROM = { sessionId: "ext:boxes", title: "Boxes", hop: 0 as const };
const EXT = { id: "boxes", title: "Boxes" };
const asked = (over: Partial<CheckStart> = {}): CheckStart => ({ title: "Judge", instructions: "Read it.", folder: "/w/x", remove: [...REMOVABLE], minutes: 10, ...over });
const reply = (at: number, over: Partial<NonNullable<CheckReading["reply"]>> = {}) => ({ at, stopReason: "stop", text: true, ...over });

let files = 0;
function rig(over: Partial<CheckDeps> = {}, file = join(scratchAgentDir, `checks-${++files}.json`)) {
  let clock = Date.parse("2026-12-01T00:00:00Z");
  let made = 0;
  const log: string[] = [];
  const reading: Record<string, CheckReading> = {};
  const on = { boxes: true, other: true } as Record<string, boolean>;
  let tick: (() => void) | null = null;
  const deps: CheckDeps = {
    now: () => clock,
    file: () => file,
    folderError: async (f) => (f === "/gone" ? "That folder isn't there." : null),
    async prepare(p, o) {
      if (o.model === "x/gone") throw new ModelRefused("it isn't signed in");
      if (o.model === "x/crash") throw new Error("its process didn't start");
      log.push(`prepare ${p}`);
    },
    confine: async (p) => (log.push(`confine ${p}`), { ok: true, status: "On" }),
    send: async (p, text, from) => (log.push(`send ${p} ${from.title}: ${text}`), { ok: true }),
    reading: async (r) => reading[r.id] ?? { busy: true, known: true, reply: null },
    halt: async (r) => void log.push(`halt ${r.id}`),
    archive: async (p) => (log.push(`archive ${p}`), true),
    extensionOn: (id) => on[id] === true,
    ended: (e) => void log.push(`ended ${e.extension} ${e.id} ${e.state}`),
    every: (fn) => ((tick = fn), () => (tick = null)),
    ...over,
  };
  const keeper = new CheckChats(deps);
  const create = async () => ({ ok: true as const, id: `c${++made}`, path: `/s/c${made}` });
  return {
    keeper, log, reading, on, file, deps, create,
    start: (o: Partial<CheckStart> = {}, ext = EXT) => keeper.start(ext, FROM, asked(o), create),
    at: () => clock,
    /** The clock forward a second at a time, a look at each. */
    async go(seconds: number) {
      for (let i = 0; i < seconds; i++) (clock += 1000), await keeper.pass();
    },
    watching: () => tick !== null,
    made: () => made,
  };
}
const refusal = (code: string, status: number) => (err: unknown) => err instanceof CheckRefusal && err.code === code && err.status === status;

test("each way a check chat ends is told apart, and only a whole reply is an answer", () => {
  assert.deepEqual(endingOfReply(reply(1)), { state: "answered" });
  for (const r of [null, reply(1, { text: false }), reply(1, { stopReason: "length" })]) assert.equal(endingOfReply(r).state, "failed");
  assert.deepEqual(endingOfReply(reply(1, { stopReason: "error", error: "Out of quota" })), { state: "model-unavailable", reason: "Out of quota" });
  assert.equal(endingOfReply(reply(1, { stopReason: "aborted" })).state, "stopped");
});

test("it is over only when nothing of it runs and its reply came after its last helper's end", () => {
  const idle = { busy: false, known: true, reply: reply(100) };
  assert.equal(standing(idle), "over");
  assert.equal(standing({ ...idle, busy: true }), "running");
  assert.equal(standing({ ...idle, known: false }), "running", "right after a restart nobody can say yet");
  assert.equal(standing({ ...idle, helperEndedAt: 100 }), "over");
  assert.equal(standing({ ...idle, helperEndedAt: 150 }), "untaken", "its helper's result isn't taken in");
  assert.equal(standing({ ...idle, reply: null, helperEndedAt: 150 }), "untaken");
});

test("a helper ended at its reply, or, its work cut off, with its record", () => {
  assert.equal(helperEnd({ asked: 10, reply: 50, endedAt: 900 }), 50, "its process going later changes nothing");
  assert.equal(helperEnd({ asked: 60, reply: 50, endedAt: 80 }), 80, "stopped at its second task");
  assert.equal(helperEnd({ asked: 60, endedAt: 80 }), 80, "stopped before it said anything");
  assert.equal(helperEnd({ asked: 60, reply: 50 }), 60);
  assert.equal(helperEnd({ endedAt: 80 }), 80, "cut off, its task out of reach");
  assert.equal(helperEnd({}), 0, "a team member never given its task");
});

test("only a helper whose end goes to the chat must be taken in: its own, and of a team its coordinator, or a member with no coordinator left", () => {
  const own = (over: Partial<HelperFacts> = {}): HelperFacts => ({ asked: 1, said: 50, reply: 50, direct: true, ...over });
  const seat = (duty?: "coordinator" | "monitor", over: Partial<HelperFacts> = {}) => own({ member: { teamId: "team_1", ...(duty ? { duty } : { coordinated: true as const }) }, ...over });
  assert.equal(lastToldEnd([]), 0);
  assert.equal(lastToldEnd([own(), own({ said: 70 })]), 70);
  assert.equal(lastToldEnd([own({ direct: false, said: 90 })]), 0, "a helper's helper reports to that helper");
  assert.equal(lastToldEnd([seat("coordinator", { replyBegan: 60 }), seat("monitor", { said: 80 }), seat(undefined, { said: 60 })]), 50, "its coordinator took it in, and its monitor's end is told to nobody");
  assert.equal(lastToldEnd([own({ member: { teamId: "team_1" }, said: 60 })]), 60, "a team with no coordinator");
  assert.equal(lastToldEnd([seat("coordinator", { endedAt: 55 }), seat(undefined, { said: 60 })]), 60, "its coordinator was gone by then");
  assert.equal(lastToldEnd([seat("coordinator", { endedAt: 55 }), own({ member: { teamId: "team_2", coordinated: true }, said: 60 }), seat("coordinator", { member: { teamId: "team_2", duty: "coordinator" }, said: 40, replyBegan: 30 })]), Infinity, "another team's is still there, and hasn't heard");
  assert.equal(helperEnd({ asked: 10, said: 50, reply: 90 }), 50, "a run it started itself and said nothing in is reported to nobody");
  assert.equal(helperEnd({ asked: 60, said: 50, reply: 90 }), 90, "one that answered its task with nothing did end");
});

test("a team member's end counts once its coordinator has taken it in, whatever the coordinator does", () => {
  const lead = (over: Partial<HelperFacts> = {}): HelperFacts => ({ asked: 1, said: 50, reply: 50, replyBegan: 45, direct: true, member: { teamId: "team_1", duty: "coordinator" }, ...over });
  const seat = (over: Partial<HelperFacts> = {}): HelperFacts => ({ asked: 1, said: 100, reply: 100, direct: true, member: { teamId: "team_1", coordinated: true }, ...over });
  assert.equal(lastToldEnd([lead(), seat()]), Infinity, "slow: it still knows nothing of it");
  assert.equal(lastToldEnd([lead({ replyBegan: 95, said: 105, reply: 105 }), seat()]), Infinity, "it was already answering when the member ended");
  assert.equal(lastToldEnd([lead({ replyBegan: undefined, said: undefined, reply: undefined, asked: undefined }), seat()]), Infinity, "it never said a word");
  assert.equal(lastToldEnd([lead({ replyBegan: 103, said: 110, reply: 110 }), seat()]), 110, "it took it in: its own end is what the chat hears");
  assert.equal(lastToldEnd([lead({ endedAt: 104 }), seat()]), 104, "gone before it took it in: the chat hears of it no sooner than that");
  assert.equal(lastToldEnd([lead({ endedAt: 80 }), lead(), seat()]), Infinity, "one after it is there");
  // Stopped on purpose, its cut reply written as it went: nobody is told of that, only of what it had finished.
  const stopped = { said: 99, reply: 99, asked: 60, endedAt: 100, killed: true };
  assert.equal(lastToldEnd([lead(), seat(stopped)]), 50);
  assert.equal(lastToldEnd([lead(), seat({ ...stopped, finished: 40 })]), 50, "what it finished, its coordinator had taken in");
  assert.equal(lastToldEnd([lead(), seat({ ...stopped, finished: 55 })]), Infinity, "and must, when it hasn't");
  assert.equal(lastToldEnd([{ ...stopped, direct: true }]), 0, "a plain helper the same");
  assert.equal(lastToldEnd([{ ...stopped, direct: true, finished: 55 }]), 55);
  assert.equal(lastToldEnd([lead(), seat({ said: undefined, reply: undefined, asked: undefined })]), 50, "one still waiting for its task owes nothing");
});

test("schedules are looked for in every open chat's folder but a check chat's: the merge thread's still counts", () => {
  const row = (cwd: string, over: object = {}) => ({ cwd, ...over });
  assert.deepEqual([...foldersToSearch([row("/a"), row("/gone", { archived: true }), row("/judged", { checkChat: { extension: "x", title: "X" } }), row("/merging", { queueChat: { role: "thread" } })])], ["/a", "/merging"]);
});

test("a tool that registers late is put off at each run and refused if it is called", () => {
  const on: Record<string, (e: any) => any> = {};
  let active = ["read", "late_tool", "worktree", "bash"];
  checkToolGate(removals(["edit"])).factory({ on: (n: string, f: (e: any) => any) => void (on[n] = f), getActiveTools: () => active, setActiveTools: (t: string[]) => void (active = t) } as never);
  on.before_agent_start!({});
  assert.deepEqual(active, ["read", "bash"]);
  assert.equal(on.tool_call!({ toolName: "late_tool" }).block, true);
  assert.equal(on.tool_call!({ toolName: "bash" }), undefined);
});

test("a helper's reply ended when it was written, not when it began: what the chat said while it was still coming is no answer", async () => {
  const path = join(scratchAgentDir, "helper.jsonl");
  const at = (s: number) => `2026-12-01T00:00:${s}.000Z`;
  const line = (id: string, written: number, message: object) => JSON.stringify({ type: "message", id, parentId: null, timestamp: at(written), message });
  writeFileSync(path, [JSON.stringify({ type: "session", version: 3, id: "h", timestamp: at(10), cwd: "/w" }), line("a", 11, { role: "user", content: "Look.", timestamp: Date.parse(at(11)) }), line("b", 40, { role: "assistant", content: [{ type: "text", text: "Found it." }], stopReason: "stop", timestamp: Date.parse(at(12)) }), ""].join("\n"));
  const size = statSync(path).size;
  const { reply: last } = await readTailEnding(path, size);
  assert.equal(last!.at, Date.parse(at(12)));
  assert.deepEqual(await readReplyWritten(path, size), { last: Date.parse(at(40)), said: Date.parse(at(40)), finished: Date.parse(at(40)) });
  appendFileSync(path, line("c", 50, { role: "assistant", content: [], stopReason: "stop", timestamp: Date.parse(at(49)) }) + "\n");
  const cut = await readReplyWritten(path, statSync(path).size);
  assert.deepEqual(cut, { last: Date.parse(at(50)), said: Date.parse(at(40)), finished: Date.parse(at(40)) });
  appendFileSync(path, line("d", 55, { role: "assistant", content: [{ type: "text", text: "Loo" }], stopReason: "aborted", timestamp: Date.parse(at(54)) }) + "\n");
  assert.deepEqual(await readReplyWritten(path, statSync(path).size), { last: Date.parse(at(55)), said: Date.parse(at(55)), finished: Date.parse(at(40)) }, "a stopped reply is no finished one");
});

test("a finished reply ends it as answered, then archives it, and the watch stops", async () => {
  const r = rig();
  const c = await r.start();
  assert.equal(c.state, "running");
  await r.go(3);
  assert.equal(r.keeper.list("boxes")[0]!.state, "running");
  r.reading[c.id] = { busy: false, known: true, reply: reply(r.at()) };
  await r.go(4);
  assert.equal(r.keeper.list("boxes")[0]!.state, "answered");
  assert.deepEqual(r.log.filter((l) => l.startsWith("archive") || l.startsWith("halt")), ["archive /s/c1"]);
  await r.go(1);
  assert.equal(r.watching(), false);
});

test("one that ended its turn while a helper works isn't archived until the helper's result is taken in", async () => {
  const r = rig();
  const c = await r.start();
  const first = r.at();
  r.reading[c.id] = { busy: true, known: true, reply: null };
  await r.go(20);
  const helperEnd = r.at();
  r.reading[c.id] = { busy: false, known: true, reply: reply(first), helperEndedAt: helperEnd };
  await r.go(5);
  assert.equal(r.keeper.list("boxes")[0]!.state, "running", "it still has to read what its helper said");
  r.reading[c.id] = { busy: false, known: true, reply: reply(helperEnd + 500), helperEndedAt: helperEnd };
  await r.go(4);
  assert.equal(r.keeper.list("boxes")[0]!.state, "answered");
});

test("a helper's result that is never taken in fails the check: what it said before is never the answer, and a server that comes back waits again", async () => {
  const r = rig();
  const c = await r.start();
  const before = { busy: false, known: true, reply: reply(r.at()), helperEndedAt: r.at() + 1 };
  r.reading[c.id] = before;
  await r.go(HELPER_GRACE_MS / 1000);
  assert.equal(r.keeper.list("boxes")[0]!.state, "running");
  // Sova was down while the helper ended, long ago: the chat gets its time to be woken all the same.
  const later = rig({ now: () => r.at() + 300_000 + tick * 1000 }, r.file);
  let tick = 0;
  later.reading[c.id] = before;
  later.keeper.resume();
  for (; tick < 5; tick++) await later.keeper.pass();
  assert.equal(later.keeper.list("boxes")[0]!.state, "running");
  await r.go(1);
  const end = r.keeper.list("boxes")[0]!;
  assert.equal(end.state, "failed");
  assert.match(end.reason!, /helper's result was never taken in/);
});

test("a member that ended while its coordinator hasn't heard of it: what the check said between is no answer, and a coordinator that never replies fails it", async () => {
  const r = rig();
  const c = await r.start();
  const said = r.at();
  // The member ended after the coordinator's last reply, and nothing of the check runs.
  r.reading[c.id] = { busy: false, known: true, reply: reply(said + 9_000), helperEndedAt: Infinity };
  await r.go(10);
  assert.equal(r.keeper.list("boxes")[0]!.state, "running");
  r.reading[c.id] = { busy: true, known: true, reply: null };
  await r.go(40);
  const told = r.at();
  r.reading[c.id] = { busy: false, known: true, reply: reply(said + 9_000), helperEndedAt: told };
  await r.go(5);
  assert.equal(r.keeper.list("boxes")[0]!.state, "running", "the coordinator's own end isn't taken in yet");
  r.reading[c.id] = { busy: false, known: true, reply: reply(told + 1), helperEndedAt: told };
  await r.go(4);
  assert.equal(r.keeper.list("boxes")[0]!.state, "answered");
  const never = await r.start();
  r.reading[never.id] = { busy: false, known: true, reply: reply(r.at()), helperEndedAt: Infinity };
  await r.go(HELPER_GRACE_MS / 1000 + 1);
  assert.equal(r.keeper.get("boxes", never.id)!.state, "failed");
});

test("waiting for a helper's result doesn't outlast the time limit", async () => {
  const r = rig();
  const c = await r.start({ minutes: 1 });
  r.reading[c.id] = { busy: true, known: true, reply: null };
  await r.go(50);
  r.reading[c.id] = { busy: false, known: true, reply: reply(r.at()), helperEndedAt: r.at() + 1 };
  await r.go(10);
  assert.equal(r.keeper.list("boxes")[0]!.state, "timed-out");
});

test("its time limit stops it, helpers included, and never reads as an answer", async () => {
  const r = rig();
  const c = await r.start({ minutes: 1 });
  r.reading[c.id] = { busy: true, known: true, reply: reply(r.at()) };
  await r.go(59);
  assert.equal(r.keeper.list("boxes")[0]!.state, "running");
  await r.go(1);
  assert.equal(r.keeper.list("boxes")[0]!.state, "timed-out");
  assert.deepEqual(r.log.slice(-3), ["halt c1", "archive /s/c1", "ended boxes c1 timed-out"], "told after it is put away");
});

test("an extension has four at once: starts made together can't pass it, a fifth is a 429, and an ended one frees its place", async () => {
  const r = rig();
  const all = await Promise.allSettled(Array.from({ length: CHECK_CHATS_MAX + 2 }, () => r.start()));
  assert.equal(all.filter((x) => x.status === "fulfilled").length, CHECK_CHATS_MAX);
  for (const x of all) if (x.status === "rejected") assert.ok(refusal("limit", 429)(x.reason));
  assert.equal(r.made(), CHECK_CHATS_MAX, "a refused one makes no chat");
  await r.start({}, { id: "other", title: "Other" });
  await r.keeper.stop("boxes", r.keeper.list("boxes")[0]!.id);
  await r.start();
});

test("an extension sees and stops only its own; one that ended stays as it ended", async () => {
  const r = rig();
  const c = await r.start();
  assert.deepEqual(r.keeper.list("other"), []);
  assert.equal(r.keeper.get("other", c.id), null);
  assert.equal(r.keeper.get("boxes", c.id)!.state, "running");
  assert.equal(await r.keeper.stop("other", c.id), null);
  assert.equal(r.keeper.list("boxes")[0]!.state, "running");
  assert.equal((await r.keeper.stop("boxes", c.id))!.state, "stopped");
  assert.equal((await r.keeper.stop("boxes", c.id))!.state, "stopped");
  assert.equal(r.log.filter((l) => l === "halt c1").length, 1);
});

test("turning the extension off stops its running ones and nobody else's", async () => {
  const r = rig();
  await r.start();
  await r.start({}, { id: "other", title: "Other" });
  r.on.boxes = false;
  await r.go(1);
  assert.equal(r.keeper.list("boxes")[0]!.state, "stopped");
  assert.equal(r.keeper.list("other")[0]!.state, "running");
});

test("a restart takes a running one up with the time it has left, sends nothing again, and fails one that never began", async () => {
  const a = rig();
  await a.start({ minutes: 1 });
  const b = rig({ now: () => a.at() + 61_000 }, a.file);
  b.keeper.resume();
  assert.equal(b.watching(), true);
  await b.keeper.pass();
  assert.equal(b.keeper.list("boxes")[0]!.state, "timed-out");
  assert.deepEqual(b.log.filter((l) => l.startsWith("send")), []);

  // The server went while the instructions were on their way.
  const cut = rig({ send: () => new Promise(() => {}) });
  void cut.start();
  while (!cut.keeper.list("boxes").length) await new Promise((res) => setImmediate(res));
  const after = rig({}, cut.file);
  after.keeper.resume();
  await after.go(1);
  assert.equal(after.keeper.list("boxes")[0]!.state, "failed");
  assert.deepEqual(after.log.filter((l) => l.startsWith("send")), []);
});

test("a refused start says which and leaves nothing: no folder, no model, no sandbox, no message", async () => {
  const r = rig({ confine: async () => ({ ok: false, why: "nothing enforces it here" }) });
  await assert.rejects(r.start({ folder: "/gone" }), refusal("folder", 400));
  assert.equal(r.made(), 0);
  await assert.rejects(r.start({ model: "x/gone" }), refusal("model", 400));
  await assert.rejects(r.start({ model: "x/crash" }), refusal("start", 409), "a chat that didn't start isn't the model's doing");
  for (const keep of ["shell", "edit"] as const) await assert.rejects(r.start({ remove: REMOVABLE.filter((x) => x !== keep) }), refusal("sandbox", 409));
  assert.deepEqual(r.log.filter((l) => l.startsWith("send")), [], "nothing is sent to one that isn't confined");
  await new Promise((res) => setImmediate(res));
  assert.equal(r.log.filter((l) => l.startsWith("archive")).length, 4);
  await r.start(); // A reading one needs no sandbox.
  const unsent = rig({ send: async () => ({ ok: false, error: "refused" }) });
  await assert.rejects(unsent.start(), refusal("start", 409));
  assert.deepEqual(unsent.keeper.list("boxes"), []);
});

test("a chat that won't archive is tried again, its ending unchanged", async () => {
  let tries = 0;
  const r = rig({ archive: async () => ++tries > 1 });
  const c = await r.start();
  r.reading[c.id] = { busy: false, known: true, reply: reply(r.at()) };
  await r.go(4);
  assert.equal(tries, 1);
  await r.go(31);
  assert.equal(tries, 2);
  assert.deepEqual(r.log.filter((l) => l.startsWith("ended")), ["ended boxes c1 answered"], "told once, at the first try: an archive that waits holds nothing back");
  assert.equal(r.keeper.list("boxes")[0]!.state, "answered");
});

test("told once in all: a server that takes up one still to be archived doesn't tell it again", async () => {
  const r = rig({ archive: async () => false });
  const c = await r.start();
  r.reading[c.id] = { busy: false, known: true, reply: reply(r.at()) };
  await r.go(4);
  assert.deepEqual(r.log.filter((l) => l.startsWith("ended")), ["ended boxes c1 answered"]);
  const next = rig({}, r.file);
  next.keeper.resume();
  await next.go(1);
  assert.deepEqual(next.log.filter((l) => /^(archive|ended)/.test(l)), ["archive /s/c1"]);
  // One that ended while its server went, before it could tell: the next one does.
  const cut = rig({ archive: () => new Promise(() => {}) });
  const d = await cut.start();
  void cut.keeper.stop("boxes", d.id);
  while (!cut.log.includes("halt c1")) await new Promise((res) => setImmediate(res));
  const after = rig({}, cut.file);
  after.keeper.resume();
  await after.go(1);
  assert.deepEqual(after.log.filter((l) => l.startsWith("ended")), ["ended boxes c1 stopped"]);
});

test("a check chat never has worktrees, timers or MCP servers, whatever remove says", () => {
  const p = parseCheckStart({ title: "Judge", instructions: "Read.", folder: "/w", remove: ["shell"] });
  assert.deepEqual(p.ok && p.start.remove, ["shell", "worktrees", "timers", "mcp"]);
  assert.deepEqual(removals([]), ["worktrees", "timers", "mcp"], "one written without them");
  assert.deepEqual(checkSnapshot(EXT, { remove: [] }).remove, ["worktrees", "timers", "mcp"]);
  for (const t of ["wake_nudge", "worktree", "background_job", "mcp__docs__find"]) assert.equal(checkToolAllowed(t, removals([])), false, t);
});

test("a start's body is read strictly, and removes everything unless it says less", () => {
  const good = { title: "Judge", instructions: "Read.", folder: "/w" };
  const p = parseCheckStart(good);
  assert.ok(p.ok && p.start.remove.length === REMOVABLE.length && p.start.minutes === 10);
  for (const bad of [null, [], {}, { ...good, title: " " }, { ...good, instructions: "" }, { ...good, folder: "w" }, { ...good, model: "m1" }, { ...good, effort: "huge" }, { ...good, remove: ["shel"] }, { ...good, remove: "shell" }, { ...good, minutes: 0 }, { ...good, minutes: 61 }, { ...good, minutes: 1.5 }, { ...good, removed: ["shell"] }])
    assert.equal(parseCheckStart(bad).ok, false, JSON.stringify(bad));
});

test("its tools are the reading ones and those of what it kept, whatever else is installed", () => {
  const every = ["read", "grep", "find", "ls", "bash", "background_job", "edit", "write", "agent_ops", "agent_spawn", "team_ops", "search_web", "worktree", "wake_nudge", "mcp__docs__find", "project_verbs", "queue_push", "card", "offer", "spec", "tomorrow_tool"];
  const has = (kept: Removable[]) => every.filter((t) => checkToolAllowed(t, removals(REMOVABLE.filter((x) => !kept.includes(x)))));
  const reads = ["read", "grep", "find", "ls"];
  assert.deepEqual(has([]), reads);
  assert.deepEqual(has(["workers"]), [...reads, "agent_ops", "agent_spawn", "team_ops"]);
  assert.deepEqual(has(["shell"]), [...reads, "bash"]);
  assert.deepEqual(has(["edit"]), [...reads, "edit", "write"]);
  assert.deepEqual(has(["web"]), [...reads, "search_web"]);
  for (const never of ["worktrees", "timers", "mcp"] as const) assert.deepEqual(has([never]), reads, never);
  assert.deepEqual(has([...REMOVABLE]), every.slice(0, 12).filter((t) => t !== "background_job"), "nothing of Sova's own acts, even with everything kept");
  assert.equal(checkConfined([...REMOVABLE]), false);
  for (const keep of ["shell", "edit"] as const) assert.equal(checkConfined(REMOVABLE.filter((x) => x !== keep)), true);
});

test("the mark is Sova's own profile with its extension, never a title or a profile of the same id", () => {
  const snap = checkSnapshot(EXT, { remove: [] });
  assert.deepEqual(checkChatOf(snap), { extension: "boxes" });
  for (const p of [{ ...snap, source: "user" }, { ...snap, source: undefined }, { ...snap, extension: undefined }, { ...snap, id: "check" }, null]) assert.equal(checkChatOf(p), undefined);
  assert.equal(isQuietChat({ checkChat: checkChatOf(snap) }), true);
  assert.equal(isQuietChat({}), false);
});

test("each extension keeps its own last 200 ended ones: a busy one never drops another's", async () => {
  const r = rig();
  const other = await r.start({}, { id: "other", title: "Other" });
  await r.keeper.stop("other", other.id);
  const first = await r.start();
  await r.keeper.stop("boxes", first.id);
  for (let i = 0; i < ENDED_KEPT; i++) await r.keeper.stop("boxes", (await r.start()).id);
  assert.equal(r.keeper.list("boxes").length, ENDED_KEPT);
  assert.equal(r.keeper.get("boxes", first.id), null);
  assert.equal(r.keeper.get("other", other.id)!.state, "stopped");
});
