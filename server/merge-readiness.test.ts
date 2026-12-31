// Merge readiness with git faked; the case that runs a real merge driver is merge-readiness.integration.test.ts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-readiness-"));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths

import type { ReadinessState, SessionSummary, WorktreeStatus } from "../shared/protocol";
import type { FileFacts } from "./merge-readiness";
import type { GitResult } from "./worktrees";
const r = await import("./merge-readiness");
const { dependencyWork, DIRTY_TTL_MS } = await import("./worktrees");
const { goneListingWork } = await import("./removed-worktrees");
const { createFakeProvider } = await import("./decide-fake");
const { MergeFollowUps } = await import("./merge-followup");
// Every repo these tests read is one the merge queue serves (the rule itself is server/merge-queue/served.ts's):
// each reset keeps that.
const servedReset = () => {
  r.resetReadiness();
  // The fixtures' tree paths ("/wt/…") don't exist, so they read as gone folders: here a gone folder can't be pinned
  // (the 20 s cadence), as the cadence tests below assume; the gone-folder test turns goneStamps on.
  r.configureReadiness({ served: async () => true, goneStamps: false });
};
servedReset();

/**
 * Merge readiness (§chat.worktrees/readiness), driven by the shapes of real sessions: the six of the
 * Jev audit (REPORT §6.2) and the confusion cases the reviewer mined (R1–R9). Git is faked; no
 * model is ever called.
 */

const idle = { running: false };
const tree = (over: Partial<Parameters<typeof r.treeReadiness>[0]> = {}) => ({ path: "/wt/x", branch: "feat/x", tracked: "active" as const, readable: true, merged: false, dirty: false, ahead: 1, ...over });

// Real reply tails (trimmed), as the sessions ended.
const EDCD_REPLY = `**Not covered:** the sidebar's rename still has the same overwrite problem. I'd fix it separately.

Both describe the new behaviour. Shall I record the spec update and merge the branch into master? The merge doesn't restart the live server.

Also changes: §app.subagents-pane/tabs — the Agents board's team chips and \`#/agents/{teamKey}\` links open the pane on Agents; §app.insights/usage-page-and-agents-page — board rows no longer fold in workers and teams`;
const E82A_REPLY = `**To make it live:**
- Your terminal sessions pick it up at their next \`/reload\`.
- The web server needs a \`sova-runtime\` restart. It last started at 22:26:59, before this merge.

This is a real improvement over the old setup, but not a clean pass. On the scenario nobody tuned the fixes for, all 3 test runs still failed on at least one point. The open gaps are listed in \`~/.cache/spec-ab/FINAL-FIX.md\`:
- claim text fixed by hand in merge conflicts is flagged but not blocked;
- \`team-smoke.mjs\` fails on master too.

al_1 is marked done. Nothing was pushed.

Also changes: §chat.worktrees/merge-card — a merge into the default branch asks for a promotion`;
const EB99_REPLY = `- **Weak spot, groups:** on the prompt that invites a group, every model used one, but only 10 of 18 drew on the first try, against 14 of 18 on master. A small follow-up could make the parser accept a node that sits in two groups, or add "groups don't nest" to the guide.

**Not live yet:** it needs a frontend rebuild, and the \`sova-runtime\` restart for the retry check to use the new parser.`;
const ECD7_REPLY = `The change is frontend-only, so there's a simpler way to put it live. Want me to set up option 1?`;

test("01a0edcd: 1 ahead, clean, checks run, the reply asks to merge → still Not marked done: the reply's ask decides nothing", () => {
  assert.equal(r.asksToMerge(EDCD_REPLY), true, "the ask sits above the Also changes line and still counts (the follow-up check reads it)");
  const t = r.treeReadiness(tree({ branch: "feat/agents-row-dropdown" }), { ...idle, lastCheck: { at: 1, ok: true } });
  assert.deepEqual(t, { state: "ready", why: "checks passed", reason: "Not marked done · checks passed · 1 commit ahead" });
  const s = r.sessionReadinessOf([{ path: "/wt/a", branch: "feat/agents-row-dropdown", ...t }], {}, 5);
  assert.equal(s?.badge, undefined, "only a Ready to land or Done branch lights the badge");
});

test("01a0ecd7: 2 ahead, clean, 1 of 3 open and a TEMP commit → blocked; answered, the TEMP commit still keeps it off ready", () => {
  const temp = r.tempCommitOf(["fix viewport on resume", "TEMP(viewport-test): floating Reload tab"]);
  assert.equal(temp, "TEMP(viewport-test): floating Reload tab");
  const facts = tree({ branch: "feat/viewport-height", ahead: 2, tempCommit: temp });
  assert.equal(r.treeReadiness(facts, { ...idle, running: true }).state, "in-progress", "the temporary commit, never the chat's work");
  assert.deepEqual(r.treeReadiness(facts, idle), { state: "in-progress", why: `temporary commit: ${temp}`, reason: `In progress · temporary commit: ${temp}` });
  assert.equal(r.asksToMerge(ECD7_REPLY), false, "asking about a test setup is not asking to merge");
  for (const s of ["WIP: half", "fixup! earlier", "squash! x", "amend! y", "temp: probe"]) assert.ok(r.tempCommitOf([s]), s);
  assert.equal(r.tempCommitOf(["Temperature units", "attempt 2"]), undefined);
});

test("01a0eef8: ahead 0 with 10 dirty files is never merged, running or not", () => {
  // treeFacts says merged only after a commit of the branch's own; here HEAD is still the base.
  const t = tree({ branch: "feat/align-chip-whole-branch", merged: false, ahead: 0, dirty: true });
  assert.equal(r.treeReadiness(t, { ...idle, running: true }).state, "in-progress");
  assert.deepEqual(r.treeReadiness(t, idle), { state: "in-progress", why: "uncommitted changes", reason: "In progress · uncommitted changes" });
  const named = r.treeReadiness({ ...t, dirtyCount: 10, dirtyFiles: ["src/lib/align.ts", "src/app.css", "x"] }, idle);
  assert.deepEqual(named, { state: "in-progress", why: "10 uncommitted files: align.ts and 9 more", reason: "In progress · 10 uncommitted files: align.ts and 9 more" });
  // And merged with uncommitted work left behind is stale, never merged.
  assert.deepEqual(r.treeReadiness(tree({ merged: true, dirty: true, tracked: "merged" }), idle), { state: "stale", why: "merged, with uncommitted changes", reason: "Stale · merged, with uncommitted changes" });
  assert.equal(r.treeReadiness(tree({ merged: true, dirty: true }), { ...idle, running: true }).state, "in-progress");
});

test("01a0ebbf: merged and clean, the server started before the merge → restart pending", () => {
  const t = r.treeReadiness(tree({ tracked: "merged", merged: true }), idle);
  assert.deepEqual(t, { state: "merged", reason: "Merged" });
  const s = r.sessionReadinessOf([{ path: "/wt/rm", branch: "feat/resource-monitor", ...t }], { lastMerge: { at: 50, branch: "feat/resource-monitor" }, restartPending: true, pushPending: true }, 60);
  assert.equal(s?.badge, "restart");
  assert.equal(s?.since, 50, "dated by the merge");
  assert.equal(s?.pushPending, true);
});

test("01a0eb99 (R2, R9): two merged, two still tracked active that git finds merged → merged; cleanup is title-only, the count is the follow-up check's", () => {
  const trees = [
    { path: "/wt/1", branch: "feat/vis-reliability", ...r.treeReadiness(tree({ merged: true }), idle) },
    { path: "/wt/2", branch: "feat/vis-wireframe", ...r.treeReadiness(tree({ merged: true }), idle) },
    { path: "/wt/3", branch: "feat/vis-wireframe-numbers", ...r.treeReadiness(tree({ tracked: "merged", merged: true }), idle) },
    { path: "/wt/4", branch: "feat/vis-round4", ...r.treeReadiness(tree({ tracked: "merged", merged: true }), idle) },
  ];
  assert.deepEqual(trees.map((t) => t.state), ["merged", "merged", "merged", "merged"]);
  const s = r.sessionReadinessOf(trees, { lastMerge: { at: 9, branch: "feat/vis-round4" }, followUp: { weight: "small", cue: "x" } }, 10);
  assert.equal(s?.badge, "merged");
  assert.equal(s?.cleanup, 2, "said in the title");
  assert.equal(s?.followUps, 1, "only the follow-up check's named work counts (a6)");
  assert.equal(r.sessionReadinessOf(trees, { lastMerge: { at: 9, branch: "feat/vis-round4" } }, 10)?.followUps, undefined, "cleanup alone: no count");
  assert.equal(s?.branch, "feat/vis-round4");
  // R9: one merged, one still in progress: no one-word badge hides the unmerged one.
  const mixed = r.sessionReadinessOf([trees[3]!, { path: "/wt/5", branch: "feat/next", state: "in-progress", why: "uncommitted changes" }], { lastMerge: { at: 9, branch: "feat/vis-round4" } }, 10);
  assert.equal(mixed?.badge, undefined);
  assert.equal(mixed?.trees.length, 2, "both trees stay listed for the title and the Session tab");
});

test("01a0e82a: merged with a significant follow-up → a decide item quoting the reply's own line", async () => {
  const { cueOf, followUpOf } = await import("./merge-followup");
  const cue = cueOf(E82A_REPLY, "feat/spec-enforce");
  assert.match(cue, /^This is a real improvement over the old setup, but not a clean pass\. .*…$/);
  assert.ok(cue.length <= 120);
  const followUp = followUpOf({ at: 1, replyId: "ad987178", cue, provider: "jev", model: "m", answers: { follow_up: { type: "boolean", p: 0.93 }, follow_up_weight: { type: "score", score: 1.8, probabilities: [0.05, 0.1, 0.85], confidence: 0.7 } } });
  assert.deepEqual(followUp, { weight: "significant", cue });
  const readiness = r.sessionReadinessOf([{ path: "/wt/se", branch: "feat/spec-enforce", state: "merged" }], { lastMerge: { at: 7, branch: "feat/spec-enforce" }, followUp }, 8);
  const row = { id: "s1", path: "/s/1.jsonl", busy: false, archived: false, readiness } as unknown as SessionSummary;
  assert.deepEqual(r.readinessItems(row), [{ tier: "decide", kind: "merged-open-work", since: 7, detail: `Merged with open work: ${cue}` }]);
  // The groups regression in 01a0eb99 is the cue there; the restart line is routine, never one.
  assert.match(cueOf(EB99_REPLY, "feat/vis-round4"), /^Weak spot, groups/);
  assert.equal(cueOf("Merged.\n\nNot live yet: needs a restart.\n\nDeferred: §x — later", "feat/x"), "Deferred: §x — later");
  // No line names the work (01a0e348's shape): no cue, and nothing shows, whatever the answer.
  assert.equal(cueOf("Merged. Nothing else.", "feat/image-size"), "");
  const sure = { follow_up: { type: "boolean" as const, p: 0.99 }, follow_up_weight: { type: "score" as const, score: 1.9, probabilities: [0, 0.1, 0.9], confidence: 0.9 } };
  assert.equal(followUpOf({ at: 1, replyId: "x", cue: "", provider: "jev", model: "m", answers: sure }), undefined);
  assert.equal(followUpOf({ at: 1, replyId: "x", cue: "see the reply after merging feat/old", provider: "jev", model: "m", answers: sure }), undefined, "a stored fallback pointer shows nothing either");
});

test("the follow-up check: its excerpt cuts the closing spec lines; the merge thread's and Overseers' merges are never checked", async () => {
  const { followUpState, MergeFollowUps } = await import("./merge-followup");
  const reply = "Merged feat/x into master.\n\nAlso updates §chat.x/y — test mapping\nAlso changes: §a.b/c — mapping\nDeferred: §x — later";
  const input = { sessionId: "s", cardId: "c", cwd: "/", terminal: false, card: { branch: "feat/x", target: "master", commits: 1, added: 1, removed: 0 }, reply: { id: "a1", at: Date.now(), text: reply }, routine: { restart_pending: false, push_pending: false, cleanup: 0 } };
  const st = followUpState(input) as { reply: string; deferred?: string };
  assert.equal(st.reply, "Merged feat/x into master.");
  assert.equal(st.deferred, "Deferred: §x — later");
  const f = new MergeFollowUps({ provider: () => { throw new Error("never asked"); }, settings: () => ({ version: 1, jev: { enabled: true }, fallback: null, features: { attention: true, tags: false }, exclusions: [], neverSendTui: false }), ready: () => true, file: () => "/nonexistent/merge-followups.json" });
  assert.equal(f.skipReason({ ...input, skip: "merge-thread" }), "merge-thread");
  assert.equal(f.skipReason({ ...input, skip: "overseer" }), "overseer");
});

test("the follow-up answer: small below 1.5 or unsure, none under the P and score floors", async () => {
  const { followUpOf } = await import("./merge-followup");
  const rec = (p: number, score: number, confidence = 0.9) => ({ at: 1, replyId: "r", cue: "c", provider: "jev", model: "m", answers: { follow_up: { type: "boolean" as const, p }, follow_up_weight: { type: "score" as const, score, probabilities: [], confidence } } });
  assert.equal(followUpOf(rec(0.4, 1.9)), undefined);
  assert.equal(followUpOf(rec(0.9, 0.3)), undefined);
  assert.equal(followUpOf(rec(0.9, 1.0))?.weight, "small");
  assert.equal(followUpOf(rec(0.9, 1.7, 0.3))?.weight, "small", "significant needs confidence");
  assert.equal(followUpOf(rec(0.9, 1.7))?.weight, "significant");
  assert.equal(followUpOf(undefined), undefined);
});

test("R4: a marked branch is a decide item (never Needs you), busy or idle, never archived; an unmarked one is none", () => {
  assert.equal(r.asksToMerge("1 ahead, tests pass.\n\nShall I merge it into master?"), true);
  for (const s of ["Want me to merge this now?", "It's ready to merge.", "Say merge and I'll land it.", "Should I go ahead and merge it?", "OK to merge?"]) assert.ok(r.asksToMerge(s), s);
  for (const s of ["Merged into master at abc1234.", "Want me to take it on?", "I merged the fix."]) assert.equal(r.asksToMerge(s), false, s);
  const readiness = r.sessionReadinessOf([{ path: "/wt/a", branch: "feat/a", state: "ready", why: "checks passed", done: true }], {}, 42);
  const row = (over: Partial<SessionSummary>) => ({ id: "s", path: "/s/a.jsonl", busy: false, archived: false, readiness, ...over }) as unknown as SessionSummary;
  assert.deepEqual(r.readinessItems(row({})), [{ tier: "decide", kind: "ready-to-merge", since: 42, detail: "Done: feat/a" }]);
  assert.deepEqual(r.readinessItems(row({ busy: true })), [{ tier: "decide", kind: "ready-to-merge", since: 42, detail: "Done: feat/a" }], "busy or idle");
  const unmarked = r.sessionReadinessOf([{ path: "/wt/a", branch: "feat/a", state: "ready", why: "checks passed" }], {}, 43);
  assert.deepEqual(r.readinessItems({ ...row({}), readiness: unmarked } as SessionSummary), []);
  assert.deepEqual(r.readinessItems(row({ archived: true })), []);
  // A branch with a landing says its word (§chat.worktrees/ready-to-land), as the tree's reason does.
  for (const [state, word] of [["ready", "Ready to land"], ["specs", "Landing specs"]] as const) {
    const landing = r.sessionReadinessOf([{ path: "/wt/a", branch: "feat/a", state: "ready", why: "checks passed", landing: { state, commit: "h1" } }], {}, 44);
    assert.deepEqual(r.readinessItems({ ...row({}), readiness: landing } as SessionSummary), [{ tier: "decide", kind: "ready-to-merge", since: 44, detail: `${word}: feat/a` }]);
  }
});

test("replyBody cuts closing Also updates lines", () => {
  assert.equal(r.replyBody("Shall I merge it?\n\nAlso updates §app.x/y: a\nAlso updates §app.z/w: b"), "Shall I merge it?");
  assert.equal(r.replyBody("Done.\nAlso updates §app.x/y: a"), "Done.");
});

