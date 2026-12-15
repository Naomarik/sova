// The session Spec read (server/session-spec.ts, GET /api/sessions/spec): one session's own calls,
// commands, drafts, first look and landed wording, from synthetic session files. No real agent folder,
// transcript or merge queue is read: every dependency is injected except the neutral reader.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { Hono } from "hono";
import type { SessionSummary } from "../shared/protocol";
import type { SessionSpecView } from "../shared/session-spec";
import type { SpecMapping } from "./session-spec";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "session-spec-test-")));
after(() => rmSync(tmp, { recursive: true, force: true }));
const agent = join(tmp, "agent");
process.env.PI_CODING_AGENT_DIR = agent;
mkdirSync(join(agent, "sessions", "proj"), { recursive: true });
mkdirSync(join(agent, "sessions", "live"), { recursive: true });

const { readSessionRecord } = await import("./spec-activity");
const { readSessionSpec } = await import("./session-spec");
const { registerSessionSpecRoutes } = await import("./session-spec-routes");
const { RELAYED_HEADER } = await import("./mesh/proxy");

let n = 0;
let seq = 0;
function project(): string {
  const root = join(tmp, `p${n++}`);
  mkdirSync(join(root, "server"), { recursive: true });
  mkdirSync(join(root, ".sova", "spec", "drafts"), { recursive: true });
  writeFileSync(join(root, "server", "a.ts"), "a\n");
  return root;
}

interface Entry {
  at?: string;
  message?: Record<string, unknown>;
  raw?: Record<string, unknown>;
}

function sessionFile(root: string, entries: Entry[], opts: { torn?: boolean; id?: string; cwd?: string } = {}): string {
  const id = opts.id ?? `01a5c111-0000-7000-8000-${String(++seq).padStart(12, "0")}`;
  const lines = [JSON.stringify({ type: "session", version: 3, id, timestamp: entries[0]?.at ?? "2026-01-01T00:00:00.000Z", cwd: opts.cwd ?? root })];
  let parent: string | null = null;
  entries.forEach((entry, i) => {
    const entryId = `e${i + 1}`;
    lines.push(JSON.stringify({ ...(entry.raw ?? { type: "message", message: entry.message }), id: entryId, parentId: parent, ...(entry.at !== undefined ? { timestamp: entry.at } : {}) }));
    parent = entryId;
  });
  const path = join(agent, "sessions", "proj", `${id}.jsonl`);
  writeFileSync(path, lines.join("\n") + "\n" + (opts.torn ? '{"type":"message","id":"torn"' : ""));
  return path;
}

function summary(path: string, o: { id?: string; cwd: string; project?: boolean; kind?: "coding" | "folder"; worker?: boolean } = { cwd: "" }): SessionSummary {
  return {
    id: o.id ?? path.split("/").pop()!.replace(/\.jsonl$/, ""),
    path,
    cwd: o.cwd,
    title: "",
    createdAt: "2026-01-01T00:00:00.000Z",
    lastActiveAt: "2026-01-02T00:00:00.000Z",
    model: null,
    origin: "web",
    archived: false,
    busy: false,
    ...(o.worker ? { workerSession: true as const } : {}),
    ...(o.project ? { project: { projectId: "prj_test", projectName: "Test", kind: o.kind ?? "folder" } } : {}),
  } as SessionSummary;
}

const call = (at: string | undefined, id: string, name: string, args: unknown): Entry => ({
  at,
  message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }] },
});

const result = (at: string | undefined, callId: string, toolName: string, content: unknown, o: { isError?: boolean; details?: unknown } = {}): Entry => ({
  at,
  message: {
    role: "toolResult",
    toolCallId: callId,
    toolName,
    content: [{ type: "text", text: typeof content === "string" ? content : JSON.stringify(content) }],
    ...(o.isError ? { isError: true } : {}),
    ...(o.details !== undefined ? { details: o.details } : {}),
  },
});

