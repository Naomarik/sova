// What an Antigravity chat hands agy, end to end in this process (pi, Sova's provider glue, the bridge, the stand-in
// agy), in the setup the running copy had: Sova's state root inside a folder that holds an AGENTS.md (a worktree's
// .agent), and a temp folder inside it too.
// - Sova's instructions are a selection of pi's prompt sections: Sova's rules, the project context, skills, cwd, mode.
//   pi's own documentation pointer and its tools list are left out (the user's decision, q7: Google refused requests
//   carrying them, and agy gets Sova's tools from Sova's MCP server).
// - agy works in a folder of its own with no AGENTS.md or GEMINI.md in it or above it: agy reads such a file as its
//   own rules, so a folder inside a project hands it the project's rules a second time.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";

for (const k of Object.keys(process.env)) if (/_API_KEY$|_AUTH_TOKEN$/.test(k)) delete process.env[k];
const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-agy-instr-")));
// The folder that holds Sova's state, like a worktree holding its .agent: it has an AGENTS.md.
writeFileSync(join(root, "AGENTS.md"), "# Repo rules\nREPO-RULES-MARKER: every file here is the repository's.\n");
const agentDir = join(root, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.SOVA_CHAT_HOMES = join(root, "chat-homes");
const record = join(root, "agy-record.jsonl");
process.env.FAKE_AGY_RECORD = record;
if (process.env.XDG_RUNTIME_DIR && !existsSync(process.env.XDG_RUNTIME_DIR)) process.env.XDG_RUNTIME_DIR = mkdtempSync(join(tmpdir(), "xdg-"));
const sessionsDir = join(agentDir, "sessions", "--agy-instr--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sova"), { recursive: true });
writeFileSync(join(agentDir, "sova", "settings.json"), JSON.stringify({ version: 1, experimental: { antigravity: true, slimTools: "off" } }));
writeFileSync(join(agentDir, "sova", "antigravity-models.json"), JSON.stringify({ models: [{ id: "gemini-4-neon", name: "Gemini 4 Neon", efforts: ["low", "medium", "high"] }], contextWindow: 1048576, at: Date.now() }));
// The chat's project: its own AGENTS.md (pi's project context) and one project skill.
const project = join(root, "project");
mkdirSync(join(project, ".agents", "skills", "demo-skill"), { recursive: true });
writeFileSync(join(project, "AGENTS.md"), "# Project\nPROJECT-RULES-MARKER: the project's own rules.\n");
writeFileSync(join(project, ".agents", "skills", "demo-skill", "SKILL.md"), "---\nname: demo-skill\ndescription: A demo skill for the instructions test.\n---\n# Demo\n");
// A temp folder inside the same tree, as a sandboxed chat process may have: agy's folder must not land there either.
const insideTmp = join(root, "tmp");
mkdirSync(insideTmp, { recursive: true });

await import("../testing/in-process-chats");
const { acquireChat, disposeAllChats, warmChatRuntime } = await import("../chat-manager");
const { canonicalPath } = await import("../paths");
const { disposeAllAgyBridges } = await import("./bridge");
const { fakeAgyEvents } = await import("./fake-agy.test.helper");

before(async () => {
  await warmChatRuntime();
});
after(async () => {
  await disposeAllChats();
  await disposeAllAgyBridges();
  rmSync(root, { recursive: true, force: true });
});

/** The AGENTS.md or GEMINI.md files in `dir` and every folder above it. */
function rulesFilesAbove(dir: string): string[] {
  const found: string[] = [];
  for (let d = dir; ; d = dirname(d)) {
    for (const name of ["AGENTS.md", "GEMINI.md"]) if (existsSync(join(d, name))) found.push(join(d, name));
    if (dirname(d) === d) return found;
  }
}

let turnRun: Promise<void> | null = null;
/** One Antigravity chat's first turn, run once for both tests: the chat's folder is the project, TMPDIR inside the tree. */
function firstTurn(): Promise<void> {
  turnRun ??= (async () => {
    const sid = "01a2b3c4-0000-7000-8000-0000000000c1";
    const path = canonicalPath(join(sessionsDir, `2026-12-07T00-00-00-000Z_${sid}.jsonl`));
    writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id: sid, timestamp: "2026-12-07T00:00:00.000Z", cwd: project })}\n`);
    const chat = await acquireChat(path, true);
    await chat.setModelRef("antigravity-cli/gemini-4-neon");
    const savedTmp = process.env.TMPDIR;
    process.env.TMPDIR = insideTmp;
    try {
      await chat.acceptPrompt("Reply with: hi", undefined, "server").turn;
    } finally {
      if (savedTmp === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = savedTmp;
    }
  })();
  return turnRun;
}
const created = () => fakeAgyEvents(record).find((e) => e.kind === "request" && e.method === "session/new")!;

test("an Antigravity chat hands agy Sova's sections only: rules, project context, skills, cwd, mode; never pi's docs pointer or its tools list", async () => {
  await firstTurn();
  assert.ok(created(), "agy was started");
  const append = ((created().params?._meta as { antigravity?: { systemPrompt?: { append?: string } } })?.antigravity?.systemPrompt?.append) ?? "";
  for (const tag of ["<rules>", "<project_context>", "<skills>", "<cwd>", "<mode>"]) assert.ok(append.includes(tag), `${tag} is kept`);
  assert.match(append, /PROJECT-RULES-MARKER/, "the project's own rules (pi's project context) are kept");
  assert.match(append, /demo-skill/, "the skills list is kept");
  assert.ok(!append.includes("Pi documentation"), "no pi docs pointer");
  assert.ok(!append.includes("<docs>"), "no docs section");
  assert.ok(!/@earendil-works\/pi-coding-agent\/(README\.md|docs|examples)/.test(append), "no pi docs paths");
  assert.ok(!append.includes("<tools>"), "no tools-list section");
  assert.ok(!append.includes("Additional tools may be available."), "no tools-list frame");
});

test("agy's working folder has no AGENTS.md or GEMINI.md in it or above it, even when Sova's state and temp folders sit inside a project", async () => {
  await firstTurn();
  const start = fakeAgyEvents(record).find((e) => e.kind === "start")!;
  const cwds = [String((start as { cwd?: string }).cwd), String((created().params as { cwd?: string }).cwd)];
  for (const cwd of cwds) assert.deepEqual(rulesFilesAbove(cwd), [], `agy's folder ${cwd} has a rules file in or above it`);
});
