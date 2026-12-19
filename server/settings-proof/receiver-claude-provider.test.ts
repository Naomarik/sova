// R5 layer 2 receiver contract: the Claude Code provider's launch hand-off, as the code in a chat's
// own process uses the login registry.
// - `pi-config/extensions/claude-code/provider/session-bridge.ts`: each child process starts with
//   the login's `CLAUDE_CONFIG_DIR` in its environment, chosen at that child's start (the fake spawn
//   port records argv/env; nothing runs);
// - `pi-config/extensions/claude-code/provider/index.ts`: the `/claude-login <id>` command handler
//   (which Sova's composer calls directly) resolves the pick through the same registry and refuses a
//   login that is off or absent.
// Settings covered: `accounts.claude-logins` and `accounts.claude-order` (file claude-accounts.json).
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import { after, test } from "node:test";

const root = mkdtempSync(join(tmpdir(), "sova-receiver-claude-provider-"));
const heldAgentDir = process.env.PI_CODING_AGENT_DIR;
const heldClaudeDir = process.env.CLAUDE_CONFIG_DIR;
after(() => {
  if (heldAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = heldAgentDir;
  if (heldClaudeDir === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = heldClaudeDir;
  rmSync(root, { recursive: true, force: true });
});

// By computed paths: pi-config's provider code is outside Sova's root tsconfig program (ES2023 lib),
// as server/team-member-tools.test.ts pulls the subagents extension.
const pulled = (file: string): Promise<any> => import(new URL(`../../pi-config/extensions/claude-code/${file}`, import.meta.url).href);
const { SessionBridge } = await pulled("provider/session-bridge.ts");
const { registerProviderIfEnabled, CLAUDE_PROVIDER_FLAG } = await pulled("provider/index.ts");
const { ClaudeLogins, writeAccounts, loginDir, DEFAULT_LOGIN_ID } = await import("../../pi-config/extensions/claude-code/accounts.ts");

const A = "l-0000000a";
const B = "l-0000000b";
const ANSWER = (text: string) => [
  { type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 5, output_tokens: 0 } } } },
  { type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } },
  { type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } },
  { type: "stream_event", event: { type: "content_block_stop", index: 0 } },
  { type: "stream_event", event: { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { input_tokens: 5, output_tokens: 2 } } },
  { type: "stream_event", event: { type: "message_stop" } },
  { type: "result", subtype: "success", is_error: false, result: text },
];

/** A CLI child stand-in on the fake spawn port: answers initialize and each user frame, never runs. */
class FakeCli extends EventEmitter {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly stdin: Writable;
  readonly env: Record<string, string>;
  argv: string[] = [];
  exited = false;
  readonly pid: number;
  private buffer = "";
  constructor(options: { env?: Record<string, string> }, pid: number) {
    super();
    this.pid = pid;
    this.env = options?.env ?? {};
    this.stdin = new Writable({
      write: (chunk, _e, cb) => {
        this.ingest(String(chunk));
        cb();
      },
    });
    this.stdin.on("finish", () => this.exit());
  }
  private ingest(text: string): void {
    this.buffer += text;
    for (let nl = this.buffer.indexOf("\n"); nl >= 0; nl = this.buffer.indexOf("\n")) {
      const frame = JSON.parse(this.buffer.slice(0, nl));
      this.buffer = this.buffer.slice(nl + 1);
      if (frame.type === "control_request") this.out({ type: "control_response", response: { subtype: "success", request_id: frame.request_id } });
      if (frame.type === "user") setTimeout(() => { for (const e of ANSWER("ok")) this.out(e); }, 2);
    }
  }
  out(frame: unknown): void {
    if (!this.exited) this.stdout.write(`${JSON.stringify(frame)}\n`);
  }
  kill(): boolean {
    this.exit();
    return true;
  }
  exit(): void {
    if (this.exited) return;
    this.exited = true;
    this.emit("exit", 0, null);
    this.emit("close", 0, null);
  }
}

const user = (text: string) => ({ role: "user", content: text, timestamp: 1 });
const reply = (text: string) => ({ role: "assistant", content: [{ type: "text", text }], api: "anthropic-messages", provider: "claude-code-cli", model: "sonnet", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: 2 });
const turn = (sessionId: string, messages: unknown[]) => ({ model: "sonnet", sessionId, tools: [], messages });