test("a failed or missing check: failed keeps it off ready, none is still ready and says so", () => {
  assert.deepEqual(r.treeReadiness(tree(), { ...idle, lastCheck: { at: 1, ok: false } }), { state: "in-progress", why: "this chat's last check run failed", reason: "In progress · this chat's last check run failed" });
  const named = { at: 1, ok: false, what: "test run", failed: "1 failing file, server/a.test.ts" };
  assert.equal(r.treeReadiness(tree(), { ...idle, lastCheck: named }).why, "this chat's last test run failed: 1 failing file, server/a.test.ts");
  assert.deepEqual(r.treeReadiness(tree(), idle), { state: "ready", why: "no check run seen", reason: "Not marked done · no check run seen · 1 commit ahead" });
  assert.equal(r.checkFailed(false, "ℹ tests 12\nℹ pass 12\nℹ fail 0\n"), false);
  assert.equal(r.checkFailed(false, "ℹ tests 12\nℹ pass 11\nℹ fail 1\n"), true);
  assert.equal(r.checkFailed(false, "src/x.ts(3,1): error TS2304: Cannot find name"), true);
  assert.equal(r.checkFailed(true, "anything"), true);
  assert.ok(r.CHECK_RE.test("cd /wt && pnpm run typecheck 2>&1 | tail"));
  assert.ok(r.CHECK_RE.test("pnpm test"));
  assert.ok(r.CHECK_RE.test("node --import tsx --test server/a.test.ts"));
  assert.equal(r.CHECK_RE.test("git status"), false);
});

test("R5: only server-side files ask for a restart (the src/ files the server imports among them); the page, docs and tests never do", () => {
  for (const f of ["server/index.ts", "shared/protocol.ts", "pi-config/extensions/mode/align.ts", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "mise.toml", "src/lib/message.ts"]) assert.ok(r.needsRestart(f), f);
  for (const f of ["src/app.tsx", "src/components/Sidebar.tsx", "server/README.md", "server/attention.test.ts", ".sova/spec/manifest.json", "e2e/x.mjs"]) assert.equal(r.needsRestart(f), false, f);
});

test("R8: one restart item for the whole server, however many sessions ask", () => {
  const s = (id: string, branch: string, since: number) => ({ id, path: `/s/${id}.jsonl`, title: id, readiness: { trees: [], badge: "restart", branch, since, restartPending: true } }) as unknown as SessionSummary;
  const items = r.restartItems([s("a", "feat/a", 5), s("b", "feat/b", 9), { id: "c", path: "/s/c.jsonl" } as SessionSummary]);
  assert.equal(items.length, 1);
  assert.equal(items[0]!.kind, "restart-pending");
  assert.equal(items[0]!.tier, "decide");
  assert.equal(items[0]!.path, "");
  assert.equal(items[0]!.detail, "Restart pending: 2 merges changed the server since it started (feat/a, feat/b).");
  assert.equal(items[0]!.href, "#/s/%2Fs%2Fb.jsonl", "links the newest");
  assert.deepEqual(r.restartItems([]), []);
});

// --- the file and git, together -------------------------------------------------------------

const SID = "01a0edcd-e385-72b1-a202-737eb23ceb52";
let n = 0;
const id = () => `e${String(++n).padStart(7, "0")}`;
function sessionFile(lines: object[]): string {
  const dir = mkdtempSync(join(tmpdir(), "sova-readiness-s-"));
  const path = join(dir, `2026-09-29T15-34-48-453Z_${SID}.jsonl`);
  writeFileSync(path, `${[{ type: "session", version: 3, id: SID, timestamp: "2026-09-29T15:34:48.453Z", cwd: "/home/u/webapps/sova" }, ...lines].map((l) => JSON.stringify(l)).join("\n")}\n`);
  return path;
}
/** A chain of entries, each the child of the one before. */
function chain(items: object[]): object[] {
  let parent: string | null = null;
  return items.map((it) => {
    const e = { ...it, id: id(), parentId: parent };
    parent = e.id;
    return e;
  });
}
const worktrees = (trees: object[], at: string) => ({ type: "custom", customType: "worktrees", data: { version: 1, trees }, timestamp: at });
const tracked = (over: object = {}) => ({ path: "/wt/agents-row-dropdown", branch: "feat/agents-row-dropdown", base: "b0", baseBranch: "master", status: "active", session: SID, how: "created", at: 1, ...over });
const assistant = (content: object[], stopReason: string, at: string) => ({ type: "message", timestamp: at, message: { role: "assistant", content, stopReason } });
const toolResult = (toolCallId: string, text: string, isError: boolean, at: string) => ({ type: "message", timestamp: at, message: { role: "toolResult", toolCallId, toolName: "bash", content: [{ type: "text", text }], isError } });
const user = (text: string, at: string) => ({ type: "message", timestamp: at, message: { role: "user", content: [{ type: "text", text }] } });

function fakeGit(map: Record<string, Partial<GitResult>>): (args: readonly string[]) => Promise<GitResult> {
  return async (args) => {
    const key = args.join(" ");
    const hit = Object.entries(map).find(([k]) => key.startsWith(k));
    return { code: 0, stdout: "", stderr: "", ...(hit?.[1] ?? { code: 1 }) };
  };
}

function summary(path: string, over: Partial<SessionSummary> = {}): SessionSummary {
  return { id: SID, path, cwd: "/home/u/webapps/sova", title: "t", createdAt: "", lastActiveAt: "2026-09-29T19:44:00.000Z", model: null, live: null, busy: false, origin: "web", archived: false, ...over };
}

test("the file's facts: tracked trees, a check's result, the last reply; a later prompt clears the reply", async () => {
  const lines = chain([
    user("add the dropdown", "2026-09-29T15:35:00.000Z"),
    worktrees([tracked()], "2026-09-29T15:36:00.000Z"),
    assistant([{ type: "toolCall", id: "c1", name: "bash", arguments: { command: "cd /wt && pnpm test 2>&1 | tail -5" } }], "toolUse", "2026-09-29T19:40:00.000Z"),
    toolResult("c1", "ℹ tests 900\nℹ pass 900\nℹ fail 0", false, "2026-09-29T19:41:00.000Z"),
    assistant([{ type: "text", text: EDCD_REPLY }], "stop", "2026-09-29T19:44:00.000Z"),
  ]);
  const path = sessionFile(lines);
  const { size } = await import("node:fs").then((fs) => fs.statSync(path));
  const { scan, facts } = await r.readReadinessScan(path, size, null);
  assert.equal(scan.found, true);
  assert.equal(facts?.trees[0]?.branch, "feat/agents-row-dropdown");
  assert.deepEqual(facts?.lastCheck, { at: Date.parse("2026-09-29T19:41:00.000Z"), ok: true, what: "test run", kind: "test run" }, "a passing run keeps its command's kind");
  assert.equal(facts?.lastReply?.text.includes("Shall I record the spec update"), true);
  // Appended: the user answers. Read incrementally from where the last read stopped.
  const more = chain([user("yes, merge", "2026-09-29T19:50:00.000Z")]);
  (more[0] as { parentId: string | null }).parentId = (lines.at(-1) as { id: string }).id;
  writeFileSync(path, `${JSON.stringify(more[0])}\n`, { flag: "a" });
  const again = await r.readReadinessScan(path, (await import("node:fs")).statSync(path).size, scan);
  assert.equal(again.facts?.lastReply, undefined, "the user spoke after the reply: it no longer asks");
  // A file that never tracked a worktree is only searched.
  const plain = sessionFile(chain([user("hi", "2026-09-29T15:35:00.000Z")]));
  const none = await r.readReadinessScan(plain, (await import("node:fs")).statSync(plain).size, null);
  assert.deepEqual([none.scan.found, none.facts], [false, null]);
});

test("the list's marker answer stands for the file as it is (size and mtime): no search; a moved stamp searches as before", async () => {
  const fs = await import("node:fs");
  const marked = sessionFile(chain([user("add it", "2026-09-29T15:35:00.000Z"), worktrees([tracked()], "2026-09-29T15:36:00.000Z")]));
  const plain = sessionFile(chain([user("hi", "2026-09-29T15:35:00.000Z")]));
  const stampOf = (p: string, found: boolean) => ({ size: fs.statSync(p).size, mtimeMs: fs.statSync(p).mtimeMs, found });
  const hints = new Map([[marked, stampOf(marked, true)], [plain, stampOf(plain, false)]]);
  const before = r.readinessMarkers.lookup;
  r.readinessMarkers.lookup = (p) => hints.get(p);
  try {
    const w = { ...r.readinessScanWork };
    const yes = await r.readReadinessScan(marked, fs.statSync(marked).size, null);
    const no = await r.readReadinessScan(plain, fs.statSync(plain).size, null);
    assert.equal(yes.facts?.trees[0]?.branch, "feat/agents-row-dropdown", "found: the file's facts, read as before");
    assert.deepEqual([no.scan.found, no.facts], [false, null]);
    assert.deepEqual([r.readinessScanWork.hinted - w.hinted, r.readinessScanWork.searches - w.searches], [2, 0], "neither file searched");
    // The answer was for other bytes: a rewrite of the same size (another mtime), a grown file, a shrunk one.
    fs.utimesSync(plain, new Date(), new Date(Date.now() + 5_000));
    const moved = { ...r.readinessScanWork };
    assert.equal((await r.readReadinessScan(plain, fs.statSync(plain).size, null)).scan.found, false);
    hints.set(marked, { ...stampOf(marked, false), size: fs.statSync(marked).size - 1 });
    assert.equal((await r.readReadinessScan(marked, fs.statSync(marked).size, null)).scan.found, true, "a stamp for other bytes is never taken");
    assert.deepEqual([r.readinessScanWork.hinted - moved.hinted, r.readinessScanWork.searches - moved.searches], [0, 2]);
  } finally {
    r.readinessMarkers.lookup = before;
  }
});

test("computeReadiness end to end with git faked: waiting for the OK, then merged by someone else (R1), then content-merged (R3)", async () => {
  const lines = chain([
    worktrees([tracked()], "2026-09-29T15:36:00.000Z"),
    assistant([{ type: "text", text: EDCD_REPLY }], "stop", "2026-09-29T19:44:00.000Z"),
  ]);
  const path = sessionFile(lines);
  const fs = await import("node:fs");
  const { facts } = await r.readReadinessScan(path, fs.statSync(path).size, null);
  let status: WorktreeStatus & { head?: string; subjects?: string[] } = { path: "/wt/agents-row-dropdown", source: "session", exists: true, branch: "feat/agents-row-dropdown", base: "master", merged: "no", ahead: 1, behind: 0, dirty: false, head: "h1", subjects: ["agents board: row dropdown"] };
  r.configureReadiness({ insights: { treeStatus: async () => status }, git: fakeGit({}), asksUser: () => undefined, now: () => 0, processStart: 0 });
  const unmarked = await r.computeReadiness(summary(path), facts!);
  assert.equal(unmarked?.badge, undefined);
  // Decisions off or on, a reply that asks to merge or not: an unmarked branch reads Not marked done (§chat.worktrees/ready-to-land).
  assert.deepEqual(unmarked?.trees, [{ path: "/wt/agents-row-dropdown", branch: "feat/agents-row-dropdown", state: "ready", why: "no check run seen", reason: "Not marked done · no check run seen · 1 commit ahead", notReady: "its chat hasn't marked it done" }]);
  // R1: someone else merged it (ancestor), the row still says active: merged, with a cleanup follow-up.
  status = { ...status, merged: "ancestor", ahead: 0 };
  const merged = await r.computeReadiness(summary(path), facts!);
  assert.deepEqual([merged?.badge, merged?.cleanup, merged?.followUps], ["merged", 1, undefined]);
  // R3: a rebased merge train changed the shas: merged by content.
  status = { ...status, merged: "content", ahead: 3 };
  assert.equal((await r.computeReadiness(summary(path), facts!))?.badge, "merged");
  // Merged by content, but its drafts aren't official (a catch-up merge took master's spec): never plain Merged.
  r.configureReadiness({ drafts: () => ["sidebar-scroll-stable", "sidebar-scroll-stable-2"] });
  const lost = await r.computeReadiness(summary(path), facts!);
  assert.deepEqual([lost?.badge, lost?.trees[0]?.state, lost?.trees[0]?.reason], ["merged", "merged", "Code landed · 2 spec drafts not landed"]);
  r.configureReadiness({ drafts: () => undefined });
  // HEAD still at its base: never merged, whatever ancestry says (the 01a0eef8 shape).
  status = { ...status, merged: "ancestor", ahead: 0, head: "b0", dirty: true };
  assert.equal((await r.computeReadiness(summary(path), facts!))?.trees[0]?.state, "in-progress");
  // An inherited tree (a fork's) is not this session's to judge.
  const forked = await r.computeReadiness(summary(path, { id: "other-session" }), facts!);
  assert.equal(forked, undefined);
  servedReset();
});

