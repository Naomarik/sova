// Run: npx tsx --test src/lib/timeline.test.ts (or npm test)
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AlignChangeInfo, AlignDocInfo, OutlineSnapshot, RewindInfo, SessionOutline, TranscriptItem } from "../../shared/protocol";
import { inputCount, showInputsOnTimelineLabel } from "./input-count";
import { inputRows, rewoundAt, viewRows } from "./inputs";
import {
  alignLifecycleVerb,
  anchorTime,
  jumpPrefix,
  chapterRows,
  clockRange,
  groupRuns,
  rowTooltip,
  runLabel,
  densityLine,
  GAP_MS,
  inputTurns,
  MARKER_TITLE,
  markerRows,
  newestFirst,
  outlineRows,
  timelineRows,
  timelineState,
  turnPreview,
  withGaps,
  type TimelineRow,
} from "./timeline";

/** Minutes past a fixed hour, as the ISO stamp every fixture entry carries. */
const at = (min: number, sec = 0) => `2026-09-21T10:${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}.000Z`;

const user = (id: string, min: number, text = id, images = 0): TranscriptItem => ({
  id,
  kind: "user",
  text,
  images: images ? Array.from({ length: images }, () => "data:image/png;base64,") : undefined,
  at: at(min), meta: { type: "message" },
});
const say = (id: string, min: number, text = "ok"): TranscriptItem => ({ id, kind: "assistant-text", text, at: at(min), meta: { type: "message" } });
const tool = (id: string, min: number, name = "read_file", toolCallId = id): TranscriptItem => ({
  id,
  kind: "tool-call",
  text: name,
  toolCallId,
  at: at(min),
  meta: { type: "message", role: "assistant" },
  tool: { summary: "scout", ...(name === "agent_spawn" || name === "team_create" ? { spawn: "scout" } : {}), lazy: true, bytes: 17 },
});
const compaction = (id: string, min: number, summary = "Read the pane, wrote the tab.\nMore.", tokensBefore = 67401): TranscriptItem => ({
  id,
  kind: "info",
  text: `Compacted (${tokensBefore} tokens): ${summary}`,
  at: at(min),
  meta: { type: "compaction", summary, tokensBefore },
});
const wake = (id: string, min: number, reason?: string): TranscriptItem => ({
  id,
  kind: "wake",
  text: `[wake_nudge ${id}] Scheduled wakeup fired (set 1m ago).\nReason: ${reason ?? "(none)"}\nContinue.`,
  wake: { id, ...(reason ? { reason } : {}) },
  at: at(min), meta: { type: "message" },
});
const change = (id: string, min: number, text: string): TranscriptItem => ({ id, kind: "info", text, at: at(min), meta: { type: "model_change" } });
const report = (id: string, min: number, name: string, outcome: string): TranscriptItem => ({
  id,
  kind: "report",
  text: "done",
  report: { source: "subagent-complete", agent: { id: "ag_01", name, status: "done", outcome }, body: "done", preview: "shipped it", truncated: false },
  at: at(min),
  meta: { type: "custom_message" },
});

const outline = (topics: SessionOutline["topics"], over: Partial<SessionOutline> = {}): SessionOutline => ({
  now: "writing the tab",
  overall: "",
  lastHeading: null,
  state: "fresh",
  generatedAt: Date.parse(at(30)),
  topics,
  ...over,
});
const topic = (id: string, heading: string, entryId: string | null, atMs: number, manual = false, anchorAt?: number) => ({ id, heading, bullets: [], at: atMs, manual, entryId, anchorAt });
const rewind = (id: string, min: number, targetId = "u1", fromLeafId = "a9"): RewindInfo => ({ id, timestamp: at(min), targetId, fromLeafId });
const snapshot = (id: string, min: number, now = id): OutlineSnapshot => ({ id, timestamp: at(min), now, overall: `overall ${id}`, generatedAt: Date.parse(at(min)) });

const kinds = (rows: TimelineRow[]) => rows.map((r) => r.kind);

// ---- Anchors ------------------------------------------------------------------------------------

test("anchorTime resolves an exact id, an assistant block prefix, and nothing else", () => {
  const items = [user("u1", 1), say("a1:0", 2)];
  assert.equal(anchorTime(items, "u1"), at(1));
  assert.equal(anchorTime(items, "a1"), at(2), "an entry id resolves to its first block row");
  assert.equal(anchorTime(items, "a1:0"), at(2));
  assert.equal(anchorTime(items, "gone"), null);
  assert.equal(anchorTime(items, null), null);
});

// ---- Inputs -------------------------------------------------------------------------------------

test("inputTurns counts the replies and tools of each turn, up to the next message", () => {
  const turns = inputTurns([user("u1", 0), say("a1:0", 1), tool("a1:1", 2), tool("a1:2", 3), say("a1:3", 6), user("u2", 8), say("a2:0", 9)]);
  assert.deepEqual(turns.map((t) => t.id), ["u1", "u2"]);
  assert.equal(turns[0]!.replies, 2);
  assert.equal(turns[0]!.tools, 2);
  assert.equal(turns[0]!.elapsedMs, 6 * 60_000, "input → the turn's last stamped row");
  assert.equal(turns[1]!.replies, 1);
  assert.equal(turns[1]!.tools, 0);
});