const readAnswer = (id = "§private/record", complete = true): Record<string, unknown> => ({
  tool: "sova-spec", command: "read", exit: 0, status: "done", id,
  items: [{ id, kind: "behavior", title: "A promise", fragment: { start: 0, end: 10, total: 10, complete } }],
});
const whereAnswer = (id = "§private/record"): Record<string, unknown> => ({
  tool: "sova-spec", command: "where", exit: 0, status: "done", lines: [{ id, title: "A promise" }],
});
const editPair = (atCall: string | undefined, atResult: string | undefined, path: string, callId = `edit-${++seq}`): Entry[] => [
  call(atCall, callId, "edit", { path }),
  result(atResult, callId, "edit", "ok"),
];
const specPair = (atCall: string | undefined, atResult: string | undefined, op: string, answer: unknown, callId = `spec-${++seq}`): Entry[] => [
  call(atCall, callId, "spec", { op, id: "§private/record" }),
  result(atResult, callId, "spec", answer),
];

interface Opts {
  root: string;
  listed?: SessionSummary[];
  mapping?: SpecMapping | null;
  landed?: unknown;
  reads?: string[];
  landingArgs?: { root: string; session: string; local: boolean }[];
}

function deps(o: Opts) {
  const reads = o.reads ?? [];
  const landingArgs = o.landingArgs ?? [];
  const listed = o.listed ?? [];
  return {
    listSessions: async () => listed,
    readSession: async (path: string) => {
      reads.push(path);
      return readSessionRecord(path);
    },
    projectRoot: (id: string) => listed.some((s) => s.project?.projectId === id) ? o.root : null,
    promisesOf: () => (o.mapping === undefined ? { promises: 0, byFile: new Map() } : o.mapping),
    landingsOf: async (root: string, session: string, local: boolean) => {
      landingArgs.push({ root, session, local });
      return (o.landed ?? { state: "unknown" as const, why: "No landed change names this session." }) as unknown as never;
    },
  };
}

const ok = (view: SessionSpecView) => {
  assert.equal(view.read, "ok", JSON.stringify(view));
  return (view as Extract<SessionSpecView, { read: "ok" }>).session;
};

test("tool calls and command attempts stay apart; the first look is ordered by the result", async () => {
  const root = project();
  const path = sessionFile(root, [
    ...specPair("2026-01-01T00:00:10Z", "2026-01-01T00:00:20Z", "read", readAnswer()),
    call("2026-01-01T00:00:30Z", "b1", "bash", { command: "node /x/sova-spec.mjs read '§a'; node /x/sova-spec.mjs where 'x'" }),
    result("2026-01-01T00:00:31Z", "b1", "bash", "ok", { details: { exitCode: 0 } }),
    call("2026-01-01T00:00:32Z", "b2", "bash", { command: "sova-spec.mjs read '§a'" }),
    result("2026-01-01T00:00:33Z", "b2", "bash", "bad", { isError: true }),
    call("2026-01-01T00:00:34Z", "b3", "bash", { command: "sova-spec.mjs toc '§a'" }),
    call("2026-01-01T00:00:35Z", "b4", "bash", { command: "sova-spec.mjs where '§a'" }),
    result("2026-01-01T00:00:36Z", "b4", "bash", "ok", { details: { exitCode: 0 } }),
    ...editPair("2026-01-01T00:00:40Z", "2026-01-01T00:00:41Z", "server/a.ts", "e1"),
    ...specPair("2026-01-01T00:00:50Z", "2026-01-01T00:00:51Z", "read", { tool: "sova-spec", command: "read", exit: 2, status: "error" }),
  ]);
  const view = await readSessionSpec(path, deps({ root }));
  const s = ok(view);
  assert.deepEqual(s.calls.tool, { attempted: 2, answered: 1, failed: 1, unknown: 0 });
  // One bash result shared by two invocations is compound: neither is charged the result, so both are
  // unknown. A single invocation that returned is unconfirmed; a failed one and a result-less one stay apart.
  assert.deepEqual(s.calls.command, { attempted: 5, failed: 1, unknown: 3, unconfirmed: 1 });
  assert.equal(s.lookedFirst, "before");
  assert.equal(s.firstAnswerAt, "2026-01-01T00:00:20.000Z");
  assert.equal(s.firstEditAt, "2026-01-01T00:00:41.000Z");
  assert.equal(s.record, "ok");
  assert.deepEqual(s.events[0], { kind: "read", source: "tool", at: "2026-01-01T00:00:20.000Z", outcome: "answer", delivered: { whole: 1, clipped: 0, titleOnly: 0 } });
  const commandEvents = s.events.filter((e) => e.kind === "read" && e.source === "command");
  assert.deepEqual(commandEvents.map((e) => e.kind === "read" ? e.outcome : null), ["unknown", "unknown", "failure", "unknown", "unconfirmed"]);
  const compound = commandEvents.filter((e) => e.kind === "read" && e.at === "2026-01-01T00:00:31.000Z");
  assert.equal(compound.length, 2);
  assert.deepEqual(compound.map((e) => (e.kind === "read" ? e.outcome : null)), ["unknown", "unknown"]);
  const single = commandEvents.filter((e) => e.kind === "read" && e.at === "2026-01-01T00:00:36.000Z");
  assert.equal(single.length, 1);
  assert.equal(single[0]!.kind === "read" && single[0]!.outcome, "unconfirmed");
  assert.equal(s.events.filter((e) => e.kind === "edit").length, 1);
  assert.equal(s.events.find((e) => e.kind === "edit")!.kind === "edit" && (s.events.find((e) => e.kind === "edit") as { first?: boolean }).first, true);
});

