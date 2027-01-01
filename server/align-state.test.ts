// Run: npx tsx --test server/align-state.test.ts
// Uses a throwaway PI_CODING_AGENT_DIR in the OS temp dir; ~/.pi is never read or written.
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-align-test-"));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths
const sessionsDir = join(agentDir, "sessions", "--tmp-align-test--");
mkdirSync(sessionsDir, { recursive: true });
after(() => rmSync(agentDir, { recursive: true, force: true }));

const { applyAlignCall, foldAlignments } = await import("../pi-config/extensions/mode/align.ts");
const { entryOf, normalizeEntries, normalizeEntry } = await import("./transcript");
const { alignmentText, openAlignOf, readAlignScan, sessionAlignOf } = await import("./align-state");
const { cachedAlignScan, getSessionSummary, listSessions, releaseOldScans } = await import("./sessions-index");
const { OLD_SCAN_MS } = await import("./old-scans");
const { canonicalPath } = await import("./paths");
const { appendToClosedFile } = await import("./harness/pi/state");
const { SESSION_SENT } = await import("./harness/state-kinds");
const { differenceCards } = await import("./session-spec-differences");
const { toHEntry } = await import("./harness/pi/reader");

type AlignDocument = import("../pi-config/extensions/mode/align.ts").AlignDocument;
type AlignDetails = import("../pi-config/extensions/mode/align.ts").AlignDetails;

const env = { now: "2026-09-28T10:00:00.000Z", readFile: () => "" };
const Q = (topic: string) => ({ topic, ask: `${topic}?`, recommendation: { choice: "yes", why: "simpler" } });

/** The details a sequence of calls returns, in order, like a branch of tool results. */
function calls(list: unknown[]): AlignDetails[] {
  let docs: AlignDocument[] = [];
  return list.map((call) => {
    const { details } = applyAlignCall(docs, call, env);
    if (details.doc) docs = [...docs.filter((d) => d.id !== details.doc!.id), details.doc];
    return details;
  });
}

let seq = 0;
/** A tool result entry for `details` (JSON round-tripped, as it is on disk), chained after `parentId`. */
function result(details: unknown, parentId: string | null, over: Record<string, unknown> = {}) {
  const id = `r${++seq}`;
  return {
    type: "message",
    id,
    parentId,
    timestamp: env.now,
    message: { role: "toolResult", toolCallId: `c${id}`, toolName: "align", content: [{ type: "text", text: "echo" }], details: JSON.parse(JSON.stringify(details)), isError: false, ...over },
  };
}

const [created, second, answered, finished] = calls([
  { ops: [{ op: "create", title: "Export", summary: "Download a session.", questions: [Q("Format"), Q("Zip")] }] },
  { ops: [{ op: "create", title: "Pane", summary: "Show workers.", questions: [Q("Cap")] }] },
  { doc: "al_1", ops: [{ op: "decide", q: "q1", decision: "JSONL" }] },
  { doc: "al_2", ops: [{ op: "accept_all" }, { op: "status", to: "done" }] },
]) as [AlignDetails, AlignDetails, AlignDetails, AlignDetails];

describe("transcript: an align tool result is its own row", () => {
  test("the Overseer reads old basis markers, never a person's name or an unrecorded basis", () => {
    const original = answered.doc!.questions[0]!.decision!;
    assert.ok(original.id);
    const legacy = { text: original.text, at: original.at };
    for (const [decision, label] of [
      [{ ...legacy, by: "user" }, "the user"],
      [{ ...legacy, by: "accepted-recommendation" }, "the recommendation accepted"],
      [{ ...original, basis: undefined }, "unknown"],
      [{ ...original, by: "user", basis: undefined }, "unknown"],
      [{ ...original, basis: "automatic", rule: "Keep the format" }, "automatic"],
      [{ ...original, basis: "delegated", by: undefined }, "delegated to the agent"],
    ] as const) {
      const doc = structuredClone(answered.doc!);
      const details = { ...answered, doc: { ...doc, questions: [{ ...doc.questions[0], decision }] } };
      const text = alignmentText([result(details, null)], { waits: false });
      assert.ok(text.includes(`Decision (${label},`), text);
    }
  });

  test("a changing call: kind align, the checked details, paired with its call by toolCallId", () => {
    const [row, ...rest] = normalizeEntry(result(created, null));
    assert.equal(rest.length, 0);
    assert.equal(row!.kind, "align");
    assert.equal(row!.toolCallId, (entryOf(row!) as any).message.toolCallId);
    assert.equal(row!.align?.doc?.id, "al_1");
    assert.equal(row!.align?.line, "created");
    assert.deepEqual(row!.align, created);
  });

  test("an exemption is a row too; a get, a failed call and unreadable details stay plain tool results", () => {
    const exempt = applyAlignCall([], { ops: [{ op: "exempt", reason: "a question, no change" }] }, env).details;
    assert.equal(normalizeEntry(result(exempt, null))[0]!.align?.exempt?.why, "a question, no change");
    const get = applyAlignCall([created.doc!], { ops: [{ op: "get" }] }, env).details;
    for (const entry of [
      result(get, null),
      result(created, null, { isError: true }),
      result({ ...created, v: 9 }, null),
      result({ ...created, doc: { ...created.doc, questions: "none" } }, null),
      result(created, null, { toolName: "bash" }),
    ]) {
      const [row] = normalizeEntry(entry);
      assert.equal(row!.kind, "tool-result", JSON.stringify((entry.message as any).details).slice(0, 60));
      assert.equal(row!.align, undefined);
    }
  });

  test("every revision of a document is a row (unlike an older session's align-doc, where only the newest renders)", () => {
    const a = result(created, null);
    const b = result(answered, a.id);
    const legacy = (id: string, revision: number) => ({ type: "custom", id, parentId: null, customType: "align-doc", data: { version: 1, doc: { version: 1, title: "Old", markdown: "## Alignment: Old", questions: [], revision, capturedAt: env.now } } });
    const rows = normalizeEntries([legacy("l1", 1), a, b, legacy("l2", 2)]);
    assert.deepEqual(rows.map((r) => `${r.kind}:${r.align?.doc?.rev ?? r.report?.align?.revision}`), ["align:1", "align:2", "report:2"]);
  });
});

