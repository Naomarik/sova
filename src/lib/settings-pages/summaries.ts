import type { ModelWords, Page } from "../../../shared/settings-kit";

/**
 * Settings → Summaries' page (shared/settings-kit/page.ts), as its brief places the 32 inventory items
 * (settings-parallel/briefs/summaries.md): design J's two sections, Summary line and Session titles (append-only ids
 * `summary-line` and `session-titles`). Labels, rules, defaults and stores are the declarations'; every hint and intro
 * is today's wording (src/components/SummarizerSettings.tsx, src/components/SessionTitleSettings.tsx). J's invented
 * title-length/turn settings, locked state and confirm are not built.
 *
 * Summary line's two-model chain is the screen's G3 editor over `summaries.line-models` (SUM-003, SUM-006…SUM-012,
 * SUM-014); its Reset is the kit reset item (SUM-004). Session titles' switch, minute boxes and model rows are kit rows
 * (SUM-021…SUM-025); Shorten Long Titles and the Long titles count are drawn by the screen's views over the declared
 * action and fact (SUM-028, SUM-029).
 */

/** Today's Summaries model words, plain data (src/lib/summarizer-form.ts summarizerModelOptions): the background
 * offer's marks and empty options, for the summary line's row pickers and the title rows. */
export const SUMMARIES_WORKER_WORDS: ModelWords = {
  turnedOff: " — turned off",
  notVerified: " — not verified",
  notOffered: " — not offered",
  choose: "Choose a model",
  checking: "Checking…",
};

/** SUM-019's warning, read from the screen's titles info (bound by src/lib/summaries-state.ts; the page stays
 * Solid-free). Today's condition (SessionTitleSettings.tsx:50-55): the primary can't run and the fallback is unset or
 * can't run either — then "Primary: <why>." and, when it has one, "Fallback: <why>." */
export interface TitlesUnusableCopy {
  title: string;
  body: string;
  of: string;
}
let titlesUnusableCopy: (() => TitlesUnusableCopy | undefined) | null = null;
export function setTitlesUnusableCopy(read: (() => TitlesUnusableCopy | undefined) | null): void {
  titlesUnusableCopy = read;
}

export const PAGE = {
  screen: "summaries",
  sections: [
    {
      id: "summary-line",
      title: "Summary line",
      items: [
        { view: "summary-intro", parts: ["frame:summaries#intro"] },
        { reset: ["summaries.line-models"], label: "Reset to Defaults", part: "summaries.line-models#reset" },
        { editor: "summary-line", settings: ["summaries.line-models"], copy: { unchecked: { title: "Couldn't check which models are offered.", body: "Your saved choices stay, marked not verified.", retry: "Check Again" } } },
      ],
    },
    {
      id: "session-titles",
      title: "Session titles",
      items: [
        { view: "titles-intro", parts: ["frame:summaries#intro"] },
        {
          reset: [
            "summaries.titles-on",
            "summaries.titles-interval",
            "summaries.titles-quiet",
            "summaries.titles-primary",
            "summaries.titles-fallback",
          ],
          label: "Reset to Defaults",
          part: "summaries.titles-primary#reset",
        },
        {
          row: "summaries.titles-on",
          copy: {
            hint: "Names each session once, from its summary line, after it has been quiet for the time below. A title you or the Overseer set is never changed.",
          },
        },
        { row: "summaries.titles-interval", copy: { hint: "How often the sweep looks for sessions to name." } },
        { row: "summaries.titles-quiet", copy: { hint: "A session is named once nothing was written in it for this long." } },
        {
          row: "summaries.titles-primary",
          copy: {
            picker: "worker",
            offer: "background",
            words: SUMMARIES_WORKER_WORDS,
            refused: "Naming uses the fallback, or the session keeps its title.",
            unchecked: { title: "Couldn't check which models are offered.", body: "Your saved choices stay, marked not verified.", retry: "Check Again" },
          },
        },
        // Fallback is a switch titled "Fallback" (Kit contract 9, form: "switch"): off is today's no-fallback line.
        // SUM-019's warning is drawn on this row (always drawn, its switch off with no fallback) and marked with the
        // primary setting's name (of: summaries.titles-primary), as today's Session titles section says it once.
        {
          row: "summaries.titles-fallback",
          copy: {
            picker: "worker",
            offer: "background",
            // Kit 164: the none switch is labelled "Fallback" too; the legend stays as the row's accessible name but
            // is read aloud only, so "Fallback" is drawn once (master SessionTitleSettings.tsx:143-151).
            hideLabel: true,
            words: SUMMARIES_WORKER_WORDS,
            none: {
              form: "switch",
              label: "Fallback",
              offLine: "No fallback: when the primary can't run, sessions keep their titles until it can.",
              // Kit 163: turning Fallback on stages fallbackFor(primary) = the primary's backend, model and effort
              // blank (master SessionTitleSettings.tsx:149, delegate-form.ts:212-213); the backend comes from the
              // page's values map below, reading the primary row's draft.
              seed: { backend: "{backend}" },
            },
            get unusable() {
              return titlesUnusableCopy?.();
            },
          },
        },
        { view: "titles-policy", parts: ["summaries.titles-primary#policy"] },
        { view: "shorten-titles", parts: ["summaries.shorten-titles#block", "summaries.shorten-titles#failed"], actions: ["summaries.shorten-titles"] },
        // S1 (desk 5 W1): today's order is the count (and done line) first, then its hint (master
        // src/components/SessionTitleSettings.tsx:221-225); the kit fact row draws a hint above its value, so the
        // fact row carries no hint and the hint is the view right after it, marked with the fact (SUM-029).
        { fact: "summaries.long-titles" },
        { view: "long-titles-hint", parts: ["summaries.long-titles#hint"] },
        { view: "stored-in", parts: ["frame:summaries#stored-in"] },
      ],
    },
  ],
} as const satisfies Page<"summaries">;
