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
        // Use Jev, then its status line with Test Decisions at the end and what the test said, in one list.
        { editor: "jev", settings: ["decisions.jev"], facts: ["decisions.jev-status"], actions: ["decisions.test"] },
      ],
    },
    {
      id: "secret-key",
      title: "Secret key",
      items: [{ editor: "secret-key", settings: ["decisions.jev-key"], actions: ["decisions.save-key", "decisions.remove-key"] }],
    },
    {
      id: "fallback",
      title: "Fallback",
      items: [
        { view: "fallback-about", parts: ["decisions.fallback#about"] },
        { editor: "fallback", settings: ["decisions.fallback"] },
        { view: "chain", parts: ["decisions.chain#line"], facts: ["decisions.chain"] },
      ],
    },
    {
      id: "features",
      title: "Features",
      items: [
        { editor: "features", settings: ["decisions.attention", "decisions.reconcile", "decisions.message-labels"] },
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
            lines: { rows: 3 },
            hint: "One per line. Sessions in these folders, and their subfolders, are never checked.",
            placeholder: "~/work/client",
          },
        },
        { view: "stored-in", parts: ["frame:decisions#stored-in"] },
      ],
    },
  ],
} as const satisfies Page<"decisions">;
