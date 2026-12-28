/**
 * Settings → Overseer's limits, read by the form (src/lib/overseer-draft.ts) and by the save
 * (server/overseer-store.ts), so the form never sends what the server refuses and both say it in
 * the same words (shared/form-rules.ts).
 */
import { EXTRA_PROMPT_MAX } from "./extra-prompt-max";
import type { TextRule, WholeRule } from "./form-rules";
import type { OverseerCaps, OverseerQuickAction, WorkerChoice } from "./protocol";
import { latestClaude } from "../pi-config/extensions/claude-code/catalog.ts";

export const CAP_MAX = 1000;
export const QUICK_ACTIONS_MAX = 12;
export const NOTES_MAX = 8000;
/** Past QUICK_ACTIONS_MAX: the form and the save say this. */
export const TOO_MANY_QUICK_ACTIONS = `There can be at most ${QUICK_ACTIONS_MAX} quick actions.`;
export { EXTRA_PROMPT_MAX };

export const CAP_KEYS = ["createPerTurn", "promptsPerTurn", "archivesPerTurn", "concurrentSessions", "explorePerTurn", "linksPerTurn", "orgWritesPerTurn", "gatherPerTurn", "extRunsPerTurn"] as const satisfies readonly (keyof OverseerCaps)[];

export const DEFAULT_CAPS: OverseerCaps = { createPerTurn: 5, promptsPerTurn: 10, archivesPerTurn: 50, concurrentSessions: 10, explorePerTurn: 2, linksPerTurn: 3, orgWritesPerTurn: 20, gatherPerTurn: 3, extRunsPerTurn: 5 };

export const CAP_LABEL: Record<keyof OverseerCaps, { label: string; hint: string }> = {
  createPerTurn: { label: "Sessions created", hint: "New sessions it may create, per message you send." },
  promptsPerTurn: { label: "Prompts to other sessions", hint: "Messages it may send to other sessions, per message you send." },
  archivesPerTurn: { label: "Sessions archived", hint: "Sessions it may archive, per message you send." },
  concurrentSessions: {
    label: "Running at once",
    hint:
      "How many sessions the Overseer started or messaged may be working at the same time. Starting a session, or messaging one " +
      "that isn't already counted, needs a free slot; when none is free, the Overseer waits or asks you. Sessions you started " +
      "count only once the Overseer messages them.",
  },
  explorePerTurn: { label: "Ideas explored", hint: "Idea explorers it may launch, per message you send." },
  linksPerTurn: { label: "Links made", hint: "Sessions it may link across hosts, per message you send." },
  orgWritesPerTurn: { label: "Organization changes", hint: "Changes it may make to organizations, projects, rosters and project overseers, per message you send." },
  gatherPerTurn: { label: "Gathering sessions started", hint: "Gathering sessions and offers it may start, per message you send." },
  extRunsPerTurn: { label: "Extension commands run", hint: "Extension commands it may run, per message you send." },
};

export const CAP_RULES = Object.fromEntries(CAP_KEYS.map((k) => [k, { kind: "whole", label: CAP_LABEL[k].label, min: 0, max: CAP_MAX }])) as Record<keyof OverseerCaps, WholeRule>;

/** A quick action's three boxes; the label each sentence uses is "Quick action {n}'s label". */
export const QA_RULES = {
  label: { kind: "text", label: "label", min: 1, max: 40, trim: true },
  description: { kind: "text", label: "description", max: 120, trim: true },
  prompt: { kind: "text", label: "prompt", min: 1, max: 2000, trim: true },
} satisfies Record<"label" | "description" | "prompt", TextRule>;

export const qaLabel = (n: number, field: keyof typeof QA_RULES): string => `Quick action ${n}'s ${QA_RULES[field].label}`;

export const NOTES_RULE: TextRule = { kind: "text", label: "Standing notes", max: NOTES_MAX };

/** Notes each way a pairing takes before that direction pauses (§app.overseer/pairs), unless
    changed in Settings; null there is Unlimited, checked apart from the rule (a blank box never is).
    Every default of the pairing note limit (settings, defaults info, reset, ∞ off) derives from it. */
export const DEFAULT_PAIR_NOTES = 80;
export const PAIR_NOTES_MAX = 1000;
export const PAIR_NOTES_LABEL = {
  label: "Notes each way, per pairing",
  hint: `How many notes each chat in a pairing may send the other before that direction pauses. ${DEFAULT_PAIR_NOTES} by default.`,
};
export const PAIR_NOTES_RULE: WholeRule = { kind: "whole", label: PAIR_NOTES_LABEL.label, min: 1, max: PAIR_NOTES_MAX };
export const EXTRA_PROMPT_RULE: TextRule = { kind: "text", label: "Extra instructions", max: EXTRA_PROMPT_MAX };

/** The exploratory agent sova_idea `explore` launches: the Claude catalog's current Opus through Claude Code. */
export const defaultExplorer = (): WorkerChoice => ({ backend: "claude-code", model: latestClaude("opus").id, effort: "medium" });

/** The quick actions Sova ships (version 2 of the settings file). */
export const DEFAULT_QUICK_ACTIONS: OverseerQuickAction[] = [
  {
    id: "get-moving",
    label: "Get Things Moving",
    description: "Every session stuck on a next step, checked now, on one card. Nothing is sent until you apply.",
    prompt:
      "Get things moving. Find every session from the last few days that is stuck on a next step: waiting on my go-ahead, ready to land, a failed check, a finished plan not yet built, a merge conflict, or an error that stopped its turn. Check each one now: its last reply, its branch and merge state, its last check (passed or failed, before or after the newest commit), and its open questions with their recommendations. Drop anything that has merged or moved on, and rebuild the card if a session changes while you work. Then give me one card, one row per session, under a section for why it is stuck: what it is, why it's stuck, and the exact message your Go sends. Default each row to your recommendation, and default risky ones (conflicts, publishing, failures unrelated to the work) to Not Yet. A row with a real choice gets its own options. Sessions that only wait on their own questions go in a list under the card with your recommendations, not on the card. Send nothing until I apply.",
  },
  {
    id: "tidy",
    label: "Tidy Up",
    description: "Finished and stale sessions sorted onto one card to archive or keep. Nothing is archived until you apply.",
    prompt:
      "Tidy up. Look at every session started in Sova that isn't archived, and check each one now: its last reply, its branch and merge state, uncommitted changes, open questions, and whether anything is running in it. Sort them into sections. Done: the work merged, or the research or answer was delivered. Stale: it went nowhere (paused, no work done, idle with nothing built). Worth Keeping: unmerged work, uncommitted changes, open questions, or anything still running. Then give me one card, one row per session, under its section. Each row's note says what it was, what state it's in and why archiving fits, or, under Worth Keeping, what archiving would put at risk. Rows under Done and Stale default to Archive, rows under Worth Keeping to Keep. On a Done row whose work merged, offer Archive & Remove Worktree and default to it. Leave out sessions open in a terminal or working right now, and say how many you left out and why. Archive nothing until I apply.",
  },
];
