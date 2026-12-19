// R5 layer 2 receiver contract: the Claude Code provider's launch hand-off, as the code in a chat's
// own process uses the login registry.
// - `pi-config/extensions/claude-code/provider/session-bridge.ts`: each child process starts with
//   the login's `CLAUDE_CONFIG_DIR` in its environment, chosen at that child's start (the fake spawn
//   port records argv/env; nothing runs);
// - `pi-config/extensions/claude-code/provider/index.ts`: the `/claude-login <id>` command handler
//   (which Sova's composer calls directly) resolves the pick through the same registry and refuses a
//   login that is off or absent.
// Settings covered: `accounts.claude-logins` and `accounts.claude-order` (file claude-accounts.json).
// The bridge and its login registry are built here and handed to the provider (registerProviderIfEnabled); the
// provider's own construction of them (registerClaudeCodeProvider: the process-wide bridge over hostLogins) is seen
// only by the kept real chat witness, claude-logins.integration.test.ts.
// Also the places proven in the unit tier through the engine (proveOnePlace, binding saved through the app's
// routes): a chat's and a worker's Claude child at its start, observed at the fake spawn port's
// CLAUDE_CONFIG_DIR; a child held running across the save keeps its login, while the next child takes the new one.
// Loads the in-process proof app for the screen's save (about 2 s alone; more under load).
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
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
  dropScratchAgentDir();
});

// By computed paths: pi-config's provider code is outside Sova's root tsconfig program (ES2023 lib),
// as server/team-member-tools.test.ts pulls the subagents extension.
const pulled = (file: string): Promise<any> => import(new URL(`../../pi-config/extensions/claude-code/${file}`, import.meta.url).href);
const { SessionBridge } = await pulled("provider/session-bridge.ts");
const { registerProviderIfEnabled, CLAUDE_PROVIDER_FLAG, CLAUDE_MODEL_FLAG, REGISTERED_MARKER } = await pulled("provider/index.ts");
const { ClaudeLogins, writeAccounts, loginDir, DEFAULT_LOGIN_ID, CLAUDE_LOGIN_ENTRY } = await import("../../pi-config/extensions/claude-code/accounts.ts");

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
  // Claude Code's own login is signed in here, so it is usable while its Use switch is on.
  writeFileSync(join(claudeDir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "t" } }));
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

    // A chat recorded on Claude Code's own login, with that login's Use off (defaultEnabled: false): it moves
    // to the first usable added login, and its child is handed that login's directory.
    writeAccounts(agentDir, {
      version: 1,
      logins: [{ id: B, addedAt: 2, enabled: true, device: "local", identity: null }] as never,
      devices: { local: { order: [DEFAULT_LOGIN_ID, B] as never, defaultEnabled: false } },
    });
    bridge.setSessionLogin("pi-s5", DEFAULT_LOGIN_ID, () => {});
    bridge.setSessionCwd("pi-s5", dir);
    await run(bridge, "pi-s5", [user("hi")]);
    assert.equal(children.length, 5);
    assert.equal(children[4]!.env.CLAUDE_CONFIG_DIR, loginDir(agentDir, B), "own login off: the next child starts on the first usable added login");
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

  // A chat recorded on Claude Code's own login: with the own login's Use off, /claude-login moves it to an
  // added login (from is the own login), and the own login is then refused as a pick.
  writeAccounts(agentDir, {
    version: 1,
    logins: [
      { id: A, addedAt: 1, enabled: true, device: "local", identity: null, label: "A" },
      { id: B, addedAt: 2, enabled: true, device: "local", identity: null, label: "B" },
    ] as never,
    devices: { local: { order: [DEFAULT_LOGIN_ID, B, A] as never, defaultEnabled: false } },
  });
  const onOwn = { sessionManager: { getSessionId: () => "chat-2", getBranch: () => [{ type: "custom", customType: CLAUDE_LOGIN_ENTRY, data: { login: DEFAULT_LOGIN_ID } }] } };
  await handler(B, onOwn);
  assert.equal(switched.length, 2);
  assert.equal(switched[1]!.from.id, DEFAULT_LOGIN_ID, "the chat was on Claude Code's own login");
  assert.equal(switched[1]!.to.id, B);
  await assert.rejects(handler(DEFAULT_LOGIN_ID, onOwn), /That Claude login is off in Settings → Accounts\./);
  assert.equal(switched.length, 2, "the off own login is refused as a pick: nothing switches");
});

