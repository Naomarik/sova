// al_2 (§chat.worktrees/ready-to-land): Ready to land is the chat's explicit done mark plus the branch's own facts, read
// per branch. Driven through the published reading and the mark route's own function (merge-readiness.ts markBranch),
// with git and the tree status as seams. Unit tier: no process runs here.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-mark-readiness-"));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths

import type { SessionSummary, WorktreeReadiness, WorktreeStatus } from "../shared/protocol";
import type { GitResult } from "./worktrees";
const r = await import("./merge-readiness");
const { fileLandingStore, tellsToLand } = await import("./ready-to-land");

const SID = "01a0eeee-e385-72b1-a202-737eb23ceb53";
const A = "/wt/mark-a";
const B = "/wt/mark-b";
const HEAD = "a".repeat(40);
const OLD = "0".repeat(40);
let n = 0;
const id = () => `m${String(++n).padStart(7, "0")}`;

type Line = Record<string, unknown>;
const tracked = (path: string, branch: string, session = SID) => ({ path, branch, base: "b0", baseBranch: "master", status: "active", session, how: "created", at: 1 });
const worktrees = (trees = [tracked(A, "feat/a"), tracked(B, "feat/b")]): Line => ({ type: "custom", customType: "worktrees", data: { version: 1, trees }, timestamp: "2026-11-01T10:00:00.000Z" });
const reply = (text: string, at = "2026-11-01T10:30:00.000Z"): Line => ({ type: "message", timestamp: at, message: { role: "assistant", content: [{ type: "text", text }], stopReason: "stop" } });
/** A check run: the bash call, then its result (failing when `fail`). */
const run = (command: string, fail: boolean, at: string): Line[] => {
  const call = `c${++n}`;
  return [
    { type: "message", timestamp: at, message: { role: "assistant", content: [{ type: "toolCall", id: call, name: "bash", arguments: { command } }], stopReason: "toolUse" } },
    { type: "message", timestamp: at, message: { role: "toolResult", toolCallId: call, toolName: "bash", isError: fail, content: [{ type: "text", text: fail ? "1 failing file\n  FAIL server/x.test.ts" : "ℹ pass 9\nℹ fail 0" }] } },
  ];
};
function sessionFile(lines: Line[], cwd = "/home/u/main"): string {
  const dir = mkdtempSync(join(tmpdir(), "sova-mark-s-"));
  const path = join(dir, `2026-11-01T10-00-00-000Z_${SID}.jsonl`);
  let parent: string | null = null;
  const chained = lines.map((l) => {
    const e = { ...l, id: id(), parentId: parent };
    parent = e.id;
    return e;
  });
  writeFileSync(path, `${[{ type: "session", version: 3, id: SID, timestamp: "2026-11-01T10:00:00.000Z", cwd }, ...chained].map((l) => JSON.stringify(l)).join("\n")}\n`);
  return path;
}
const summary = (path: string, over: Partial<SessionSummary> = {}): SessionSummary => ({ id: SID, path, cwd: "/home/u/main", title: "t", createdAt: "", lastActiveAt: "2026-11-01T10:30:00.000Z", model: null, live: null, busy: false, origin: "web", archived: false, ...over });
const clean = (path: string, head = HEAD, over: Partial<WorktreeStatus> = {}): WorktreeStatus & { head?: string } => ({ path, source: "session", exists: true, branch: path === A ? "feat/a" : "feat/b", base: "master", merged: "no", ahead: 2, behind: 0, dirty: false, head, ...over });

