// Run: pnpm test -- server/insights-session-reads.test.ts. Two tabs asking for one session's insight at
// once do the work once; the next ask after it settles builds again. Uses a throwaway
// PI_CODING_AGENT_DIR; ~/.pi is never touched.
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-insight-reads-test-")));
const agentDir = join(root, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths
const sessionsDir = join(agentDir, "sessions", "--tmp-insight-reads-test--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });

const { getSessionInsight, sessionInsightsBuilt } = await import("./insights");
const { canonicalPath } = await import("./paths");

after(() => rmSync(root, { recursive: true, force: true }));

const jsonl = (...lines: unknown[]) => lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
const T0 = Date.parse("2026-12-01T10:00:00.000Z");
const iso = (min: number) => new Date(T0 + min * 60_000).toISOString();

/** A team creation on the branch: its members land in the insight's teams. */
const teamLine = (id: string, parentId: string | null, at: number) => ({
  type: "custom",
  id,
  parentId,
  timestamp: iso(1),
  customType: "subagents-team-v1",
  data: { version: 1, op: "create", team: { id: "team_01", name: "crew", objective: "ship", createdAt: at }, members: [{ workerId: "ag_01", role: "lead", backend: "pi", ownedPaths: [], groupId: "run_01", addedAt: at }] },
});

/** A session with one user turn, enough for the insight to read its file and its mailbox root. */
function session(id: string): string {
  const path = canonicalPath(join(sessionsDir, `2026-12-01T10-00-00-000Z_${id}.jsonl`));
  writeFileSync(path, jsonl(
    { type: "session", version: 3, id, timestamp: iso(0), cwd: "/tmp/insight-reads-test" },
    { type: "message", id: "e1", parentId: null, timestamp: iso(0), message: { role: "user", content: [{ type: "text", text: "hi" }] } },
  ));
  return path;
}

test("N asks during a build share one more build, never two at once; the next ask builds again", async () => {
  const path = session("shared");
  const before = sessionInsightsBuilt();
  const answers = await Promise.all(Array.from({ length: 5 }, () => getSessionInsight(path)));
  assert.equal(sessionInsightsBuilt() - before, 2, "the running build and the one the asks shared after it");
  assert.notEqual(answers[0], answers[1], "the first caller got the running build");
  assert.ok(answers.slice(2).every((a) => a === answers[1]), "the callers who came during it share the next build's one answer");
  assert.ok(Array.isArray(answers[0]!.teams));
  await getSessionInsight(path);
  assert.equal(sessionInsightsBuilt() - before, 3, "the next ask after it settles builds again");
});

test("an ask made during a build waits for the next build, which sees a change made meanwhile", async () => {
  const path = session("changed");
  const before = sessionInsightsBuilt();
  const first = getSessionInsight(path);
  const second = getSessionInsight(path); // waits for the build after the running one
  appendFileSync(path, jsonl(teamLine("t1", "e1", T0)));
  assert.equal((await second).teams.length, 1, "the next build reads the appended team");
  await first;
  assert.equal(sessionInsightsBuilt() - before, 2);
});

test("different sessions never share a build", async () => {
  const one = session("one");
  const two = session("two");
  const before = sessionInsightsBuilt();
  const [a, b] = await Promise.all([getSessionInsight(one), getSessionInsight(two)]);
  assert.equal(sessionInsightsBuilt() - before, 2);
  assert.notEqual(a, b);
});
