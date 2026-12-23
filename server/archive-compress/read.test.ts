// A compressed archived chat reads as it did before it was compressed (§app.session-list/archive-compression):
// the pane's rows (the tail, then before= pages up to the first row, view=light, a tool row's content, a jump's
// from=), and the Overseer's whole-transcript read, through server/archive-compress/read.ts's checked unpacked
// copy. Both kinds: an older chat (its file gzipped where it was, under the agent dir's sessions) and a chat
// with a home (one tar.gz, a helper's file in it). Nothing of the chat is written: its conversation's place,
// its compressed file and compressed-sessions.json stay as compressing left them. Throwaway agent dir and
// homes root; ~/.pi untouched.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import type { TranscriptItem, TranscriptRows } from "../../shared/protocol";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "sova-compressed-read-")));
const agentDir = join(scratch, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.SOVA_CHAT_HOMES = join(scratch, "homes");
const sessionsDir = join(agentDir, "sessions", "--tmp-compressed-read--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
after(() => rmSync(scratch, { recursive: true, force: true }));

const { buildApp } = await import("../app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { compressChat } = await import("./compress");
const { compressedRowAt, compressedRowOfId, storeFile } = await import("./store");
const { readablePath, readsDir, sweepReads, CompressedReadError } = await import("./read");
const { allRows } = await import("../transcript-rows");
const { getSessionSummary, listedSession, listedSessionAt } = await import("../sessions-index");
const { pathOfId } = await import("../session-prompt");
const { ensureChatHome } = await import("../chat-homes/root");
const { canonicalPath } = await import("../paths");

const T = "2026-09-28T00:00:00.000Z";
/** 120 turns of ~6 KB, every 10th with a tool call and its result: far more than one tail. */
function conversation(id: string): string {
  const lines: unknown[] = [{ type: "session", version: 3, id, timestamp: T, cwd: "/tmp" }];
  let parent: string | null = null;
  const push = (e: Record<string, unknown>) => {
    lines.push({ ...e, parentId: parent, timestamp: T });
    parent = e.id as string;
  };
  for (let i = 0; i < 120; i++) {
    push({ type: "message", id: `u${i}`, message: { role: "user", content: [{ type: "text", text: `ask ${i} ${"q".repeat(3000)}` }, ...(i === 7 ? [{ type: "image", data: Buffer.from("picture 7").toString("base64"), mimeType: "image/png" }] : [])], timestamp: 0 } });
    if (i % 10 === 5) {
      push({ type: "message", id: `c${i}`, message: { role: "assistant", content: [{ type: "toolCall", id: `t${i}`, name: "bash", arguments: { command: `ls ${i}` } }], stopReason: "toolUse", timestamp: 0 } });
      push({ type: "message", id: `r${i}`, message: { role: "toolResult", toolCallId: `t${i}`, toolName: "bash", content: [{ type: "text", text: `out ${i} `.repeat(300) }], isError: false, timestamp: 0 } });
    }
    push({ type: "message", id: `a${i}`, message: { role: "assistant", content: [{ type: "text", text: `answer ${i} ${"a".repeat(3000)}` }], provider: "anthropic", model: "m", api: "anthropic-messages", stopReason: "stop", timestamp: 0 } });
  }
  return lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
}

async function get(route: string, params: Record<string, string>): Promise<{ status: number; body: any }> {
  const res = await app.request(`${route}?${new URLSearchParams(params).toString()}`);
  return { status: res.status, body: await res.json() };
}

/** What the pane reads: the tail, then before= pages up to the first row. */
async function scrollToTop(path: string): Promise<{ list: TranscriptItem[]; pages: number }> {
  const tail = await get("/api/transcript", { path, tail: "1", wire: "2" });
  assert.equal(tail.status, 200, JSON.stringify(tail.body));
  let list = (tail.body as TranscriptRows).items;
  let older = (tail.body as TranscriptRows).older;
  let pages = 0;
  while (older > 0) {
    const r = await get("/api/transcript", { path, before: list[0]!.id, wire: "2" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    list = [...(r.body as TranscriptRows).items, ...list];
    older = (r.body as TranscriptRows).older;
    pages++;
  }
  return { list, pages };
}

/** Everything the reads below compare, taken before the chat is compressed. */
async function readings(path: string) {
  const top = await scrollToTop(path);
  const light = await get("/api/transcript", { path, view: "light" });
  const tool = await get("/api/transcript/tool", { path, ids: "c5,r5" });
  const jump = await get("/api/transcript", { path, from: "u7" });
  const whole = await get("/api/transcript", { path });
  return { top, light: light.body, tool: tool.body, jump: jump.body, whole: whole.body, overseer: await allRows(path) };
}

const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const stamp = (file: string) => {
  const st = statSync(file);
  return `${sha(file)}:${st.size}:${st.mtimeMs}`;
};
/** Every file under `dir` (relative), to show nothing else appeared or changed. */
function tree(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const visit = (d: string) => {
    for (const n of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, n.name);
      if (n.isDirectory()) visit(p);
      else out.set(p.slice(dir.length), stamp(p));
    }
  };
  if (existsSync(dir)) visit(dir);
  return out;
}

const row = (id: string, path: string) => ({ id, path, title: "T", cwd: "/tmp", createdAt: T, lastActiveAt: T, model: null, live: null, busy: false, origin: "web", archived: true }) as any;

for (const kind of ["files", "home"] as const) {
  describe(`a compressed archived chat (${kind === "files" ? "an older chat, gzipped where it was" : "a chat with a home, one tar.gz"})`, () => {
    const id = kind === "files" ? "019a0000-0000-7000-8000-00000000f001" : "019a0000-0000-7000-8000-00000000a001";
    let path = "";
    let helper = "";
    let before: Awaited<ReturnType<typeof readings>>;
    let packed = "";
    let outside: Map<string, string>;

    test("compressing it leaves no conversation on disk", async () => {
      if (kind === "files") path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
      else {
        const home = ensureChatHome(id);
        mkdirSync(join(home, "sessions"), { recursive: true });
        path = canonicalPath(join(home, "sessions", `2026-09-28T00-00-00-000Z_${id}.jsonl`));
        helper = join(home, "sessions", "2026-09-28T00-00-01-000Z_019a0000-0000-7000-8000-00000000a0b1.jsonl");
        writeFileSync(helper, conversation("019a0000-0000-7000-8000-00000000a0b1"));
      }
      writeFileSync(path, conversation(id));
      before = await readings(path);
      assert.ok(before.top.pages > 0, "the tail alone doesn't reach the first row");
      const e = await compressChat(row(id, path), [], "user");
      packed = e.kind === "home" ? e.archive! : e.files![0]!.gz;
      assert.equal(existsSync(path), false);
      outside = new Map([[packed, stamp(packed)], [storeFile(), stamp(storeFile())]]);
      // Every file where conversations live: the agent dir's sessions and the homes root.
      for (const [p, s] of [...tree(join(agentDir, "sessions")), ...tree(join(scratch, "homes"))]) outside.set(p, s);
    });

    test("the pane opens it and scrolls up to the first row: the same rows, pages and answers as before", async () => {
      const top = await scrollToTop(path);
      assert.deepEqual(top.list, before.top.list);
      assert.equal(top.list[0]!.id, before.top.list[0]!.id);
      assert.equal(top.pages, before.top.pages);
      // A new build of the rows: a new `set` id (LightTranscript), everything else as it was.
      assert.deepEqual({ ...(await get("/api/transcript", { path, view: "light" })).body, set: "" }, { ...before.light, set: "" }, "view=light");
      assert.deepEqual((await get("/api/transcript/tool", { path, ids: "c5,r5" })).body, before.tool, "a tool row's content");
      const picture = await app.request(`/api/transcript/image?${new URLSearchParams({ path, row: "u7", i: "0" })}`);
      assert.deepEqual([picture.status, Buffer.from(await picture.arrayBuffer()).toString()], [200, "picture 7"], "a message's picture");
      assert.deepEqual((await get("/api/transcript", { path, from: "u7" })).body, before.jump, "a jump's from=");
      assert.deepEqual((await get("/api/transcript", { path })).body, before.whole, "the whole branch");
    });

    test("the reads find it by id and path through their own opt-in; the shared lookups every writer uses still don't", async () => {
      assert.equal(compressedRowOfId(id)?.path, path);
      assert.equal(compressedRowAt(path)?.compressed, true);
      assert.deepEqual(await allRows(await readablePath(path)), before.overseer, "the Overseer's rows (host.transcript reads through readablePath)");
      // A send, a label, a queue wake… resolve through these: they find nothing, as before compression was readable.
      assert.equal(await pathOfId(id), null);
      assert.equal(await getSessionSummary(path), null);
      assert.equal(await listedSession(id), undefined);
      assert.equal(await listedSessionAt(path), undefined);
    });

    if (kind === "home")
      test("a helper's conversation in the compressed home reads as it was", async () => {
        const copy = await readablePath(helper);
        assert.notEqual(copy, helper);
        assert.equal(readFileSync(copy, "utf8"), conversation("019a0000-0000-7000-8000-00000000a0b1"));
      });

    test("nothing of the chat is written: its place, its compressed file and the store are as compressing left them", () => {
      assert.equal(existsSync(path), false, "never unpacked in place");
      if (helper) assert.equal(existsSync(helper), false);
      const now = new Map([[packed, stamp(packed)], [storeFile(), stamp(storeFile())]]);
      for (const [p, s] of [...tree(join(agentDir, "sessions")), ...tree(join(scratch, "homes"))]) now.set(p, s);
      assert.deepEqual(now, outside);
      for (const p of tree(readsDir()).keys()) assert.ok(!p.endsWith(".tmp"), `no half-made copy: ${p}`);
    });

    test("an act on it is refused as an archived chat's (every read and act: view.test.ts)", async () => {
      const res = await app.request("/api/sessions/auto-title", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ paths: [path], redo: true }) });
      assert.equal(res.status, 409);
      assert.deepEqual(await res.json(), { error: "That session is archived; unarchive it first.", code: "archived" });
    });

    test("an idle copy is swept, and the next read makes it again", async () => {
      assert.ok(sweepReads(Date.now() + 60 * 60_000) > 0);
      assert.equal(tree(readsDir()).size, 0);
      assert.deepEqual((await scrollToTop(path)).list, before.top.list);
    });
  });
}

describe("a compressed file that doesn't read back as recorded", () => {
  test("is refused with a sentence and leaves no copy; the compressed file is not touched", async () => {
    const id = "019a0000-0000-7000-8000-00000000e001";
    const path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
    writeFileSync(path, conversation(id));
    const e = await compressChat(row(id, path), [], "user");
    const gz = e.files![0]!.gz;
    // Another conversation's bytes, gzipped validly: only the recorded hash can tell.
    const other = join(scratch, "other.jsonl");
    writeFileSync(other, conversation("019a0000-0000-7000-8000-00000000e002"));
    const { gzipSync } = await import("node:zlib");
    writeFileSync(gz, gzipSync(readFileSync(other)));
    const tampered = stamp(gz);
    const r = await get("/api/transcript", { path, tail: "1" });
    assert.equal(r.status, 404);
    assert.match(r.body.error, /doesn't read back as it was compressed/);
    await assert.rejects(readablePath(path), CompressedReadError);
    assert.equal(stamp(gz), tampered);
    assert.equal(existsSync(path), false);
    for (const p of tree(join(readsDir(), id)).keys()) assert.fail(`a copy was left: ${p}`);
  });
});

