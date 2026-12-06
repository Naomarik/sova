// GET /api/sessions's first read and repeat reads (§app.decisions/list-rows, §app.session-list/listing-reuse):
// `scope=open` leaves the archive out and counts it; `again=1` answers from the list the server holds, never a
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
const { ARCHIVED_COUNT_HEADER } = await import("../src/lib/summary-diff");

after(() => dropScratchAgentDir());

/** A web session last written an hour ago (past the just-written guard): its path. */
function sessionFile(id: string): string {
  const path = join(sessionsDir, `2026-10-17T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(path, `${[
    JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-10-17T00:00:00.000Z", cwd: "/tmp" }),
    JSON.stringify({ type: "message", id: "m1", parentId: null, timestamp: "2026-10-17T00:00:01.000Z", message: { role: "user", content: "hi" } }),
  ].join("\n")}\n`);
  addWebSession(id);
  const then = new Date(Date.now() - 3_600_000);
  utimesSync(path, then, then);
  return canonicalPath(path);
}
const get = async (q = ""): Promise<{ ids: string[]; held: string | null }> => {
  const res = await app.request(`/api/sessions${q}`);
  assert.equal(res.status, 200);
  const rows = (await res.json()) as SessionSummary[];
  return { ids: rows.map((r) => r.id).sort(), held: res.headers.get(ARCHIVED_COUNT_HEADER) };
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

test("scope=open: every row but the archived ones, and how many it left out; no scope: every row, no count", async () => {
  assert.deepEqual(await get(), { ids: ["route-a", "route-b", "route-c"], held: null });
  assert.deepEqual(await get("?scope=open"), { ids: ["route-a", "route-b"], held: "1" });
});

test("again=1 builds no row afresh, a window's first read does; both show a change a request just made", async () => {
  await get();
  const before = afresh();
  // Each read follows a write, so no earlier build could be shared: only what the read asks for counts.
  await archive(a, true);
  assert.deepEqual(await get("?again=1&scope=open"), { ids: ["route-b"], held: "2" });
  await archive(a, false);
  assert.deepEqual(await get("?again=1"), { ids: ["route-a", "route-b", "route-c"], held: null });
  assert.equal(afresh(), before, "repeat reads answer from the held list");
  await archive(a, true);
  assert.deepEqual(await get("?scope=open"), { ids: ["route-b"], held: "2" });
  assert.equal(afresh(), before + 1, "a window's first read is built afresh");
});