test("inputTurns previews the first line, collapsed; images and empties say what they are", () => {
  const [a, b, c] = inputTurns([user("u1", 0, "  fix   the\tbug\nand more"), user("u2", 1, "", 2), user("u3", 2, "")]);
  assert.equal(turnPreview(a!), "fix the bug");
  assert.equal(turnPreview(b!), "2 images");
  assert.equal(turnPreview(c!), "Empty message");
});

test("densityLine drops the clauses that are zero, and is empty when all of them are", () => {
  const [turn] = inputTurns([user("u1", 0), say("a1:0", 1), say("a1:1", 2), tool("a1:2", 6)]);
  assert.equal(densityLine(turn!), "2 replies · 1 tool · 6m");
  const [alone] = inputTurns([user("u1", 0)]);
  assert.equal(densityLine(alone!), "");
  const [quiet] = inputTurns([user("u1", 0), say("a1:0", 0)]);
  assert.equal(densityLine(quiet!), "1 reply", "same second: no elapsed clause");
});

test("inputTurns anchors a fired wake nudge as its own turn, previewed by its reason", () => {
  const turns = inputTurns([user("u1", 0), say("a1:0", 1), wake("n1", 5, "check the build"), say("a2:0", 6)]);
  assert.deepEqual(turns.map((t) => t.id), ["u1", "n1"]);
  assert.equal(turnPreview(turns[1]!), "check the build");
  assert.equal(turns[1]!.replies, 1);
});

test("inputTurns falls back to the nudge's own title when it carries no reason", () => {
  const [, n] = inputTurns([user("u1", 0), wake("n1", 1)]);
  assert.equal(turnPreview(n!), "Wake nudge n1");
});

test("inputRows lists a fired wake nudge alongside ordinary inputs, text kept raw", () => {
  const rows = inputRows([user("u1", 0), wake("n1", 1, "check the build")]);
  assert.deepEqual(rows.map((r) => r.id), ["u1", "n1"]);
  assert.equal(rows[1]!.preview, "check the build");
  assert.equal(rows[1]!.text, wake("n1", 1, "check the build").text);
});

// ---- Chapters -----------------------------------------------------------------------------------

test("chapterRows take the anchored message's time, not the summary's", () => {
  const items = [user("u1", 5), say("a1:0", 6)];
  const [row] = chapterRows(outline([topic("t1", "The pane", "a1", Date.parse(at(59)))]), items);
  assert.equal(row!.at, at(6));
  assert.equal(row!.flagged, undefined);
  assert.equal(row!.entryId, "a1");
});

test("a chapter with neither a stamp nor an anchor falls back to the summary's time, flagged", () => {
  const [row] = chapterRows(outline([topic("t1", "Compacted away", "gone", Date.parse(at(40)))]), [user("u1", 5)]);
  assert.equal(row!.at, at(40));
  assert.equal(row!.flagged, true, "summary clock, not the event's");
  assert.equal(row!.meta, "summary time", "the flag is in words, not only in dimmed ink");
});

test("a chapter whose anchor is gone lands on the snapshot's own stamp, unflagged", () => {
  const [row] = chapterRows(outline([topic("t1", "Compacted away", "gone", Date.parse(at(40)), false, Date.parse(at(6)))]), [user("u1", 5)]);
  assert.equal(row!.at, at(6), "the stamp survives the anchor being compacted off the branch");
  assert.equal(row!.flagged, undefined);
  assert.equal(row!.entryId, "gone", "the jump is still offered — the toast is the spec's answer");
});

test("a chapter with neither an anchor nor a time gets no row", () => {
  assert.deepEqual(chapterRows(outline([topic("t1", "Nowhere", null, 0)]), []), []);
  assert.deepEqual(chapterRows(null, []), []);
});

test("chapterRows keeps a manual topic's flag, for the # the strip draws", () => {
  const [row] = chapterRows(outline([topic("t1", "Pinned", null, Date.parse(at(9)), true)]), []);
  assert.equal(row!.manual, true);
});

// ---- Markers ------------------------------------------------------------------------------------

/** A call and its result, in the same minute. */
const ran = (call: TranscriptItem): TranscriptItem[] => [call, { id: `${call.id}-r`, kind: "tool-result", toolCallId: call.toolCallId, at: call.at, tool: {} }];

test("markerRows reads compactions, spawns, retires and setting changes", () => {
  const rows = markerRows([
    user("u1", 0),
    ...ran(tool("s1", 1, "agent_spawn")),
    ...ran(tool("t1", 2, "team_create")),
    tool("r1", 3, "read_file"),
    report("rep1", 4, "scout", "success"),
    compaction("c1", 5),
    change("m1", 6, "Model: anthropic/claude-opus-5"),
  ]);
  assert.deepEqual(rows.map((r) => r.marker), ["spawn", "spawn", "retire", "compaction", "change"]);
  assert.equal(rows[0]!.title, "scout started", "the spawn's named agent");
  assert.equal(rows[1]!.title, "Team scout started");
  assert.equal(rows[2]!.title, "scout finished");
  assert.equal(rows[3]!.title, "Compacted · 67,401 tokens summarized");
  assert.equal(rows[3]!.full, "Read the pane, wrote the tab.", "the summary is the tooltip, not a second row");
  assert.equal(rows[4]!.title, "Model → anthropic/claude-opus-5");
  assert.equal(rows[4]!.entryId, undefined, "its row renders nothing in the thread: no jump");
});

