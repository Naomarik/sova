// The project Spec tab's local activity, read from synthetic session files in a temp folder. Each
// test is one rule the page depends on: ownership, one path, the evidence order and the seven
// classifications. No real agent folder and no real transcript is ever read.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { SessionSummary } from "../shared/protocol";
import type { SpecActivityPromise } from "../shared/spec-activity";
import { commandReadOps, isDraftPath, lookedFirstOf, readSessionRecord, readSpecActivity, SESSION_READ_LIMIT } from "./spec-activity";
import { NO_SPEC_HERE } from "./spec-coding-tool";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "spec-activity-test-")));
after(() => rmSync(tmp, { recursive: true, force: true }));

let n = 0;
function workdir(): { root: string; dir: string } {
  const base = join(tmp, `t${n++}`);
  const root = join(base, "proj");
  const dir = join(base, "sessions");
  mkdirSync(join(root, "server"), { recursive: true });
  mkdirSync(dir, { recursive: true });
  for (const file of ["x", "y", "z"]) writeFileSync(join(root, "server", `${file}.ts`), `${file}\n`);
  return { root, dir };
}

interface Entry {
  at?: string;
  message?: Record<string, unknown>;
  raw?: Record<string, unknown>;
}

function writeSession(dir: string, id: string, cwd: string, entries: Entry[], opts: { torn?: boolean } = {}): string {
  const lines = [JSON.stringify({ type: "session", version: 3, id, timestamp: entries[0]?.at ?? "2026-01-01T00:00:00.000Z", cwd })];
  let parent: string | null = null;
  entries.forEach((e, i) => {
    const entryId = `e${i + 1}`;
    const body = e.raw ?? { type: "message", message: e.message };
    lines.push(JSON.stringify({ ...body, id: entryId, parentId: parent, ...(e.at !== undefined ? { timestamp: e.at } : {}) }));
    parent = entryId;
  });
  const path = join(dir, `${id}.jsonl`);
  writeFileSync(path, lines.join("\n") + "\n" + (opts.torn ? '{"type":"message","id":"torn"' : ""));
  return path;
}

function summary(o: {
  id: string;
  path: string;
  cwd: string;
  projectId?: string;
  kind?: "coding" | "folder";
  org?: SessionSummary["org"];
  baton?: SessionSummary["baton"];
  workerSession?: true;
  workerOf?: { id: string; path: string; name?: string };
  lastActiveAt?: string;
  createdAt?: string;
}): SessionSummary {
  return {
    id: o.id,
    path: o.path,
    cwd: o.cwd,
    title: "",
    createdAt: o.createdAt ?? "2026-01-01T00:00:00.000Z",
    lastActiveAt: o.lastActiveAt ?? "2026-12-31T00:00:00.000Z",
    model: null,
    origin: "web",
    archived: false,
    busy: false,
    ...(o.projectId ? { project: { projectId: o.projectId, projectName: "P", kind: o.kind ?? "coding" } } : {}),
    ...(o.org ? { org: o.org } : {}),
    ...(o.baton ? { baton: o.baton } : {}),
    ...(o.workerSession ? { workerSession: true as const } : {}),
    ...(o.workerOf ? { workerOf: o.workerOf } : {}),
  } as SessionSummary;
}

function call(at: string | undefined, id: string, name: string, args: unknown): Entry {
  return { at, message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }] } };
}

function result(at: string | undefined, callId: string, toolName: string, content: unknown, isError = false, details?: unknown): Entry {
  return {
    at,
    message: {
      role: "toolResult",
      toolCallId: callId,
      toolName,
      content: [{ type: "text", text: typeof content === "string" ? content : JSON.stringify(content) }],
      isError,
      ...(details !== undefined ? { details } : {}),
    },
  };
}

/** One assistant entry with several calls, so result order can differ from call order. */
function callMany(at: string | undefined, calls: { id: string; name: string; args: unknown }[]): Entry {
  return { at, message: { role: "assistant", content: calls.map((c) => ({ type: "toolCall", ...c })) } };
}

let seq = 0;
function specPair(atCall: string, atResult: string | undefined, op: string, id: string, answer: unknown, callId = `spec-${++seq}`): Entry[] {
  return [call(atCall, callId, "spec", { op, id }), result(atResult, callId, "spec", answer)];
}

function editPair(atCall: string, atResult: string | undefined, path: string, callId = `edit-${++seq}`): Entry[] {
  return [call(atCall, callId, "edit", { path, edits: [{ oldText: "old-secret", newText: "new-secret" }] }), result(atResult, callId, "edit", "ok")];
}

function userEntry(at: string, text = "hi"): Entry {
  return { at, message: { role: "user", content: [{ type: "text", text }] } };
}

/** One session's own mode snapshot: the active triple a `mode` custom entry carries. */
function modeEntry(at: string, active: { mode?: string; strict?: boolean; minorModes?: string[]; projectModes?: unknown[] } = {}): Entry {
  return {
    at,
    raw: {
      type: "custom",
      customType: "mode",
      data: { active: { version: 1, mode: active.mode ?? "normal", strict: active.strict ?? false, minorModes: active.minorModes ?? [], projectModes: active.projectModes ?? [] } },
    },
  };
}

const B = { id: "promise-b", title: "Promise B", code: ["server/x.ts"] };
const A = { id: "promise-a", title: "Promise A", code: ["server/y.ts"] };
const C = { id: "promise-c", title: "Promise C", code: ["server/z.ts"] };

function passage(id: string, o: { text?: string; complete?: boolean; agreedAt?: string; status?: string; exit?: number; next?: string; empty?: boolean } = {}): Record<string, unknown> {
  const text = o.text ?? "A passage.";
  const total = Buffer.byteLength(text);
  const end = o.complete === false ? Math.max(1, total - 1) : total;
  const item = {
    index: 0,
    id,
    kind: "behavior",
    title: id,
    file: "claims/a.md",
    lines: [1, 2],
    text,
    fragment: { start: 0, end, total, complete: o.complete !== false },
    ...(o.agreedAt ? { agreed: { by: "op", at: o.agreedAt, built: true } } : {}),
  };
  return {
    tool: "sova-spec",
    command: "read",
    exit: o.exit ?? 0,
    status: o.status ?? "done",
    budget: 1024,
    id,
    whole: false,
    counts: { passages: 1 },
    remaining: 0,
    items: o.empty ? [] : [item],
    footer: { named: [] },
    ...(o.next ? { next: o.next } : {}),
    notice: "notice",
  };
}

function tocAnswer(id: string, lineId: string): Record<string, unknown> {
  return {
    tool: "sova-spec",
    command: "toc",
    exit: 0,
    status: "done",
    budget: 1024,
    id,
    seed: { id, title: id },
    lines: [{ id: lineId, title: lineId }],
    counts: { entries: 1 },
    remaining: 0,
    footer: {},
    notice: "notice",
  };
}

async function run(
  rows: readonly SessionSummary[],
  o: { root: string; promises?: readonly { id: string; title: string; code: readonly string[]; mappedSince?: readonly { file: string; revision: string; at: string }[] }[]; since?: string; until?: string; projectId?: string } = { root: "" },
): Promise<Awaited<ReturnType<typeof readSpecActivity>>> {
  return readSpecActivity(
    {
      projectId: o.projectId ?? "p1",
      projectRoot: o.root,
      promises: o.promises ?? [B],
      since: o.since ?? "2026-12-02",
      until: o.until ?? "2026-12-03",
    },
    { listSessions: async () => rows, readSession: readSessionRecord },
  );
}

