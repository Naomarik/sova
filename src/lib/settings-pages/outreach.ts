import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Outreach's page (shared/settings-kit/page.ts; tab id `outreach`), as its brief places the 86 inventory
 * items (settings-parallel/briefs/outreach.md), in design J's order: Sender numbers (the roster, the default choice,
 * the add form and the list states), Manage a number (the selected sender's card: its heading, Label, state, facts,
 * controls and phone linking/unlinking) and Defaults (Accept sends from, Pause all sending from this host, protected
 * paths and the notes). Labels and rules are the declarations' (shared/settings/outreach.ts); every hint and warning
 * is today's wording (the old src/components/OutreachSettings.tsx).
 *
 * The manage card draws its declared actions itself (its own control rows and the linking/unlinking flows), so the
 * editor item declares them (Kit item 99): each action's mark is checked inside the editor's region, and the find box
 * lists them under this section. No model picker, no G2 list row, no G4 held edit: the screen is gate G3.
 */
export const PAGE = {
  screen: "outreach",
  intro: "Send a person their gathering link on WhatsApp, from a sender that holds your number.",
  sections: [
    {
      id: "sender-numbers",
      title: "Sender numbers",
      items: [
        {
          editor: "senders",
          settings: ["outreach.sender", "outreach.numbers"],
          // Kit 120: the view-only local draft buttons inside this editor are named by the page's plain-data words.
          copy: { manage: "Manage", "remove-unsaved": "Remove Unsaved Number", add: "Add a Number", stage: "Add Number", cancel: "Cancel" },
        },
      ],
    },
    {
      id: "manage",
      items: [
        {
          editor: "manage",
          settings: ["outreach.labels"],
          actions: ["outreach.reconnect", "outreach.pause-sender", "outreach.start-sender", "outreach.check", "outreach.link-phone", "outreach.unlink"],
        },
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
