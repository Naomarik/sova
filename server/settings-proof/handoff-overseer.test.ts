/**
 * R5 layer 1: the Overseer's hand-off record (shared/settings-kit/read-point.ts `HandOff`, kind "overseer"). What Sova
 * gives the Overseer's chat at its start: its special loadout, server/overseer.ts overseerLoadout (the special host's
 * spec): tools by name, its allowlist, its loader (folder rule), model, thinking and the prompt Sova appends; and a
 * run's start on it (the host's runStart: the prompt's parts and the hidden run note as they are at that run). Each
 * declared setting of the Overseer is saved in turn through its screen's own save and the record compared
 * (handoff.test.helper.ts). Unit tier: the proof's in-process app, chats in this process, no socket.
 */
import "../testing/scratch-agent-dir";
import { join } from "node:path";
import { after } from "node:test";
import type { HandOff, HandOffWorld } from "../../shared/settings-kit/read-point";
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import { PROOF_PI_MODEL, proofEnv } from "./harness.test.helper";
import { handOffTests, normalized } from "./handoff.test.helper";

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
 * Followers server/overseer.ts carries that leave this record unchanged, each reported to the coordinator (team_05)
 * for a ruling: kept here so the test says so, and turns red the day one changes the record.
 */
const REPORTED = "reported to the coordinator, ruling pending";
handOffTests(
  OVERSEER,
  async () => {
    const env = await proofEnv(scratchAgentDir);
    // Outreach's settings save into an organization with WhatsApp senders, all in this process.
    await outreachWorld(env);
    return { env, world: { agentDir: scratchAgentDir, stateDir: join(scratchAgentDir, "sova") } };
  },
  {
    known: {
      // The policy is checked only when the Overseer's model is saved (saveOverseerSettings): a model turned off later
      // is still the loadout's model. Its place proof is pending in bindings/models.test.helper.ts.
      "models.providers-off × overseer changes the record": REPORTED,
      "models.models-off × overseer changes the record": REPORTED,
      // At once, through server/overseer-ext-tools.ts's tools at a turn; proven in extensions' program proof.
      "extensions.installed × overseer changes the record": REPORTED,
      // Its loop's check (tick → briefDecision), not the start: proven by overseer.test.ts's place proof.
      "overseer.proactivity × overseer changes the record": REPORTED,
      // attentionDigest, read by a turn's tool: proven by decisions.test.ts's place proof.
      "decisions.attention × overseer changes the record": REPORTED,
      // The memory engine's size at each message (server/harness/pi/memory.ts): proven by memory.test.ts.
      "memory.size-uniichat × overseer changes the record": REPORTED,
      "memory.size-zoomable × overseer changes the record": REPORTED,
    },
  },
);
