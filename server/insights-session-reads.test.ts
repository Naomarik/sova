// Run: pnpm test -- server/insights-session-reads.test.ts. Two tabs asking for one session's insight at
// once do the work once; the next ask after it settles builds again. Uses a throwaway
// PI_CODING_AGENT_DIR; ~/.pi is never touched.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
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

/** A session with one user turn and a team, enough for the insight to read its file and its mailbox root. */
function session(id: string): string {
  const path = canonicalPath(join(sessionsDir, `2026-12-01T10-00-00-000Z_${id}.jsonl`));
  writeFileSync(path, jsonl(
    { type: "session", version: 3, id, timestamp: iso(0), cwd: "/tmp/insight-reads-test" },
    { type: "message", id: "e1", parentId: null, timestamp: iso(0), message: { role: "user", content: [{ type: "text", text: "hi" }] } },
  ));
  return path;
}

test("two calls at once share one build; the next call after it settles builds again", async () => {
  const path = session("shared");
  const before = sessionInsightsBuilt();
  const [a, b] = await Promise.all([getSessionInsight(path), getSessionInsight(path)]);
  assert.equal(sessionInsightsBuilt() - before, 1, "the work once");
  assert.equal(a, b, "the same answer object");
  assert.deepEqual(a, b);
  assert.ok(Array.isArray(a.teams));
  await getSessionInsight(path);
  assert.equal(sessionInsightsBuilt() - before, 2, "the next ask is a new build");
});

test("different sessions never share a build", async () => {
  const one = session("one");
  const two = session("two");
  const before = sessionInsightsBuilt();
  const [a, b] = await Promise.all([getSessionInsight(one), getSessionInsight(two)]);
  assert.equal(sessionInsightsBuilt() - before, 2);
  assert.notEqual(a, b);
});
