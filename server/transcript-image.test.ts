// Run: node scripts/run-tests.mjs server/transcript-image.test.ts. GET /api/transcript/image: one picture of a
// transcript row, through the app built in-process (no listener). A compressed chat's is
// archive-compress/read.test.ts. A throwaway PI_CODING_AGENT_DIR in the OS temp dir; ~/.pi untouched.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { TranscriptItem } from "../shared/protocol";

const agentDir = realpathSync(mkdtempSync(join(tmpdir(), "sova-image-")));
process.env.PI_CODING_AGENT_DIR = agentDir;
const sessionsDir = join(agentDir, "sessions", "--tmp-image--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });

const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { canonicalPath } = await import("./paths");
const { setChatRouter } = await import("./chat-handle");
const { readBranch } = await import("./harness/pi/reader");
const { clearRowsCache, pageAboveForTests } = await import("./transcript-rows");
const { transcriptImage } = await import("./transcript-image");

after(() => {
  setChatRouter(null);
  rmSync(agentDir, { recursive: true, force: true });
});

const T = "2026-09-28T00:00:00.000Z";
/** Bytes that are no text: a decode that went through a string would change them. */
const bytes = (n: number) => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0x00, 0xfe, n]);
const picture = (data: Buffer, mimeType: string) => ({ type: "image", data: data.toString("base64"), mimeType });
const message = (id: string, parentId: string | null, m: Record<string, unknown>) => ({ type: "message", id, parentId, timestamp: T, message: { timestamp: 0, ...m } });

const LINES = [
  { type: "session", version: 3, id: "image", timestamp: T, cwd: agentDir },
  message("u1", null, { role: "user", content: [{ type: "text", text: "look" }, picture(bytes(1), "image/png"), picture(bytes(2), "image/jpeg")] }),
  message("taken-back", "u1", { role: "user", content: [picture(bytes(9), "image/png")] }),
  message("c1", "u1", { role: "assistant", stopReason: "toolUse", content: [{ type: "toolCall", id: "t1", name: "read", arguments: { path: "a.webp" } }] }),
  message("r1", "c1", { role: "toolResult", toolCallId: "t1", toolName: "read", isError: false, content: [picture(bytes(3), "image/webp"), picture(Buffer.from("<svg onload='x()'/>"), "image/svg+xml"), picture(Buffer.from("<script>"), "text/html")] }),
];
const UNSAVED = message("r2", "r1", { role: "user", content: [picture(bytes(4), "image/gif")] });
const file = (name: string, lines: unknown[]) => {
  const path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${name}.jsonl`));
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  return path;
};
const path = file("image", LINES);
const get = (params: Record<string, string>, headers: Record<string, string> = {}) => app.request(`/api/transcript/image?${new URLSearchParams({ path, ...params })}`, { headers });
const keysOf = async (row: string) => {
  const res = await app.request(`/api/transcript?view=light&path=${encodeURIComponent(path)}`);
  return ((await res.json()) as { items: TranscriptItem[] }).items.find((r) => r.id === row)!.imageKeys!;
};

for (const paged of [false, true])
  test(`each picture by its row and place, with its stored type (${paged ? "a long chat, read in pages" : "a chat held whole"})`, async () => {
    pageAboveForTests(paged ? 1 : 0);
    clearRowsCache();
    for (const [row, i, n, mime] of [["u1", 0, 1, "image/png"], ["u1", 1, 2, "image/jpeg"], ["r1", 0, 3, "image/webp"]] as const) {
      const res = await get({ row, i: String(i) });
      assert.deepEqual([res.status, res.headers.get("content-type"), Buffer.from(await res.arrayBuffer())], [200, mime, bytes(n)], `${row} ${i}`);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff");
      assert.equal(res.headers.get("cache-control"), "private, max-age=31536000, immutable");
      assert.equal(res.headers.get("etag"), `"${(await keysOf(row))[i]}"`, "the light row's key");
    }
  });

test("a picture the browser already holds is not sent again; another key is", async () => {
  const [key] = await keysOf("u1");
  for (const held of [`"${key}"`, `W/"${key}"`, `"other", "${key}"`]) {
    const res = await get({ row: "u1", i: "0" }, { "If-None-Match": held });
    assert.deepEqual([res.status, res.headers.get("etag"), (await res.arrayBuffer()).byteLength], [304, `"${key}"`, 0], held);
  }
  assert.equal((await get({ row: "u1", i: "0" }, { "If-None-Match": '"other"' })).status, 200);
});

test("a document that can run is refused, never served", async () => {
  for (const i of ["1", "2"]) {
    const res = await get({ row: "r1", i });
    assert.equal(res.status, 415);
    assert.match(res.headers.get("content-type")!, /^application\/json/);
    assert.doesNotMatch(await res.text(), /svg|script/);
  }
});

test("no such picture: 404; an ask that names none: 400; a path outside the sessions: refused", async () => {
  for (const [row, i] of [["u1", "2"], ["c1:0", "0"], ["nope", "0"], ["taken-back", "0"]] as const) assert.equal((await get({ row, i })).status, 404, `${row} ${i}`);
  for (const bad of [{ row: "u1" }, { i: "0" }, { row: "u1", i: "-1" }, { row: "u1", i: "1.5" }, { row: "u1", i: "x" }, { row: "u1", i: "" }] as Record<string, string>[]) assert.equal((await get(bad)).status, 400, JSON.stringify(bad));
  assert.equal((await get({ path: "/etc/passwd", row: "u1", i: "0" })).status, 400);
  assert.equal((await get({ path: join(sessionsDir, "gone.jsonl"), row: "u1", i: "0" })).status, 404);
});

test("a hosted chat's newest row, not on disk yet, comes from its runtime", async () => {
  assert.equal((await get({ row: "r2", i: "0" })).status, 404, "nobody holds the chat");
  const branch = await readBranch(file("runtime", [...LINES, UNSAVED]));
  const asked: string[] = [];
  setChatRouter({ get: (p: string) => (p === path ? { branch: async () => (asked.push(p), branch) } : undefined), all: () => [] } as never);
  const res = await get({ row: "r2", i: "0" });
  assert.deepEqual([res.status, res.headers.get("content-type"), Buffer.from(await res.arrayBuffer())], [200, "image/gif", bytes(4)]);
  assert.equal((await get({ row: "u1", i: "0" })).status, 200);
  assert.deepEqual(asked, [path], "a saved row never asks the runtime");
  setChatRouter(null);
});

test("a long chat's picture costs its own entry's bytes, not the file's", async () => {
  const lines: any[] = [LINES[0], LINES[1]];
  for (let i = 0; i < 200; i++) lines.push(message(`m${i}`, lines.at(-1).id, { role: "user", content: [{ type: "text", text: "q".repeat(5000) }] }));
  const long = file("long", lines);
  pageAboveForTests(1);
  clearRowsCache();
  const read = { bytes: 0, looks: 0 };
  assert.deepEqual(Buffer.from((await transcriptImage(long, "u1", 1, { read }))!.bytes()), bytes(2));
  assert.ok(read.bytes > 0 && read.bytes < 5000, `${read.bytes} bytes read`);
});
