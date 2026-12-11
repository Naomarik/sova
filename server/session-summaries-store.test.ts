// Run: pnpm test server/session-summaries-store.test.ts
// The saved copy's ratchet (§app.session-list/saved-listing "When the copy can't be used as is"): a copy saved by a
// Sova whose rows read differently must never be trusted, so SUMMARY_VERSION (server/session-summaries-store.ts) must
// move whenever the same session file bytes give another saved record. The records of a fixed set of session files
// (the reader's synthetic fixtures and a generated large session, fixed mtimes) are held in
// session-summaries.snapshot.json with the version they were made under:
// - records changed, version not raised → fails: raise SUMMARY_VERSION;
// - version raised (or records changed and raised) → fails until the snapshot is regenerated:
//   SOVA_SUMMARY_SNAPSHOT_UPDATE=1 pnpm test server/session-summaries-store.test.ts
// and a regenerated snapshot is refused while the version stands where the old snapshot had it.
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-summary-ratchet-"));
process.env.PI_CODING_AGENT_DIR = agentDir;
const sessionsDir = join(agentDir, "sessions", "--fixtures--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
after(() => rmSync(agentDir, { recursive: true, force: true }));

const { listSessionsAfresh, saveSummariesNow, startSavedListing } = await import("./sessions-index");
const { readinessIdle } = await import("./merge-readiness");
const { SUMMARY_VERSION, summariesPath } = await import("./session-summaries-store");
const { largeSessionText } = await import("./harness/pi/golden/fixtures/large");
const { canonicalPath } = await import("./paths");

const SNAPSHOT = new URL("./session-summaries.snapshot.json", import.meta.url);
const FIXTURES = new URL("./harness/pi/golden/fixtures/synthetic/", import.meta.url);
const MTIME = new Date("2026-11-01T12:00:00.000Z");

/** Every fixture's saved record, its paths as `<dir>/<name>`. */
async function records(): Promise<Record<string, unknown>> {
  const names = readdirSync(FIXTURES).filter((f) => f.endsWith(".jsonl")).sort();
  for (const name of names) copyFileSync(new URL(name, FIXTURES), join(sessionsDir, name));
  writeFileSync(join(sessionsDir, "large.jsonl"), largeSessionText());
  for (const name of readdirSync(sessionsDir)) utimesSync(join(sessionsDir, name), MTIME, MTIME);
  await startSavedListing();
  await listSessionsAfresh();
  // Merge readiness reads each listed file in the background: its readings are in the copy once it is done.
  await readinessIdle();
  assert.equal(saveSummariesNow(), true);
  const dir = canonicalPath(sessionsDir);
  const saved = JSON.parse(readFileSync(summariesPath(), "utf8")) as { files: Record<string, unknown> };
  const out: Record<string, unknown> = {};
  for (const [path, rec] of Object.entries(saved.files).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const text = JSON.stringify(rec).split(dir).join("<dir>");
    const r = JSON.parse(text) as { e: { summary: { createdAt: string } }; r?: { file: string } };
    // Merge readiness's stamp holds the file's device, inode and ctime: this copy's, never the same twice.
    if (r.r) r.r.file = "<stamp>";
    // A header without a timestamp is dated by the file's birth, which no fixture fixes.
    const header = JSON.parse(readFileSync(path, "utf8").split("\n")[0] ?? "{}") as { timestamp?: unknown };
    if (typeof header.timestamp !== "string") r.e.summary.createdAt = "<birthtime>";
    out[path.split(dir).join("<dir>")] = r;
  }
  return out;
}

test("the same session files give the same saved records, or SUMMARY_VERSION moves", async () => {
  const now = await records();
  assert.ok(Object.keys(now).length >= 10, `only ${Object.keys(now).length} fixtures listed`);
  let frozen: { summaryVersion: number; records: Record<string, unknown> } | null = null;
  try {
    frozen = JSON.parse(readFileSync(SNAPSHOT, "utf8"));
  } catch {
    // no snapshot yet: only an update run makes one
  }
  const same = frozen !== null && JSON.stringify(frozen.records) === JSON.stringify(now);
  if (process.env.SOVA_SUMMARY_SNAPSHOT_UPDATE === "1") {
    assert.ok(
      frozen === null || same || SUMMARY_VERSION !== frozen.summaryVersion,
      `The saved records changed, but SUMMARY_VERSION is still ${SUMMARY_VERSION}: raise the summary version in server/session-summaries-store.ts first, so no copy saved by the old code is trusted.`,
    );
    writeFileSync(SNAPSHOT, `${JSON.stringify({ summaryVersion: SUMMARY_VERSION, records: now }, null, 1)}\n`);
    return;
  }
  assert.ok(frozen, "No server/session-summaries.snapshot.json: run SOVA_SUMMARY_SNAPSHOT_UPDATE=1 pnpm test server/session-summaries-store.test.ts");
  if (!same && SUMMARY_VERSION === frozen.summaryVersion)
    assert.fail(
      `The same session files now give other saved records (server/session-summaries.snapshot.json): raise the summary version (SUMMARY_VERSION in server/session-summaries-store.ts), then regenerate the snapshot with SOVA_SUMMARY_SNAPSHOT_UPDATE=1 pnpm test server/session-summaries-store.test.ts.`,
    );
  assert.equal(SUMMARY_VERSION, frozen.summaryVersion, "SUMMARY_VERSION moved: regenerate the snapshot with SOVA_SUMMARY_SNAPSHOT_UPDATE=1 pnpm test server/session-summaries-store.test.ts");
  assert.ok(same);
});
