// Archive indexes the chat for search, then compresses it, before it answers; what it couldn't do the background pass
// does (§app.session-list/archive-compression "At the Archive click", "On its own"). Unarchive and Delete take the
// index away. POST /api/sessions/archive in-process, in a throwaway agent dir and homes root.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { gzipSync } from "node:zlib";
import { join } from "node:path";
import { after, afterEach, describe, test } from "node:test";

const scratch = mkdtempSync(join(tmpdir(), "sova-at-archive-"));
const agentDir = join(scratch, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.SOVA_CHAT_HOMES = join(scratch, "homes");
const sessionsDir = join(agentDir, "sessions", "--tmp-at-archive--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });

const { testApp } = await import("../mesh/app-test-fixtures");
const app = await testApp();
const { addWebSession } = await import("../web-sessions");
const { canonicalPath } = await import("../paths");
const { cleanupSessions, listSessionsAfresh } = await import("../sessions-index");
const { ensureChatHome } = await import("../chat-homes/root");
const { trackViewer } = await import("../seen");
const { stateRoot } = await import("../state-root");
const { compressedChats } = await import("./store");
const { compressAtArchiveForTests, passWork } = await import("./auto");
const { indexDir, indexState, indexedIds } = await import("../search-index/index");
const { decodeIndex } = await import("../search-index/format");
const { retireChat, liveRetireDeps } = await import("../merge-queue/retire");
const { compressChat, CompressChangedError } = await import("./compress");
const { isArchived } = await import("../archived-sessions");
const { resetHomeRecordsForTest } = await import("../chat-homes/records");
const { recentForeignWriteAgeSec } = await import("../write-guard");
const { promptSession } = await import("../session-prompt");
const { ARCHIVED_REFUSAL } = await import("../archived-sessions");
const { readsDir, sweepReads } = await import("./read");
const { dropIndex } = await import("../search-index/index");
const { archivePassNow, orphanIndexes, startArchiveCompression } = await import("./start");

after(() => rmSync(scratch, { recursive: true, force: true }));
afterEach(() => compressAtArchiveForTests(true));

const WORD = "zanzibarquokka";
let n = 0;
const line = (o: unknown) => JSON.stringify(o);
function conversation(id: string, words: string): string {
  return `${[
    line({ type: "session", version: 3, id, timestamp: "2026-10-17T00:00:00.000Z", cwd: "/tmp" }),
    line({ type: "message", id: "m1", parentId: null, timestamp: "2026-10-17T00:00:01.000Z", message: { role: "user", content: `chat ${words}`, timestamp: 0 } }),
    line({ type: "message", id: "m2", parentId: "m1", timestamp: "2026-10-17T00:00:02.000Z", message: { role: "assistant", content: [{ type: "text", text: `re ${words}` }], provider: "anthropic", model: "m", api: "anthropic-messages", stopReason: "stop", timestamp: 0 } }),
  ].join("\n")}\n`;
}
const nextId = () => `019a0000-0000-7000-8000-${String(++n).padStart(12, "0")}`;
/** An older chat (no home), its file written just now. */
function olderChat({ web = true }: { web?: boolean } = {}): { id: string; path: string } {
  const id = nextId();
  const path = join(sessionsDir, `2026-10-17T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(path, conversation(id, WORD));
  if (web) addWebSession(id);
  return { id, path: canonicalPath(path) };
}
/** A chat with a home, written just now. */
function homedChat(): { id: string; path: string; home: string } {
  const id = nextId();
  const home = ensureChatHome(id);
  mkdirSync(join(home, "sessions"), { recursive: true });
  const path = canonicalPath(join(home, "sessions", `2026-10-17T00-00-00-000Z_${id}.jsonl`));
  writeFileSync(path, conversation(id, WORD));
  addWebSession(id);
  return { id, path, home };
}
async function post(url: string, body: unknown): Promise<[number, Record<string, any>]> {
  const res = await app.request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return [res.status, (await res.json()) as Record<string, any>];
}
/** Every word any index file on disk holds (a file that isn't a whole index counts as holding everything). */
function wordsOnDisk(): Set<string> | "unreadable" {
  const out = new Set<string>();
  if (!existsSync(indexDir())) return out;
  for (const f of readdirSync(indexDir())) {
    const idx = f.endsWith(".idx") ? decodeIndex(readFileSync(join(indexDir(), f))) : null;
    if (!idx) return "unreadable";
    for (const t of idx.tokens) out.add(t);
  }
  return out;
}
const onDisk = (word: string): boolean => {
  const w = wordsOnDisk();
  return w === "unreadable" || w.has(word);
};

describe("Archive indexes, then compresses, before it answers", () => {
  test("an older chat written a moment ago and open in a window: compressed and indexed by the time Archive answers", async () => {
    const c = olderChat();
    trackViewer(c.id, 1);
    try {
      const [s, r] = await post("/api/sessions/archive", { path: c.path, archived: true });
      assert.equal(s, 200, JSON.stringify(r));
      assert.equal(r.notCompressed, undefined, JSON.stringify(r));
    } finally {
      trackViewer(c.id, -1);
    }
    assert.ok(!existsSync(c.path) && existsSync(`${c.path}.gz`), "compressed where it was");
    const e = compressedChats()[c.id];
    assert.equal(e?.kind, "files");
    assert.ok(indexedIds().includes(c.id));
    assert.equal(indexState(c.id, c.path), "fresh", "its index matches what compressing recorded");
  });

  test("a chat with a home: its whole home compressed, its index made first", async () => {
    const c = homedChat();
    const [s, r] = await post("/api/sessions/archive", { path: c.path, archived: true });
    assert.equal(s, 200, JSON.stringify(r));
    assert.equal(r.notCompressed, undefined, JSON.stringify(r));
    assert.equal(existsSync(c.home), false);
    assert.equal(compressedChats()[c.id]?.kind, "home");
    assert.equal(indexState(c.id, c.path), "fresh");
  });

  test("a chat archived by the merge queue's retire (not the click) is indexed and compressed the same way", async () => {
    const c = olderChat();
    assert.equal(await retireChat(c.path, await liveRetireDeps()), "archived");
    assert.ok(indexedIds().includes(c.id), "the retire path's archive indexed it");
    assert.ok(compressedChats()[c.id], "and compressed it");
  });

  test("written and archived at once but still busy (a helper written just now): archived, said so, and the next pass takes it", async () => {
    const c = homedChat();
    const helper = join(c.home, "sessions", `2026-10-17T00-00-01-000Z_${nextId()}.jsonl`);
    writeFileSync(helper, "{}\n");
    const [s, r] = await post("/api/sessions/archive", { path: c.path, archived: true });
    assert.equal(s, 200, JSON.stringify(r));
    assert.equal(r.archived, true);
    assert.equal(r.notCompressed, true, "the answer says it isn't compressed yet");
    assert.ok(existsSync(c.home), "the home is as it was");
    assert.ok(indexedIds().includes(c.id), "indexed all the same");
    const rows = await listSessionsAfresh();
    const work = passWork(rows, indexState);
    assert.deepEqual(work.filter((w) => w.id === c.id).map((w) => w.work), ["compress"], "queued for the background pass, never left");
    const soon = await cleanupSessions({ mode: "paths", paths: [c.path], dryRun: false, action: "compress", by: "auto", at: "retry" });
    assert.deepEqual([soon.compressedIds, soon.skipped.recent], [[], 1], "the pass waits until the file settled");
    // Ten minutes on: nothing was written since.
    const old = new Date(Date.now() - 10 * 60_000);
    utimesSync(helper, old, old);
    utimesSync(c.path, old, old);
    const again = await cleanupSessions({ mode: "paths", paths: [c.path], dryRun: false, action: "compress", by: "auto", at: "retry" });
    assert.deepEqual(again.compressedIds, [c.id], JSON.stringify(again));
    assert.equal(indexState(c.id, c.path), "fresh");
  });

  test("an index that can't be made: archived, not compressed, said so", async () => {
    const c = olderChat();
    mkdirSync(indexDir(), { recursive: true, mode: 0o700 });
    chmodSync(indexDir(), 0o500);
    try {
      const [s, r] = await post("/api/sessions/archive", { path: c.path, archived: true });
      assert.equal(s, 200, JSON.stringify(r));
      assert.equal(r.notCompressed, true);
      assert.ok(existsSync(c.path) && !existsSync(`${c.path}.gz`), "left as it was");
    } finally {
      chmodSync(indexDir(), 0o700);
    }
    const work = passWork(await listSessionsAfresh(), indexState);
    assert.deepEqual(work.filter((w) => w.id === c.id).map((w) => w.work), ["compress"]);
  });

  test("a script's message to a chat Archive compressed is refused as archived, never as not found", async () => {
    const c = olderChat();
    await post("/api/sessions/archive", { path: c.path, archived: true });
    assert.ok(compressedChats()[c.id]);
    assert.deepEqual(await promptSession(c.path, "hello from a tour"), { ok: false, status: 409, error: ARCHIVED_REFUSAL });
  });

  test("no switch: an Off an older Sova stored in Settings is ignored, Archive compresses all the same", async () => {
    // Written as an older Sova left it, on disk (a write through today's settings would drop the key).
    const file = join(stateRoot(), "settings.json");
    writeFileSync(file, JSON.stringify({ version: 1, storage: { autoCompress: false } }));
    assert.equal(JSON.parse(readFileSync(file, "utf8")).storage.autoCompress, false);
    const c = olderChat();
    const [s, r] = await post("/api/sessions/archive", { path: c.path, archived: true });
    assert.equal(s, 200, JSON.stringify(r));
    assert.equal(r.notCompressed, undefined);
    assert.ok(!existsSync(c.path) && existsSync(`${c.path}.gz`), "compressed");
    assert.equal(indexState(c.id, c.path), "fresh");
  });
});

// The composer's last save goes out as it closes, which is after Archive answered: the chat is compressed by then. A
// draft lives in Sova's draft store, never in the chat's files, so it is kept as for any archived chat
// (§app.session-list/compressed-view-only "Its draft still saves"), and Unarchive brings it back. Both kinds: an older chat's files
// are compressed where they are; a homed chat's whole home goes, with the image its draft holds.
describe("the composer's last save after Archive compressed the chat", () => {
  const put = async (path: string, text: string, attachments: unknown[] = []) =>
    app.request("/api/sessions/draft", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path, text, attachments }) });
  const draftOf = async (path: string) => {
    const res = await app.request(`/api/sessions/draft?path=${encodeURIComponent(path)}`);
    assert.equal(res.status, 200, await res.clone().text());
    return (await res.json()) as { text: string | null; attachments: { path: string }[] };
  };
  for (const kind of ["older", "homed"] as const) {
    test(`${kind}: saved, read while compressed, and in the draft after Unarchive; nothing of the chat is written`, async () => {
      const c: { id: string; path: string; home?: string } = kind === "older" ? olderChat() : homedChat();
      // A homed chat's image is in its home: archived inside the compressed home with it.
      let image: { path: string; name: string } | null = null;
      if (kind === "homed") {
        const dir = join(c.home!, "chat", "attachments");
        mkdirSync(dir, { recursive: true });
        image = { path: join(dir, "sova-shot.png"), name: "shot.png" };
        writeFileSync(image.path, "png bytes");
      }
      assert.equal((await put(c.path, "typed before", image ? [image] : [])).status, 200);
      const [s, r] = await post("/api/sessions/archive", { path: c.path, archived: true });
      assert.equal(s, 200, JSON.stringify(r));
      assert.ok(compressedChats()[c.id], "compressed at Archive");
      const typed = `typed just before archiving ${kind}`;
      const saved = await put(c.path, typed, image ? [image] : []);
      assert.equal(saved.status, 200, await saved.text());
      assert.ok(compressedChats()[c.id], "still compressed");
      assert.equal(existsSync(c.path), false, "its conversation not back in place");
      if (c.home) assert.equal(existsSync(c.home), false, "its home not back");
      assert.equal((await draftOf(c.path)).text, typed, "read while compressed");
      sweepReads(Date.now(), 0); // that read's private copy (view.test.ts): gone, as the pass below counts none
      const [u, ur] = await post("/api/sessions/archive", { path: c.path, archived: false });
      assert.equal(u, 200, JSON.stringify(ur));
      const back = await draftOf(c.path);
      assert.equal(back.text, typed, "the draft after Unarchive");
      assert.deepEqual(back.attachments.map((a) => a.path), image ? [image.path] : [], "its image kept");
    });
  }

  test("only the draft store: an image for its draft, written into the chat's files, is still refused as archived", async () => {
    const c = homedChat();
    await post("/api/sessions/archive", { path: c.path, archived: true });
    assert.ok(compressedChats()[c.id]);
    const up = await app.request(`/api/upload?draft=${encodeURIComponent(c.path)}`, { method: "POST", headers: { "Content-Type": "image/png" }, body: new Uint8Array([137, 80, 78, 71]) });
    assert.equal(up.status, 409);
    assert.equal(existsSync(c.home), false);
  });
});

describe("Unarchive and Delete take the index away", () => {
  test("Undo of an Archive: the compressed chat is unpacked, active again, and none of its words stays in any index", async () => {
    assert.equal(onDisk(c0Word()), false, "the word is new");
    const c = olderChatSaying(c0Word());
    await post("/api/sessions/archive", { path: c.path, archived: true });
    assert.ok(compressedChats()[c.id] && indexedIds().includes(c.id));
    assert.equal(onDisk(c0Word()), true, "archived: its words are in its index (so the check below can see them)");
    const [s, r] = await post("/api/sessions/archive", { path: c.path, archived: false });
    assert.equal(s, 200, JSON.stringify(r));
    assert.ok(existsSync(c.path) && !existsSync(`${c.path}.gz`), "unpacked");
    assert.equal(indexedIds().includes(c.id), false);
    assert.equal(onDisk(c0Word()), false);
  });

  test("Undo of an Archive that compressed a chat with a home: it stays unarchived once its records are read again, and opens at once", async () => {
    const c = homedChat();
    await post("/api/sessions/archive", { path: c.path, archived: true });
    assert.equal(compressedChats()[c.id]?.kind, "home");
    assert.equal(isArchived(c.id), true, "a compressed chat reads as archived");
    const [s, r] = await post("/api/sessions/archive", { path: c.path, archived: false });
    assert.equal(s, 200, JSON.stringify(r));
    resetHomeRecordsForTest(); // the homes' records read again from disk, as the homes log makes happen
    assert.equal(isArchived(c.id), false, "its home's own record of the mark was cleared too");
    assert.equal(recentForeignWriteAgeSec(c.path), null, "its unpacked conversation is Sova's own write: no 'modified by a process we can't identify'");
  });

  test("Delete of a compressed chat and of a plain archived one: their indexes go", async () => {
    const packed = olderChat();
    await post("/api/sessions/archive", { path: packed.path, archived: true });
    compressAtArchiveForTests(false);
    const plain = olderChat();
    await post("/api/sessions/archive", { path: plain.path, archived: true });
    const old = new Date(Date.now() - 10 * 60_000);
    utimesSync(plain.path, old, old);
    assert.ok(indexedIds().includes(packed.id) && indexedIds().includes(plain.id));
    const [s, r] = await post("/api/sessions/cleanup", { mode: "paths", paths: [packed.path, plain.path] });
    assert.equal(s, 200, JSON.stringify(r));
    assert.equal(r.deletedCount, 2, JSON.stringify(r));
    assert.equal(indexedIds().includes(packed.id), false);
    assert.equal(indexedIds().includes(plain.id), false);
  });
});

describe("one compress per chat at a time, never under a change", () => {
  const plainArchived = async (home = false) => {
    compressAtArchiveForTests(false);
    const c = home ? homedChat() : olderChat();
    await post("/api/sessions/archive", { path: c.path, archived: true });
    compressAtArchiveForTests(true);
    const old = new Date(Date.now() - 10 * 60_000);
    utimesSync(c.path, old, old);
    return c;
  };
  const compress = (path: string) => cleanupSessions({ mode: "paths", paths: [path], dryRun: false, action: "compress", by: "auto", at: "retry" });

  test("two compresses of one chat at once (the click and the pass, two tabs): one compresses it, the other is busy; it reads back whole", async () => {
    for (const home of [false, true]) {
      const c = await plainArchived(home);
      const [a, b] = await Promise.all([compress(c.path), compress(c.path)]);
      assert.deepEqual([...a.compressedIds!, ...b.compressedIds!], [c.id], JSON.stringify([a, b]));
      assert.equal(a.skipped.busy + b.skipped.busy, 1);
      const [s, r] = await post("/api/sessions/archive", { path: c.path, archived: false });
      assert.equal(s, 200, JSON.stringify(r));
      assert.match(readFileSync(c.path, "utf8"), new RegExp(WORD), "unpacked whole");
    }
  });

  test("an Unarchive while it is being compressed waits for it, then unpacks it: the chat is active and whole", async () => {
    const c = await plainArchived(true);
    const running = compress(c.path);
    const [s, r] = await post("/api/sessions/archive", { path: c.path, archived: false });
    await running;
    assert.equal(s, 200, JSON.stringify(r));
    assert.equal(r.archived, false);
    assert.ok(existsSync(c.path) && !compressedChats()[c.id], "unpacked (or never compressed: its compress saw the Unarchive)");
    assert.match(readFileSync(c.path, "utf8"), new RegExp(WORD));
    assert.equal(isArchived(c.id), false);
  });

  test("a chat unarchived or written after its compressed copy was made isn't compressed: its originals stay, nothing is recorded", async () => {
    for (const home of [false, true]) {
      const c = await plainArchived(home);
      const row = (await listSessionsAfresh()).find((x) => x.path === c.path)!;
      await assert.rejects(compressChat(row, [], "auto", () => false), CompressChangedError);
      assert.ok(existsSync(c.path), "the conversation is where it was");
      assert.equal(compressedChats()[c.id], undefined);
      assert.ok(!existsSync(`${c.path}.gz`) && !existsSync(join(process.env.SOVA_CHAT_HOMES!, `${c.id}.tar.gz`)), "no compressed copy left");
      const r = await compress(c.path);
      assert.deepEqual(r.compressedIds, [c.id], "and compressed once nothing changes");
    }
  });
});

test("a file of the home written while it was being compressed (a helper's, an attachment) keeps the home as it is", async () => {
  compressAtArchiveForTests(false);
  const c = homedChat();
  await post("/api/sessions/archive", { path: c.path, archived: true });
  compressAtArchiveForTests(true);
  const row = (await listSessionsAfresh()).find((x) => x.path === c.path)!;
  const late = join(c.home, "chat", "written-meanwhile.json");
  // Written after the tar was made, before the home goes: the conversation itself unchanged.
  const writeMeanwhile = () => {
    writeFileSync(late, "{}\n");
    return true;
  };
  await assert.rejects(compressChat(row, [], "auto", writeMeanwhile), CompressChangedError);
  assert.ok(existsSync(late) && existsSync(c.path), "the home is whole, the late file in it");
  assert.equal(compressedChats()[c.id], undefined);
  assert.equal(existsSync(join(process.env.SOVA_CHAT_HOMES!, `${c.id}.tar.gz`)), false);
});

describe("the background pass: the one-time catch-up and the retry path", () => {
  test("indexes chats compressed before the update by reading each once (checked, nothing unpacked), compresses archived ones that aren't, skips and names a damaged one", async () => {
    // Compressed before the update: compressed with no index.
    const before = async (c: { id: string; path: string }) => {
      const row = (await listSessionsAfresh()).find((r) => r.path === c.path)!;
      await compressChat({ ...row, archived: true }, [], "auto");
      dropIndex(c.id);
    };
    compressAtArchiveForTests(false);
    const old = new Date(Date.now() - 10 * 60_000);
    const older = olderChat();
    const homed = homedChat();
    const damaged = olderChat();
    const waiting = olderChat();
    const orphan = olderChat();
    // In the Archive only because a terminal started it: never indexed, never compressed.
    const terminal = olderChat({ web: false });
    utimesSync(terminal.path, old, old);
    for (const c of [older, homed, damaged, waiting, orphan]) await post("/api/sessions/archive", { path: c.path, archived: true });
    // Gone some way that didn't drop its index (by hand, a crash).
    assert.ok(indexedIds().includes(orphan.id));
    rmSync(orphan.path);
    for (const c of [older, homed, damaged]) await before(c);
    const gz = compressedChats()[damaged.id]!.files![0]!.gz;
    writeFileSync(gz, gzipSync(Buffer.from("not what was compressed\n")));
    utimesSync(waiting.path, old, old);
    compressAtArchiveForTests(true);
    assert.deepEqual([older, homed, damaged].map((c) => indexState(c.id, c.path)), ["absent", "absent", "absent"]);

    await listSessionsAfresh(); // the pass reads the last listing's rows, as a window keeps them current
    const lines: string[] = [];
    const log = console.log;
    console.log = (...a: unknown[]) => void lines.push(a.join(" "));
    const stop = startArchiveCompression({ SOVA_ARCHIVE_COMPRESS_FIRST_MS: String(3_600_000) });
    try {
      await archivePassNow();
    } finally {
      stop();
      console.log = log;
    }
    assert.equal(indexState(older.id, older.path), "fresh", "an older chat's .gz read once");
    assert.equal(indexState(homed.id, homed.path), "fresh", "a home's archive read once");
    assert.ok(compressedChats()[waiting.id], "an archived chat not compressed yet is compressed");
    assert.equal(indexState(waiting.id, waiting.path), "fresh");
    assert.equal(indexState(damaged.id, damaged.path), "absent", "one that doesn't read back as recorded is skipped");
    assert.ok(lines.some((l) => l.includes(damaged.id)), `named in the server log: ${lines.join(" | ")}`);
    assert.ok(!existsSync(readsDir()) || readdirSync(readsDir()).length === 0, "nothing was unpacked to read them");
    assert.equal(indexedIds().includes(orphan.id), false, "an index whose chat is gone is removed");
    const row = (await listSessionsAfresh()).find((x) => x.path === terminal.path);
    assert.equal(row?.archived, false, "a terminal chat in the Archive, never archived by you");
    assert.equal(indexedIds().includes(terminal.id), false, "a terminal-only Archive chat gets no index");
    assert.ok(existsSync(terminal.path) && !existsSync(`${terminal.path}.gz`), "nor is it compressed");
  });
});

/** A word only one chat says, the index's tokens are lowercase. */
function c0Word(): string {
  return "quixoticpangolin";
}
function olderChatSaying(words: string): { id: string; path: string } {
  const id = nextId();
  const path = join(sessionsDir, `2026-10-17T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(path, conversation(id, words));
  addWebSession(id);
  return { id, path: canonicalPath(path) };
}

describe("the orphan sweep", () => {
  test("keeps the index of a chat whose conversation is in its home (named relative to the Chats folder), drops it once the conversation is gone", async () => {
    const { indexChat } = await import("../search-index/index");
    const homed = homedChat();
    const older = olderChat();
    await indexChat(homed.id, homed.path);
    await indexChat(older.id, older.path);
    // The header names the home's conversation relative to the Chats folder, not by this absolute path.
    assert.equal(readFileSync(join(indexDir(), `${homed.id}.idx`)).includes(Buffer.from(homed.path)), false);
    assert.deepEqual(orphanIndexes().filter((id) => id === homed.id || id === older.id), []);
    rmSync(homed.path);
    rmSync(older.path);
    assert.deepEqual(orphanIndexes().filter((id) => id === homed.id || id === older.id).sort(), [homed.id, older.id].sort());
  });
});
