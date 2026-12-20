/**
 * Settings → Summaries (§app.settings-dialog/summaries): the models that write the summary line under each
 * session's title (pi-config's topic-outline extension, in `topic-outline.json`, shared with pi in the
 * terminal: the screen writes only its two models) and the ones that name sessions (Sova's own
 * `session-titles-settings.json`, one per host), with the sweep that names them.
 */
import { latestClaude } from "../../pi-config/extensions/claude-code/catalog.ts";
import type { SummarizerChoice, WorkerChoice } from "../protocol";
import { TITLE_RULES } from "../session-title-limits";
import { action, fact, screen, setting } from "./decl-runtime";
import type { Followers } from "./declare";

/** The title sweep (server/session-autotitle.ts), read at each run; the timer takes a new interval from its next run. */
const SWEEP: Followers = [{ context: "titles", when: "next-sweep", by: ["server/session-autotitle.ts"] }];

/** The title models: the sweep, Shorten Long Titles, and the Project Assistant's versions' summaries. */
const TITLE_MODELS: Followers = [
  { context: "titles", when: "next-sweep", note: "naming a session, and Shorten Long Titles", by: ["server/session-autotitle.ts"] },
  { context: "project-assistant", when: "next-request", note: "its versions' summaries", by: ["server/version-summaries.ts"] },
];

const PRIMARY: WorkerChoice = { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", effort: "off" };

/** One model of the summary line, with its own limit in topic-outline.json's entry (timeoutMs, maxBudgetUsd). */
export interface SummaryLineModel extends SummarizerChoice {
  timeoutMs?: number;
  maxBudgetUsd?: number;
}

/**
 * The summary line's chain, `summarizers` in topic-outline.json: the primary and the fallback, each with its own
 * timeout and budget when set (the composite's members; the Create chat's `summaries.limits` card sets the limits).
 */
export interface SummaryLineSettings {
  primary: SummaryLineModel;
  fallback: SummaryLineModel | null;
}

export const SUMMARIES = screen("summaries", {
  "summaries.line-models": setting<SummaryLineSettings>({
    id: "summaries.line-models",
    kind: "composite",
    label: "Summary line",
    words: ["summary model", "primary", "fallback", "branch summaries", "topic outline"],
    // Today's defaultConfig (pi-config/extensions/topic-outline/config.ts): each model's timeout and budget included.
    default: {
      primary: { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", timeoutMs: 60_000 },
      fallback: { backend: "claude-code", model: latestClaude("sonnet").id, timeoutMs: 45_000, maxBudgetUsd: 0.05 },
    },
    // The chain is a list the extension filters (an entry it can't run is skipped): its primary and fallback are the first two it keeps.
    ownerParse: true,
    store: "topic-outline",
    key: "summarizers",
    save: "staged",
    resolves: { overridden: "a trusted project's own .pi/topic-outline.json" },
    setElsewhere: { where: "a Create chat's Sova settings card (summaries.limits)", by: ["server/sova-settings.ts"] },
    followers: [
      { context: "summaries", when: "next-session", note: "the summary line of sessions started afterwards and each model's time and budget limit, here and in pi in the terminal", by: ["pi-config/extensions/topic-outline/index.ts", "pi-config/extensions/topic-outline/config.ts"] },
      { context: "merge-queue", when: "at-once", note: "its next branch summary and each model's time and budget limit", by: ["server/merge-queue/branch-summaries.ts"] },
    ],
  }),
  "summaries.titles-on": setting<boolean>({
    id: "summaries.titles-on",
    kind: "switch",
    label: "Name sessions automatically",
    words: ["session titles", "auto titles", "rename"],
    default: true,
    store: "session-titles",
    key: "enabled",
    save: "staged",
    followers: SWEEP,
  }),
  "summaries.titles-interval": setting<number>({
    id: "summaries.titles-interval",
    kind: "number",
    label: "Check every (minutes)",
    words: ["session titles", "sweep"],
    rule: TITLE_RULES.intervalMinutes,
    default: 5,
    store: "session-titles",
    key: "intervalMinutes",
    save: "staged",
    followers: SWEEP,
  }),
  "summaries.titles-quiet": setting<number>({
    id: "summaries.titles-quiet",
    kind: "number",
    label: "After quiet for (minutes)",
    words: ["session titles", "idle"],
    rule: TITLE_RULES.quietMinutes,
    default: 5,
    store: "session-titles",
    key: "quietMinutes",
    save: "staged",
    followers: SWEEP,
  }),
  "summaries.titles-primary": setting<WorkerChoice>({
    id: "summaries.titles-primary",
    kind: "model",
    label: "Primary",
    words: ["session titles", "title model"],
    default: PRIMARY,
    ownerParse: true,
    store: "session-titles",
    key: "primary",
    save: "staged",
    followers: TITLE_MODELS,
  }),
  "summaries.titles-fallback": setting<WorkerChoice | null>({
    id: "summaries.titles-fallback",
    kind: "model",
    label: "Fallback",
    words: ["session titles", "title model"],
    default: { backend: "claude-code", model: latestClaude("sonnet").id, effort: "low" },
    ownerParse: true,
    dependsOn: "the primary in force: a fallback that is the same model is none, the default fallback included",
    store: "session-titles",
    key: "fallback",
    save: "staged",
    followers: TITLE_MODELS,
  }),
  "summaries.shorten-titles": action({
    id: "summaries.shorten-titles",
    label: "Shorten Long Titles",
    words: ["session titles", "rename"],
    effects: [{ context: "titles", when: "at-once", note: "renames this host's long automatic, Overseer and older titles with the saved models", by: ["server/session-autotitle.ts"] }],
  }),
  "summaries.long-titles": fact({ id: "summaries.long-titles", label: "Long titles", words: ["session titles"], source: "probe" }),
});
