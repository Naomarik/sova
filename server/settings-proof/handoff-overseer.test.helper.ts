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
 *
 * Gaps (a follower this record can't separate from one it obliges, kept `outside` with its proof):
 * - memory.size-* declared identically to overseer.memory; a declaration fix would let the rule separate them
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
    "general.context-approval undeclared": "UNDECLARED: the folder rule's asking switch reaches the Overseer's loader (loader.folderRule.asking); ruled a follower at overseer, declaration fix pending on feat/settings-foundation",
  },
  // A run's start is a turn's: its loadout, and the parts and note each run starts with.
  moments: ["next-turn", "next-message"], elsewhere: { ...MCP_ELSEWHERE, },
  outside: {
    // Its start keeps the model it was saved with (the policy is checked when the Overseer's own settings are saved);
    // proveOnePlace there proves its next turn (each message and brief the server sends it is refused).
    // its first turn is refused by an open chat's gate, in its words, for a typed message and a brief alike.
    "models.providers-off × overseer changes the record": { provenIn: "server/settings-proof/receiver-overseer-model.test.ts", why: "a turn's model gate" },
    "models.models-off × overseer changes the record": { provenIn: "server/settings-proof/receiver-overseer-model.test.ts", why: "a turn's model gate" },
    // The switch gates only the digest's stalled teams (server/overseer.ts attentionDigest, stallsOn), and a stalled team
    // is a decide item (server/attention.ts sessionItems). The start reads the digest's act items alone: the run note's
    // cleared blockers (overseer-run-note.ts runNote, input.act). So no arrangement of this world can change the record;
    // the Overseer meets the stall in a turn's sova_attention answer (overseer-tools.ts, deps.digest), proven where the
    // Decisions screen's proof reads the digest as that answer does: with no list of its own, through its ~3 s memo, which
    // a save drops (bindings/decisions.test.helper.ts, the overseer place; its engine is the proveOnePlace each place runs).
    "decisions.attention × overseer changes the record": { provenIn: "server/settings-proof/decisions.test.ts", why: "the stall is a decide item, read only by a turn's sova_attention, through the digest's memo" },
    // The size is read per message by the memory engine (server/chat-manager.ts, the chat's memory choice at each
    // message), never at the start. Its declaration names the same moment (next-message) and the same `by`
    // (chat-manager.ts, overseer.ts) as overseer.memory, which the start does carry (the loadout's memory), so the
    // moment and `by` can't tell the rule which of the two the record must follow (header, Gaps).
    "memory.size-uniichat × overseer changes the record": { provenIn: "server/settings-proof/memory.test.ts", why: "the memory engine at each message" },
    "memory.size-zoomable × overseer changes the record": { provenIn: "server/settings-proof/memory.test.ts", why: "the memory engine at each compaction" },
  },
};
