import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Merge Queue's page (shared/settings-kit/page.ts), as its brief places the 108 inventory items in
 * design J's order: the project bar, Project setup, Merge queue, Landing, Scan for private names and secrets, Checks,
 * Before the checks, Review, Merge thread, Where it checks and Proposed changes. Labels, choices and defaults are the
 * declarations'; the words are today's screen's (src/components/settings/MergeQueueSettings.tsx and its parts).
 *
 * The screen's compound areas are its G3 editors over field bindings: Landing (the project's choice and this
 * computer's override, with the Keep it flow), Scan for private names and secrets, Checks (the composite, one part
 * row per declared check), and the two model rows. The read-only facts and the project bar are the screen's views;
 * the project-file save keeps its own confirm (q2) in Proposed changes, over the held own-confirm form.
 */
export const PAGE = {
  screen: "merge-queue",
  sections: [
    {
      id: "frame",
      items: [
        {
          view: "project-bar",
          parts: [
            "frame:merge-queue#scope",
            "frame:merge-queue#loading",
            "frame:merge-queue#load-error",
            "frame:merge-queue#empty",
            "merge-queue.save-project#unsaved-switch",
            "merge-queue.save-project#keep-editing",
            "merge-queue.save-project#discard-and-switch",
            "merge-queue.source#from",
            "merge-queue.source#differs",
            "merge-queue.setup-chat#opening",
            "merge-queue.setup-chat#opened",
            "merge-queue.setup-chat#error",
            "merge-queue.on#off-note",
            "merge-queue.save-project#blocked",
            "merge-queue.save-project#waiting",
            "merge-queue.save-project#waiting-failed",
            "merge-queue.save-project#cancel-waiting",
          ],
          actions: ["merge-queue.setup-chat"],
          facts: ["merge-queue.source"],
        },
      ],
    },
    {
      id: "setup",
      items: [
        {
          view: "project-setup",
          parts: ["merge-queue.setup#unavailable", "merge-queue.setup#not-set-up", "merge-queue.setup#suggestion"],
          facts: ["merge-queue.setup"],
        },
      ],
    },
    {
      id: "queue",
      title: "Merge queue",
      items: [
        { row: "merge-queue.on" },
        {
          view: "queue-note",
          parts: [
            "merge-queue.on#confirm",
            "merge-queue.on#cancel-off",
            "merge-queue.on#turn-off",
            "merge-queue.on#outcome",
            "merge-queue.on#refused",
            "merge-queue.on#off-note",
          ],
        },
      ],
    },
    {
      id: "landing",
      title: "Landing",
      items: [
        { editor: "land", settings: ["merge-queue.land", "merge-queue.land-here"] },
        {
          editor: "landing-rows",
          settings: ["merge-queue.squash", "merge-queue.push", "merge-queue.delete-branches"],
          facts: ["merge-queue.target"],
        },
      ],
    },
    {
      id: "scan",
      title: "Scan for private names and secrets",
      items: [
        { editor: "scan", settings: ["merge-queue.scan", "merge-queue.scan-here"] },
        { view: "names-row", parts: ["merge-queue.names#row", "merge-queue.names#source"], facts: ["merge-queue.names"] },
      ],
    },
    {
      id: "checks",
      title: "Checks",
      items: [
        { editor: "checks", settings: ["merge-queue.checks"] },
        {
          editor: "checks-rows",
          settings: ["merge-queue.reuse"],
          facts: ["merge-queue.fixed"],
        },
      ],
    },
    {
      id: "before-checks",
      title: "Before the checks",
      items: [
        {
          view: "before-checks",
          parts: [
            "merge-queue.before-checks#setup",
            "merge-queue.before-checks#install",
            "merge-queue.before-checks#regenerated",
            "merge-queue.fixed#setup-retry",
            "merge-queue.fixed#source",
          ],
          facts: ["merge-queue.before-checks"],
        },
      ],
    },
    {
      id: "review",
      title: "Review",
      items: [
        {
          editor: "review-rows",
          settings: ["merge-queue.review"],
          facts: ["merge-queue.review-kit"],
        },
        { editor: "review-model", settings: ["merge-queue.review-model"] },
      ],
    },
    {
      id: "merge-thread",
      title: "Merge thread",
      items: [
        { editor: "thread-model", settings: ["merge-queue.thread-model"] },
        {
          view: "thread-rows",
          parts: ["merge-queue.thread-playbooks#row", "merge-queue.thread-playbooks#open-folder", "merge-queue.fixed#fresh-chat"],
          facts: ["merge-queue.thread-playbooks"],
        },
      ],
    },
    {
      id: "where",
      title: "Where it checks",
      items: [
        {
          view: "where",
          parts: [
            "merge-queue.where#merge-copy",
            "merge-queue.where#submodules",
            "merge-queue.where#lfs",
            "merge-queue.where#lfs-missing",
          ],
          facts: ["merge-queue.where"],
        },
      ],
    },
    {
      id: "proposed",
      title: "Proposed changes",
      items: [
        {
          view: "proposed",
          parts: [
            "merge-queue.save-project#count",
            "merge-queue.save-project#discard",
            "merge-queue.save-project#confirm",
            "merge-queue.save-project#cancel",
            "merge-queue.save-project#commit",
            "merge-queue.save-project#when-it-finishes",
            "merge-queue.save-project#open-pr",
            "merge-queue.save-project#open-mr",
            "merge-queue.save-project#push-branch",
            "merge-queue.save-project#outcome",
            "merge-queue.save-project#open-link",
          ],
          actions: ["merge-queue.save-project"],
        },
      ],
    },
  ],
} as const satisfies Page<"merge-queue">;
