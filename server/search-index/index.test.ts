// The word lookup of archived chats (server/search-index/): a chat's index answers exactly what the Overseer's
// search (searchFile) finds in its file, through every kind of word; a compressed chat's hits are read without
// any unpacked copy; removing a chat's index leaves none of its tokens on disk; freshness and the file's own
// rules (0600, versioned, atomic). Throwaway agent dir and homes root; ~/.pi untouched.
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import { after, describe, test } from "node:test";

after(dropScratchAgentDir);

const { indexChat, indexCompressedChat, dropIndex, indexState, indexedIds, searchIndexed, indexDir, indexFileOf, resetIndexCacheForTests, IndexError, indexedSourcePath, setIndexMemoryCapForTests, indexMemoryForTests, releaseIdleForTests } = await import("./index");
const { INDEX_VERSION, tokensOf, wordShape } = await import("./format");
const { searchFile, snippetOf } = await import("../overseer-roundup");
const { compressChat } = await import("../archive-compress/compress");
const { readsDir } = await import("../archive-compress/read");
const { ensureChatHome } = await import("../chat-homes/root");
const { canonicalPath } = await import("../paths");

const sessionsDir = join(scratchAgentDir, "sessions", "--tmp-search-index--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(scratchAgentDir, "sessions", "live"), { recursive: true });

// ---- generated conversations ------------------------------------------------------------------------

/** A small seeded random source, so a failure reproduces. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Words drawn from a small vocabulary, so queries hit; with separators, case, accents, CJK and emoji. */
const VOCAB = [
  "merge", "Queue", "worktree", "land", "opus", "fable", "TypeError", "self-preference", "sova_read_session", "compressed-sessions.json",
  "http://example.test/a/b", "c++", "a/b", "`code`", "\"quoted\"", "it's", "x:y", "100%", "naïve", "Ωmega", "日本語", "🙂ok", "über", "CAFÉ",
  "path\\to", "tab\there", "e", "ee", "--flag", "v1.2.3", "#tag", "@user", "[x]", "{y}", "a+b", "(z)",
];
function sentence(r: () => number, n: number): string {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const w = VOCAB[Math.floor(r() * VOCAB.length)]!;
    out.push(r() < 0.3 ? w.toUpperCase() : w);
    out.push(r() < 0.1 ? "\n" : r() < 0.05 ? "  " : " ");
  }
  return out.join("");
}

const T0 = Date.parse("2026-09-28T00:00:00.000Z");
/** A conversation as pi writes it, with what the search must skip (thinking, tool calls and results, images,
    notes, a malformed line, an abandoned branch) and what it must read (string and block contents). */
function conversation(id: string, seed: number, turns = 60): string {
  const r = rng(seed);
  const lines: string[] = [JSON.stringify({ type: "session", version: 3, id, timestamp: new Date(T0).toISOString(), cwd: "/tmp" })];
  let parent: string | null = null;
  let t = T0;
  const push = (e: Record<string, unknown>) => {
    t += 1000;
    lines.push(JSON.stringify({ ...e, parentId: parent, timestamp: new Date(t).toISOString() }));
    parent = e.id as string;
  };
  for (let i = 0; i < turns; i++) {
    const userContent = r() < 0.5 ? sentence(r, 4 + Math.floor(r() * 12)) : [{ type: "text", text: sentence(r, 6) }, ...(r() < 0.2 ? [{ type: "image", data: "aGk=", mimeType: "image/png" }] : []), { type: "text", text: sentence(r, 3) }];
    push({ type: "message", id: `u${i}`, message: { role: "user", content: userContent, timestamp: r() < 0.5 ? t : undefined } });
    if (r() < 0.3) {
      push({ type: "message", id: `c${i}`, message: { role: "assistant", content: [{ type: "thinking", thinking: sentence(r, 8) }, { type: "toolCall", id: `t${i}`, name: "bash", arguments: { command: sentence(r, 3) } }], stopReason: "toolUse", timestamp: t } });
      push({ type: "message", id: `r${i}`, message: { role: "toolResult", toolCallId: `t${i}`, toolName: "bash", content: [{ type: "text", text: sentence(r, 10) }], isError: false, timestamp: t } });
    }
    if (r() < 0.1) push({ type: "custom_message", id: `n${i}`, customType: "note", content: sentence(r, 5), display: true });
    if (r() < 0.05) lines.push(`{"type":"message","role":"user" broken ${sentence(r, 2)}`);
    push({ type: "message", id: `a${i}`, message: { role: "assistant", content: [{ type: "text", text: sentence(r, 5 + Math.floor(r() * 30)) }], provider: "anthropic", model: "m", api: "anthropic-messages", stopReason: "stop", timestamp: t } });
    // An abandoned branch: a reply whose parent is an earlier entry (searchFile reads every line, so do we).
    if (r() < 0.05 && i > 2) lines.push(JSON.stringify({ type: "message", id: `b${i}`, parentId: `u${i - 2}`, timestamp: new Date(t).toISOString(), message: { role: "assistant", content: [{ type: "text", text: sentence(r, 6) }], stopReason: "stop", timestamp: t } }));
  }
  return lines.join("\n") + (r() < 0.5 ? "\n" : "");
}

