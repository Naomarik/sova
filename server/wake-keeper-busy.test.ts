// The wake keeper's busy folders (wake-keeper-live.ts busyWakeDirs): for each chat and worker with a process, exactly
// the SOVA_WAKE_DIR chat-host.ts gave it at its spawn (wakeDirFor of its chat id), so a running worker's folder is never
// skipped. A throwaway PI_CODING_AGENT_DIR and homes root.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const scratch = mkdtempSync(join(tmpdir(), "sova-wake-busy-"));
process.env.PI_CODING_AGENT_DIR = join(scratch, "agent");
process.env.SOVA_CHAT_HOMES = join(scratch, "homes");
after(() => rmSync(scratch, { recursive: true, force: true }));

const { ensureChatHome, chatHome } = await import("./chat-homes/root");
const { registerHomeMember } = await import("./chat-homes/records");
const { wakeDir, wakeDirFor } = await import("./wake-keeper");
const { busyWakeDirs } = await import("./wake-keeper-live");

const PARENT = "019a0000-0000-7000-8000-0000000000a1";
const WORKER = "019a0000-0000-7000-8000-0000000000a2"; // its own session file is not in the parent's home
const MEMBER = "019a0000-0000-7000-8000-0000000000a3"; // a member's member: still the root's home
const LOOSE = "019a0000-0000-7000-8000-0000000000a4"; // a chat with no home

test("busy folders are exactly the wake folders the processes were spawned with: a worker's and its members' are the root chat's home's", () => {
  ensureChatHome(PARENT);
  registerHomeMember(WORKER, PARENT);
  registerHomeMember(MEMBER, WORKER);
  const parentWakes = join(chatHome(PARENT), "wakes");
  for (const id of [PARENT, WORKER, MEMBER]) assert.equal(wakeDirFor(id), parentWakes, `${id}'s SOVA_WAKE_DIR at its spawn`);
  assert.deepEqual([...busyWakeDirs([WORKER])], [parentWakes], "a running worker alone keeps its root's home's folder busy");
  assert.deepEqual([...busyWakeDirs([MEMBER, LOOSE])].sort(), [parentWakes, wakeDir()].sort(), "and a chat with no home, the state root's");
  assert.deepEqual([...busyWakeDirs([])], [], "nothing running: nothing busy");
});
