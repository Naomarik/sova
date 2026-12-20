// Settings → Merge Queue's R1 fixture data, loadable in Node without the screen's CSS: the default project-file and
// this-computer settings, a queue view over them, the named state's starting override, the projects list and the
// model pick the review-model-picked state uses. The R1 render helper and the generated user-action proof's world
// fixture both build from these values, never copied from production.
import type { MergeQueueView } from "../../shared/merge-queue";
import type { MergeQueueSettings } from "../../shared/merge-queue-settings";
import type { MergeQueueOverride } from "./merge-queue-state";

export const SHA = "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b";
export const OPUS = { model: "claude-code-cli/claude-opus-5-5", thinking: "medium" };
/** The explicit review model pick the R1 review-model-picked state (and the proof world) starts with. */
export const REVIEW_MODEL_PICK = { model: "zai/glm-5.3", thinking: "high" };
const check = (id: string, optional = false) => ({ id, label: id[0]!.toUpperCase() + id.slice(1), timeoutSec: 600, rerun: false, optional });
export const CHECKS = [check("unit"), check("e2e"), check("lint"), check("types"), check("smoke", true)];

export const PROJECTS = [
  { id: "prj_1", name: "Proof", root: "/w/proj" },
  { id: "prj_2", name: "Other", root: "/w/other" },
];

export function settingsOf(over: Partial<MergeQueueSettings> = {}): MergeQueueSettings {
  return {
    at: SHA,
    projectFileDiffers: false,
    landing: { target: "master", push: false, names: { setUp: true, count: 14 }, scan: { effective: "names-and-secrets", from: "default" } },
    checks: { mode: "declared", list: CHECKS },
    setup: { steps: [] },
    review: {
      on: true,
      kit: ".sova/playbook-config/review",
      files: ["PLAYBOOK.md"],
      folder: { label: "Review instructions", source: { kind: "project", project: "prj_1", ref: SHA, dir: ".sova/playbook-config/review" } },
      model: { picked: null, effective: OPUS },
      canTurnOn: true,
    },
    thread: {
      model: { picked: null, effective: OPUS },
      playbooks: [
        { label: "Sova's method", source: { kind: "builtin", id: "merge-queue-method" } },
        { label: "This project's playbook", source: { kind: "project", project: "prj_1", ref: SHA, dir: ".sova/playbook-config/merge-queue" }, differsFromFolder: true },
      ],
    },
    fixed: { reviewTimeoutMin: 20, reviewTries: 2, setupRetrySec: 60, threadMaxAgeH: 24, threadMaxContext: 0.5, checkMaxMin: 30, mergeCopy: "/w/sova-merge" },
    how: { effective: "local", from: "project", project: "local" },
    ...over,
  };
}

export function viewOf(s: MergeQueueSettings, over: Partial<MergeQueueView> = {}): MergeQueueView {
  return {
    project: "prj_1",
    root: "/w/proj",
    target: s.landing.target,
    batch: 1,
    state: "idle",
    checks: "declared",
    review: true,
    served: true,
    checking: [],
    waiting: [],
    needsYou: [],
    needsFix: [],
    recent: [],
    heads: { target: SHA, hasOrigin: true },
    at: SHA,
    settings: s,
    ...over,
  };
}

export function baseOverride(s: MergeQueueSettings, viewOver: Partial<MergeQueueView> = {}, ex: MergeQueueOverride = {}): MergeQueueOverride {
  return {
    projects: PROJECTS,
    projectsError: null,
    picked: "prj_1",
    view: viewOf(s, viewOver),
    queueLoading: false,
    queueError: null,
    busy: false,
    confirmBusy: false,
    askSwitch: null,
    asking: null,
    switchBusy: false,
    switchOutcome: null,
    switchRefused: null,
    landPicked: null,
    landWhere: "computer",
    landStatus: null,
    landError: null,
    scanPicked: null,
    scanWhere: "computer",
    scanStatus: null,
    scanError: null,
    setupRunning: false,
    setupOpened: null,
    setupError: null,
    showAllChecks: false,
    folder: null,
    modelChoosing: null,
    modelError: null,
    lastSave: null,
    saveError: null,
    pendingBusy: false,
    pendingError: null,
    ...ex,
  };
}