test("a call answered after the edit is after; a call before an edit answered later is not before", async () => {
  const root = project();
  const path = sessionFile(root, [
    call("2026-01-01T00:00:01Z", "s1", "spec", { op: "read", id: "§a" }),
    ...editPair("2026-01-01T00:00:02Z", "2026-01-01T00:00:03Z", "server/a.ts", "e1"),
    result("2026-01-01T00:00:04Z", "s1", "spec", readAnswer()),
  ]);
  const s = ok(await readSessionSpec(path, deps({ root })));
  assert.equal(s.lookedFirst, "after");
  assert.equal(s.firstAnswerAt, "2026-01-01T00:00:04.000Z");
});

test("a failed call is a call, not a look; no result and command-only leave the look unknown", async () => {
  const root = project();
  const failed = sessionFile(root, [
    ...specPair("2026-01-01T00:00:01Z", "2026-01-01T00:00:02Z", "read", { tool: "sova-spec", command: "read", status: "error", exit: 2 }),
    ...editPair("2026-01-01T00:00:03Z", "2026-01-01T00:00:04Z", "server/a.ts", "e1"),
  ]);
  const no = ok(await readSessionSpec(failed, deps({ root })));
  assert.equal(no.lookedFirst, "no");
  assert.deepEqual(no.calls.tool, { attempted: 1, answered: 0, failed: 1, unknown: 0 });

  const missing = sessionFile(root, [
    call("2026-01-01T00:00:01Z", "s1", "spec", { op: "read", id: "§a" }),
    ...editPair("2026-01-01T00:00:02Z", "2026-01-01T00:00:03Z", "server/a.ts", "e1"),
  ]);
  const unknown = ok(await readSessionSpec(missing, deps({ root })));
  assert.equal(unknown.lookedFirst, "unknown");
  assert.equal(unknown.why, "answer-missing");
  assert.deepEqual(unknown.calls.tool, { attempted: 1, answered: 0, failed: 0, unknown: 1 });

  const commandOnly = sessionFile(root, [
    call("2026-01-01T00:00:01Z", "b1", "bash", { command: "sova-spec.mjs read '§a'" }),
    result("2026-01-01T00:00:02Z", "b1", "bash", "ok"),
    ...editPair("2026-01-01T00:00:03Z", "2026-01-01T00:00:04Z", "server/a.ts", "e1"),
  ]);
  const command = ok(await readSessionSpec(commandOnly, deps({ root })));
  assert.equal(command.lookedFirst, "unknown");
  assert.equal(command.why, "command-unconfirmed");
  assert.deepEqual(command.calls.command, { attempted: 1, failed: 0, unknown: 0, unconfirmed: 1 });
});