test("the Slim tools setting's folded spawns mark the timeline as agent_spawn and team_create do; its other ops don't", () => {
  const folded = (id: string, min: number, name: string, spawnOf?: "agent" | "team"): TranscriptItem => ({
    ...tool(id, min, name),
    tool: { summary: "spawn · scout", ...(spawnOf ? { spawn: "scout", spawnOf } : {}), lazy: true, bytes: 30 },
  });
  const rows = markerRows([folded("a1", 1, "agent_ops", "agent"), folded("t1", 2, "team_ops", "team"), folded("l1", 3, "agent_ops"), folded("l2", 4, "team_ops")].flatMap(ran));
  assert.deepEqual(rows.map((r) => r.title), ["scout started", "Team scout started"]);
});

test("a compaction with no token count still reads as one", () => {
  const [row] = markerRows([{ id: "c1", kind: "info", text: "Compacted", at: at(1), meta: { type: "compaction" } }]);
  assert.equal(row!.title, MARKER_TITLE.compaction);
});

test("markerRows invents no rewind of its own: they come from the insight, not the transcript", () => {
  assert.equal(MARKER_TITLE.rewind, "Rewound to an earlier message");
  assert.deepEqual(markerRows([user("u1", 0), say("a1:0", 1)]), []);
});

test("a rewind becomes a marker at its own time, with nothing to jump to", () => {
  const [row] = markerRows([user("u1", 0)], [rewind("rw1", 7)]);
  assert.equal(row!.marker, "rewind");
  assert.equal(row!.at, at(7));
  assert.equal(row!.title, MARKER_TITLE.rewind);
  assert.equal(row!.entryId, undefined, "its target left the branch, so a jump could only toast");
  assert.equal(row!.key, "marker:rewind:rw1");
});

test("a rewind with no timestamp gets no row: it cannot be placed on an axis", () => {
  assert.deepEqual(markerRows([], [{ id: "rw1", timestamp: "", targetId: "u1", fromLeafId: "a9" }]), []);
});

test("markerRows skips an entry with no timestamp: it cannot be placed on an axis", () => {
  assert.deepEqual(markerRows([{ id: "c1", kind: "info", text: "Compacted", meta: { type: "compaction" } }]), []);
});

// ---- Alignment lifecycle ------------------------------------------------------------------------

const alignDoc = (over: Partial<AlignDocInfo> = {}): AlignDocInfo => ({
  id: "al_1",
  title: "Fold the timeline",
  summary: "Alignment lifecycle rows on the Timeline.",
  findings: [],
  approach: [],
  rejected: [],
  questions: [],
  phase: "open",
  next: { f: 1, a: 1, x: 1, q: 1 },
  rev: 1,
  createdAt: at(0),
  updatedAt: at(0),
  ...over,
});
const alignRow = (id: string, min: number, changes: AlignChangeInfo[], doc: AlignDocInfo | undefined = alignDoc()): TranscriptItem => ({
  id,
  kind: "align",
  text: "",
  toolCallId: `call-${id}`,
  at: at(min),
  align: { v: 1, ...(doc ? { doc } : {}), changes, line: "" },
});

/** Every change an `align` call can report, and the word its Timeline row says (null: no row).
    Typed over the union's kinds, so a new kind fails the typecheck until it is placed here. */
const LIFECYCLE: Record<AlignChangeInfo["kind"], [AlignChangeInfo, string | null][]> = {
  created: [[{ kind: "created" }, "started"], [{ kind: "created", fromFile: true }, "started"]],
  status: [
    [{ kind: "status", to: "implementing" }, "implementing"],
    [{ kind: "status", to: "done" }, "done"],
    [{ kind: "status", to: "open" }, "reopened"],
  ],
  dropped: [[{ kind: "dropped" }, "dropped"]],
  added: [[{ kind: "added", ids: ["f2"] }, null]],
  edited: [[{ kind: "edited", ids: ["a1"] }, null]],
  removed: [[{ kind: "removed", ids: ["x1"] }, null]],
  decided: [[{ kind: "decided", q: "q1" }, null]],
  reopened: [[{ kind: "reopened", q: "q1" }, null]],
  "question-dropped": [[{ kind: "question-dropped", q: "q1" }, null]],
  accepted: [[{ kind: "accepted", qs: ["q1", "q2"] }, null]],
  review: [[{ kind: "review", phase: "plan", state: "clear" }, null]],
  "blocker-closed": [[{ kind: "blocker-closed", phase: "diff", id: "b1" }, null]],
};

test("an alignment's lifecycle changes each get a marker; answers, edits and reviews get none", () => {
  for (const [change, verb] of Object.values(LIFECYCLE).flat()) {
    assert.equal(alignLifecycleVerb(change), verb, JSON.stringify(change));
    const rows = markerRows([alignRow("r1", 3, [change], alignDoc({ phase: "dropped", droppedWhy: "Superseded by al_2" }))]);
    if (verb === null) {
      assert.deepEqual(rows, [], JSON.stringify(change));
      continue;
    }
    assert.deepEqual(
      rows,
      [
        {
          key: "marker:align:r1:0",
          kind: "marker",
          marker: "align",
          at: at(3),
          // The call's own row: what the composer chip jumps to, the card or its one-line copy.
          entryId: "r1",
          title: `Alignment al_1 ${verb} · Fold the timeline`,
          // A drop's hover is its reason; every other row's is the summary.
          full: change.kind === "dropped" ? "Superseded by al_2" : "Alignment lifecycle rows on the Timeline.",
        },
      ],
      JSON.stringify(change),
    );
  }
});

