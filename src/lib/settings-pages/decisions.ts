import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Decisions' page (shared/settings-kit/page.ts), as its brief places the 41 inventory items
 * (settings-parallel/briefs/decisions.md). Labels, choices and defaults are the declarations'; the hints are today's
 * wording; no J sample copy. The key area and the fallback model are the screen's own G3 editors over kit rows; the
 * read-only lines (about lines, status, test result, warnings, chain, stored-in) are the screen's views.
 *
 * Section ids are append-only: jev-classifier, secret-key, fallback, features, never-send.
 */
export const PAGE = {
  screen: "decisions",
  intro:
    "Sova can ask a small classifier about your sessions, for the features switched on below. Nothing is sent until Jev or a fallback model can answer. Each check sends a short, redacted excerpt of one session — at most its title, the last exchange, and recent tool names — to Jev (TypeSafe) or your fallback model; never whole transcripts, images, or files. The Overseer's own sessions are never checked.",
  sections: [
    {
      id: "jev-classifier",
      title: "Jev classifier",
      items: [
        { view: "jev-about", parts: ["decisions.jev#about"] },
        { row: "decisions.jev" },
        { view: "jev-status", parts: [] },
        { view: "test-action", parts: ["decisions.test"] },
        { view: "test-result", parts: ["decisions.test#result"] },
      ],
    },
    {
      id: "secret-key",
      title: "Secret key",
      items: [{ editor: "secret-key", settings: ["decisions.jev-key"] }],
    },
    {
      id: "fallback",
      title: "Fallback",
      items: [
        { editor: "fallback", settings: ["decisions.fallback"] },
        { view: "chain", parts: [] },
      ],
    },
    {
      id: "features",
      title: "Features",
      items: [
        {
          row: "decisions.attention",
          copy: {
            hint: "After a turn, checks whether the reply waits on you (a decision, an approval or information) or says it is done without checking, notices a team gone quiet and whether a merge left work open, and marks the row. The Overseer and Needs you list them too.",
          },
        },
        {
          row: "decisions.reconcile",
          copy: { hint: "Compares decisions recorded in hand-off sessions and sends contradictions to whoever decides. Only the decision text is sent." },
        },
        {
          row: "decisions.message-labels",
          copy: {
            hint: "Labels each message you type or dictate by what it asks for, and shows the time on each in the session's Time Spent tab. Only messages sent while this is on. The agent never sees a label.",
          },
        },
        { view: "features-unavailable", parts: ["decisions.chain#unavailable"] },
        { view: "features-notes", parts: ["frame:decisions#save-notes"] },
      ],
    },
    {
      id: "never-send",
      title: "Never send",
      items: [
        { row: "decisions.never-send-tui", copy: { hint: "Sessions started in the pi terminal stay on this machine." } },
        {
          row: "decisions.exclusions",
          copy: {
            hint: "One per line. Sessions in these folders, and their subfolders, are never checked.",
            placeholder: "~/work/client",
          },
        },
        { view: "stored-in", parts: ["frame:decisions#stored-in"] },
      ],
    },
  ],
} as const satisfies Page<"decisions">;
