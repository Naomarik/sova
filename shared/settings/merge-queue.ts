/**
 * Settings → Merge Queue, for one project at a time. Two kinds of value:
 * - the project's own, in its `.sova/project.json` `merge` section as its target branch holds it: changed only by
 *   the screen's own confirm, which commits them to the target (or opens a request on a hosted project), so they
 *   take effect from the next landing, or once that request is merged (§app.merge-queue/settings-save);
 * - this computer's, beside the queue's records: the queue's switch, its own choices of how a branch lands and of
 *   the private names and secrets scan (each wins over the project's), and the review's and merge thread's models.
 * The project file is read whole and strictly (shared/project-contract.ts parseDefinition): one value it refuses
 * and the queue reads no definition at all, every value its default.
 */
import { MERGE_LAND_HOWS } from "../project-contract";
import { SCAN_LEVELS } from "../merge-queue-settings";
import { action, fact, screen, setting } from "./decl-runtime";
import type { Followers } from "./declare";

/** A project-file value: read by the queue at its next run, from the target's head. */
const project = (note: string, by: readonly string[], when: "next-landing" | "next-cleanup" | "next-review" = "next-landing"): Followers => [
  { context: "merge-queue", when, note, by },
  // A hosted project's save opens a request: the value is on the target only once that is merged.
  // Its call site is the save that opens the request; the queue reads the merged value at its next run.
  { context: "merge-queue", when: "once-merged", note: `on a project whose settings save opens a request on its host: ${note}`, by: ["server/merge-queue/settings-routes.ts", "server/merge-queue/queue.ts"] },
];

const LANDS = ["server/merge-queue/queue.ts", "server/merge-queue/run.ts"];

