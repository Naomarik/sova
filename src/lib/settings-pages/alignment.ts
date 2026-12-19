import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Alignment's page (shared/settings-kit/page.ts), as its brief places the 17 inventory items
 * (settings-parallel/briefs/alignment.md). Labels, choices and defaults are the declarations'; every hint is today's
 * wording (src/components/AlignmentSettings.tsx), the timing sentences included; no J sample copy.
 *
 * Open, settled by the leads named, not here:
 * - A1: Adversarial review in its own section (as the brief draws it: one where-word per heading) or all four in
 *   one section with a place tag per row. Drawn as the brief has it until decided.
 * - A2: whether Reset Alignment to Defaults resets Adversarial review too. Until decided, the page has no reset.
 * - A3: J's captions ("When work begins.", "How a plan reads.", "Added to a plan") are not used; the legends are
 *   today's (the declarations' labels, and "Visuals" over Draw when it helps).
 * - A5: whether a timing hint stays when a derived when-line is printed. Under q12 none is printed, so the hints
 *   keep today's timing sentences (ALN-010, ALN-015, ALN-016, ALN-017).
 */
export const PAGE = {
  screen: "alignment",
  intro: "How the align mode plans with you.",
  sections: [
    {
      id: "choices",
      title: "Plan choices",
      items: [
        {
          row: "alignment.eagerness",
          copy: {
            hint: "Either way, nothing is built until you confirm a card. Reaches open chats at their next message.",
            choices: {
              eager: { label: "Eager", hint: "Opens an alignment card for any request that implies work, and leans toward asking first." },
              careful: { label: "Careful", hint: "Opens one when you want something changed; questions get their answer in chat." },
            },
          },
        },
        {
          row: "alignment.style",
          copy: {
            hint: "Reaches open chats at their next message.",
            choices: {
              pm: { label: "Project manager", hint: "Screens, wording and behaviour only; no code. Technical detail folded into notes." },
              simplified: { label: "Simplified", hint: "Short sentences in everyday words, fewer items." },
              default: { label: "Technical", hint: "Files, code and technical trade-offs in the plan.", part: "technical" },
            },
          },
        },
        {
          group: "Visuals",
          items: [
            {
              row: "alignment.visuals",
              copy: { hint: "The align mode draws a wireframe or a flow on the alignment card when a picture explains faster than words. Applies to sessions you start after saving." },
            },
          ],
        },
        { view: "sample-plan", parts: ["frame:alignment#sample"] },
      ],
    },
    {
      id: "review",
      title: "Adversarial review",
      items: [
        {
          row: "alignment.review",
          copy: { hint: "In align sessions, a read-only reviewer checks the plan and the diff of risky work, at most once each per alignment. Applies to sessions you start after saving." },
        },
      ],
    },
    {
      id: "connected",
      title: "Connected settings",
      items: [{ view: "connected", parts: ["alignment.eagerness#profiles", "frame:alignment#review-model", "frame:alignment#overrides"] }],
    },
  ],
} as const satisfies Page<"alignment">;