test("zero calls and no edit read as zeros and no-edit, never not-read", async () => {
  const root = project();
  const path = sessionFile(root, [{ at: "2026-01-01T00:00:01Z", message: { role: "user", content: [{ type: "text", text: "hello" }] } }]);
  const view = await readSessionSpec(path, deps({ root }));
  const s = ok(view);
  assert.deepEqual(s.calls, {
    tool: { attempted: 0, answered: 0, failed: 0, unknown: 0 },
    command: { attempted: 0, failed: 0, unknown: 0, unconfirmed: 0 },
  });
  assert.equal(s.lookedFirst, "no-edit");
  assert.equal(s.why, "no-confirmed-edit");
  assert.deepEqual(s.events, []);
  assert.equal(s.draftEdits, 0);
});

test("a cut record is incomplete: observed counts stay, the look is unknown with record-cut", async () => {
  const root = project();
  const path = sessionFile(root, [
    ...specPair("2026-01-01T00:00:01Z", "2026-01-01T00:00:02Z", "read", readAnswer()),
    ...editPair("2026-01-01T00:00:03Z", "2026-01-01T00:00:04Z", "server/a.ts", "e1"),
  ], { torn: true });
  const s = ok(await readSessionSpec(path, deps({ root })));
  assert.equal(s.record, "incomplete");
  assert.equal(s.lookedFirst, "unknown");
  assert.equal(s.why, "record-cut");
  assert.equal(s.calls.tool.answered, 1);
});

test("an edit with no time still orders the look; drafts are attempts, every one a row", async () => {
  const root = project();
  const path = sessionFile(root, [
    ...editPair("2026-01-01T00:00:01Z", undefined, "server/a.ts", "e1"),
    ...specPair("2026-01-01T00:00:03Z", "2026-01-01T00:00:04Z", "read", readAnswer()),
    ...editPair("2026-01-01T00:00:05Z", "2026-01-01T00:00:06Z", ".sova/spec/drafts/p/claims/x.json", "e2"),
    call("2026-01-01T00:00:07Z", "e3", "edit", { path: ".sova/spec/drafts/p/claims/y.json" }),
  ]);
  const s = ok(await readSessionSpec(path, deps({ root })));
  assert.equal(s.firstEditAt, undefined);
  assert.equal(s.lookedFirst, "after");
  assert.equal(s.draftEdits, 1);
  const drafts = s.events.filter((e) => e.kind === "draft");
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0]!.kind === "draft" && drafts[0]!.first, undefined);
  const unconfirmed = s.events.filter((e) => e.kind === "edit-unconfirmed");
  assert.equal(unconfirmed.length, 1);
  assert.equal(unconfirmed[0]!.kind === "edit-unconfirmed" && unconfirmed[0]!.draft, true);
  assert.equal(unconfirmed[0]!.kind === "edit-unconfirmed" && unconfirmed[0]!.why, "no-result");
  assert.equal(s.events.some((e) => e.kind === "edit"), true);
});

test("a missing attempt then a successful retry before the edit still looks first; the unknowns stay", async () => {
  const root = project();
  const path = sessionFile(root, [
    call("2026-01-01T00:00:01Z", "miss-1", "spec", { op: "read", id: "§a" }),
    call("2026-01-01T00:00:02Z", "miss-2", "spec", { op: "read", id: "§a" }),
    ...specPair("2026-01-01T00:00:03Z", "2026-01-01T00:00:04Z", "read", readAnswer()),
    ...editPair("2026-01-01T00:00:05Z", "2026-01-01T00:00:06Z", "server/a.ts", "e1"),
  ]);
  const s = ok(await readSessionSpec(path, deps({ root })));
  assert.deepEqual(s.calls.tool, { attempted: 3, answered: 1, failed: 0, unknown: 2 }, "both missing attempts stay unknown");
  assert.equal(s.lookedFirst, "before", "the successful retry before the edit is still a look first");
  assert.equal(s.firstAnswerAt, "2026-01-01T00:00:04.000Z");
  assert.equal(s.firstEditAt, "2026-01-01T00:00:06.000Z");
  assert.equal(s.why, undefined, "a known before is not given an unknown reason");
  assert.equal(s.events.filter((e) => e.kind === "read" && e.source === "tool" && e.outcome === "unknown").length, 2);
  assert.equal(s.events.filter((e) => e.kind === "edit").length, 1);
  // The project's row keeps its incomplete delivery here; this read has no delivery field, so its
  // evidence is the two retained unknowns beside the first edit and the answer before it.
});

