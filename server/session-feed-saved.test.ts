// Run: pnpm test server/session-feed-saved.test.ts
// After a start (§app.decisions/list-rows, §app.session-list/saved-listing "Rows at once"): with a saved copy loaded
// and the check's build held open, three rows sockets and a window's first read (`saved=1`) are all answered at once
// from the saved list, at one version under a new epoch, with one build between them (the shared check). When the
// check lands each socket gets one `rows` frame holding only the chat that changed while the server was down, then
// a `rows_check`; a read that didn't ask for saved rows waited for the check and is at its version.
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { SessionFeedMessage, SessionSummary } from "../shared/protocol";

const agentDir = mkdtempSync(join(tmpdir(), "sova-feed-saved-"));
process.env.PI_CODING_AGENT_DIR = agentDir;
const sessionsDir = join(agentDir, "sessions", "--tmp-feed-saved--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
after(() => rmSync(agentDir, { recursive: true, force: true }));

const idx = await import("./sessions-index");
const { listPhases, listSessionsAfresh, listSessionsTracked, listStamps, listStats, restartListForTest, saveSummariesNow, savedListing, startSavedListing, trackSessionFiles } = idx;
const { configureSessionFeed } = await import("./session-feed");
const { canonicalPath } = await import("./paths");
const { LIST_SAVED_HEADER, LIST_VERSION_HEADER } = await import("../src/lib/summary-diff");
const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });

let n = 0;
function session(name: string): { id: string; path: string } {
  const id = `01234567-89ab-7cde-8f01-${String(++n).padStart(12, "0")}`;
  const path = canonicalPath(join(sessionsDir, `2026-10-02T00-00-${String(n).padStart(2, "0")}-000Z_${id}.jsonl`));
  const header = { type: "session", version: 3, id, timestamp: "2026-10-02T00:00:00.000Z", cwd: "/tmp" };
  const said = { type: "message", id: `m${n}`, parentId: null, message: { role: "user", content: `hello from ${name}` } };
  writeFileSync(path, `${JSON.stringify(header)}\n${JSON.stringify(said)}\n`);
  return { id, path };
}

async function until(what: string, ok: () => boolean, ms = 1_000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

test("the saved list answers joins and a saved read at once; one shared check sends only what changed", async () => {
  const a = session("a");
  const b = session("b");
  session("c");
  // The server's life before the restart: the copy saved.
  await startSavedListing();
  await listSessionsAfresh();
  saveSummariesNow();
  // While it is down, b gets a reply.
  appendFileSync(b.path, `${JSON.stringify({ type: "message", id: "r1", parentId: null, message: { role: "assistant", content: [{ type: "text", text: "done" }], stopReason: "stop" } })}\n`);

  restartListForTest();
  await startSavedListing();
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  listPhases.openRead = () => held;
  try {
    const feed = configureSessionFeed({
      list: (opts) => listSessionsTracked(opts),
      stamps: listStamps,
      saved: savedListing,
      debounceMs: 0,
      minGapMs: 0,
      intervalMs: 1_000_000,
      watch: () => trackSessionFiles().stop,
    });
    const builds = listStats.builds;
    const started = Date.now();
    const sockets = [0, 1, 2].map(() => {
      const sent: SessionFeedMessage[] = [];
      const leave = feed.add((m) => sent.push(m), { rows: true });
      return { sent, leave };
    });
    const res = await app.request("/api/sessions?saved=1&scope=open");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get(LIST_SAVED_HEADER), "1");
    const body = (await res.json()) as SessionSummary[];
    assert.equal(body.length, 3);
    const at = res.headers.get(LIST_VERSION_HEADER);
    assert.ok(at, "the saved answer names its version");
    for (const s of sockets) await until("rows_hello", () => s.sent.some((m) => m.type === "rows_hello"));
    assert.ok(Date.now() - started < 1_000, `answered in ${Date.now() - started} ms`);
    for (const s of sockets) {
      const hello = s.sent.find((m) => m.type === "rows_hello") as Extract<SessionFeedMessage, { type: "rows_hello" }>;
      assert.equal(`${hello.epoch}:${hello.version}`, at, "the sockets and the read follow one base");
    }
    // A read that didn't ask for saved rows waits for the check.
    let plainDone = false;
    const plain = Promise.resolve(app.request("/api/sessions")).then((r) => {
      plainDone = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(plainDone, false, "an ordinary read waits for the check");
    assert.equal(listStats.builds - builds, 1, "one build in all while the check is held: the check");
    assert.equal(feed.checks, 1);

    release();
    const plainRes = await plain;
    await feed.idle();
    assert.equal(plainRes.headers.get(LIST_SAVED_HEADER), null);
    const [epoch, version] = at!.split(":");
    for (const s of sockets) {
      const after = s.sent.slice(s.sent.findIndex((m) => m.type === "rows_hello") + 1).filter((m) => m.type === "rows" || m.type === "rows_check" || m.type === "list_changed");
      assert.deepEqual(after.map((m) => m.type), ["rows", "rows_check"], JSON.stringify(after.map((m) => m.type)));
      const rows = after[0] as Extract<SessionFeedMessage, { type: "rows" }>;
      assert.equal(rows.epoch, epoch);
      assert.equal(rows.from, Number(version));
      assert.deepEqual(rows.upsert.map((r) => r.id), [b.id], "only the chat that changed while down");
      assert.deepEqual(rows.remove, []);
      const check = after[1] as Extract<SessionFeedMessage, { type: "rows_check" }>;
      assert.equal(check.version, rows.to);
    }
    assert.equal(plainRes.headers.get(LIST_VERSION_HEADER), `${epoch}:${Number(version) + 1}`, "the ordinary read is at the check's version");
    assert.ok(listStats.builds - builds <= 2, `${listStats.builds - builds} builds`);
    // The start window is over: a saved read is an ordinary one now.
    const later = await app.request("/api/sessions?saved=1");
    assert.equal(later.headers.get(LIST_SAVED_HEADER), null);
    assert.ok(((await later.json()) as SessionSummary[]).some((r) => r.id === a.id));
    for (const s of sockets) s.leave();
  } finally {
    listPhases.openRead = undefined;
    release();
  }
});
