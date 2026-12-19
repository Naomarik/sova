import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Outreach's page (shared/settings-kit/page.ts; tab id `outreach`), as its brief places the 86 inventory
 * items (settings-parallel/briefs/outreach.md), in design J's order: Sender numbers (the roster, the default choice,
 * the add form and the list states), Manage a number (the selected sender's card: its heading, Label, state, facts,
 * controls and phone linking/unlinking) and Defaults (Accept sends from, Pause all sending from this host, protected
 * paths and the notes). Labels and rules are the declarations' (shared/settings/outreach.ts); every hint and warning
 * is today's wording (the old src/components/OutreachSettings.tsx).
 *
 * Held over from the old screen for the brief's gap: the default sender radios over the composite `outreach.sender`
 * wait on Kit item 47 (a choice over a composite), so the roster's default choice is drawn read-only here and listed
 * as a gap (the brief's ruling). No model picker, no G2 list row, no G4 held edit: the screen is gate G3.
 */
export const PAGE = {
  screen: "outreach",
  intro: "Send a person their gathering link on WhatsApp, from a sender that holds your number.",
  sections: [
    {
      id: "sender-numbers",
      title: "Sender numbers",
      items: [{ editor: "senders", settings: ["outreach.sender", "outreach.numbers"] }],
    },
    {
      id: "manage",
      items: [
        { editor: "manage", settings: ["outreach.labels"] },
        // The manage card draws these buttons itself (its own control rows and the linking/unlinking flows); the page
        // places their declared actions in this section so the find box opens a hit on one here. The page's own rows
        // for them are hidden (OUTREACH_ACTIONS).
        { button: "outreach.reconnect" },
        { button: "outreach.pause-sender" },
        { button: "outreach.start-sender" },
        { button: "outreach.check" },
        { button: "outreach.link-phone" },
        { button: "outreach.unlink" },
      ],
    },
    {
      id: "defaults",
      title: "Defaults",
      items: [
        { editor: "accept-from", settings: ["outreach.accept-from"] },
        { row: "outreach.paused" },
        {
          view: "defaults-extra",
          parts: ["outreach.sender#default-removed", "outreach.sender#protected-paths", "outreach.sender#sandbox", "outreach.sender#history-warning"],
        },
      ],
    },
  ],
} as const satisfies Page<"outreach">;