interface Rig {
  status: Record<string, WorktreeStatus & { head?: string }>;
  served: boolean;
  /** Real-work commits past a mark (null: not on the head's history). */
  realWork: number | null;
  /** What `git status --porcelain` lists, for the mark route. */
  porcelain: string;
  sent: { text: string; kind?: string }[];
}
function rig(over: Partial<Rig> = {}) {
  const st: Rig = { status: { [A]: clean(A), [B]: clean(B) }, served: true, realWork: 0, porcelain: "", sent: [], ...over };
  const file = join(agentDir, `rtl-mark-${++n}.json`);
  const store = fileLandingStore(() => file);
  const git = async (args: readonly string[], o?: { cwd?: string }): Promise<GitResult> => {
    const cwd = o?.cwd ?? "";
    const head = st.status[cwd]?.head ?? "";
    const k = args.join(" ");
    if (k === "rev-parse HEAD") return { code: 0, stdout: `${head}\n`, stderr: "" };
    if (k.startsWith("symbolic-ref")) return { code: 0, stdout: `${st.status[cwd]?.branch ?? ""}\n`, stderr: "" };
    if (k === "status --porcelain") return { code: 0, stdout: st.porcelain, stderr: "" };
    if (k.startsWith("cat-file")) return { code: st.realWork === null ? 1 : 0, stdout: "", stderr: "" };
    if (k.startsWith("merge-base --is-ancestor")) return { code: st.realWork === null ? 1 : 0, stdout: "", stderr: "" };
    return { code: 1, stdout: "", stderr: "" };
  };
  let now = 9_000_000 + n * 100_000;
  r.configureReadiness({
    insights: { treeStatus: async (p: string) => st.status[p] ?? null },
    git,
    asksUser: () => undefined,
    now: () => now,
    processStart: 0,
    landing: store,
    drafts: () => undefined,
    nudge: async (_p, text, info) => void st.sent.push({ text, ...(info?.kind ? { kind: info.kind } : {}) }),
    served: async () => st.served,
    realWorkSince: async () => st.realWork,
    treeStamp: () => null,
    commitAt: async () => null,
    passedAfter: async () => false,
  });
  const read = async (path: string, over: Partial<SessionSummary> = {}): Promise<Record<string, WorktreeReadiness>> => {
    now += r.READINESS_TTL_MS + 1;
    r.readinessOverlay(summary(path, over));
    await r.readinessIdle();
    for (let i = 0; i < 20; i++) await new Promise((done) => setTimeout(done, 1));
    const v = r.readinessReading(path);
    assert.ok(v.known);
    return Object.fromEntries((v.value?.trees ?? []).map((t) => [t.path, t]));
  };
  const mark = (path: string, tree: string, action: "done" | "undone" = "done", over: Partial<SessionSummary> = {}, unchecked?: string) =>
    r.markBranch(summary(path, over), { action, path: tree, branch: tree === A ? "feat/a" : "feat/b", commit: st.status[tree]?.head ?? HEAD, ...(unchecked ? { unchecked } : {}) });
  return { st, store, read, mark };
}
const done = () => r.resetReadiness();

test("unmarked, the clean branch reads Not marked done, whatever Decisions or the model say; marked at its head, Ready to land; the mark is shown apart, with its not checked line", async () => {
  const k = rig();
  try {
    const path = sessionFile([worktrees(), reply("Finished and committed.")]);
    const before = await k.read(path);
    assert.equal(before[A]?.landing, undefined);
    assert.equal(before[A]?.notReady, "its chat hasn't marked it done");
    assert.match(before[A]?.reason ?? "", /^Not marked done · /);
    const answer = await k.mark(path, A, "done", {}, "didn't run the browser tests");
    assert.equal(answer.status, 200);
    assert.equal(answer.body.ok && answer.body.state, "ready");
    assert.match(answer.body.ok ? answer.body.text : "", /^Marked feat\/a at aaaaaaa done\. It reads Ready to land/);
    const after = await k.read(path);
    assert.deepEqual(after[A]?.landing, { state: "ready", commit: HEAD });
    assert.deepEqual(after[A]?.mark, { commit: HEAD, at: after[A]!.mark!.at, unchecked: "didn't run the browser tests" });
    assert.equal(after[A]?.notReady, undefined);
    assert.equal(after[B]?.landing, undefined, "the other branch keeps its own reading");
  } finally {
    done();
  }
});

test("a mark at an older commit: carried across catch-up merges only (no real work since); a real-work commit or a rewrite takes it back", async () => {
  for (const [realWork, carried] of [[0, true], [1, false], [null, false]] as const) {
    const k = rig({ realWork });
    try {
      const path = sessionFile([worktrees(), reply("Done.")]);
      k.store.setMark(SID, A, { branch: "feat/a", commit: OLD, at: 1 });
      const t = (await k.read(path))[A];
      assert.equal(t?.landing?.state, carried ? "ready" : undefined, `real work ${realWork}`);
      assert.equal(t?.mark?.carried, carried ? true : undefined);
      assert.equal(k.store.mark(SID, A) !== undefined, carried, carried ? "kept" : "taken back");
    } finally {
      done();
    }
  }
});

test("the chat takes it back: undone clears the mark, and an unmarked branch's undone changes nothing", async () => {
  const k = rig();
  try {
    const path = sessionFile([worktrees(), reply("Done.")]);
    await k.mark(path, A);
    const back = await k.mark(path, A, "undone");
    assert.equal(back.body.ok && back.body.state, "cleared");
    assert.equal(k.store.mark(SID, A), undefined);
    assert.equal((await k.read(path))[A]?.landing, undefined);
    const again = await k.mark(path, A, "undone");
    assert.match(again.body.ok ? again.body.text : "", /had no done mark; nothing changed/);
  } finally {
    done();
  }
});

