// Run: pnpm test -- src/lib/frame-size.test.ts. The most one chat message may carry, as the page
// measures it before anything goes (§chat.composer/message-limit).
import assert from "node:assert/strict";
import { test } from "node:test";
import { CHAT_FRAME_MAX_BYTES } from "../../shared/chat-frame";
import { ANSWER_TOO_BIG, frameTooBig, TOO_BIG_TO_SEND } from "./frame-size";

test("the composer's refusal says the decided words, the number from the one constant; a dialog's says where its answer is", () => {
  assert.equal(TOO_BIG_TO_SEND, `That message is too big to send (over ${CHAT_FRAME_MAX_BYTES / (1024 * 1024)} MB). It's still in the composer.`);
  assert.match(TOO_BIG_TO_SEND, /\(over \d+ MB\)/, "a whole number of MB, from the one constant");
  assert.equal(ANSWER_TOO_BIG, `That answer is too big to send (over ${CHAT_FRAME_MAX_BYTES / (1024 * 1024)} MB). The dialog is still open.`);
});

test("frameTooBig: over the limit exactly when the frame's UTF-8 JSON is over it, at every width of character and both counting edges", () => {
  // Each character's UTF-8 width: 1, 2, 3, 4 (a surrogate pair), and a lone surrogate JSON escapes to 6.
  const chars = ["a", "\u00e9", "\u4e2d", "\u{1F600}", "\ud800"];
  const max = 3_000;
  const bytes = (f: unknown) => Buffer.byteLength(JSON.stringify(f), "utf8"); // an oracle that isn't the rule's own counter
  const base = { type: "steer", clientId: "c1", text: "" };
  const overhead = bytes(base);
  for (const ch of chars) {
    const w = bytes({ ...base, text: ch }) - overhead;
    // Counts of the character around max/3 UTF-16 units of frame (where counting starts), and around max bytes (the limit).
    const third = Math.floor((max / 3 - JSON.stringify(base).length) / JSON.stringify(ch).slice(1, -1).length);
    const limit = Math.floor((max - overhead) / w);
    for (const n of [third - 1, third, third + 1, limit - 1, limit, limit + 1]) {
      const f = { ...base, text: ch.repeat(Math.max(0, n)) };
      assert.equal(frameTooBig(f, max), bytes(f) > max, `${JSON.stringify(ch)} × ${n}: ${bytes(f)} bytes`);
    }
  }
  // At the limit itself it goes; one byte over, it stays.
  const at = { ...base, text: "a".repeat(max - overhead) };
  assert.equal(bytes(at), max);
  assert.equal(frameTooBig(at, max), false);
  assert.equal(frameTooBig({ ...at, text: `${at.text}a` }, max), true);
});

test("frameTooBig: the real limit (CHAT_FRAME_MAX_BYTES) is of frame, not of text", () => {
  const overhead = Buffer.byteLength(JSON.stringify({ type: "steer", clientId: "c1", text: "" }));
  const text = "a".repeat(CHAT_FRAME_MAX_BYTES - overhead);
  assert.equal(frameTooBig({ type: "steer", clientId: "c1", text }), false);
  assert.equal(frameTooBig({ type: "steer", clientId: "c12", text }), true, "one byte of id more");
  // Two-byte characters: half as many fit.
  assert.equal(frameTooBig({ type: "steer", clientId: "c1", text: "\u00e9".repeat(CHAT_FRAME_MAX_BYTES / 2) }), true);
});