/** Queries made from the vocabulary and the conversation's own text: single words, substrings, ANDs, `any`. */
function queries(seed: number, text: string): { words: string[]; any: string[] }[] {
  const r = rng(seed);
  const said = text.toLowerCase().split(/\s+/).filter((w) => w && !/[\u0000-\u001f]/.test(w));
  const pick = (): string => {
    const k = r();
    if (k < 0.4) return VOCAB[Math.floor(r() * VOCAB.length)]!.toLowerCase().split(/\s+/)[0]!;
    const w = said[Math.floor(r() * said.length)] ?? "x";
    if (k < 0.7) return w;
    const a = Math.floor(r() * w.length);
    return w.slice(a, a + 1 + Math.floor(r() * 5)) || w;
  };
  const out: { words: string[]; any: string[] }[] = [];
  for (let i = 0; i < 80; i++) {
    const n = 1 + Math.floor(r() * 3);
    const words = [...new Set(Array.from({ length: n }, pick))];
    out.push({ words, any: r() < 0.2 ? [pick(), pick()] : [] });
  }
  // Words of no token character at all, and one found nowhere.
  out.push({ words: ["/"], any: [] }, { words: ["++"], any: [] }, { words: ["`"], any: [] }, { words: ["zzzznotthere"], any: [] }, { words: ["e"], any: ["/", "ω"] });
  return out;
}

const FAR = Number.MAX_SAFE_INTEGER;
async function viaIndex(id: string, path: string, words: string[], any: string[]) {
  const r = await searchIndexed({ id, path }, words, { any, deadline: FAR, snippet: (said) => snippetOf(said, words) });
  assert.equal(r.state, "hit", `state for ${JSON.stringify(words)}`);
  if (r.state !== "hit") throw new Error("unreachable");
  return { matches: r.matches, snippets: r.snippets.map(({ who, at, text }) => ({ who, at, text })) };
}
async function viaFile(path: string, words: string[], any: string[]) {
  const r = (await searchFile(path, words, FAR, Date.now, any))!;
  return { matches: r.matches, snippets: r.snippets.reverse() };
}

