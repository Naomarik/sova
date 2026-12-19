/**
 * R5 layer 1: a Claude Code launch's hand-off record (shared/settings-kit/read-point.ts `HandOff`, kind "claude-code").
 * What Sova gives the Claude program when a chat's or a worker's Claude process starts: the bridge's spawn
 * (pi-config/extensions/claude-code/provider/session-bridge.ts SessionBridge, its login picked by accounts.ts
 * ClaudeLogins from this computer's logins and their order, re-read per spawn), captured at the spawn and stopped
 * there: its program, its arguments and the login's environment. Each declared setting of a worker is saved in turn
 * through its screen's own save and the record compared (handoff.test.helper.ts). Unit tier: nothing is spawned.
 *
 * Time: about 2.5 s, over the unit tier's 2 s target, and nearly all of it is importing the proof's in-process app
 * (harness.test.helper.ts proofEnv): a test that imports it and in-process chats and does nothing else takes 2.4 to
 * 3.0 s on this machine. Ceiling 5 s.
 */
import "../testing/scratch-agent-dir";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after } from "node:test";
import type { HandOff, HandOffWorld } from "../../shared/settings-kit/read-point";
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import { proofEnv } from "./harness.test.helper";
import { handOffTests, normalized } from "./handoff.test.helper";
import { stableIds } from "./subagents-world.test.helper";

globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
// By a path the type check doesn't follow: session-bridge.ts is checked by pi-config's own typecheck (its lib has
// findLastIndex, Sova's doesn't). Typed here by the part this record uses.
const BRIDGE = "../../pi-config/extensions/claude-code/provider/session-bridge.ts";
type Bridge = { runTurn(request: unknown): AsyncIterable<unknown>; disposeAll(): Promise<void> };
const { SessionBridge } = (await import(BRIDGE)) as { SessionBridge: new (options: Record<string, unknown>) => Bridge };
const { ClaudeLogins } = await import("../../pi-config/extensions/claude-code/accounts.ts");
after(() => dropScratchAgentDir());

/** The login environment a Claude process is started with: where its config is, and nothing of this machine's. */
const LOGIN_ENV = ["CLAUDE_CONFIG_DIR", "ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"];

export const CLAUDE_CODE: HandOff = {
  kind: "claude-code",
  by: "pi-config/extensions/claude-code/provider/session-bridge.ts#SessionBridge",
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
    try {
      for await (const _ of bridge.runTurn({ model: "sonnet", sessionId: "pi-session-1", tools: [], messages: [{ role: "user", content: "hi", timestamp: 1 }] }));
    } catch {
      // The spawn stops the turn: what it was handed is the record.
    } finally {
      await bridge.disposeAll();
    }
    return normalized(stableIds(spawned), world);
  },
};

handOffTests(
  CLAUDE_CODE,
  async () => {
    const env = await proofEnv(scratchAgentDir);
    const project = join(scratchAgentDir, "project");
    mkdirSync(project, { recursive: true });
    env.files.project = project;
    return { env, world: { agentDir: scratchAgentDir, stateDir: join(scratchAgentDir, "sova"), project } };
  },
  // The order lists this device's logins: its binding adds them first.
  { prepared: ["accounts.claude-order"] },
);