describe("sessionAlignOf: the session list's counts", () => {
  test("open documents, their open questions, the documents that ask, and the last-touched of those", () => {
    const docs = [answered.doc!, second.doc!];
    assert.deepEqual(sessionAlignOf(docs), { openDocs: 2, openQuestions: 2, questionDocs: 2, lead: { id: "al_2", title: "Pane" } });
    assert.deepEqual(sessionAlignOf([answered.doc!, finished.doc!]), { openDocs: 1, openQuestions: 1, questionDocs: 1, lead: { id: "al_1", title: "Export" } });
    assert.equal(sessionAlignOf([finished.doc!]), undefined, "nothing open: no field");
    const confirmed = calls([
      { ops: [{ op: "create", title: "C", summary: "s", questions: [Q("x")] }] },
      { ops: [{ op: "accept_all" }] },
    ])[1]!.doc!;
    assert.deepEqual(sessionAlignOf([confirmed]), { openDocs: 1, openQuestions: 0, questionDocs: 0 }, "open but asking nothing: no lead");
  });
});

describe("openAlignOf: the row glyph's count, by the composer's rule", () => {
  test("every open alignment and its open questions; a done one is not counted; all decided is 0 questions; none open is no field", () => {
    assert.deepEqual(openAlignOf([answered.doc!, second.doc!]), { alignments: 2, questions: 2 });
    assert.deepEqual(openAlignOf([answered.doc!, finished.doc!]), { alignments: 1, questions: 1 }, "al_2 done: not counted");
    const confirmed = calls([
      { ops: [{ op: "create", title: "C", summary: "s", questions: [Q("x")] }] },
      { ops: [{ op: "accept_all" }] },
    ])[1]!.doc!;
    assert.deepEqual(openAlignOf([confirmed]), { alignments: 1, questions: 0 }, "open, every question decided: its dot, no number");
    assert.equal(openAlignOf([finished.doc!]), undefined);
    assert.equal(openAlignOf([]), undefined);
  });
});

/** A session file: header, a first user message, then `lines`. */
function session(name: string, lines: unknown[]): string {
  const path = join(sessionsDir, `2026-09-28T00-00-00-000Z_${name}.jsonl`);
  const all = [
    { type: "session", version: 3, id: name, timestamp: env.now, cwd: "/tmp" },
    { type: "message", id: "u1", parentId: null, message: { role: "user", content: "hello" } },
    ...lines,
  ];
  writeFileSync(path, all.map((l) => JSON.stringify(l)).join("\n") + "\n");
  return canonicalPath(path);
}