test("a Monday edit, Tuesday answer, Wednesday edit reports after with no answer before the first edit", async () => {
  const root = project();
  const path = sessionFile(root, [
    ...editPair("2026-01-05T09:00:00Z", "2026-01-05T09:01:00Z", "server/a.ts", "e1"),
    ...specPair("2026-01-06T09:00:00Z", "2026-01-06T09:01:00Z", "read", readAnswer()),
    ...editPair("2026-01-07T09:00:00Z", "2026-01-07T09:01:00Z", "server/a.ts", "e2"),
  ]);
  const s = ok(await readSessionSpec(path, deps({ root })));
  assert.equal(s.firstEditAt, "2026-01-05T09:01:00.000Z");
  assert.equal(s.firstAnswerAt, "2026-01-06T09:01:00.000Z");
  assert.equal(s.lookedFirst, "after", "the session read is the whole record; no period makes Tuesday the first edit");
  assert.equal(s.events.filter((e) => e.kind === "read" && e.source === "tool" && e.outcome === "answer" && e.at !== undefined && e.at < "2026-01-05T09:01:00.000Z").length, 0, "no answer came before the first edit");
  assert.equal(s.events.filter((e) => e.kind === "edit").length, 1, "only the first confirmed edit is a row; Wednesday is not a second");
});

test("a cut or unreadable capture is unknown, not failed; an explicit refusal stays failed", async () => {
  const root = project();
  const cut = sessionFile(root, [
    ...specPair("2026-01-01T00:00:01Z", "2026-01-01T00:00:02Z", "read", "[cut at 2048 bytes: the answer was cut]"),
    ...editPair("2026-01-01T00:00:03Z", "2026-01-01T00:00:04Z", "server/a.ts", "e1"),
  ]);
  const cutView = ok(await readSessionSpec(cut, deps({ root })));
  assert.deepEqual(cutView.calls.tool, { attempted: 1, answered: 0, failed: 0, unknown: 1 }, "a cut marker is not a refusal");
  assert.equal(cutView.firstAnswerAt, undefined);
  assert.equal(cutView.lookedFirst, "unknown");
  assert.equal(cutView.why, "answer-missing");

  const unreadable = sessionFile(root, [
    ...specPair("2026-01-01T00:00:01Z", "2026-01-01T00:00:02Z", "read", "{not json"),
    ...editPair("2026-01-01T00:00:03Z", "2026-01-01T00:00:04Z", "server/a.ts", "e1"),
  ]);
  const unreadableView = ok(await readSessionSpec(unreadable, deps({ root })));
  assert.deepEqual(unreadableView.calls.tool, { attempted: 1, answered: 0, failed: 0, unknown: 1 }, "an unreadable capture is unknown, not failed");
  assert.equal(unreadableView.firstAnswerAt, undefined);
  assert.equal(unreadableView.lookedFirst, "unknown");
  assert.equal(unreadableView.why, "answer-missing");

  const refused = sessionFile(root, [
    ...specPair("2026-01-01T00:00:01Z", "2026-01-01T00:00:02Z", "read", { tool: "sova-spec", command: "read", status: "refused", exit: 2 }),
    ...editPair("2026-01-01T00:00:03Z", "2026-01-01T00:00:04Z", "server/a.ts", "e1"),
  ]);
  const refusedView = ok(await readSessionSpec(refused, deps({ root })));
  assert.deepEqual(refusedView.calls.tool, { attempted: 1, answered: 0, failed: 1, unknown: 0 }, "an explicit refusal is still a failure");
  assert.equal(refusedView.lookedFirst, "no");
  assert.equal(refusedView.why, undefined);
});

