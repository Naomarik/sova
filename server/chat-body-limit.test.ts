// The chat cap on the HTTP roads into a chat (server/chat-body-limit.ts): over CHAT_BODY_MAX_BYTES each answers 413
// with its sentence before reading the body; at it, the route's own answer. PUT /api/sessions/draft has no cap.
import { dropScratchAgentDir } from "./testing/scratch-agent-dir"; // first: before any product module
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { CHAT_BODY_MAX_BYTES, CHAT_BODY_TOO_BIG_TEXT } from "./chat-body-limit";

const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
after(() => dropScratchAgentDir());

const ROADS: [string, string][] = [
  ["POST", "/api/chat/frames?path=nope"],
  ["POST", "/api/chat/action?path=nope"],
  ["POST", "/api/sessions"],
  ["POST", "/api/sessions/prompt"],
  ["POST", "/api/session-groups/g1/prompt"],
];
/** A JSON body of exactly `bytes` bytes. */
const bodyOf = (bytes: number) => {
  const head = '{"text":"';
  return head + "x".repeat(bytes - head.length - 2) + '"}';
};
const send = (method: string, path: string, body: string) =>
  app.request(path, { method, headers: { "content-type": "application/json", "content-length": String(Buffer.byteLength(body)) }, body });

test("each road into a chat: one byte over the cap is 413 with the sentence; at the cap, the route answers itself", async () => {
  const over = bodyOf(CHAT_BODY_MAX_BYTES + 1);
  const at = bodyOf(CHAT_BODY_MAX_BYTES);
  for (const [method, path] of ROADS) {
    const r = await send(method, path, over);
    assert.equal(r.status, 413, `${method} ${path}`);
    assert.deepEqual(await r.json(), { error: CHAT_BODY_TOO_BIG_TEXT });
    const ok = await send(method, path, at);
    assert.notEqual(ok.status, 413, `${method} ${path} at the cap`);
    assert.ok(ok.status < 500, `${method} ${path} at the cap: ${ok.status}`);
  }
});

test("a body with no length given is counted as it streams: over the cap is 413 still", async () => {
  const over = bodyOf(CHAT_BODY_MAX_BYTES + 1);
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(new TextEncoder().encode(over));
      c.close();
    },
  });
  const r = await app.request("/api/sessions/prompt", { method: "POST", headers: { "content-type": "application/json", "transfer-encoding": "chunked" }, body: stream, duplex: "half" } as RequestInit);
  assert.equal(r.status, 413);
});

test("PUT /api/sessions/draft has no cap: a kept draft over it is never 413", async () => {
  const r = await send("PUT", "/api/sessions/draft", bodyOf(CHAT_BODY_MAX_BYTES + 1));
  assert.notEqual(r.status, 413);
});
