// Instructions per model (Settings → Models) in the prompt: the user's own text for the model a
// chat or a worker runs on, as a section of its own, `model_instructions`, after everything else the prompt holds.
//
// One inline extension for both, loaded LAST in the chat's list (server/chat-manager.ts), so each handler here runs
// after every other extension's. A main chat's text is read once per run; a worker's is the one its start gave it. A
// chat Sova runs for a job of its own never loads it, nor does a worker with no text.
//
// One text per run, whoever starts it: it is resolved at the run's start and held to its end, whatever is saved or
// switched meanwhile. It goes into the run's own prompt options and into the session's base ones (quirk P39), which
// build the prompt wherever no before_agent_start did. A run started by `agent.continue()` (the web queue's wake) goes
// out on the prompt the transcript last recorded, before pi compares it with those options, and pi keeps a section
// where the transcript first had it, so each request is checked too: it always carries the held text, last.
import { mainTextFor } from "../../model-instructions";
import type { PiExtensionAPI } from "./extension-types";

/** The prompt section's name. */
export const MODEL_INSTRUCTIONS_SECTION = "model_instructions";

/** Asked on a chat's extension bus just before its prompt is copied for a side thread (pi-config/extensions/btw):
    `reply` hears the exact text of each block the prompt may end with. No answer: it has none. */
export const PROMPT_TAIL_EVENT = "sova:prompt-tail";

/** Whose text: a main chat's, read for its model at each run; a worker's, fixed at its start. */
export type InstructionsSource = { for: "main" } | { for: "worker"; text: string };

const MAIN_LEAD = "The user's standing instructions for this model, in every chat they have with it. Follow them unless the user says otherwise here:";
const WORKER_LEAD = "The user's standing instructions for every worker on this model. Follow them within the task you were given:";

/** The section's body for `text` as saved; "" (no section) for one with nothing in it. */
export const instructionsBody = (who: InstructionsSource["for"], text: string): string => (text.trim() ? `${who === "main" ? MAIN_LEAD : WORKER_LEAD}\n\n${text}` : "");

/** A section as pi renders it into the prompt. */
const rendered = (body: string): string => `<${MODEL_INSTRUCTIONS_SECTION}>\n${body}\n</${MODEL_INSTRUCTIONS_SECTION}>`;

/** Put `body` last among a prompt's own sections; "" leaves none. Deleted first: a key keeps its place otherwise. */
export function placeLast(sections: Record<string, string>, body: string): void {
  delete sections[MODEL_INSTRUCTIONS_SECTION];
  if (body) sections[MODEL_INSTRUCTIONS_SECTION] = body;
}

interface SystemLike {
  role: string;
  sections?: Record<string, string | null>;
  timestamp?: number;
}

/**
 * A request's messages with the section reading `body` and last in the prompt they replay to; undefined when they do
 * already, which is every request of an ordinary run. pi replays each system message's sections onto the ones before
 * it by name, so a section keeps the place it first had, and one that joined later (a link's, a forked worker's own
 * instructions) comes after this one. There it is taken out and set again, which moves it to the end: right after the
 * message that brought the other one, so every later request says the same up to there and nothing cached is sent
 * again. A text that isn't the held one is changed where pi puts its own changes, after the last reply.
 */
export function withHeldInstructions<M extends { role: string }>(messages: readonly M[], body: string): M[] | undefined {
  const sections = new Map<string, string>();
  const out: M[] = [];
  const set = (value: string | null, timestamp = 0) => ({ role: "system", content: "", sections: { [MODEL_INSTRUCTIONS_SECTION]: value }, timestamp }) as unknown as M;
  for (const m of messages) {
    out.push(m);
    const s = m as SystemLike;
    if (s.role !== "system" || !s.sections) continue;
    for (const [name, value] of Object.entries(s.sections)) {
      if (value === null) sections.delete(name);
      else sections.set(name, value);
    }
    const own = sections.get(MODEL_INSTRUCTIONS_SECTION);
    if (own === undefined || [...sections.keys()].at(-1) === MODEL_INSTRUCTIONS_SECTION) continue;
    sections.delete(MODEL_INSTRUCTIONS_SECTION);
    sections.set(MODEL_INSTRUCTIONS_SECTION, own);
    out.push(set(null, s.timestamp), set(own, s.timestamp));
  }
  const want = body ? rendered(body) : undefined;
  if (sections.get(MODEL_INSTRUCTIONS_SECTION) !== want) {
    let at = out.length;
    while (at > 0 && out[at - 1]!.role !== "assistant" && out[at - 1]!.role !== "toolResult" && out[at - 1]!.role !== "system") at--;
    out.splice(at, 0, set(want ?? null));
  }
  return out.length === messages.length ? undefined : out;
}

