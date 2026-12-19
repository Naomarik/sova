/**
 * R5 layer 1: a Claude Code launch's hand-off record (shared/settings-kit/read-point.ts `HandOff`, kind "claude-code").
 * What Sova gives the Claude program when a worker's Claude process starts, through the provider's own entry: the
 * extension's registration (pi-config/extensions/claude-code/provider/index.ts registerProviderIfEnabled, given a
 * stand-in pi with --claude-code-provider and the worker's --claude-code-model on), its session_start (which records
 * the session's folder and login with the bridge), and a turn through the provider it registers (its streamSimple),
 * which reaches the bridge's spawn (provider/session-bridge.ts SessionBridge, its login picked by accounts.ts
 * ClaudeLogins from this computer's logins and their order, re-read per spawn). Captured at the spawn and stopped
 * there: its program, its arguments and the login's environment. Nothing is spawned.
 *
 * The bridge is the one the test builds (index.ts's own registerClaudeCodeProvider takes the process-wide bridge,
 * which would start a real Claude program); its construction in a real chat is seen only by the real chat witness.
 */
import "../testing/scratch-agent-dir";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after } from "node:test";
import type { HandOff, HandOffWorld } from "../../shared/settings-kit/read-point";
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import { proofEnv } from "./harness.test.helper";
import { type HandOffTestOptions, MCP_ELSEWHERE, normalized } from "./handoff.test.helper";
import { claudeLaunchCtx } from "./tests/claude-code-ctx.test.helper";
import { stableIds } from "./tests/subagents-world.test.helper";

globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
// By computed paths: pi-config's provider code is outside Sova's root tsconfig program (its lib has findLastIndex,
// Sova's doesn't). Typed here by the part this record uses.
const pulled = (file: string): Promise<any> => import(new URL(`../../pi-config/extensions/claude-code/${file}`, import.meta.url).href);
type Bridge = { disposeAll(reason?: string): Promise<void> };
const { SessionBridge } = (await pulled("provider/session-bridge.ts")) as { SessionBridge: new (options: Record<string, unknown>) => Bridge };
const { registerProviderIfEnabled, CLAUDE_PROVIDER_FLAG, CLAUDE_MODEL_FLAG, REGISTERED_MARKER } = await pulled("provider/index.ts");
const { ClaudeLogins } = await import("../../pi-config/extensions/claude-code/accounts.ts");
/** Outreach's settings save into an organization with WhatsApp senders, all in this process (setup's outreachWorld). */
let outreach: { stop: () => Promise<void> } | null = null;
after(async () => (await outreach?.stop(), dropScratchAgentDir()));

/** The login environment a Claude process is started with: where its config is, and nothing of this machine's. */
const LOGIN_ENV = ["CLAUDE_CONFIG_DIR", "ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"];
/** A worker's Claude model, named by its flag as a worker's loadout names it. */
const MODEL = "claude-sonnet-4-5";
/** The provider the extension registers its models under, and the worker's model as its provider/id ref. */
const PROVIDER = "claude-code-cli";
const MODEL_REF = `${PROVIDER}/${MODEL}`;
type Registered = { models: { id: string }[]; streamSimple(model: unknown, context: unknown, options: unknown): AsyncIterable<unknown> };
const marker = globalThis as Record<symbol, { stopWatch?: () => void } | undefined>;
const forgetRegistration = () => {
  marker[REGISTERED_MARKER]?.stopWatch?.();
  delete marker[REGISTERED_MARKER];
};

export const CLAUDE_CODE: HandOff = {
  kind: "claude-code",
  by: "pi-config/extensions/claude-code/provider/index.ts#registerProviderIfEnabled",
  contexts: ["workers"],
  carries: ["pi-config/extensions/claude-code/provider/index.ts", "pi-config/extensions/claude-code/provider/session-bridge.ts"],
  async build(world: HandOffWorld) {
    const projects = join(world.agentDir, "claude-projects");
    mkdirSync(projects, { recursive: true });
    const spawned: unknown[] = [];
    const bridge = new SessionBridge({
      cwd: world.project!,
      projectsRoot: projects,
      executable: "claude",
      logins: new ClaudeLogins({ agentDir: world.agentDir, env: { PI_CODING_AGENT_DIR: world.agentDir } }),
      spawnImpl: ((command: string, argv: string[], options: { env?: Record<string, string> }) => {
        const env = Object.fromEntries(LOGIN_ENV.filter((k) => options.env?.[k] !== undefined).map((k) => [k, options.env![k]!]));
        spawned.push({ command, argv, env });
        throw new Error("stop here");
      }) as never,
      onDebug: () => {},
    });
    // A pi process of the extension, as a worker's loadout starts it: the provider flag on, the worker's model named.
    forgetRegistration();
    const flags: Record<string, unknown> = { [CLAUDE_PROVIDER_FLAG]: true, [CLAUDE_MODEL_FLAG]: MODEL };
    const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
    let provider: Registered | null = null;
    const pi = {
      registerFlag() {},
      getFlag: (name: string) => flags[name],
      on: (event: string, handler: (event: unknown, ctx: unknown) => unknown) => handlers.set(event, handler),
      registerProvider: (_name: string, config: Registered) => void (provider = config),
      registerCommand() {},
      appendEntry() {},
    };
    const ctx = claudeLaunchCtx(world.project!);
    try {
      registerProviderIfEnabled(pi, bridge);
      handlers.get("session_start")?.({}, ctx);
      const p = provider as Registered | null;
      if (!p) return normalized({ registered: false }, world);
      const def = p.models.find((m) => `${PROVIDER}/${m.id}` === MODEL_REF);
      if (!def) return normalized({ registered: true, offered: p.models.map((m) => m.id) }, world);
      const model = { ...def, provider: PROVIDER, api: "claude-code-cli", baseUrl: "claude-code-cli://local" };
      try {
        for await (const _ of p.streamSimple(model, { systemPrompt: "You are pi.", tools: [], messages: [{ role: "user", content: "hi", timestamp: 1 }] }, { sessionId: "pi-session-1" }));
      } catch {
        // The spawn stops the turn: what it was handed is the record.
      }
    } finally {
      handlers.get("session_shutdown")?.({}, ctx);
      await bridge.disposeAll("hand-off record taken");
      forgetRegistration();
    }
    return normalized(stableIds(spawned), world);
  },
};

export const SETUP = async () => {
  const env = await proofEnv(scratchAgentDir);
  const project = join(scratchAgentDir, "project");
  mkdirSync(project, { recursive: true });
  env.files.project = project;
  const { outreachWorld, stopOutreachWorld } = await import("./bindings/outreach.test.helper");
  await outreachWorld(env);
  outreach = { stop: stopOutreachWorld };
  return { env, world: { agentDir: scratchAgentDir, stateDir: join(scratchAgentDir, "sova"), project } };
};
// The order lists this device's logins: its binding adds them first.
export const OPTIONS: HandOffTestOptions = { moments: ["next-process"], elsewhere: { ...MCP_ELSEWHERE },
  // Its world names a project folder, whose file keeps the merge queue's landing (its binding pends: written straight in).
  sweptHere: ["merge-queue.land"], prepared: ["accounts.claude-order"] };