test("a spec read then an unrelated failing shell command leaves the spec call unknown, not failed", async () => {
  const root = project();
  const path = sessionFile(root, [
    ...specPair("2026-01-01T00:00:01Z", "2026-01-01T00:00:02Z", "read", readAnswer()),
    call("2026-01-01T00:00:03Z", "b1", "bash", { command: "node /x/sova-spec.mjs read '§a'; false" }),
    result("2026-01-01T00:00:04Z", "b1", "bash", "the shell failed afterwards", { isError: true }),
    ...editPair("2026-01-01T00:00:05Z", "2026-01-01T00:00:06Z", "server/a.ts", "e1"),
  ]);
  const s = ok(await readSessionSpec(path, deps({ root })));
  assert.deepEqual(s.calls.tool, { attempted: 1, answered: 1, failed: 0, unknown: 0 }, "the tool read itself answered");
  assert.deepEqual(s.calls.command, { attempted: 1, failed: 0, unknown: 1, unconfirmed: 0 }, "the unrelated shell failure is not charged to the spec command");
  assert.equal(s.lookedFirst, "before", "the tool answer before the edit is still the look");
  const command = s.events.find((e) => e.kind === "read" && e.source === "command");
  assert.equal(command?.kind === "read" && command.outcome, "unknown");

  const lone = sessionFile(root, [
    call("2026-01-01T00:00:01Z", "b2", "bash", { command: "node /x/sova-spec.mjs read '§a'" }),
    result("2026-01-01T00:00:02Z", "b2", "bash", "the spec command failed", { isError: true }),
    ...editPair("2026-01-01T00:00:03Z", "2026-01-01T00:00:04Z", "server/a.ts", "e1"),
  ]);
  const control = ok(await readSessionSpec(lone, deps({ root })));
  assert.deepEqual(control.calls.command, { attempted: 1, failed: 1, unknown: 0, unconfirmed: 0 }, "a lone failing spec command is still a failure");
});

test("a confirmed edit with no path, or one outside the folder, is still the first edit", async () => {
  const root = project();
  const noPath = sessionFile(root, [
    call("2026-01-01T00:00:01Z", "e1", "edit", { edits: [] }),
    result("2026-01-01T00:00:02Z", "e1", "edit", "ok"),
    ...specPair("2026-01-01T00:00:03Z", "2026-01-01T00:00:04Z", "read", readAnswer()),
    ...editPair("2026-01-01T00:00:05Z", "2026-01-01T00:00:06Z", "server/a.ts", "e2"),
  ]);
  const first = ok(await readSessionSpec(noPath, deps({ root })));
  assert.equal(first.firstEditAt, "2026-01-01T00:00:02.000Z");
  assert.equal(first.lookedFirst, "after");
  const noPathEdit = first.events.find((e) => e.kind === "edit");
  assert.equal(noPathEdit?.kind === "edit" && noPathEdit.why, "no-path");
  assert.equal(noPathEdit?.kind === "edit" && noPathEdit.mapped, undefined);

  const outside = sessionFile(root, [
    ...editPair("2026-01-01T00:00:01Z", "2026-01-01T00:00:02Z", "../outside.ts", "e3"),
    ...specPair("2026-01-01T00:00:03Z", "2026-01-01T00:00:04Z", "read", readAnswer()),
  ]);
  const second = ok(await readSessionSpec(outside, deps({ root })));
  assert.equal(second.lookedFirst, "after");
  assert.equal(second.events.find((e) => e.kind === "edit")?.kind === "edit" && (second.events.find((e) => e.kind === "edit") as { why?: string }).why, "outside-project");
});

