import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Alignment's page (shared/settings-kit/page.ts), as its brief places the 17 inventory items
 * (settings-parallel/briefs/alignment.md). Labels, choices and defaults are the declarations'; every hint is today's
 * wording (src/components/AlignmentSettings.tsx), the timing sentences included; no J sample copy.
 *
 * Settled by the main chat's rulings (settings-parallel/briefs/RULINGS.md):
 * - A1: two sections, one per place (Plan choices: This computer; Adversarial review: This host); no tag per row.
 * - A2: Reset Alignment to Defaults resets Plan choices only, in an unheaded last block.
 * - A5: today's timing hints stay (ALN-010, ALN-015, ALN-016, ALN-017); the when-line prints nothing for now.
 * Settled by verdict (b) on J-085..J-088 (today's words and control stay):
 * - A3: J's captions ("When work begins.", "How a plan reads.", "Added to a plan") are not used; the legends are
 *   today's (the declarations' labels, and "Visuals" over Draw when it helps).
 * Not drawn yet, the brief's additions: the sample plan beside the choices (#12), the review model and the profiles
 * that override Alignment under Connected settings (#8, #9). Today's closing line (ALN-006) is what Connected
 * settings holds until they come.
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
      items: [{ view: "connected", parts: ["alignment.eagerness#profiles"] }],
    },
    { id: "defaults", items: [{ reset: ["alignment.eagerness", "alignment.style", "alignment.visuals"], label: "Reset Alignment to Defaults", part: "frame:alignment#reset" }] },
  ],
} as const satisfies Page<"alignment">;
