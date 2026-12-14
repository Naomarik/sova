// The Overseer's search over archived and compressed chats through the real word lookup (§app.overseer/session-search):
// the tool answers a compressed chat's hits as the plain file did, with nothing unpacked, and a compressed chat with no
// index yet is named as not searched, never counted as searched. Throwaway agent dir and homes root; ~/.pi untouched.
import { dropScratchAgentDir, scratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";

after(dropScratchAgentDir);

import type { SessionSummary } from "../shared/protocol";
import type { OverseerToolHost } from "./overseer-tools";
const { overseerTools, TurnLimits } = await import("./overseer-tools");
const { Redactor } = await import("./overseer-redact");
const { indexChat, resetIndexCacheForTests } = await import("./search-index/index");
const { compressChat } = await import("./archive-compress/compress");
const { readsDir } = await import("./archive-compress/read");
const { ensureChatHome } = await import("./chat-homes/root");
const { canonicalPath } = await import("./paths");

const DAY = 86_400_000;
const NOW = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const sessionsDir = join(scratchAgentDir, "sessions", "--tmp-overseer-search--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(scratchAgentDir, "sessions", "live"), { recursive: true });

const newId = (n: number) => `019b0000-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

/** A conversation as pi writes it: the word in user and assistant text, and in what never matches (thinking, a tool's output). */
function conversation(id: string, word: string, at: number): string {
  const lines: object[] = [{ type: "session", version: 3, id, timestamp: iso(at), cwd: "/tmp" }];
  let parent: string | null = null;
  const push = (e: Record<string, unknown>) => {
    lines.push({ ...e, parentId: parent, timestamp: iso(at) });
    parent = e.id as string;
  };
  for (let i = 0; i < 6; i++) {
    at += 60_000;
    push({ type: "message", id: `u${i}`, message: { role: "user", content: `turn ${i}: is the ${word} ready?`, timestamp: at } });
    push({ type: "message", id: `c${i}`, message: { role: "assistant", content: [{ type: "thinking", thinking: `${word} thoughts` }, { type: "toolCall", id: `t${i}`, name: "bash", arguments: { command: "ls" } }], stopReason: "toolUse", timestamp: at } });
    push({ type: "message", id: `r${i}`, message: { role: "toolResult", toolCallId: `t${i}`, toolName: "bash", content: [{ type: "text", text: `${word} in tool output` }], isError: false, timestamp: at } });
    push({ type: "message", id: `a${i}`, message: { role: "assistant", content: [{ type: "text", text: i % 2 ? `The ${word.toUpperCase()} is ready (${i}).` : "Not yet." }], stopReason: "stop", timestamp: at } });
  }
  return `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`;
}

const row = (id: string, path: string, lastActive: number): SessionSummary =>
  ({ id, path, title: `Chat ${id.slice(-3)}`, cwd: "/tmp", createdAt: iso(lastActive - DAY), lastActiveAt: iso(lastActive), model: null, live: null, busy: false, origin: "web", archived: true }) as SessionSummary;

function hostOf(sessions: () => SessionSummary[]): OverseerToolHost {
  return { sessions: async () => sessions(), session: async () => null, projects: () => [] } as unknown as OverseerToolHost;
}
async function search(sessions: SessionSummary[], words: string): Promise<{ text: string; details: any }> {
  const tool = overseerTools(hostOf(() => sessions), new TurnLimits(), () => new Redactor([], {}).refresh()).find((t) => t.name === "sova_search_sessions")!;
  const out = await tool.execute("t", { words } as never, undefined, undefined, undefined as never);
  return { text: (out.content[0] as { text: string }).text, details: out.details };
}

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => join(d.parentPath, d.name));
}

/** Each hit's lines as the tool lists them (its row and its snippets), by chat, the archive label set aside (a
    compressed chat says Compressed, a plain one Archived). */
function hitsOf(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let cur: string[] | null = null;
  for (const l of text.split("\n")) {
    if (l.startsWith("- ")) {
      cur = [l.replace(/ · (Archived|Compressed) · /, " · ")];
      out.set(/\(sova:\/\/s\/([^)]+)\)/.exec(l)?.[1] ?? l, cur);
    } else if (cur && /^ {2}(USER|ASSISTANT) /.test(l)) cur.push(l);
    else cur = null;
  }
  return out;
}

test("compressed chats (an older chat's .gz, a home's .tar.gz) answer through their index as their plain files did, nothing unpacked; one with no index is named, never counted as searched", async () => {
  const at = NOW - 200 * DAY;
  // An older chat (its file gzipped where it is) and a chat with a home (one tar.gz).
  const older = newId(1);
  const olderPath = canonicalPath(join(sessionsDir, `2026-01-01T00-00-00-000Z_${older}.jsonl`));
  writeFileSync(olderPath, conversation(older, "quince", at));
  const homed = newId(2);
  const home = ensureChatHome(homed);
  mkdirSync(join(home, "sessions"), { recursive: true });
  const homedPath = canonicalPath(join(home, "sessions", `2026-01-01T00-00-00-000Z_${homed}.jsonl`));
  writeFileSync(homedPath, conversation(homed, "quince", at - DAY));
  // A third, compressed before any index existed (the catch-up hasn't reached it).
  const late = newId(3);
  const latePath = canonicalPath(join(sessionsDir, `2026-01-01T00-00-00-000Z_${late}.jsonl`));
  writeFileSync(latePath, conversation(late, "quince", at - 2 * DAY));

  const plain = [row(older, olderPath, at), row(homed, homedPath, at - DAY), row(late, latePath, at - 2 * DAY)];
  const before = await search(plain, "quince READY");
  assert.deepEqual(before.details.hits, [older, homed, late], "archived 200 days ago, outside the 14-day window: the whole archive is searched by default");
  assert.match(before.text, /9 matching messages/, "6 questions and 3 answers; thinking and tool output never count");

  await indexChat(older, olderPath);
  await indexChat(homed, homedPath);
  const packed = [
    (await compressChat(plain[0]!, [], "user")).row,
    (await compressChat(plain[1]!, [], "user")).row,
    (await compressChat(plain[2]!, [], "user")).row,
  ];
  assert.deepEqual(packed.map((r) => r.compressed), [true, true, true]);
  assert.deepEqual([olderPath, home, latePath].map(existsSync), [false, false, false], "only the compressed copies are left");
  resetIndexCacheForTests();

  const after = await search(packed, "quince READY");
  assert.deepEqual(after.details.hits, [older, homed]);
  const was = hitsOf(before.text);
  const now = hitsOf(after.text);
  assert.deepEqual([...now.keys()], [older, homed]);
  for (const id of [older, homed]) assert.deepEqual(now.get(id), was.get(id), `${id}: the same row, count and snippets through its index`);
  assert.equal(after.details.searched, 2);
  assert.equal(after.details.notIndexed, 1);
  assert.match(after.text, / · Compressed · 9 matching messages/);
  assert.match(after.text, /Not searched: 1 compressed chat in that range, each either not indexed yet/);
  assert.deepEqual(filesUnder(readsDir()), [], "no unpacked copy was made");

  // A damaged compressed copy (a truncated .gz, then a cut .tar.gz) fails no search: that chat is counted as not
  // indexed, the others' hits stand.
  const gz = `${olderPath}.gz`;
  writeFileSync(gz, readFileSync(gz).subarray(0, Math.floor(statSync(gz).size / 2)));
  resetIndexCacheForTests();
  const warn = console.warn;
  console.warn = () => {};
  try {
    const cut = await search(packed, "quince READY");
    assert.deepEqual(cut.details.hits, [homed]);
    assert.deepEqual(hitsOf(cut.text).get(homed), was.get(homed));
    assert.equal(cut.details.notIndexed, 2);
    assert.match(cut.text, /Not searched: 2 compressed chats in that range, each either not indexed yet \(.*\) or with a compressed copy that couldn't be read \(Sova's server log names each such chat\)\./);
    const tar = join(dirname(home), `${homed}.tar.gz`);
    writeFileSync(tar, readFileSync(tar).subarray(0, Math.floor(statSync(tar).size / 2)));
    resetIndexCacheForTests();
    const both = await search(packed, "quince READY");
    assert.deepEqual({ hits: both.details.hits, searched: both.details.searched, notIndexed: both.details.notIndexed }, { hits: [], searched: 0, notIndexed: 3 });
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(filesUnder(readsDir()), [], "still no unpacked copy");
});