test("one align call with several lifecycle changes gives one row each, in the call's order", () => {
  const rows = markerRows([alignRow("r1", 3, [{ kind: "created" }, { kind: "decided", q: "q1" }, { kind: "status", to: "implementing" }])]);
  assert.deepEqual(
    rows.map((r) => [r.key, r.title]),
    [
      ["marker:align:r1:0", "Alignment al_1 started · Fold the timeline"],
      ["marker:align:r1:2", "Alignment al_1 implementing · Fold the timeline"],
    ],
  );
});

test("an align exemption gets no row: it is about no alignment", () => {
  const exempt: TranscriptItem = { ...alignRow("r1", 3, [], undefined), align: { v: 1, changes: [], line: "exempt", exempt: { why: "a one-line fix" } } };
  assert.deepEqual(markerRows([exempt]), []);
  assert.deepEqual(timelineRows([user("u1", 0), exempt], null).filter((r) => r.kind !== "density").map((r) => r.kind), ["input"]);
});

test("alignment rows sit on the axis by time, jump with their own words, and Inputs Only hides them", () => {
  const items = [user("u1", 0), alignRow("r1", 1, [{ kind: "created" }]), user("u2", 2), alignRow("r2", 3, [{ kind: "dropped" }])];
  const all = timelineRows(items, null).filter((r) => r.kind !== "density");
  assert.deepEqual(
    all.map((r) => r.key),
    ["input:u1", "marker:align:r1:0", "input:u2", "marker:align:r2:0"],
  );
  assert.equal(jumpPrefix(all[1]!), "Jump to this alignment: ");
  assert.equal(jumpPrefix(all[0]!), "Jump to this message: ");
  assert.deepEqual(
    timelineRows(items, null, [], GAP_MS, { inputsOnly: true }).filter((r) => r.kind !== "density").map((r) => r.key),
    ["input:u1", "input:u2"],
  );
});

// ---- Gaps ---------------------------------------------------------------------------------------

test("withGaps puts a dotless idle line between rows further apart than the threshold", () => {
  const rows: TimelineRow[] = [
    { key: "a", kind: "input", at: at(0), title: "one" },
    { key: "b", kind: "input", at: at(5), title: "two" },
    { key: "c", kind: "input", at: at(43), title: "three" },
  ];
  const got = withGaps(rows, 10 * 60_000);
  assert.deepEqual(kinds(got), ["input", "input", "gap", "input"]);
  assert.equal(got[2]!.title, "idle 38m");
  assert.equal(got[2]!.at, undefined, "a gap is the space between events, not an event");
});

// ---- The whole axis -----------------------------------------------------------------------------

test("timelineRows merges by time and follows each input with its density row", () => {
  const items = [user("u1", 0, "start the tab"), say("a1:0", 1), tool("a1:1", 2), compaction("c1", 3), user("u2", 4, "now the tests")];
  const rows = timelineRows(items, null);
  assert.deepEqual(kinds(rows), ["input", "density", "marker", "input"]);
  assert.equal(rows[0]!.title, "start the tab");
  assert.equal(rows[1]!.title, "1 reply · 1 tool · 3m", "the span runs to the turn's last stamped row, compaction included");
  assert.equal(rows[0]!.meta, undefined, "the density moved to its own row");
  assert.equal(rows[3]!.meta, undefined, "a turn with nothing after it gets no density row");
});

test("timelineRows sits a chapter beside its anchor, in transcript order", () => {
  const items = [user("u1", 0), say("a1:0", 0), user("u2", 0)];
  const rows = timelineRows(items, outline([topic("t1", "The chapter", "a1", Date.parse(at(59)))]));
  assert.deepEqual(rows.map((r) => r.title), ["u1", "1 reply", "The chapter", "u2"]);
});

test("timelineRows gaps the quiet stretches of a whole session", () => {
  const rows = timelineRows([user("u1", 0), say("a1:0", 1), user("u2", 40)], null, [], 10 * 60_000);
  assert.deepEqual(kinds(rows), ["input", "density", "gap", "input"]);
});

test("timelineRows keeps two rewinds in order among the rows around them", () => {
  const items = [user("u1", 0), say("a1:0", 1), user("u2", 4), say("a2:0", 5)];
  const rows = timelineRows(items, null, [rewind("rw1", 2), rewind("rw2", 6)]);
  assert.deepEqual(rows.map((r) => r.title), ["u1", "1 reply · 1m", MARKER_TITLE.rewind, "u2", "1 reply · 1m", MARKER_TITLE.rewind]);
  assert.deepEqual(rows.map((r) => r.key).filter((k) => k.startsWith("marker:")), ["marker:rewind:rw1", "marker:rewind:rw2"]);
});

test("timelineRows of an empty transcript is empty", () => {
  assert.deepEqual(timelineRows([], null), []);
});

// ---- Display order ------------------------------------------------------------------------------

test("newestFirst puts the last chronological row on top", () => {
  const rows = timelineRows([user("u1", 0), say("a1:0", 1), compaction("c1", 3), user("u2", 4, "latest")], null);
  const shown = newestFirst(rows);
  assert.equal(shown[0]!.title, "latest");
  assert.deepEqual(kinds(shown), ["input", "marker", "input", "density"]);
});