describe("readAlignScan: the file's open alignments, cheaply", () => {
  test("an ext: mark written the way a chat writes it keeps the wait", async () => {
    const asked = result(created, "u1");
    const path = session("written", [asked, { type: "message", id: "x1", parentId: asked.id, message: { role: "user", content: "land it" } }]);
    assert.equal((await readAlignScan(path, readFileSync(path).length, null)).summary, undefined, "unmarked, the message ends it: the check can tell");
    appendToClosedFile(path, SESSION_SENT, { v: 1, targetId: "x1", from: { sessionId: "ext:alpha", title: "Alpha" }, hop: 0 });
    assert.ok((await readAlignScan(path, readFileSync(path).length, null)).summary, "marked, the wait stands");
  });

  test("a message an extension sent keeps the wait; the user's own ends it; another session's reads as it did (§chat.alignment/session-mark)", async () => {
    const asked = result(created, "u1");
    const said = (id: string, parentId: string, text: string) => ({ type: "message", id, parentId, message: { role: "user", content: text } });
    const marked = (id: string, parentId: string, targetId: string, sessionId: string) => ({ type: "custom", id, parentId, customType: "sova-session-sent", data: { v: 1, targetId, from: { sessionId, title: "Sender" }, hop: 0 } });
    const after = async (name: string, lines: unknown[]) => {
      const path = session(name, [asked, ...lines]);
      return (await readAlignScan(path, readFileSync(path).length, null)).summary;
    };
    assert.ok(await after("waits", []), "it waits to begin with");
    assert.ok(await after("ext", [said("x1", asked.id, '[from session "Sender" (ext:alpha), hop 0]\nland it'), marked("mk", "x1", "x1", "ext:alpha")]), "an extension's message doesn't end it");
    assert.ok(await after("press", [said("p1", asked.id, '[from session "Go?" (card:project.go), hop 0]\nyes'), marked("mk", "p1", "p1", "card:project.go")]), "a card's or an offer's press doesn't end it");
    assert.ok(await after("picks", [said("g1", asked.id, "cd_4: b: Parquet.\ncd_5: a: CSV.")]), "a message of gathered picks alone doesn't end it");
    assert.equal(await after("mixed", [said("g2", asked.id, "cd_4: b: Parquet.\n\nand the answer is yes")]), undefined, "words the user typed beside them do");
    assert.equal(await after("you", [said("y1", asked.id, "the answer is yes")]), undefined, "the user's own does: the check can tell the two apart");
    assert.equal(await after("other", [said("s1", asked.id, '[from session "Sender" (abc), hop 0]\nhi'), marked("mk", "s1", "s1", "abc")]), undefined, "another session's ends it, as before");
  });

  test("a file with no align result is never parsed: no marker, no summary", async () => {
    const path = session("plain", [{ type: "message", id: "a1", parentId: "u1", message: { role: "assistant", content: "the word align, and \"toolName\": \"bash\"" } }]);
    const size = readFileSync(path).length;
    assert.deepEqual(await readAlignScan(path, size, null), { size, found: false, summary: undefined });
  });

  test("folds the active branch: a rewind (a leaf back on an earlier entry) lands on the earlier state", async () => {
    const a = result(created, "u1");
    const b = result(second, a.id);
    const path = session("rewind", [a, b]);
    let scan = await readAlignScan(path, readFileSync(path).length, null);
    assert.deepEqual(scan.summary, { openDocs: 2, openQuestions: 3, questionDocs: 2, lead: { id: "al_2", title: "Pane" } });
    // Rewind to after `a`: a new leaf entry parented on it (what a sova-rewind marker does).
    appendFileSync(path, `${JSON.stringify({ type: "custom", id: "rw", parentId: a.id, customType: "sova-rewind", data: { targetId: a.id } })}\n`);
    scan = await readAlignScan(path, readFileSync(path).length, scan);
    assert.deepEqual(scan.summary, { openDocs: 1, openQuestions: 2, questionDocs: 1, lead: { id: "al_1", title: "Export" } });
  });

  test("the marker search resumes where it stopped while the file grows; a shrunk file is searched from the start", async () => {
    const path = session("grow", []);
    const empty = await readAlignScan(path, readFileSync(path).length, null);
    assert.equal(empty.found, false);
    appendFileSync(path, `${JSON.stringify(result(created, "u1"))}\n`);
    const grown = await readAlignScan(path, readFileSync(path).length, empty);
    assert.equal(grown.found, true);
    assert.equal(grown.summary?.openQuestions, 2);
    const smaller = session("grow", []);
    assert.equal((await readAlignScan(smaller, readFileSync(smaller).length, grown)).found, false, "shrunk: not carried");
    assert.deepEqual(await readAlignScan(join(sessionsDir, "missing.jsonl"), 10, null), { size: 10, found: false, summary: undefined });
  });
});

describe("readAlignScan: incremental while the file grows", () => {
  const line = (e: unknown) => `${JSON.stringify(e)}\n`;
  const fresh = async (path: string) => (await readAlignScan(path, readFileSync(path).length, null)).summary;

  test("each growth parses only the new lines, reuses the kept entries, and equals a full read", async () => {
    const a = result(created, "u1");
    const path = session("incremental", [a]);
    let scan = await readAlignScan(path, readFileSync(path).length, null);
    const kept = scan.entries;
    assert.deepEqual(kept?.map((e) => e.type), ["session", "message", "message"], "header, user prompt, align result: kept compact");
    const b = result(second, a.id);
    const c = result(answered, b.id);
    // A line written in two parts: the half-written one is left for the next read.
    const half = line(b).slice(0, 40);
    appendFileSync(path, half);
    scan = await readAlignScan(path, readFileSync(path).length, scan);
    assert.equal(scan.entries, kept, "the same list, appended to, never rebuilt");
    assert.equal(scan.size, readFileSync(path).length - half.length, "the read stops at the last complete line");
    assert.deepEqual(scan.summary, await fresh(path));
    appendFileSync(path, line(b).slice(40) + line(c));
    scan = await readAlignScan(path, readFileSync(path).length, scan);
    assert.equal(scan.entries, kept);
    assert.deepEqual(scan.summary, await fresh(path), "incremental equals a full fold");
    assert.deepEqual(scan.summary, { openDocs: 2, openQuestions: 2, questionDocs: 2, lead: { id: "al_1", title: "Export" } });
  });

  test("a rewrite that moves the line boundary is read again from the start", async () => {
    const a = result(created, "u1");
    const path = session("rewrite", [a]);
    const scan = await readAlignScan(path, readFileSync(path).length, null);
    // Same bytes shifted by one: the last read's end is no longer a line start.
    writeFileSync(path, ` ${readFileSync(path, "utf8")}`);
    const again = await readAlignScan(path, readFileSync(path).length, scan);
    assert.notEqual(again.entries, scan.entries, "rebuilt");
    assert.deepEqual(again.summary, await fresh(path));
  });
});

