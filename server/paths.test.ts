// The agent dir reached through a link, as every agent dir under /var or /tmp is on a Mac (/var is /private/var),
// with no sessions/ folder yet: the sessions dir and a session file not written yet must take the spelling
// their files will resolve to, or a path Sova resolved and one it built never match.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "sova-paths-linked-")));
mkdirSync(join(scratch, "real", "agent"), { recursive: true });
symlinkSync(join(scratch, "real"), join(scratch, "linked"));
const linkedAgent = join(scratch, "linked", "agent"), realAgent = join(scratch, "real", "agent");
const inherited = { agent: process.env.PI_CODING_AGENT_DIR, homes: process.env.SOVA_CHAT_HOMES };
process.env.PI_CODING_AGENT_DIR = linkedAgent;
process.env.SOVA_CHAT_HOMES = join(scratch, "real", "chat-homes");
// Loaded only now, so the sessions dir it fixes at load is the linked one above.
const { SESSIONS_DIR, canonicalPath, resolveSessionPath } = await import("./paths");

after(() => {
  for (const [key, value] of [["PI_CODING_AGENT_DIR", inherited.agent], ["SOVA_CHAT_HOMES", inherited.homes]] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(scratch, { recursive: true, force: true });
});

test("a sessions dir not made yet below a linked agent dir is spelled without the link", () => {
  assert.equal(SESSIONS_DIR, join(realAgent, "sessions"));
});

test("a file not written yet is spelled as it will resolve once written", () => {
  const linked = join(linkedAgent, "sessions", "2026-12-08_new.jsonl");
  assert.equal(canonicalPath(linked), join(realAgent, "sessions", "2026-12-08_new.jsonl"));
  assert.equal(resolveSessionPath(linked), canonicalPath(linked));
  mkdirSync(join(realAgent, "sessions"));
  writeFileSync(join(realAgent, "sessions", "2026-12-08_new.jsonl"), "");
  assert.equal(resolveSessionPath(linked), join(realAgent, "sessions", "2026-12-08_new.jsonl"), "the same key once it exists");
});

test("a path that exists keeps its resolved spelling; one outside the sessions dir is still refused", () => {
  assert.equal(canonicalPath(join(scratch, "linked")), join(scratch, "real"));
  assert.equal(resolveSessionPath(join(scratch, "linked", "elsewhere.jsonl")), null);
});