test("newestFirst keeps each input's density row directly beneath it, turn after turn", () => {
  const rows = timelineRows([user("u1", 0), say("a1:0", 1), user("u2", 4), say("a2:0", 6)], null);
  assert.deepEqual(
    newestFirst(rows).map((r) => r.title),
    ["u2", "1 reply · 2m", "u1", "1 reply · 1m"],
    "a plain reverse would float each density line above the message that caused it",
  );
  assert.deepEqual(newestFirst(rows).map((r) => r.key), ["input:u2", "density:input:u2", "input:u1", "density:input:u1"]);
});

test("newestFirst keeps a gap between the same two rows it separated", () => {
  const rows = timelineRows([user("u1", 0), say("a1:0", 1), user("u2", 40)], null, [], 10 * 60_000);
  assert.deepEqual(kinds(rows), ["input", "density", "gap", "input"]);
  const shown = newestFirst(rows);
  assert.deepEqual(kinds(shown), ["input", "gap", "input", "density"]);
  assert.deepEqual([shown[0]!.title, shown[2]!.title], ["u2", "u1"], "u2 above the gap, u1 with its density below");
});

test("newestFirst turns chapters and markers over among themselves, each a group of one", () => {
  const items = [user("u1", 0), say("a1:0", 1), compaction("c1", 6), user("u2", 8)];
  const chapters = outline([topic("t1", "The start", "u1", 0), topic("t2", "The tests", "u2", 0)]);
  const rows = timelineRows(items, chapters, [rewind("rw1", 7)], GAP_MS, { outlines: [snapshot("o1", 4, "first"), snapshot("o2", 7, "second"), snapshot("o3", 9, "now")] });
  const markers = (list: TimelineRow[]) => list.filter((r) => r.kind === "marker" || r.kind === "chapter").map((r) => r.key);
  assert.ok(markers(rows).length >= 5, "two chapters and at least three markers to turn over");
  assert.deepEqual(markers(newestFirst(rows)), markers(rows).reverse());
  assert.equal(newestFirst(rows).length, rows.length, "no row lost or doubled");
});

test("newestFirst of nothing is nothing, and of one row is that row", () => {
  assert.deepEqual(newestFirst([]), []);
  const one: TimelineRow[] = [{ key: "a", kind: "marker", at: at(0), title: "one" }];
  assert.deepEqual(newestFirst(one), one);
});

test("newestFirst leaves the chronological list as it was", () => {
  const rows = timelineRows([user("u1", 0), say("a1:0", 1), user("u2", 4)], null);
  const before = rows.map((r) => r.key);
  newestFirst(rows);
  assert.deepEqual(rows.map((r) => r.key), before);
});

// ---- Outline history ----------------------------------------------------------------------------

test("outlineRows draws every past summary as a goal marker, and leaves the newest to the strip", () => {
  const rows = outlineRows([snapshot("o1", 2, "reading the pane"), snapshot("o2", 5, "writing the tab"), snapshot("o3", 9, "the current goal")]);
  assert.deepEqual(rows.map((r) => r.title), ["Goal · reading the pane", "Goal · writing the tab"]);
  assert.ok(!rows.some((r) => r.title.includes("the current goal")), "the newest is the strip's current goal, not a row");
  assert.equal(rows[0]!.marker, "outline");
  assert.equal(rows[0]!.at, at(2));
  assert.equal(rows[0]!.full, undefined, "`overall` is another fact, never a longer version of the line");
  assert.equal(rows[0]!.entryId, undefined, "a topic-outline entry renders nothing in the thread: no jump");
  assert.equal(rows[0]!.key, "marker:outline:o1");
});

test("outlineRows: one snapshot is only the current goal, and none is nothing", () => {
  assert.deepEqual(outlineRows([snapshot("o1", 2)]), []);
  assert.deepEqual(outlineRows([]), []);
  assert.deepEqual(outlineRows(undefined), []);
});

test("an outline with no now line falls back to the first line of its overall", () => {
  const [row] = outlineRows([{ ...snapshot("o1", 2, ""), overall: "Built the tab.\nThen tests." }, snapshot("o2", 3)]);
  assert.equal(row!.title, "Goal · Built the tab.");
  assert.equal(row!.full, "Built the tab.\nThen tests.", "the row cuts it to one line, so the tooltip is the whole thing");
});

test("timelineRows merges outline snapshots in time order with everything else", () => {
  const items = [user("u1", 0), say("a1:0", 1), compaction("c1", 6), user("u2", 8)];
  const rows = timelineRows(items, null, [], GAP_MS, { outlines: [snapshot("o1", 4, "first"), snapshot("o2", 7, "second"), snapshot("o3", 9, "now")] });
  assert.deepEqual(rows.map((r) => r.title), ["u1", "1 reply · 6m", "Goal · first", "Compacted · 67,401 tokens summarized", "Goal · second", "u2"]);
});

// ---- Inputs Only --------------------------------------------------------------------------------