test("parent-only: the chat's own full read before its edit is one before row", async () => {
  const { root, dir } = workdir();
  const id = "parent-1";
  const path = writeSession(dir, id, root, [
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", B.id, passage(B.id, { agreedAt: "2026-12-01T00:00:00.000Z" })),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  assert.equal(out.activity.read, "ok");
  assert.equal(out.activity.rows.length, 1);
  const row = out.activity.rows[0]!;
  assert.equal(row.promise, B.id);
  assert.equal(row.classification, "before");
  assert.equal(row.actor.kind, "parent");
  assert.equal(row.actor.label, "Chat");
  assert.equal(row.edit.path, "server/x.ts");
  assert.equal(row.passage?.delivery, "whole");
  assert.deepEqual(row.passage?.version, { kind: "agreed", at: "2026-12-01T00:00:00.000Z" });
  assert.equal(out.activity.mappingGaps.length, 0);
  assert.equal(out.activity.unread.length, 0);
  assert.deepEqual(out.activity.actors[0]?.rows, [row.id]);
  assert.equal(out.activity.actors[0]?.counts.before, 1);
});

test("worker-only: a worker is its own actor and its chat is a separate group", async () => {
  const { root, dir } = workdir();
  const parentId = "parent-2";
  const workerId = "worker-2";
  const parentPath = writeSession(dir, parentId, root, []);
  const workerPath = writeSession(dir, workerId, root, [
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", B.id, passage(B.id)),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run(
    [
      summary({ id: parentId, path: parentPath, cwd: root, projectId: "p1" }),
      summary({ id: workerId, path: workerPath, cwd: root, projectId: "p1", workerSession: true, workerOf: { id: parentId, path: parentPath, name: "ag_42" } }),
    ],
    { root },
  );
  assert.equal(out.activity.rows.length, 1);
  const row = out.activity.rows[0]!;
  assert.equal(row.actor.kind, "worker");
  assert.equal(row.actor.label, "Worker 1");
  assert.ok(!row.actor.label.includes("ag_42"));
  assert.ok(row.actor.parent);
  const parentGroup = out.activity.actors.find((g) => g.actor.key === row.actor.parent)!;
  assert.equal(parentGroup.actor.label, "Chat");
  assert.deepEqual(parentGroup.rows, []);
  assert.equal(out.activity.actors.length, 2);
});

test("a worker whose own project is another project never appears in its parent's project", async () => {
  const { root, dir } = workdir();
  const parentId = "parent-3";
  const workerId = "worker-3";
  const parentPath = writeSession(dir, parentId, root, []);
  const workerPath = writeSession(dir, workerId, root, [
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", B.id, passage(B.id)),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run(
    [
      summary({ id: parentId, path: parentPath, cwd: root, projectId: "p1" }),
      summary({ id: workerId, path: workerPath, cwd: root, projectId: "p2", workerSession: true, workerOf: { id: parentId, path: parentPath, name: "ag_42" } }),
    ],
    { root },
  );
  assert.equal(out.activity.read, "ok");
  assert.equal(out.activity.rows.length, 0);
  assert.equal(out.activity.actors.length, 0);
  assert.equal(out.activity.unread.length, 0);
});

test("a worker whose own project is unknown is unread, never its parent's edit", async () => {
  const { root, dir } = workdir();
  const parentId = "parent-4";
  const workerId = "worker-4";
  const parentPath = writeSession(dir, parentId, root, []);
  const workerPath = writeSession(dir, workerId, root, [...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts")]);
  const out = await run(
    [
      summary({ id: parentId, path: parentPath, cwd: root, projectId: "p1" }),
      summary({ id: workerId, path: workerPath, cwd: root, workerSession: true, workerOf: { id: parentId, path: parentPath, name: "ag_42" } }),
    ],
    { root },
  );
  assert.equal(out.activity.read, "ok");
  assert.equal(out.activity.rows.length, 0);
  assert.equal(out.activity.unread.length, 1);
  const u = out.activity.unread[0]!;
  assert.equal(u.why, "session-ownership-unknown");
  assert.equal(u.actor.kind, "worker");
  assert.ok(u.actor.parent);
  assert.equal(out.activity.actors.find((g) => g.actor.key === u.actor.parent)?.actor.label, "Chat");
});

test("a worker deleted from the index but named by its parent reads unknown, never vanished", async () => {
  const { root, dir } = workdir();
  const parentId = "parent-5";
  const gone = join(dir, "gone-worker.jsonl");
  const note = `### ag_01 (worker one) — done\nSession: ${gone}\nModel: faux\n`;
  const parentPath = writeSession(dir, parentId, root, [
    { at: "2026-12-02T09:00:00.000Z", raw: { type: "custom_message", customType: "subagent-complete", display: false, content: note } },
  ]);
  const out = await run([summary({ id: parentId, path: parentPath, cwd: root, projectId: "p1" })], { root });
  assert.equal(out.activity.read, "ok");
  assert.equal(out.activity.rows.length, 0);
  assert.equal(out.activity.unread.length, 1);
  assert.equal(out.activity.unread[0]!.why, "session-missing");
  assert.equal(out.activity.unread[0]!.actor.kind, "worker");
  assert.ok(out.activity.unread[0]!.actor.parent);
});

test("an unconfirmed edit has exactly one visible outcome: a gap, never an observed row", async () => {
  const { root, dir } = workdir();
  const id = "parent-6";
  const path = writeSession(dir, id, root, [call("2026-12-02T10:00:00.000Z", "edit-unconfirmed", "edit", { path: "server/x.ts", edits: [] })]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  assert.equal(out.activity.rows.length, 0);
  assert.equal(out.activity.unread.length, 0);
  assert.equal(out.activity.mappingGaps.length, 1);
  assert.equal(out.activity.mappingGaps[0]!.why, "edit-unconfirmed");
});

test("a confirmed edit with no path, time or project is a mapping gap, not a continue", async () => {
  const { root, dir } = workdir();
  const outside = "parent-7-outside";
  const noTime = "parent-7-no-time";
  const outsidePath = writeSession(dir, outside, root, [...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "../outside/x.ts")]);
  const noTimePath = writeSession(dir, noTime, root, [
    call("2026-12-02T11:00:00.000Z", "edit-no-time", "edit", { path: "server/x.ts", edits: [] }),
    result(undefined, "edit-no-time", "edit", "ok"),
  ]);
  const out = await run(
    [
      summary({ id: outside, path: outsidePath, cwd: root, projectId: "p1" }),
      summary({ id: noTime, path: noTimePath, cwd: root, projectId: "p1" }),
    ],
    { root },
  );
  assert.equal(out.activity.rows.length, 0);
  assert.equal(out.activity.mappingGaps.length, 2);
  assert.deepEqual(new Set(out.activity.mappingGaps.map((g) => g.why)), new Set(["outside-project", "no-time"]));
});

test("one project-relative path: cwd /A/sub editing x is sub/x, never x", async () => {
  const base = join(tmp, `t${n++}`);
  const root = join(base, "A");
  const cwd = join(root, "sub");
  const sessions = join(base, "sessions");
  mkdirSync(join(cwd, "server"), { recursive: true });
  mkdirSync(sessions, { recursive: true });
  writeFileSync(join(cwd, "server", "x.ts"), "x\n");
  const id = "parent-8";
  const path = writeSession(sessions, id, cwd, [...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "x.ts")]);
  const out = await run([summary({ id, path, cwd, projectId: "p1", kind: "folder" })], {
    root,
    promises: [
      { id: "sub-promise", title: "Sub", code: ["sub/x.ts"] },
      { id: "root-promise", title: "Root", code: ["x.ts"] },
    ],
  });
  assert.equal(out.activity.rows.length, 1);
  assert.equal(out.activity.rows[0]!.promise, "sub-promise");
  assert.equal(out.activity.rows[0]!.edit.path, "sub/x.ts");
});

test("a refused read is never a capture and never before", async () => {
  const { root, dir } = workdir();
  const id = "parent-9";
  const refused = { ...passage(B.id), status: "refused", exit: 2, items: [] };
  const path = writeSession(dir, id, root, [
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", B.id, refused),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const row = out.activity.rows[0]!;
  assert.notEqual(row.classification, "before");
  assert.notEqual(row.classification, "none-full-capture");
  assert.equal(row.passage, undefined);
});

test("a failed read ranks below a late delivery", async () => {
  const { root, dir } = workdir();
  const id = "parent-9b";
  const refused = { ...passage(B.id), status: "refused", exit: 2, items: [] };
  const path = writeSession(dir, id, root, [
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", B.id, refused),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
    ...specPair("2026-12-02T11:00:00.000Z", "2026-12-02T11:01:00.000Z", "read", B.id, passage(B.id)),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  assert.equal(out.activity.rows[0]!.classification, "after");
});

test("a torn record after a full passage is incomplete, not before", async () => {
  const { root, dir } = workdir();
  const id = "parent-10";
  const path = writeSession(
    dir,
    id,
    root,
    [
      ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", B.id, passage(B.id)),
      ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
    ],
    { torn: true },
  );
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  assert.equal(out.activity.rows[0]!.classification, "incomplete-record");
});

test("a late delivery is not absence: unrelated read, edit B, then read B is after", async () => {
  const { root, dir } = workdir();
  const id = "parent-11";
  const path = writeSession(dir, id, root, [
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", A.id, passage(A.id)),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
    ...specPair("2026-12-02T11:00:00.000Z", "2026-12-02T11:01:00.000Z", "read", B.id, passage(B.id)),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  assert.equal(out.activity.rows[0]!.classification, "after");
});

test("an edit's result day, not its call day, places it in the interval", async () => {
  const { root, dir } = workdir();
  const id = "parent-12";
  const path = writeSession(dir, id, root, [...editPair("2026-12-01T23:59:00.000Z", "2026-12-02T00:00:30.000Z", "server/x.ts")]);
  const row = summary({ id, path, cwd: root, projectId: "p1" });
  const onDec2 = await run([row], { root });
  assert.equal(onDec2.activity.rows.length, 1);
  assert.equal(onDec2.activity.rows[0]!.edit.at, "2026-12-02T00:00:30.000Z");
  const onDec1 = await run([row], { root, since: "2026-12-01", until: "2026-12-02" });
  assert.equal(onDec1.activity.rows.length, 0);
});

test("the interval includes its start and excludes its end", async () => {
  const { root, dir } = workdir();
  const id = "parent-13";
  const path = writeSession(dir, id, root, [
    ...editPair("2026-12-01T23:00:00.000Z", "2026-12-02T00:00:00.000Z", "server/x.ts"),
    ...editPair("2026-12-02T23:00:00.000Z", "2026-12-03T00:00:00.000Z", "server/z.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], {
    root,
    promises: [B, C],
    since: "2026-12-02T00:00:00.000Z",
    until: "2026-12-03T00:00:00.000Z",
  });
  assert.equal(out.activity.rows.length, 1);
  assert.equal(out.activity.rows[0]!.promise, B.id);
  assert.equal(out.activity.rows[0]!.edit.at, "2026-12-02T00:00:00.000Z");
});

test("title only: a contents result names the promise but returns no passage", async () => {
  const { root, dir } = workdir();
  const id = "parent-14";
  const path = writeSession(dir, id, root, [
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "toc", A.id, tocAnswer(A.id, B.id)),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const row = out.activity.rows[0]!;
  assert.equal(row.classification, "title-only");
  assert.equal(row.passage?.delivery, "title-only");
  assert.equal(row.passage?.version, null);
});

test("none with full capture: a complete read of another promise before the edit held no passage", async () => {
  const { root, dir } = workdir();
  const id = "parent-15";
  const path = writeSession(dir, id, root, [
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", A.id, passage(A.id)),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  assert.equal(out.activity.rows[0]!.classification, "none-full-capture");
  assert.equal(out.activity.rows[0]!.passage, undefined);
});

test("partial: a paged read's clipped first fragment is partial, not failed", async () => {
  const { root, dir } = workdir();
  const id = "parent-16";
  const clipped = passage(B.id, { status: "more", exit: 1, next: "next-token", complete: false });
  const path = writeSession(dir, id, root, [
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", B.id, clipped),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const row = out.activity.rows[0]!;
  assert.equal(row.classification, "partial");
  assert.equal(row.passage?.delivery, "clipped");
});

test("read is ok with one readable candidate and not-read with none", async () => {
  const { root, dir } = workdir();
  const okId = "parent-17-ok";
  const okPath = writeSession(dir, okId, root, []);
  const ok = await run([summary({ id: okId, path: okPath, cwd: root, projectId: "p1" })], { root });
  assert.equal(ok.activity.read, "ok");
  const missing = await run([summary({ id: "gone-17", path: join(dir, "gone-17.jsonl"), cwd: root, projectId: "p1" })], { root });
  assert.equal(missing.activity.read, "not-read");
  assert.ok(missing.activity.why);
  const none = await run([], { root });
  assert.equal(none.activity.read, "not-read");
  assert.ok(none.activity.why);
});

test("no session branch outlives the callback: only projections are returned", async () => {
  const { root, dir } = workdir();
  const id = "parent-18";
  const path = writeSession(dir, id, root, [
    { at: "2026-12-02T08:00:00.000Z", message: { role: "user", content: [{ type: "text", text: "TOP-SECRET-CONVERSATION" }] } },
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", B.id, passage(B.id, { text: "SECRET_PASSAGE" })),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const text = JSON.stringify(out);
  for (const secret of ["TOP-SECRET-CONVERSATION", "SECRET_PASSAGE", "old-secret", "new-secret", id, dir, root]) {
    assert.ok(!text.includes(secret), `the answer must not carry ${secret}`);
  }
  const keys = new Set<string>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) for (const x of v) walk(x);
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) {
      keys.add(k);
      walk(x);
    }
  };
  walk(out);
  for (const key of ["branch", "entries", "record"]) assert.ok(!keys.has(key), `the answer must not carry ${key}`);
});

function alignDetails(decision: {
  id?: string;
  text?: string;
  by?: string;
  recordedBy?: string;
  at: string;
  reason?: string;
  reasonBy?: string;
  recommendation?: string;
  rationale?: string;
  recommendedBy?: string;
  decidedByModel?: string;
  recordedByModel?: string;
  basis?: string;
  target?: string;
  chosenOption?: string;
}): Record<string, unknown> {
  const d = {
    ...(decision.id ? { id: decision.id } : {}),
    text: decision.text ?? "Use A.",
    ask: "Which way?",
    basis: decision.basis ?? "stated",
    ...(decision.by ? { by: decision.by } : {}),
    ...(decision.reason ? { reason: decision.reason } : {}),
    ...(decision.reasonBy ? { reasonBy: decision.reasonBy } : {}),
    ...(decision.recommendation ? { recommendation: decision.recommendation } : {}),
    ...(decision.rationale ? { rationale: decision.rationale } : {}),
    ...(decision.recommendedBy ? { recommendedBy: decision.recommendedBy } : {}),
    ...(decision.decidedByModel ? { decidedByModel: decision.decidedByModel } : {}),
    ...(decision.recordedByModel ? { recordedByModel: decision.recordedByModel } : {}),
    recordedBy: decision.recordedBy ?? "agent",
    at: decision.at,
    ...(decision.target ? { target: decision.target } : {}),
    ...(decision.chosenOption ? { chosenOption: decision.chosenOption } : {}),
  };
  return {
    v: 1,
    changes: [{ kind: "decided", q: "q1" }],
    line: "q1 decided",
    doc: {
      id: "al_1",
      title: "A plan",
      summary: "The plan.",
      findings: [{ id: "f1", text: "A finding." }],
      approach: [{ id: "a1", text: "An approach." }],
      rejected: [],
      questions: [
        {
          id: "q1",
          topic: "Topic",
          ask: "Which way?",
          recommendation: { choice: "A", why: "Because." },
          ...(decision.target ? { spec: decision.target } : {}),
          decision: d,
        },
      ],
      phase: "open",
      next: { f: 1, a: 1, x: 0, q: 1 },
      rev: 1,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    },
  };
}

function alignEntry(at: string | undefined, details: Record<string, unknown>, callId = `align-${++seq}`): Entry {
  return {
    at,
    message: {
      role: "toolResult",
      toolCallId: callId,
      toolName: "align",
      content: [{ type: "text", text: "created" }],
      isError: false,
      details,
    },
  };
}

test("a decision with no edits is returned, outside the period too, and makes no edit row", async () => {
  const { root, dir } = workdir();
  const id = "parent-19";
  const details = alignDetails({
    id: "dec_00000000-0000-4000-8000-000000000001",
    at: "2026-12-01T09:00:00.000Z",
    target: "promise-b",
  });
  const path = writeSession(dir, id, root, [alignEntry("2026-12-01T09:00:01.000Z", details)]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  assert.equal(out.activity.read, "ok");
  assert.equal(out.activity.rows.length, 0);
  assert.equal(out.activity.mappingGaps.length, 0);
  assert.equal(out.activity.actors.length, 0);
  assert.equal(out.decisions.read, "ok");
  if (out.decisions.read !== "ok") return;
  assert.equal(out.decisions.decisions.length, 1);
  const d = out.decisions.decisions[0]!;
  assert.equal(d.statement, "Use A.");
  assert.equal(d.promise, "promise-b");
  assert.equal(d.at, "2026-12-01T09:00:00.000Z");
});

test("an unsafe stored decision value is withheld, never copied to the page", async () => {
  const { root, dir } = workdir();
  const id = "parent-20";
  const details = alignDetails({
    id: "dec_00000000-0000-4000-8000-000000000002",
    text: "line one\nline two",
    by: "al_1",
    recordedBy: "ag_42",
    at: "2026-12-02T09:00:00.000Z",
    reason: "see /home/u/notes",
    target: "/home/u/secret",
  });
  const path = writeSession(dir, id, root, [alignEntry("2026-12-02T09:00:01.000Z", details)]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const text = JSON.stringify(out);
  for (const secret of ["line two", "al_1", "ag_42", "/home/"]) assert.ok(!text.includes(secret), `the answer must not carry ${secret}`);
  if (out.decisions.read !== "ok") return assert.fail("the decision part should be readable");
  assert.equal(out.decisions.decisions.length, 1);
  const d = out.decisions.decisions[0]!;
  assert.equal(d.statement, undefined);
  assert.equal(d.by, undefined);
  assert.equal(d.recordedBy, undefined);
  assert.equal(d.reason, undefined);
  assert.equal(d.promise, null);
});

test("the new tradeoff fields pass the decision boundary with their own attribution, never inferred from the session", async () => {
  const { root, dir } = workdir();
  const id = "parent-21";
  const details = alignDetails({
    id: "dec_00000000-0000-4000-8000-000000000003",
    text: "Use B.",
    basis: "delegated",
    at: "2026-12-03T09:00:00.000Z",
    reason: "B fits the budget",
    reasonBy: "zai/glm-5.3",
    recommendation: "A",
    rationale: "A is cheaper",
    recommendedBy: "zai/glm-5.3",
    decidedByModel: "zai/glm-5.3",
    recordedByModel: "openai/gpt-5.2",
  });
  const path = writeSession(dir, id, root, [alignEntry("2026-12-03T09:00:01.000Z", details)]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  if (out.decisions.read !== "ok") return assert.fail("the decision part should be readable");
  const d = out.decisions.decisions[0]!;
  assert.deepEqual(
    [d.statement, d.basis, d.by, d.reason, d.reasonBy, d.recommendation, d.rationale, d.recommendedBy, d.decidedByModel, d.recordedByModel],
    ["Use B.", "delegated", undefined, "B fits the budget", "zai/glm-5.3", "A", "A is cheaper", "zai/glm-5.3", "zai/glm-5.3", "openai/gpt-5.2"],
  );
  // No attribution is invented from the session or the chat's model.
  assert.equal(d.recordedBy, "agent");
});

test("unsafe recommendation, rationale and reason values are withheld at the boundary; safe companions stay", async () => {
  const { root, dir } = workdir();
  const first = "parent-22", second = "parent-23";
  const unsafe = alignDetails({
    id: "dec_00000000-0000-4000-8000-000000000004",
    text: "Use B.",
    basis: "delegated",
    at: "2026-12-04T09:00:00.000Z",
    reason: "see /home/u/notes",
    reasonBy: "ag_42",
    recommendation: "Use ag_1",
    rationale: "Because /home/u/notes",
    recommendedBy: "zai/glm-5.3",
    decidedByModel: "zai/glm-5.3",
    recordedByModel: "zai/glm-5.3",
  });
  const partial = alignDetails({
    id: "dec_00000000-0000-4000-8000-000000000005",
    text: "Use C.",
    basis: "delegated",
    at: "2026-12-04T09:05:00.000Z",
    recommendation: "A",
    rationale: "see /home/u/notes",
    recommendedBy: "zai/glm-5.3",
  });
  const one = writeSession(dir, first, root, [alignEntry("2026-12-04T09:00:01.000Z", unsafe)]);
  const two = writeSession(dir, second, root, [alignEntry("2026-12-04T09:05:01.000Z", partial)]);
  const out = await run([summary({ id: first, path: one, cwd: root, projectId: "p1" }), summary({ id: second, path: two, cwd: root, projectId: "p1" })], { root });
  const text = JSON.stringify(out);
  for (const secret of ["/home/", "ag_1", "ag_42"]) assert.ok(!text.includes(secret), `the answer must not carry ${secret}`);
  if (out.decisions.read !== "ok") return assert.fail("the decision part should be readable");
  const b = out.decisions.decisions.find((d) => d.statement === "Use B.")!;
  assert.deepEqual([b.reason, b.reasonBy, b.recommendation, b.rationale, b.recommendedBy], [undefined, undefined, undefined, undefined, undefined]);
  assert.deepEqual([b.basis, b.decidedByModel, b.recordedByModel], ["delegated", "zai/glm-5.3", "zai/glm-5.3"]);
  const c = out.decisions.decisions.find((d) => d.statement === "Use C.")!;
  assert.deepEqual([c.recommendation, c.recommendedBy, c.rationale], ["A", "zai/glm-5.3", undefined]);
});

test("decisions from baton sessions, including feature request chats, never reach the project read", async () => {
  const { root, dir } = workdir();
  const plain = "parent-24", baton = "parent-25", offer = "parent-26";
  const plan = (id: string, at: string, recommendation = "PRIVATE RECO beta") => alignDetails({
    id,
    text: "OWNER PRIVATE PHRASE alpha",
    basis: "delegated",
    at,
    reason: "PRIVATE REASON delta",
    recommendation,
    rationale: "PRIVATE WHY gamma",
    recommendedBy: "zai/glm-5.3",
  });
  const own = writeSession(dir, plain, root, [alignEntry("2026-12-05T09:00:01.000Z", alignDetails({ id: "dec_00000000-0000-4000-8000-000000000010", text: "Public decision", at: "2026-12-05T09:00:00.000Z", recommendation: "Public reco" }))]);
  const chat = writeSession(dir, baton, root, [alignEntry("2026-12-05T09:01:01.000Z", plan("dec_00000000-0000-4000-8000-000000000011", "2026-12-05T09:01:00.000Z"))]);
  const gather = writeSession(dir, offer, root, [alignEntry("2026-12-05T09:02:01.000Z", plan("dec_00000000-0000-4000-8000-000000000012", "2026-12-05T09:02:00.000Z", "OFFER PRIVATE epsilon"))]);
  const org = { orgId: "o1", orgName: "Org", projectId: "p1", projectName: "P" };
  const out = await run([
    summary({ id: plain, path: own, cwd: root, projectId: "p1" }),
    summary({ id: baton, path: chat, cwd: root, projectId: "p1", org: { ...org, kind: "gathering" }, baton: { holder: "Owner", state: "open" } }),
    summary({ id: offer, path: gather, cwd: root, projectId: "p1", org: { ...org, kind: "offer" } }),
  ], { root });
  if (out.decisions.read !== "ok") return assert.fail("the decision part should be readable");
  assert.deepEqual(out.decisions.decisions.map((d) => d.statement), ["Public decision"]);
  const json = JSON.stringify(out);
  for (const secret of ["OWNER PRIVATE PHRASE", "PRIVATE RECO", "PRIVATE WHY", "PRIVATE REASON", "OFFER PRIVATE"]) assert.ok(!json.includes(secret), secret);
});

test("no session branch outlives the callback: the peak outstanding is the read limit, never all sessions", async () => {
  const { root, dir } = workdir();
  const count = SESSION_READ_LIMIT + 4;
  const rows: SessionSummary[] = [];
  for (let i = 0; i < count; i++) {
    const id = `peak-${i}`;
    const path = writeSession(dir, id, root, [
      { at: "2026-12-02T09:00:00.000Z", message: { role: "user", content: [{ type: "text", text: "hi" }] } },
    ]);
    rows.push(summary({ id, path, cwd: root, projectId: "p1" }));
  }
  let outstanding = 0;
  let peak = 0;
  const tracked = async (path: string) => {
    outstanding++;
    peak = Math.max(peak, outstanding);
    const record = await readSessionRecord(path);
    let seen = 0;
    let finished = false;
    const finish = (): void => {
      if (finished) return;
      finished = true;
      outstanding--;
    };
    const branch = new Proxy(record.branch, {
      get(target, prop, receiver) {
        if (prop === "length" && target.length === 0) {
          finish();
          return 0;
        }
        if (typeof prop === "string" && /^\d+$/.test(prop)) {
          seen++;
          if (seen >= target.length * 2) finish();
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    return { ...record, branch };
  };
  const out = await readSpecActivity(
    { projectId: "p1", projectRoot: root, promises: [B], since: "2026-12-02", until: "2026-12-03" },
    { listSessions: async () => rows, readSession: tracked },
  );
  assert.equal(out.activity.read, "ok");
  assert.ok(peak >= 1);
  assert.ok(peak <= SESSION_READ_LIMIT, `peak ${peak} must stay within the read limit`);
  assert.ok(peak < rows.length, `peak ${peak} must be less than all ${rows.length} sessions`);
});

test("adoption: a first turn with spec off inside the period is an adoption row and a rule-use gap", async () => {
  const { root, dir } = workdir();
  const id = "parent-21";
  const path = writeSession(dir, id, root, [
    modeEntry("2026-12-02T08:00:00.000Z"),
    userEntry("2026-12-02T09:00:00.000Z", "a private first message"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  assert.equal(out.activity.read, "ok");
  assert.equal(out.activity.rows.length, 0);
  assert.equal(out.activity.adoption.length, 1);
  const a = out.activity.adoption[0]!;
  assert.equal(a.id, "ad1");
  assert.equal(a.firstTurnAt, "2026-12-02T09:00:00.000Z");
  assert.deepEqual(a.mode, { spec: false, rest: "normal" });
  assert.equal(out.activity.mappingGaps.length, 1);
  const gap = out.activity.mappingGaps[0]!;
  assert.equal(gap.actor.key, a.actor.key);
  assert.equal(gap.at, undefined);
  assert.equal(gap.why, undefined);
  assert.ok(!JSON.stringify(out).includes("a private first message"));
});

test("adoption: spec on at the first turn is spec true, and no recorded mode is unknown, never a default", async () => {
  const { root, dir } = workdir();
  const onId = "parent-22-on";
  const onPath = writeSession(dir, onId, root, [
    modeEntry("2026-12-02T08:00:00.000Z", { minorModes: ["spec"] }),
    userEntry("2026-12-02T09:00:00.000Z"),
  ]);
  const on = await run([summary({ id: onId, path: onPath, cwd: root, projectId: "p1" })], { root });
  assert.deepEqual(on.activity.adoption[0]?.mode, { spec: true, rest: "normal" });

  const unrecordedId = "parent-22-unknown";
  const unrecordedPath = writeSession(dir, unrecordedId, root, [userEntry("2026-12-02T09:00:00.000Z")]);
  const unrecorded = await run([summary({ id: unrecordedId, path: unrecordedPath, cwd: root, projectId: "p1" })], { root });
  assert.equal(unrecorded.activity.adoption.length, 1);
  assert.ok(!("mode" in unrecorded.activity.adoption[0]!), "no mode entry is unknown, not a default");
});

test("adoption: a first turn before the period is not counted, even when the session is active in it", async () => {
  const { root, dir } = workdir();
  const id = "parent-23";
  const path = writeSession(dir, id, root, [
    modeEntry("2026-12-01T22:00:00.000Z"),
    userEntry("2026-12-01T23:00:00.000Z"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  assert.equal(out.activity.read, "ok");
  assert.equal(out.activity.adoption.length, 0);
  assert.equal(out.activity.mappingGaps.length, 0);
  assert.equal(out.activity.actors.length, 0);
});

test("rule use: a promise whose edited file already mapped it is pre-existing", async () => {
  const { root, dir } = workdir();
  const id = "parent-24";
  const path = writeSession(dir, id, root, [
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const sessions = [summary({ id, path, cwd: root, projectId: "p1" })];
  const mapped = await run(sessions, {
    root,
    promises: [{ ...B, mappedSince: [{ file: "server/x.ts", revision: "rev-1", at: "2026-12-01T00:00:00.000Z" }] }],
  });
  assert.equal(mapped.activity.rows[0]!.preExisting, true);
  const atEdit = await run(sessions, {
    root,
    promises: [{ ...B, mappedSince: [{ file: "server/x.ts", revision: "rev-1", at: "2026-12-02T10:01:00.000Z" }] }],
  });
  assert.equal(atEdit.activity.rows[0]!.preExisting, true, "a mapping exactly at the edit already existed");
});

test("rule use: re-agreement after the edit still reads pre-existing, because the record's agreement is restamped", async () => {
  const { root, dir } = workdir();
  const id = "parent-24-restamped";
  const path = writeSession(dir, id, root, [
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  // The current record was re-agreed after the edit; its restamped agreement must never be read as existence.
  const restamped = {
    ...B,
    mappedSince: [{ file: "server/x.ts", revision: "rev-1", at: "2026-12-01T00:00:00.000Z" }],
    agreedAt: "2026-12-03T00:00:00.000Z",
  } as unknown as SpecActivityPromise;
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root, promises: [restamped] });
  assert.equal(out.activity.rows[0]!.preExisting, true);
});

test("rule use: a file the promise only started mapping after the edit is not pre-existing", async () => {
  const { root, dir } = workdir();
  const id = "parent-24-added-file";
  const path = writeSession(dir, id, root, [
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], {
    root,
    promises: [{ ...B, mappedSince: [
      { file: "server/y.ts", revision: "rev-1", at: "2026-12-01T00:00:00.000Z" },
      { file: "server/x.ts", revision: "rev-2", at: "2026-12-03T00:00:00.000Z" },
    ] }],
  });
  assert.equal(out.activity.rows[0]!.preExisting, false, "the promise existed, but this file did not map it yet");
});

test("rule use: a landless history is unknown, and so is one with no mapping at or before the edit", async () => {
  const { root, dir } = workdir();
  const id = "parent-24-unknown";
  const path = writeSession(dir, id, root, [
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const sessions = [summary({ id, path, cwd: root, projectId: "p1" })];
  const landless = await run(sessions, { root, promises: [B] });
  assert.equal(landless.activity.rows[0]!.preExisting, null);
  const later = await run(sessions, {
    root,
    promises: [{ ...B, mappedSince: [{ file: "server/x.ts", revision: "rev-1", at: "2026-12-03T00:00:00.000Z" }] }],
  });
  assert.equal(later.activity.rows[0]!.preExisting, null, "no landed revision covers the edit's time");
});

test("handoff: a brief naming the promise attaches it, its own passage is independent, neither is unknown", async () => {
  const { root, dir } = workdir();
  const parentId = "parent-25";
  const parentPath = writeSession(dir, parentId, root, []);
  const parent = summary({ id: parentId, path: parentPath, cwd: root, projectId: "p1" });
  const worker = (name: string, path: string) => summary({
    id: name, path, cwd: root, projectId: "p1", workerSession: true,
    workerOf: { id: parentId, path: parentPath, name: "ag_42" },
  });

  const attachedId = "worker-25-attached";
  const attachedPath = writeSession(dir, attachedId, root, [
    userEntry("2026-12-02T08:00:00.000Z", "Please map promise-b."),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const attached = await run([parent, worker(attachedId, attachedPath)], { root });
  assert.equal(attached.activity.rows[0]!.actor.kind, "worker");
  assert.equal(attached.activity.rows[0]!.handoff, "attached");

  const independentId = "worker-25-independent";
  const independentPath = writeSession(dir, independentId, root, [
    userEntry("2026-12-02T08:00:00.000Z", "Do the assigned work."),
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", B.id, passage(B.id)),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const independent = await run([parent, worker(independentId, independentPath)], { root });
  assert.equal(independent.activity.rows[0]!.handoff, "independent");

  const unknownId = "worker-25-unknown";
  const unknownPath = writeSession(dir, unknownId, root, [
    userEntry("2026-12-02T08:00:00.000Z", "Do the assigned work."),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const unknown = await run([parent, worker(unknownId, unknownPath)], { root });
  assert.equal(unknown.activity.rows[0]!.handoff, "unknown");
});

test("handoff: a longer id in the brief never attaches a shorter promise id", async () => {
  const { root, dir } = workdir();
  const parentId = "parent-26";
  const parentPath = writeSession(dir, parentId, root, []);
  const P1 = { id: "promise-1", title: "Promise One", code: ["server/x.ts"] };
  const workerId = "worker-26";
  const workerPath = writeSession(dir, workerId, root, [
    userEntry("2026-12-02T08:00:00.000Z", "Finish the promise-10 work."),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run(
    [summary({ id: parentId, path: parentPath, cwd: root, projectId: "p1" }), summary({
      id: workerId, path: workerPath, cwd: root, projectId: "p1", workerSession: true,
      workerOf: { id: parentId, path: parentPath, name: "ag_42" },
    })],
    { root, promises: [P1] },
  );
  assert.equal(out.activity.rows[0]!.handoff, "unknown");
});

test("handoff: a title-only read is no delivery, so the worker's handoff is unknown", async () => {
  const { root, dir } = workdir();
  const parentId = "parent-27";
  const parentPath = writeSession(dir, parentId, root, []);
  const workerId = "worker-27";
  const workerPath = writeSession(dir, workerId, root, [
    userEntry("2026-12-02T08:00:00.000Z", "Do the assigned work."),
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "toc", B.id, tocAnswer(B.id, "some-line")),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run(
    [summary({ id: parentId, path: parentPath, cwd: root, projectId: "p1" }), summary({
      id: workerId, path: workerPath, cwd: root, projectId: "p1", workerSession: true,
      workerOf: { id: parentId, path: parentPath, name: "ag_42" },
    })],
    { root },
  );
  assert.equal(out.activity.rows[0]!.handoff, "unknown", "only a title was returned, so nothing was delivered");
});

test("handoff: a parent row never carries a worker's handoff field", async () => {
  const { root, dir } = workdir();
  const id = "parent-26";
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-02T08:00:00.000Z", "Map promise-b."),
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", B.id, passage(B.id)),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const row = out.activity.rows[0]!;
  assert.equal(row.actor.kind, "parent");
  assert.ok(!("handoff" in row));
});

test("not-read keeps unread actors and reasons, including a worker whose ownership is unknown", async () => {
  const { root, dir } = workdir();
  const parentId = "parent-28";
  const workerId = "worker-28";
  const parentPath = join(dir, `${parentId}.jsonl`); // never written: the record is gone
  const workerPath = join(dir, `${workerId}.jsonl`);
  const out = await run([
    summary({ id: parentId, path: parentPath, cwd: root, projectId: "p1" }),
    summary({ id: workerId, path: workerPath, cwd: root, workerSession: true, workerOf: { id: parentId, path: parentPath, name: "ag_42" } }),
  ], { root });
  assert.equal(out.activity.read, "not-read");
  assert.ok(out.activity.why);
  assert.equal(out.activity.adoption.length, 0);
  assert.equal(out.activity.rows.length, 0);
  assert.equal(out.activity.unread.length, 2);
  assert.deepEqual(out.activity.unread.map((u) => u.why).sort(), ["session-missing", "session-ownership-unknown"]);
  const keys = new Set(out.activity.unread.map((u) => u.actor.key));
  assert.equal(keys.size, 2, "each unread actor keeps its own response-local key");
  assert.ok(out.activity.unread.some((u) => u.actor.kind === "worker" && u.actor.parent && keys.has(u.actor.parent)));
  assert.deepEqual(out.activity.unknownFirstTurn, []);
  assert.equal(out.decisions.read, "not-read");
});

test("unknownFirstTurn: a readable session with no observable first turn is listed apart, never in adoption", async () => {
  const { root, dir } = workdir();
  const id = "parent-29";
  const path = writeSession(dir, id, root, [modeEntry("2026-12-02T08:00:00.000Z")]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  assert.equal(out.activity.read, "ok");
  assert.equal(out.activity.adoption.length, 0);
  assert.equal(out.activity.rows.length, 0);
  assert.equal(out.activity.mappingGaps.length, 0);
  assert.equal(out.activity.unknownFirstTurn?.length, 1);
  const actor = out.activity.unknownFirstTurn[0]!;
  assert.equal(actor.kind, "parent");
  assert.equal(actor.label, "Chat");
  assert.ok(!JSON.stringify(out).includes(id), "the actor is response-local, never the session id");
});

test("unknownFirstTurn: a first user turn before the period is placeable, not an unknown turn", async () => {
  const { root, dir } = workdir();
  const id = "parent-30";
  const path = writeSession(dir, id, root, [
    modeEntry("2026-12-01T22:00:00.000Z"),
    userEntry("2026-12-01T23:00:00.000Z"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  assert.equal(out.activity.read, "ok");
  assert.equal(out.activity.adoption.length, 0);
  assert.equal(out.activity.unknownFirstTurn?.length, 0);
});

test("Spec use: a resumed unmapped zero-call editor and a successful editor give 1/2 before and 0.5 tool calls", async () => {
  const { root, dir } = workdir();
  const resumedId = "parent-31-resumed";
  const resumedPath = writeSession(dir, resumedId, root, [
    modeEntry("2026-12-01T09:00:00.000Z", { minorModes: ["spec"] }),
    userEntry("2026-12-01T10:00:00.000Z"),
    ...editPair("2026-12-02T11:00:00.000Z", "2026-12-02T11:01:00.000Z", "server/y.ts"),
  ]);
  const successId = "parent-31-success";
  const successPath = writeSession(dir, successId, root, [
    modeEntry("2026-12-02T07:00:00.000Z"),
    userEntry("2026-12-02T08:00:00.000Z"),
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", B.id, passage(B.id)),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([
    summary({ id: resumedId, path: resumedPath, cwd: root, projectId: "p1" }),
    summary({ id: successId, path: successPath, cwd: root, projectId: "p1" }),
  ], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the Spec use read should be readable");
  assert.equal(use.sessions.length, 2);
  assert.equal(use.totals.editingSessions, 2);
  assert.equal(use.totals.resumedSessions, 1);
  assert.equal(use.totals.zeroCallSessions, 1);
  assert.equal(use.totals.answeredSessions, 1);
  assert.equal(use.totals.lookedFirstSessions, 1);
  assert.equal(use.totals.averageToolCalls, 0.5);
  const resumed = use.sessions.find((u) => u.resumed)!;
  assert.equal(resumed.firstTurn, "before");
  assert.deepEqual(resumed.mode, { spec: true, rest: "normal" }, "the mode at the first turn is kept for a resumed session");
  assert.equal(resumed.startedNew, false);
  assert.equal(resumed.zeroCalls, true);
  assert.equal(resumed.lookedFirst, "no");
  assert.equal(resumed.toolCalls, 0);
  assert.equal(resumed.mappedPromises, 0);
  const success = use.sessions.find((u) => u.startedNew)!;
  assert.equal(success.firstTurn, "in-period");
  assert.deepEqual(success.mode, { spec: false, rest: "normal" });
  assert.equal(success.resumed, false);
  assert.equal(success.zeroCalls, false);
  assert.equal(success.toolCalls, 1);
  assert.equal(success.toolAnswered, 1);
  assert.equal(success.lookedFirst, "before");
  assert.equal(out.activity.adoption.length, 1, "a resumed session is not a new adoption row");
  assert.ok(!JSON.stringify(use).includes(resumedId), "the use row never carries a session id");
  assert.ok(!JSON.stringify(use).includes(root), "the use row never carries a host path");
});

test("Spec use: a missing attempt then a successful retry before the edit counts before, with two unknowns and incomplete delivery", async () => {
  const { root, dir } = workdir();
  const id = "parent-32";
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-02T07:00:00.000Z"),
    call("2026-12-02T08:00:00.000Z", "unknown-early", "spec", { op: "read", id: B.id }),
    ...specPair("2026-12-02T08:01:00.000Z", "2026-12-02T08:02:00.000Z", "read", B.id, passage(B.id), "answer-early"),
    ...editPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "server/x.ts"),
    call("2026-12-02T10:00:00.000Z", "failed", "spec", { op: "read", id: B.id }),
    result("2026-12-02T10:01:00.000Z", "failed", "spec", "refused", true),
    call("2026-12-02T11:00:00.000Z", "unknown-late", "spec", { op: "read", id: B.id }),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the Spec use read should be readable");
  const row = use.sessions[0]!;
  assert.equal(row.toolCalls, 4);
  assert.equal(row.toolAnswered, 1);
  assert.equal(row.toolFailed, 1);
  assert.equal(row.toolUnknown, 2);
  assert.equal(row.firstAnswerAt, "2026-12-02T08:02:00.000Z");
  assert.equal(row.lookedFirst, "before", "the successful retry answered before the edit, even though two earlier/later attempts are unknown");
  assert.equal(row.lookedFirstWhy, undefined);
  assert.equal(row.answersBeforeFirstEdit, 1);
  assert.equal(out.activity.rows[0]!.classification, "incomplete-record", "the missing tool result before the edit keeps the existing incomplete delivery, even though the row holds the tool answer");
});

test("Spec use: every tool call failing without a command reads no look, never unknown", async () => {
  const { root, dir } = workdir();
  const id = "parent-33";
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    call("2026-12-02T09:00:00.000Z", "failed", "spec", { op: "read", id: B.id }),
    result("2026-12-02T09:01:00.000Z", "failed", "spec", "refused", true),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the Spec use read should be readable");
  const row = use.sessions[0]!;
  assert.equal(row.toolCalls, 1);
  assert.equal(row.toolFailed, 1);
  assert.equal(row.toolAnswered, 0);
  assert.equal(row.lookedFirst, "no");
  assert.equal(row.answersBeforeFirstEdit, 0);
  assert.equal(row.firstAnswerAt, undefined);
});

test("Spec use: command attempts are counted per invocation, apart from tool calls, and never deliver", async () => {
  assert.deepEqual(commandReadOps('node "$core/sova-spec.mjs" read \'§a/b\' --root . --json'), ["read"]);
  assert.deepEqual(commandReadOps("echo 'node sova-spec.mjs read §a/b'"), [], "an echo is not a run");
  assert.deepEqual(commandReadOps("node sova-spec.mjs read a; node sova-spec.mjs where b"), ["read", "where"]);
  assert.deepEqual(commandReadOps("SOVA_SPEC_CORE=x node --import tsx ./sova-spec.mjs impact '§a/b'"), ["impact"]);
  assert.deepEqual(commandReadOps('for id in a b; do node sova-spec.mjs read "$id"; done'), ["read"]);
  assert.deepEqual(commandReadOps("node sova-spec.mjs census --changed"), [], "a census is not a reading command");

  const { root, dir } = workdir();
  const id = "parent-34";
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    call("2026-12-02T09:00:00.000Z", "cmd-1", "bash", { command: 'node "$core/sova-spec.mjs" read \'§promise-b\' --root .' }),
    result("2026-12-02T09:01:00.000Z", "cmd-1", "bash", JSON.stringify(passage(B.id))),
    call("2026-12-02T09:02:00.000Z", "cmd-2", "bash", { command: 'node "$core/sova-spec.mjs" read a; node "$core/sova-spec.mjs" where b' }),
    result("2026-12-02T09:03:00.000Z", "cmd-2", "bash", "not an answer", false, { exitCode: 1 }),
    call("2026-12-02T09:04:00.000Z", "cmd-3", "bash", { command: 'node "$core/sova-spec.mjs" read \'§promise-b\'' }),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the Spec use read should be readable");
  const row = use.sessions[0]!;
  assert.equal(row.toolCalls, 0);
  assert.equal(row.commandAttempts, 4, "cmd-2 holds two reading invocations");
  assert.equal(row.commandUnconfirmed, 1);
  assert.equal(row.commandFailed, 0, "the compound call's failure is not charged to either invocation");
  assert.equal(row.commandUnknown, 3);
  assert.equal(row.lookedFirst, "unknown", "a command's answer is never a confirmed look");
  assert.equal(row.lookedFirstWhy, "command-unconfirmed");
  assert.equal(row.looked, false);
  assert.equal(out.activity.rows[0]!.classification, "unknown", "a command's output is never a delivery");
  assert.ok(!JSON.stringify(use).includes("sova-spec.mjs"), "command text never reaches the wire");
  assert.ok(!JSON.stringify(use).includes("promise-b"), "a command's output text never reaches the wire");
});

test("Spec use: a command with no result is unknown, not failed or unconfirmed", async () => {
  const { root, dir } = workdir();
  const id = "parent-35";
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    call("2026-12-02T09:00:00.000Z", "cmd-missing", "bash", { command: 'node "$core/sova-spec.mjs" read \'§promise-b\'' }),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the Spec use read should be readable");
  const row = use.sessions[0]!;
  assert.equal(row.commandAttempts, 1);
  assert.equal(row.commandUnknown, 1);
  assert.equal(row.commandFailed, 0);
  assert.equal(row.commandUnconfirmed, 0);
  assert.equal(row.lookedFirst, "unknown");
});

test("Spec use: a torn record leaves first look unknown, never before", async () => {
  const { root, dir } = workdir();
  const id = "parent-36";
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", B.id, passage(B.id)),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ], { torn: true });
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the Spec use read should be readable");
  assert.equal(use.sessions[0]!.lookedFirst, "unknown");
  assert.equal(use.sessions[0]!.lookedFirstWhy, "record-cut");
  assert.equal(use.totals.lookedFirstUnknown, 1);
});

test("Spec use: draft edits are confirmed attempts only, and each session counts its own", async () => {
  assert.equal(isDraftPath(".sova/spec/drafts/w/spec/claims/app/organizations.md"), true);
  assert.equal(isDraftPath(".sova/spec/claims/app/organizations.md"), false);
  const { root, dir } = workdir();
  const draft = ".sova/spec/drafts/spec-frequency/spec/claims/app/organizations.md";
  const parentId = "parent-37";
  const parentPath = writeSession(dir, parentId, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    ...editPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", draft),
    ...editPair("2026-12-02T09:02:00.000Z", "2026-12-02T09:03:00.000Z", "server/x.ts"),
  ]);
  const workerId = "worker-37";
  const workerPath = writeSession(dir, workerId, root, [
    userEntry("2026-12-02T10:00:00.000Z"),
    ...editPair("2026-12-02T11:00:00.000Z", "2026-12-02T11:01:00.000Z", draft),
  ]);
  const out = await run([
    summary({ id: parentId, path: parentPath, cwd: root, projectId: "p1" }),
    summary({ id: workerId, path: workerPath, cwd: root, projectId: "p1", workerSession: true, workerOf: { id: parentId, path: parentPath, name: "ag_42" } }),
  ], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the Spec use read should be readable");
  assert.equal(use.sessions.length, 2);
  assert.equal(use.sessions.reduce((n, u) => n + u.draftEdits, 0), 2);
  assert.equal(use.totals.draftEdits, 2);
  assert.equal(use.totals.draftSessions, 2);
  assert.ok(!JSON.stringify(use).includes("spec-frequency"), "the draft name never reaches the wire");
  assert.ok(!JSON.stringify(use).includes("organizations.md"), "the draft path never reaches the wire");
});

test("Spec use: an all-unconfirmed draft edit is outside the denominator, never a zero", async () => {
  const { root, dir } = workdir();
  const id = "parent-38";
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    call("2026-12-02T09:00:00.000Z", "draft-unconfirmed", "edit", { path: ".sova/spec/drafts/w/spec/claims/app/organizations.md", edits: [] }),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the Spec use read should be readable");
  assert.equal(use.sessions.length, 0);
  assert.equal(use.totals.editingSessions, 0);
  assert.deepEqual(use.excluded.map((x) => x.why), ["edit-unconfirmed"]);
});

test("Spec use: rules before editing are per actor, pre-existing promises only, out of its mapped count", async () => {
  const { root, dir } = workdir();
  const parentId = "parent-39";
  const parentPath = writeSession(dir, parentId, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", B.id, passage(B.id)),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const workerId = "worker-39";
  const workerPath = writeSession(dir, workerId, root, [
    userEntry("2026-12-02T10:00:00.000Z"),
    ...editPair("2026-12-02T11:00:00.000Z", "2026-12-02T11:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([
    summary({ id: parentId, path: parentPath, cwd: root, projectId: "p1" }),
    summary({ id: workerId, path: workerPath, cwd: root, projectId: "p1", workerSession: true, workerOf: { id: parentId, path: parentPath, name: "ag_42" } }),
  ], {
    root,
    promises: [{ ...B, mappedSince: [{ file: "server/x.ts", revision: "r1", at: "2026-12-01T00:00:00.000Z" }] }],
  });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the Spec use read should be readable");
  const parent = use.sessions.find((u) => u.actor.kind === "parent")!;
  const worker = use.sessions.find((u) => u.actor.kind === "worker")!;
  assert.deepEqual([parent.mappedPromises, parent.rulesBeforeEditing], [1, 1]);
  assert.deepEqual([worker.mappedPromises, worker.rulesBeforeEditing], [1, 0], "no read means no rule before the edit");
  assert.equal(use.totals.mappedPromises, 2);
  assert.equal(use.totals.rulesBeforeEditing, 1);
  assert.equal(use.totals.ruleSessions, 1);
  assert.equal(use.sessions.some((u) => u.resumed), false);
});

test("Spec use: unread sessions stay outside the editing denominator, never a zero", async () => {
  const { root, dir } = workdir();
  const readId = "parent-40";
  const readPath = writeSession(dir, readId, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    ...editPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "server/x.ts"),
  ]);
  const missingId = "parent-40-missing";
  const missingPath = join(dir, `${missingId}.jsonl`);
  const out = await run([
    summary({ id: readId, path: readPath, cwd: root, projectId: "p1" }),
    summary({ id: missingId, path: missingPath, cwd: root, projectId: "p1" }),
  ], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the readable session should keep the activity read");
  assert.equal(use.sessions.length, 1);
  assert.equal(use.sessions[0]!.actor.kind, "parent");
  assert.equal(use.totals.editingSessions, 1);
  assert.deepEqual(use.excluded.map((x) => x.why), ["session-missing"]);
  assert.equal(out.activity.unread.length, 1);
});

test("Spec use: a readable project with no editing session reads ok zeros, and a not-read activity says why", async () => {
  const { root, dir } = workdir();
  const id = "parent-41";
  const path = writeSession(dir, id, root, [userEntry("2026-12-02T09:00:00.000Z")]);
  const empty = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const use = empty.activity.use;
  if (!use || use.read !== "ok") return assert.fail("no editing session is still a readable use");
  assert.deepEqual(use.sessions, []);
  assert.equal(use.totals.editingSessions, 0);
  assert.equal(use.totals.averageToolCalls, null);

  const missingPath = join(dir, "gone.jsonl");
  const notRead = await run([summary({ id: "gone", path: missingPath, cwd: root, projectId: "p1" })], { root });
  assert.equal(notRead.activity.read, "not-read");
  assert.deepEqual(notRead.activity.use, { read: "not-read", why: notRead.activity.why });
});

test("Spec use: a compound assistant entry is matched by call id, and result order decides the first answer", async () => {
  const { root, dir } = workdir();
  const id = "parent-42";
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    callMany("2026-12-02T09:00:00.000Z", [
      { id: "call-a", name: "spec", args: { op: "read", id: B.id } },
      { id: "call-b", name: "spec", args: { op: "read", id: B.id } },
    ]),
    result("2026-12-02T09:01:00.000Z", "call-b", "spec", passage(B.id)),
    ...editPair("2026-12-02T09:02:00.000Z", "2026-12-02T09:03:00.000Z", "server/x.ts"),
    result("2026-12-02T09:04:00.000Z", "call-a", "spec", passage(B.id)),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the Spec use read should be readable");
  const row = use.sessions[0]!;
  assert.equal(row.toolCalls, 2);
  assert.equal(row.toolAnswered, 2);
  assert.equal(row.answersBeforeFirstEdit, 1, "only call-b's result preceded the edit");
  assert.equal(row.lookedFirst, "before");
});

test("Spec use: compound commands count each invocation but charge the shared result to neither", async () => {
  const { root, dir } = workdir();
  const id = "parent-45";
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    call("2026-12-02T09:00:00.000Z", "cmd-order-1", "bash", { command: 'node "$core/sova-spec.mjs" read a; node "$core/sova-spec.mjs" where b' }),
    result("2026-12-02T09:01:00.000Z", "cmd-order-1", "bash", "two outputs", false, { exitCode: 0 }),
    call("2026-12-02T09:02:00.000Z", "cmd-order-2", "bash", { command: 'node "$core/sova-spec.mjs" where b && node "$core/sova-spec.mjs" read a' }),
    result("2026-12-02T09:03:00.000Z", "cmd-order-2", "bash", "one output", false, { exitCode: 1 }),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the Spec use read should be readable");
  const row = use.sessions[0]!;
  assert.equal(row.commandAttempts, 4);
  assert.equal(row.commandUnknown, 4, "neither compound invocation can be charged the shared result");
  assert.equal(row.commandFailed, 0, "a shared failure is not copied to each invocation");
  assert.equal(row.commandUnconfirmed, 0);
  assert.equal(row.lookedFirst, "unknown");
  assert.equal(row.lookedFirstWhy, "command-unconfirmed");
});

test("Spec use: a single failed command is a failure and not a look", async () => {
  const { root, dir } = workdir();
  const id = "parent-46";
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    call("2026-12-02T09:00:00.000Z", "cmd-fail", "bash", { command: 'node "$core/sova-spec.mjs" read a' }),
    result("2026-12-02T09:01:00.000Z", "cmd-fail", "bash", "failed", false, { exitCode: 1 }),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the Spec use read should be readable");
  const row = use.sessions[0]!;
  assert.equal(row.commandAttempts, 1);
  assert.equal(row.commandFailed, 1);
  assert.equal(row.commandUnknown, 0);
  assert.equal(row.commandUnconfirmed, 0);
  assert.equal(row.lookedFirst, "no", "a failed command is an attempt, never a look");
  assert.equal(row.lookedFirstWhy, undefined);
});

test("Spec use: a plain no-spec answer is an answer, not a failure", async () => {
  const { root, dir } = workdir();
  const id = "parent-43";
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", B.id, NO_SPEC_HERE),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the Spec use read should be readable");
  const row = use.sessions[0]!;
  assert.equal(row.toolCalls, 1);
  assert.equal(row.toolAnswered, 1);
  assert.equal(row.toolFailed, 0);
  assert.equal(row.looked, true);
  assert.equal(row.lookedFirst, "before");
  assert.equal(out.activity.rows[0]!.classification, "unknown", "a plain no-spec answer delivers no passage");
});

test("Spec use: an answer with no recorded time is looked and counted in the session view", async () => {
  const { root, dir } = workdir();
  const id = "parent-44";
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    ...specPair("2026-12-02T09:00:00.000Z", undefined, "read", B.id, passage(B.id)),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the Spec use read should be readable");
  const row = use.sessions[0]!;
  assert.equal(row.looked, true, "a result with no time is still an answer");
  assert.equal(row.zeroCalls, false);
  assert.equal(row.toolCalls, 1, "the undated answer is counted in the session view");
  assert.equal(row.toolAnswered, 1);
  assert.equal(row.firstAnswerAt, undefined);
  assert.equal(row.lookedFirst, "before", "its result order still decides the first look");
  assert.equal(row.answersBeforeFirstEdit, 1);
  assert.equal(use.totals.answeredSessions, 1);
});

test("Spec use: lookedFirstOf keeps no-edit, no, before, after and unknown apart", () => {
  const call = (order: number, source: "tool" | "command", outcome: "answer" | "failure" | "unknown" | "unconfirmed"): Parameters<typeof lookedFirstOf>[0][number] => ({
    order, source, outcome,
  });
  assert.equal(lookedFirstOf([], undefined, false), "no-edit");
  assert.equal(lookedFirstOf([], 5, false), "no");
  assert.equal(lookedFirstOf([call(2, "tool", "failure")], 5, false), "no");
  assert.equal(lookedFirstOf([call(2, "tool", "answer")], 5, false), "before");
  assert.equal(lookedFirstOf([call(6, "tool", "answer")], 5, false), "after");
  assert.equal(lookedFirstOf([call(4, "command", "unconfirmed")], 5, false), "unknown");
  assert.equal(lookedFirstOf([call(2, "tool", "unknown"), call(4, "tool", "answer")], 5, false), "before", "the confirmed retry wins despite the earlier missing attempt");
  assert.equal(lookedFirstOf([call(2, "tool", "answer")], 5, true), "unknown");
});

test("Spec use: the period selects membership only; a Wednesday row keeps the session's Monday first edit and Tuesday answer", async () => {
  const { root, dir } = workdir();
  const id = "parent-47-period";
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-07T08:00:00.000Z"),
    ...editPair("2026-12-07T09:00:00.000Z", "2026-12-07T09:01:00.000Z", "server/y.ts"),
    ...specPair("2026-12-08T09:00:00.000Z", "2026-12-08T09:01:00.000Z", "read", B.id, passage(B.id)),
    ...editPair("2026-12-09T10:00:00.000Z", "2026-12-09T10:01:00.000Z", "server/y.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], {
    root,
    since: "2026-12-09",
    until: "2026-12-10",
  });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the Wednesday session should be in the Spec use read");
  assert.equal(use.sessions.length, 1, "the Wednesday edit selects the session; the period does not rebase its first edit");
  const row = use.sessions[0]!;
  assert.equal(row.firstEditAt, "2026-12-07T09:01:00.000Z", "the row keeps the session's own first edit");
  assert.equal(row.lookedFirst, "after", "Tuesday's answer came after Monday's first edit");
  assert.equal(row.answersBeforeFirstEdit, 0, "no answer came before the session's first edit");
  assert.equal(row.firstAnswerAt, "2026-12-08T09:01:00.000Z", "the Tuesday answer is a session-view fact");
  assert.equal(row.toolCalls, 1, "the Tuesday call is counted in the session view");
  assert.equal(row.toolAnswered, 1);
  assert.equal(row.toolFailed, 0);
  assert.equal(row.toolUnknown, 0);
  assert.equal(row.firstTurn, "before");
  assert.equal(row.startedNew, false);
  assert.equal(row.resumed, true);
  assert.equal(row.mappedPromises, 0, "the edits to server/y.ts do not map the promise on server/x.ts");
  assert.equal(out.activity.adoption.length, 0, "the first user turn is Monday, outside the Wednesday period");
  assert.equal(out.activity.mappingGaps.length, 1);
  assert.equal(use.totals.editingSessions, 1);
});

test("Spec use: a non-error cut marker is unknown, not a failure, with no first answer time", async () => {
  const { root, dir } = workdir();
  const id = "parent-48-cut";
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    call("2026-12-02T09:00:00.000Z", "cut", "spec", { op: "read", id: B.id }),
    result("2026-12-02T09:01:00.000Z", "cut", "spec", "[cut at 18 bytes: A passage.]", false),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the cut result should keep the activity readable");
  const row = use.sessions[0]!;
  assert.equal(row.toolCalls, 1);
  assert.equal(row.toolUnknown, 1, "a non-error cut capture is unknown, not failed");
  assert.equal(row.toolFailed, 0);
  assert.equal(row.toolAnswered, 0);
  assert.equal(row.looked, false);
  assert.equal(row.zeroCalls, false);
  assert.equal(row.firstAnswerAt, undefined, "a cut answer has no first-answer time");
  assert.equal(row.lookedFirst, "unknown");
  assert.equal(row.lookedFirstWhy, "answer-missing");
});

test("Spec use: a non-error unreadable capture is unknown, not a failure, with no first answer time", async () => {
  const { root, dir } = workdir();
  const id = "parent-49-unreadable";
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    call("2026-12-02T09:00:00.000Z", "unreadable", "spec", { op: "read", id: B.id }),
    result("2026-12-02T09:01:00.000Z", "unreadable", "spec", "{not json", false),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the unreadable result should keep the activity readable");
  const row = use.sessions[0]!;
  assert.equal(row.toolCalls, 1);
  assert.equal(row.toolUnknown, 1, "an unreadable capture is unknown, not failed");
  assert.equal(row.toolFailed, 0);
  assert.equal(row.toolAnswered, 0);
  assert.equal(row.looked, false);
  assert.equal(row.zeroCalls, false);
  assert.equal(row.firstAnswerAt, undefined);
  assert.equal(row.lookedFirst, "unknown");
  assert.equal(row.lookedFirstWhy, "answer-missing");
});

test("Spec use: an explicit non-error refusal remains a failure, never unknown", async () => {
  const { root, dir } = workdir();
  const id = "parent-50-refusal";
  const refused = { ...passage(B.id), status: "refused", exit: 2, items: [] };
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    ...specPair("2026-12-02T09:00:00.000Z", "2026-12-02T09:01:00.000Z", "read", B.id, refused),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the refusal should keep the activity readable");
  const row = use.sessions[0]!;
  assert.equal(row.toolCalls, 1);
  assert.equal(row.toolFailed, 1, "an explicit refusal is a failure");
  assert.equal(row.toolUnknown, 0);
  assert.equal(row.toolAnswered, 0);
  assert.equal(row.lookedFirst, "no", "a failed call is an attempt, never a look");
  assert.equal(row.lookedFirstWhy, undefined);
});

test("Spec use: a spec read followed by an unrelated failing shell command is unknown, not a spec failure", async () => {
  const { root, dir } = workdir();
  const id = "parent-51-mixed-command";
  const path = writeSession(dir, id, root, [
    userEntry("2026-12-02T08:00:00.000Z"),
    call("2026-12-02T09:00:00.000Z", "mixed", "bash", { command: 'node "$core/sova-spec.mjs" read \'§promise-b\'; false' }),
    result("2026-12-02T09:01:00.000Z", "mixed", "bash", "the read may have succeeded", true),
    ...editPair("2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "server/x.ts"),
  ]);
  const out = await run([summary({ id, path, cwd: root, projectId: "p1" })], { root });
  const use = out.activity.use;
  if (!use || use.read !== "ok") return assert.fail("the mixed command should keep the activity readable");
  const row = use.sessions[0]!;
  assert.equal(row.commandAttempts, 1, "the one identifiable spec invocation counts once");
  assert.equal(row.commandUnknown, 1, "the unrelated false may be what failed; the spec read is unknown");
  assert.equal(row.commandFailed, 0, "the shell failure is not charged to the spec read");
  assert.equal(row.commandUnconfirmed, 0);
  assert.equal(row.looked, false);
  assert.equal(row.zeroCalls, false);
  assert.equal(row.lookedFirst, "unknown");
  assert.equal(row.lookedFirstWhy, "command-unconfirmed");
});

test("wrapped home paths are withheld from every decision field while relative project paths stay", async () => {
  const { root, dir } = workdir();
  const hidden = "parent-28", kept = "parent-29";
  const unsafe = alignDetails({
    id: "dec_00000000-0000-4000-8000-000000000020",
    text: "See `file:///home/u/secret`",
    basis: "delegated",
    at: "2026-12-06T09:00:00.000Z",
    chosenOption: "see /private/u/x",
    reason: "needed for [~/notes]",
    reasonBy: "(/tmp/u/me)",
    recommendation: "(C:\\Users\\u\\reco)",
    rationale: 'see "/Users/u/why"',
    recommendedBy: "zai/glm-5.3",
    decidedByModel: "zai/glm-5.3",
    recordedByModel: "zai/glm-5.3",
    recordedBy: "(/home/u/me)",
    target: "(/home/u/target)",
  });
  const safe = alignDetails({
    id: "dec_00000000-0000-4000-8000-000000000021",
    text: "See docs/Users/guide, [slug]/home/page.tsx, `/var/log`, `/tmp/build` and the /users/{id} route",
    basis: "delegated",
    at: "2026-12-06T09:05:00.000Z",
    reason: "Checked ./Users/guide and src/home/x",
    recommendation: "Keep docs/Users/guide",
    rationale: "docs/Users/guide is documented; see the /users/{id} route",
  });
  const one = writeSession(dir, hidden, root, [alignEntry("2026-12-06T09:00:01.000Z", unsafe)]);
  const two = writeSession(dir, kept, root, [alignEntry("2026-12-06T09:05:01.000Z", safe)]);
  const out = await run([summary({ id: hidden, path: one, cwd: root, projectId: "p1" }), summary({ id: kept, path: two, cwd: root, projectId: "p1" })], { root });
  if (out.decisions.read !== "ok") return assert.fail("the decision part should be readable");
  const [first, second] = out.decisions.decisions;
  assert.ok(first && second);
  assert.deepEqual([first.statement, first.ask, first.chosenOption, first.reason, first.reasonBy, first.recommendation, first.rationale, first.recommendedBy, first.recordedBy, first.promise],
    [undefined, "Which way?", undefined, undefined, undefined, undefined, undefined, undefined, undefined, null]);
  assert.deepEqual([first.basis, first.decidedByModel, first.recordedByModel], ["delegated", "zai/glm-5.3", "zai/glm-5.3"]);
  assert.deepEqual([second.statement, second.reason, second.recommendation, second.rationale], [
    "See docs/Users/guide, [slug]/home/page.tsx, `/var/log`, `/tmp/build` and the /users/{id} route",
    "Checked ./Users/guide and src/home/x",
    "Keep docs/Users/guide",
    "docs/Users/guide is documented; see the /users/{id} route",
  ]);
  const json = JSON.stringify(out);
  for (const secret of ["u/secret", "u/x", "u/notes", "u/me", "u/reco", "u/why", "u/target"]) assert.ok(!json.includes(secret), secret);
});
