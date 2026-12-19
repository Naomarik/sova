// Settings → Merge Queue's panel copies of the tab's word helpers (src/lib/merge-queue-words.ts) stay equal to the
// shared originals (src/lib/merge-queue-settings.ts, src/lib/queue-switch.ts): a drift fails here. No DOM.
// Time (R6): 0.03 s fresh.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { MergeQueueSettings } from "../../shared/merge-queue-settings";
import * as W from "./merge-queue-words";
import * as S from "./merge-queue-settings";
import * as Q from "./queue-switch";

const SHA = "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b";
const check = (id: string, optional = false) => ({ id, label: id[0]!.toUpperCase() + id.slice(1), timeoutSec: 600, rerun: false, optional });
const opus = { model: "claude-code-cli/claude-opus-5-5", thinking: "medium" };
const settings = (x: Partial<MergeQueueSettings> = {}): MergeQueueSettings => ({
  at: SHA,
  projectFileDiffers: false,
  landing: { target: "master", push: null, names: { setUp: true, count: 3 }, scan: { effective: "names-and-secrets", from: "default" } },
  checks: { mode: "declared", list: [check("unit"), check("e2e", true)] },
  setup: { steps: [] },
  review: { on: true, kit: ".sova/playbook-config/review", files: ["PLAYBOOK.md"], model: { picked: null, effective: opus }, canTurnOn: true },
  thread: {
    model: { picked: null, effective: opus },
    playbooks: [
      { label: "Sova's method", source: { kind: "builtin", id: "merge-queue-method" } },
      { label: "This project's playbook", source: { kind: "project", project: "prj_1", ref: SHA, dir: ".sova/playbook-config/merge-queue" }, differsFromFolder: true },
    ],
  },
  fixed: { reviewTimeoutMin: 20, reviewTries: 2, setupRetrySec: 60, threadMaxAgeH: 24, threadMaxContext: 0.5, checkMaxMin: 30, mergeCopy: "/w/sova-merge" },
  how: { effective: "local", from: "default" },
  ...x,
});

test("the panel's word helpers equal the shared originals", () => {
  for (const target of ["master", "main"]) {
    assert.deepEqual(W.offParts(target), Q.offParts(target));
  }
  assert.equal(W.OFF_SETUP_LINE, Q.OFF_SETUP_LINE);
  for (const n of [
    { waiting: 0, checking: 0, branches: [] },
    { waiting: 2, checking: 1, branches: ["a", "b", "c"], openRequests: ["a", "b", "c"] },
    { waiting: 1, checking: 0, branches: ["x"], openRequests: ["x"] },
    { waiting: 0, checking: 1, branches: ["y"] },
  ]) {
    assert.deepEqual(W.turnOffWords(n), Q.turnOffWords(n));
  }
  for (const sec of [0, 45, 60, 90, 600, 1800]) assert.equal(W.minutes(sec), S.minutes(sec));
  for (const on of [true, false]) {
    assert.equal(W.deleteBranchesHint(on), S.deleteBranchesHint(on));
    assert.equal(W.squashHint(on, "master"), S.squashHint(on, "master"));
  }
  for (const share of [0.5, 0.8]) assert.equal(W.freshChatWords({ threadMaxContext: share }), S.freshChatWords({ threadMaxContext: share }));
  const m = settings().review.model;
  for (const model of [m, { ...m, picked: { model: "zai/glm-5.3", thinking: "high" }, fallbackWhy: "off in Settings → Models" }]) {
    assert.deepEqual(W.modelWords(model), S.modelWords(model));
  }
  const s = settings();
  const changes = [
    { push: true, deleteBranches: false, squash: true, review: false, reuse: true, scan: "off" as const },
    { checks: { unit: { timeoutSec: 720, rerun: true, optional: false }, e2e: { optional: false } } },
    { push: false, scan: "secrets-only" as const },
    {},
  ];
  for (const ch of changes) assert.deepEqual(W.changeLines(ch, s), S.changeLines(ch, s));
  for (const p of [{}, { release: "release v0.4.0" }]) assert.equal(W.pendingSaveTitle(p, false), S.pendingSaveTitle(p, false));
  assert.equal(W.pendingSaveTitle({}, true), S.pendingSaveTitle({}, true));
  assert.equal(W.threadFolderCaption(s), S.threadFolderCaption(s));
  assert.equal(W.threadFolderCaption(settings({ thread: { model: s.thread.model, playbooks: [] } })), null);
});