test("Inputs Only keeps your messages, their density lines and the gaps between them — nothing else", () => {
  const items = [
    user("u1", 0),
    say("a1:0", 1),
    tool("s1", 2, "agent_spawn"),
    change("m1", 3, "Model: anthropic/claude-opus-5"),
    compaction("c1", 30),
    user("u2", 50),
  ];
  const opts = { outlines: [snapshot("o1", 20), snapshot("o2", 40)], inputsOnly: true };
  const rows = timelineRows(items, outline([topic("t1", "A chapter", "a1", 0)]), [rewind("rw1", 25)], GAP_MS, opts);
  assert.deepEqual(kinds(rows), ["input", "density", "gap", "input"]);
  assert.equal(rows[1]!.title, "1 reply · 1 tool · 30m", "each input keeps its own meta line");
  assert.equal(rows[2]!.title, "idle 50m", "the gap is measured between the rows that remain");
  const all = timelineRows(items, outline([topic("t1", "A chapter", "a1", 0)]), [rewind("rw1", 25)], GAP_MS, { ...opts, inputsOnly: false });
  assert.ok(all.some((r) => r.marker === "outline") && all.some((r) => r.kind === "chapter"), "off, the same session shows the rest");
});

test("Inputs Only on a session with no messages is empty", () => {
  assert.deepEqual(timelineRows([compaction("c1", 1)], null, [], GAP_MS, { inputsOnly: true }), []);
});

// ---- Rewind state -------------------------------------------------------------------------------

const inputsOf = (items: TranscriptItem[]) => inputRows(items);

test("with a view, every input row carries its state; without one, none does", () => {
  const items = [user("u1", 0), user("u2", 1)];
  assert.equal(timelineRows(items, null)[0]!.state, undefined);
  const rows = timelineRows(items, null, [], GAP_MS, { view: viewRows(inputsOf(items), null) });
  assert.deepEqual(rows.map((r) => r.state), ["active", "active"]);
});

test("after a rewind the boundary and the rows it left behind come back, in time order, after the branch", () => {
  const before = [user("u1", 0), say("a1:0", 1), user("u2", 2), say("a2:0", 3), user("u3", 4)];
  const shadow = rewoundAt(inputsOf(before), "u2")!;
  const after = before.slice(0, 2); // the reload: the branch now ends before u2
  const view = viewRows(inputsOf(after), shadow);
  const rows = timelineRows(after, null, [rewind("rw1", 6)], GAP_MS, { view });
  assert.deepEqual(
    rows.map((r) => `${r.title}${r.state ? `:${r.state}` : ""}`),
    ["u1:active", "1 reply · 1m", "u2:boundary", "u3:abandoned", MARKER_TITLE.rewind],
  );
  assert.equal(rows[2]!.entryId, "u2", "the boundary still names its message");
  const filtered = timelineRows(after, null, [rewind("rw1", 6)], GAP_MS, { view, inputsOnly: true });
  assert.deepEqual(filtered.map((r) => r.state ?? r.kind), ["active", "density", "boundary", "abandoned"], "the filter keeps them: they are your messages");
});

test("a fetch from before the rewind still holds the abandoned rows: they show once, with their density", () => {
  const before = [user("u1", 0), user("u2", 2), say("a2:0", 3)];
  const view = viewRows(inputsOf(before), rewoundAt(inputsOf(before), "u2"));
  const rows = timelineRows(before, null, [], GAP_MS, { view });
  assert.deepEqual(rows.map((r) => r.state ?? r.kind), ["active", "boundary", "density"]);
});

test("the composer's inputs trigger names the Timeline, singular throughout at one", () => {
  assert.equal(showInputsOnTimelineLabel(1), "1 input in this chat — show it on the Timeline");
  assert.equal(showInputsOnTimelineLabel(7), "7 inputs in this chat — show them on the Timeline");
});

// ---- The state line -----------------------------------------------------------------------------

test("timelineState mirrors the outline strip: when it was made, and whether it has fallen behind", () => {
  const now = Date.parse(at(33));
  assert.equal(timelineState(outline([]), now)!.text, "Updated 3m ago · current");
  assert.equal(timelineState(outline([], { state: "stale" }), now)!.text, "Updated 3m ago · behind the latest messages");
  assert.match(timelineState(outline([], { state: "failed-keeping-last" }), now)!.text, /the last update failed/);
  assert.equal(timelineState(outline([], { state: "updating" }), now)!.text, "Updating");
  assert.equal(timelineState(outline([], { generatedAt: 0 }), now), null, "never generated: no claim about freshness");
  assert.equal(timelineState(null, now), null);
});

test("inputTurns skips a link-opened turn, and its work never counts toward the input before it", () => {
  const link: TranscriptItem = { id: "l1", kind: "link", text: "partner", at: at(4), meta: { type: "message" } };
  const turns = inputTurns([user("u1", 0), say("a1:0", 1), link, say("a2:0", 5), tool("a2:1", 6), user("u2", 8)]);
  assert.deepEqual(turns.map((t) => t.id), ["u1", "u2"]);
  assert.equal(turns[0]!.replies, 1);
  assert.equal(turns[0]!.tools, 0);
});

// ---- Who sent it ------------------------------------------------------------------------------

const fromSession = (target: string, min: number, title = "Planner"): TranscriptItem => ({
  id: `mark-${target}`,
  kind: "info",
  at: at(min),
  sessionMark: { kind: "sent", targetId: target, from: { sessionId: "sid-planner", title }, hop: 1 },
});
const overseerSent = (target: string, min: number): TranscriptItem => ({ id: `omark-${target}`, kind: "info", at: at(min), overseerMark: { kind: "sent", targetId: target } });
const batonSent = (target: string, min: number, by: string): TranscriptItem => ({ id: `bmark-${target}`, kind: "info", at: at(min), batonMark: { kind: "sent", targetId: target, by } });
const header = (title: string) => `[from session "${title}" (sid-planner), hop 1]\n`;

