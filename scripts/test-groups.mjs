// The integration tier's slow groups, and what triggers each: one list that a landing
// (`run-tests.mjs --landing`, the merge queue's check) and a session's own `--changed` run both read,
// so the two agree on what gets tested (§app.server-runtime/test-tiers). Builtins only.
//
// A group is integration files (`files`, less `except`) and the paths whose change can break them
// (`triggers`). Its `landing` says when a landing runs it: "triggered" when the change touches a
// trigger, "never" not by --landing itself (the merge queue still runs it when a project rule picks it for what a branch
// changed, as .sova/project.json's tours rule does, and a release runs every group: plain `pnpm test:int`). Every file in no
// group is the everyday set, which every landing runs. A changed test file triggers only the group
// it belongs to (editing a unit test next to an area isn't a change to that area).
import { readFileSync } from "node:fs";

/** What changes how every test runs: the testing guide's front-matter `watches`. */
const TEST_SETUP = [
  "scripts/run-tests.mjs",
  "scripts/test-env.mjs",
  "scripts/test-cache.mjs",
  "scripts/test-tier-guard.mjs",
  "scripts/test-changed.mjs",
  "scripts/test-sentinel.mjs",
  "scripts/test-temp-root.mjs",
  "scripts/hermetic-agent-dir.mjs",
  "pi-config/extensions/claude-code/tests/hermetic-env.mjs",
  "server/test-scratch.ts",
  "scripts/sova-scenario.mjs",
  "server/testing/hermetic-server.ts",
  // The one frontend build every browser test serves (the Forms in a browser group among them).
  "server/built-app.test.helper.ts",
];
/** Any package or toolchain change: a new pi, a new Bun, a new playwright-core. */
const PACKAGES = ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "mise.toml"];
const SELF = ["scripts/test-groups.mjs"];

/** The code that retires and removes worktrees: one list with the Land gate on it (server/merge-queue/rehearsal.ts). */
const RETIRE_LAB = JSON.parse(readFileSync(new URL("../shared/retire-lab.json", import.meta.url), "utf8")).triggers;

