// The server's view of the project mode approval store: the same file the chats' mode extension reads.
// Uses a throwaway PI_CODING_AGENT_DIR in the OS temp dir; ~/.pi is never read or written.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const base = mkdtempSync(join(tmpdir(), "sova-approvals-"));
const agentDir = join(base, "agent");
mkdirSync(agentDir);
process.env.PI_CODING_AGENT_DIR = agentDir;
delete process.env.SOVA_CHAT_STATE_ROOT;
after(() => rmSync(base, { recursive: true, force: true }));

const { approvalsFile, approvalsOf, isApproved, recordApproval } = await import("./project-mode-approvals");
const { moveModeApprovals } = await import("./extension-mode-approvals");
const store = await import("../pi-config/extensions/mode/project-tools-approval.ts");

test("the server and the mode extension resolve one file, in the state root", () => {
  assert.equal(approvalsFile(), join(agentDir, "sova", "project-mode-approvals.json"));
  assert.equal(store.approvalsFile(), approvalsFile());
});

test("an approval the server records is what the extension's check sees", () => {
  const root = join(base, "repo");
  mkdirSync(root);
  const hash = "c".repeat(64);
  assert.equal(isApproved(root, "release-check", hash), false);
  assert.equal(store.isApproved(root, "release-check", hash), false);
  recordApproval(root, "release-check", hash, "overseer");
  assert.equal(isApproved(root, "release-check", hash), true);
  assert.equal(store.isApproved(root, "release-check", hash), true, "the chat process reads the same approval");
  assert.deepEqual(approvalsOf(root, "release-check").map((r) => r.by), ["overseer"]);
  assert.equal(isApproved(root, "release-check", "d".repeat(64)), false);
  assert.equal(isApproved(root, "no-tools", ""), true);
});

test("what an extension's approval did to its modes' approvals is undone alone: one somebody else made meanwhile stays", () => {
  const [a, b, c] = ["a", "b", "c"].map((x) => x.repeat(64)) as [string, string, string];
  for (const [ext, carries] of [["kept", true], ["left", false]] as const) {
    const root = `ext:${ext}`;
    // As many as are kept, so a new one pushes the oldest out, and the new version is one approved long ago.
    for (let i = 0; i < 7; i++) recordApproval(root, "look", String(i).repeat(64), "user");
    recordApproval(root, "look", a, "overseer");
    recordApproval(root, "peek", a, "user");
    const was = approvalsOf(root, "look");
    for (const hash of ["0".repeat(64), b]) {
      const back = moveModeApprovals(ext, [{ id: "look", hash }], carries);
      assert.equal(isApproved(root, "look", hash), carries);
      back();
      assert.deepEqual([approvalsOf(root, "look"), approvalsOf(root, "peek").length], [was, 1]);
    }
    const back = moveModeApprovals(ext, [{ id: "look", hash: b }], carries);
    recordApproval(root, "look", c, "user");
    back();
    assert.deepEqual(approvalsOf(root, "look").map((r) => r.hash), [c, ...was.slice(0, 7).map((r) => r.hash)]);
    assert.equal(isApproved(root, "look", b), false);
  }
});