/** One of each sender, the user's own messages between them, all minutes apart. */
const mixed = (): TranscriptItem[] => [
  user("u1", 0, "my first message"),
  say("a1:0", 1),
  user("s1", 10, `${header("Planner")}please run the tests\nand report`),
  fromSession("s1", 10),
  say("a2:0", 11),
  overseerSent("o1", 19), // the marker may come first: resolved by id
  user("o1", 20, "check the build"),
  user("t1", 25, "from Kim"),
  batonSent("t1", 25, "p_kim"),
  user("op", 30, "mine, through the baton"),
  batonSent("op", 30, "operator"),
  wake("n1", 40, "nightly check"),
  user("b1", 45, "[overseer-brief] two blockers"),
  user("u2", 55, "my last message"),
];

test("a message another session sent keeps its row and density, titled by its body, with its sender", () => {
  const rows = timelineRows(mixed(), null);
  const s1 = rows.find((r) => r.entryId === "s1")!;
  assert.equal(s1.kind, "input");
  assert.equal(s1.title, "please run the tests", "the header line is not the title");
  assert.equal(s1.full, "please run the tests\nand report", "nor in the full text");
  assert.deepEqual(s1.sender, { kind: "session", sessionId: "sid-planner", title: "Planner", hop: 1 });
  assert.equal(rows[rows.indexOf(s1) + 1]!.kind, "density", "its density line stays under it");
});

test("each sender is carried: the Overseer (its brief too), a teammate; the operator's own and a wake have none", () => {
  const rows = timelineRows(mixed(), null).filter((r) => r.kind === "input");
  const by = new Map(rows.map((r) => [r.entryId, r]));
  assert.deepEqual(by.get("o1")!.sender, { kind: "overseer" });
  assert.deepEqual(by.get("b1")!.sender, { kind: "overseer" });
  assert.equal(by.get("b1")!.title, "two blockers", "a brief's tag is not its title");
  assert.deepEqual(by.get("t1")!.sender, { kind: "baton", by: "p_kim" });
  assert.equal(by.get("op")!.sender, undefined, "the operator's own baton message is the user's");
  assert.equal(by.get("n1")!.sender, undefined);
  assert.equal(by.get("n1")!.wake, true);
  assert.equal(by.get("n1")!.title, "nightly check", "a wake keeps its reason as its title");
});

test("Inputs Only lists only what the user typed, the gaps measured between them", () => {
  const all = timelineRows(mixed(), null);
  assert.deepEqual(
    all.filter((r) => r.kind === "input").map((r) => r.entryId),
    ["u1", "s1", "o1", "t1", "op", "n1", "b1", "u2"],
    "off, every message is on the axis",
  );
  const only = timelineRows(mixed(), null, [], GAP_MS, { inputsOnly: true });
  assert.deepEqual(
    only.map((r) => r.entryId ?? r.title),
    ["u1", "1 reply · 1m", "idle 30m", "op", "idle 25m", "u2"],
    "no other sender, no wake; idle recomputed",
  );
});

test("the composer's count is exactly the rows Inputs Only lists", () => {
  const only = timelineRows(mixed(), null, [], GAP_MS, { inputsOnly: true }).filter((r) => r.kind === "input");
  assert.equal(inputCount(mixed()), only.length);
});

test("a sender-only session's Inputs Only is empty while the whole axis is not", () => {
  const items = [user("s1", 0, `${header("Planner")}hello`), fromSession("s1", 0), wake("n1", 5)];
  assert.deepEqual(timelineRows(items, null, [], GAP_MS, { inputsOnly: true }), []);
  assert.equal(timelineRows(items, null).length > 0, true);
});

test("a row a rewind left behind keeps its sender, so Inputs Only never brings it back", () => {
  const before = [user("u1", 0), user("s1", 2, `${header("Planner")}do it`), fromSession("s1", 2), user("u3", 4)];
  const shadow = rewoundAt(inputsOf(before), "s1")!;
  const after = before.slice(0, 1);
  const view = viewRows(inputsOf(after), shadow);
  const rows = timelineRows(after, null, [], GAP_MS, { view });
  const s1 = rows.find((r) => r.entryId === "s1")!;
  assert.equal(s1.state, "boundary");
  assert.equal(s1.title, "do it");
  assert.deepEqual(s1.sender, { kind: "session", sessionId: "sid-planner", title: "Planner", hop: 1 });
  const filtered = timelineRows(after, null, [], GAP_MS, { view, inputsOnly: true });
  assert.deepEqual(filtered.map((r) => r.entryId), ["u1", "u3"]);
});

test("a header line with no marker is the user's own text, untouched", () => {
  const rows = timelineRows([user("u1", 0, `${header("Planner")}pasted`)], null, [], GAP_MS, { inputsOnly: true });
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.sender, undefined);
  assert.equal(rows[0]!.title, '[from session "Planner" (sid-planner), hop 1]');
});

// ---- Runs ---------------------------------------------------------------------------------------

/** A local wall-clock time today, so the meridiem cases hold in any time zone. */
const local = (h: number, m: number) => new Date(2026, 8, 21, h, m).toISOString();
const mark = (id: string, iso: string, title = "coordinator reported", marker: TimelineRow["marker"] = "report", entryId: string | null = id): TimelineRow => {
  const row: TimelineRow = { key: `marker:${marker}:${id}`, kind: "marker", marker, at: iso, title };
  if (entryId !== null) row.entryId = entryId;
  return row;
};