export const GROUPS = [
  {
    name: "trial",
    title: "Chat processes",
    // The end-to-end trial: Sova and its chats started as real programs and driven from outside, so
    // what it reaches is never in its import closure.
    files: [
      "server/chat-runtime/trial-*.integration.test.ts",
      "server/settings-proof/project-session-modes.integration.test.ts",
      "server/settings-proof/team-role-fallback.integration.test.ts",
      "server/settings-proof/experimental-teams.integration.test.ts",
      "server/settings-proof/summaries-pi.integration.test.ts",
      // Team Process's check of the summary line on a Claude login (arrives with its branch; the group matches files without it).
      "server/settings-proof/claude-logins-summaries.integration.test.ts",
      "server/overseer-memory-claude.integration.test.ts",
    ],
    except: [],
    landing: "triggered",
    triggers: [
      "server/chat-runtime/**",
      // The Settings proof's real-process check of the default profile's modes at a project's session starts.
      "shared/settings/profiles.ts",
      "server/default-profile.ts",
      "server/mode-state.ts",
      "server/project-coding-mode.ts",
      "server/projects/runtime*.ts",
      "server/profile-editor*.ts",
      // And its check of a team role's fallback after start: the out-of-usage classifier, and the words the team's events read in.
      "pi-config/extensions/provider-limits/**",
      "server/reports.ts",
      // And its check of the summary line's pi summarizer, and of the Overseer's memory switch with its conversation closed.
      "shared/settings/summaries.ts",
      "server/topic-outline-settings.ts",
      "pi-config/extensions/topic-outline/**",
      "shared/settings/overseer.ts",
      "server/memory/**",
      "pi-config/extensions/claude-code/**",
      "shared/memory.ts",
      // The settings proof's reviewed lists, read when the trial's proof checks call proveOnePlace.
      "server/settings-proof/none.json",
      "server/settings-proof/restart.json",
      // And the proof's own machinery those checks run on: the engine and its helpers, the bindings, and the owners the
      // engine reads a save back through (a *.test.helper.ts is no test file to the runner, so nothing else triggers on it).
      "server/settings-proof/*.test.helper.ts",
      "server/settings-proof/bindings/**",
      "server/settings-owners/**",
      "server/settings-owners.test.helper.ts",
      // And its check of the summary line on a Claude login (server/topic-outline-settings.ts is listed above).
      "pi-config/extensions/topic-outline/summarizers/**",
      "pi-config/extensions/topic-outline/index.ts",
      "pi-config/extensions/claude-code/accounts.ts",
      "shared/settings/accounts.ts",
      "server/claude-accounts.ts",
      // And its check of the plan hand-off: the plan a worker starts with, asked of the chat's engine.
      "shared/settings/experimental.ts",
      "server/modes/engine*.ts",
      "pi-config/extensions/mode/align*.ts",
      "scripts/chat-runtime-trial/**",
      "server/harness/**",
      "server/send-keys.ts",
      "server/index.ts",
      "server/app.ts",
      "server/chat-host*",
      "server/chat-handle*",
      "server/chat-manager*",
      "server/chat-workers*",
      "server/worker-*",
      "server/team-*",
      "server/baton*",
      "server/overseer*",
      "server/project-overseer*",
      "server/session-powers*",
      "server/llm-inflight*",
      "server/playbook-host*",
      "scripts/fake-claude.mjs",
      "scripts/stop-chats.ts",
      "pi-config/extensions/subagents/**",
      "pi-config/extensions/btw/**",
      "pi-config/extensions/explain/**",
      "pi-config/extensions/compact-handoff/**",
      "pi-config/extensions/llm-inflight/**",
      "pi-config/extensions/sessions/**",
      "pi-config/extensions/wake-nudge.ts",
      "server/wake-keeper*.ts",
      ...PACKAGES,
      ...TEST_SETUP,
      ...SELF,
    ],
  },
  {
    name: "tours",
    title: "Tours",
    // The tour tests that drive a real Chrome; the nine that start no browser stay everyday.
    files: ["server/tours/*.integration.test.ts", "server/design/browse.integration.test.ts"],
    except: [
      "server/tours/bindings-app.integration.test.ts",
      "server/tours/bindings-backup.integration.test.ts",
      "server/tours/bindings-destination.integration.test.ts",
      "server/tours/bindings-portable.integration.test.ts",
      "server/tours/runner-proxy.integration.test.ts",
      "server/tours/runtime-app.integration.test.ts",
      "server/tours/sandbox-priority.integration.test.ts",
      "server/tours/shares-lock.integration.test.ts",
      "server/tours/sweep-startup.integration.test.ts",
    ],
    // --landing never adds it; the merge queue's tours rule (.sova/project.json) picks it when tour code changes.
    landing: "never",
    triggers: [
      "server/tours/**",
      "server/design/browse*",
      "server/design/look*",
      "shared/tour*",
      "server/project-services/tour-target*",
      "server/share/tour-*",
      "server/tour-routes.ts",
      "pi-config/extensions/sandbox/**",
      ...PACKAGES,
      ...TEST_SETUP,
      ...SELF,
    ],
  },
  {
    name: "merge-queue",
    title: "Merge queue",
    // The merge queue on real throwaway repositories: runs in a merge copy, its checks as real processes, the queue
    // landing and recovering, and (slowest) Sova's own checks in a copy of Sova. A landing that touches the queue,
    // its checks or what they read runs them.
    files: ["server/merge-queue/*.integration.test.ts", "scripts/merge-checks/*.integration.test.ts"],
    except: [],
    landing: "triggered",
    triggers: [
      "server/merge-queue/**",
      "scripts/merge-checks/**",
      "shared/merge-queue.ts",
      "shared/project-contract.ts",
      "shared/project-slots.ts",
      ".sova/project.json",
      "pi-config/extensions/spec/core/**",
      "pi-config/extensions/worktrees/**",
      "server/merge-queue-*",
      ...TEST_SETUP,
      ...SELF,
    ],
  },
  {
    name: "forms",
    title: "Forms in a browser",
    // Sova's forms driven in Chrome, one file per area (Settings first): every box's valid, half-typed,
    // too-long and pasted text, its red state and message, save, reload and Reset to Defaults. Form
    // code only: the form kit and its limits, each migrated surface, their drafts and checks, and the
    // routes and stores they save through (decision q4 of the settings QA: not every package bump).
    files: ["server/settings-browser.integration.test.ts", "server/forms-*browser.integration.test.ts"],
    except: [],
    landing: "triggered",
    triggers: [
      "src/components/form/**",
      "shared/form-rules*",
      "shared/*-limits.ts",
      "server/forms-browser.test.helper.ts",
      "server/settings-browser-temp.test.helper.ts",
      // The one Chrome file's typing check reads its test-only fixture page and the helper that bundles it.
      "server/typing-fixture/**",
      "server/typing-fixture-build.test.helper.ts",
      "src/components/*Settings*.tsx",
      // The one Chrome file's own frame stylesheet and trap, and the find, kit, pages, forms and declarations it drives.
      "src/components/*Settings*.css",
      "src/lib/trap-focus.ts",
      "src/lib/settings/**",
      "src/lib/settings-kit/**",
      "src/lib/settings-pages/**",
      "src/lib/settings-forms/**",
      "shared/settings/**",
      "shared/settings-kit/**",
      // Settings' own parts whose names don't say so (wave 1 of the form kit).
      "src/components/HoursFields.tsx",
      "src/components/WorkerSlotRow.tsx",
      "src/components/TypographySection.tsx",
      "src/components/VoiceSetup.tsx",
      "src/components/ProfileGrid.tsx",
      "src/components/ProfilePicker.tsx",
      "src/components/McpServerRow.tsx",
      "src/components/settings/**",
      "src/lib/merge-queue-settings*.ts",
      "server/merge-queue/settings*.ts",
      "src/lib/*-draft.ts",
      "src/lib/*-form.ts",
      "src/lib/settings-*.ts",
      "src/lib/public-links.ts",
      "src/lib/outreach.ts",
      "src/lib/provider-limits.ts",
      "src/lib/model-instructions.ts",
      "src/lib/models-*.ts",
      "shared/model-instructions.ts",
      "server/*-settings.ts",
      "server/overseer-store.ts",
      "server/provider-limits.ts",
      "server/model-instructions.ts",
      "server/push-routes.ts",
      "server/push-store.ts",
      "server/tours/browser.ts",
      ...TEST_SETUP,
      ...SELF,
    ],
  },
  {
    name: "retire-lab",
    title: "Automatic cleanup",
    // Retirement's scenarios on made-up state: the same ones the rehearsal runs on a copy of the real state, which the queue never reads.
    files: ["server/worktree-retire-*.integration.test.ts"],
    except: [],
    landing: "triggered",
    triggers: [...RETIRE_LAB, ...TEST_SETUP, ...SELF],
  },
  {
    name: "homes-scale",
    title: "Many chats",
    // The 5,000-home bench (scripts/bench-chat-homes): what reading the homes costs stays flat as chats grow.
    files: ["server/chat-homes/scale.integration.test.ts"],
    except: [],
    landing: "triggered",
    triggers: [
      "server/chat-homes/**",
      "scripts/bench-chat-homes/**",
      "server/sessions-index.ts",
      "server/session-offers.ts",
      "server/transcript-cards.ts",
      "server/chat-workers.ts",
      "server/seen.ts",
      "server/archived-sessions.ts",
      "server/session-titles.ts",
      "server/signals-store.ts",
      ...TEST_SETUP,
      ...SELF,
    ],
  },
  {
    name: "settings-sweeps",
    title: "Settings start records",
    // Team Process's sweeps (R5 layer 1): every setting varied at each kind of start (a chat, a worker, a team member,
    // a Claude Code launch, the Overseer) and the record compared; no process, but a record per setting.
    files: ["server/settings-proof/handoff-*.integration.test.ts"],
    except: [],
    landing: "triggered",
    triggers: [
      // The declarations: a follower added or gone changes what each sweep may find.
      "shared/settings/**",
      // The start code: each kind's record function, the modules it carries (the kinds' HandOff `by` and `carries`), and
      // what shapes a record beside them. The two pi-config extensions whole: a consumer can enter by any of their
      // modules (subagents/teams.ts reaches a team member's record through index.ts), never only by the two named.
      "pi-config/extensions/subagents/**",
      "pi-config/extensions/claude-code/**",
      "server/chat-manager.ts",
      "server/default-start.ts",
      "server/default-profile.ts",
      "server/model-policy.ts",
      "server/projects/folder-rule.ts",
      "server/overseer.ts",
      "server/overseer-store.ts",
      "server/overseer-run-note.ts",
      "server/align-settings.ts",
      "server/session-profile-routes.ts",
      // The proof: the bindings (each setting's places and its elsewhere proofs), the engine and the in-process app,
      // and the pending list the sweeps' helper reads at load.
      "server/settings-proof/bindings/**",
      "server/settings-proof/engine.test.helper.ts",
      "server/settings-proof/harness.test.helper.ts",
      "server/settings-proof/pending.json",
      // The sweeps' helpers: each kind's record and options, the generated test; their stand-in pi pieces (the
      // in-process subagents world, the Claude launch's context).
      "server/settings-proof/handoff*.test.helper.ts",
      "server/settings-proof/tests/**",
      ...TEST_SETUP,
      ...SELF,
    ],
  },
  {
    name: "spec-tab",
    title: "Spec tab",
    // Session detail's Spec tab beside a whole piece of work, from the agreed list to a chat opened again after its
    // worktree went: a real server, real chats, workers and a landing, a scripted model, Chrome; and its every state in
    // pictures. Named one by one: the tab's other browser files share the prefix and stay everyday.
    files: [
      "server/session-spec-run-browser.integration.test.ts",
      "server/session-spec-run-more-browser.integration.test.ts",
      "server/session-spec-run-optional-browser.integration.test.ts",
      "server/session-spec-run-cleanup-browser.integration.test.ts",
      "server/session-spec-run-others-browser.integration.test.ts",
      "server/session-spec-run-shell-browser.integration.test.ts",
      "server/session-spec-review-after-browser.integration.test.ts",
      "server/session-spec-review-back-browser.integration.test.ts",
      "server/session-spec-review-edges-browser.integration.test.ts",
      "server/session-spec-review-halts-browser.integration.test.ts",
      "server/session-spec-review-jobs-browser.integration.test.ts",
      "server/session-spec-review-rounds-browser.integration.test.ts",
      "server/session-spec-review-large-browser.integration.test.ts",
      "server/session-spec-review-more-browser.integration.test.ts",
      "server/session-spec-review-names-browser.integration.test.ts",
      "server/session-spec-review-old-browser.integration.test.ts",
      "server/session-spec-review-rest-browser.integration.test.ts",
      "server/session-spec-review-run-browser.integration.test.ts",
      "server/session-spec-review-ways-browser.integration.test.ts",
      "server/session-spec-work-looks-browser.integration.test.ts",
      "server/session-spec-work-looks-more-browser.integration.test.ts",
    ],
    except: [],
    landing: "triggered",
    triggers: [
      // The tab: its reader and routes (and the test helpers named after them), its rules and words, its page.
      "server/session-spec*.ts",
      "shared/session-spec.ts",
      "shared/spec-report.ts",
      "shared/mark-line.ts",
      "shared/wake.ts",
      "src/components/SessionSpec*.tsx",
      "src/session-spec.css",
      "src/lib/session-spec.ts",
      "src/lib/spec-work.ts",
      "src/lib/spec-prose.ts",
      "src/lib/spec-table.ts",
      // What it opens beside, lands on and rereads on: the pane, the transcript, the card, the worktree's word, End review.
      "src/components/SessionPane.tsx",
      "src/components/Thread.tsx",
      "src/components/AlignDocCard.tsx",
      "src/lib/align.ts",
      "src/lib/jump*.ts",
      "src/lib/merge-queue.ts",
      "src/lib/merge-queue-change.ts",
      "src/lib/session-feed.ts",
      "src/lib/end-review-change.ts",
      "src/lib/general-draft.ts",
      // What says a chat waits for the user, which a card of differences never does, and the try of a branch's drafts.
      "src/lib/waiting.ts",
      "server/sessions-index.ts",
      "server/attention.ts",
      "server/docs-preview.ts",
      // What a chat records and keeps for it.
      "server/spec-kept.ts",
      "migrations/spec-kept-copies/*.ts",
      "server/spec-work/*.ts",
      "shared/spec-ledger.ts",
      "server/spec-draft-rows.ts",
      "server/spec-tools.ts",
      "server/spec-history.ts",
      "server/spec-comparison.ts",
      "server/spec-draft-capture.ts",
      "server/spec-coding-tool.ts",
      "server/spec-activity.ts",
      "server/harness/state-*.ts",
      "server/harness/pi/state*.ts",
      "server/harness/pi/reader.ts",
      "server/mode-state.ts",
      "server/modes/engine*.ts",
      // The card of differences, End review, and the notes a listed draft brings.
      "server/align-state.ts",
      "server/end-review.ts",
      "pi-config/extensions/mode/align*.ts",
      "pi-config/extensions/mode/events.ts",
      "pi-config/extensions/mode/end-review.ts",
      "pi-config/extensions/mode/agreed-watch.ts",
      "pi-config/extensions/mode/spec*.ts",
      "pi-config/extensions/mode/minor.ts",
      "pi-config/extensions/mode/state.ts",
      // Whether the done mark needs the review, who may review, what the tool and the chat's prompt say, the open lists.
      "server/spec-review-needed.ts",
      "server/review-callers.ts",
      "server/chat-workers.ts",
      "server/review-tool-words.ts",
      "pi-config/extensions/mode/prompt.ts",
      "server/spec-open-lists.ts",
      // The list, the first wording and the reports: the draft tool; the hand-out, a worker's finish and a team's question.
      "pi-config/extensions/spec/core/**",
      "pi-config/extensions/subagents/**",
      "server/reports.ts",
      "server/insights.ts",
      "server/worker-marks.ts",
      "server/worker-sessions.ts",
      // The done mark, the worktree's row, and the queue's landing with its records.
      "pi-config/extensions/worktrees/**",
      "server/merge-readiness.ts",
      "server/ready-to-land.ts",
      "server/worktrees.ts",
      "server/worktrees-state.ts",
      // Every way a worktree goes, since its drafts' list and promises are saved first.
      "server/worktree-remove.ts",
      "server/worktree-retire.ts",
      "server/worktree-remove-discard.ts",
      "server/project-worktrees.ts",
      "server/spec-landing.ts",
      "server/nothing-left.ts",
      "server/merge-queue/landed-drafts.ts",
      "server/merge-queue/landed-works.ts",
      "server/merge-queue/run.ts",
      "server/merge-queue/land.ts",
      "server/merge-queue/queue.ts",
      "server/merge-queue/history.ts",
      "server/merge-queue/store.ts",
      "server/merge-queue/view.ts",
      "server/merge-queue/wire.ts",
      // Who may ask for it (a public share never shows it), and the Chrome these tests drive.
      "server/session-shares*.ts",
      "server/share/session-*.ts",
      "server/mesh/proxy.ts",
      "server/tours/browser.ts",
      ...TEST_SETUP,
      ...SELF,
    ],
  },
];