test("the mark is refused, nothing kept: uncommitted files, nothing to land, a moved head, not the owner, a worker", async () => {
  const k = rig();
  try {
    const path = sessionFile([worktrees(), reply("Done.")]);
    k.st.porcelain = " M a.ts\n";
    const dirty = await k.mark(path, A);
    assert.equal(dirty.status, 409);
    assert.match(dirty.body.ok ? "" : dirty.body.error, /1 uncommitted file.*Nothing was marked\.$/);
    k.st.porcelain = "";
    k.st.status[A] = clean(A, HEAD, { ahead: 0 });
    const empty = await k.mark(path, A);
    assert.equal(empty.status, 409);
    assert.match(empty.body.ok ? "" : empty.body.error, /no commits of its own.*nothing to land/);
    k.st.status[A] = clean(A);
    const moved = await r.markBranch(summary(path), { action: "done", path: A, branch: "feat/a", commit: OLD });
    assert.equal(moved.status, 409);
    const other = sessionFile([worktrees([tracked(A, "feat/a", "someone-else")]), reply("Done.")]);
    assert.equal((await k.mark(other, A)).status, 403, "a tree another chat owns");
    assert.equal((await k.mark(path, A, "done", { workerSession: true } as Partial<SessionSummary>)).status, 403, "a worker owns no branch");
    assert.equal(k.store.mark(SID, A), undefined, "nothing kept by any refusal");
  } finally {
    done();
  }
});

test("the chat's other work never blocks a marked branch: open questions, a running turn and workers read as a quiet note", async () => {
  const k = rig();
  try {
    const path = sessionFile([worktrees(), reply("Done.")]);
    k.store.setMark(SID, A, { branch: "feat/a", commit: HEAD, at: 1 });
    const busy = { busy: true, align: { openQuestions: 4 }, workers: { working: 2 } } as unknown as Partial<SessionSummary>;
    const t = (await k.read(path, busy))[A];
    assert.equal(t?.landing?.state, "ready");
    assert.deepEqual(t?.chat, { openQuestions: 4, running: true, workers: 2 });
    assert.equal(t?.state, "ready", "never In progress · working now, nor Blocked");
  } finally {
    done();
  }
});

test("check runs per branch: a failure in tree B never blocks A; a pass in B never clears A; a run Sova can't place blocks every branch", async () => {
  const k = rig();
  try {
    k.store.setMark(SID, A, { branch: "feat/a", commit: HEAD, at: 1 });
    k.store.setMark(SID, B, { branch: "feat/b", commit: HEAD, at: 1 });
    const failB = sessionFile([worktrees(), ...run(`cd ${B} && pnpm test`, true, "2026-11-01T10:10:00.000Z"), reply("Done.")]);
    const one = await k.read(failB);
    assert.equal(one[A]?.landing?.state, "ready", "B's failure isn't A's");
    assert.equal(one[B]?.landing, undefined);
    assert.match(one[B]?.notReady ?? "", /last test run.*failed/);
    const failAPassB = sessionFile([worktrees(), ...run(`cd ${A} && pnpm test`, true, "2026-11-01T10:10:00.000Z"), ...run(`cd ${B} && pnpm test`, false, "2026-11-01T10:20:00.000Z"), reply("Done.")]);
    const two = await k.read(failAPassB);
    assert.equal(two[A]?.landing, undefined, "a newer pass in B doesn't clear A");
    assert.equal(two[B]?.landing?.state, "ready");
    const unplaced = sessionFile([worktrees(), ...run("pnpm test", true, "2026-11-01T10:10:00.000Z"), reply("Done.")]);
    const three = await k.read(unplaced);
    for (const p of [A, B]) {
      assert.equal(three[p]?.landing, undefined, `${p}: an unplaced run blocks it`);
      assert.equal(three[p]?.lastCheck?.unplaced, true);
    }
    const replaced = sessionFile([worktrees(), ...run("pnpm test", true, "2026-11-01T10:10:00.000Z"), ...run(`cd ${A} && pnpm test`, false, "2026-11-01T10:20:00.000Z"), reply("Done.")]);
    const four = await k.read(replaced);
    assert.equal(four[A]?.landing?.state, "ready", "a newer placed run of its kind replaces the unplaced one for that tree");
    assert.equal(four[B]?.landing, undefined, "and only for that tree");
    const passUnplaced = sessionFile([worktrees(), ...run(`cd ${A} && pnpm test`, true, "2026-11-01T10:10:00.000Z"), ...run("pnpm test", false, "2026-11-01T10:20:00.000Z"), reply("Done.")]);
    const five = await k.read(passUnplaced);
    assert.equal(five[A]?.landing, undefined, "a newer passing run Sova couldn't place clears nothing: A stays blocked");
    assert.match(five[A]?.notReady ?? "", /last test run.*failed/);
    assert.equal(five[B]?.landing?.state, "ready", "and blocks nothing either");
  } finally {
    done();
  }
});

