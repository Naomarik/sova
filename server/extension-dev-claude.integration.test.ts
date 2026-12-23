// Run: pnpm test:int server/extension-dev-claude.integration.test.ts
// extension_dev in a Claude Code chat: the real Claude Code bridge driving the stand-in `claude`
// (scripts/fake-claude.mjs), which records the tools it is offered at each turn and calls one as the real CLI does.
// The mode goes on and off between messages of one open chat; the loader is this process's own, over a page with no
// program (programs: extension-dev-tool.integration.test.ts). A throwaway agent dir and Claude login dir.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { linkPiConfigExtensions } from "./testing/agent-dir";

for (const k of Object.keys(process.env)) if (/_API_KEY$|_AUTH_TOKEN$/.test(k)) delete process.env[k];
delete process.env.SOVA_EXTENSIONS_FILE;
const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-ext-dev-cc-")));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const agentDir = join(root, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
const loginDir = join(root, "claude");
mkdirSync(loginDir, { recursive: true });
writeFileSync(join(loginDir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "fake", refreshToken: "fake", expiresAt: Date.now() + 8 * 3600_000 } }));
process.env.CLAUDE_CONFIG_DIR = loginDir;
const recordFile = join(root, "claude-record.jsonl");
process.env.FAKE_CLAUDE_RECORD = recordFile;
process.env.FAKE_CLAUDE_ONESHOT = "1";
const sessionsDir = join(agentDir, "sessions", "--ext-dev-cc--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
linkPiConfigExtensions(agentDir);
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ retry: { enabled: false } }));

const folder = join(root, "ext");
mkdirSync(join(folder, "dist"), { recursive: true });
writeFileSync(join(folder, "sova-extension.json"), JSON.stringify({ version: 1, id: "ccdev", title: "CC Dev", needsContract: "1.20", page: "dist" }));
writeFileSync(join(folder, "dist", "index.html"), "<h1>page</h1>");

await import("./testing/in-process-chats"); // chats open in this process (the server hosts none)
const { acquireChat, disposeAllChats, warmChatRuntime } = await import("./chat-manager");
const { canonicalPath } = await import("./paths");
const { installFolder, reviewFolder } = await import("./extension-loader");
const { forgetDevMode, recordDevMode } = await import("./extension-dev");

after(async () => {
  await disposeAllChats();
  rmSync(root, { recursive: true, force: true });
});

type Line = { argv?: string[]; tools?: string[]; frame?: unknown };
/** What the CLI was sent at each user turn, in order: its arguments and the tools it was offered. */
const turns = (): Required<Line>[] =>
  existsSync(recordFile)
    ? readFileSync(recordFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Line).filter((l): l is Required<Line> => !!l.frame && !!l.tools)
    : [];

test("a Claude Code chat gets the tool when the mode goes on, calls it, and loses it when the mode goes off", async () => {
  const seen = await reviewFolder(folder);
  assert.ok(seen.ok, JSON.stringify(seen));
  await installFolder(folder, seen.review.version);
  await warmChatRuntime();
  const id = "01a2b3c4-0000-7000-8000-0000000000d1";
  const file = join(sessionsDir, `2026-12-23T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(
    file,
    [
      JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-12-23T00:00:00.000Z", cwd: folder }),
      JSON.stringify({ type: "model_change", id: `${id}-m`, parentId: null, timestamp: "2026-12-23T00:00:00.000Z", provider: "claude-code-cli", modelId: "claude-opus-5-5" }),
    ].join("\n") + "\n",
  );
  const chat = await acquireChat(canonicalPath(file), true);
  /** Each time the CLI was sent a turn for this message: once, unless it had to start over. */
  const say = async (text: string) => {
    const had = turns().length;
    await chat.acceptPrompt(text, undefined, "server").turn;
    return turns().slice(had);
  };
  const results = (): string[] =>
    readFileSync(file, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { message?: { role?: string; content?: { text?: string }[] } })
      .filter((e) => e.message?.role === "toolResult")
      .map((e) => (e.message!.content ?? []).map((c) => c.text ?? "").join(""));

  const [first] = await say("hello");
  const before = first!.tools;
  assert.ok(before.length > 0 && !before.includes("extension_dev"), `${before}`);

  recordDevMode("ccdev", folder, "CC Dev");
  const on = await say('reload it [fake-tool extension_dev {"verb":"reload"}]');
  assert.equal(on.length, 1, "its arrival starts the CLI over once, never again within the reply");
  assert.deepEqual([...on[0]!.tools].sort(), [...before, "extension_dev"].sort(), "the tools it had, and this one");
  assert.equal(results().length, 1, "called once");
  assert.match(results()[0]!, /^ccdev: Running\. /, "answered by the loader");

  forgetDevMode("ccdev");
  const off = await say("and now");
  assert.deepEqual([...off[0]!.tools].sort(), [...before].sort());
  assert.equal(off.length, 1);
});