/** The name of the everyday set: every integration file in no group. */
export const EVERYDAY = "core";

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A path glob as a whole-path RegExp: `**` any depth (`dir/**` the dir's every file), `*` within one segment. */
export function globRe(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      i++;
      if (glob[i + 1] === "/") { i++; re += "(?:.*/)?"; } else re += ".*";
    } else if (c === "*") re += "[^/]*";
    else re += escapeRe(c);
  }
  return new RegExp(`^${re}$`);
}
const matches = (globs, file) => globs.some((g) => globRe(g).test(file));
const isTestFile = (f) => /\.test\.[cm]?[jt]sx?$/.test(f);

/** The group a root-relative file belongs to, or null (the everyday set, or not a test). */
export function groupOf(file, groups = GROUPS) {
  return groups.find((g) => matches(g.files, file) && !g.except.includes(file)) ?? null;
}

/** For each group, the changed files that trigger it (a test file only its own group). */
export function triggersHit(changed, groups = GROUPS) {
  const hit = {};
  for (const g of groups) {
    hit[g.name] = changed.filter((f) => (isTestFile(f) ? groupOf(f, groups) === g : matches(g.triggers, f)));
  }
  return hit;
}

/**
 * Of `files` (root-relative test files), what a run in `mode` keeps:
 * - "landing": every file in no group, plus each "triggered" group the change touches; "never" groups never.
 * - "changed": the files `closure` (the import-closure pick, applied to files in no group) keeps,
 *   plus every file of each group the change touches; never a group's file by its imports alone.
 * - "groups": only the files of the groups named in `only` ("all": every group).
 * → { files, ran: [group names], skipped: [{ name, title, why: "untriggered" | "never" | "not asked", files, hits }] }
 */
