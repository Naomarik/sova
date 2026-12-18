/**
 * Settings → Decisions (§app.decisions): who answers the small yes/no and pick-one questions behind
 * "needs you" flags, reconciled decisions and message labels, and which of those run. Kept in
 * `decisions.json` (server/decide-settings.ts), the Jev key in its own secret file. Every switch here is
 * followed by the Decisions checks themselves, from the next one.
 */
import { EXCLUSIONS_RULE } from "../decision-limits";
import { RECONCILE_DEFAULT } from "../decisions";
import { problemOf } from "../form-rules";
import type { WorkerChoice } from "../protocol";
import { action, fact, screen, setting } from "./declare";

const next = { context: "decisions", when: "next-check" } as const;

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
    followers: [{ ...next, note: "Jev is asked first while on and keyed" }],
  }),
  "decisions.jev-key": setting<string>({
    id: "decisions.jev-key",
    kind: "text",
    label: "Jev key",
    words: ["API key"],
    secret: true,
    default: "",
    store: "decisions-key",
    key: "",
    save: "immediate",
    available: { when: "jev-key-not-from-env", because: "The key comes from SOVA_JEV_KEY in the server's environment, so it can't be changed here." },
    followers: [{ ...next, note: "Jev can answer only with a key" }],
  }),
  "decisions.remove-key": action({
    id: "decisions.remove-key",
    label: "Remove Key",
    store: "decisions-key",
    confirm: "The stored key is deleted from this machine. Jev stays switched on but can't answer until you save another.",
    effects: [{ ...next, note: "Jev can't answer" }],
  }),
  "decisions.test": action({
    id: "decisions.test",
    label: "Test Decisions",
    words: ["probe", "check"],
    effects: [{ context: "decisions", when: "at-once", note: "one canned check through the saved chain" }],
  }),
  "decisions.chain": fact({ id: "decisions.chain", label: "Who answers", words: ["status", "ready"], source: "probe" }),
  "decisions.fallback": setting<WorkerChoice | null>({
    id: "decisions.fallback",
    kind: "model",
    label: "Fallback model",
    words: ["model", "local model"],
    default: null,
    store: "decisions",
    key: "fallback",
    save: "staged",
    followers: [{ ...next, note: "answers when Jev is off or can't" }],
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
    followers: [{ ...next, note: "after a turn, marks the row" }, { context: "overseer", when: "next-check", note: "the Overseer lists flagged sessions" }],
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
    followers: [{ context: "gathering-sessions", when: "next-check", note: "decisions recorded in hand-off sessions are compared" }],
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
    followers: [{ context: "open-chats", when: "next-message", note: "only messages sent while it is on are labelled" }],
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
    followers: [{ ...next, note: "a terminal session is never checked" }],
  }),
  "decisions.exclusions": setting<string[]>({
    id: "decisions.exclusions",
    kind: "list",
    label: "Folders",
    words: ["exclude", "excluded folders", "privacy"],
    default: [],
    rule: EXCLUSIONS_RULE,
    parse: (raw) => (Array.isArray(raw) && raw.every((e) => typeof e === "string") && problemOf(EXCLUSIONS_RULE, raw.join("\n")) === null ? raw : undefined),
    store: "decisions",
    key: "exclusions",
    save: "staged",
    followers: [{ ...next, note: "sessions in these folders are never checked" }],
  }),
});