/** The chat's hold on its extension: the base prompt options are reachable from a command context alone (P39). */
export interface InstructionsHandle {
  adopt(commandContext: unknown): void;
}

export function modelInstructionsExtension(source: InstructionsSource, onHandle: (handle: InstructionsHandle) => void = () => {}) {
  return {
    name: "sova-model-instructions",
    hidden: true,
    factory: (pi: PiExtensionAPI) => {
      /** The run's section body; null between runs. */
      let held: string | null = null;
      /** The last run's: pi keeps a woken run's prompt options after its end. */
      let last = "";
      /** The run began with no before_agent_start (agent.continue()): pi settles no such run. */
      let woken = false;
      let base: (() => { sections?: Record<string, string> }) | null = null;
      let modelNow: () => { provider: string; id: string } | undefined = () => undefined;

      const resolve = (): string => {
        if (source.for === "worker") return instructionsBody("worker", source.text);
        const m = modelNow();
        return m ? instructionsBody("main", mainTextFor(`${m.provider}/${m.id}`)) : "";
      };
      const syncBase = (body: string): void => {
        if (!base) return;
        try {
          const sections = base().sections;
          if (sections) placeLast(sections, body);
        } catch {
          base = null; // its session was replaced
        }
      };

      onHandle({
        adopt: (commandContext) => {
          const ctx = commandContext as { getSystemPromptOptions?: () => { sections?: Record<string, string> }; model?: { provider: string; id: string } };
          base = typeof ctx.getSystemPromptOptions === "function" ? () => ctx.getSystemPromptOptions!() : null;
          modelNow = () => ctx.model;
          syncBase(held ?? resolve());
        },
      });

      pi.on("before_agent_start", async (event, ctx) => {
        modelNow = () => ctx.model;
        held = last = resolve();
        woken = false;
        const sections = (event.systemPromptOptions as { sections?: Record<string, string> } | undefined)?.sections;
        if (sections) placeLast(sections, held);
        syncBase(held);
      });
      pi.on("agent_start", async (_event, ctx) => {
        // It fires again within one run (a retry, a compaction). pi counts the session idle only in a run no
        // before_agent_start began (P39): that one takes its text here, whatever a start that failed left held.
        if (held === null || ctx.isIdle()) {
          modelNow = () => ctx.model;
          held = last = resolve();
          woken = true;
        }
        syncBase(held);
      });
      // A tool change replaces the base options; pi builds the next request's prompt after this event.
      pi.on("turn_end", async () => {
        if (held !== null) syncBase(held);
      });
      pi.on("context_with_system", async (event) => {
        const messages = held === null ? undefined : withHeldInstructions(event.messages, held);
        return messages ? { messages } : undefined;
      });
      pi.on("agent_end", async () => {
        if (woken) held = null;
        woken = false;
      });
      pi.on("agent_settled", async () => {
        held = null;
      });

      pi.events?.on(PROMPT_TAIL_EVENT, (data: unknown) => {
        const ask = data as { version?: unknown; reply?: (block: string) => void } | undefined;
        if (ask?.version !== 1 || typeof ask.reply !== "function") return;
        const body = held ?? resolve();
        syncBase(body); // a mode switched since the last run may have put its section after this one
        for (const b of new Set([body, last])) if (b) ask.reply(rendered(b));
      });
    },
  };
}