export function selectFiles(files, changed, { mode, closure = (fs) => fs, only = [], groups = GROUPS } = {}) {
  const hit = triggersHit(changed, groups);
  const ofGroup = (g) => files.filter((f) => groupOf(f, groups) === g);
  const everyday = files.filter((f) => !groupOf(f, groups));
  const ran = [];
  const skipped = [];
  let chosen;
  if (mode === "groups") {
    const want = only.includes("all") ? groups.map((g) => g.name) : only;
    chosen = [];
    for (const g of groups) {
      if (want.includes(g.name)) { ran.push(g.name); chosen.push(...ofGroup(g)); }
      else skipped.push({ name: g.name, title: g.title, why: "not asked", files: ofGroup(g).length, hits: [] });
    }
  } else {
    chosen = mode === "changed" ? closure(everyday) : everyday;
    for (const g of groups) {
      const mine = ofGroup(g);
      const runs = hit[g.name].length > 0 && (mode === "changed" || g.landing === "triggered");
      if (runs) { ran.push(g.name); chosen.push(...mine); }
      else skipped.push({ name: g.name, title: g.title, why: mode === "landing" && g.landing === "never" ? "never" : "untriggered", files: mine.length, hits: [] });
    }
  }
  for (const s of skipped) s.hits = hit[s.name];
  const keep = new Set(chosen);
  return { files: files.filter((f) => keep.has(f)), ran, skipped, hits: hit };
}

/** The key the merge queue keeps a run's timings under: "core", or "core+trial" for the everyday set and Chat processes. */
export const setKey = (ran) => [EVERYDAY, ...ran].join("+");