async function collect(iter: AsyncIterable<unknown>): Promise<void> {
  for await (const _ of iter) { /* drain */ }
}
const run = (bridge: any, sessionId: string, messages: unknown[]) => collect(bridge.runTurn(turn(sessionId, messages) as never));

test("a child's launch env carries the login chosen at its start: order and Use switches change the next child's CLAUDE_CONFIG_DIR", async () => {
  const dir = join(root, "bridge");
  const agentDir = join(dir, "agent");
  const claudeDir = join(dir, "claude");
  mkdirSync(agentDir, { recursive: true });
  mkdirSync(claudeDir, { recursive: true });
  mkdirSync(join(claudeDir, "projects"), { recursive: true });
  const env: NodeJS.ProcessEnv = { PI_CODING_AGENT_DIR: agentDir, CLAUDE_CONFIG_DIR: claudeDir, SOVA_DEVICE_ID: "local" };
  const save = (logins: { id: string; enabled: boolean; addedAt: number }[], order: string[]) =>
    writeAccounts(agentDir, {
      version: 1,
      logins: logins.map((l) => ({ ...l, device: "local", identity: null })) as never,
      devices: { local: { order: order as never } },
    });
  save([{ id: A, enabled: true, addedAt: 1 }, { id: B, enabled: true, addedAt: 2 }], [A, B, DEFAULT_LOGIN_ID]);

  const logins = new ClaudeLogins({ agentDir, env, now: () => 1_000 });
  const children: FakeCli[] = [];
  const bridge = new SessionBridge({
    cwd: dir,
    projectsRoot: join(claudeDir, "projects"),
    resumeDir: false,
    logins,
    executable: "claude",
    spawnImpl: ((_c: string, argv: string[], options: { env?: Record<string, string> }) => {
      const child = new FakeCli(options, 7000 + children.length);
      child.argv = argv;
      children.push(child);
      return child as never;
    }) as never,
    signalGroupImpl: (pid: number) => children.find((c) => c.pid === pid)?.kill(),
    timings: { requestTimeoutMs: 500, eofGraceMs: 20, termGraceMs: 20, pipeDrainMs: 5, abortGraceMs: 200 },
    onDebug: () => {},
  });
  const entries: { login: string }[] = [];
  bridge.setSessionLogin("pi-s1", undefined, (e: { login: string }) => entries.push(e));
  bridge.setSessionCwd("pi-s1", dir);
  bridge.setSessionLogin("pi-s2", undefined, () => {});
  bridge.setSessionCwd("pi-s2", dir);
  bridge.setSessionLogin("pi-s3", undefined, () => {});
  bridge.setSessionCwd("pi-s3", dir);
  bridge.setSessionLogin("pi-s4", undefined, () => {});
  bridge.setSessionCwd("pi-s4", dir);
  try {
    // Session 1 starts: the first login in this device's order, its own directory handed to the spawn.
    await run(bridge, "pi-s1", [user("hi")]);
    assert.equal(children.length, 1);
    assert.equal(children[0]!.env.CLAUDE_CONFIG_DIR, loginDir(agentDir, A), "the child was handed login A's directory");
    assert.equal(entries[0]!.login, A, "and the session records the login it ran on");

    // The running chat keeps its login while it is usable: the order is saved the other way round while it runs.
    save([{ id: A, enabled: true, addedAt: 1 }, { id: B, enabled: true, addedAt: 2 }], [B, A, DEFAULT_LOGIN_ID]);
    await run(bridge, "pi-s1", [user("hi"), reply("ok"), user("again")]);
    assert.equal(children.length, 1, "the running chat reused its child, on A");
    assert.equal(children[0]!.env.CLAUDE_CONFIG_DIR, loginDir(agentDir, A));

    // Next process (a new chat): starts on the login the saved order now puts first.
    await run(bridge, "pi-s2", [user("hi")]);
    assert.equal(children.length, 2);
    assert.equal(children[1]!.env.CLAUDE_CONFIG_DIR, loginDir(agentDir, B), "the next child is handed the new first login's directory");

    // Use switch off on B: the next chat starts on A again.
    save([{ id: A, enabled: true, addedAt: 1 }, { id: B, enabled: false, addedAt: 2 }], [B, A, DEFAULT_LOGIN_ID]);
    await run(bridge, "pi-s3", [user("hi")]);
    assert.equal(children[2]!.env.CLAUDE_CONFIG_DIR, loginDir(agentDir, A), "a login switched off is skipped by the next child");

    // Both added logins removed from the registry: the next chat runs on Claude Code's own login (no CLAUDE_CONFIG_DIR override).
    writeAccounts(agentDir, { version: 1, logins: [], devices: { local: { order: [DEFAULT_LOGIN_ID] as never } } });
    await run(bridge, "pi-s4", [user("hi")]);
    assert.equal(children[3]!.env.CLAUDE_CONFIG_DIR, undefined, "default login: no added-login directory is handed");
  } finally {
    await bridge.disposeAll();
  }
});

