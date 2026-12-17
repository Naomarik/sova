// Sova's stand-in `node` for a chat on a computer without Node (server/chat-runtime/chat-node.ts): where it is written,
// that it is rewritten only when it would change, and that it sits last on a chat's PATH, so a computer's own `node`
// is always found first. What the wrapper does with its arguments runs it: chat-node.integration.test.ts.
import assert from "node:assert/strict";
import { lstatSync, mkdtempSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { chatNodePath, chatNodeScript, writeChatNode } from "./chat-node";
import { chatEnv } from "./supervisor";

const root = mkdtempSync(join(tmpdir(), "sova-chat-node-"));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const fresh = () => join(root, `agent-${++n}`);
const link = (agentDir: string) => join(dirname(chatNodePath(agentDir)), "bun", "node");

test("the wrapper is an executable `node` under the agent dir, beside a link named node to Sova's Bun", () => {
  const agentDir = fresh();
  const file = writeChatNode(agentDir, "/opt/bun/bin/bun");
  assert.equal(file, join(agentDir, "sova", "node", "node"));
  assert.equal(statSync(file!).mode & 0o777, 0o755);
  assert.equal(readFileSync(file!, "utf8"), chatNodeScript(link(agentDir), "/opt/bun/bin/bun"));
  assert.equal(readlinkSync(link(agentDir)), "/opt/bun/bin/bun");
});

test("written again only when it would change: the same Bun leaves both alone, another Bun replaces both", () => {
  const agentDir = fresh();
  const file = writeChatNode(agentDir, "/opt/bun/bin/bun")!;
  const before = [statSync(file).ino, lstatSync(link(agentDir)).ino];
  writeChatNode(agentDir, "/opt/bun/bin/bun");
  assert.deepEqual([statSync(file).ino, lstatSync(link(agentDir)).ino], before);
  writeChatNode(agentDir, "/srv/sova/bun");
  assert.equal(readlinkSync(link(agentDir)), "/srv/sova/bun");
  assert.equal(readFileSync(file, "utf8"), chatNodeScript(link(agentDir), "/srv/sova/bun"));
  // A wrapper someone changed is put back.
  writeFileSync(file, "#!/bin/sh\nexit 1\n");
  writeChatNode(agentDir, "/srv/sova/bun");
  assert.equal(readFileSync(file, "utf8"), chatNodeScript(link(agentDir), "/srv/sova/bun"));
});

test("an agent dir that can't be written: null, never a throw", () => {
  const blocked = join(root, "a-file");
  writeFileSync(blocked, "");
  assert.equal(writeChatNode(blocked, "/opt/bun/bin/bun"), null);
});

test("a chat's PATH: the wrapper's folder last, after the server's own; left out when it can't be written", () => {
  const agentDir = fresh();
  const env = chatEnv({ serverEnv: { PATH: "/usr/local/bin:/usr/bin" }, bun: "/opt/bun/bin/bun", claude: "/home/u/.local/bin/claude", home: "/home/u", agentDir });
  assert.equal(env.PATH, `/opt/bun/bin:/home/u/.local/bin:/usr/local/bin:/usr/bin:${join(agentDir, "sova", "node")}`);
  const blocked = join(root, "not-a-dir");
  writeFileSync(blocked, "");
  assert.equal(chatEnv({ serverEnv: { PATH: "/usr/bin" }, bun: "/opt/bun/bin/bun", home: "/home/u", agentDir: blocked }).PATH, "/opt/bun/bin:/usr/bin");
});