describe("SessionSummary.align: only while the session waits on the user, with align on", () => {
  const line = (e: unknown) => `${JSON.stringify(e)}\n`;
  const user = (id: string, parentId: string, content: string) => ({ type: "message", id, parentId, message: { role: "user", content } });
  const mode = (id: string, parentId: string, minorModes: string[]) => ({ type: "custom", id, parentId, customType: "mode", data: { mode: "normal", active: { version: 1, mode: "normal", strict: false, minorModes } } });
  const summaryOf = async (path: string) => (await readAlignScan(path, readFileSync(path).length, null)).summary;

  test("the user speaking again after the last align result ends the wait; a new result resumes it", async () => {
    const a = result(created, "u1");
    const path = session("moved-on", [a]);
    assert.equal((await summaryOf(path))?.openQuestions, 2, "waiting on q1, q2");
    appendFileSync(path, line(user("u2", a.id, "never mind, fix the login bug")));
    assert.equal(await summaryOf(path), undefined, "moved on: out of Needs you, the mark and push");
    const b = result(answered, "u2");
    appendFileSync(path, line(b));
    assert.equal((await summaryOf(path))?.openQuestions, 1, "an answer recorded after it: waiting on q2 again");
  });

  test("an open alignment far above the transcript's newest rows (over 256 KB and 60 rows of later work) still waits on the user", async () => {
    const a = result(created, "u1");
    const later: unknown[] = [];
    let parent = a.id;
    for (let i = 0; i < 80; i++) {
      const id = `w${i}`;
      later.push({ type: "message", id, parentId: parent, message: { role: "assistant", content: [{ type: "text", text: `working ${i} ${"z".repeat(4000)}` }], stopReason: "stop" } });
      parent = id;
    }
    const path = session("far-above", [a, ...later]);
    assert.ok(readFileSync(path).length - readFileSync(path, "utf8").indexOf(`"id":"${a.id}"`) > 256 * 1024, "over 256 KB after it");
    assert.deepEqual(await summaryOf(path), { openDocs: 1, openQuestions: 2, questionDocs: 1, lead: { id: "al_1", title: "Export" } });
    // Its done, far below it, ends the wait.
    const done = calls([
      { ops: [{ op: "create", title: "Export", summary: "Download a session.", questions: [Q("Format"), Q("Zip")] }] },
      { ops: [{ op: "accept_all" }, { op: "status", to: "done" }] },
    ])[1]!;
    const closed = session("far-above-done", [a, ...later, result(done, parent)]);
    assert.equal(await summaryOf(closed), undefined, "done");
    // So does the user speaking again after it, however far below.
    const spoke = session("far-above-spoke", [a, ...later, user("u2", parent, "let's do something else")]);
    assert.equal(await summaryOf(spoke), undefined, "moved on");
  });

  test("a wake nudge or a partner's link message is not the user speaking", async () => {
    const a = result(created, "u1");
    const path = session("wake", [a, user("w1", a.id, "[wake_nudge n1] Scheduled wakeup fired (set 3m ago).\nReason: check")]);
    assert.equal((await summaryOf(path))?.openQuestions, 2);
  });

  test("a message an Overseer sent is never the user's answer: still waiting, with every question open; the user's own reply ends it", async () => {
    const [three] = calls([{ ops: [{ op: "create", title: "Ports", summary: "Which ports.", questions: [Q("Web"), Q("Api"), Q("Db")] }] }]);
    const a = result(three, "u1");
    const sent = (id: string, parentId: string, targetId: string) => ({ type: "custom", id, parentId, customType: "sova-overseer-sent", data: { v: 1, targetId, overseerId: "po-1" } });
    const path = session("overseer-sent", [a, user("o1", a.id, "Use 4000 for the web, your call on the rest."), sent("m1", "o1", "o1")]);
    assert.deepEqual(await summaryOf(path), { openDocs: 1, openQuestions: 3, questionDocs: 1, lead: { id: "al_1", title: "Ports" } }, "an Overseer's message keeps the wait");
    // Unmarked, the same words are the user's: the wait ends.
    const typed = session("user-typed", [a, user("o1", a.id, "Use 4000 for the web, your call on the rest.")]);
    assert.equal(await summaryOf(typed), undefined);
    appendFileSync(path, line(user("u2", "m1", "q1: 4000, q2: your rec, q3: your rec")));
    assert.equal(await summaryOf(path), undefined, "the operator's own reply ends it");
  });

  test("align off on the branch: nothing can answer them, so nothing counts; on again, it does", async () => {
    const a = result(created, "u1");
    const path = session("align-off", [mode("m0", "u1", ["align"]), { ...a, parentId: "m0" }]);
    assert.equal((await summaryOf(path))?.openQuestions, 2);
    appendFileSync(path, line(mode("m1", a.id, [])));
    assert.equal(await summaryOf(path), undefined, "align off");
    appendFileSync(path, line(mode("m2", "m1", ["align", "spec"])));
    assert.equal((await summaryOf(path))?.openQuestions, 2, "align back on");
  });
});

