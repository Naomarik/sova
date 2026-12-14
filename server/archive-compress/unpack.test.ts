// Unarchive of a compressed chat unpacks it back into a normal chat (§app.session-list/archive-compression
// "Unarchive"): POST /api/sessions/archive { archived: false } in-process, for an older chat (its files gzipped
// where they were) and a chat with a home (one tar.gz: its conversations, a helper's, its shared folder, a link).
// Every file comes back as it was, the compressed form goes only after, the chat is active again; a compressed
// file that doesn't check, or a place already taken, leaves the chat compressed exactly as it was. Throwaway
// agent dir and homes root; ~/.pi untouched.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { after, describe, test } from "node:test";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "sova-unpack-")));
const agentDir = join(scratch, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.SOVA_CHAT_HOMES = join(scratch, "homes");
const sessionsDir = join(agentDir, "sessions", "--tmp-unpack--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
after(() => rmSync(scratch, { recursive: true, force: true }));

const { buildApp } = await import("../app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
// Archive compresses at the click (at-archive.test.ts); this file compresses each chat itself, so compressing is off (a test-only seam).
(await import("./auto")).compressAtArchiveForTests(false);
const { compressChat } = await import("./compress");
const { compressedChats, sidecarOf, storeFile } = await import("./store");
const { insideForTests } = await import("./unpack");
const { ensureChatHome } = await import("../chat-homes/root");
const { canonicalPath } = await import("../paths");
const { addWebSession } = await import("../web-sessions");
const { isArchived } = await import("../archived-sessions");
const { listSessionsAfresh } = await import("../sessions-index");

const T = "2026-09-28T00:00:00.000Z";
const conversation = (id: string, words: string) =>
  `${[
    JSON.stringify({ type: "session", version: 3, id, timestamp: T, cwd: "/tmp" }),
    JSON.stringify({ type: "message", id: "m1", parentId: null, timestamp: T, message: { role: "user", content: [{ type: "text", text: words }], timestamp: 0 } }),
    JSON.stringify({ type: "message", id: "m2", parentId: "m1", timestamp: T, message: { role: "assistant", content: [{ type: "text", text: `re: ${words}` }], provider: "anthropic", model: "m", api: "anthropic-messages", stopReason: "stop", timestamp: 0 } }),
  ].join("\n")}\n`;

async function post(url: string, body: unknown): Promise<[number, any]> {
  const res = await app.request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return [res.status, await res.json()];
}
const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
/** Every file and link under `dir` with its content's hash (or the link's target) and mode. */
function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const visit = (d: string) => {
    for (const n of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, n.name);
      const st = lstatSync(p);
      if (n.isDirectory()) visit(p);
      else out[p.slice(dir.length)] = st.isSymbolicLink() ? `-> ${readlinkSync(p)}` : `${sha(p)}:${(st.mode & 0o777).toString(8)}`;
    }
  };
  visit(dir);
  return out;
}

/** `t` without the home's own records (`chat/meta.json`): Unarchive's own write, its archive mark cleared. */
const files = (t: Record<string, string>) => Object.fromEntries(Object.entries(t).filter(([k]) => k !== "/chat/meta.json"));

/** An archived chat, compressed: its path, and what was there before compressing. */
async function compressedChat(kind: "files" | "home", id: string): Promise<{ path: string; was: Record<string, string>; where: string; lastActiveAt: string }> {
  let path: string;
  let where: string;
  if (kind === "files") {
    path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
    where = sessionsDir;
    writeFileSync(path, conversation(id, `older ${id}`));
    const then = new Date(Date.now() - 90 * 86_400_000);
    utimesSync(path, then, then);
  } else {
    const home = ensureChatHome(id);
    where = home;
    path = canonicalPath(join(home, "sessions", `2026-09-28T00-00-00-000Z_${id}.jsonl`));
    writeFileSync(path, conversation(id, `homed ${id}`));
    const then = new Date(Date.now() - 90 * 86_400_000);
    utimesSync(path, then, then);
    writeFileSync(join(home, "sessions", "2026-09-28T00-00-01-000Z_019a0000-0000-7000-8000-0000000b0b01.jsonl"), conversation("019a0000-0000-7000-8000-0000000b0b01", "a helper"));
    mkdirSync(join(home, "shared"), { recursive: true });
    writeFileSync(join(home, "shared", "notes.md"), "kept", { mode: 0o640 });
    symlinkSync("/etc", join(home, "shared", "link"));
  }
  addWebSession(id);
  const [s] = await post("/api/sessions/archive", { path, archived: true });
  assert.equal(s, 200);
  assert.equal(isArchived(id), true);
  const was = tree(where);
  const row = (await listSessionsAfresh()).find((r) => r.path === path)!;
  await compressChat(row, [], "user");
  assert.equal(existsSync(path), false);
  return { path, was, where, lastActiveAt: row.lastActiveAt };
}

for (const kind of ["files", "home"] as const)
  describe(`Unarchive of a compressed chat (${kind === "files" ? "an older chat" : "a chat with a home"})`, () => {
    const id = kind === "files" ? "019a0000-0000-7000-8000-0000000d0001" : "019a0000-0000-7000-8000-0000000d0002";
    let chat: Awaited<ReturnType<typeof compressedChat>>;
    let packed: string[] = [];

    test("Archive of a compressed chat is refused; it stays compressed", async () => {
      chat = await compressedChat(kind, id);
      const e = compressedChats()[id]!;
      packed = e.kind === "home" ? [e.archive!, sidecarOf(e.archive!)] : e.files!.map((f) => f.gz);
      const [s, r] = await post("/api/sessions/archive", { path: chat.path, archived: true });
      assert.equal(s, 409);
      assert.equal(r.error, "This chat is compressed, so Sova only reads it.");
      assert.ok(compressedChats()[id]);
    });

    test("unpacks every file as it was, then drops the compressed form, and the chat is active again", async () => {
      // Two at once (a double click, another tab): one unpack, both answered as done.
      const [[s, r], [s2, r2]] = await Promise.all([post("/api/sessions/archive", { path: chat.path, archived: false }), post("/api/sessions/archive", { path: chat.path, archived: false })]);
      assert.equal(s, 200, JSON.stringify(r));
      assert.equal(s2, 200, JSON.stringify(r2));
      assert.equal(r.archived, false);
      assert.equal(r.compressed, undefined);
      assert.deepEqual(files(tree(chat.where)), files(chat.was), "every file, link and mode as it was");
      if (kind === "home") assert.ok(existsSync(join(chat.where, "chat", "meta.json")), "its records came back (the mark is cleared there)");
      assert.equal(compressedChats()[id], undefined, "no compressed entry");
      for (const p of packed) assert.equal(existsSync(p), false, `${p} is gone`);
      assert.equal(isArchived(id), false, "its archive mark cleared");
      const listed = (await listSessionsAfresh()).filter((x) => x.id === id);
      assert.equal(listed.length, 1, "one row");
      assert.equal(listed[0]!.compressed, undefined);
      assert.equal(listed[0]!.archived, false);
      // To the second: a tar keeps a file's time in whole seconds.
      assert.equal(Math.floor(Date.parse(listed[0]!.lastActiveAt) / 1000), Math.floor(Date.parse(chat.lastActiveAt) / 1000), "its last activity as it was, not now");
      assert.equal(JSON.parse(readFileSync(storeFile(), "utf8")).chats[id], undefined);
      const rows = await app.request(`/api/transcript?path=${encodeURIComponent(chat.path)}&tail=1`);
      assert.equal(rows.status, 200);
      for (const n of readdirSync(kind === "files" ? sessionsDir : join(scratch, "homes"))) assert.ok(!n.includes(".unpack."), `no temporary left: ${n}`);
    });
  });

describe("an unpack that doesn't check leaves the chat compressed as it was", () => {
  test("an older chat's .gz that doesn't read back as recorded", async () => {
    const id = "019a0000-0000-7000-8000-0000000d0003";
    const chat = await compressedChat("files", id);
    const gz = compressedChats()[id]!.files![0]!.gz;
    writeFileSync(gz, gzipSync(Buffer.from(conversation(id, "other words"))));
    const before = `${sha(gz)}:${statSync(gz).mtimeMs}`;
    const [s, r] = await post("/api/sessions/archive", { path: chat.path, archived: false });
    assert.equal(s, 409);
    assert.match(r.error, /doesn't read back as it was compressed; nothing was unpacked/);
    assert.equal(existsSync(chat.path), false);
    assert.equal(`${sha(gz)}:${statSync(gz).mtimeMs}`, before, "the compressed file untouched");
    assert.ok(compressedChats()[id], "still compressed");
    assert.deepEqual(readdirSync(sessionsDir).filter((n) => n.includes(".unpack.")), []);
  });

  test("a homed chat whose archive was swapped, or whose home's place is taken", async () => {
    const id = "019a0000-0000-7000-8000-0000000d0004";
    const chat = await compressedChat("home", id);
    const e = compressedChats()[id]!;
    const good = readFileSync(e.archive!);
    // Another archive (a valid tar.gz of something else): only the recorded hash can tell.
    const otherId = "019a0000-0000-7000-8000-0000000d0005";
    const other = await compressedChat("home", otherId);
    writeFileSync(e.archive!, readFileSync(compressedChats()[otherId]!.archive!));
    let [s, r] = await post("/api/sessions/archive", { path: chat.path, archived: false });
    assert.equal(s, 409);
    assert.match(r.error, /doesn't read back as it was compressed/);
    assert.equal(existsSync(chat.where), false, "no home made");
    assert.ok(compressedChats()[id]);
    writeFileSync(e.archive!, good);
    mkdirSync(chat.where, { recursive: true });
    [s, r] = await post("/api/sessions/archive", { path: chat.path, archived: false });
    assert.equal(s, 409);
    assert.match(r.error, /is already there; nothing was unpacked/);
    assert.ok(compressedChats()[id] && existsSync(e.archive!));
    assert.deepEqual(readdirSync(join(scratch, "homes")).filter((n) => n.includes(".unpack.")), []);
    rmSync(chat.where, { recursive: true });
    [s] = await post("/api/sessions/archive", { path: chat.path, archived: false });
    assert.equal(s, 200, "unpacks once the place is free");
    assert.deepEqual(files(tree(chat.where)), files(chat.was));
    assert.equal(isArchived(id), false);
    void other;
  });

  test("an archive's entry never leads outside the home", () => {
    const root = "/h/x.tmp";
    assert.equal(insideForTests(root, "sessions/a.jsonl"), "/h/x.tmp/sessions/a.jsonl");
    assert.equal(insideForTests(root, "shared/"), "/h/x.tmp/shared");
    for (const bad of ["../y", "/etc/passwd", "a/../../y", "", "a//b"]) assert.equal(insideForTests(root, bad), null, bad);
  });
});
