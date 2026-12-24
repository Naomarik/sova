// Test-only: waits until a server started in this process has made its chat router, which registers who runs
// (server/chat-host.ts): a test's stand-ins for running chats hold only from then on. The health read says "starting"
// only until the driver is chosen, which is earlier.
import assert from "node:assert/strict";

const UNSET = { chat: "no router yet", process: "" };

/** Call before the server is imported; await the answer once it listens. */
export async function chatRouterUp(): Promise<() => Promise<void>> {
  const { extensionPasses } = await import("./extension-pass");
  extensionPasses.register({ chatAt: () => UNSET });
  return async () => {
    for (let i = 0; i < 2400 && extensionPasses.chatAt("") === UNSET; i++) await new Promise((r) => setTimeout(r, 50));
    assert.notEqual(extensionPasses.chatAt(""), UNSET, "the server's chat router is up");
  };
}
