/**
 * Settings → Overseer (§app.settings-dialog/overseer): how forward the Overseer is, the model it runs on,
 * the limits it checks before acting, its quick actions, standing notes, idea explorer, extra
 * instructions and whether a restart's cut-off turns resume. Kept in `overseer.json`
 * (server/overseer-store.ts), the standing notes in their own file; read at each use, so a save reaches
 * the Overseer from its next turn.
 */
import { CAP_LABEL, CAP_RULES, DEFAULT_CAPS, DEFAULT_PAIR_NOTES, DEFAULT_QUICK_ACTIONS, EXTRA_PROMPT_RULE, NOTES_RULE, PAIR_NOTES_RULE, defaultExplorer } from "../overseer-limits";
import type { MemoryType, OverseerCaps, OverseerProactivity, OverseerQuickAction, WorkerChoice } from "../protocol";
import { check } from "../form-rules";
import { fact, screen, setting } from "./decl-runtime";
import type { Followers } from "./declare";

/** The Overseer itself, from its next turn: the loop and its prompt (server/overseer.ts). */
const TURN: Followers = [{ context: "overseer", when: "next-turn", by: ["server/overseer.ts"] }];

/** A per-message limit, checked by the Overseer's tools before each action. */
const cap = <const N extends string>(name: N, key: keyof OverseerCaps, words: readonly string[]) =>
  setting<number>({
    id: `overseer.${name}`,
    kind: "number",
    label: CAP_LABEL[key].label,
    words: ["limits", ...words],
    rule: CAP_RULES[key],
    default: DEFAULT_CAPS[key],
    store: "overseer",
    key: `caps.${key}`,
    save: "staged",
    followers: [{ context: "overseer", when: "next-turn", note: "checked before each action it takes", by: ["server/overseer.ts"] }],
  });

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
type OverseerMemory = { on: boolean; type: MemoryType; size?: number };