test("where a run ran: a leading cd places it, the chat's folder otherwise; any other move can't be placed", () => {
  assert.equal(r.checkFolderOf("pnpm test"), undefined);
  assert.equal(r.checkFolderOf(`cd ${A} && pnpm test 2>&1 | tail -5`), A);
  for (const cmd of ["pnpm -C ../b test", "pnpm --dir ../b test", "(cd ../b && pnpm test)", `cd ${A} && pnpm test; cd ${B} && pnpm build`, "cd $WT && pnpm test", "export X=1 && cd ../b && pnpm test"]) assert.equal(r.checkFolderOf(cmd), null, cmd);
  assert.equal(r.placeOfCheck(undefined, `${A}/server`, [A, B]), A, "the chat's folder inside a tree");
  assert.equal(r.placeOfCheck("../mark-b", A, [A, B]), B, "relative to the chat's folder");
  assert.equal(r.placeOfCheck(undefined, "/home/u/main", [A, B]), null, "the main checkout is no tree: unplaced");
});

test("queue off or no queue: the same mark reads Done, with no Land; flipping the switch re-reads what it shows, nothing re-marked", async () => {
  const k = rig({ served: false });
  try {
    const path = sessionFile([worktrees(), reply("Done.")]);
    const answer = await k.mark(path, A);
    assert.equal(answer.body.ok && answer.body.state, "done");
    const off = (await k.read(path))[A];
    assert.equal(off?.done, true);
    assert.equal(off?.landing, undefined, "no Land");
    assert.match(off?.reason ?? "", /^Done · /);
    k.st.served = true;
    r.rereadRepo("/nowhere"); // the switch's own re-read (forgets the served answers)
    const on = (await k.read(path))[A];
    assert.equal(on?.landing?.state, "ready");
    assert.equal(on?.done, undefined);
    assert.equal(k.store.mark(SID, A)?.commit, HEAD, "the same mark");
  } finally {
    done();
  }
});

test("a reply telling the user to land a branch it hasn't marked: one reminder per head commit; a marked branch, or a reply that doesn't say so, none", async () => {
  assert.equal(tellsToLand('You can press **Land** or type "land it" here.'), true);
  assert.equal(tellsToLand("feat/a isn't ready to land yet: 2 tests fail."), false);
  const k = rig();
  try {
    const path = sessionFile([worktrees([tracked(A, "feat/a")]), reply('Finished. Press Land, or type "land it" here.')]);
    await k.read(path);
    await k.read(path);
    assert.equal(k.st.sent.length, 1, "once per head commit");
    assert.match(k.st.sent[0]!.text, /^\[merge-queue\] Your reply tells the user they can land feat\/a, but you haven't marked it done at aaaaaaa/);
    k.st.status[A] = clean(A, "c".repeat(40));
    await k.read(path);
    assert.equal(k.st.sent.length, 2, "a new head is a new moment");
    k.store.setMark(SID, A, { branch: "feat/a", commit: "c".repeat(40), at: 1 });
    k.st.status[A] = clean(A, "c".repeat(40));
    await k.read(path);
    assert.equal(k.st.sent.length, 2, "marked: nothing to remind");
  } finally {
    done();
  }
});

test("two unmarked branches and a reply that names neither: no reminder (it can't tell which)", async () => {
  const k = rig();
  try {
    const path = sessionFile([worktrees(), reply("All done; press Land when you like.")]);
    await k.read(path);
    assert.deepEqual(k.st.sent, []);
  } finally {
    done();
  }
});

test("marked, and a check fails later at the same head: the row says why, and no request reaches the chat before a Land", async () => {
  const k = rig();
  try {
    k.store.setMark(SID, A, { branch: "feat/a", commit: HEAD, at: 1 });
    const path = sessionFile([worktrees([tracked(A, "feat/a")]), ...run(`cd ${A} && pnpm test`, true, "2026-11-01T10:10:00.000Z"), reply("Done.")]);
    const t = (await k.read(path))[A];
    assert.equal(t?.landing, undefined);
    assert.match(t?.notReady ?? "", /test run/);
    assert.equal(t?.mark?.commit, HEAD, "the mark stands");
    assert.deepEqual(k.st.sent, []);
    // A temporary commit on a branch whose mark went straight into the store (no answer ever sent): still nothing sent.
    k.st.status[A] = clean(A, HEAD, { subjects: ["temp: probe"] } as never);
    const temp = (await k.read(path))[A];
    assert.match(temp?.notReady ?? "", /temporary commit/);
    assert.deepEqual(k.st.sent, [], "no blocked request before a Land, whatever blocks it");
  } finally {
    done();
  }
});