describe("SessionSummary.alignOpen: the composer's count, with none of align's gates", () => {
  const line = (e: unknown) => `${JSON.stringify(e)}\n`;
  const user = (id: string, parentId: string, content: string) => ({ type: "message", id, parentId, message: { role: "user", content } });
  const mode = (id: string, parentId: string, minorModes: string[]) => ({ type: "custom", id, parentId, customType: "mode", data: { mode: "normal", active: { version: 1, mode: "normal", strict: false, minorModes } } });

  test("the user speaking after the last align result ends align (Needs you) but not alignOpen; done ends both", async () => {
    const a = result(created, "u1");
    const path = session("open-moved-on", [a]);
    let s = await getSessionSummary(path);
    assert.equal(s?.align?.openQuestions, 2);
    assert.deepEqual(s?.alignOpen, { alignments: 1, questions: 2 });
    appendFileSync(path, line(user("u2", a.id, "never mind, fix the login bug")));
    s = await getSessionSummary(path);
    assert.equal(s?.align, undefined, "moved on: out of Needs you");
    assert.deepEqual(s?.alignOpen, { alignments: 1, questions: 2 }, "still open: still counted");
    const b = result(second, "u2");
    const c = result(answered, b.id);
    appendFileSync(path, line(b) + line(c));
    assert.deepEqual((await getSessionSummary(path))?.alignOpen, { alignments: 2, questions: 2 }, "a second alignment: two dots; q1 of al_1 decided");
    const done = calls([
      { ops: [{ op: "create", title: "Export", summary: "Download a session.", questions: [Q("Format"), Q("Zip")] }] },
      { ops: [{ op: "create", title: "Pane", summary: "Show workers.", questions: [Q("Cap")] }] },
      { doc: "al_1", ops: [{ op: "accept_all" }, { op: "status", to: "done" }] },
      { doc: "al_2", ops: [{ op: "drop_alignment", reason: "gone" }] },
    ]);
    appendFileSync(path, line(result(done[2], c.id)) + line(result(done[3], `r${seq}`)));
    s = await getSessionSummary(path);
    assert.equal(s?.alignOpen, undefined, "done and dropped: nothing open");
    assert.equal(s?.align, undefined);
  });

  test("align off on the branch ends align but not alignOpen", async () => {
    const a = result(created, "u1");
    const path = session("open-align-off", [mode("m0", "u1", ["align"]), { ...a, parentId: "m0" }, mode("m1", a.id, [])]);
    const s = await getSessionSummary(path);
    assert.equal(s?.align, undefined, "align off");
    assert.deepEqual(s?.alignOpen, { alignments: 1, questions: 2 });
  });

  test("equals the composer's waiting badge (src/lib/waiting.ts waitingCounts over the transcript's fold) on the same file, at every step", async () => {
    const web = await import("../src/lib/align");
    const { waitingCounts } = await import("../src/lib/waiting");
    const steps = calls([
      { ops: [{ op: "create", title: "A", summary: "s", questions: [Q("x"), Q("y")] }] },
      { ops: [{ op: "create", title: "B", summary: "s", questions: [Q("z")] }] },
      { doc: "al_1", ops: [{ op: "decide", q: "q1", decision: "no" }] },
      { doc: "al_1", ops: [{ op: "drop_question", q: "q2", reason: "later" }] },
      { doc: "al_2", ops: [{ op: "accept_all" }] },
      { doc: "al_1", ops: [{ op: "add", questions: [Q("w")] }] },
      { doc: "al_2", ops: [{ op: "status", to: "done" }] },
      { doc: "al_1", ops: [{ op: "drop_alignment", reason: "gone" }] },
    ]);
    const entries: ReturnType<typeof result>[] = [];
    let parent = "u1";
    for (const [i, d] of steps.entries()) {
      const e = result(d, parent);
      parent = e.id;
      entries.push(e);
      const path = session(`open-composer-${i}`, entries);
      const c = waitingCounts(web.foldAlignRows(normalizeEntries(entries)), 0);
      const want = c.alignments > 0 ? { alignments: c.alignments, questions: c.open } : undefined;
      assert.deepEqual((await getSessionSummary(path))?.alignOpen, want, `step ${i + 1}`);
    }
  });
});

describe("SessionSummary.align", () => {
  test("present while an alignment is open, from the file alone; gone once every alignment is done or dropped", async () => {
    const a = result(created, "u1");
    const b = result(answered, a.id);
    const path = session("summary", [a, b]);
    assert.deepEqual((await getSessionSummary(path))?.align, { openDocs: 1, openQuestions: 1, questionDocs: 1, lead: { id: "al_1", title: "Export" } });
    const done = calls([
      { ops: [{ op: "create", title: "Export", summary: "Download a session.", questions: [Q("Format"), Q("Zip")] }] },
      { ops: [{ op: "accept_all" }, { op: "status", to: "done" }] },
    ])[1]!;
    appendFileSync(path, `${JSON.stringify(result(done, b.id))}\n`);
    // A different size is a changed file for the list's cache.
    assert.equal((await getSessionSummary(path))?.align, undefined);
  });
});