const ids: string[] = [];
const newId = (n: number) => `019b0000-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

describe("parity: the index answers what searchFile finds in the file", () => {
  for (let c = 0; c < 6; c++) {
    test(`generated conversation ${c}: every query, matches and snippets equal`, async () => {
      const id = newId(c + 1);
      ids.push(id);
      const path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
      const text = conversation(id, 100 + c, c === 5 ? 400 : 60);
      writeFileSync(path, text);
      await indexChat(id, path);
      let hits = 0;
      for (const q of queries(200 + c, text)) {
        const want = await viaFile(path, q.words, q.any);
        const got = await viaIndex(id, path, q.words, q.any);
        assert.deepEqual(got, want, `query ${JSON.stringify(q)}`);
        if (want.matches) hits++;
      }
      // The comparison means something only when most queries find messages.
      assert.ok(hits > 40, `only ${hits} queries matched`);
    });
  }

  test("a line longer than a read chunk, at a chunk's edge, and no final newline", async () => {
    const id = newId(50);
    const path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
    const big = "needle " + "y".repeat(1024 * 1024 + 3) + " haystack ünï";
    const lines = [
      JSON.stringify({ type: "session", version: 3, id, timestamp: new Date(T0).toISOString(), cwd: "/tmp" }),
      JSON.stringify({ type: "message", id: "u0", parentId: null, timestamp: new Date(T0).toISOString(), message: { role: "user", content: big } }),
      JSON.stringify({ type: "message", id: "a0", parentId: "u0", timestamp: new Date(T0).toISOString(), message: { role: "assistant", content: [{ type: "text", text: "needle again ünï" }] } }),
    ];
    writeFileSync(path, lines.join("\n"));
    await indexChat(id, path);
    for (const words of [["needle"], ["haystack"], ["ünï"], ["needle", "again"], ["y".repeat(40)]]) assert.deepEqual(await viaIndex(id, path, words, []), await viaFile(path, words, []), words.join(" "));
  });
});

describe("freshness", () => {
  test("a plain chat whose file changed reads stale; made again it is fresh", async () => {
    const id = newId(60);
    const path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
    writeFileSync(path, conversation(id, 7, 5));
    await indexChat(id, path);
    assert.equal(indexState(id, path), "fresh");
    appendFileSync(path, "\n" + JSON.stringify({ type: "message", id: "late", parentId: null, timestamp: new Date(T0).toISOString(), message: { role: "user", content: "a later word lateword" } }) + "\n");
    assert.equal(indexState(id, path), "stale");
    assert.deepEqual(await searchIndexed({ id, path }, ["lateword"], { deadline: FAR, snippet: (s) => s }), { state: "stale" });
    // Same size, another mtime: stale too.
    await indexChat(id, path);
    const st = statSync(path);
    utimesSync(path, st.atime, new Date(st.mtimeMs + 5000));
    assert.equal(indexState(id, path), "stale");
    await indexChat(id, path);
    assert.equal(indexState(id, path), "fresh");
    assert.equal((await viaIndex(id, path, ["lateword"], [])).matches, 1);
    assert.deepEqual(await viaIndex(id, path, ["lateword"], []), await viaFile(path, ["lateword"], []));
  });

  test("none, or one of another version, reads absent; a damaged body reads stale", async () => {
    const id = newId(61);
    const path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
    writeFileSync(path, conversation(id, 8, 5));
    assert.equal(indexState(id, path), "absent");
    assert.deepEqual(await searchIndexed({ id, path }, ["opus"], { deadline: FAR, snippet: (s) => s }), { state: "absent" });
    await indexChat(id, path);
    const file = indexFileOf(id)!;
    const bytes = readFileSync(file);
    const nl = bytes.indexOf(0x0a);
    const head = JSON.parse(bytes.toString("utf8", 0, nl));
    writeFileSync(file, Buffer.concat([Buffer.from(JSON.stringify({ ...head, v: INDEX_VERSION + 1 }) + "\n"), bytes.subarray(nl + 1)]));
    assert.equal(indexState(id, path), "absent");
    writeFileSync(file, Buffer.concat([bytes.subarray(0, nl + 1), Buffer.from("not zstd")]));
    assert.equal(indexState(id, path), "fresh", "the header alone looks right");
    assert.deepEqual(await searchIndexed({ id, path }, ["opus"], { deadline: FAR, snippet: (s) => s }), { state: "stale" });
    assert.equal(indexState(id, path), "stale", "once its body failed, the retry pass sees it stale");
    await indexChat(id, path);
    assert.equal(indexState(id, path), "fresh");
  });

  test("a search past its deadline says so", async () => {
    const id = ids[0]!;
    const path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
    let now = 0;
    const r = await searchIndexed({ id, path }, ["/"], { deadline: 10, clock: () => (now += 5), snippet: (s) => s });
    assert.deepEqual(r, { state: "timeout" });
  });
});

describe("the index file", () => {
  test("0600 in a 0700 folder under the state root, one per chat, named by its id", async () => {
    assert.equal(indexDir(), join(scratchAgentDir, "sova", "search-index"));
    assert.equal(statSync(indexDir()).mode & 0o777, 0o700);
    for (const id of ids) assert.equal(statSync(indexFileOf(id)!).mode & 0o777, 0o600);
    assert.ok(ids.every((id) => indexedIds().includes(id)));
    assert.equal(indexFileOf("../x"), null);
    await assert.rejects(indexChat("../x", "/nowhere"), IndexError);
  });

  test("a chat whose file is missing gets no index", async () => {
    const id = newId(62);
    await assert.rejects(indexChat(id, join(sessionsDir, "missing.jsonl")), IndexError);
    assert.equal(existsSync(indexFileOf(id)!), false);
  });

  test("a build already running when the index is removed writes nothing", async () => {
    const id = newId(63);
    const path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
    writeFileSync(path, conversation(id, 9, 200));
    const running = indexChat(id, path);
    dropIndex(id);
    await assert.rejects(running, IndexError);
    assert.equal(existsSync(indexFileOf(id)!), false);
  });
});

/** Every token of every index file on disk, decoded (and every raw byte, for a file that doesn't decode). */
function tokensOnDisk(): { names: string[]; has: (word: string) => boolean } {
  const names = existsSync(indexDir()) ? readdirSync(indexDir()) : [];
  const blobs: string[] = [];
  for (const n of names) {
    const bytes = readFileSync(join(indexDir(), n));
    blobs.push(bytes.toString("latin1"));
    const nl = bytes.indexOf(0x0a);
    try {
      blobs.push(zstdDecompressSync(bytes.subarray(nl + 1)).toString("utf8"));
    } catch {
      // not an index body
    }
  }
  return { names, has: (w) => blobs.some((b) => b.includes(w)) };
}

describe("removing a chat's index", () => {
  test("leaves no file of it, and none of its words, anywhere in the index folder", async () => {
    const id = newId(70);
    const path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
    const word = "qzxsecretwordwzq";
    writeFileSync(
      path,
      [
        JSON.stringify({ type: "session", version: 3, id, timestamp: new Date(T0).toISOString(), cwd: "/tmp" }),
        JSON.stringify({ type: "message", id: "u0", parentId: null, timestamp: new Date(T0).toISOString(), message: { role: "user", content: `the ${word} is here` } }),
      ].join("\n") + "\n",
    );
    await indexChat(id, path);
    // A half-written one a crash left behind, named as the atomic writer names its temp.
    writeFileSync(`${indexFileOf(id)!}.99999.deadbeef.tmp`, readFileSync(indexFileOf(id)!));
    const before = tokensOnDisk();
    assert.ok(before.has(word), "the check finds the word while the index is there");
    assert.ok(before.names.some((n) => n.startsWith(id)));
    dropIndex(id);
    const now = tokensOnDisk();
    assert.equal(now.has(word), false);
    assert.deepEqual(now.names.filter((n) => n.startsWith(id)), []);
    assert.equal(indexState(id, path), "absent");
    // Other chats' indexes are untouched.
    for (const other of ids) assert.equal(indexState(other, canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${other}.jsonl`))), "fresh");
  });
});

