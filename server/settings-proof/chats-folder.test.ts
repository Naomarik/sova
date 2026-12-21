// Run: pnpm test -- server/settings-proof/chats-folder.test.ts
// Settings → General's Move Chats, proven at its one effect (al_1 a3; the binding is
// settings-proof/bindings/chats-folder.test.helper.ts): the chats move to the folder chosen, and new chats are written
// there once the move switches. Its own file because the proof world's chats folder is set by SOVA_CHAT_HOMES, which
// refuses every move: here it is the one the state root's marker names, as on a computer, and the move is the server's
// own, in this process, to its switch. settings-proof/bindings.test.ts checks this file holds the proveOneEffect call.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";

delete process.env.SOVA_CHAT_HOMES;
const first = join(scratchAgentDir, "chats-first");
mkdirSync(first, { recursive: true });
writeFileSync(join(scratchAgentDir, "sova", "chat-homes.json"), JSON.stringify({ v: 1, homes: first }));
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

const { SETTINGS } = await import("../../shared/settings");
const { proveAction, proveOneEffect } = await import("./engine.test.helper");
const { MOVE_CHATS, MOVE_PLACE } = await import("./bindings/chats-folder.test.helper");
const { proofEnv } = await import("./harness.test.helper");
const env = await proofEnv(scratchAgentDir);
after(() => dropScratchAgentDir());

test("Move Chats moves the chats to the folder chosen, and new chats are written there once it switches; a folder that isn't a full path, or none, is refused", async () => {
  const fails = await proveOneEffect(SETTINGS["general.move-chats"], "new-chats", "server/chat-homes/move-routes.ts", MOVE_CHATS, MOVE_PLACE, env);
  assert.deepEqual(fails, []);
});

test("Move Chats asks first, in the dialog's words: declined, the chats stay where they are; accepted, they move", async () => {
  const fails = await proveAction(SETTINGS["general.move-chats"], { ...MOVE_CHATS, places: { "new-chats": MOVE_PLACE } }, env);
  assert.deepEqual(fails, []);
});
