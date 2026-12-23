// Run: pnpm test src/lib/session-file.test.ts
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { FILES_OPEN_THERE } from "../../shared/document-files";
import { closeMarkdown, markdownViewer } from "./markdown-viewer";
import { noteHost, resetHosts } from "./mesh";
import { openSessionFile } from "./session-file";
import { toasts } from "./ui-state";

const asked: string[] = [];
const real = globalThis.fetch;
const answer = (status: number, body: unknown) => {
  globalThis.fetch = (async (url: unknown) => (asked.push(String(url)), new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }))) as typeof fetch;
};
afterEach(() => {
  globalThis.fetch = real;
  asked.length = 0;
  closeMarkdown();
  resetHosts();
});
const said = () => toasts().map((t) => t.text ?? "").at(-1);

test("a document opens under its name, shown by its type: a table stays plain text", async () => {
  answer(200, { path: "/w/a b.csv", text: "x,*y*" });
  await openSessionFile("/s/1.jsonl", "a b.csv", null);
  assert.deepEqual(asked, ["/api/sessions/file?path=%2Fs%2F1.jsonl&file=a%20b.csv"]);
  const v = markdownViewer()!;
  assert.deepEqual([v.title, v.subtitle, v.shape.kind], ["a b.csv", "/w/a b.csv", "text"]);
  answer(200, { path: "/w/a.md", text: "# A" });
  await openSessionFile("/s/1.jsonl", "a.md", null);
  assert.equal(markdownViewer()!.shape.kind, "markdown");
});

test("a refusal is a toast with its reason; the window stays shut", async () => {
  answer(404, { error: "It is no longer on disk." });
  await openSessionFile("/s/1.jsonl", "/w/a.md", null);
  assert.equal(said(), "Couldn't open that file. It is no longer on disk.");
  assert.equal(markdownViewer(), null);
});

test("a chat on another computer opens nothing and asks no computer", async () => {
  answer(200, { path: "/w/a.md", text: "# A" });
  noteHost("/far/1.jsonl", "peer-b");
  await openSessionFile("/far/1.jsonl", "/w/a.md", null);
  assert.deepEqual(asked, []);
  assert.equal(said(), `Couldn't open that file. ${FILES_OPEN_THERE}`);
  assert.equal(markdownViewer(), null);
});
