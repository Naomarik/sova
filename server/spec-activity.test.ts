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
import { readSessionRecord, readSpecActivity, SESSION_READ_LIMIT } from "./spec-activity";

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
    ...(o.workerSession ? { workerSession: true as const } : {}),
    ...(o.workerOf ? { workerOf: o.workerOf } : {}),
  } as SessionSummary;
}

function call(at: string | undefined, id: string, name: string, args: unknown): Entry {
  return { at, message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }] } };
}

function result(at: string | undefined, callId: string, toolName: string, content: unknown, isError = false): Entry {
  return {
    at,
    message: {
      role: "toolResult",
      toolCallId: callId,
      toolName,
      content: [{ type: "text", text: typeof content === "string" ? content : JSON.stringify(content) }],
      isError,
    },
  };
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
  target?: string;
  chosenOption?: string;
}): Record<string, unknown> {
  const d = {
    ...(decision.id ? { id: decision.id } : {}),
    text: decision.text ?? "Use A.",
    ask: "Which way?",
    basis: "stated",
    ...(decision.by ? { by: decision.by } : {}),
    recordedBy: decision.recordedBy ?? "agent",
    at: decision.at,
    ...(decision.reason ? { reason: decision.reason } : {}),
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