export const MERGE_QUEUE = screen("merge-queue", {
  "merge-queue.on": setting<boolean>({
    id: "merge-queue.on",
    kind: "switch",
    label: "Merge queue for this project",
    words: ["turn off the merge queue", "merge on request"],
    // No file: on. Only turning it off writes one.
    default: true,
    parse: (raw) => (typeof raw === "boolean" ? raw : undefined),
    store: "merge-queue-switch",
    key: "on",
    save: "immediate",
    // Only turning it off with work in line asks (src/lib/queue-switch.ts switchRefusal, the server's needs-confirm).
    confirm: "Turn off the merge queue?",
    // Turn Off Queue (busy "Turning Off…") shows only in the 409 needs-confirm panel (a passing state).
    parts: [{ key: "turn-off", label: "Turn Off Queue", find: false }],
    followers: [
      {
        context: "merge-queue",
        when: "at-once",
        note: "off: queue work stops and its branches leave the line; chats merge on request",
        by: ["server/merge-queue/served.ts", "server/merge-queue/wire.ts", "server/merge-queue/switch-off.ts"],
      },
      { context: "merge-queue", when: "at-once", note: "a release waits for the queue's line only while it is on", by: ["server/project-services/release-wire.ts"] },
    ],
  }),
  "merge-queue.land": setting<string>({
    id: "merge-queue.land",
    kind: "choice",
    label: "How it lands",
    words: ["merge locally", "pull request", "GitHub", "merge request", "GitLab", "push branch only"],
    choices: MERGE_LAND_HOWS,
    default: "local",
    ownerParse: true,
    resolves: { overridden: "this computer's own choice (merge-queue.land-here) wins over the project's" },
    store: "merge-def",
    key: "merge.land",
    save: "own-confirm",
    followers: project("how a tested branch lands", [...LANDS, "server/merge-queue/strategy.ts"]),
  }),
  "merge-queue.land-here": setting<string | null>({
    id: "merge-queue.land-here",
    kind: "choice",
    label: "This computer only",
    searchLabel: "How it lands on this computer only",
    words: ["how it lands", "clear override"],
    choices: MERGE_LAND_HOWS,
    // None: the project's choice.
    default: null,
    store: "merge-queue-strategy",
    key: "how",
    save: "immediate",
    // Save on This Computer and Clear Override show only in the pending override editor / with an override in force.
    parts: [
      { key: "save", label: "Save on This Computer", find: false },
      { key: "clear", label: "Clear Override", find: false },
    ],
    followers: [{ context: "merge-queue", when: "next-landing", note: "how a tested branch lands, over the project's choice", by: ["server/merge-queue/queue.ts", "server/merge-queue/strategy.ts"] }],
  }),
  "merge-queue.squash": setting<boolean>({
    id: "merge-queue.squash",
    kind: "switch",
    label: "One commit per branch",
    words: ["squash"],
    default: false,
    ownerParse: true,
    store: "merge-def",
    key: "merge.squash",
    save: "own-confirm",
    followers: project("merging locally, each branch lands as one commit", LANDS),
  }),
  "merge-queue.push": setting<boolean | null>({
    id: "merge-queue.push",
    kind: "switch",
    label: "Push after each landing",
    words: ["origin", "push"],
    // Absent: pushes when the project has an origin remote.
    default: null,
    ownerParse: true,
    resolves: { inherited: "not set: it pushes when the project has an origin remote" },
    store: "merge-def",
    key: "merge.push",
    save: "own-confirm",
    followers: [
      ...project("whether the target is pushed after a landing", ["server/merge-queue/queue.ts", "server/merge-queue/names-step.ts"]),
      { context: "merge-queue", when: "next-landing", note: "a release's push of its tag", by: ["server/merge-queue/release-git.ts", "server/project-services/release.ts"] },
    ],
  }),
  "merge-queue.delete-branches": setting<boolean>({
    id: "merge-queue.delete-branches",
    kind: "switch",
    label: "Delete branches when cleaning up",
    words: ["cleanup", "worktree"],
    default: false,
    ownerParse: true,
    store: "merge-def",
    key: "merge.deleteBranches",
    save: "own-confirm",
    followers: project("automatic cleanup after a landing deletes the branch with its folder", ["server/worktree-retire.ts"], "next-cleanup"),
  }),
  "merge-queue.scan": setting<string>({
    id: "merge-queue.scan",
    kind: "choice",
    label: "Scan for private names and secrets",
    words: ["names and secrets", "secrets only", "leak scan", "private names"],
    choices: SCAN_LEVELS,
    default: "names-and-secrets",
    ownerParse: true,
    resolves: { overridden: "this computer's own choice (merge-queue.scan-here) wins over the project's" },
    store: "merge-def",
    key: "merge.scan",
    save: "own-confirm",
    followers: project("the scan when a landing is pushed or published, and the names interview", ["server/merge-queue/queue.ts", "server/merge-queue/scan-level.ts", "server/merge-queue/setup-map.ts"]),
  }),
  "merge-queue.scan-here": setting<string | null>({
    id: "merge-queue.scan-here",
    kind: "choice",
    label: "This computer only",
    searchLabel: "Scan for private names on this computer only",
    words: ["scan for private names and secrets", "clear override"],
    choices: SCAN_LEVELS,
    default: null,
    store: "merge-queue-scan",
    key: "level",
    save: "immediate",
    // Save on This Computer and Clear Override show only in the pending override editor / with an override in force.
    parts: [
      { key: "save", label: "Save on This Computer", find: false },
      { key: "clear", label: "Clear Override", find: false },
    ],
    followers: [{ context: "merge-queue", when: "next-landing", note: "the scan, over the project's choice", by: ["server/merge-queue/queue.ts", "server/merge-queue/scan-level.ts", "server/merge-queue/setup-map.ts"] }],
  }),
  "merge-queue.checks": setting<unknown[] | "none" | null>({
    id: "merge-queue.checks",
    kind: "composite",
    label: "Checks",
    words: ["time limit", "minutes", "reruns failed files", "every time", "only when picked", "optional"],
    // Not declared: the queue falls back to the project's test command, else the project isn't set up.
    default: null,
    ownerParse: true,
    store: "merge-def",
    key: "merge.checks",
    save: "own-confirm",
    followers: [
      ...project("each check's time limit, reruns and whether it runs every time", ["server/merge-queue/checks.ts", "server/merge-queue/queue.ts", "server/merge-queue/run.ts", "server/merge-queue/rules.ts", "server/merge-queue/served.ts", "server/merge-queue/setup-branch.ts"]),
      { context: "merge-queue", when: "next-landing", note: "a release's checks", by: ["server/project-services/release.ts"] },
      { context: "workers", when: "next-worker", note: "a worktree's setup rule reads the checks it may run", by: ["pi-config/extensions/worktrees/setup-rule.ts"] },
    ],
  }),
  "merge-queue.reuse": setting<boolean>({
    id: "merge-queue.reuse",
    kind: "switch",
    label: "Reuse passes from identical code",
    words: ["fresh", "re-check"],
    default: true,
    ownerParse: true,
    store: "merge-def",
    key: "merge.reuse",
    save: "own-confirm",
    followers: project("whether a check's runner may reuse passes from identical code", ["server/merge-queue/checks.ts"]),
  }),
  "merge-queue.review": setting<boolean>({
    id: "merge-queue.review",
    kind: "switch",
    label: "Review each landing",
    words: ["review kit", "reviewer"],
    // The project file keeps the review kit's folder; on is a folder named.
    default: false,
    ownerParse: true,
    store: "merge-def",
    key: "merge.review",
    save: "own-confirm",
    followers: project("each landing is reviewed, with the kit in that folder", ["server/merge-queue/queue.ts", "server/merge-queue/run.ts", "server/merge-queue/review-step.ts", "server/merge-queue/review-kit.ts"]),
  }),
  "merge-queue.review-model": setting<{ model: string; thinking?: string } | null>({
    id: "merge-queue.review-model",
    kind: "model",
    label: "Model",
    searchLabel: "Review model",
    words: ["review model", "thinking", "same as new chats"],
    default: null,
    ownerParse: true,
    store: "merge-queue-models",
    key: "review",
    save: "immediate",
    // Use New-Chat Model clears an explicit pick: shown only while one is picked (a passing state).
    parts: [{ key: "use-new-chat-model", label: "Use New-Chat Model", find: false }],
    followers: [{ context: "merge-queue", when: "next-review", note: "the reviewer's model and thinking; a review already running keeps its own", by: ["server/merge-queue/reviewer.ts"] }],
  }),
  "merge-queue.thread-model": setting<{ model: string; thinking?: string } | null>({
    id: "merge-queue.thread-model",
    kind: "model",
    label: "Model",
    searchLabel: "Merge thread model",
    words: ["merge thread model", "thinking", "same as new chats"],
    default: null,
    ownerParse: true,
    store: "merge-queue-models",
    key: "thread",
    save: "immediate",
    // Use New-Chat Model clears an explicit pick: shown only while one is picked (a passing state).
    parts: [{ key: "use-new-chat-model", label: "Use New-Chat Model", find: false }],
    followers: [{ context: "merge-queue", when: "next-merge-thread", note: "the merge thread's model and thinking, from its next fresh thread", by: ["server/merge-queue/thread.ts"] }],
  }),
  "merge-queue.save-project": action({
    id: "merge-queue.save-project",
    label: "Save to <target>",
    searchLabel: "Save Merge Queue settings",
    words: ["Open a PR", "Open an MR", "Push a Branch", "Save When It Finishes", "Discard Changes"],
    store: "merge-def",
    // The confirm group asks what is saved to .sova/project.json and how: one commit on the target, or the request or
    // branch the project lands by; its words are built by the screen's own function.
    confirm: "what is saved to .sova/project.json and how (one commit on the target, a PR, an MR or a pushed branch)",
    confirmBy: { module: "src/lib/merge-queue-settings.ts", name: "saveConfirmWords" },
    // The save button's words by landing method and state: commit "Save to {target}" is the local project's own
    // (findable); the other methods' verbs and the waiting words are variants or passing states (no find rows);
    // Cancel Save shows only while a save waits.
    parts: [
      { key: "commit", label: "Save to {target}" },
      { key: "when-it-finishes", label: "Save When It Finishes", find: false },
      { key: "open-pr", label: "Open a PR", find: false },
      { key: "open-mr", label: "Open an MR", find: false },
      { key: "push-branch", label: "Push a Branch", find: false },
      { key: "cancel-waiting", label: "Cancel Save", find: false },
    ],
    effects: [{ context: "merge-queue", when: "at-once", note: "commits the project's merge settings to its target, or publishes them for a request; a save while a check runs waits behind it", by: ["server/merge-queue/settings-routes.ts"] }],
  }),
  "merge-queue.setup-chat": action({
    id: "merge-queue.setup-chat",
    label: "Set Up with a Chat",
    words: ["Change Setup", "setup"],
    effects: [{ context: "new-chats", when: "at-once", note: "opens the project's setup chat, or starts one", by: ["server/projects/setup-chat.ts"] }],
  }),
  "merge-queue.setup": fact({ id: "merge-queue.setup", label: "Project setup", words: ["not set up", "how to land from origin"], source: "probe" }),
  "merge-queue.source": fact({ id: "merge-queue.source", label: "From <target> at <commit>", searchLabel: "Where Merge Queue settings come from", words: ["project file", "this computer", "set by Sova"], source: "merge-def" }),
  "merge-queue.target": fact({ id: "merge-queue.target", label: "Lands into", words: ["target branch"], source: "merge-def" }),
  "merge-queue.names": fact({ id: "merge-queue.names", label: "Private names", words: ["not set up"], source: "probe" }),
  "merge-queue.fixed": fact({ id: "merge-queue.fixed", label: "Set by Sova", words: ["longest a check runs", "a failed setup", "time limit", "fresh chat"], source: "probe" }),
  "merge-queue.before-checks": fact({ id: "merge-queue.before-checks", label: "Before the checks", words: ["setup", "install", "regenerated files"], source: "merge-def" }),
  "merge-queue.review-kit": fact({ id: "merge-queue.review-kit", label: "Review instructions", words: ["review kit", "open folder"], source: "probe" }),
  "merge-queue.thread-playbooks": fact({ id: "merge-queue.thread-playbooks", label: "Merge thread instructions", words: ["playbooks", "open folder"], source: "probe" }),
  "merge-queue.where": fact({ id: "merge-queue.where", label: "Where it checks", words: ["merge copy", "submodules", "Git LFS"], source: "probe" }),
});