test("the first edit maps the current project's promises by count, or says the mapping wasn't read", async () => {
  const root = project();
  const mapped = sessionFile(root, editPair("2026-01-01T00:00:01Z", "2026-01-01T00:00:02Z", "server/a.ts", "e1"));
  const mapping = { promises: 248, byFile: new Map([["server/a.ts", 1]]) };
  const listed = [summary(mapped, { cwd: root, project: true })];
  const s = ok(await readSessionSpec(mapped, deps({ root, mapping, listed })));
  const edit = s.events.find((e) => e.kind === "edit");
  assert.deepEqual(edit, { kind: "edit", at: "2026-01-01T00:00:02.000Z", first: true, mapped: 1, promises: 248 });
  const view = await readSessionSpec(mapped, deps({ root, mapping: null, listed }));
  assert.deepEqual((view as Extract<SessionSpecView, { read: "ok" }>).project, { spec: "not-read" });
  assert.deepEqual(ok(view).events.find((e) => e.kind === "edit")?.kind === "edit" ? (ok(view).events.find((e) => e.kind === "edit") as { why?: string }) : null, { kind: "edit", at: "2026-01-01T00:00:02.000Z", first: true, why: "mapping-not-read" });
});

test("outside a project the calls still count, the project is null and nothing is mapped", async () => {
  const root = project();
  const path = sessionFile(root, [
    ...specPair("2026-01-01T00:00:01Z", "2026-01-01T00:00:02Z", "read", readAnswer()),
    ...editPair("2026-01-01T00:00:03Z", "2026-01-01T00:00:04Z", "server/a.ts", "e1"),
  ]);
  const listed = summary(path, { cwd: root });
  const view = await readSessionSpec(path, deps({ root, listed: [listed] }));
  const okView = view as Extract<SessionSpecView, { read: "ok" }>;
  assert.equal(okView.project, null);
  assert.equal(okView.session.calls.tool.answered, 1);
  assert.equal(okView.session.events.find((e) => e.kind === "edit")?.kind, "edit");
});

test("a file missing from the index still reads its record", async () => {
  const root = project();
  const path = sessionFile(root, specPair("2026-01-01T00:00:01Z", "2026-01-01T00:00:02Z", "read", readAnswer()));
  const reads: string[] = [];
  const view = await readSessionSpec(path, deps({ root, listed: [], reads }));
  assert.deepEqual(reads, [path]);
  assert.equal((view as Extract<SessionSpecView, { read: "ok" }>).project, null);
  assert.equal(ok(view).calls.tool.answered, 1);
});

test("landed wording is per exact session, counts only; no link is not known, unreadable is not read", async () => {
  const root = project();
  const path = sessionFile(root, specPair("2026-01-01T00:00:01Z", "2026-01-01T00:00:02Z", "read", readAnswer()));
  const landingArgs: { root: string; session: string; local: boolean }[] = [];
  const listed = [summary(path, { cwd: root, project: true })];
  const linked = {
    state: "linked",
    denominator: 2,
    counts: { updated: 1, neutral: 1, unknown: 0 },
    landings: [
      { at: "2026-01-02T00:00:00.000Z", updated: true, promises: [{ changed: true }, { changed: false }] },
      { at: "2026-01-03T00:00:00.000Z", updated: false, promises: [{ changed: false }] },
    ],
  };
  const s = ok(await readSessionSpec(path, deps({ root, listed, landed: linked, landingArgs })));
  assert.deepEqual(s.landed, { read: "ok", landings: 2, counts: { updated: 1, neutral: 1, unknown: 0 } });
  assert.equal(s.events.filter((e) => e.kind === "landing").length, 2);
  assert.deepEqual(s.events.filter((e) => e.kind === "landing")[0], { kind: "landing", at: "2026-01-02T00:00:00.000Z", wording: "updated", updated: 1 });
  assert.equal(landingArgs.length, 1);
  assert.equal(landingArgs[0]!.session, path.split("/").pop()!.replace(/\.jsonl$/, ""));
  assert.equal(landingArgs[0]!.local, true);

  assert.deepEqual(ok(await readSessionSpec(path, deps({ root, listed, landed: { state: "unknown", why: "No landed change names this session." } }))).landed, {
    read: "unknown", why: "No landed change names this session.",
  });
  assert.deepEqual(ok(await readSessionSpec(path, deps({ root, listed, landed: { state: "not-read", why: "History unavailable." } }))).landed, {
    read: "not-read", why: "History unavailable.",
  });
});