test("provider/index's /claude-login command acts on the registry: a login switched off is refused, switched back on it is picked, and its directory is handed over", async () => {
  const dir = join(root, "provider");
  const agentDir = join(dir, "agent");
  const claudeDir = join(dir, "claude");
  mkdirSync(agentDir, { recursive: true });
  mkdirSync(claudeDir, { recursive: true });
  for (const id of [A, B]) {
    const loginDirPath = loginDir(agentDir, id);
    mkdirSync(loginDirPath, { recursive: true });
    writeFileSync(join(loginDirPath, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "t" } }));
  }
  process.env.PI_CODING_AGENT_DIR = agentDir;
  process.env.CLAUDE_CONFIG_DIR = claudeDir;
  process.env.SOVA_DEVICE_ID = "local";
  const save = (bEnabled: boolean, order: string[]) =>
    writeAccounts(agentDir, {
      version: 1,
      logins: [
        { id: A, addedAt: 1, enabled: true, device: "local", identity: null, label: "A" },
        { id: B, addedAt: 2, enabled: bEnabled, device: "local", identity: null, label: "B" },
      ] as never,
      devices: { local: { order: order as never } },
    });

  const commands = new Map<string, { handler: (args: string, ctx: unknown) => Promise<void> }>();
  const pi = {
    registerFlag() {},
    getFlag: (name: string) => (name === CLAUDE_PROVIDER_FLAG ? true : undefined),
    on() {},
    registerProvider() {},
    registerCommand(name: string, options: { handler: (args: string, ctx: unknown) => Promise<void> }) {
      commands.set(name, options);
    },
  };
  const switched: { session: string; to: { id: string; env: Record<string, string> }; from: { id: string } }[] = [];
  registerProviderIfEnabled(pi as never, {
    runTurn() { throw new Error("unused"); },
    switchSessionLogin(session: string, to: { id: string; env: Record<string, string> }, from: { id: string }) {
      switched.push({ session, to, from });
      return "switched";
    },
    setSessionLogin() {},
    setSessionCwd() {},
    disposeSession() {},
  } as never);
  const handler = commands.get("claude-login")!.handler;
  const ctx = { sessionManager: { getSessionId: () => "chat-1", getBranch: () => [] } };

  // B's Use switch is off: the pick is refused in the settings' words and nothing switches.
  save(false, [A, B, DEFAULT_LOGIN_ID]);
  await assert.rejects(handler(B, ctx), /That Claude login is off in Settings → Accounts\./);
  assert.equal(switched.length, 0);

  // A login that isn't in the registry: refused.
  await assert.rejects(handler("l-0000000f", ctx), /This device has no such Claude login\./);

  // B switched back on and first in this device's order: the command switches the chat to B, handing B's directory.
  save(true, [B, A, DEFAULT_LOGIN_ID]);
  await handler(B, ctx);
  assert.equal(switched.length, 1);
  assert.equal(switched[0]!.session, "chat-1");
  assert.equal(switched[0]!.to.id, B);
  assert.equal(switched[0]!.to.env.CLAUDE_CONFIG_DIR, loginDir(agentDir, B), "the login's own directory is handed to the bridge");
  assert.equal(switched[0]!.from.id, B, "with no recorded entry, the chat's would-be login is the order's first (B)");
});