// ── the chat and worker places, observed at the fake spawn port through the provider's loadout ──────────

const { SETTINGS } = await import("../../shared/settings");
const { proveOnePlace } = await import("./engine.test.helper");
const { ACCOUNTS_BINDINGS } = await import("./bindings/accounts.test.helper");
const { proofEnv } = await import("./harness.test.helper");
import type { ProofEnv, SettingBinding } from "./engine.test.helper";

const PROOF_OWN = join(scratchAgentDir, "own-claude");
mkdirSync(join(scratchAgentDir, "sessions", "live"), { recursive: true });
mkdirSync(join(PROOF_OWN, "projects"), { recursive: true });
writeFileSync(join(PROOF_OWN, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "fake", refreshToken: "fake", expiresAt: Date.now() + 8 * 3600_000 } }));
const proofWorld = await proofEnv(scratchAgentDir);
const proofEnvOf = (agentDir: string): NodeJS.ProcessEnv => ({
  ...process.env,
  PI_CODING_AGENT_DIR: agentDir,
  CLAUDE_CONFIG_DIR: PROOF_OWN,
  SOVA_DEVICE_ID: "local",
});
/** The app's routes and the pi-config readers act on the scratch agent dir of the proof's save. */
const useProofEnv = (): void => {
  process.env.PI_CODING_AGENT_DIR = scratchAgentDir;
  process.env.CLAUDE_CONFIG_DIR = PROOF_OWN;
  process.env.SOVA_DEVICE_ID = "local";
  delete process.env.SOVA_CLAUDE_LOGIN_CONTEXT;
};
const signedInAt = (dir: string): void => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "fake", refreshToken: "fake", expiresAt: Date.now() + 8 * 3600_000 } }));
};
/** B signed in too (the binding's prepare signs in only A), so either login answers when chosen. */
const withBSignedIn = (b: SettingBinding): SettingBinding => ({
  ...b,
  prepare: async (e: ProofEnv) => {
    signedInAt(join(e.agentDir, "claude-accounts", B));
    await b.prepare?.(e);
  },
});
type Login = { id: string; enabled: boolean };
type Device = { order: string[]; defaultEnabled?: boolean };
/** The login a Claude process takes for each value, as each binding's chip place says (the order's first usable, else its first). */
const firstOfLogins = (v: Login[]): string => v.find((l) => l.enabled)?.id ?? "default";
const firstOfOrder = (v: Record<string, Device>): string => (v.local?.defaultEnabled !== false ? "default" : v.local!.order.filter((id) => id !== "default")[0]!);
const loginOfDir = (agentDir: string, dir: string | undefined): string =>
  dir === loginDir(agentDir, A) ? A : dir === loginDir(agentDir, B) ? B : "default";
const PROOF_LOGINS = withBSignedIn(ACCOUNTS_BINDINGS["accounts.claude-logins"] as SettingBinding);
const PROOF_ORDER = withBSignedIn(ACCOUNTS_BINDINGS["accounts.claude-order"] as SettingBinding);