test("a run of 31 identical markers becomes one row: oldest key, newest jump, count and range", () => {
  const rows = Array.from({ length: 31 }, (_, i) => mark(`r${i}`, local(14, 37 + Math.floor((i * 23) / 30))));
  const out = groupRuns(rows);
  assert.equal(out.length, 1);
  const g = out[0]!;
  assert.equal(g.key, "marker:report:r0");
  assert.equal(g.entryId, "r30");
  assert.equal(g.at, local(15, 0));
  assert.equal(g.title, "coordinator reported \u00d731");
  assert.equal(g.meta, "2:37\u20133:00 PM");
  assert.equal(runLabel(g), "coordinator reported, 31 times, 2:37 PM to 3:00 PM");
});

test("a run of reports shows and speaks the newest one's line, whatever the others said; a newest with none leaves the span", () => {
  const said = (id: string, m: number, meta?: string): TimelineRow => ({ ...mark(id, local(14, m)), ...(meta ? { meta, full: meta } : {}) });
  const [g] = groupRuns([said("a", 37, "Reading."), said("b", 40), said("c", 50, "2 findings left.")]);
  assert.deepEqual([g!.meta, g!.full], ["2:37\u20132:50 PM \u00b7 2 findings left.", "2 findings left."]);
  assert.equal(runLabel(g!), "coordinator reported, 3 times, 2:37 PM to 2:50 PM. 2 findings left.");
  const [quiet] = groupRuns([said("a", 37, "Reading."), said("b", 40)]);
  assert.equal(quiet!.meta, "2:37\u20132:40 PM");
  assert.equal(runLabel(quiet!), "coordinator reported, 2 times, 2:37 PM to 2:40 PM");
});

test("a row for several workers never folds, not even with one that reads the same", () => {
  const several = (id: string, m: number): TimelineRow => ({ ...mark(id, local(9, m), "2 workers started", "spawn"), several: true, meta: "a, b" });
  assert.equal(groupRuns([several("a", 0), several("b", 1)]).length, 2);
});

test("the tooltip of a row for several workers names every one; any other row's long text is cut", () => {
  const names = Array.from({ length: 30 }, (_, i) => `implementation-worker-${i + 1}`);
  const spawn = tool("s1", 1, "agent_spawn");
  const [several] = groupRuns(markerRows(ran({ ...spawn, tool: { spawns: names } })));
  assert.equal(several!.title, "30 workers started");
  assert.deepEqual(rowTooltip(several!)!.split(", "), names);
  const [update] = groupRuns([{ ...mark("a", local(9, 0)), full: names.join(", ") }]);
  assert.ok(rowTooltip(update!)!.endsWith("\u2026") && rowTooltip(update!)!.length <= 301);
});

test("a run of 2 groups; a lone marker stays as it was", () => {
  const out = groupRuns([mark("a", local(9, 0)), mark("b", local(9, 5)), mark("c", local(9, 6), "other reported")]);
  assert.deepEqual(out.map((r) => r.run?.count ?? 1), [2, 1]);
  assert.equal(out[1]!.run, undefined);
  assert.equal(runLabel(out[1]!), "");
});

test("anything between two identical markers splits them: another marker, a stopped one, a gap", () => {
  const interleaved = [mark("a", local(9, 0)), mark("b", local(9, 1), "x reported"), mark("c", local(9, 2)), mark("d", local(9, 3), "x reported")];
  assert.equal(groupRuns(interleaved).length, 4);
  assert.equal(groupRuns([mark("a", local(9, 0)), mark("b", local(9, 1), "coordinator stopped")]).length, 2);
  const gap: TimelineRow = { key: "gap:2", kind: "gap", title: "idle 20m" };
  const out = groupRuns([mark("a", local(9, 0)), mark("b", local(9, 1)), gap, mark("c", local(9, 30)), mark("d", local(9, 31))]);
  assert.deepEqual(out.map((r) => r.kind + (r.run ? r.run.count : "")), ["marker2", "gap", "marker2"]);
});

test("same title but another marker kind never groups, nor do inputs", () => {
  assert.equal(groupRuns([mark("a", local(9, 0), "same", "change"), mark("b", local(9, 1), "same", "rewind")]).length, 2);
  const input = (id: string): TimelineRow => ({ key: `input:${id}`, kind: "input", at: local(9, 0), entryId: id, title: "hi" });
  assert.equal(groupRuns([input("a"), input("b")]).length, 2);
});

test("a run whose newest member has no entry stays jump-less", () => {
  const out = groupRuns([mark("a", local(9, 0), "Model \u2192 x", "change", null), mark("b", local(9, 4), "Model \u2192 x", "change", null)]);
  assert.equal(out.length, 1);
  assert.equal("entryId" in out[0]!, false);
});

test("clockRange: shared meridiem, crossing noon, same minute", () => {
  assert.equal(clockRange(local(14, 37), local(15, 0)), "2:37\u20133:00 PM");
  assert.equal(clockRange(local(11, 50), local(12, 10)), "11:50 AM\u201312:10 PM");
  assert.equal(clockRange(local(9, 5), new Date(2026, 8, 21, 9, 5, 40).toISOString()), "9:05 AM");
});