describe("the web derives what the extension derives", () => {
  test("src/lib/align alignStatusOf and foldAlignRows agree with the extension's alignStatus and fold", async () => {
    const { alignStatus } = await import("../pi-config/extensions/mode/align.ts");
    const web = await import("../src/lib/align");
    const all = calls([
      { ops: [{ op: "create", title: "A", summary: "s" }] },
      { ops: [{ op: "add", questions: [Q("x"), Q("y")] }] },
      { ops: [{ op: "decide", q: "q1", decision: "no" }] },
      { ops: [{ op: "drop_question", q: "q2", reason: "later" }] },
      { ops: [{ op: "reopen", q: "q2" }, { op: "accept_all" }, { op: "status", to: "implementing" }] },
      { ops: [{ op: "status", to: "done" }] },
      { doc: "al_1", ops: [{ op: "status", to: "open" }] },
      { ops: [{ op: "drop_alignment", reason: "gone" }] },
    ]);
    for (const d of all) assert.equal(web.alignStatusOf(d.doc!), alignStatus(d.doc!), `rev ${d.doc!.rev}`);
    const entries = [result(created, null), result(second, null), result(answered, null)];
    const rows = normalizeEntries(entries);
    assert.deepEqual(
      web.foldAlignRows(rows).map((e) => [e.doc.id, e.doc.rev, e.rowId]),
      foldAlignments(entries).docs.map((d) => [d.id, d.rev, entries.find((e) => (e.message.details as AlignDetails).doc?.id === d.id && (e.message.details as AlignDetails).doc?.rev === d.rev)!.id]),
    );
  });

  test("src/lib/align recommendedOption and optionLetter agree with the extension's", async () => {
    const ext = await import("../pi-config/extensions/mode/align.ts");
    const web = await import("../src/lib/align");
    const options = [{ label: "CSV", tradeoff: "t" }, { label: "CSV + gzip", tradeoff: "t" }, { label: "**Parquet**", tradeoff: "t" }, { label: "Ü-mode", tradeoff: "t" }];
    const choices = ["csv", " CSV + GZIP ", "CSV + gzip, smaller", "CSV — plain", "CSVs", "parquet", "**Parquet** it is", "ü-mode", "Avro", "", "   "];
    for (const choice of choices) {
      for (const opts of [options, undefined]) {
        const q = { options: opts, recommendation: { choice, why: "w" } };
        assert.equal(web.recommendedOption(q), ext.recommendedOption(q), JSON.stringify(q));
      }
    }
    for (let i = 0; i < 30; i++) assert.equal(web.optionLetter(i), ext.optionLetter(i));
  });
});

