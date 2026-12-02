// The Worktrees modal and the session pane in a repo the merge queue serves and in one it doesn't: off the Projects
// list, listed with no merge setup, or set up with its queue switched off. Each row as the server sends it
// (SessionWorktreeInfo: mergeServed only when served, mergeProject for any listed project, `off` when switched off),
// through the words, buttons and modal head the components draw (WorktreesModal.tsx: rowButtons drives every button,
// modalHead the intro and the paused line).
import assert from "node:assert/strict";
import { test } from "node:test";
import { queueLinksOf } from "./branch-place";
import { controlWords, modalHead, queueRow, rowButtons, rowsSummary, type MergeProjectInfo, type QueueRowInput } from "./merge-queue";

const SHA = "b".repeat(40);
const finished = { path: "/w", branch: "feat/x", state: "ready" as const };
const project = (x: Partial<MergeProjectInfo> = {}): MergeProjectInfo => ({ id: "prj_1", root: "/r", target: "master", checks: "declared", review: false, ...x });
const row = (x: Partial<QueueRowInput>): QueueRowInput => ({ status: "active", exists: true, branch: "feat/x", readiness: finished, ...x });

/** Each kind of repo's row, exactly as the server fills it. */
const served = row({ branch: "feat/served", mergeServed: true, mergeProject: project(), readiness: { ...finished, landing: { state: "ready", commit: SHA } } });
const marked = { ...finished, landing: { state: "ready" as const, commit: SHA } };
const unlisted = row({ branch: "feat/plain", readiness: marked });
const listedUnset = row({ branch: "feat/listed", mergeProject: project({ checks: "unset", target: "main" }), readiness: marked });
const listedOff = row({ branch: "feat/off", mergeProject: project({ off: true }), readiness: { ...finished, landing: { state: "ready", commit: SHA } } });
const unlistedDirty = row({ branch: "feat/dirty", readiness: { ...finished, state: "in-progress", dirtyCount: 2 } });
const QUEUE_WORDS = /Ready to land|Landing specs|\bLand\b|queue|land it/;

/** What a row draws: its chip, its line and its buttons (projectIdOf: mergeProject, else the entry's). */
const drawn = (w: QueueRowInput) => {
  const r = queueRow(w);
  return { chip: r.label, line: r.reason, buttons: rowButtons(r) };
};

test("a served project's marked branch: Ready to land, with Land", () => {
  assert.deepEqual(drawn(served), { chip: "Ready to land", line: undefined, buttons: ["Land"] });
});

test("an unserved repo's marked branch: Done, no line, no buttons, no queue words", () => {
  // Unlisted, listed with no merge setup, set up and switched off: the same row, nothing to press, nothing to type.
  for (const w of [unlisted, listedUnset, listedOff, { ...unlisted, place: { target: "trunk" } }]) {
    const d = drawn(w);
    assert.deepEqual(d, { chip: "Done", line: undefined, buttons: [] }, w.branch);
    assert.doesNotMatch(d.chip, QUEUE_WORDS);
  }
});

test("a stale mergeServed on a project whose queue is off: off wins, no Land, no queue link, no queue intro", () => {
  const stale = { ...served, mergeProject: project({ off: true }) };
  assert.deepEqual(drawn(stale), { chip: "Done", line: undefined, buttons: [] });
  const link = (w: QueueRowInput) => ({ mergeServed: w.mergeServed, mergeProject: w.mergeProject as { id: string; off?: true } });
  assert.deepEqual(queueLinksOf([link(stale)]), []);
  assert.deepEqual(modalHead([stale]), { intro: null, paused: [] });
  // Switched back on (no off): Land, the link and the intro come back.
  assert.deepEqual(drawn(served).buttons, ["Land"]);
  assert.equal(queueLinksOf([link(served)]).length, 1);
  assert.ok(modalHead([served]).intro);
});

test("uncommitted work in an unserved repo: commit it in the chat, no mention of Land", () => {
  assert.deepEqual(drawn(unlistedDirty), { chip: "Uncommitted", line: "Commit it in its chat.", buttons: [] });
  assert.equal(drawn({ ...unlistedDirty, mergeServed: true, mergeProject: project() }).line, "Commit it in its chat, then Land.");
});

test("Land keys on mergeServed alone: a listed project with checks but no mergeServed shows no Land", () => {
  assert.deepEqual(drawn(row({ mergeProject: project() })).buttons, []);
});

test("the modal's head: the queue's intro and paused line only where some row is served", () => {
  assert.deepEqual(modalHead([unlisted, listedUnset, listedOff, unlistedDirty]), { intro: null, paused: [] });
  const named = (id: string, label: string, paused?: string) => ({ ...served, place: { label }, mergeProject: project({ id, ...(paused ? { paused } : {}) }) });
  const both = modalHead([unlisted, named("prj_1", "AmalMoney", "you paused it")]);
  // One line in the dialog's foot (fold layout): what Land does and what lands, no target named.
  assert.equal(both.intro, "Land queues a branch; it lands as the commit that was tested.");
  assert.deepEqual(both.paused, ["AmalMoney's queue is paused: you paused it. Land still takes your approval; it's checked once the queue resumes."]);
  // Each paused project once, the one that isn't paused not at all, whichever row comes first.
  const a = named("prj_a", "A", "maintenance");
  assert.deepEqual(modalHead([named("prj_c", "C"), a, a, named("prj_b", "B", "tests are red")]).paused.map((l) => l.split(" is paused")[0]), ["A's queue", "B's queue"]);
  // A listed-not-set-up project's paused facts never speak for the queue: no row there is served.
  assert.deepEqual(modalHead([{ ...listedUnset, mergeProject: project({ checks: "unset", paused: "x" }) }]).paused, []);
});

test("the modal draws exactly these: every row button and the head come from rowButtons and modalHead", async () => {
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(new URL("../components/WorktreesModal.tsx", import.meta.url), "utf8");
  // No button decides on its own: a check on row().action or row().tryAgain would bypass rowButtons.
  assert.doesNotMatch(src, /row\(\)\.(action|tryAgain|answerInChat|remove)\b/);
  for (const b of ["Land", "Accept", "Land Anyway", "Try Again", "Answer in Chat", "Remove from Queue"]) assert.ok(src.includes(`buttons().includes("${b}")`), b);
  // The retired buttons are drawn nowhere in the modal (al_3).
  for (const gone of ["Send Back", "Land This Commit Again", "Land Newest Commit", "Set Up Queue"]) assert.ok(!src.includes(gone), gone);
  assert.ok(src.includes("modalHead(props.rows)") && !/Land queues a branch/.test(src), "the intro's words live in modalHead only");
});

test("the control and the summary count a Done row as done, never ready", () => {
  const rows = [unlisted, listedUnset, listedOff, unlistedDirty].map((w) => queueRow(w));
  assert.equal(rowsSummary(rows), "3 done · 1 uncommitted");
  assert.deepEqual(controlWords(rows), { text: "3 done", n: 3, dot: "ok" });
});

test("flipping the queue's switch changes what a mark shows at once, with no new reading", () => {
  const on = { ...served };
  const off = { ...served, mergeProject: project({ off: true }) };
  assert.deepEqual(drawn(on), { chip: "Ready to land", line: undefined, buttons: ["Land"] });
  assert.deepEqual(drawn(off), { chip: "Done", line: undefined, buttons: [] });
  assert.equal(queueRow(off).mark?.chat, queueRow(on).mark?.chat, "the same mark");
});
