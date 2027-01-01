// The chat's done mark end to end (§chat.worktrees/ready-to-land, §chat.worktrees/tool): POST /api/worktrees/mark through
// the full app with a chat's own caller key, git reading a scratch repository, then the worktree's readiness read
// back through the API (GET /api/sessions, as the rows read it). Only the served rule is stood in: no merge queue
// is set up here, so the repo is declared served.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const agentDir = realpathSync(mkdtempSync(join(tmpdir(), "sova-mark-int-")));
process.env.PI_CODING_AGENT_DIR = agentDir;
const sessionsDir = join(agentDir, "sessions", "--mark--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
after(() => rmSync(agentDir, { recursive: true, force: true }));

const { testApp } = await import("./mesh/app-test-fixtures");
const app = await testApp();
const { callerKeys } = await import("./caller-keys");
const r = await import("./merge-readiness");
import type { SessionSummary, WorktreeReadiness } from "../shared/protocol";

const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const main = join(agentDir, "work", "repo");
const wt = join(agentDir, "work", "wt-mark");
mkdirSync(main, { recursive: true });
git(main, "init", "-q", "-b", "master");
writeFileSync(join(main, "a.txt"), "a\n");
git(main, "add", ".");
git(main, "commit", "-q", "-m", "init");
const base = git(main, "rev-parse", "HEAD");
git(main, "worktree", "add", "-q", "-b", "feat/mark", wt);
writeFileSync(join(wt, "b.txt"), "b\n");
git(wt, "add", ".");
git(wt, "commit", "-q", "-m", "the work");
const head = git(wt, "rev-parse", "HEAD");

/** A chat that created the worktree, last written an hour ago. */
const SID = "01a0eeee-e385-72b1-a202-0000000000aa";
const path = join(sessionsDir, `2026-11-01T10-00-00-000Z_${SID}.jsonl`);
writeFileSync(
  path,
  `${[
    { type: "session", version: 3, id: SID, timestamp: "2026-11-01T10:00:00.000Z", cwd: wt },
    { type: "message", id: "u1", parentId: null, timestamp: "2026-11-01T10:00:01.000Z", message: { role: "user", content: "build it" } },
    { type: "custom", customType: "worktrees", id: "w1", parentId: "u1", timestamp: "2026-11-01T10:00:02.000Z", data: { version: 1, trees: [{ path: wt, branch: "feat/mark", base, baseBranch: "master", status: "active", session: SID, how: "created", at: 1 }] } },
    { type: "message", id: "a1", parentId: "w1", timestamp: "2026-11-01T10:00:03.000Z", message: { role: "assistant", content: [{ type: "text", text: "Committed." }], provider: "t", model: "t", stopReason: "stop", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } } },
  ].map((l) => JSON.stringify(l)).join("\n")}\n`,
);

r.configureReadiness({ served: async () => true });
callerKeys.setLiveness(() => true);
const ownKey = callerKeys.issue(SID, "unit-mark-own");
const otherKey = callerKeys.issue("01a0eeee-e385-72b1-a202-0000000000bb", "unit-mark-other");

const mark = async (key: string, action: "done" | "undone" | "official", unchecked?: string) => {
  const res = await app.request("/api/worktrees/mark", { method: "POST", headers: { "content-type": "application/json", "x-sova-caller": key }, body: JSON.stringify({ action, path: wt, branch: "feat/mark", commit: head, ...(unchecked ? { unchecked } : {}) }) });
  return { status: res.status, body: (await res.json()) as { ok: boolean; state?: string; text?: string; error?: string } };
};
/** The worktree's readiness as the session list publishes it, once it reads `want`. */
const treeUntil = async (want: (t: WorktreeReadiness | undefined) => boolean, what: string): Promise<WorktreeReadiness | undefined> => {
  let last: WorktreeReadiness | undefined;
  for (let i = 0; i < 100; i++) {
    const list = (await (await app.request("/api/sessions")).json()) as SessionSummary[];
    last = list.find((s) => s.id === SID)?.readiness?.trees.find((t) => t.branch === "feat/mark");
    if (want(last)) return last;
    await r.readinessIdle();
    await new Promise((done) => setTimeout(done, 50));
  }
  assert.fail(`${what}: ${JSON.stringify(last)}`);
};

test("its own chat marks the branch done: Ready to land, read back through the API; undone: Not marked done; another chat's key: refused, nothing changed", async () => {
  const before = await treeUntil((t) => !!t, "the first reading");
  assert.equal(before?.landing, undefined);
  assert.equal(before?.notReady, "its chat hasn't marked it done");

  const other = await mark(otherKey, "done");
  assert.equal(other.status, 403, JSON.stringify(other.body));
  assert.match(other.body.error ?? "", /Nothing was marked\.$/);
  const noKey = await app.request("/api/worktrees/mark", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "done", path: wt, branch: "feat/mark", commit: head }) });
  assert.equal(noKey.status, 403, "no chat key: refused");

  const done = await mark(ownKey, "done", "didn't run the browser tests");
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.state, "ready");
  const ready = await treeUntil((t) => t?.landing?.state === "ready", "Ready to land after the mark");
  assert.equal(ready?.landing?.commit, head);
  assert.equal(ready?.mark?.commit, head);
  assert.equal(ready?.mark?.unchecked, "didn't run the browser tests");
  assert.match(ready?.reason ?? "", /^Ready to land/);

  const otherUndo = await mark(otherKey, "undone");
  assert.equal(otherUndo.status, 403, "another chat can't take it back either");
  assert.equal((await treeUntil((t) => !!t, "still marked"))?.landing?.state, "ready");

  const undone = await mark(ownKey, "undone");
  assert.equal(undone.status, 200);
  assert.equal(undone.body.state, "cleared");
  const back = await treeUntil((t) => !!t && !t.landing, "Not marked done after undone");
  assert.equal(back?.mark, undefined);
  assert.match(back?.reason ?? "", /^Not marked done/);
});

test("before a merge into another branch: the route says whether the branch's drafts may be official there, and marks nothing", async () => {
  const may = await mark(ownKey, "official");
  assert.deepEqual([may.status, may.body.state], [200, "official"]);
  const other = await mark(otherKey, "official");
  assert.deepEqual([other.status, /doesn't know this chat/.test(other.body.error ?? "")], [403, true]);
  const read = r.readinessReading(path);
  assert.equal(read.known && read.value?.trees[0]?.mark, undefined);
});