// ---- compressed chats ---------------------------------------------------------------------------------

const row = (id: string, path: string) => ({ id, path, title: "T", cwd: "/tmp", createdAt: new Date(T0).toISOString(), lastActiveAt: new Date(T0).toISOString(), model: null, live: null, busy: false, origin: "web", archived: true }) as any;

/** Every file under `dir`. */
function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  const visit = (d: string) => {
    for (const n of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, n.name);
      if (n.isDirectory()) visit(p);
      else out.push(p);
    }
  };
  visit(dir);
  return out;
}

for (const kind of ["files", "home"] as const) {
  describe(`a compressed chat (${kind === "files" ? "an older chat, gzipped where it was" : "a chat with a home, one tar.gz"})`, () => {
    const id = newId(kind === "files" ? 80 : 81);
    let path = "";
    let text = "";
    let entry: Awaited<ReturnType<typeof compressChat>>;
    const want = new Map<string, Awaited<ReturnType<typeof viaFile>>>();
    let qs: ReturnType<typeof queries> = [];

    test("indexed while plain, then compressed: its index is unchanged and still fresh", async () => {
      if (kind === "files") path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
      else {
        const home = ensureChatHome(id);
        mkdirSync(join(home, "sessions"), { recursive: true });
        path = canonicalPath(join(home, "sessions", `2026-09-28T00-00-00-000Z_${id}.jsonl`));
      }
      text = conversation(id, 300 + (kind === "files" ? 0 : 1), 120);
      writeFileSync(path, text);
      qs = queries(400, text);
      for (const q of qs) want.set(JSON.stringify(q), await viaFile(path, q.words, q.any));
      await indexChat(id, path);
      const bytes = readFileSync(indexFileOf(id)!);
      assert.equal(indexedSourcePath(id), path);
      // A chat in the Chats folder is named relative to it, so a move of the folder leaves no index naming the old one.
      assert.equal(bytes.includes(Buffer.from(path)), kind === "files");
      entry = await compressChat(row(id, path), [], "user");
      assert.equal(existsSync(path), false, "the plain file is gone");
      assert.deepEqual(readFileSync(indexFileOf(id)!), bytes);
      assert.equal(indexState(id, path), "fresh");
    });

    test("every query answers as the plain file did, and no unpacked copy is ever made", async () => {
      resetIndexCacheForTests();
      for (const q of qs) assert.deepEqual(await viaIndex(id, path, q.words, q.any), want.get(JSON.stringify(q)), `query ${JSON.stringify(q)}`);
      assert.deepEqual(filesUnder(readsDir()), []);
    });

    test("made again from its compressed copy (the catch-up): the same answers, still no unpacked copy", async () => {
      dropIndex(id);
      assert.equal(indexState(id, path), "absent");
      const stamp = await indexCompressedChat(entry);
      assert.equal(stamp.size, Buffer.byteLength(text));
      assert.equal(indexState(id, path), "fresh");
      for (const q of qs) assert.deepEqual(await viaIndex(id, path, q.words, q.any), want.get(JSON.stringify(q)), `query ${JSON.stringify(q)}`);
      assert.deepEqual(filesUnder(readsDir()), []);
    });

    test("a compressed copy that doesn't read back as recorded is refused and makes no index", async () => {
      dropIndex(id);
      const bad = kind === "files" ? { ...entry, files: entry.files!.map((f) => ({ ...f, sha256: "0".repeat(64) })) } : { ...entry, archiveSha256: "0".repeat(64) };
      await assert.rejects(indexCompressedChat(bad), IndexError);
      assert.equal(existsSync(indexFileOf(id)!), false);
      await indexCompressedChat(entry);
    });

    test("an index made from another version of the file reads stale against the compressed record, whatever the query", async () => {
      const other = newId(kind === "files" ? 82 : 83);
      let p: string;
      if (kind === "files") p = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${other}.jsonl`));
      else {
        const home = ensureChatHome(other);
        mkdirSync(join(home, "sessions"), { recursive: true });
        p = canonicalPath(join(home, "sessions", `2026-09-28T00-00-00-000Z_${other}.jsonl`));
      }
      writeFileSync(p, conversation(other, 1, 5));
      await indexChat(other, p);
      // A late write after the index was made, before compressing: a message only the new file holds.
      appendFileSync(p, "\n" + JSON.stringify({ type: "message", id: "late", parentId: null, timestamp: new Date(T0).toISOString(), message: { role: "user", content: "a lateonlyword here" } }) + "\n");
      await compressChat(row(other, p), [], "user");
      assert.equal(indexState(other, p), "stale");
      // Not a silent "no match": neither for a word only the late message holds, nor for one in no message.
      for (const words of [["lateonlyword"], ["zzzznotthere"]]) assert.deepEqual(await searchIndexed({ id: other, path: p }, words, { deadline: FAR, snippet: (s) => s }), { state: "stale" });
    });
  });
}

test("tokens: maximal runs of [a-z0-9_.-] and non-ASCII", () => {
  assert.deepEqual([...tokensOf("see http://x.test/a_b c++ naïve 日本 🙂ok")], ["see", "http", "x.test", "a_b", "c", "naïve", "日本", "🙂ok"]);
});

test("a word with other characters: the part before one ends a token, after one starts a token, between two is a whole token", () => {
  assert.deepEqual(wordShape("c++"), [{ part: "c", at: "suffix" }]);
  assert.deepEqual(wordShape("http://x.test/a"), [{ part: "http", at: "suffix" }, { part: "x.test", at: "whole" }, { part: "a", at: "prefix" }]);
  assert.deepEqual(wordShape("(z)"), [{ part: "z", at: "whole" }]);
  assert.deepEqual(wordShape("/"), []);
});

test("parity over words cut anywhere from text full of other characters", async () => {
  const id = newId(90);
  const path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
  const r = rng(77);
  const alphabet = ["a", "b", "c", "/", "+", ":", ".", "-", "_", "(", ")", "\"", "é", "x", "y"];
  const texts = Array.from({ length: 300 }, () => Array.from({ length: 5 + Math.floor(r() * 40) }, () => (r() < 0.15 ? " " : alphabet[Math.floor(r() * alphabet.length)]!)).join(""));
  const lines = [JSON.stringify({ type: "session", version: 3, id, timestamp: new Date(T0).toISOString(), cwd: "/tmp" })];
  texts.forEach((t, i) => lines.push(JSON.stringify({ type: "message", id: `m${i}`, parentId: null, timestamp: new Date(T0 + i).toISOString(), message: { role: i % 2 ? "assistant" : "user", content: [{ type: "text", text: t }] } })));
  writeFileSync(path, lines.join("\n") + "\n");
  await indexChat(id, path);
  let hits = 0;
  for (let q = 0; q < 400; q++) {
    const t = texts[Math.floor(r() * texts.length)]!.replace(/ /g, "");
    const a = Math.floor(r() * t.length);
    const word = t.slice(a, a + 1 + Math.floor(r() * 6));
    if (!word) continue;
    const want = await viaFile(path, [word], []);
    assert.deepEqual(await viaIndex(id, path, [word], []), want, JSON.stringify(word));
    if (want.matches) hits++;
  }
  assert.ok(hits > 300, `only ${hits} matched`);
});

describe("memory", () => {
  test("loaded indexes stay under their cap, least recently used out first, and answer the same once loaded again", async () => {
    const chats = ids.map((id) => ({ id, path: canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`)) }));
    const answers = async () => Promise.all(chats.map((c) => viaIndex(c.id, c.path, ["opus"], [])));
    resetIndexCacheForTests();
    const unbounded = await answers();
    const all = indexMemoryForTests();
    assert.equal(all.bodies, chats.length);
    // A cap that holds about two of them.
    const cap = Math.ceil((all.bytes / chats.length) * 2.5);
    setIndexMemoryCapForTests(cap);
    try {
      resetIndexCacheForTests();
      for (let round = 0; round < 3; round++) {
        for (const c of chats) {
          assert.deepEqual(await viaIndex(c.id, c.path, ["opus"], []), unbounded[chats.indexOf(c)]);
          const m = indexMemoryForTests();
          // Never over the cap, unless one index alone is bigger than it (the one just used is kept).
          assert.ok(m.bytes <= cap || m.bodies === 1, `${m.bytes} bytes in ${m.bodies} bodies over a cap of ${cap}`);
        }
      }
      assert.ok(indexMemoryForTests().bodies < chats.length, "the cap evicted some");
      assert.deepEqual(await answers(), unbounded);
    } finally {
      setIndexMemoryCapForTests(null);
    }
  });

  test("idle: every loaded index and the token dictionary go, and the next search loads again", async () => {
    const c = { id: ids[1]!, path: canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${ids[1]!}.jsonl`)) };
    const before = await viaIndex(c.id, c.path, ["merge"], []);
    assert.ok(indexMemoryForTests().bodies > 0 && indexMemoryForTests().tokens > 0);
    releaseIdleForTests();
    assert.deepEqual(indexMemoryForTests(), { bytes: 0, bodies: 0, tokens: 0 });
    assert.deepEqual(await viaIndex(c.id, c.path, ["merge"], []), before);
  });
});

describe("a compressed chat whose compressed file is damaged after it was indexed", () => {
  for (const kind of ["files", "home"] as const) {
    for (const damage of ["truncated", "garbled"] as const) {
      test(`${kind === "files" ? "its .gz" : "its home's .tar.gz"} ${damage}: the search answers stale (never throws), stays stale, and the catch-up refuses it`, async () => {
        const id = newId(100 + (kind === "files" ? 0 : 10) + (damage === "truncated" ? 0 : 1));
        let path: string;
        if (kind === "files") path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
        else {
          const home = ensureChatHome(id);
          mkdirSync(join(home, "sessions"), { recursive: true });
          path = canonicalPath(join(home, "sessions", `2026-09-28T00-00-00-000Z_${id}.jsonl`));
        }
        // Many turns, the word only in the last message: a read must go through the damaged part to reach it.
        writeFileSync(path, conversation(id, 500 + (kind === "files" ? 0 : 1), 150) + "\n" + JSON.stringify({ type: "message", id: "last", parentId: null, timestamp: new Date(T0).toISOString(), message: { role: "user", content: "the finalonlyword" } }) + "\n");
        await indexChat(id, path);
        const e = await compressChat(row(id, path), [], "user");
        assert.equal((await viaIndex(id, path, ["finalonlyword"], [])).matches, 1, "before the damage, the word is found");
        const packed = kind === "files" ? e.files![0]!.gz : e.archive!;
        const bytes = readFileSync(packed);
        if (damage === "truncated") writeFileSync(packed, bytes.subarray(0, Math.floor(bytes.length / 2)));
        else {
          const bad = Buffer.from(bytes);
          for (let i = Math.floor(bad.length / 3); i < Math.floor(bad.length / 3) + 64; i++) bad[i] = bad[i]! ^ 0x5a;
          writeFileSync(packed, bad);
        }
        assert.equal(indexState(id, path), "fresh", "nothing read yet");
        const warn = console.warn;
        const lines: string[] = [];
        console.warn = (...a: unknown[]) => void lines.push(a.join(" "));
        try {
          for (let k = 0; k < 2; k++) assert.deepEqual(await searchIndexed({ id, path }, ["finalonlyword"], { deadline: FAR, snippet: (s) => s }), { state: "stale" });
        } finally {
          console.warn = warn;
        }
        assert.equal(lines.filter((l) => l.includes(id)).length, 1, `named once: ${lines.join(" | ")}`);
        assert.equal(indexState(id, path), "stale", "so the retry pass takes it");
        await assert.rejects(indexCompressedChat(e), IndexError);
        assert.deepEqual(filesUnder(readsDir()), []);
      });
    }
  }
});
