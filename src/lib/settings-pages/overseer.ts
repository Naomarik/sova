import type { Page } from "../../../shared/settings-kit";
import { CAP_LABEL, PAIR_NOTES_LABEL } from "../../../shared/overseer-limits";

/**
 * Settings → Overseer's page (shared/settings-kit/page.ts), as its brief places the 59 inventory items
 * (settings-parallel/briefs/overseer.md): Proactivity, Model, Limits, Quick actions, Standing notes, Advanced (folded),
 * then the stored-in line. Labels, choices, rules and defaults are the declarations'; every hint and about line is
 * today's wording (src/components/OverseerSettings.tsx, shared/overseer-limits.ts). Section ids are append-only:
 * proactivity, model, overseer-limits (the frame's seeded way-in id), quick-actions, standing-notes, advanced.
 *
 * Kit items wired here: the intro from a view (OVR-001, item 74), the one model+thinking picker (OVR-016/017, item
 * 69), the Per-message limits fold (OVR-022, item 68) with its live summary view, Running at once's after view
 * (OVR-021, item 71), ∞ Unlimited (OVR-034, item 70), TextRow hideLabel (OVR-045/052, item 75a), and the head resets
 * (OVR-011/057, item 75b; the Idea explorer reset stays a reset item in its group).
 */
export const PAGE = {
  screen: "overseer",
  introView: "intro",
  sections: [
    {
      id: "proactivity",
      title: "Proactivity",
      items: [
        {
          row: "overseer.proactivity",
          copy: {
            choices: {
              off: { label: "Off", hint: "No Needs you list. The Overseer chat still works." },
              badge: { label: "List Only", hint: "Lists the sessions that need you in the sidebar. No messages from the Overseer." },
              brief: { label: "Brief Me", hint: "The list, plus an Overseer message when something new needs you, at most once every 10 minutes." },
            },
          },
        },
      ],
    },
    {
      id: "model",
      title: "Model",
      items: [
        {
          modelThinking: {
            model: "overseer.model",
            thinking: "overseer.thinking",
            copy: { hint: "Applies when the Overseer is idle. It never changes the model new sessions start with." },
          },
        },
      ],
    },
    {
      id: "overseer-limits",
      title: "Limits",
      reset: {
        settings: [
          "overseer.running-at-once",
          "overseer.sessions-created",
          "overseer.prompts-sent",
          "overseer.sessions-archived",
          "overseer.ideas-explored",
          "overseer.links-made",
          "overseer.organization-changes",
          "overseer.gatherings-started",
          "overseer.extension-commands",
          "overseer.pair-notes",
        ],
        label: "Reset to Defaults",
        part: "overseer.running-at-once#reset",
      },
      items: [
        { view: "limits-about", parts: ["overseer.running-at-once#about"] },
        { row: "overseer.running-at-once", facts: ["overseer.running-now"], copy: { hint: CAP_LABEL.concurrentSessions.hint, after: "running-now" } },
        {
          group: "Per-message limits",
          fold: { summary: "Per-message limits", status: "per-message-summary" },
          items: [
            { row: "overseer.sessions-created", copy: { hint: CAP_LABEL.createPerTurn.hint } },
            { row: "overseer.prompts-sent", copy: { hint: CAP_LABEL.promptsPerTurn.hint } },
            { row: "overseer.sessions-archived", copy: { hint: CAP_LABEL.archivesPerTurn.hint } },
            { row: "overseer.ideas-explored", copy: { hint: CAP_LABEL.explorePerTurn.hint } },
            { row: "overseer.links-made", copy: { hint: CAP_LABEL.linksPerTurn.hint } },
            { row: "overseer.organization-changes", copy: { hint: CAP_LABEL.orgWritesPerTurn.hint } },
            { row: "overseer.gatherings-started", copy: { hint: CAP_LABEL.gatherPerTurn.hint } },
            { row: "overseer.extension-commands", copy: { hint: CAP_LABEL.extRunsPerTurn.hint } },
          ],
        },
        { view: "pair-heading", parts: ["overseer.pair-notes#heading"] },
        {
          row: "overseer.pair-notes",
          copy: {
            hint: PAIR_NOTES_LABEL.hint,
            unlimited: { label: "Unlimited: Notes each way, per pairing" },
          },
        },
      ],
    },
    {
      id: "quick-actions",
      title: "Quick actions",
      reset: { settings: ["overseer.quick-actions"], label: "Reset to Defaults", part: "overseer.quick-actions#reset" },
      items: [
        { view: "quick-about", parts: ["overseer.quick-actions#about"] },
        {
          editor: "quick-actions",
          settings: ["overseer.quick-actions"],
          copy: {
            "overseer.quick-actions#move": { up: "Move Up", down: "Move Down", upName: "Move {item} up", downName: "Move {item} down" },
            remove: "Remove {name}",
            add: "Add Quick Action",
          },
        },
      ],
    },
    {
      id: "standing-notes",
      title: "Standing notes",
      items: [
        {
          row: "overseer.notes",
          copy: {
            hideLabel: true,
            hint: "The Overseer reads these every turn and can add to them. They survive /clear.",
          },
        },
        { view: "notes-warnings", parts: ["overseer.notes#clash", "overseer.notes#over-limit"] },
      ],
    },
    {
      id: "advanced",
      title: "Advanced",
      hint: "Idea explorer, extra instructions, resume after a restart",
      fold: { summary: "Idea explorer, extra instructions, resume after a restart" },
      items: [
        {
          group: "Idea explorer",
          reset: { settings: ["overseer.explorer"], label: "Reset to Defaults", part: "overseer.explorer#reset" },
          items: [
            { view: "explorer-about", parts: ["overseer.explorer#about"] },
            {
              row: "overseer.explorer",
              copy: {
                // The group above it says the name; the legend is read aloud only.
                hideLabel: true,
                picker: "worker",
                offer: "overseer",
                words: {
                  loading: "Loading the backends…",
                  failed: "Couldn't load the backends. Saved: {backend} · {model} · {effort}.",
                },
                unchecked: {
                  title: "Couldn't check which models are offered.",
                  body: "Your saved choice stays, marked not verified.",
                  retry: "Check Again",
                },
              },
            },
            { view: "explorer-needs", parts: ["overseer.explorer#needs-model"] },
          ],
        },
        {
          group: "Instructions",
          items: [
            {
              row: "overseer.extra-instructions",
              copy: {
                hideLabel: true,
                hint: "Added after the Overseer's own prompt. Applies from its next run.",
              },
            },
          ],
        },
        {
          group: "After a restart",
          items: [
            {
              row: "overseer.auto-resume",
              copy: { hint: "A session whose turn the server's restart cut off gets one message to continue. Sessions a usage limit or you stopped stay stopped." },
            },
          ],
        },
      ],
    },
    { id: "stored-in", items: [{ view: "stored-in", parts: ["frame:overseer#stored-in"] }] },
  ],
} as const satisfies Page<"overseer">;
