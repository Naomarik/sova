import type { Page } from "../../../shared/settings-kit";
import { CAP_LABEL, PAIR_NOTES_LABEL } from "../../../shared/overseer-limits";

/**
 * Settings → Overseer's page (shared/settings-kit/page.ts), as its brief places the 58 inventory items
 * (settings-parallel/briefs/overseer.md): Proactivity, Model, Limits, Quick actions, Standing notes, Advanced (folded),
 * then the stored-in line. Labels, choices, rules and defaults are the declarations'; every hint and about line is
 * today's wording (src/components/OverseerSettings.tsx, shared/overseer-limits.ts). Section ids are append-only:
 * proactivity, model, overseer-limits (the frame's seeded way-in id), quick-actions, standing-notes, advanced.
 *
 * Waiting on Kit items 68–76 (named gaps, wired as they land): the intro from a view (OVR-001), the model+thinking
 * picker (OVR-016/017), the Per-message limits fold (OVR-022), the number row's live after-slot (OVR-021), the ∞
 * Unlimited toggle (OVR-034), the partial-save sentence (OVR-007), the worker picker's loading/failed words
 * (OVR-050), TextRow hideLabel (OVR-045/052), and the reset in each group's head row (OVR-011/057/058).
 */
export const PAGE = {
  screen: "overseer",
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
          row: "overseer.model",
          copy: {
            picker: "ref",
            hint: "Applies when the Overseer is idle. It never changes the model new sessions start with.",
          },
        },
        {
          // Pending Kit item 69: Model and Thinking are one picker (overseer.thinking's declared choices omit null,
          // its default "Model default"): drawn here as a temporary row so every setting has a place until then.
          row: "overseer.thinking",
          copy: {
            choices: {
              off: { label: "off" },
              minimal: { label: "minimal" },
              low: { label: "low" },
              medium: { label: "medium" },
              high: { label: "high" },
              xhigh: { label: "xhigh" },
              max: { label: "max" },
            },
          } as never,
        },
      ],
    },
    {
      id: "overseer-limits",
      title: "Limits",
      items: [
        { view: "limits-about", parts: ["overseer.running-at-once#about"] },
        { row: "overseer.running-at-once", copy: { hint: CAP_LABEL.concurrentSessions.hint } },
        { fact: "overseer.running-now" },
        { row: "overseer.sessions-created", copy: { hint: CAP_LABEL.createPerTurn.hint } },
        { row: "overseer.prompts-sent", copy: { hint: CAP_LABEL.promptsPerTurn.hint } },
        { row: "overseer.sessions-archived", copy: { hint: CAP_LABEL.archivesPerTurn.hint } },
        { row: "overseer.ideas-explored", copy: { hint: CAP_LABEL.explorePerTurn.hint } },
        { row: "overseer.links-made", copy: { hint: CAP_LABEL.linksPerTurn.hint } },
        { row: "overseer.organization-changes", copy: { hint: CAP_LABEL.orgWritesPerTurn.hint } },
        { row: "overseer.gatherings-started", copy: { hint: CAP_LABEL.gatherPerTurn.hint } },
        { row: "overseer.extension-commands", copy: { hint: CAP_LABEL.extRunsPerTurn.hint } },
        { view: "pair-heading", parts: ["overseer.pair-notes#heading"] },
        { row: "overseer.pair-notes", copy: { hint: PAIR_NOTES_LABEL.hint } },
        {
          reset: [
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
      ],
    },
    {
      id: "quick-actions",
      title: "Quick actions",
      items: [
        { view: "quick-about", parts: ["overseer.quick-actions#about"] },
        { reset: ["overseer.quick-actions"], label: "Reset to Defaults", part: "overseer.quick-actions#reset" },
        { editor: "quick-actions", settings: ["overseer.quick-actions"] },
      ],
    },
    {
      id: "standing-notes",
      title: "Standing notes",
      items: [
        {
          row: "overseer.notes",
          copy: { hint: "The Overseer reads these every turn and can add to them. They survive /clear." },
        },
        { view: "notes-warnings", parts: ["overseer.notes#clash", "overseer.notes#over-limit"] },
      ],
    },
    {
      id: "advanced",
      title: "Advanced",
      hint: "Idea explorer, extra instructions, resume after a restart",
      items: [
        { view: "explorer-about", parts: ["overseer.explorer#about"] },
        { reset: ["overseer.explorer"], label: "Reset to Defaults", part: "overseer.explorer#reset" },
        {
          row: "overseer.explorer",
          copy: {
            picker: "worker",
            unchecked: {
              title: "Couldn't check which models are offered.",
              body: "Your saved choice stays, marked not verified.",
              retry: "Check Again",
            },
          },
        },
        { view: "explorer-loading", parts: ["overseer.explorer#loading"] },
        { view: "explorer-unchecked", parts: ["overseer.explorer#options-unchecked"] },
        { view: "explorer-needs", parts: ["overseer.explorer#needs-model"] },
        {
          group: "Extra instructions",
          items: [
            {
              row: "overseer.extra-instructions",
              copy: { hint: "Added after the Overseer's own prompt. Applies from its next run." },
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
