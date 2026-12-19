/**
 * R5 layer 1: a chat's hand-off record (shared/settings-kit/read-point.ts `HandOff`, kind "chat"). What Sova gives a
 * new chat at its start: its launch flags (server/chat-manager.ts launchFlagsOf, with the align launch record a fresh
 * chat takes, alignLaunchOf), its default start (server/default-start.ts defaultStartPlan) and its loader's folder rule
 * (server/projects/folder-rule.ts folderRuleForCwd, what the build's folderRuleFor calls). Each declared setting of
 * a new chat is saved in turn through its screen's own save and the record compared (handoff.test.helper.ts).
 * Unit tier: the proof's in-process app, no process, no socket.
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
import { json, proofEnv } from "./harness.test.helper";
import { handOffTests, normalized } from "./handoff.test.helper";
import { cwdOf } from "./bindings/profiles.test.helper";
import { KEY as MINE } from "./bindings/profiles-yours.test.helper";
import { valuesOf } from "./engine.test.helper";
import { SETTINGS } from "../../shared/settings";

globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
const { alignLaunchOf, launchFlagsOf } = await import("../chat-manager");
const { defaultStartPlan } = await import("../default-start");
const { folderRuleForCwd } = await import("../projects/folder-rule");
after(() => dropScratchAgentDir());

/** A chat that has written nothing yet: no recorded launch, no profile picked on its branch. */
const fresh = { file: () => ({ first: () => undefined }), branch: () => ({ latest: () => undefined }) } as never;

export const CHAT: HandOff = {
  kind: "chat",
  by: "server/chat-manager.ts#launchFlagsOf",
  contexts: ["new-chats"],
  carries: ["server/chat-manager.ts", "server/default-start.ts", "server/projects/folder-rule.ts"],
  async build(world: HandOffWorld) {
    const cwd = world.project!;
    const flags = launchFlagsOf({ cwd, outline: true, linkTools: "legacy", launch: alignLaunchOf(fresh).data, special: false, named: undefined, agent: () => null });
    const plan = await defaultStartPlan(cwd, false);
    const start = plan && {
      profile: plan.row.name,
      whole: plan.whole,
      half: { source: plan.half.source, id: plan.half.id, mode: plan.half.mode, minorModes: plan.half.minorModes, model: plan.half.model, thinking: plan.half.thinking },
      library: (plan.row as { library?: { id?: string } }).library?.id ?? null,
    };
    // The build's loader rule (chat-manager.ts folderRuleFor → folderRuleHere): which context files and skills load.
    const rule = await folderRuleForCwd(cwd);
    return normalized({ flags, start, rule }, world);
  },
};

handOffTests(
  CHAT,
  async () => {
    const env = await proofEnv(scratchAgentDir);
    // The folder the profile bindings save a default for: a new chat starts there.
    const project = cwdOf(env);
    mkdirSync(project, { recursive: true });
    return { env, world: { agentDir: scratchAgentDir, stateDir: join(scratchAgentDir, "sova"), project } };
  },
  {
    prepared: ["profiles.default"],
    skip: {
      "mcp-servers.servers": "its save runs a Check in a child process; a new chat's MCP list is proven in mcp-servers.test.ts",
      "mcp-servers.new-chats": "kept per server row, in mcp-servers.test.ts's world; a new chat's MCP list is proven there",
      "mcp-servers.tools": "kept per server row, in mcp-servers.test.ts's world; a new chat's MCP list is proven there",
    },
    arrange: {
      // A profile of yours reaches a new chat's start while it is the default: made with the first value, then picked.
      "profiles.yours": async (env, b) => {
        await b!.save(valuesOf(SETTINGS["profiles.yours"] as never, b!)[0], env);
        const res = await env.request("/api/profiles/default", json("PUT", { key: MINE, cwd: cwdOf(env) }));
        if (!res.ok) throw new Error(`picking ${MINE} as the default: ${res.status} ${await res.text()}`);
      },
    },
  },
);