test("a missing or unreadable record is not-read with a reason, never zeros", async () => {
  const missing = join(agent, "sessions", "proj", "missing.jsonl");
  const gone = await readSessionSpec(missing, {
    listSessions: async () => [],
    readSession: async () => { throw Object.assign(new Error("gone"), { code: "ENOENT" }); },
    projectRoot: () => null,
    promisesOf: () => null,
    landingsOf: async () => ({ state: "unknown", why: "" }),
  });
  assert.deepEqual(gone, { read: "not-read", why: "This session's file is gone, so its spec use wasn't read." });
});

test("one read, one mapping, one landing read; only the asked session file is ever opened", async () => {
  const root = project();
  const path = sessionFile(root, specPair("2026-01-01T00:00:01Z", "2026-01-01T00:00:02Z", "read", readAnswer()));
  let mappingReads = 0;
  const reads: string[] = [];
  const landingArgs: { root: string; session: string; local: boolean }[] = [];
  const other = join(agent, "sessions", "proj", "other.jsonl");
  writeFileSync(other, "{}\n");
  const d = deps({ root, reads, landingArgs, listed: [summary(path, { cwd: root, project: true }), summary(other, { cwd: root, project: true })] });
  d.promisesOf = () => { mappingReads++; return { promises: 1, byFile: new Map() }; };
  await readSessionSpec(path, d);
  assert.deepEqual(reads, [path]);
  assert.equal(mappingReads, 1);
  assert.equal(landingArgs.length, 1);
});

test("the wire carries no private text, path, session id or § id", async () => {
  const root = project();
  const path = sessionFile(root, [
    ...specPair("2026-01-01T00:00:01Z", "2026-01-01T00:00:02Z", "read", readAnswer()),
    call("2026-01-01T00:00:03Z", "b1", "bash", { command: "sova-spec.mjs read '§secret'; echo PRIVATE-COMMAND" }),
    result("2026-01-01T00:00:04Z", "b1", "bash", "PRIVATE-OUTPUT"),
    ...editPair("2026-01-01T00:00:05Z", "2026-01-01T00:00:06Z", "server/private-file.ts", "e1"),
    { at: "2026-01-01T00:00:07Z", message: { role: "user", content: [{ type: "text", text: "PRIVATE-MESSAGE" }] } },
  ]);
  const json = JSON.stringify(await readSessionSpec(path, deps({ root })));
  for (const marker of ["PRIVATE-MESSAGE", "PRIVATE-COMMAND", "PRIVATE-OUTPUT", "private-file", "§secret", "§private", root, path, "01a5c111"]) {
    assert.equal(json.includes(marker), false, marker);
  }
  assert.equal(json.includes("\"landed\""), true);
});

test("the route refuses a bad path, answers a relayed browser not-read, and sends no-store", async () => {
  const app = new Hono();
  let calls: string[] = [];
  registerSessionSpecRoutes(app, async (path) => {
    calls.push(path);
    return { read: "ok", session: {} as never, project: null };
  });
  assert.equal((await app.request("/api/sessions/spec?path=/etc/passwd")).status, 400);
  assert.equal((await app.request("/api/sessions/spec")).status, 400);

  const local = join(agent, "sessions", "proj", "route.jsonl");
  const relayed = await app.request(`/api/sessions/spec?path=${encodeURIComponent(local)}`, { headers: { [RELAYED_HEADER]: "1" } });
  assert.equal(relayed.status, 200);
  assert.equal((await relayed.json()).read, "not-read");
  assert.equal(calls.length, 0);

  const answer = await app.request(`/api/sessions/spec?path=${encodeURIComponent(local)}`);
  assert.equal(answer.status, 200);
  assert.equal(answer.headers.get("cache-control"), "no-store");
  assert.equal((await answer.json()).read, "ok");
  assert.deepEqual(calls, [local]);
});