describe("a session written with the old op names", () => {
  test("its rows and its summary come from the results' snapshots, whatever the call's args said", async () => {
    // pi-config/extensions/mode/tests/align-old-ops.jsonl: written by align.ts before the op rename
    // (create + fromFile, accept "open", drop, edit of a question, exempt {why}).
    const fixture = readFileSync(new URL("../pi-config/extensions/mode/tests/align-old-ops.jsonl", import.meta.url), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    let parentId: string | null = "u1";
    const lines = fixture.map((entry) => {
      const chained = { ...entry, id: `old-${entry.id}`, parentId, timestamp: env.now };
      parentId = chained.id;
      return chained;
    });
    const rows = normalizeEntries(lines).filter((row) => row.kind === "align");
    assert.deepEqual(rows.map((row) => row.align?.line || (row.align?.exempt ? "exempt" : "")), [
      "created from file",
      "q1 accepted · q2 dropped · q3 edited",
      "q3 accepted · → implementing",
      "created",
      "dropped",
      "exempt",
    ]);
    const path = session("old-ops", lines);
    const scan = await readAlignScan(path, readFileSync(path).length, null);
    assert.equal(scan.found, true);
    assert.deepEqual(scan.summary, { openDocs: 1, openQuestions: 0, questionDocs: 0 });
  });
});

describe("readAlignScan: a file that shrank since its size was read", () => {
  // The list reads a size, then the file is rewritten smaller before the read. A read that returned
  // only the marker's overlap made no progress and looped forever, hanging the whole listing.
  const bounded = <T>(p: Promise<T>) => Promise.race([p, new Promise<"hung">((done) => setTimeout(() => done("hung"), 2000))]);
  test("from the start: a 1,900-byte file read as 5,000 bytes returns, with nothing found", async () => {
    const path = join(sessionsDir, "shrunk-fresh.jsonl");
    writeFileSync(path, `${"x".repeat(1899)}\n`);
    assert.deepEqual(await bounded(readAlignScan(path, 5000, null)), { size: 5000, found: false, summary: undefined });
  });
  test("resuming: the search restarts at the old end, which is now the file's end", async () => {
    const path = join(sessionsDir, "shrunk-resume.jsonl");
    writeFileSync(path, `${"x".repeat(1899)}\n`);
    const out = await bounded(readAlignScan(path, 1900 + 5000, { size: 1900, found: false, summary: undefined }));
    assert.notEqual(out, "hung");
  });
});

describe("adversarial review: the record rides the align row (§chat.alignment-review/record)", () => {
  test("a review op's snapshot keeps its record through the server's transcript row; a malformed record is no row", () => {
    const review = {
      reviewer: () => ({ use: { backend: "pi", model: "fake/sol", effort: "high" }, via: "primary" as const, retry: null }),
      startText: () => "start",
    };
    let docs: AlignDocument[] = [];
    const run = (call: unknown) => {
      const { details } = applyAlignCall(docs, call, { ...env, review });
      if (details.doc) docs = [...docs.filter((d) => d.id !== details.doc!.id), details.doc];
      return details;
    };
    run({ ops: [{ op: "create", title: "Queue", summary: "Persist it." }] });
    const started = run({ ops: [{ op: "review", phase: "plan", state: "running", reason: "persistence" }] });
    const [row] = normalizeEntry(result(started, null));
    assert.equal(row?.kind, "align");
    assert.deepEqual(row?.align?.doc?.review, { plan: { state: "running", reason: "persistence", model: "pi · fake/sol · high", at: env.now } });
    assert.deepEqual(row?.align?.changes, [{ kind: "review", phase: "plan", state: "running" }]);
    const bad = JSON.parse(JSON.stringify(started));
    bad.doc.review.plan.state = "maybe";
    assert.notEqual(normalizeEntry(result(bad, null))[0]?.kind, "align", "a malformed record fails the snapshot, like any field");
  });
});

describe("a card of differences is optional (§chat.alignment/session-mark)", () => {
  const user = (id: string, parentId: string, content: string) => ({ type: "message", id, parentId, message: { role: "user", content } });
  const D = (topic: string) => ({ ...Q(topic), spec: "§a/b", finding: `find_${topic.toLowerCase()}`, options: [{ label: Q(topic).recommendation.choice, tradeoff: "It stays.", outcome: "accept" }, { label: "Change it", tradeoff: "It is changed.", outcome: "change" }] });
  const card = { op: "create", title: "2 places where this work differs from what you agreed", summary: "Two differ.", questions: [D("Flag"), D("Count")], differences: "saved-views" };
  const [asked, shown, half, all] = calls([
    { ops: [{ op: "create", title: "Export", summary: "Download a session.", questions: [Q("Format")] }] },
    { ops: [card] },
    { doc: "al_2", ops: [{ op: "decide", q: "q1", decision: "Keep it", outcome: "accept" }] },
    { doc: "al_2", ops: [{ op: "decide", q: "q2", decision: "Keep it", outcome: "accept" }] },
  ]) as [AlignDetails, AlignDetails, AlignDetails, AlignDetails];
  const scan = async (name: string, lines: unknown[]) => {
    const path = session(name, lines);
    const { summary, open, differencesCard } = await readAlignScan(path, readFileSync(path).length, null);
    return { summary, open, differencesCard };
  };
  const waits = { openDocs: 1, openQuestions: 1, questionDocs: 1, lead: { id: "al_1", title: "Export" } };

  test("alone it counts nowhere: not in the wait, not in the row's number or dots; decided, not even as a card", async () => {
    const a = result(shown, "u1");
    assert.deepEqual(await scan("card-alone", [a]), { summary: undefined, open: undefined, differencesCard: { questions: 2, alignOn: true, noReplySince: true } });
    assert.deepEqual(await scan("card-decided", [a, result(all, a.id)]), { summary: undefined, open: undefined, differencesCard: undefined });
  });

  test("beside an ordinary alignment, that one counts as before, and a change to the card neither starts its wait again nor ends it", async () => {
    const a = result(asked, "u1");
    const b = result(shown, a.id);
    const c = result(half, b.id);
    assert.deepEqual(await scan("card-beside", [a, b, c]), { summary: waits, open: { alignments: 1, questions: 1 }, differencesCard: { questions: 1, alignOn: true, noReplySince: true } }, "it waits on, though the card was touched last");
    // The user moved on from al_1; then the chat works on the card alone.
    const after = await scan("card-touched", [a, user("u2", a.id, "do the rest first"), result(shown, "u2")]);
    assert.equal(after.summary, undefined, "al_1 doesn't wait again");
    assert.deepEqual(after.open, { alignments: 1, questions: 1 }, "it stays on the row's number");
    assert.deepEqual(after.differencesCard, { questions: 2, alignOn: true, noReplySince: true });
  });

  test("an older card of differences without the mark is an ordinary alignment on both sides: the list waits for it, and the Spec tab doesn't call it optional", () => {
    // Every sign the title rule went by: the title, a promise in each question, and one listed and checked draft.
    const unmarked = (d: AlignDetails): AlignDetails => {
      const { differences: _mark, ...doc } = structuredClone(d).doc!;
      return { ...d, doc } as AlignDetails;
    };
    for (const [what, details, counts] of [["with the mark", shown, false], ["without it", unmarked(shown), true]] as const) {
      const entry = result(details, null);
      const branch = [toHEntry(entry)!];
      const asked = sessionAlignOf(foldAlignments([entry]).docs);
      assert.equal(asked?.openQuestions, counts ? 2 : undefined, `${what}: the list`);
      assert.equal(openAlignOf(foldAlignments([entry]).docs)?.questions, counts ? 2 : undefined, `${what}: the row's number`);
      const cards = differenceCards(branch);
      assert.equal(cards.has("al_1") || cards.has("al_2"), !counts, `${what}: the Spec tab`);
    }
  });

  test("the user writing ends the hold on the guesses, an Overseer's message or a wake-up doesn't; align off says so", async () => {
    const a = result(shown, "u1");
    const hold = async (name: string, lines: unknown[]) => (await scan(name, [a, ...lines])).differencesCard;
    assert.deepEqual(await hold("card-user", [user("u2", a.id, "what about the icon?")]), { questions: 2, alignOn: true });
    assert.deepEqual(await hold("card-user-then-card", [user("u2", a.id, "2a"), result(half, "u2")]), { questions: 1, alignOn: true, noReplySince: true }, "the chat put the answer on: held again");
    assert.deepEqual(await hold("card-overseer", [user("o1", a.id, "go on"), { type: "custom", id: "m1", parentId: "o1", customType: "sova-overseer-sent", data: { v: 1, targetId: "o1", overseerId: "po-1" } }]), { questions: 2, alignOn: true, noReplySince: true });
    assert.deepEqual(await hold("card-wake", [user("w1", a.id, "[wake_nudge n1] Scheduled wakeup fired (set 3m ago).\nReason: check")]), { questions: 2, alignOn: true, noReplySince: true });
    assert.deepEqual(await hold("card-align-off", [{ type: "custom", id: "m0", parentId: a.id, customType: "mode", data: { mode: "normal", active: { version: 1, mode: "normal", strict: false, minorModes: [] } } }]), { questions: 2, noReplySince: true });
  });

  test("the list's row carries it, and the guess it holds back is no mark there and no item in the digest; another kind of ask is both, and so is the next guess once the user wrote", async () => {
    const { updateSignals } = await import("./signals-store");
    const { buildDigest } = await import("./attention");
    const { readDecisionSettings, writeDecisionSettings } = await import("./decide-settings");
    const a = result(shown, "u1");
    const path = session("card-row", [a]);
    const s = readDecisionSettings();
    writeDecisionSettings({ ...s, features: { ...s.features, attention: true } });
    const now = Date.now();
    const judged = (choice: string) => updateSignals((d) => void (d.sessions["card-row"] = { turnId: "t", replyAt: now, at: now, provider: "jev", model: "m", schema: 3, answers: { asks_user: { type: "boolean", p: 0.95 }, ask_kind: { type: "choice", choice, probabilities: {}, confidence: 1 } } }));
    const row = async () => (await getSessionSummary(path))!;
    /** The row's marks, and what the digest makes of that row. */
    const shows = async () => { const summary = await row(); return [summary.signals?.kinds, buildDigest([{ summary, dialogs: [], queued: 0, failedWorkers: 0, activitySince: 0 }], now).items.map((i) => i.kind)]; };
    const asks = [["asks-you"], ["asks-you"]];
    judged("needs-info");
    assert.deepEqual(await shows(), asks, "a question the card doesn't answer");
    judged("choose-between-options");
    assert.deepEqual(await shows(), [undefined, []]);
    const held = await row();
    assert.deepEqual([held.align, held.alignOpen, held.differencesCard, held.signals], [undefined, undefined, { questions: 2, alignOn: true, noReplySince: true }, undefined]);
    appendFileSync(path, `${JSON.stringify(user("u2", a.id, "and the icon?"))}\n`);
    assert.deepEqual(await shows(), asks, "the user wrote: the next guess is a real one");
  });

  test("what an Overseer reads: such a card is open and optional; beside a real wait, both are said", () => {
    const entries = [result(asked, null), result(shown, null)];
    assert.match(alignmentText([entries[1]], { waits: false }), /^A card of differences is open; it is optional\.\n\nal_2 /);
    assert.match(alignmentText(entries, { waits: true }), /^The session waits on the user's answers now\.\nA card of differences is open; it is optional\./);
    assert.match(alignmentText(entries, { waits: false, doc: "al_1" }), /^The session is not waiting on the user's answers \(they spoke since, or align is off\)\.\n\nal_1 /);
  });
});

describe("a file untouched 30+ days: its align scan keeps the answer, not the stored lines", () => {
  const line = (e: unknown) => `${JSON.stringify(e)}\n`;
  const fresh = async (path: string) => readAlignScan(path, readFileSync(path).length, null);
  const age = (path: string, ms: number) => {
    const at = (Date.now() - ms) / 1000;
    utimesSync(path, at, at);
  };

  test("aging in the cache drops the entries; the summary is the same before and after; grown, the next read equals a fresh full scan", async () => {
    const a = result(created, "u1");
    const path = session("old-aging", [a]);
    const before = await getSessionSummary(path);
    assert.ok(before?.align && cachedAlignScan(path)?.entries, "recent: an answer and its stored entries");
    releaseOldScans();
    assert.ok(cachedAlignScan(path)?.entries, "under 30 days: kept");
    releaseOldScans(Date.now() + OLD_SCAN_MS);
    assert.deepEqual(cachedAlignScan(path), { size: readFileSync(path).length, found: true, summary: before.align, open: before.alignOpen }, "the answers alone");
    assert.deepEqual(await getSessionSummary(path), before, "the list's summary is unchanged");
    appendFileSync(path, line(result(answered, a.id)));
    const grown = await getSessionSummary(path);
    const full = await fresh(path);
    assert.deepEqual(grown?.align, full.summary, "the same answer as a never-dropped scan");
    assert.notDeepEqual(grown?.align, before.align, "and the growth counted");
    assert.deepEqual(cachedAlignScan(path)?.entries, full.entries, "recent again: the whole file's entries");
  });

  test("a file already old when read stores no entries, answers as a full scan does, and a later growth reads it whole", async () => {
    const a = result(created, "u1");
    const path = session("old-at-read", [a]);
    age(path, OLD_SCAN_MS + 60_000);
    const first = await getSessionSummary(path);
    assert.deepEqual(first?.align, (await fresh(path)).summary);
    assert.equal(cachedAlignScan(path)?.entries, undefined);
    appendFileSync(path, line(result(second, a.id)));
    const full = await fresh(path);
    assert.deepEqual((await getSessionSummary(path))?.align, full.summary);
    assert.deepEqual(cachedAlignScan(path)?.entries, full.entries);
  });

  test("a listing drops the entries of a cached file that has aged past 30 days, and only of that one", async () => {
    const oldPath = session("old-listed", [result(created, "u1")]);
    const newPath = session("new-listed", [result(created, "u1")]);
    age(oldPath, OLD_SCAN_MS - 300);
    await getSessionSummary(oldPath);
    await getSessionSummary(newPath);
    assert.ok(cachedAlignScan(oldPath)?.entries, "still under 30 days when read");
    await new Promise((done) => setTimeout(done, 400));
    const rows = await listSessions();
    assert.equal(cachedAlignScan(oldPath)?.entries, undefined, "past 30 days at the listing: dropped");
    assert.ok(cachedAlignScan(newPath)?.entries, "a recent file keeps them");
    assert.deepEqual(rows.find((r) => r.path === oldPath)?.align, (await fresh(oldPath)).summary, "its row still shows the answer");
  });
});