test("noCommits (§chat.changes/entry): set exactly when the branch has no commit of its own, running or not; commits that cancel out never set it", async () => {
  const path = sessionFile(chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")]));
  const fs = await import("node:fs");
  const { facts } = await r.readReadinessScan(path, fs.statSync(path).size, null);
  let status: WorktreeStatus & { head?: string } = { path: "/wt/agents-row-dropdown", source: "session", exists: true, branch: "feat/agents-row-dropdown", base: "master", merged: "no", ahead: 0, behind: 0, dirty: false, head: "b0" };
  r.configureReadiness({ insights: { treeStatus: async () => status }, git: fakeGit({}), asksUser: () => undefined, now: () => 0, processStart: 0 });
  const empty = (await r.computeReadiness(summary(path), facts!))?.trees[0];
  assert.deepEqual([empty?.why, empty?.noCommits], [r.NO_COMMITS, true]);
  // A turn running hides the "no commits yet" words, never the fact.
  const running = (await r.computeReadiness(summary(path, { busy: true }), facts!))?.trees[0];
  assert.equal(running?.noCommits, true);
  // Git couldn't count (no base found, or rev-list failed): `ahead` absent is not zero commits.
  status = { path: "/wt/agents-row-dropdown", source: "session", exists: true, dirty: false, head: "h9" };
  const uncounted = (await r.computeReadiness(summary(path), facts!))?.trees[0];
  assert.equal(uncounted?.noCommits, undefined);
  assert.deepEqual([uncounted?.state, uncounted?.why], ["in-progress", r.COMMITS_UNCOUNTED]);
  status = { ...status, branch: "feat/agents-row-dropdown", base: "master", merged: "no", ahead: 0, behind: 0, head: "b0" };
  // A change and its revert: two commits ahead, an empty net diff. Commits count, never the diff.
  status = { ...status, ahead: 2, added: 0, removed: 0, head: "h2" };
  const cancelled = (await r.computeReadiness(summary(path), facts!))?.trees[0];
  assert.equal(cancelled?.noCommits, undefined);
  assert.notEqual(cancelled?.why, r.NO_COMMITS);
  // Merged (ahead 0 after a fast-forward) has commits of its own.
  status = { ...status, merged: "ancestor", ahead: 0 };
  assert.equal((await r.computeReadiness(summary(path), facts!))?.trees[0]?.noCommits, undefined);
  servedReset();
});

test("a merged tree with only untracked files: its state is in progress (running) or stale (idle), and it is still merged for the row's count", async () => {
  const lines = chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")]);
  const path = sessionFile(lines);
  const fs = await import("node:fs");
  const { facts } = await r.readReadinessScan(path, fs.statSync(path).size, null);
  const status: WorktreeStatus & { head?: string } = { path: "/wt/agents-row-dropdown", source: "session", exists: true, branch: "feat/agents-row-dropdown", base: "master", merged: "ancestor", ahead: 0, behind: 0, dirty: true, dirtyCount: 1, dirtyFiles: ["NOTES.txt"], head: "h1" };
  r.configureReadiness({ insights: { treeStatus: async () => status }, git: fakeGit({}), asksUser: () => undefined, now: () => 0, processStart: 0 });
  const running = (await r.computeReadiness(summary(path, { busy: true }), facts!))?.trees[0];
  assert.deepEqual([running?.state, running?.merged], ["in-progress", true]);
  const idleTree = (await r.computeReadiness(summary(path), facts!))?.trees[0];
  assert.deepEqual([idleTree?.state, idleTree?.merged], ["stale", true]);
  // Not merged: no flag at all.
  status.merged = "no";
  status.ahead = 1;
  assert.equal((await r.computeReadiness(summary(path), facts!))?.trees[0]?.merged, undefined);
  servedReset();
});

test("restart pending: a merge into the branch this server runs, touching server files, after it started; src-only never", async () => {
  const card = (sha: string, at: string) => ({ type: "custom_message", customType: "worktree-merge", content: "Merged", display: true, timestamp: at, details: { version: 1, path: "/wt/rm", branch: "feat/resource-monitor", target: "master", sha, commits: 18, added: 10, removed: 2, fastForward: true, how: "tool" } });
  const lines = chain([
    worktrees([tracked({ path: "/wt/rm", branch: "feat/resource-monitor", status: "merged", merge: { target: "master", sha: "s1", at: 1, how: "tool" } })], "2026-09-29T09:58:19.140Z"),
    card("s1", "2026-09-29T09:58:19.141Z"),
    assistant([{ type: "text", text: "Merged. It needs a restart of sova-runtime.service." }], "stop", "2026-09-29T09:59:00.000Z"),
  ]);
  const path = sessionFile(lines);
  const fs = await import("node:fs");
  const { facts } = await r.readReadinessScan(path, fs.statSync(path).size, null);
  assert.equal(facts?.merges[0]?.reply?.text.startsWith("Merged."), true, "the first reply that ends a turn after the card");
  const st = { path: "/wt/rm", source: "session" as const, exists: true, branch: "feat/resource-monitor", base: "master", merged: "ancestor" as const, ahead: 0, dirty: false, head: "s1" };
  const git = (files: string) =>
    fakeGit({
      "rev-parse --show-toplevel": { stdout: "/home/u/webapps/sova\n" },
      "symbolic-ref --short -q HEAD": { stdout: "master\n" },
      "merge-base --is-ancestor s1 HEAD": { code: 0 },
      "diff --name-only --no-renames s1~18 s1": { stdout: files },
      "rev-parse --verify -q refs/remotes/origin/master": { stdout: "o1\n" },
      "merge-base --is-ancestor s1 o1": { code: 1 },
    });
  const started = Date.parse("2026-09-29T06:00:00.000Z");
  r.configureReadiness({ insights: { treeStatus: async () => st }, git: git("server/resource-monitor.ts\nsrc/app.css\n"), processStart: started, asksUser: () => undefined });
  const pending = await r.computeReadiness(summary(path), facts!);
  assert.deepEqual([pending?.badge, pending?.restartPending, pending?.pushPending], ["restart", true, true]);
  servedReset();
  r.configureReadiness({ insights: { treeStatus: async () => st }, git: git("src/app.css\nsrc/components/Sidebar.tsx\n"), processStart: started, asksUser: () => undefined });
  assert.equal((await r.computeReadiness(summary(path), facts!))?.badge, "merged", "a src-only merge needs no restart");
  servedReset();
  r.configureReadiness({ insights: { treeStatus: async () => st }, git: git("server/x.ts\n"), processStart: Date.parse("2026-09-29T12:00:00.000Z"), asksUser: () => undefined });
  assert.equal((await r.computeReadiness(summary(path), facts!))?.restartPending, undefined, "the server started after the merge");
  servedReset();
});

test("the follow-up check: once per card, only with attention on and a fresh reply, never a real provider", async () => {
  const settings = { jev: { enabled: true }, fallback: null, features: { attention: true, tags: false }, exclusions: [], neverSendTui: false } as never;
  const fake = createFakeProvider({ reply: { follow_up: { p: 0.9 }, follow_up_weight: { probabilities: [0.05, 0.15, 0.8] } } });
  let on = true;
  const now = Date.parse("2026-09-29T19:30:00.000Z");
  const f = new MergeFollowUps({ provider: () => fake, settings: () => (on ? settings : { ...(settings as object), features: { attention: false, tags: false } }) as never, now: () => now });
  const input = { sessionId: "01a0e82a", cardId: "card1", cwd: "/home/u/webapps/sova", terminal: false, card: { branch: "feat/spec-enforce", target: "master", commits: 60, added: 1, removed: 1 }, reply: { id: "ad987178", at: now - 60_000, text: E82A_REPLY }, routine: { restart_pending: true, push_pending: true, cleanup: 0 } };
  on = false;
  assert.equal(await f.check(input), false);
  assert.equal(fake.calls.length, 0, "attention off: nothing is sent");
  on = true;
  assert.equal(await f.check({ ...input, reply: { ...input.reply, at: now - 25 * 3600_000 } }), false, "an old merge is never checked");
  assert.equal(await f.check(input), true);
  assert.equal(fake.calls.length, 1);
  assert.equal(fake.calls[0]?.purpose, "merge-followup");
  assert.deepEqual(Object.keys(fake.calls[0]!.questions).sort(), ["follow_up", "follow_up_weight"]);
  const state = fake.calls[0]!.state as { reply: string; routine: object };
  assert.ok(state.reply.length <= 1500);
  assert.deepEqual(state.routine, { restart_pending: true, push_pending: true, cleanup: 0 });
  assert.equal(await f.check(input), false, "stored: never asked again");
  assert.equal(fake.calls.length, 1);
  const { followUpFor } = await import("./merge-followup");
  assert.equal(followUpFor("01a0e82a", "card1")?.weight, "significant");
  f.prune(new Set(["another"]));
  assert.equal(followUpFor("01a0e82a", "card1"), undefined, "a session no longer listed loses its answers");
});

test("a branch the merge queue landed: the follow-up check reads the chat's last reply before Land, once, keyed mq:<card>", async () => {
  const settings = { jev: { enabled: true }, fallback: null, features: { attention: true, tags: false }, exclusions: [], neverSendTui: false } as never;
  const fake = createFakeProvider({ reply: { follow_up: { p: 0.9 }, follow_up_weight: { probabilities: [0.05, 0.15, 0.8] } } });
  const now = Date.now();
  const file = join(agentDir, "mq-followups.json");
  const f = new MergeFollowUps({ provider: () => fake, settings: () => settings, now: () => now, file: () => file });
  // The facts keep the newest replies that ended a turn, at most REPLIES_KEPT.
  const entries = Array.from({ length: r.REPLIES_KEPT + 5 }, (_, i) => ({ type: "message", id: `a${i}`, at: now - 3_600_000 + i * 60_000, reply: { stop: true, text: `reply ${i}${i === 30 ? "\nNot verified: the phone layout." : ""}` } }));
  const facts = r.factsOf(entries as never);
  assert.equal(facts.replies?.length, r.REPLIES_KEPT);
  assert.equal(facts.replies?.[0]?.id, "a5");
  const approvedAt = now - 3_600_000 + 30 * 60_000 + 1000;
  assert.equal(r.replyBefore(facts.replies, approvedAt)?.id, "a30", "the reply the chat ended on before Land");
  assert.equal(r.replyBefore(facts.replies, now - 7_200_000), undefined);
  r.configureReadiness({ followUps: f, queueLandings: (id) => (id === "s-mq" ? [{ id: "mq_1", at: now - 60_000, approvedAt, branch: "feat/x", target: "master", commits: 3, added: 10, removed: 2 }] : []) });
  try {
    const s = { id: "s-mq", path: join(agentDir, "s-mq.jsonl"), cwd: "/w/feat-x", live: null } as unknown as SessionSummary;
    assert.equal(await r.checkFollowUps(s, facts, undefined), true);
    assert.equal(fake.calls.length, 1);
    const state = fake.calls[0]!.state as { reply: string; merge: { branch: string; commits: number } };
    assert.match(state.reply, /reply 30\nNot verified: the phone layout\./);
    assert.deepEqual([state.merge.branch, state.merge.commits], ["feat/x", 3]);
    assert.equal(f.record("s-mq", "mq:mq_1")?.replyId, "a30");
    assert.equal(await r.checkFollowUps(s, facts, undefined), false, "once");
  } finally {
    servedReset();
  }
});

test("a file that shrank since its size was read ends the search, never spins", async () => {
  const path = sessionFile(chain([user("hi", "2026-09-29T15:35:00.000Z")]));
  const size = (await import("node:fs")).statSync(path).size;
  // The listing saw a larger file; a rewrite shrank it before the read. Before the fix, a read
  // returning exactly the marker's overlap made no progress, forever.
  const out = await Promise.race([r.readReadinessScan(path, size + 5000, { size, found: false }), new Promise((done) => setTimeout(() => done("hung"), 2000))]);
  assert.notEqual(out, "hung");
});

// --- al_2's accuracy fixes, from the live cases (DECISIONS a5, a6) ---------------------------

test("01a0e4d1 feat/site-marketing: 17 conflicts with master → not ready, 'Conflicts with master · 17 files'", async () => {
  const t = r.treeReadiness(tree({ branch: "feat/site-marketing", ahead: 12, base: "master", conflicts: 17 }), idle);
  assert.deepEqual(t, { state: "in-progress", why: "conflicts with master: 17 files", reason: "Conflicts with master · 17 files" });
  assert.equal(r.sessionReadinessOf([{ path: "/wt/sm", branch: "feat/site-marketing", ...t }], {}, 1)?.badge, undefined, "no ready chip");
  // merge-tree's exit-1 answer is kept: its conflicted-file lines, one file per distinct path.
  const { conflictedFiles } = await import("./worktrees");
  assert.equal(conflictedFiles("a79ab\n100644 7898 1\tsite/a.md\n100644 f2ad 2\tsite/a.md\n100644 6178 3\tsite/a.md\n100644 587b 2\tsite/b.md\n"), 2);
});

test("01a0def5 feat/cc-sandbox: only NAIVE-RUN.txt dirty → ready, the file named; 3 or more → in progress", () => {
  const facts = tree({ branch: "feat/cc-sandbox", ahead: 19, dirty: true, dirtyCount: 1, dirtyFiles: ["pi-config/extensions/sandbox/tests/NAIVE-RUN.txt"] });
  assert.deepEqual(r.treeReadiness(facts, { ...idle, lastCheck: { at: 1, ok: true } }), {
    state: "ready",
    why: "checks passed · 1 uncommitted file: NAIVE-RUN.txt",
    reason: "Not marked done · checks passed · 19 commits ahead · 1 uncommitted file: NAIVE-RUN.txt",
  });
  assert.equal(r.treeReadiness({ ...facts, dirtyCount: 2, dirtyFiles: ["a/x.txt", "b.txt"] }, idle).why, "no check run seen · 2 uncommitted files: x.txt and 1 more");
  assert.deepEqual(r.treeReadiness({ ...facts, dirtyCount: 3, dirtyFiles: ["a/x.ts", "b.ts", "c.ts"] }, idle), { state: "in-progress", why: "3 uncommitted files: x.ts and 2 more", reason: "In progress · 3 uncommitted files: x.ts and 2 more" });
  assert.equal(r.treeReadiness({ ...facts, dirtyCount: 1, ahead: 0 }, idle).state, "in-progress", "a dirty file on no commits is still in progress");
});

test("git status names the files: first ones repo-relative, a rename's new name", async () => {
  const { porcelainFiles } = await import("./worktrees");
  assert.deepEqual(porcelainFiles(" M pi-config/extensions/sandbox/tests/NAIVE-RUN.txt\n"), { count: 1, first: ["pi-config/extensions/sandbox/tests/NAIVE-RUN.txt"] });
  assert.deepEqual(porcelainFiles("R  old.ts -> new.ts\n?? \"a b.txt\"\n M c\n M d\n"), { count: 4, first: ["new.ts", "a b.txt", "c"] });
});

test("01a0def5's 6572-char reply: the spec lines go BEFORE the 1500-char tail, so the body's ask is kept; a Deferred: line rides along for the follow-up check", async () => {
  const body = `${"The red-team runner rewrote NAIVE-RUN.txt again; only dates and timings changed. ".repeat(20)}\n\nAll checks pass. Shall I merge feat/cc-sandbox into master?`;
  const spec = `Deferred: §chat.sandbox/claude-workers — the TUI half lands separately\nAlso changes: ${"§chat.sandbox/x — a long description of what changed; ".repeat(80)}`;
  const text = `${body}\n\n${spec}`;
  assert.ok(text.length > 6000);
  const e = r.scanLine(JSON.stringify({ type: "message", id: "a1", parentId: null, timestamp: "2026-09-30T09:00:00.000Z", message: { role: "assistant", content: [{ type: "text", text }], stopReason: "stop" } }), new Set());
  const kept = e!.reply!.text;
  assert.ok(kept.includes("Shall I merge feat/cc-sandbox into master?"), "the body's end is kept");
  assert.ok(!kept.includes("Also changes:"), "no spec line crowds it out");
  assert.ok(kept.endsWith("Deferred: §chat.sandbox/claude-workers — the TUI half lands separately"));
  assert.equal(r.asksToMerge(kept), true);
  const { followUpState } = await import("./merge-followup");
  const state = followUpState({ sessionId: "s", cardId: "c", cwd: "/", terminal: false, card: { branch: "feat/cc-sandbox", target: "master", commits: 19, added: 1, removed: 1 }, reply: { id: "a1", at: 1, text: kept }, routine: { restart_pending: false, push_pending: false, cleanup: 0 } });
  assert.ok(String(state.reply).endsWith("Shall I merge feat/cc-sandbox into master?"), "the follow-up check reads the body");
  assert.equal(state.deferred, "Deferred: §chat.sandbox/claude-workers — the TUI half lands separately");
});

test("01a0e63c: an empty leftover worktree (clean, no commits, idle) does not hide the merged badge of three merged trees", () => {
  const merged = (b: string) => ({ path: `/wt/${b}`, branch: b, ...r.treeReadiness(tree({ tracked: "merged", merged: true }), idle) });
  const empty = { path: "/wt/e", branch: "feat/bw-e2e-motorsaif", ...r.treeReadiness(tree({ ahead: 0 }), idle) };
  assert.equal(empty.why, "no commits yet");
  const s = r.sessionReadinessOf([merged("feat/a"), merged("feat/b"), merged("feat/c"), empty], { lastMerge: { at: 3, branch: "feat/c" } }, 4);
  assert.equal(s?.badge, "merged");
  assert.equal(s?.branch, "feat/c");
  // A dirty tree with no commits is work, not a leftover: it still hides the badge.
  const dirty = { ...empty, dirtyCount: 1 };
  assert.equal(r.sessionReadinessOf([merged("feat/a"), dirty], {}, 4)?.badge, undefined);
  // Only an empty tree: nothing merged, no badge.
  assert.equal(r.sessionReadinessOf([empty], {}, 4)?.badge, undefined);
});

test("routine readiness calls no retired spec-observation hook and keeps its ordinary checks and attention", async () => {
  let statusCalls = 0;
  // Deliberately supply the retired hook as an extra property: restoring its old call is a failure,
  // even if readiness catches the error and still returns the correct ordinary state.
  const retiredHook = { asksUser: () => undefined, specObservations: async () => {
    statusCalls++;
    throw new Error("routine readiness must not spawn assessment status");
  } };
  const cases: { label: string; expected: ReadinessState; status?: Partial<WorktreeStatus & { head?: string; headAt?: number }>; check?: { at: number; ok: boolean }; asks?: boolean; row?: Partial<SessionSummary>; restart?: boolean; tests?: boolean }[] = [
    { label: "checks passed", expected: "ready", check: { at: 3, ok: true } },
    { label: "no check seen", expected: "ready" },
    { label: "a reply asking to merge decides nothing", expected: "ready", check: { at: 3, ok: true }, asks: true },
    { label: "last check failed", expected: "in-progress", check: { at: 3, ok: false } },
    { label: "last check failed where the serving queue's checks run tests: a caution, never in progress", expected: "ready", check: { at: 3, ok: false }, tests: true },
    { label: "three dirty files", expected: "in-progress", status: { dirty: true, dirtyCount: 3, dirtyFiles: ["src/a.ts", "src/b.ts", "src/c.ts"] } },
    { label: "open alignment never blocks", expected: "ready", row: { align: { openDocs: 1, openQuestions: 1, questionDocs: 1 } } },
    { label: "stale merged branch", expected: "stale", status: { merged: "ancestor", dirty: true } },
    { label: "merged branch", expected: "merged", status: { merged: "ancestor" } },
    { label: "a working turn never blocks", expected: "ready", row: { busy: true } },
    { label: "server merge restart", expected: "merged", status: { merged: "ancestor" }, restart: true },
  ];
  try {
    for (const c of cases) {
      servedReset();
      // The chat works in the tree, so its check runs are placed there (§chat.worktrees/newest-commit).
      const path = sessionFile([]), row = summary(path, { cwd: "/wt/agents-row-dropdown", ...c.row });
      const facts: FileFacts = {
        trees: [tracked() as FileFacts["trees"][number]],
        merges: c.restart ? [{ id: "merge-fixture", at: 2, path: "/wt/agents-row-dropdown", branch: "feat/agents-row-dropdown", target: "master", sha: "fixture-merge", commits: 1, added: 1, removed: 0, fastForward: false }] : [],
        ...(c.check ? { lastCheck: c.check } : {}),
        ...(c.asks ? { lastReply: { id: "reply-fixture", at: 4, text: "Shall I merge it into master?" } } : {}),
      };
      const inputs = structuredClone({ row, facts });
      const status = { path: "/wt/agents-row-dropdown", source: "session" as const, exists: true, branch: "feat/agents-row-dropdown", base: "master", merged: "no" as const, ahead: 1, behind: 0, dirty: false, head: "fixture-head", headAt: 5, ...c.status };
      r.configureReadiness({ insights: { treeStatus: async () => status }, git: fakeGit({
        "rev-parse --show-toplevel": { stdout: "/fixture/server\n" }, "symbolic-ref": { stdout: "master\n" },
        "merge-base --is-ancestor": { code: 0 }, "diff --name-only": { stdout: "server/index.ts\n" },
      }), ...retiredHook, queueTests: async () => !!c.tests, now: () => 0, processStart: 0 });
      const old = await r.computeReadiness(row, facts);
      assert.ok(old, c.label); assert.equal(old.trees[0]?.state, c.expected, c.label);
      const checks = structuredClone(r.readinessChecksOf(path));
      assert.deepEqual(checks, { ...(c.check ? { lastCheck: c.check } : {}), heads: { "/wt/agents-row-dropdown": 5 }, blocking: c.check && !c.check.ok ? { "/wt/agents-row-dropdown": c.check } : {} });
      const oldRow = { ...row, readiness: old }, attention = r.readinessItems(oldRow), restarts = r.restartItems([oldRow]);
      // Unmarked: no decide item, whatever the reply or the chat's work.
      assert.deepEqual(attention, [], `${c.label}: an unmarked branch is no decision`);
      if (c.restart) assert.equal(restarts.length, 1, "the restart comparison has a positive baseline");
      for (let refresh = 0; refresh < 3; refresh++) {
        const refreshed = await r.computeReadiness(row, facts);
        assert.deepEqual(refreshed, old, `${c.label}: ordinary readiness survives repeated refreshes`);
        assert.equal(statusCalls, 0, `${c.label}: no assessment status invocation`);
        assert.ok(!Object.hasOwn(refreshed!, "specObservations"));
        assert.deepEqual(r.readinessChecksOf(path), checks);
        const refreshedRow = { ...row, readiness: refreshed };
        assert.deepEqual(r.readinessItems(refreshedRow), attention);
        assert.deepEqual(r.restartItems([refreshedRow]), restarts);
        assert.deepEqual({ row, facts }, inputs);
      }
    }
  } finally { servedReset(); }
});

test("a failing check run blocks until newer evidence: a newer run of its kind, or a passing dry run or queue run of a later commit; a commit alone proves nothing", async () => {
  type C = { at: number; ok: boolean; what?: string; failed?: string; kind?: string };
  // As the scan keeps them: a run's kind is its command's, a passing one's too (it names nothing else).
  const failed: C = { at: 3, ok: false, what: "test run", failed: "1 failing test", kind: "test run" };
  const cases: { label: string; checks: C[]; passedLater?: boolean; expected: ReadinessState }[] = [
    { label: "fail, then a commit: still blocks", checks: [failed], expected: "in-progress" },
    { label: "fail, a commit, then a passing rerun: clears", checks: [{ at: 7, ok: true, what: "test run", kind: "test run" }], expected: "ready" },
    { label: "fail, a commit, then a passing dry run of the new head: clears", checks: [failed], passedLater: true, expected: "ready" },
    { label: "tests fail, a commit, then a passing typecheck: still blocks", checks: [failed, { at: 7, ok: true, what: "typecheck", kind: "typecheck" }], expected: "in-progress" },
  ];
  try {
    for (const c of cases) {
      servedReset();
      const path = sessionFile([]), row = summary(path, { cwd: "/wt/agents-row-dropdown" });
      const newest = [...c.checks].sort((a, b) => a.at - b.at).at(-1)!;
      const facts: FileFacts = { trees: [tracked() as FileFacts["trees"][number]], merges: [], lastCheck: newest, checks: c.checks };
      // The run at 3 was at the old commit; the head ("fixture-head", made at 5) is newer.
      const status = { path: "/wt/agents-row-dropdown", source: "session" as const, exists: true, branch: "feat/agents-row-dropdown", base: "master", merged: "no" as const, ahead: 1, behind: 0, dirty: false, head: "fixture-head", headAt: 5 };
      let asked: string | null = null;
      r.configureReadiness({
        insights: { treeStatus: async () => status },
        git: fakeGit({ "rev-parse --show-toplevel": { stdout: "/fixture/server\n" }, "symbolic-ref": { stdout: "master\n" }, "merge-base --is-ancestor": { code: 0 }, "diff --name-only": { stdout: "server/index.ts\n" } }),
        asksUser: () => undefined,
        commitAt: async (_dir, at) => (at < 5 ? "old-commit" : "fixture-head"),
        passedAfter: async (_dir, _branch, commit, kind) => ((asked = commit), assert.equal(kind, "test run", "asked for evidence of the same kind"), !!c.passedLater),
        // Where the failing reading still holds: the serving queue's checks run no tests (al_1 q1).
        queueTests: async () => false,
        now: () => 0,
        processStart: 0,
      });
      const got = await r.computeReadiness(row, facts);
      assert.equal(got?.trees[0]?.state, c.expected, c.label);
      if (c.expected === "in-progress") {
        assert.match(got?.trees[0]?.why ?? "", /this chat's last test run at old-com failed: 1 failing test/, `${c.label}: it names its commit`);
        assert.equal(got?.trees[0]?.lastCheck?.commit, "old-commit");
      }
      if (c.passedLater) assert.equal(asked, "old-commit", "newer evidence is asked about the run's own commit");
    }
  } finally {
    servedReset();
  }
});

test("a check command's kind is what it runs, whatever its result", () => {
  assert.equal(r.checkKindOf("pnpm test server/a.test.ts"), "test run");
  assert.equal(r.checkKindOf("pnpm run typecheck"), "typecheck");
  assert.equal(r.checkKindOf("npx tsc --noEmit"), "typecheck");
  assert.equal(r.checkKindOf("pnpm run build"), "build");
  assert.equal(r.checkKindOf("cargo test"), "test run");
  assert.equal(r.checkKindOf("pnpm run lint"), "check run");
});

function barrier() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}
const readyStatus = () => ({ path: "/wt/agents-row-dropdown", source: "session" as const, exists: true, branch: "feat/agents-row-dropdown", base: "master", merged: "no" as const, ahead: 1, dirty: false, head: "own", headAt: 5 });

test("unchanged overlays join an active refresh even across TTL, newer row states coalesce once", async () => {
  servedReset();
  const path = sessionFile(chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")]));
  const row = summary(path), entered = barrier(), blocked = barrier();
  let now = 0, reads = 0;
  r.configureReadiness({ now: () => now, insights: { treeStatus: async () => {
    reads++;
    if (reads === 1) { entered.release(); await blocked.promise; }
    return readyStatus();
  } }, asksUser: () => undefined });
  try {
    assert.equal(r.readinessOverlay(row), undefined, "listing does not await Git");
    await entered.promise;
    now = 100_000;
    for (let i = 0; i < 20; i++) r.readinessOverlay({ ...row });
    blocked.release(); await r.readinessIdle();
    assert.equal(reads, 1, "unchanged active input must never requeue");
    assert.equal(r.readinessOverlay(row)?.trees[0]?.state, "ready");
    now += r.READINESS_TTL_MS;
    const enteredAgain = barrier(), blockedAgain = barrier();
    r.configureReadiness({ insights: { treeStatus: async () => {
      reads++;
      if (reads === 2) { enteredAgain.release(); await blockedAgain.promise; }
      return readyStatus();
    } } });
    r.readinessOverlay(row); await enteredAgain.promise;
    r.readinessOverlay({ ...row, busy: true });
    const latest = { ...row, align: { openDocs: 1, openQuestions: 2, questionDocs: 1 } };
    for (let i = 0; i < 20; i++) r.readinessOverlay(latest);
    blockedAgain.release(); await r.readinessIdle();
    assert.equal(reads, 3, "one trailing refresh uses the newest row");
    // The newest row's open questions read as the chat's quiet note, never the branch's state.
    assert.equal(r.readinessOverlay(latest)?.trees[0]?.state, "ready");
    assert.deepEqual(r.readinessOverlay(latest)?.trees[0]?.chat, { openQuestions: 2 });
  } finally { blocked.release(); await r.readinessIdle(); servedReset(); }
});

test("a session-file rewrite during Git cannot publish stale readiness or checks", async () => {
  servedReset();
  const entries = chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")]);
  const path = sessionFile(entries), row = summary(path), entered = barrier(), blocked = barrier();
  let reads = 0;
  r.configureReadiness({ insights: { treeStatus: async () => {
    reads++; entered.release(); await blocked.promise; return readyStatus();
  } }, asksUser: () => undefined });
  try {
    r.readinessOverlay(row); await entered.promise;
    // Same-sized replacement: row.lastActiveAt and file size need not change.
    const fs = await import("node:fs");
    const old = fs.readFileSync(path, "utf8");
    writeFileSync(path, old.replace(`"session":"${SID}"`, `"session":"${"x".repeat(SID.length)}"`));
    assert.equal(fs.statSync(path).size, Buffer.byteLength(old));
    blocked.release(); await r.readinessIdle();
    assert.equal(reads, 1, "rewritten inherited ownership needs no Git");
    assert.equal(r.readinessOverlay(row), undefined, "old-generation ready must not survive replacement");
    assert.equal(r.readinessChecksOf(path), undefined, "old-generation commit times must not publish");
  } finally { blocked.release(); await r.readinessIdle(); servedReset(); }
});

test("changed files without a row change rescan, and untracked files never run Git", async () => {
  servedReset();
  const path = sessionFile([]), row = summary(path);
  let reads = 0;
  r.configureReadiness({ insights: { treeStatus: async () => { reads++; return readyStatus(); } }, asksUser: () => undefined });
  try {
    r.readinessOverlay(row); await r.readinessIdle();
    assert.equal(reads, 0);
    writeFileSync(path, `${JSON.stringify(chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")])[0])}\n`, { flag: "a" });
    r.readinessOverlay(row); await r.readinessIdle();
    assert.equal(reads, 1);
    assert.equal(r.readinessOverlay(row)?.trees[0]?.state, "ready");
  } finally { await r.readinessIdle(); servedReset(); }
});

test("pruning an active session prevents late publication and releases the flight", async () => {
  servedReset();
  const path = sessionFile(chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")]));
  const row = summary(path), entered = barrier(), blocked = barrier();
  let reads = 0;
  r.configureReadiness({ insights: { treeStatus: async () => {
    reads++; if (reads === 1) { entered.release(); await blocked.promise; } return readyStatus();
  } }, asksUser: () => undefined });
  try {
    r.readinessOverlay(row); await entered.promise;
    r.pruneReadiness([]); blocked.release(); await r.readinessIdle();
    assert.equal(r.treeReadinessOf(path, tracked().path), undefined);
    assert.equal(r.readinessChecksOf(path), undefined);
    r.readinessOverlay(row); await r.readinessIdle();
    assert.equal(reads, 2, "a later listing can read again");
  } finally { blocked.release(); await r.readinessIdle(); servedReset(); }
});

test("merge push observations use the shared cache API, preserving unknown and moved refs", async () => {
  servedReset();
  const path = sessionFile([]), row = summary(path);
  const facts: FileFacts = { trees: [tracked() as FileFacts["trees"][number]], merges: [{ id: "card", at: 1, path: tracked().path, branch: "feat/x", target: "master", sha: "merge", commits: 1, added: 1, removed: 0, fastForward: true }] };
  let pushed: boolean | undefined = false;
  const calls: unknown[][] = [];
  r.configureReadiness({ processStart: 2, insights: { treeStatus: async () => readyStatus(), pushed: async (...args) => { calls.push(args); return pushed; } }, git: async () => { throw new Error("push observation bypassed shared runner"); } });
  try {
    assert.equal((await r.computeReadiness(row, facts))?.pushPending, true);
    pushed = true;
    assert.equal((await r.computeReadiness(row, facts))?.pushPending, undefined);
    pushed = undefined;
    assert.equal((await r.computeReadiness(row, facts))?.pushPending, undefined, "missing origin is unknown, not unpushed");
    assert.deepEqual(calls, Array.from({ length: 3 }, () => [tracked().path, "master", "merge"]));
  } finally { servedReset(); }
});

test("an archived idle session keeps its answer past the TTL; file and row changes still re-read", async () => {
  servedReset();
  const path = sessionFile(chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")]));
  const archived = summary(path, { archived: true });
  let now = 0, reads = 0;
  r.configureReadiness({ now: () => now, insights: { treeStatus: async () => { reads++; return readyStatus(); } }, asksUser: () => undefined });
  try {
    r.readinessOverlay(archived); await r.readinessIdle();
    assert.equal(reads, 1, "first sight reads");
    assert.equal(r.readinessOverlay(archived)?.trees[0]?.state, "ready");
    for (let i = 0; i < 5; i++) { now += r.READINESS_TTL_MS + 1; r.readinessOverlay({ ...archived }); await r.readinessIdle(); }
    assert.equal(reads, 1, "no TTL refresh while archived, idle and not live");
    assert.equal(r.readinessOverlay(archived)?.trees[0]?.state, "ready", "the last answer stands");
    writeFileSync(path, `${JSON.stringify({ type: "custom", customType: "note", data: {}, timestamp: "2026-09-29T15:37:00.000Z" })}\n`, { flag: "a" });
    r.readinessOverlay(archived); await r.readinessIdle();
    assert.equal(reads, 2, "a file change re-reads");
    r.readinessOverlay({ ...archived, archived: false }); await r.readinessIdle();
    assert.equal(reads, 3, "unarchiving re-reads at once");
    now += r.READINESS_TTL_MS;
    r.readinessOverlay({ ...archived, archived: false }); await r.readinessIdle();
    assert.equal(reads, 4, "unarchived, the ordinary cadence is back");
    r.readinessOverlay(archived); await r.readinessIdle();
    assert.equal(reads, 5, "archiving re-reads once");
    now += r.READINESS_TTL_MS;
    r.readinessOverlay(archived); await r.readinessIdle();
    assert.equal(reads, 5);
  } finally { await r.readinessIdle(); servedReset(); }
});

test("an archived session that is live or running keeps the ordinary cadence", async () => {
  const path = sessionFile(chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")]));
  const rows: [string, SessionSummary][] = [
    ["live", summary(path, { archived: true, live: { pid: 1 } as unknown as SessionSummary["live"] })],
    ["busy", summary(path, { archived: true, busy: true })],
    ["working", summary(path, { archived: true, activity: { state: "working" } as SessionSummary["activity"] })],
    ["workers", summary(path, { archived: true, workers: { working: 1 } as SessionSummary["workers"] })],
  ];
  for (const [why, row] of rows) {
    servedReset();
    let now = 0, reads = 0;
    r.configureReadiness({ now: () => now, insights: { treeStatus: async () => { reads++; return readyStatus(); } }, asksUser: () => undefined });
    try {
      r.readinessOverlay(row); await r.readinessIdle();
      now += r.READINESS_TTL_MS;
      r.readinessOverlay(row); await r.readinessIdle();
      assert.equal(reads, 2, `${why}: archived alone never suppresses the TTL read`);
    } finally { await r.readinessIdle(); servedReset(); }
  }
});

test("inspecting a parked session returns the cached answer first and queues one coalesced read once aged", async () => {
  servedReset();
  const path = sessionFile(chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")]));
  const archived = summary(path, { archived: true });
  let now = 0, reads = 0, dirty = false;
  const entered = barrier(), blocked = barrier();
  r.configureReadiness({ now: () => now, insights: { treeStatus: async () => {
    reads++;
    if (reads === 2) { entered.release(); await blocked.promise; }
    return { ...readyStatus(), ...(dirty ? { dirty: true, dirtyFiles: ["a.ts", "b.ts", "c.ts"], dirtyCount: 3 } : {}) };
  } }, asksUser: () => undefined });
  try {
    r.readinessOverlay(archived); await r.readinessIdle();
    assert.equal(reads, 1);
    assert.equal(r.treeReadinessOf(path, tracked().path)?.state, "ready");
    assert.ok(r.readinessChecksOf(path));
    await r.readinessIdle();
    assert.equal(reads, 1, "an inspection of a fresh answer reads nothing");
    now += r.READINESS_TTL_MS;
    dirty = true;
    assert.equal(r.treeReadinessOf(path, tracked().path)?.state, "ready", "cached first: the older answer for this call");
    await Promise.race([entered.promise, new Promise((_, no) => setTimeout(() => no(new Error("the inspection queued no read")), 2_000))]);
    for (let i = 0; i < 10; i++) { r.readinessOverlay(archived); r.treeReadinessOf(path, tracked().path); r.readinessChecksOf(path); }
    blocked.release(); await r.readinessIdle();
    assert.equal(reads, 2, "repeated inspections and listings join the one read");
    assert.equal(r.treeReadinessOf(path, tracked().path)?.state, "in-progress", "a later inspection shows the completed refresh");
    await r.readinessIdle();
    assert.equal(reads, 2);
    now += r.READINESS_TTL_MS;
    r.readinessChecksOf(path); await r.readinessIdle();
    assert.equal(reads, 3, "sova_session's checks read is an inspection too");
    r.pruneReadiness([]);
    now += r.READINESS_TTL_MS;
    assert.equal(r.treeReadinessOf(path, tracked().path), undefined);
    await r.readinessIdle();
    assert.equal(reads, 3, "a pruned session is never inspected back");
  } finally { blocked.release(); await r.readinessIdle(); servedReset(); }
});

test("an unarchived session's inspection never queues reads of its own", async () => {
  servedReset();
  const path = sessionFile(chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")]));
  let now = 0, reads = 0;
  r.configureReadiness({ now: () => now, insights: { treeStatus: async () => { reads++; return readyStatus(); } }, asksUser: () => undefined });
  try {
    r.readinessOverlay(summary(path)); await r.readinessIdle();
    now += r.READINESS_TTL_MS;
    r.treeReadinessOf(path, tracked().path); r.readinessChecksOf(path); await r.readinessIdle();
    assert.equal(reads, 1, "the listing's cadence covers it, as before");
  } finally { await r.readinessIdle(); servedReset(); }
});

test("a gone folder says what its work came to: merged and cleaned up, or removed and why; never in progress", async () => {
  servedReset();
  const gonePath = "/wt/gone-merged-branch-does-not-exist";
  assert.equal(existsSync(gonePath), false);
  const facts = (status: "active" | "merged"): FileFacts => ({ trees: [tracked({ path: gonePath, branch: "feat/gone", status })], merges: [] }) as unknown as FileFacts;
  const asked: { dirs: readonly string[] }[] = [];
  let answer: "merged" | "empty" | "unmerged" | null = "merged";
  r.configureReadiness({ insights: { treeStatus: async () => null }, git: fakeGit({}), asksUser: () => undefined, now: () => 0, processStart: 0, gone: async (_t, dirs) => (asked.push({ dirs }), answer) });
  try {
    const s = summary("/sessions/x.jsonl", { cwd: "/home/u/webapps/sova" });
    const reason = async (status: "active" | "merged" = "active") => (await r.computeReadiness(s, facts(status)))?.trees[0];
    const merged = await r.computeReadiness(s, facts("active"));
    assert.deepEqual(merged?.trees, [{ path: gonePath, branch: "feat/gone", state: "merged", merged: true, why: "cleaned up", reason: "Landed · cleaned up" }]);
    assert.equal(merged?.badge, "merged");
    assert.equal(merged?.cleanup, undefined, "a removed tree is no leftover to clean up");
    assert.deepEqual(asked[0]?.dirs, ["/home/u/webapps/sova"], "git is read from the session's folder");
    answer = "unmerged";
    const unmerged = await r.computeReadiness(s, facts("active"));
    assert.deepEqual([unmerged?.trees[0]?.state, unmerged?.trees[0]?.reason, unmerged?.trees[0]?.merged], ["removed", "Removed · not merged", undefined]);
    assert.equal(unmerged?.badge, undefined, "unmerged work removed is never a merged badge");
    assert.equal((await reason("merged"))?.reason, "Removed · not merged", "a branch git finds decides over the record");
    answer = null;
    assert.equal((await reason())?.reason, "Removed · no record of a merge");
    assert.equal((await reason("merged"))?.reason, "Landed · cleaned up", "recorded merged, nothing else known: merged");
    answer = "empty";
    const empty = await r.computeReadiness(s, facts("active"));
    assert.equal(empty?.trees[0]?.reason, "Removed · no commits");
    // Every gone answer is one of these: none reads in progress.
    for (const a of ["merged", "unmerged", "empty", null] as const) {
      answer = a;
      assert.notEqual((await reason())?.state, "in-progress");
    }
    // A folder that is there but unreadable is not "removed": the record still decides, as before.
    r.configureReadiness({ insights: { treeStatus: async () => ({ path: gonePath, source: "session", exists: true, error: "git status: boom" }) } });
    answer = "merged";
    assert.equal((await reason())?.reason, "Git can't read this worktree", "never called gone");
  } finally {
    servedReset();
  }
});

test("a gone folder whose branch another session deleted reads merged from that session's own record of its merge", async () => {
  servedReset();
  const gonePath = "/wt/captain-landed-does-not-exist";
  const captain = sessionFile(chain([worktrees([tracked({ path: gonePath, branch: "feat/landed", session: "captain", how: "attached", status: "merged", merge: { target: "master", sha: "m1", at: 2, how: "tool" } })], "2026-09-29T15:36:00.000Z")]));
  r.configureReadiness({ insights: { treeStatus: async () => null }, git: fakeGit({}), asksUser: () => undefined, now: () => 0, processStart: 0, gone: async () => null });
  try {
    const owner = { trees: [tracked({ path: gonePath, branch: "feat/landed" })], merges: [] } as unknown as FileFacts;
    const s = summary("/sessions/owner.jsonl");
    assert.equal((await r.computeReadiness(s, owner))?.trees[0]?.reason, "Removed · no record of a merge", "nothing has read the captain yet");
    r.readinessOverlay(summary(captain, { id: "captain" }));
    await r.readinessIdle();
    const after = await r.computeReadiness(s, owner);
    assert.deepEqual([after?.trees[0]?.state, after?.trees[0]?.merged, after?.trees[0]?.reason], ["merged", true, "Landed · cleaned up"]);
    const other = { trees: [tracked({ path: gonePath, branch: "feat/other-branch" })], merges: [] } as unknown as FileFacts;
    assert.equal((await r.computeReadiness(s, other))?.trees[0]?.reason, "Removed · no record of a merge", "only the same path and branch count");
  } finally {
    servedReset();
  }
});

test("dirty lifetimes (§chat.worktrees/dirty-freshness): an idle session's merged, clean tree holds 5 minutes; running, unmerged, moved and inspected read sooner", async () => {
  servedReset();
  const path = sessionFile(chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")]));
  const row = summary(path);
  let now = 0, merged = true;
  const asked: number[] = [];
  const last = () => asked.at(-1);
  // Unreadable stamps keep the 20 s cadence (settled sessions have their own test below).
  r.configureReadiness({ now: () => now, asksUser: () => undefined, treeStamp: () => null, insights: {
    treeStatus: async () => ({ ...readyStatus(), ...(merged ? { merged: "ancestor" as const, ahead: 0 } : {}) }),
    dirtyLifetime: (dir, ms) => { assert.equal(dir, tracked().path); asked.push(ms); },
  } });
  try {
    r.readinessOverlay(row); await r.readinessIdle();
    assert.equal(r.readinessOverlay(row)?.trees[0]?.state, "merged");
    assert.equal(last(), 0, "first sight reads now");
    now += r.READINESS_TTL_MS;
    r.readinessOverlay(row); await r.readinessIdle();
    assert.equal(last(), r.IDLE_DIRTY_TTL_MS, "idle, merged and clean: the long lifetime");
    assert.equal(r.treeReadinessOf(path, tracked().path)?.state, "merged", "an inspection answers from cache at once");
    await r.readinessIdle();
    assert.equal(last(), 0, "and re-reads the dirty state now");
    r.treeReadinessOf(path, tracked().path); await r.readinessIdle();
    assert.equal(asked.length, 3, "a second look right after reads nothing more");
    now += r.READINESS_TTL_MS;
    r.readinessOverlay({ ...row, busy: true }); await r.readinessIdle();
    assert.equal(last(), 0, "a row change reads now");
    now += r.READINESS_TTL_MS;
    r.readinessOverlay({ ...row, busy: true }); await r.readinessIdle();
    assert.equal(last(), DIRTY_TTL_MS, "running: 10 seconds");
    now += r.READINESS_TTL_MS;
    writeFileSync(path, `${JSON.stringify({ type: "custom", customType: "note", data: {}, timestamp: "2026-09-29T15:37:00.000Z" })}\n`, { flag: "a" });
    r.readinessOverlay({ ...row, busy: true }); await r.readinessIdle();
    assert.equal(last(), 0, "a file change reads now");
    merged = false;
    now += r.READINESS_TTL_MS;
    r.readinessOverlay(row); await r.readinessIdle();
    now += r.READINESS_TTL_MS;
    r.readinessOverlay(row); await r.readinessIdle();
    assert.equal(r.readinessOverlay(row)?.trees[0]?.state, "ready");
    assert.equal(last(), DIRTY_TTL_MS, "an unmerged tree keeps 10 seconds while idle");
    const before = asked.length;
    r.treeReadinessOf(path, tracked().path); await r.readinessIdle();
    assert.equal(asked.length, before, "no long reading, so an inspection queues nothing");
  } finally { await r.readinessIdle(); servedReset(); }
});

test("idle sessions (§app/idle-git-cache): never re-read by age, merged or not; a moved tree, a turn or a look re-read at once", async () => {
  servedReset();
  const path = sessionFile(chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")]));
  const row = summary(path);
  let now = 0, reads = 0, stamp = "s1", merged = true;
  const asked: number[] = [];
  r.configureReadiness({ now: () => now, asksUser: () => undefined, treeStamp: () => stamp, insights: {
    treeStatus: async () => { reads++; return { ...readyStatus(), ...(merged ? { merged: "ancestor" as const, ahead: 0 } : {}) }; },
    dirtyLifetime: (_dir, ms) => { asked.push(ms); },
  } });
  const tick = async (ms: number, over: Partial<SessionSummary> = {}) => { now += ms; r.readinessOverlay({ ...row, ...over }); await r.readinessIdle(); };
  try {
    await tick(0);
    assert.equal(r.readinessOverlay(row)?.trees[0]?.state, "merged");
    assert.equal(reads, 1);
    for (let i = 0; i < 10; i++) await tick(r.READINESS_TTL_MS);
    assert.equal(reads, 1, "settled: no 20 s re-reads");
    await tick(60 * 60_000);
    assert.equal(reads, 1, "an hour later: still no re-read by age");
    stamp = "s2"; // a commit, checkout or branch switch in the tree
    await tick(1);
    assert.equal(reads, 2, "a moved tree re-reads at once");
    assert.equal(asked.at(-1), 0, "dirty state included");
    await tick(r.READINESS_TTL_MS);
    assert.equal(reads, 2);
    now += DIRTY_TTL_MS;
    assert.equal(r.treeReadinessOf(path, tracked().path)?.state, "merged", "opening it answers from cache at once");
    await r.readinessIdle();
    assert.equal(reads, 3, "and re-reads it");
    assert.equal(asked.at(-1), 0, "dirty state included: a look is when a hand edit shows");
    r.treeReadinessOf(path, tracked().path); await r.readinessIdle();
    assert.equal(reads, 3, "a second look within 10 s reads nothing more");
    await tick(1, { busy: true });
    assert.equal(reads, 4, "a turn starting re-reads at once");
    await tick(r.READINESS_TTL_MS, { busy: true });
    assert.equal(reads, 5, "running: the 20 s cadence");
    merged = false;
    await tick(1);
    assert.equal(r.readinessOverlay(row)?.trees[0]?.state, "ready");
    const before = reads;
    for (let i = 0; i < 10; i++) await tick(r.READINESS_TTL_MS);
    assert.equal(reads, before, "idle and not merged: no 20 s re-reads either");
    await tick(60 * 60_000);
    assert.equal(reads, before, "idle and not merged: no re-read by age either");
    stamp = "s3";
    await tick(1);
    assert.equal(reads, before + 1, "a moved tree re-reads at once");
  } finally { await r.readinessIdle(); servedReset(); }
});

test("an idle merge waiting for its push (§app/idle-git-cache): its remote-tracking ref moving re-reads it, at a listing and at the feed's watch; nothing else does, and an unpinned ref keeps the 20 s cadence", async () => {
  const card = { type: "custom_message", customType: "worktree-merge", content: "Merged", display: true, timestamp: "2026-09-29T15:37:00.000Z", details: { version: 1, path: tracked().path, branch: tracked().branch, target: "master", sha: "m".repeat(40), commits: 1, added: 1, removed: 0, fastForward: true, how: "tool" } };
  const path = sessionFile(chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z"), card]));
  const row = summary(path);
  for (const pinned of [true, false]) {
    servedReset();
    let now = 0, reads = 0, origin = "o1", pushed = false;
    const asked: string[][] = [];
    r.configureReadiness({ now: () => now, asksUser: () => undefined, treeStamp: () => "s1", inputsStamp: () => "i1",
      refsStamp: (dir, refs) => { asked.push([dir, ...refs]); return pinned ? origin : null; },
      insights: { treeStatus: async () => { reads++; return { ...readyStatus(), merged: "ancestor" as const, ahead: 0 }; }, pushed: async () => pushed } });
    const tick = async (ms: number) => { now += ms; r.readinessOverlay(row); await r.readinessIdle(); };
    try {
      await tick(0);
      assert.equal(r.readinessOverlay(row)?.pushPending, true);
      assert.deepEqual(asked[0], [tracked().path, "refs/remotes/origin/master"], "the merge's own target, in its tree");
      await tick(r.READINESS_TTL_MS);
      if (!pinned) {
        assert.equal(reads, 2, "unpinned: the 20 s cadence");
        continue;
      }
      for (let i = 0; i < 10; i++) await tick(r.READINESS_TTL_MS);
      assert.equal(reads, 1, "idle, its ref unmoved: no re-read");
      pushed = true;
      origin = "o2"; // a push (or a fetch) moves origin/master
      assert.equal(r.checkReadinessInputs(), 1, "the feed's watch sees it, though every tree is merged");
      await r.readinessIdle();
      assert.equal(reads, 2);
      assert.equal(r.readinessOverlay(row)?.pushPending, undefined, "pushed now");
      assert.equal(r.checkReadinessInputs(), 0, "and then nothing");
      origin = "o3";
      await tick(1);
      assert.equal(reads, 3, "a listing sees a move too");
    } finally { await r.readinessIdle(); servedReset(); }
  }
});

test("a row whose file the list found no worktrees entry in, and readiness read as having none, costs no stat (idle CPU a8)", async () => {
  servedReset();
  const path = sessionFile(chain([{ type: "message", message: { role: "user", content: "hi" }, timestamp: "2026-09-29T15:36:00.000Z" }]));
  const row = summary(path);
  const size = statSync(path).size;
  const was = r.readinessMarkers.lookup;
  try {
    r.readinessOverlay(row); await r.readinessIdle();
    assert.equal(r.readinessReading(path).known, true, "read once: no worktrees");
    r.readinessMarkers.lookup = (p) => (p === path ? { size, mtimeMs: 0, found: false } : undefined);
    // The file goes: a stat would see it and drop the reading. The list's read says nothing changed, so none is made.
    rmSync(path);
    r.readinessOverlay(row); await r.readinessIdle();
    assert.equal(r.readinessReading(path).known, true, "no stat: the reading stands as the list's read says");
    // The list's read moves (a new size): read as before.
    r.readinessMarkers.lookup = (p) => (p === path ? { size: size + 1, mtimeMs: 0, found: false } : undefined);
    r.readinessOverlay(row); await r.readinessIdle();
    assert.equal(r.readinessReading(path).known, false, "the list moved: the file is read (gone now)");
  } finally { r.readinessMarkers.lookup = was; await r.readinessIdle(); servedReset(); }
});

test("a row that tracks a worktree: while the list's stamp of its file stands where a stat agreed with it, a listing stats nothing; a write the list sees re-reads it", async () => {
  servedReset();
  const path = sessionFile(chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")]));
  const row = summary(path);
  let reads = 0;
  r.configureReadiness({ now: () => 0, asksUser: () => undefined, treeStamp: () => "s1", insights: { treeStatus: async () => { reads++; return readyStatus(); } } });
  const was = r.readinessMarkers.lookup;
  const stampOf = () => { const st = statSync(path); return { size: st.size, mtimeMs: st.mtimeMs, found: true }; };
  let listed = stampOf();
  r.readinessMarkers.lookup = (p) => (p === path ? listed : undefined);
  try {
    r.readinessOverlay(row); await r.readinessIdle();
    assert.equal(reads, 1);
    const before = { ...r.overlayStatWork };
    for (let i = 0; i < 5; i++) r.readinessOverlay(row);
    await r.readinessIdle();
    assert.equal(r.overlayStatWork.stats - before.stats, 0, "the list's stamp stands: no stat");
    assert.equal(r.overlayStatWork.listed - before.listed, 5);
    assert.equal(reads, 1, "nothing moved: no re-read");
    // A write the list has not seen yet: still its old stamp, so the row stands (the list keeps it as it was too).
    appendFileSync(path, `${JSON.stringify({ type: "message", message: { role: "user", content: "more" }, timestamp: "2026-09-29T15:38:00.000Z" })}\n`);
    r.readinessOverlay(row); await r.readinessIdle();
    assert.equal(reads, 1);
    // The list reads the file (its stamp moves): the stat is taken and the row read again.
    listed = stampOf();
    r.readinessOverlay(row); await r.readinessIdle();
    assert.equal(r.overlayStatWork.stats - before.stats, 1);
    assert.equal(reads, 2, "the write re-reads the row");
    // A list that holds no stamp for the file: a stat every time, as before.
    r.readinessMarkers.lookup = () => undefined;
    r.readinessOverlay(row); r.readinessOverlay(row); await r.readinessIdle();
    assert.equal(r.overlayStatWork.stats - before.stats, 3);
  } finally { r.readinessMarkers.lookup = was; await r.readinessIdle(); servedReset(); }
});

test("rereadTree (a Land refused for uncommitted files): every chat tracking that folder reads again, dirty state included; others don't", async () => {
  servedReset();
  const path = sessionFile(chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")]));
  const row = summary(path);
  let reads = 0;
  const asked: number[] = [];
  r.configureReadiness({ now: () => 0, asksUser: () => undefined, treeStamp: () => "s1", insights: { treeStatus: async () => { reads++; return readyStatus(); }, dirtyLifetime: (_d, ms) => { asked.push(ms); } } });
  try {
    r.readinessOverlay(row); await r.readinessIdle();
    assert.equal(reads, 1);
    assert.equal(r.rereadTree("/wt/elsewhere"), 0);
    assert.equal(r.rereadTree(`${tracked().path}/`), 1, "the same folder, however written");
    await r.readinessIdle();
    assert.equal(reads, 2);
    assert.equal(asked.at(-1), 0, "its uncommitted files read now");
  } finally { await r.readinessIdle(); servedReset(); }
});

test("idle sessions with a gone folder: no re-read by age; a ref move in the repository its answer looks in, or the removal ledger, re-reads; refs that can't be read keep 20 s", async () => {
  const { ledgerFile } = await import("./removed-worktrees");
  const root = realpathSync(mkdtempSync(join(agentDir, "gone-")));
  const main = join(root, "repo");
  mkdirSync(main);
  git(main, "init", "-q", "-b", "master");
  commit(main, "a.txt", "one");
  const wt = join(root, "wt");
  git(main, "worktree", "add", "-q", "-b", "feat/wt", wt);
  mkdirSync(join(root, "plain")); // a sibling that isn't a checkout: stamped by being there
  // A sibling whose refs can't be read without Git (its .git names nothing): the 20 s cadence.
  const other = join(root, "elsewhere");
  mkdirSync(join(other, "broken"), { recursive: true });
  writeFileSync(join(other, "broken", ".git"), "gitdir: /nonexistent\n");
  for (const [gonePath, pinned] of [[join(root, "gone-one"), true], [join(other, "gone-two"), false]] as const) {
    const path = sessionFile(chain([worktrees([tracked({ path: wt }), tracked({ path: gonePath, branch: "feat/gone" })], "2026-09-29T15:36:00.000Z")]));
    const row = summary(path);
    servedReset();
    let now = 0, reads = 0;
    r.configureReadiness({ now: () => now, asksUser: () => undefined, goneStamps: true, treeStamp: (d) => (d === gonePath ? "gone" : "s1"), gone: async () => "unmerged", insights: {
      treeStatus: async (d) => { if (d === gonePath) return null; reads++; return { ...readyStatus(), path: d, merged: "no" as const, ahead: 1 }; },
    } });
    const tick = async (ms: number) => { now += ms; r.readinessOverlay(row); await r.readinessIdle(); };
    try {
      await tick(0);
      const one = reads; // a read asks a tree's status for its readiness and its branches
      if (!pinned) {
        assert.ok(one > 0);
        await tick(r.READINESS_TTL_MS);
        assert.equal(reads, one * 2, "a folder its answer looks in has refs that can't be read: the 20 s cadence");
        continue;
      }
      for (let i = 0; i < 10; i++) await tick(r.READINESS_TTL_MS);
      assert.equal(reads, one, "pinned: no re-read by age");
      git(main, "branch", "feat/gone"); // its branch appears where its answer looks
      await tick(1);
      assert.equal(reads, one * 2, "a ref move re-reads");
      await tick(r.READINESS_TTL_MS);
      assert.equal(reads, one * 2);
      mkdirSync(dirname(ledgerFile()), { recursive: true });
      writeFileSync(ledgerFile(), `{"v":1,"entries":[]}\n`);
      await tick(1);
      assert.equal(reads, one * 3, "the removal ledger moving re-reads");
    } finally { await r.readinessIdle(); servedReset(); rmSync(ledgerFile(), { force: true }); }
  }
});

const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: gitEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const commit = (cwd: string, file: string, msg: string) => {
  writeFileSync(join(cwd, file), `${msg}\n`);
  git(cwd, "add", file);
  git(cwd, "commit", "-q", "-m", msg);
};

/** §app/idle-git-cache (gone folders): a gone folder's answer is pinned by the folders it looks in and the removal
    ledger. One listing, and one readiness queue drain, is one pass: each repository's branch list and each worktrees
    parent folder is read once — its names joined and sorted once — and each folder's presence asked once, for every chat
    whose worktree was removed, never once per chat (the 8 Dec check: ~255 worktrees, 314 folders, the list refreshed up
    to once a second). Fails at 100 branch-list reads, 20 parent listings and 20 × 300 names before the sharing. */
test("gone folders beside 300 sibling folders: one branch list read per repository and one parent listing for a whole drain, not one per chat", async () => {
  const root = realpathSync(mkdtempSync(join(agentDir, "gone-many-")));
  const main = join(root, "repo");
  mkdirSync(main);
  git(main, "init", "-q", "-b", "master");
  commit(main, "a.txt", "one");
  // Today's ~/webapps/.worktrees: 300 folders beside the removed one. The four that sort first are other worktrees of
  // the same repository (besideGone hands a gone folder's stamp at most four of these).
  const parent = join(root, ".worktrees");
  mkdirSync(parent);
  for (let i = 0; i < 4; i++) git(main, "worktree", "add", "-q", "--detach", join(parent, `repo-a${i}`));
  for (let i = 0; i < 296; i++) mkdirSync(join(parent, `repo-z${String(i).padStart(3, "0")}`));
  const gone = Array.from({ length: 20 }, (_, i) => join(parent, `repo-gone-${i}`));
  const rows = gone.map((p, i) => summary(sessionFile(chain([worktrees([tracked({ path: p, branch: `feat/gone-${i}` })], "2026-09-29T15:36:00.000Z")]))));
  let treeReads = 0;
  servedReset();
  r.configureReadiness({
    now: () => 0,
    asksUser: () => undefined,
    goneStamps: true,
    treeStamp: (d) => (gone.includes(d) ? "gone" : "s1"),
    // Every tree's work came to nothing but merges: the rows settle, so a listing compares their stamps (stampsOf).
    gone: async () => "merged",
    insights: { treeStatus: async () => { treeReads++; return null; } },
  });
  // What the pass may handle for one parent: its names joined and sorted once (300), plus each gone tree's own scan of
  // the first folders there (max 4). A scan that walks the folder per tree, or names joined per tree, is 20 × 300.
  const namesMost = 300 + gone.length * 5;
  const was = { branchLists: dependencyWork.refWalks, listings: goneListingWork.listings, names: goneListingWork.names, walks: dependencyWork.walks };
  try {
    // One drain: every chat is queued, then its read runs in the queue's one pass.
    for (const row of rows) r.readinessOverlay(row);
    await r.readinessIdle();
    assert.ok(treeReads > 0, "the drain read a tree's status: the rows are what a listing then compares");
    assert.equal(dependencyWork.walks - was.walks <= 16, true, `${gone.length} chats with a removed worktree: ${dependencyWork.walks - was.walks} dependency walks, bound 16 (about 300 before the sharing)`);
    assert.equal(dependencyWork.refWalks - was.branchLists, 1, `${gone.length} chats with a removed worktree: one branch list read of the repository for the drain (was ${gone.length * 5}); got ${dependencyWork.refWalks - was.branchLists}`);
    assert.equal(goneListingWork.listings - was.listings, 1, `${gone.length} chats with a removed worktree: one listing of their parent folder for the drain (was ${gone.length}); got ${goneListingWork.listings - was.listings}`);
    assert.ok(goneListingWork.names - was.names <= namesMost, `${gone.length} chats with a removed worktree: ${goneListingWork.names - was.names} folder names handled for the drain, bound ${namesMost} (was ${gone.length * 300})`);

    // Then one listing pass over the same rows: the same sharing, and it queues nothing (every stamp still stands).
    const listed = { branchLists: dependencyWork.refWalks, listings: goneListingWork.listings, names: goneListingWork.names, treeReads };
    r.readinessDue(rows);
    assert.equal(dependencyWork.refWalks - listed.branchLists, 1, `one listing pass: one branch list read of the repository for its ${gone.length} gone folders (was ${gone.length * 5}); got ${dependencyWork.refWalks - listed.branchLists}`);
    assert.equal(goneListingWork.listings - listed.listings, 1, `one listing pass: one listing of their parent folder (was ${gone.length}); got ${goneListingWork.listings - listed.listings}`);
    assert.ok(goneListingWork.names - listed.names <= namesMost, `one listing pass: ${goneListingWork.names - listed.names} folder names handled, bound ${namesMost} (was ${gone.length * 300})`);
    await r.readinessIdle();
    assert.equal(treeReads, listed.treeReads, "and the listing queued no re-read: every stamp it compared still stood");
  } finally {
    await r.readinessIdle();
    servedReset();
  }
});

/** §app/idle-git-cache (gone folders, shared): a drain's readings are dropped once something moves, so a session the
    listing re-queues for a moved ref takes its stamps after that move. Otherwise its old stamp would be stored again and
    every listing would queue it again for as long as the drain lasts (a forced read, with Git, each lap). */
test("a ref moving under a running drain re-reads the session once, and its fresh stamps stand however long the drain lasts", async () => {
  const root = realpathSync(mkdtempSync(join(agentDir, "gone-drain-")));
  const main = join(root, "repo");
  mkdirSync(main);
  git(main, "init", "-q", "-b", "master");
  commit(main, "a.txt", "one");
  const parent = join(root, ".worktrees");
  mkdirSync(parent);
  const gone = ["a", "b", "c"].map((n) => join(parent, `repo-${n}`));
  const [goneA, goneB, goneC] = gone as [string, string, string];
  const rowOf = (p: string, branch: string) => summary(sessionFile(chain([worktrees([tracked({ path: p, branch })], "2026-09-29T15:36:00.000Z")])));
  const [rowA, rowB, rowC] = [rowOf(goneA, "feat/a"), rowOf(goneB, "feat/b"), rowOf(goneC, "feat/c")];
  const reads = new Map<string, number>();
  const count = (p: string) => reads.set(p, (reads.get(p) ?? 0) + 1);
  const atB = barrier(), releaseB = barrier();
  const atC = barrier(), releaseC = barrier();
  let holdB = true, holdC = true;
  servedReset();
  r.configureReadiness({
    now: () => 0,
    asksUser: () => undefined,
    goneStamps: true,
    treeStamp: (d) => (gone.includes(d) ? "gone" : "s1"),
    // Its work came to nothing but merges: the row settles and its trees' stamps are what a listing compares.
    gone: async () => "merged",
    insights: {
      treeStatus: async (d) => {
        count(d);
        if (d === goneB && holdB) { holdB = false; atB.release(); await releaseB.promise; }
        if (d === goneC && holdC) { holdC = false; atC.release(); await releaseC.promise; }
        return null;
      },
    },
  });
  try {
    // A reads first and B holds the drain open behind it.
    r.readinessOverlay(rowA);
    r.readinessOverlay(rowB);
    await atB.promise;
    await new Promise((r) => setImmediate(r)); // A's read is in: its stamps came from the drain's pass
    const first = reads.get(goneA) ?? 0;
    assert.ok(first > 0, "A was read before the move");
    // A branch appears in the repository: every gone folder's stamp there moves.
    git(main, "branch", "feat/moved");
    r.readinessOverlay(rowA); // the listing's look: stamps moved, so A is queued for a re-read
    r.readinessOverlay(rowC); // queued behind it, C holds the drain open after the re-read
    releaseB.release();
    await atC.promise;
    const reread = reads.get(goneA) ?? 0;
    assert.equal(reread, first * 2, `the moved stamp re-reads A exactly once: ${first} then ${reread}`);
    // Listings while the drain is still running: no stamp moved since A's re-read, so nothing is queued for it.
    r.readinessOverlay(rowA);
    r.readinessOverlay(rowA);
    r.readinessOverlay(rowA);
    releaseC.release();
    await r.readinessIdle();
    assert.equal(reads.get(goneA), reread, "A stands on its fresh stamps for as long as the drain lasts");
    // And at the next listing: its stamps are the pass's fresh ones, so still no re-read.
    r.readinessOverlay(rowA);
    await r.readinessIdle();
    assert.equal(reads.get(goneA), reread, "and at the next listing");
  } finally {
    releaseB.release();
    releaseC.release();
    await r.readinessIdle();
    servedReset();
  }
});

// Right after a removal, the first look used to answer from the reading cached before it.
test("a tree the cleanup service removes (§chat.worktrees/cleanup) reads 'Landed · cleaned up' on the first look after the removal", async () => {
  const root = realpathSync(mkdtempSync(join(agentDir, "cleanup-")));
  const main = join(root, "repo");
  mkdirSync(main);
  mkdirSync(join(root, "sessions"));
  git(main, "init", "-q", "-b", "master");
  commit(main, "init.txt", "init");
  const base = git(main, "rev-parse", "HEAD");
  const a = join(root, "wt-a");
  const b = join(root, "wt-b");
  git(main, "worktree", "add", "-q", "-b", "feat/a", a);
  commit(a, "a.txt", "a: 1");
  git(main, "merge", "-q", "--ff-only", "feat/a");
  git(main, "worktree", "add", "-q", "-b", "feat/b", b, base);
  commit(b, "b.txt", "b: 1");

  // The session tracks both active: a merged (a cleanup leftover), b ready. Not settled, so no
  // stamp check re-reads it on its own.
  const SID = "01a103ed-a706-7126-a85b-000000000001";
  const path = join(root, "sessions", `${SID}.jsonl`);
  const tree = (p: string, branch: string) => ({ path: p, branch, base, baseBranch: "master", status: "active", session: SID, how: "created", at: 1 });
  const entries = [{ type: "session", version: 3, id: SID, timestamp: "2026-10-04T10:00:00.000Z", cwd: main }, { type: "custom", customType: "worktrees", id: "e1", parentId: null, timestamp: "2026-10-04T10:00:01.000Z", data: { version: 1, trees: [tree(a, "feat/a"), tree(b, "feat/b")] } }];
  writeFileSync(path, `${entries.map((e) => JSON.stringify(e)).join("\n")}\n`);
  const row: SessionSummary = { id: SID, path, cwd: main, title: "t", createdAt: "", lastActiveAt: "2026-10-04T10:00:01.000Z", model: null, live: null, busy: false, origin: "web", archived: false };

  const c = await import("./worktree-cleanup");
  servedReset();
  c.resetCleanup();
  r.configureReadiness({ asksUser: () => undefined });
  c.configureCleanup({ summary: async () => row, sessionFiles: async () => [path], readBranch: async () => entries.slice(1) });
  try {
    r.readinessOverlay(row);
    await r.readinessIdle();
    assert.equal(r.treeReadinessOf(path, a)?.reason, "Merged · still tracked active", "cached before the removal");
    assert.equal(r.treeReadinessOf(path, b)?.state, "ready");
    assert.equal(r.treeReadinessOf(path, a)?.left, "nothing", "the shared answer on the row");

    // The session archived its own tree: the service removes it at once, the archived chat counting for nothing.
    const { retireNow, realRetireDeps } = await import("./worktree-retire");
    const res = await retireNow(main, a, path, { ...realRetireDeps(), processes: async () => [], copies: { of: () => null, teardown: async () => undefined }, openEntry: () => null, pendingFile: () => join(root, "retire-pending.json"), firstPassFile: () => join(root, "retire-first-pass.json"), testChatsAside: () => join(root, "retired-test-chats"), realChatsDir: () => join(root, "sessions") });
    assert.equal(res.state, "retired", JSON.stringify(res));

    assert.equal(r.treeReadinessOf(path, a)?.reason, "Landed · cleaned up", "the very first look");
    assert.equal(r.readinessOverlay(row)?.trees.find((t) => t.path === a)?.reason, "Landed · cleaned up", "the session list too");
    assert.equal(r.treeReadinessOf(path, b)?.state, "ready", "the other tree is untouched");
  } finally {
    await r.readinessIdle();
    servedReset();
    c.resetCleanup();
  }
});

// Real Git under the real insights: what an idle session's listing reads, and when it shows.
test("idle unmerged sessions (§app/idle-git-cache): no Git between 5-minute reads, a hand edit shows within them; a commit, a driver change and a base move show at the next listing", async () => {
  const root = realpathSync(mkdtempSync(join(agentDir, "idle-")));
  const main = join(root, "repo");
  mkdirSync(main);
  mkdirSync(join(root, "sessions"));
  git(main, "init", "-q", "-b", "master");
  writeFileSync(join(main, ".gitattributes"), "a.txt merge=drv\n");
  git(main, "add", ".gitattributes");
  commit(main, "a.txt", "one");
  const driver = join(root, "driver.sh");
  writeFileSync(driver, "exit 1\n");
  git(main, "config", "merge.drv.driver", `sh "${driver}" %O %A %B`);
  const base = git(main, "rev-parse", "HEAD");
  const wt = join(root, "wt");
  git(main, "worktree", "add", "-q", "-b", "feat/idle", wt);
  commit(wt, "a.txt", "feature");
  commit(main, "a.txt", "master");

  const SID = "01a103ed-a706-7126-a85b-000000000002";
  const path = join(root, "sessions", `${SID}.jsonl`);
  const entries = [{ type: "session", version: 3, id: SID, timestamp: "2026-10-04T10:00:00.000Z", cwd: main }, { type: "custom", customType: "worktrees", id: "e1", parentId: null, timestamp: "2026-10-04T10:00:01.000Z", data: { version: 1, trees: [{ path: wt, branch: "feat/idle", base, baseBranch: "master", status: "active", session: SID, how: "created", at: 1 }] } }];
  writeFileSync(path, `${entries.map((e) => JSON.stringify(e)).join("\n")}\n`);
  const row: SessionSummary = { id: SID, path, cwd: main, title: "t", createdAt: "", lastActiveAt: "2026-10-04T10:00:01.000Z", model: null, live: null, busy: false, origin: "web", archived: false };

  const { WorktreeInsights, execGit } = await import("./worktrees");
  let now = 1_000_000;
  const calls: string[][] = [];
  const ins = new WorktreeInsights({ now: () => now, run: (args, opts) => { calls.push([...args]); return execGit(args, opts); } });
  servedReset();
  r.configureReadiness({ now: () => now, insights: ins, treeStamp: (d) => ins.quietStamp(d), asksUser: () => undefined });
  const reason = () => r.readinessOverlay(row)?.trees[0]?.reason;
  const conflicts = () => r.readinessOverlay(row)?.trees[0]?.conflicts;
  const tick = async (ms: number) => { now += ms; r.readinessOverlay(row); await r.readinessIdle(); };
  try {
    await tick(0);
    // Unmarked: the row says its conflict (it would still not block a marked branch's Land, al_3 q7).
    assert.equal(conflicts(), 1);
    assert.equal(reason(), "Conflicts with master · 1 file");
    await tick(r.READINESS_TTL_MS); // the first read found the drivers: from here the stamps hold
    const settledAt = now;
    calls.length = 0;
    for (let i = 0; i < 10; i++) await tick(r.READINESS_TTL_MS);
    await tick(60 * 60_000);
    assert.deepEqual(calls, [], "an idle, unchanged session runs no Git at all, however long it stays so");
    assert.ok(now > settledAt);

    for (const f of ["x1", "x2", "x3"]) writeFileSync(join(wt, `${f}.txt`), "hand edit\n");
    for (let i = 0; i < 10; i++) await tick(r.READINESS_TTL_MS);
    assert.equal(reason(), "Conflicts with master · 1 file", "a hand edit alone moves nothing: no Git until someone looks");
    assert.deepEqual(calls, []);
    // Someone looks (the chat's Worktrees section, its Worktrees window, sova_session's Merge facts): read now.
    r.treeReadinessOf(row.path, wt);
    await r.readinessIdle();
    assert.equal(reason(), "In progress · 3 uncommitted files: x1.txt and 2 more", "the look shows it");

    git(wt, "add", ".");
    git(wt, "commit", "-q", "-m", "commit the edits");
    await tick(1);
    assert.equal(reason(), "Conflicts with master · 1 file", "a commit shows at the next listing");
    assert.equal(conflicts(), 1);

    writeFileSync(driver, "exit 0\n");
    await tick(1);
    // Unmarked, Decisions on or off: Not marked done (§chat.worktrees/ready-to-land).
    assert.equal(conflicts(), undefined, "a change to the merge driver's code alone shows at the next listing");
    assert.equal(reason(), "Not marked done · no check run seen · 2 commits ahead");

    calls.length = 0;
    commit(main, "b.txt", "master moves");
    await tick(1);
    assert.ok(calls.some((a) => a[0] === "rev-list"), "the base moving re-reads at the next listing");
    calls.length = 0;
    await tick(r.READINESS_TTL_MS);
    assert.deepEqual(calls, [], "and then nothing again");
  } finally {
    await r.readinessIdle();
    servedReset();
  }
});

test("checkReadinessInputs (§app.decisions/push): a tree's Git inputs moving re-reads that row alone and announces its new answer; unchanged stamps read no Git", async () => {
  const { onSessionsChanged } = await import("./list-generation");
  const path = sessionFile(chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")]));
  const row = summary(path);
  let stamp = "s1";
  let reads = 0;
  let status: WorktreeStatus & { head?: string } = { path: "/wt/agents-row-dropdown", source: "session", exists: true, branch: "feat/agents-row-dropdown", base: "master", merged: "no", ahead: 0, behind: 0, dirty: false, head: "b0" };
  servedReset();
  r.configureReadiness({ insights: { treeStatus: async () => (reads++, status) }, git: fakeGit({}), asksUser: () => undefined, now: () => 0, processStart: 0, treeStamp: () => null, inputsStamp: () => stamp });
  let bumps = 0;
  const off = onSessionsChanged(() => bumps++);
  try {
    r.readinessOverlay(row);
    await r.readinessIdle();
    assert.equal(r.readinessOverlay(row)?.trees[0]?.state, "in-progress", "no commits yet");
    const readsBefore = reads;
    bumps = 0;
    assert.equal(r.checkReadinessInputs(), 0);
    await r.readinessIdle();
    assert.equal(reads, readsBefore, "unchanged stamps: no Git");
    // A commit in the worktree, with no session-file write.
    status = { ...status, ahead: 1, head: "h1" };
    stamp = "s2";
    assert.equal(r.checkReadinessInputs(), 1);
    await r.readinessIdle();
    assert.ok(reads > readsBefore);
    assert.equal(r.readinessOverlay(row)?.trees[0]?.state, "ready");
    assert.ok(bumps > 0, "the new answer starts a listing");
    assert.equal(r.checkReadinessInputs(), 0, "the new stamp is the baseline");
  } finally {
    off();
    await r.readinessIdle();
    servedReset();
  }
});

// ---- Ready to land (§chat.worktrees/ready-to-land) ------------------------------------------------

/** A marked (or not) clean branch read once through computeReadiness: the mark and the served rule decide, nothing else. */
async function markedReading(name: string, o: { marked?: boolean; profile?: string; served?: boolean; status?: Partial<WorktreeStatus & { head?: string }>; finishedAt?: (t: { branch: string; commit: string }) => void; readyToLand?: (t: { commit: string }) => void; conflictSettles?: (dir: string, head: string) => Promise<boolean> } = {}) {
  const { fileLandingStore } = await import("./ready-to-land");
  const file = join(agentDir, `rtl-${name}.json`);
  const landing = fileLandingStore(() => file);
  const lines = chain([worktrees([tracked()], "2026-10-24T10:00:00.000Z"), assistant([{ type: "text", text: "Work finished and committed." }], "stop", "2026-10-24T10:05:00.000Z")]);
  const path = sessionFile(lines);
  const fs = await import("node:fs");
  const HEAD = "e".repeat(40);
  const status: WorktreeStatus & { head?: string } = { path: "/wt/agents-row-dropdown", source: "session", exists: true, branch: "feat/agents-row-dropdown", base: "master", merged: "no", ahead: 1, behind: 0, dirty: false, head: HEAD, ...o.status };
  if (o.marked !== false) landing.setMark(SID, "/wt/agents-row-dropdown", { branch: "feat/agents-row-dropdown", commit: status.head ?? HEAD, at: 1 });
  r.configureReadiness({ insights: { treeStatus: async () => status }, git: fakeGit({}), asksUser: () => undefined, now: () => 0, processStart: 0, landing, drafts: () => undefined, nudge: undefined, served: async () => o.served ?? true, ...(o.finishedAt ? { finishedAt: o.finishedAt } : {}), ...(o.readyToLand ? { readyToLand: o.readyToLand } : {}), ...(o.conflictSettles ? { conflictSettles: o.conflictSettles } : {}) });
  try {
    const facts = { ...(await r.readReadinessScan(path, fs.statSync(path).size, null)).facts!, lastCheck: { at: 1, ok: true } };
    const out = await r.computeReadiness(summary(path, o.profile ? ({ profile: { id: o.profile, label: o.profile, icon: "branch", source: "sova" } } as never) : {}), facts);
    return { tree: out?.trees[0], HEAD, out, landing };
  } finally {
    r.configureReadiness({ finishedAt: undefined, readyToLand: undefined, conflictSettles: undefined });
    servedReset();
  }
}

test("a conflict wholly in the files the target regenerates reads as settling itself where the queue serves the repo (§app.merge-queue/regenerate)", async () => {
  const asked: string[] = [];
  const settles = async (_dir: string, head: string) => (asked.push(head), true);
  const plain = await markedReading("regen-plain", { marked: false, status: { conflicts: 2 } });
  assert.equal(plain.tree?.reason, "Conflicts with master · 2 files");
  const settled = await markedReading("regen-settles", { marked: false, status: { conflicts: 2 }, conflictSettles: settles });
  assert.doesNotMatch(settled.tree?.reason ?? "", /Conflicts/);
  assert.equal(settled.tree?.conflicts, undefined);
  assert.deepEqual(asked, [settled.HEAD], "asked of the branch's head");
  // Unserved: no queue run will settle it, so the conflict stands.
  const unserved = await markedReading("regen-unserved", { marked: false, served: false, status: { conflicts: 2 }, conflictSettles: settles });
  assert.match(unserved.tree?.reason ?? "", /Conflicts with master/);
});

test("b1e: the merge queue's own chats (merge-thread, merge-reviewer) never own a branch: no Ready to land even marked; any other profile's does", async () => {
  for (const p of ["merge-thread", "merge-reviewer"]) assert.equal((await markedReading(`b1e-${p}`, { profile: p })).tree?.landing, undefined, p);
  const { tree, HEAD } = await markedReading("b1e-other", { profile: "release-captain" });
  assert.deepEqual(tree?.landing, { state: "ready", commit: HEAD }, "the control: an ordinary profile lands");
});

test("b2: one uncommitted file, marked: never Ready to land; the row names the file as the one reason", async () => {
  const { tree } = await markedReading("b2", { status: { dirty: true, dirtyCount: 1, dirtyFiles: ["NOTES.txt"] } });
  assert.equal(tree?.state, "ready", "the code state keeps its caveat");
  assert.equal(tree?.landing, undefined);
  assert.equal(tree?.notReady, "1 uncommitted file");
});

test("landingOf: only a marked branch whose own facts hold; drafts land with it once Sova's try says they would; the store keeps the chat's Can't per head", async () => {
  const { fileLandingStore, landingOf, landingReason } = await import("./ready-to-land");
  type DocsPreview = import("./ready-to-land").DocsPreview;
  const t = { readable: true, merged: false, dirty: false, ahead: 2, head: "d".repeat(40) };
  assert.equal(landingOf(t, {}, true)?.state, "ready", "marked, facts hold");
  assert.equal(landingOf(t, {}, false), undefined, "not marked");
  assert.equal(landingOf(t, { lastCheck: { at: 1, ok: false } }, true), undefined, "its own check failing");
  assert.equal(landingOf({ ...t, tempCommit: "WIP" }, {}, true), undefined, "a temporary commit");
  assert.equal(landingOf({ ...t, dirty: true, dirtyCount: 1 }, {}, true), undefined, "an uncommitted file");
  assert.equal(landingOf({ ...t, conflicts: 3 }, {}, true)?.state, "ready", "a conflict never blocks it");
  const docs = (preview: DocsPreview | "pending") => ({ drafts: ["a", "b"], preview });
  const fits: DocsPreview = { drafts: ["a", "b"], added: ["§x/new"], changed: ["§x/old"], problems: [] };
  assert.equal(landingOf(t, {}, true, docs("pending")), undefined, "not Ready to land until Sova has tried the drafts");
  assert.deepEqual(landingOf(t, {}, true, docs(fits)), { state: "ready", commit: t.head, drafts: ["a", "b"], docs: { drafts: 2, added: 1, changed: 1, names: ["§x/new", "§x/old"] } });
  const noNote = "§x/new (draft a): §x/new has no verification note from its chat";
  assert.deepEqual(landingOf(t, {}, true, docs({ ...fits, problems: [noNote] }), "the tools are missing"), { state: "specs", commit: t.head, drafts: ["a", "b"], specsWhy: "the tools are missing", docs: { drafts: 2, added: 1, changed: 1, names: ["§x/new", "§x/old"], problems: [noNote] } });
  assert.equal(landingReason(landingOf(t, {}, true, docs(fits))!, 3), "Ready to land · 3 commits ahead · docs: 1 new, 1 changed");
  const dir = mkdtempSync(join(tmpdir(), "rtl-asks-"));
  const store = fileLandingStore(() => join(dir, "ready-to-land.json"));
  store.asked("s1", "/wt/a", t.head, "rq_0123456789ab", "drafts");
  assert.equal(store.cantWhy("s1", "/wt/a", t.head), undefined, "asked, not answered");
  store.delivered("rq_0123456789ab", "parent");
  assert.equal(store.ask("rq_0123456789ab")?.to, "parent");
  store.answer("rq_0123456789ab", { kind: "cant", text: "the spec tools aren't installed here", at: 1 });
  store.answer("rq_0123456789ab", { kind: "fixed", text: "again", at: 2 });
  assert.equal(store.cantWhy("s1", "/wt/a", t.head), "the spec tools aren't installed here", "answered once; the first answer stands");
  assert.equal(store.cantWhy("s1", "/wt/a", "f".repeat(40)), undefined, "only at the head it was asked at");
  rmSync(dir, { recursive: true, force: true });
});

test("a marked branch whose drafts wouldn't land reads Landing specs, and its chat hears what doesn't fit once per commit", async () => {
  const { fileLandingStore } = await import("./ready-to-land");
  const lines = chain([worktrees([tracked()], "2026-10-23T10:00:00.000Z"), assistant([{ type: "text", text: "Done." }], "stop", "2026-10-23T10:05:00.000Z")]);
  const path = sessionFile(lines);
  const sent: string[] = [];
  const status: WorktreeStatus & { head?: string } = { path: "/wt/agents-row-dropdown", source: "session", exists: true, branch: "feat/agents-row-dropdown", base: "master", merged: "no", ahead: 1, behind: 0, dirty: false, head: "e".repeat(40) };
  let now = 1_000_000;
  const file = join(agentDir, "rtl-nudge.json");
  const landing = fileLandingStore(() => file);
  landing.setMark(SID, "/wt/agents-row-dropdown", { branch: "feat/agents-row-dropdown", commit: "e".repeat(40), at: 1 });
  r.configureReadiness({ insights: { treeStatus: async () => status }, git: fakeGit({}), asksUser: () => undefined, now: () => now, processStart: 0, landing, drafts: () => ["landing-offer"], draftsHash: () => undefined, docsPreview: () => ({ drafts: ["landing-offer"], added: [], changed: [], problems: ["§x/a (draft landing-offer): §x/a has no verification note from its chat"] }), nudge: async (_p, text) => void sent.push(text) });
  try {
    const row = summary(path);
    r.readinessOverlay(row);
    await r.readinessIdle();
    const tr = r.readinessReading(path);
    assert.ok(tr.known && tr.value?.trees[0]?.landing?.state === "specs");
    await new Promise((done) => setTimeout(done, 5)); // its request goes out after the reading, never holding it up
    assert.equal(sent.length, 1);
    assert.match(sent[0]!, /^\[merge-queue\] feat\/agents-row-dropdown is finished at eeeeeee, but its spec drafts wouldn't land with it: §x\/a \(draft landing-offer\): §x\/a has no verification note from its chat\. .*--note --write.*merge\.respond: Fixed \(drafts: true\), or Can't with why\. Once they fit, the user presses Land; nothing has been landed or approved yet\.$/);
    now += r.READINESS_TTL_MS + 1;
    r.readinessOverlay(row);
    await r.readinessIdle();
    assert.equal(sent.length, 1, "once per commit");
  } finally {
    r.configureReadiness({ docsPreview: undefined, draftsHash: undefined });
    servedReset();
  }
});

test("where the queue doesn't serve the repo, a marked branch reads Done and tells the summaries hook at its commit; unmarked, nothing (al_1 q5)", async () => {
  const done: { branch: string; commit: string }[] = [];
  const ready: string[] = [];
  const unmarked = await markedReading("unserved-unmarked", { marked: false, served: false, finishedAt: (t) => void done.push(t), readyToLand: (t) => void ready.push(t.commit) });
  assert.equal(unmarked.tree?.done, undefined);
  assert.equal(done.length, 0, "unmarked: nothing told");
  const marked = await markedReading("unserved-marked", { served: false, finishedAt: (t) => void done.push({ branch: t.branch, commit: t.commit }), readyToLand: (t) => void ready.push(t.commit) });
  assert.equal(marked.tree?.landing, undefined, "no landing offer where the queue doesn't serve it");
  assert.equal(marked.tree?.done, true);
  assert.equal(marked.out?.badge, "ready", "Done lights the badge");
  assert.deepEqual(ready, [], "the queue's hook is never told");
  assert.deepEqual(done, [{ branch: "feat/agents-row-dropdown", commit: marked.HEAD }]);
});

test("what of the branch's own keeps it: counted, its fixes named, never the chat's other work or a conflict; the after-Land note's words", async () => {
  const { branchBlockers, blockedNoteText } = await import("./ready-to-land");
  const t = { readable: true, merged: false, ahead: 1, head: "f".repeat(40), base: "master" };
  assert.equal(branchBlockers({ ...t, ahead: 0 }, {}), undefined, "nothing to land");
  assert.deepEqual(branchBlockers(t, {}), []);
  assert.deepEqual(branchBlockers({ ...t, dirty: true, dirtyCount: 1, dirtyFiles: ["notes/"] }, {})!.map((b) => b.text), ["1 uncommitted folder"]);
  assert.deepEqual(branchBlockers({ ...t, dirty: true, dirtyCount: 2, dirtyFiles: ["a.ts", "b.ts"], conflicts: 3, tempCommit: "WIP x" }, { lastCheck: { at: 1, ok: false } })!.map((b) => b.text), ["2 uncommitted files", 'a temporary commit ("WIP x")', "this chat's last check run failed"]);
  assert.deepEqual(branchBlockers({ ...t, conflicts: 3 }, {}), [], "a conflict alone blocks nothing");
  assert.deepEqual(branchBlockers(t, { lastCheck: { at: 1, ok: false, what: "test run", unplaced: true } })!.map((b) => b.text), ["this chat's last test run, which Sova couldn't place in a worktree, failed"]);
  const withConflict = blockedNoteText("feat/x", t.head, [{ kind: "temp", text: 'a temporary commit ("WIP x")', fix: "reword or squash the temporary commit" }], { base: "master", files: 3 });
  assert.match(withConflict, /It also conflicts with master in 3 files: don't resolve them yourself; once the user presses Land, the merge thread judges them\./);
  assert.doesNotMatch(withConflict, /Land It|card/);
});


test("treeFacts: a folder with no .git left reads as gone, one git can't read says so, a main checkout has no row", async () => {
  const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "tree-facts-"));
  const leftover = join(dir, "leftover");
  const linked = join(dir, "linked");
  const main = join(dir, "main");
  mkdirSync(leftover);
  mkdirSync(linked);
  writeFileSync(join(linked, ".git"), "gitdir: /nowhere\n");
  mkdirSync(join(main, ".git"), { recursive: true });
  const facts = (p: string) => ({ trees: [{ path: p, branch: "feat/x", base: "b", status: "active", session: SID, how: "created", at: 1 }], merges: [] }) as unknown as Parameters<typeof r.computeReadiness>[1];
  r.configureReadiness({ insights: { treeStatus: async () => null }, git: fakeGit({}), asksUser: () => undefined, now: () => 0, processStart: 0, gone: async () => "merged" });
  try {
    const s = summary(join(dir, "s.jsonl"));
    const gone = (await r.computeReadiness(s, facts(leftover)))?.trees[0];
    assert.deepEqual([gone?.state, gone?.reason], ["merged", "Landed · cleaned up"], "what a stopped delete leaves");
    const bad = (await r.computeReadiness(s, facts(linked)))?.trees[0];
    assert.equal(bad?.reason, "Git can't read this worktree");
    assert.equal(r.isMainCheckout(main), true);
    assert.equal(await r.computeReadiness(s, facts(main)), undefined, "a chat that attached master has no row");
    assert.equal(await r.computeBranches(s, facts(main)), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    servedReset();
  }
});

test("a grown session file: only the lines appended are scanned, and what they say counts", async () => {
  const lines = chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z"), user("hello", "2026-09-29T15:37:00.000Z"), assistant([{ type: "text", text: "Shall I merge?" }], "stop", "2026-09-29T15:38:00.000Z")]);
  const path = sessionFile(lines);
  const fs = await import("node:fs");
  const first = await r.readReadinessScan(path, fs.statSync(path).size, null);
  assert.ok(first.facts?.lastReply);
  const more = chain([user("no", "2026-09-29T15:39:00.000Z")]);
  (more[0] as { parentId: string | null }).parentId = (lines.at(-1) as { id: string }).id;
  writeFileSync(path, `${JSON.stringify(more[0])}\n`, { flag: "a" });
  const scanned = r.readinessScanWork.lines;
  const again = await r.readReadinessScan(path, fs.statSync(path).size, first.scan);
  assert.equal(r.readinessScanWork.lines - scanned, 1, "the one new line");
  assert.equal(again.facts?.lastReply, undefined, "and it is read");
  // Growing again carries on from the digest this read kept.
  const third = chain([assistant([{ type: "text", text: "Done." }], "stop", "2026-09-29T15:40:00.000Z")]);
  (third[0] as { parentId: string | null }).parentId = (more[0] as { id: string }).id;
  writeFileSync(path, `${JSON.stringify(third[0])}\n`, { flag: "a" });
  const before = r.readinessScanWork.lines;
  const last = await r.readReadinessScan(path, fs.statSync(path).size, again.scan);
  assert.equal(r.readinessScanWork.lines - before, 1);
  assert.equal(last.facts?.lastReply?.text, "Done.");
});

test("a rewrite in place that grows, line starts where they were: nothing old is carried", async () => {
  const lines = chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z"), user("hello", "2026-09-29T15:37:00.000Z")]);
  const path = sessionFile(lines);
  const fs = await import("node:fs");
  const first = await r.readReadinessScan(path, fs.statSync(path).size, null);
  assert.equal(first.facts?.trees[0]?.branch, "feat/agents-row-dropdown");
  const old = fs.readFileSync(path, "utf8");
  const ino = fs.statSync(path).ino;
  // Same length, so every line still starts where it did; a line follows, so the size grew.
  const fh = fs.openSync(path, "r+");
  fs.writeSync(fh, old.replace("feat/agents-row-dropdown", "feat/agents-row-otherwis"), 0);
  fs.writeSync(fh, `${JSON.stringify({ ...user("more", "2026-09-29T15:38:00.000Z"), id: "e-late", parentId: (lines.at(-1) as { id: string }).id })}\n`, Buffer.byteLength(old));
  fs.closeSync(fh);
  assert.equal(fs.statSync(path).ino, ino);
  const before = r.readinessScanWork.lines;
  const again = await r.readReadinessScan(path, fs.statSync(path).size, first.scan);
  assert.equal(again.facts?.trees[0]?.branch, "feat/agents-row-otherwis");
  assert.ok(r.readinessScanWork.lines - before > 1, "from the start");
});

test("the listing's refresh carries a growing file on, and a replacement (a new inode) never does", async () => {
  servedReset();
  const lines = chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z"), user("hello", "2026-09-29T15:37:00.000Z")]);
  const path = sessionFile(lines);
  const fs = await import("node:fs");
  r.configureReadiness({ insights: { treeStatus: async () => readyStatus() }, asksUser: () => undefined });
  try {
    r.readinessOverlay(summary(path));
    await r.readinessIdle();
    const more = chain([user("again", "2026-09-29T15:38:00.000Z")]);
    (more[0] as { parentId: string | null }).parentId = (lines.at(-1) as { id: string }).id;
    writeFileSync(path, `${JSON.stringify(more[0])}\n`, { flag: "a" });
    let before = r.readinessScanWork.lines;
    r.readinessOverlay(summary(path));
    await r.readinessIdle();
    assert.equal(r.readinessScanWork.lines - before, 1, "the appended line alone");
    const tmp = `${path}.new`;
    fs.writeFileSync(tmp, fs.readFileSync(path));
    fs.renameSync(tmp, path);
    before = r.readinessScanWork.lines;
    r.readinessOverlay(summary(path));
    await r.readinessIdle();
    assert.ok(r.readinessScanWork.lines - before > 1, "a new file is read whole");
  } finally { await r.readinessIdle(); servedReset(); }
});

test("served: one question per repository at a time and per 2 s; a new answer is seen after that; a failure isn't kept", async () => {
  let now = 1000, asked = 0, answer = true, fail = false;
  let release = () => {};
  let gate: Promise<void> = Promise.resolve();
  const served = r.servedReader(async (dir) => (dir.startsWith("/none") ? null : dir.split("/")[1]!), async () => {
    asked++;
    await gate;
    if (fail) throw new Error("no");
    return answer;
  }, () => now);
  gate = new Promise((go) => { release = go; });
  const both = Promise.all([served("/repo/a"), served("/repo/b"), served("/repo/c")]);
  await new Promise<void>((done) => queueMicrotask(done));
  release();
  assert.deepEqual(await both, [true, true, true]);
  assert.equal(asked, 1, "three trees of one repository, one question");
  await served("/other/a");
  assert.equal(asked, 2, "another repository asks for itself");
  assert.equal(await served("/none/x"), false);
  assert.equal(asked, 2, "no repository: nothing to ask");
  answer = false;
  now += r.SERVED_TTL_MS - 1;
  assert.equal(await served("/repo/a"), true, "within the bound");
  now += 1;
  assert.equal(await served("/repo/a"), false, "past it");
  fail = true;
  now += r.SERVED_TTL_MS;
  await assert.rejects(served("/repo/a"));
  fail = false;
  assert.equal(await served("/repo/a"), false, "the failure was not kept");
});

test("one listing's rows share their stats, the next doesn't inherit them", async () => {
  servedReset();
  const paths = [sessionFile(chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")])), sessionFile(chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z")]))];
  const seen: (Map<string, unknown> | undefined)[] = [];
  r.configureReadiness({ insights: { treeStatus: async () => readyStatus() }, asksUser: () => undefined, treeStamp: (_dir, together) => { seen.push(together); return "stamp"; } });
  try {
    const rows = paths.map((p) => summary(p));
    for (const row of rows) r.readinessOverlay(row);
    await r.readinessIdle();
    seen.length = 0;
    for (const row of rows) r.readinessOverlay(row);
    assert.equal(seen.length, 2);
    assert.ok(seen[0] && seen[0] === seen[1], "one listing, one map");
    await Promise.resolve();
    await Promise.resolve();
    r.readinessOverlay(rows[0]!);
    assert.notEqual(seen[2], seen[0], "the next listing starts fresh");
  } finally { await r.readinessIdle(); servedReset(); }
});

test("a failed check's output: what kind of run it was and what it names as failing, for the ready-to-land blocker", async () => {
  const { checkFailureOf } = await import("./ready-to-land");
  const runner = "…\nrun-tests (bun): 1137 files (unit), 13095 pass, 1 fail, 7 skip, 1 failing files, 58.6 s\n  FAIL server/merge-queue/attribute.test.ts\n";
  assert.deepEqual(checkFailureOf(runner), { what: "test run", failed: "1 failing file, server/merge-queue/attribute.test.ts" });
  const many = "run-tests (bun): 9 files (unit), 1 pass, 5 fail, 0 skip, 4 failing files, 3 s\n  FAIL a.test.ts\n  FAIL b.test.ts\n  FAIL c.test.ts\n  FAIL d.test.ts\n";
  assert.deepEqual(checkFailureOf(many), { what: "test run", failed: "4 failing files, a.test.ts, b.test.ts, c.test.ts, +1 more" });
  assert.deepEqual(checkFailureOf("ℹ tests 12\nℹ pass 10\nℹ fail 2\n"), { what: "test run", failed: "2 failing tests" });
  assert.deepEqual(checkFailureOf("src/a.ts(3,4): error TS2322: x\nsrc/a.ts(9,1): error TS2304: y\nsrc/b.ts(1,1): error TS2304: z\n"), { what: "typecheck", failed: "3 type errors, src/a.ts, src/b.ts" });
  assert.deepEqual(checkFailureOf("Error: something broke\n"), { what: "check run" });
});

test("a failed check run in the session file carries what it named into the readiness facts", async () => {
  const r = await import("./merge-readiness");
  const ids = new Set<string>();
  const call = JSON.stringify({ type: "message", id: "a1", parentId: null, timestamp: "2026-11-05T10:00:00.000Z", message: { role: "assistant", stopReason: "toolUse", content: [{ type: "toolCall", id: "call_1", name: "bash", arguments: { command: "pnpm test" } }] } });
  const result = JSON.stringify({ type: "message", id: "a2", parentId: "a1", timestamp: "2026-11-05T10:01:00.000Z", message: { role: "toolResult", toolCallId: "call_1", toolName: "bash", isError: true, content: [{ type: "text", text: "run-tests (bun): 3 files (unit), 9 pass, 1 fail, 0 skip, 1 failing files, 2 s\n  FAIL server/x.test.ts\n" }] } });
  const entries = [r.scanLine(call, ids), r.scanLine(result, ids)].filter((e): e is NonNullable<typeof e> => !!e);
  const facts = r.factsOf(entries);
  assert.deepEqual(facts.lastCheck, { at: Date.parse("2026-11-05T10:01:00.000Z"), ok: false, what: "test run", failed: "1 failing file, server/x.test.ts", kind: "test run" });
  assert.deepEqual(facts.checks, [facts.lastCheck], "kept as the newest of its kind");
});

test("a file untouched 30+ days keeps its answer but not its stored lines; grown, it is read from the start once and answers as a full read does", async () => {
  servedReset();
  const fs = await import("node:fs");
  const { OLD_SCAN_MS } = await import("./old-scans");
  const lines = chain([worktrees([tracked()], "2026-09-29T15:36:00.000Z"), assistant([{ type: "text", text: EDCD_REPLY }], "stop", "2026-09-29T19:44:00.000Z")]);
  const path = sessionFile(lines);
  const oldAt = (Date.now() - OLD_SCAN_MS - 60_000) / 1000;
  fs.utimesSync(path, oldAt, oldAt);
  // A recent file beside it, the same bytes: its stored lines stay.
  const recent = sessionFile(lines);
  r.configureReadiness({ insights: { treeStatus: async () => readyStatus() }, asksUser: () => undefined });
  const grow = (p: string, text: string) => {
    const more = chain([user(text, "2026-11-01T10:00:00.000Z")]);
    (more[0] as { parentId: string | null }).parentId = (lines.at(-1) as { id: string }).id;
    writeFileSync(p, `${JSON.stringify(more[0])}\n`, { flag: "a" });
  };
  const read = async (p: string, over: Partial<SessionSummary> = {}) => {
    r.readinessOverlay(summary(p, over));
    await r.readinessIdle();
    return r.readinessOverlay(summary(p, over));
  };
  try {
    const before = await read(path);
    assert.ok(before, "an answer to keep");
    await read(recent);
    r.releaseOldReadinessScans();
    // The row moved, the file didn't: the stored answer stands, with no line read.
    let work = r.readinessScanWork.lines;
    assert.deepEqual(await read(path, { title: "moved" }), before, "the same answer after the drop");
    assert.equal(r.readinessScanWork.lines - work, 0, "an unchanged file is not read");
    // Grown: read again from the start, equal to a never-dropped full read of the grown bytes.
    grow(path, "yes, merge");
    work = r.readinessScanWork.lines;
    const grown = await read(path);
    assert.ok(r.readinessScanWork.lines - work > 1, "from the start");
    const copy = sessionFile([]);
    fs.copyFileSync(path, copy);
    assert.deepEqual(grown, await read(copy), "a fresh full read of the grown file answers the same");
    // Written now, it is recent again: the next growth reads the new line alone.
    r.releaseOldReadinessScans();
    grow(path, "and again");
    work = r.readinessScanWork.lines;
    await read(path);
    assert.equal(r.readinessScanWork.lines - work, 1, "carried on");
    // The recent file kept its lines through the drop.
    grow(recent, "yes, merge");
    work = r.readinessScanWork.lines;
    await read(recent);
    assert.equal(r.readinessScanWork.lines - work, 1, "under 30 days: carried on from its stored lines");
  } finally { await r.readinessIdle(); servedReset(); }
});
