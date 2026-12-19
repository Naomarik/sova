import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Alignment's page (shared/settings-kit/page.ts). The words are today's (src/lib/alignment-draft.ts,
 * src/components/AlignmentSettings.tsx) until the pilot sets J's; labels, choices and defaults are the declarations'.
 */
export const PAGE = {
  screen: "alignment",
  intro: "How the align mode plans with you.",
  sections: [
    {
      id: "alignment-plan",
      items: [
        {
          row: "alignment.eagerness",
          copy: {
            hint: "Either way, nothing is built until you confirm a card.",
            choices: {
              eager: { label: "Eager", hint: "Opens an alignment card for any request that implies work, and leans toward asking first." },
              careful: { label: "Careful", hint: "Opens one when you want something changed; questions get their answer in chat." },
            },
          },
        },
        {
          row: "alignment.style",
          copy: {
            choices: {
              pm: { label: "Project manager", hint: "Screens, wording and behaviour only; no code. Technical detail folded into notes." },
              simplified: { label: "Simplified", hint: "Short sentences in everyday words, fewer items." },
              default: { label: "Technical", hint: "Files, code and technical trade-offs in the plan.", part: "technical" },
            },
          },
        },
        {
          group: "Added to a plan",
          hint: "Each works on its own, with any choice above.",
          items: [
            { row: "alignment.visuals", copy: { hint: "The align mode draws a wireframe or a flow on the alignment card when a picture explains faster than words." } },
            { row: "alignment.review", copy: { hint: "In align sessions, a read-only reviewer checks the plan and the diff of risky work, at most once each per alignment." } },
          ],
        },
      ],
    },
  ],
} as const satisfies Page<"alignment">;
