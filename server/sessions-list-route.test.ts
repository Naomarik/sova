// GET /api/sessions's first read and repeat reads (§app.decisions/list-rows, §app.session-list/listing-reuse):
// `scope=open` leaves the archive and workers' sessions out and counts the archive; `again=1` answers from the list the server holds, never a
// rebuild of every row, yet never from before a change a request made. In-process, in a throwaway agent dir.
import { dropScratchAgentDir, scratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { SessionSummary } from "../shared/protocol";

const sessionsDir = join(scratchAgentDir, "sessions", "--tmp-list-route--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(scratchAgentDir, "sessions", "live"), { recursive: true });

const { testApp } = await import("./mesh/app-test-fixtures");
const app = await testApp();
const { addWebSession } = await import("./web-sessions");
const { canonicalPath } = await import("./paths");
const { keptStats } = await import("./sessions-index");
const { ARCHIVED_COUNT_HEADER, ARCHIVED_GLANCE_HEADER } = await import("../src/lib/summary-diff");

after(() => dropScratchAgentDir());

/** A session last written an hour ago (past the just-written guard): its path. A web session, or a worker's own. */
function sessionFile(id: string, worker = false): string {
  const path = join(sessionsDir, `2026-10-17T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(path, `${[
    JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-10-17T00:00:00.000Z", cwd: "/tmp" }),
    ...(worker ? [JSON.stringify({ type: "custom", customType: "subagents-worker-session", id: "w0", parentId: null, timestamp: "2026-10-17T00:00:00.500Z", data: { v: 1 } })] : []),
    JSON.stringify({ type: "message", id: "m1", parentId: worker ? "w0" : null, timestamp: "2026-10-17T00:00:01.000Z", message: { role: "user", content: "hi" } }),
  ].join("\n")}\n`);
  if (!worker) addWebSession(id);
  const then = new Date(Date.now() - 3_600_000);
  utimesSync(path, then, then);
  return canonicalPath(path);
}
const get = async (q = ""): Promise<{ ids: string[]; held: string | null; glance?: string }> => {
  const res = await app.request(`/api/sessions${q}`);
  assert.equal(res.status, 200);
  const rows = (await res.json()) as SessionSummary[];
  const glance = res.headers.get(ARCHIVED_GLANCE_HEADER);
  return { ids: rows.map((r) => r.id).sort(), held: res.headers.get(ARCHIVED_COUNT_HEADER), ...(glance ? { glance } : {}) };
};
const archive = async (path: string, archived: boolean) => {
  const res = await app.request("/api/sessions/archive", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path, archived }) });
  assert.equal(res.status, 200, await res.text());
};
const afresh = () => keptStats.misses["afresh"] ?? 0;

const a = sessionFile("route-a");
sessionFile("route-b");
const c = sessionFile("route-c");
await archive(c, true);
sessionFile("route-w", true);

test("scope=open: every row but the archived ones and workers' sessions, and how many archived it left out; no scope: every row, no count", async () => {
  assert.deepEqual(await get(), { ids: ["route-a", "route-b", "route-c", "route-w"], held: null });
  // The archived chat is one held-back main thread, in a folder the open ones share: no folder of its own.
  assert.deepEqual(await get("?scope=open"), { ids: ["route-a", "route-b"], held: "1", glance: "1,0" });
});

test("again=1 builds no row afresh, a window's first read does; both show a change a request just made", async () => {
  await get();
  const before = afresh();
  // Each read follows a write, so no earlier build could be shared: only what the read asks for counts.
  await archive(a, true);
  assert.deepEqual(await get("?again=1&scope=open"), { ids: ["route-b"], held: "2", glance: "2,0" });
  await archive(a, false);
  assert.deepEqual(await get("?again=1"), { ids: ["route-a", "route-b", "route-c", "route-w"], held: null });
  assert.equal(afresh(), before, "repeat reads answer from the held list");
  await archive(a, true);
  assert.deepEqual(await get("?scope=open"), { ids: ["route-b"], held: "2", glance: "2,0" });
  assert.equal(afresh(), before + 1, "a window's first read is built afresh");
});

test("a request the page has given up on reads nothing: 204 at once, no build, and the next read is unaffected", async () => {
  const before = afresh();
  const gone = new AbortController();
  gone.abort();
  const res = await app.request("/api/sessions", { signal: gone.signal });
  assert.equal(res.status, 204);
  assert.equal(await res.text(), "");
  assert.equal(afresh(), before, "no row was built for a request nobody waits for");
  assert.deepEqual(await get(), { ids: ["route-a", "route-b", "route-c", "route-w"], held: null });
  assert.equal(afresh(), before + 1, "the next window's first read builds as always");
});