/** A model id the catalog does not offer, a worker's own: CLAUDE_MODEL_FLAG is the worker loadout's flag. */
const WORKER_MODEL = "claude-worker-proof-1";
const CHAT_MODEL = "claude-opus-5-5";
interface Loadout {
  kind: "chat" | "worker";
  model: string;
}
interface ProcessHandle {
  agentDir: string;
  children: FakeCli[];
  model: unknown;
  turn(text: string): Promise<string[]>;
  close(): Promise<void>;
}
/** A pi process of the claude-code provider extension, started with `loadout`'s flags and a bridge whose spawn port is a FakeCli. */
const startProcess = (agentDir: string, loadout: Loadout, sessionId: string): ProcessHandle => {
  const logins = new ClaudeLogins({ agentDir, env: proofEnvOf(agentDir), now: () => 1_000 });
  const children: FakeCli[] = [];
  const bridge = new SessionBridge({
    cwd: join(agentDir, "proof-cwd"),
    projectsRoot: join(agentDir, "projects"),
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
  const previous = (globalThis as Record<symbol, { stopWatch?: () => void } | undefined>)[REGISTERED_MARKER];
  previous?.stopWatch?.();
  delete (globalThis as Record<symbol, unknown>)[REGISTERED_MARKER];
  const flags: Record<string, unknown> = { [CLAUDE_PROVIDER_FLAG]: true, ...(loadout.kind === "worker" ? { [CLAUDE_MODEL_FLAG]: loadout.model } : {}) };
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  let config: any;
  const pi = {
    registerFlag() {},
    getFlag: (name: string) => flags[name],
    on: (event: string, handler: (event: unknown, ctx: unknown) => unknown) => handlers.set(event, handler),
    registerProvider: (_name: string, providerConfig: unknown) => {
      config = providerConfig;
    },
    registerCommand() {},
    appendEntry() {},
  };
  registerProviderIfEnabled(pi as never, bridge as never);
  const ctx = { cwd: join(agentDir, "proof-cwd"), sessionManager: { getSessionId: () => sessionId, getBranch: () => [] }, ui: { notify() {} } };
  handlers.get("session_start")?.({}, ctx);
  if (!config) throw new Error("the loadout did not register the Claude provider");
  const def = config.models.find((m: { id: string }) => m.id === loadout.model);
  if (!def) throw new Error(`the claude-code provider did not offer ${loadout.model}: ${config.models.map((m: { id: string }) => m.id).join(", ")}`);
  const model = { ...def, provider: "claude-code-cli", api: "claude-code-cli", baseUrl: "claude-code-cli://local" };
  const messages: unknown[] = [];
  const turn = async (text: string): Promise<string[]> => {
    messages.push({ role: "user", content: text, timestamp: 1 });
    const stream = config.streamSimple(model, { systemPrompt: "You are pi.", tools: [], messages: [...messages] }, { sessionId });
    const events: string[] = [];
    for await (const event of stream as AsyncIterable<{ type: string }>) events.push(event.type);
    messages.push(reply("ok"));
    return events;
  };
  const close = async (): Promise<void> => {
    handlers.get("session_shutdown")?.({}, ctx);
    await bridge.disposeAll("proof done");
    const after = (globalThis as Record<symbol, { stopWatch?: () => void } | undefined>)[REGISTERED_MARKER];
    after?.stopWatch?.();
    delete (globalThis as Record<symbol, unknown>)[REGISTERED_MARKER];
  };
  return { agentDir, children, model, turn, close };
};

test("a worker's loadout starts its Claude child on the saved login at the fake spawn port, holds a running child's login across the save, and starts the next child on the new one", async () => {
  const loadout: Loadout = { kind: "worker", model: WORKER_MODEL };
  useProofEnv();
  writeAccounts(scratchAgentDir, {
    version: 1,
    logins: [
      { id: A, addedAt: 1, enabled: true, device: "local", identity: null },
      { id: B, addedAt: 2, enabled: true, device: "local", identity: null },
    ] as never,
    devices: { local: { order: [A, B, DEFAULT_LOGIN_ID] as never } },
  });
  const running = startProcess(scratchAgentDir, loadout, "worker-running");
  try {
    await running.turn("hello");
    assert.equal(running.children.length, 1, "the worker loadout spawned its Claude child");
    assert.equal(running.children[0]!.env.CLAUDE_CONFIG_DIR, loginDir(scratchAgentDir, A), "the fake spawn port received the chosen login's CLAUDE_CONFIG_DIR");
    assert.ok(running.children[0]!.argv.includes("--model") && running.children[0]!.argv.includes(WORKER_MODEL), "the worker's own model id is the child's --model");

    // The order is saved B first while the child runs: the running child keeps A; the next worker's child starts on B.
    writeAccounts(scratchAgentDir, {
      version: 1,
      logins: [
        { id: A, addedAt: 1, enabled: true, device: "local", identity: null },
        { id: B, addedAt: 2, enabled: true, device: "local", identity: null },
      ] as never,
      devices: { local: { order: [B, A, DEFAULT_LOGIN_ID] as never } },
    });
    await running.turn("again");
    assert.equal(running.children.length, 1, "the running worker's child was reused, not restarted");
    assert.equal(running.children[0]!.env.CLAUDE_CONFIG_DIR, loginDir(scratchAgentDir, A), "the running child kept its login");

    const next = startProcess(scratchAgentDir, loadout, "worker-next");
    try {
      await next.turn("hello");
      assert.equal(next.children.length, 1);
      assert.equal(next.children[0]!.env.CLAUDE_CONFIG_DIR, loginDir(scratchAgentDir, B), "the next worker's child got the new first login at the spawn port");
    } finally {
      await next.close();
    }
  } finally {
    await running.close();
  }
});

const CHAT_SEAM = "pi-config/extensions/claude-code/provider/index.ts registerClaudeCodeProvider → session-bridge chooseLogin at a chat's Claude child start: the login its CLAUDE_CONFIG_DIR names at the fake spawn port";
const WORKER_SEAM = "pi-config/extensions/claude-code/provider/index.ts registerClaudeCodeProvider with a worker's loadout flags (claude-code-provider, claude-code-model) → session-bridge chooseLogin at the worker's Claude child start: the login its CLAUDE_CONFIG_DIR names at the fake spawn port";

/** A child started on demand, and one held running before a save: its next turn keeps its child and login. */
const processPlace = (seam: string, loadout: Loadout, expect: (v: never) => string) => ({
  seam,
  observe: async (e: ProofEnv) => {
    useProofEnv();
    const proc = startProcess(e.agentDir, loadout, `obs-${++childSeq}`);
    try {
      await proc.turn("hello");
      assert.equal(proc.children.length, 1, "one child spawned");
      return loginOfDir(e.agentDir, proc.children[0]!.env.CLAUDE_CONFIG_DIR);
    } finally {
      await proc.close();
    }
  },
  expect,
  opened: {
    take: async (e: ProofEnv) => {
      useProofEnv();
      const proc = startProcess(e.agentDir, loadout, `held-${++childSeq}`);
      await proc.turn("hello");
      assert.equal(proc.children.length, 1, "the held child spawned");
      return proc;
    },
    observe: async (h: unknown, e: ProofEnv) => {
      const proc = h as ProcessHandle;
      try {
        await proc.turn("again");
        assert.equal(proc.children.length, 1, "the running child was reused, not restarted");
        return loginOfDir(e.agentDir, proc.children[0]!.env.CLAUDE_CONFIG_DIR);
      } finally {
        await proc.close();
      }
    },
  },
});
let childSeq = 0;

test("accounts.claude-logins is taken by a chat's Claude process as it starts (unit)", async () => {
  useProofEnv();
  const fails = await proveOnePlace(SETTINGS["accounts.claude-logins"], "open-chats", "pi-config/extensions/claude-code/provider/index.ts", PROOF_LOGINS, processPlace(CHAT_SEAM, { kind: "chat", model: CHAT_MODEL }, firstOfLogins as never) as never, proofWorld);
  assert.deepEqual(fails, []);
});
test("accounts.claude-logins is taken by a worker's Claude process as it starts (unit)", async () => {
  useProofEnv();
  const fails = await proveOnePlace(SETTINGS["accounts.claude-logins"], "workers", "pi-config/extensions/claude-code/provider/index.ts", PROOF_LOGINS, processPlace(WORKER_SEAM, { kind: "worker", model: WORKER_MODEL }, firstOfLogins as never) as never, proofWorld);
  assert.deepEqual(fails, []);
});
test("accounts.claude-order is taken by a chat's Claude process as it starts (unit)", async () => {
  useProofEnv();
  const fails = await proveOnePlace(SETTINGS["accounts.claude-order"], "open-chats", "pi-config/extensions/claude-code/provider/index.ts", PROOF_ORDER, processPlace(CHAT_SEAM, { kind: "chat", model: CHAT_MODEL }, firstOfOrder as never) as never, proofWorld);
  assert.deepEqual(fails, []);
});
test("accounts.claude-order is taken by a worker's Claude process as it starts (unit)", async () => {
  useProofEnv();
  const fails = await proveOnePlace(SETTINGS["accounts.claude-order"], "workers", "pi-config/extensions/claude-code/provider/index.ts", PROOF_ORDER, processPlace(WORKER_SEAM, { kind: "worker", model: WORKER_MODEL }, firstOfOrder as never) as never, proofWorld);
  assert.deepEqual(fails, []);
});
