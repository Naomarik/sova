import type { Page } from "../../../shared/settings-kit";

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
            refused: "Naming uses the fallback, or the session keeps its title.",
            unchecked: { title: "Couldn't check which models are offered.", body: "Your saved choices stay, marked not verified.", retry: "Check Again" },
          },
        },
        // Fallback is a switch titled "Fallback" (Kit contract 9, form: "switch"): off is today's no-fallback line.
        {
          row: "summaries.titles-fallback",
          copy: {
            picker: "worker",
            none: {
              form: "switch",
              label: "Fallback",
              offLine: "No fallback: when the primary can't run, sessions keep their titles until it can.",
            },
          },
        },
        { view: "titles-policy", parts: ["summaries.titles-primary#policy"] },
        { view: "shorten-titles", parts: ["summaries.shorten-titles#block", "summaries.shorten-titles#failed"], actions: ["summaries.shorten-titles"] },
        {
          fact: "summaries.long-titles",
          hint: "Renames automatic, Overseer and older titles with the saved models. Titles you typed are never changed.",
        },
        { view: "stored-in", parts: ["frame:summaries#stored-in"] },
      ],
    },
  ],
} as const satisfies Page<"summaries">;
