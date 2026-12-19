/**
 * R5 layer 1: the Overseer's hand-off record (shared/settings-kit/read-point.ts `HandOff`, kind "overseer"). What Sova
 * gives the Overseer's chat at its start: its special loadout, server/overseer.ts overseerLoadout (the special host's
 * spec): tools by name, its allowlist, its loader (folder rule), model, thinking and the prompt Sova appends; and a
 * run's start on it (the host's runStart: the prompt's parts and the hidden run note as they are at that run). Each
 * declared setting of the Overseer is saved in turn through its screen's own save and the record compared
 * (handoff.test.helper.ts). Unit tier: the proof's in-process app, chats in this process, no socket.
 *
 * Time: about 2.5 s, over the unit tier's 2 s target, and nearly all of it is importing the proof's in-process app
 * (harness.test.helper.ts proofEnv): a test that imports it and in-process chats and does nothing else takes 2.4 to
 * 3.0 s on this machine. Ceiling 5 s.
 */
import "../testing/scratch-agent-dir";
import { join } from "node:path";
import { after } from "node:test";
import type { HandOff, HandOffWorld } from "../../shared/settings-kit/read-point";
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import { PROOF_PI_MODEL, proofEnv } from "./harness.test.helper";
import { type HandOffTestOptions, MCP_ELSEWHERE, normalized } from "./handoff.test.helper";

globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
await import("../testing/in-process-chats"); // chats open in this process (the server hosts none)
const { ensureOverseer, overseerLoadout } = await import("../overseer");
const { specialHostOf } = await import("../chat-handle");
const { outreachWorld, stopOutreachWorld } = await import("./bindings/outreach.test.helper");
after(async () => (await stopOutreachWorld(), dropScratchAgentDir()));

/** The prompt's opening line names the time it was opened: the one part of the loadout a clock decides. */
const untimed = (text: string): string => text.replace(/\d{4}-\d{2}-\d{2}[T ][\d:.]+Z?/g, "<T>").replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, "<T>");

export const OVERSEER: HandOff = {
  kind: "overseer",
  by: "server/overseer.ts#overseerLoadout",
  contexts: ["overseer"],
  carries: ["server/overseer.ts"],
  // A model of the proof's own, so a policy that turns it off has something to turn off.
  base: { "overseer.model": PROOF_PI_MODEL },
  async build(world: HandOffWorld) {
    const { path } = await ensureOverseer();
    const spec = await overseerLoadout(path);
    // A run's start on an empty conversation: the parts appended to its prompt and the hidden run note, as they are now.
    const run = await specialHostOf("overseer")!.runStart(path, { branch: () => [], leafId: () => null } as never, { images: false });
    return normalized(
      {
        tools: spec.tools.map((t) => t.name),
        customTools: spec.customTools.map((t) => t.name),
        allow: spec.allow,
        loader: spec.loader,
        model: spec.model,
        thinking: spec.thinking,
        memory: spec.memory ?? null,
        append: (spec.start.append ?? []).map(untimed),
        run: { append: (run.append ?? []).map(untimed), message: run.message ? untimed(run.message.content) : null },
      },
      world,
    );
  },
};

/**
 * Followers server/overseer.ts carries that act after the start, each where it is proven (ruled with the coordinator,
 * team_05: whole modules stay the carries; each per-turn follower names its proof).
 */
export const SETUP = async () => {
  const env = await proofEnv(scratchAgentDir);
  // Outreach's settings save into an organization with WhatsApp senders, all in this process.
  await outreachWorld(env);
  return { env, world: { agentDir: scratchAgentDir, stateDir: join(scratchAgentDir, "sova") } };
};
export const OPTIONS: HandOffTestOptions = {
  known: {
    // The folder rule's asking switch reaches the Overseer's loader (loader.folderRule.asking); no overseer follower.
    "general.context-approval undeclared": "UNDECLARED, reported to the coordinator (process-lead-5, R2 sweep): a declaration gap for closeout-A, ruling pending",
  },
  // A run's start is a turn's: its loadout, and the parts and note each run starts with.
  moments: ["next-turn", "next-message"], elsewhere: { ...MCP_ELSEWHERE, },
  outside: {
    // Its start keeps the model it was saved with (the policy is checked when the Overseer's own settings are saved);
    // its first turn is refused by an open chat's gate, in its words, for a typed message and a brief alike.
    "models.providers-off × overseer changes the record": { provenIn: "server/settings-proof/receiver-overseer-model.test.ts", why: "a turn's model gate" },
    "models.models-off × overseer changes the record": { provenIn: "server/settings-proof/receiver-overseer-model.test.ts", why: "a turn's model gate" },
    // attentionDigest, read by a turn's tool.
    "decisions.attention × overseer changes the record": { provenIn: "server/settings-proof/decisions.test.ts", why: "a turn's digest" },
    // The memory engine's size at each message (server/harness/pi/memory.ts).
    "memory.size-uniichat × overseer changes the record": { provenIn: "server/settings-proof/memory.test.ts", why: "the memory engine at each message" },
    "memory.size-zoomable × overseer changes the record": { provenIn: "server/settings-proof/memory.test.ts", why: "the memory engine at each compaction" },
  },
};
