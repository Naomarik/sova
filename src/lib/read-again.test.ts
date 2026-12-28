// Run: pnpm test src/lib/read-again.test.ts
// An open page hearing an extension's read-again (§app.extensions/read-again): which place and session it reaches, and a burst as one ask.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { noteReadAgain, onReadAgain, READ_AGAIN_SETTLE_MS } from "./read-again";

const frame = (extension: string, place: string, session?: string) => noteReadAgain({ type: "extension_read_again", extension, place: place as "session-tab", ...(session ? { session } : {}) });

test("its own place, its own session or every one; a burst is one ask per extension; none after it stops", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    let session: string | undefined = "s-1";
    const asked: string[] = [];
    const off = onReadAgain("session-tab", () => session, (id) => asked.push(id));
    frame("a", "another", "s-1");
    frame("a", "session-tab", "s-2");
    mock.timers.tick(READ_AGAIN_SETTLE_MS);
    assert.deepEqual(asked, [], "another place, another session");
    for (let i = 0; i < 5; i++) frame("a", "session-tab", "s-1");
    frame("b", "session-tab");
    assert.deepEqual(asked, [], "it settles first");
    mock.timers.tick(READ_AGAIN_SETTLE_MS);
    assert.deepEqual(asked, ["a", "b"]);
    session = undefined;
    frame("a", "session-tab", "s-1");
    frame("b", "session-tab");
    off();
    frame("a", "session-tab");
    mock.timers.tick(READ_AGAIN_SETTLE_MS);
    assert.deepEqual(asked, ["a", "b"], "waiting asks go with the listener");
  } finally {
    mock.timers.reset();
  }
});
