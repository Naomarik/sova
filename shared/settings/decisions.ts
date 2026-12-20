/**
 * Settings → Decisions (§app.decisions): who answers the small yes/no and pick-one questions behind
 * "needs you" flags, reconciled decisions and message labels, and which of those run. Kept in
 * `decisions.json` (server/decide-settings.ts), the Jev key in its own secret file. Every switch here is
 * followed by the Decisions checks themselves, from the next one.
 */
import { EXCLUSIONS_RULE, JEV_KEY_RULE, storedExclusions } from "../decision-limits";
import { RECONCILE_DEFAULT } from "../decisions";
import type { WorkerChoice } from "../protocol";
import { action, fact, gating, screen, setting } from "./decl-runtime";

const next = { context: "decisions", when: "next-check" } as const;
const chain = { ...next, by: ["server/decide-runtime.ts"] } as const;

/**
 * Every check that sends a session's text out, each gated by the features on, the excluded folders and
 * Never send TUI sessions (server/decide-settings.ts maySend, server/attention-signals.ts exclusionReason).
 */
const ATTENTION_PLACES = [
  { ...next, note: "after a turn, marks the row", by: ["server/attention-signals.ts"] },
  { context: "open-chats", when: "next-check", note: "alignment cards' triage", by: ["server/align-triage.ts"] },
  { context: "workers", when: "next-check", note: "a worker's checks", by: ["server/worker-checks.ts"] },
  { context: "merge-queue", when: "next-check", note: "follow-ups a merge left open", by: ["server/merge-followup.ts"] },
] as const;
const LABEL_PLACES = [
  { context: "open-chats", when: "next-message", note: "only messages sent while it is on are labelled", by: ["server/message-labeller.ts"] },
  { context: "usage", when: "next-message", note: "the Time Spent tab", by: ["server/time-spent-routes.ts"] },
] as const;

export const DECISIONS = screen("decisions", {
  "decisions.jev": setting<boolean>({
    id: "decisions.jev",
    kind: "switch",
    label: "Use Jev",
    words: ["classifier", "TypeSafe"],
    default: true,
    store: "decisions",
    key: "jev.enabled",
    save: "staged",
    followers: [{ ...chain, note: "Jev is asked first while on and keyed" }],
  }),
  "decisions.jev-key": setting<string>({
    id: "decisions.jev-key",
    kind: "text",
    label: "Jev key",
    words: ["API key"],
    secret: true,
    rule: JEV_KEY_RULE,
    default: "",
    store: "decisions-key",
    key: "",
    save: "immediate",
    available: { when: "jev-key-not-from-env", because: "The key comes from SOVA_JEV_KEY in the server's environment, so it can't be changed here." },
    followers: [{ ...chain, note: "Jev can answer only with a key" }],
  }),
  "decisions.save-key": action({
    id: "decisions.save-key",
    label: "Save Key",
    store: "decisions-key",
    words: ["Jev key"],
    effects: [{ ...chain, note: "checked with Jev, then stored; a key Jev refuses isn't stored" }],
  }),
  "decisions.remove-key": action({
    id: "decisions.remove-key",
    label: "Remove Key",
    store: "decisions-key",
    confirm: "The stored key is deleted from this machine. Jev stays switched on but can't answer until you save another.",
    effects: [{ ...chain, note: "Jev can't answer" }],
  }),
  "decisions.test": action({
    id: "decisions.test",
    label: "Test Decisions",
    words: ["probe", "check"],
    effects: [{ context: "decisions", when: "at-once", note: "one canned check through the saved chain", by: ["server/decide-routes.ts"] }],
  }),
  "decisions.jev-status": fact({ id: "decisions.jev-status", label: "Jev's status", words: ["key", "credit"], source: "probe" }),
  "decisions.chain": fact({ id: "decisions.chain", label: "Who answers", words: ["status", "ready"], source: "probe" }),
  "decisions.fallback": setting<WorkerChoice | null>({
    id: "decisions.fallback",
    kind: "model",
    label: "Fallback model",
    words: ["model", "local model"],
    default: null,
    ownerParse: true,
    store: "decisions",
    key: "fallback",
    save: "staged",
    followers: [{ ...chain, note: "answers when Jev is off or can't" }],
  }),
  "decisions.attention": setting<boolean>({
    id: "decisions.attention",
    kind: "switch",
    label: "Flag sessions that need you",
    words: ["needs you", "attention"],
    default: false,
    store: "decisions",
    key: "features.attention",
    save: "staged",
    followers: [
      ...ATTENTION_PLACES,
      { context: "overseer", when: "next-turn", note: "stalled sessions in its prompt", by: ["server/overseer.ts"] },
      { context: "session-list", when: "at-once", note: "rows carry the needs-you mark", by: ["server/sessions-index.ts"] },
    ],
  }),
  "decisions.reconcile": setting<boolean>({
    id: "decisions.reconcile",
    kind: "switch",
    label: "Reconcile decisions",
    words: ["contradictions", "hand-off"],
    default: RECONCILE_DEFAULT,
    store: "decisions",
    key: "features.reconcile",
    save: "staged",
    followers: [{ context: "gathering-sessions", when: "next-check", note: "decisions recorded in hand-off sessions are compared", by: ["server/reconcile.ts"] }],
  }),
  "decisions.message-labels": setting<boolean>({
    id: "decisions.message-labels",
    kind: "switch",
    label: "Label your messages",
    words: ["Time Spent", "labels"],
    default: false,
    store: "decisions",
    key: "features.messageLabels",
    save: "staged",
    followers: [
      ...LABEL_PLACES,
      { context: "open-chats", when: "next-message", note: "presses, programs, landings and acted-on messages are recorded", by: ["server/message-labels.ts"] },
      { context: "usage", when: "at-once", note: "the usage view's labels", by: ["server/usage-routes.ts"] },
    ],
  }),
  "decisions.never-send-tui": setting<boolean>({
    id: "decisions.never-send-tui",
    kind: "switch",
    label: "Never send TUI sessions",
    words: ["terminal", "privacy"],
    default: false,
    store: "decisions",
    key: "neverSendTui",
    save: "staged",
    followers: gating([...ATTENTION_PLACES, ...LABEL_PLACES], "never for a terminal session"),
  }),
  "decisions.exclusions": setting<string[]>({
    id: "decisions.exclusions",
    kind: "list",
    label: "Folders",
    words: ["exclude", "excluded folders", "privacy"],
    default: [],
    rule: EXCLUSIONS_RULE,
    parse: storedExclusions,
    store: "decisions",
    key: "exclusions",
    save: "staged",
    followers: gating(
      [...ATTENTION_PLACES, ...LABEL_PLACES, { context: "gathering-sessions", when: "next-check", note: "reconciling", by: ["server/reconcile.ts"] }],
      "never for these folders",
    ),
  }),
});