export const OVERSEER = screen("overseer", {
  "overseer.proactivity": setting<OverseerProactivity>({
    id: "overseer.proactivity",
    kind: "choice",
    label: "Proactivity",
    words: ["Needs you", "Brief Me", "List Only"],
    choices: ["off", "badge", "brief"],
    default: "badge",
    store: "overseer",
    key: "proactivity",
    save: "staged",
    followers: [
      { context: "overseer", when: "next-check", note: "Brief Me: a message when something new needs you", by: ["server/overseer.ts"] },
      { context: "session-list", when: "at-once", note: "the Needs you list (Off hides it)", by: ["server/overseer.ts", "src/components/Sidebar.tsx"] },
    ],
  }),
  "overseer.model": setting<string | null>({
    id: "overseer.model",
    kind: "model",
    label: "Model",
    words: ["Overseer model", "pi's default"],
    default: null,
    ownerParse: true,
    store: "overseer",
    key: "model",
    save: "staged",
    followers: [{ context: "overseer", when: "next-turn", note: "applied while it is idle; never new sessions' model", by: ["server/overseer.ts"] }],
  }),
  "overseer.thinking": setting<string | null>({
    id: "overseer.thinking",
    kind: "choice",
    label: "Thinking",
    words: ["effort", "reasoning"],
    choices: ["off", "minimal", "low", "medium", "high", "xhigh", "max"],
    default: null,
    parse: (raw) => (raw === null ? null : typeof raw === "string" && ["off", "minimal", "low", "medium", "high", "xhigh", "max"].includes(raw) ? raw : undefined),
    store: "overseer",
    key: "thinking",
    save: "staged",
    followers: [{ context: "overseer", when: "next-turn", note: "applied while it is idle", by: ["server/overseer.ts"] }],
  }),
  "overseer.running-at-once": setting<number>({
    id: "overseer.running-at-once",
    kind: "number",
    label: CAP_LABEL.concurrentSessions.label,
    words: ["limits", "running", "slots"],
    rule: CAP_RULES.concurrentSessions,
    default: DEFAULT_CAPS.concurrentSessions,
    store: "overseer",
    key: "caps.concurrentSessions",
    save: "staged",
    followers: [
      { context: "overseer", when: "next-turn", note: "a free slot before starting or messaging a session", by: ["server/overseer.ts"] },
      { context: "open-chats", when: "at-once", note: "a session cut off when its process died resumes only into a free slot", by: ["server/overseer.ts"] },
    ],
  }),
  "overseer.running-now": fact({ id: "overseer.running-now", label: "Running now", words: ["slots", "running"], source: "probe" }),
  "overseer.sessions-created": cap("sessions-created", "createPerTurn", ["sessions created"]),
  "overseer.prompts-sent": cap("prompts-sent", "promptsPerTurn", ["prompts"]),
  "overseer.sessions-archived": cap("sessions-archived", "archivesPerTurn", ["archive"]),
  "overseer.ideas-explored": cap("ideas-explored", "explorePerTurn", ["ideas", "explorer"]),
  "overseer.links-made": cap("links-made", "linksPerTurn", ["links", "hosts"]),
  "overseer.organization-changes": cap("organization-changes", "orgWritesPerTurn", ["organizations", "projects"]),
  "overseer.gatherings-started": cap("gatherings-started", "gatherPerTurn", ["gathering", "offers"]),
  "overseer.extension-commands": cap("extension-commands", "extRunsPerTurn", ["extension commands"]),
  "overseer.pair-notes": setting<number | null>({
    id: "overseer.pair-notes",
    kind: "number",
    label: "Notes each way",
    words: ["pairing", "paired chats", "unlimited"],
    rule: PAIR_NOTES_RULE,
    default: DEFAULT_PAIR_NOTES,
    // null is Unlimited (the ∞ button), checked apart from the rule.
    parse: (raw) => (raw === null ? null : typeof raw === "number" && check(PAIR_NOTES_RULE, raw).ok ? raw : undefined),
    store: "overseer",
    key: "pairNotesEachWay",
    save: "staged",
    followers: [
      {
        context: "open-chats",
        when: "next-message",
        note: "a paired chat's next note, and the pairing's view",
        by: ["server/overseer-pair-tools.ts", "server/topic-pairs.ts", "server/topics.ts"],
      },
    ],
  }),
  "overseer.quick-actions": setting<OverseerQuickAction[]>({
    id: "overseer.quick-actions",
    kind: "composite",
    label: "Quick actions",
    words: ["Quick Actions button", "prompts"],
    default: DEFAULT_QUICK_ACTIONS,
    ownerParse: true,
    store: "overseer",
    key: "quickActions",
    save: "staged",
    followers: [{ context: "overseer", when: "at-once", note: "its composer's Quick Actions list, read again when Settings closes", by: ["src/lib/overseer-quick-actions.ts", "src/components/OverseerView.tsx"] }],
  }),
  "overseer.notes": setting<string>({
    id: "overseer.notes",
    kind: "text",
    label: "Standing notes",
    words: ["notes", "memory"],
    rule: NOTES_RULE,
    default: "",
    // The owner reads the whole file, whatever its length; the rule holds only a save.
    parse: (raw) => (typeof raw === "string" ? raw : undefined),
    store: "overseer-notes",
    key: "",
    save: "staged",
    followers: [{ context: "overseer", when: "next-turn", note: "read every turn; it can add to them", by: ["server/overseer.ts", "server/overseer-tools.ts"] }],
  }),
  "overseer.explorer": setting<WorkerChoice>({
    id: "overseer.explorer",
    kind: "model",
    label: "Idea explorer",
    words: ["explorer", "backend", "effort", "ideas"],
    default: defaultExplorer(),
    ownerParse: true,
    store: "overseer",
    key: "explorer",
    save: "staged",
    followers: [{ context: "workers", when: "next-worker", note: "the agent it launches to plan an idea", by: ["server/overseer.ts"] }],
  }),
  "overseer.extra-instructions": setting<string>({
    id: "overseer.extra-instructions",
    kind: "text",
    label: "Extra instructions",
    words: ["system prompt", "instructions"],
    rule: EXTRA_PROMPT_RULE,
    default: "",
    store: "overseer",
    key: "extraSystemPrompt",
    save: "staged",
    followers: [{ ...TURN[0], note: "added after its own prompt" }],
  }),
  "overseer.auto-resume": setting<boolean>({
    id: "overseer.auto-resume",
    kind: "switch",
    label: "Resume interrupted sessions",
    words: ["after a restart", "crash", "resume"],
    default: true,
    store: "overseer",
    key: "autoResume",
    save: "staged",
    // Read when a chat's or a worker's process dies (server/chat-runtime/crash.ts, per call): a chat or worker
    // started before the save follows the new value when it later dies.
    followers: [
      {
        context: "open-chats",
        when: "at-once",
        note: "a session whose turn its process's death cut off gets one message to continue",
        by: ["server/chat-host.ts", "server/chat-runtime/crash.ts", "server/overseer.ts"],
      },
      { context: "workers", when: "at-once", note: "a worker whose process died", by: ["server/chat-runtime/crash.ts", "server/chat-workers.ts"] },
    ],
  }),
  "overseer.memory": setting<OverseerMemory | null>({
    id: "overseer.memory",
    kind: "composite",
    label: "Overseer memory",
    words: ["memory", "UniiChat", "Zoomable"],
    default: null,
    parse: (raw) => {
      if (!isRecord(raw) || typeof raw.on !== "boolean" || (raw.type !== "uniichat" && raw.type !== "zoomable")) return undefined;
      const size = typeof raw.size === "number" && Number.isInteger(raw.size) && raw.size >= 8 && raw.size <= 512 ? raw.size : undefined;
      return { on: raw.on, type: raw.type, ...(size !== undefined ? { size } : {}) };
    },
    store: "overseer",
    key: "memory",
    save: "immediate",
    setElsewhere: { where: "the Overseer chat's own memory switch (none means on, UniiChat)", by: ["server/memory/routes.ts"] },
    followers: [
      { context: "overseer", when: "next-message", note: "whether it keeps memory, and its type", by: ["server/chat-manager.ts", "server/overseer.ts"] },
      { context: "overseer", when: "at-once", note: "its memory outline while no one holds its conversation", by: ["server/memory/routes.ts"] },
    ],
  }),
});
