// What a chat frame must look like to be read (server/ws.ts, POST /api/chat/frames), and the two caps.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CHAT_FRAME_MAX_BYTES, parseChatClientMessage, WATCH_FRAME_MAX_BYTES } from "./chat-frame";

describe("parseChatClientMessage", () => {
  test("an object with a string type is the frame itself, whatever the type names", () => {
    for (const frame of [{ type: "prompt", text: "hi", clientId: "c1" }, { type: "" }, { type: "no_such_kind", extra: [1] }]) {
      assert.equal(parseChatClientMessage(frame), frame);
    }
  });

  test("anything else is null: no type, a non-string type, a non-object, an array", () => {
    const refused: unknown[] = [null, undefined, 0, 7, "prompt", true, [], [{ type: "prompt" }], {}, { text: "hi" }, { type: 1 }, { type: null }, { type: ["prompt"] }, { type: { s: "prompt" } }];
    for (const raw of refused) assert.equal(parseChatClientMessage(raw), null, JSON.stringify(raw));
  });

  test("a type inherited rather than its own still counts as the frame's (JSON never makes one)", () => {
    const frame = Object.create({ type: "prompt" }) as object;
    assert.equal(parseChatClientMessage(frame), frame);
  });
});

describe("caps", () => {
  test("a chat message may carry 16 MiB (Bun's own server ceiling, docs/bun-quirks.md ws-max-payload); a read-only socket 4 KiB", () => {
    assert.equal(CHAT_FRAME_MAX_BYTES, 16 * 1024 * 1024);
    assert.equal(WATCH_FRAME_MAX_BYTES, 4 * 1024);
  });
});
