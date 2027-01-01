// Run: pnpm test -- server/test-groups.test.ts. The integration tier's slow groups (scripts/test-groups.mjs,
// §app.server-runtime/test-tiers): what a landing runs, and what a session's `--changed` adds, by trigger.
import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { GROUPS, globRe, groupOf, selectFiles, setKey, triggersHit } from "../scripts/test-groups.mjs";

const REPO = join(import.meta.dirname, "..");
const trial = "server/chat-runtime/trial-s4-teams.integration.test.ts";
const tour = "server/tours/runner-socket.integration.test.ts";
const tourNoChrome = "server/tours/bindings-app.integration.test.ts";
const everyday = "server/sidebar-guide-lines.integration.test.ts";
const nearTours = "server/tours/sova-copy.integration.test.ts";
const files = [trial, tour, tourNoChrome, everyday, nearTours];
const landing = (changed: string[]) => selectFiles(files, changed, { mode: "landing" });
const changedRun = (changed: string[], closure: (f: string[]) => string[] = () => []) => selectFiles(files, changed, { mode: "changed", closure });

describe("which group a file is in", () => {
  test("the trial's files, the Chrome tours (the Sova-screens one too), and the everyday rest", () => {
    assert.equal(groupOf(trial)?.name, "trial");
    assert.equal(groupOf(tour)?.name, "tours");
    assert.equal(groupOf(nearTours)?.name, "tours");
    assert.equal(groupOf(tourNoChrome), null, "a tour test that starts no browser stays everyday");
    assert.equal(groupOf(everyday), null, "an everyday Chrome UI test outside server/tours stays everyday");
    assert.equal(groupOf("server/chat-runtime/host.integration.test.ts"), null);
  });

  test("the declaration names real files: every exception exists, and each group matches files on disk", () => {
    for (const g of GROUPS) {
      for (const f of g.except) assert.ok(existsSync(join(REPO, f)), `${g.name} excepts ${f}, which doesn't exist`);
      const onDisk = g.files.flatMap((p) => globSync(p, { cwd: REPO }));
      assert.ok(onDisk.filter((f) => !g.except.includes(f)).length > 0, `${g.name} matches no file on disk`);
    }
    for (const t of GROUPS.flatMap((g) => g.triggers).filter((t) => !t.includes("*"))) assert.ok(existsSync(join(REPO, t)), `trigger ${t} names no file`);
  });

  test("every file the testing guide watches (the test setup) triggers every group", () => {
    const guide = readFileSync(join(REPO, "agents/testing/overview.md"), "utf8");
    const watches: string[] = JSON.parse(/^watches:\s*(\[.*\])\s*$/m.exec(guide)?.[1] ?? "[]");
    assert.ok(watches.length > 5, "the guide's front-matter lists its watched files");
    for (const g of GROUPS) for (const f of watches) assert.deepEqual(triggersHit([f])[g.name], [f], `${f} doesn't trigger ${g.name}`);
  });

  test("globs: ** any depth, * within one segment", () => {
    assert.ok(globRe("server/chat-runtime/**").test("server/chat-runtime/a/b.ts"));
    assert.ok(globRe("server/baton*").test("server/baton-files.ts"));
    assert.ok(!globRe("server/baton*").test("server/batons/x.ts"));
  });
});

describe("what a landing runs", () => {
  test("a pi pin change alone (package.json, the lockfile) runs Chat processes", () => {
    for (const changed of [["package.json"], ["pnpm-lock.yaml"], ["mise.toml"], ["pnpm-workspace.yaml"]]) {
      const r = landing(changed);
      assert.deepEqual(r.ran, ["trial"], changed[0]);
      assert.ok(r.files.includes(trial));
    }
  });

  test("an extension under pi-config/extensions/subagents runs Chat processes; so does the harness or a steer-keys change", () => {
    // A subagents module runs Settings start records too (a worker's and a team member's start is built there), and the
    // Spec tab (a worker's report, finish and question).
    assert.deepEqual(landing(["pi-config/extensions/subagents/team.ts"]).ran, ["trial", "settings-sweeps", "spec-tab"]);
    for (const f of ["server/harness/pi/quirks.ts", "server/send-keys.ts"]) {
      assert.deepEqual(landing([f]).ran, ["trial"], f);
    }
    // The test setup triggers every group a landing runs.
    for (const f of ["scripts/run-tests.mjs", "scripts/test-groups.mjs"]) assert.deepEqual(landing([f]).ran, ["trial", "merge-queue", "forms", "retire-lab", "homes-scale", "settings-sweeps", "spec-tab"], f);
  });

  test("a tours-only change runs no group at landing (Tours never run there), and the everyday set still runs", () => {
    const r = landing(["server/tours/runner.ts"]);
    assert.deepEqual(r.ran, []);
    assert.deepEqual(r.files, [tourNoChrome, everyday]);
    const tours = r.skipped.find((s) => s.name === "tours");
    assert.equal(tours?.why, "never");
    assert.deepEqual(tours?.hits, ["server/tours/runner.ts"]);
    assert.equal(r.skipped.find((s) => s.name === "trial")?.why, "untriggered");
  });

  test("Tours never run at landing, even when every trigger changed", () => {
    const r = landing(["server/tours/runner.ts", "package.json", "scripts/run-tests.mjs"]);
    assert.ok(!r.files.includes(tour) && !r.files.includes(nearTours));
    assert.deepEqual(r.ran, ["trial", "merge-queue", "forms", "retire-lab", "homes-scale", "settings-sweeps", "spec-tab"]);
  });

  test("an unrelated change runs only the everyday set, naming both groups as skipped", () => {
    const r = landing(["src/components/Sidebar.tsx"]);
    assert.deepEqual(r.files, [tourNoChrome, everyday]);
    assert.deepEqual(r.skipped.map((s) => [s.name, s.why]), [["trial", "untriggered"], ["tours", "never"], ["merge-queue", "untriggered"], ["forms", "untriggered"], ["retire-lab", "untriggered"], ["homes-scale", "untriggered"], ["settings-sweeps", "untriggered"], ["spec-tab", "untriggered"]]);
    assert.equal(setKey(r.ran), "core");
    assert.equal(setKey(landing(["package.json"]).ran), "core+trial");
  });

  test("the merge queue, its checks or what they read runs the Merge queue group; nothing else does", () => {
    for (const f of ["server/merge-queue/rules.ts", "scripts/merge-checks/spec.mjs", "shared/merge-queue.ts", ".sova/project.json"]) assert.deepEqual(landing([f]).ran, ["merge-queue"], f);
    // The landing itself and the draft tool are the Spec tab's facts too.
    for (const f of ["server/merge-queue/run.ts", "pi-config/extensions/spec/core/land.mjs"]) assert.deepEqual(landing([f]).ran, ["merge-queue", "spec-tab"], f);
    assert.deepEqual(landing(["src/components/Sidebar.tsx"]).ran, []);
    assert.deepEqual(landing(["package.json"]).ran, ["trial"]);
  });

  test("form code, and only form code, runs Forms in a browser", () => {
    const settings = "server/settings-browser.integration.test.ts";
    assert.equal(groupOf(settings)?.name, "forms");
    assert.equal(groupOf("server/forms-project-browser.integration.test.ts")?.name, "forms", "an area's Chrome file is in the group");
    const run = (changed: string[]) => selectFiles([settings, everyday], changed, { mode: "landing" });
    for (const f of ["src/components/OverseerSettings.tsx", "src/components/SettingsDialog.tsx", "src/lib/overseer-draft.ts", "src/lib/session-title-settings-form.ts", "src/lib/settings-draft.ts", "server/decide-settings.ts", "src/components/settings/MergeQueueSettings.tsx", "src/lib/merge-queue-settings.ts", "server/merge-queue/settings-edit.ts", "src/components/form/TextField.tsx", "src/components/HoursFields.tsx", "src/components/McpSettings.tsx", "src/components/ProfilePicker.tsx", "shared/form-rules.ts", "shared/overseer-limits.ts", "server/forms-browser.test.helper.ts", "server/settings-browser-temp.test.helper.ts", settings]) {
      assert.ok(run([f]).ran.includes("forms"), f);
      assert.ok(run([f]).files.includes(settings), f);
    }
    for (const f of ["src/components/Sidebar.tsx", "package.json", "server/merge-queue/run.ts", "src/lib/settings-forms-roundtrip.test.ts"]) assert.ok(!run([f]).ran.includes("forms"), f);
  });

  test("a typing fixture or its test-only builder change runs Forms in a browser (the one Chrome file)", () => {
    const chrome = "server/forms-dialog-frame-browser.integration.test.ts";
    assert.equal(groupOf(chrome)?.name, "forms", "the one Chrome file is in the group");
    for (const f of ["server/typing-fixture/Fixture.tsx", "server/typing-fixture-build.test.helper.ts"]) {
      assert.deepEqual(triggersHit([f]).forms, [f], `${f} triggers forms`);
      for (const mode of ["landing", "changed"] as const) {
        const r = selectFiles([chrome, everyday], [f], { mode });
        assert.ok(r.ran.includes("forms"), `${f} (${mode}) runs forms`);
        assert.ok(r.files.includes(chrome), `${f} (${mode}) selects the Chrome file`);
      }
    }
  });

  test("the one Chrome file's own frame stylesheet, trap, find and kit folders run Forms in a browser", () => {
    const chrome = "server/forms-dialog-frame-browser.integration.test.ts";
    for (const f of [
      "src/components/SettingsDialog.css",
      "src/lib/trap-focus.ts",
      "src/lib/settings/find-core.ts",
      "src/lib/settings/find-keys.ts",
      "src/lib/settings/find-label.ts",
      "src/lib/settings/pages/alignment.ts",
      "src/lib/settings-kit/form.ts",
      "src/lib/settings-pages/alignment.ts",
      "src/lib/settings-forms/alignment.ts",
      "shared/settings/alignment.ts",
      "shared/settings-kit/field.ts",
    ]) {
      assert.deepEqual(triggersHit([f]).forms, [f], `${f} triggers forms`);
      for (const mode of ["landing", "changed"] as const) {
        const r = selectFiles([chrome, everyday], [f], { mode });
        assert.ok(r.ran.includes("forms"), `${f} (${mode}) runs forms`);
        assert.ok(r.files.includes(chrome), `${f} (${mode}) selects the Chrome file`);
      }
    }
  });

  test("a declaration, a kind's start code, a module that shapes a record, the proof or a sweep's helper runs Settings start records, at landing and under --changed", () => {
    const sweep = "server/settings-proof/handoff-chat.integration.test.ts";
    assert.equal(groupOf(sweep)?.name, "settings-sweeps");
    assert.equal(groupOf("server/settings-proof/handoff-chat.test.ts"), null, "a kind's unit start test stays in the unit tier's run");
    const run = (changed: string[], mode: "landing" | "changed") => selectFiles([sweep, everyday], changed, { mode, closure: () => [] });
    // One path from each trigger: the declarations, each kind's start code, the modules that shape a record, the proof,
    // and the sweeps' helpers. teams.ts is the review desk's planted consumer: a subagents module neither kind names.
    for (const f of [
      "shared/settings/models.ts",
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
      "pi-config/extensions/subagents/index.ts",
      "pi-config/extensions/subagents/chat-worker.ts",
      "pi-config/extensions/subagents/teams.ts",
      "pi-config/extensions/claude-code/provider/index.ts",
      "pi-config/extensions/claude-code/provider/session-bridge.ts",
      "pi-config/extensions/claude-code/accounts.ts",
      "server/settings-proof/bindings/models.test.helper.ts",
      "server/settings-proof/engine.test.helper.ts",
      "server/settings-proof/harness.test.helper.ts",
      "server/settings-proof/handoff.test.helper.ts",
      "server/settings-proof/handoff-overseer.test.helper.ts",
      "server/settings-proof/tests/subagents-world.test.helper.ts",
      "server/settings-proof/tests/claude-code-ctx.test.helper.ts",
      sweep,
    ])
      for (const mode of ["landing", "changed"] as const) {
        assert.ok(run([f], mode).ran.includes("settings-sweeps"), `${f} (${mode})`);
        assert.ok(run([f], mode).files.includes(sweep), `${f} (${mode})`);
      }
    for (const f of ["src/components/Sidebar.tsx", "pi-config/extensions/mode/routing.ts", "server/settings-proof/decisions.test.ts", "package.json"]) assert.ok(!run([f], "landing").ran.includes("settings-sweeps"), f);
  });

  test("the proof's reviewed lists trigger Chat processes (none, restart) and the start sweeps on pending", () => {
    for (const f of ["server/settings-proof/none.json", "server/settings-proof/restart.json"]) {
      assert.deepEqual(triggersHit([f]).trial, [f], `${f} triggers Chat processes`);
      assert.ok(landing([f]).ran.includes("trial"), `${f} runs Chat processes at landing`);
    }
    const pending = "server/settings-proof/pending.json";
    assert.deepEqual(triggersHit([pending])["settings-sweeps"], [pending], `${pending} triggers the start sweeps`);
    assert.deepEqual(triggersHit([pending]).trial, [], `${pending} triggers no Chat processes (their proofs read none and restart)`);
    const sweep = "server/settings-proof/handoff-chat.integration.test.ts";
    for (const mode of ["landing", "changed"] as const) {
      const r = selectFiles([sweep, everyday], [pending], { mode, closure: () => [] });
      assert.ok(r.ran.includes("settings-sweeps"), `${pending} (${mode}) runs the start sweeps`);
      assert.ok(r.files.includes(sweep), `${pending} (${mode}) selects the sweep`);
    }
  });

  test("what the Spec tab shows or rests on runs the Spec tab group; its other browser files stay everyday", () => {
    const all = ["server/session-spec-review-after-browser", "server/session-spec-review-back-browser", "server/session-spec-review-edges-browser", "server/session-spec-review-halts-browser", "server/session-spec-review-jobs-browser", "server/session-spec-review-large-browser", "server/session-spec-review-more-browser", "server/session-spec-review-names-browser", "server/session-spec-review-old-browser", "server/session-spec-review-rest-browser", "server/session-spec-review-rounds-browser", "server/session-spec-review-run-browser", "server/session-spec-review-ways-browser", "server/session-spec-run-browser", "server/session-spec-run-cleanup-browser", "server/session-spec-run-more-browser", "server/session-spec-run-optional-browser", "server/session-spec-run-others-browser", "server/session-spec-run-shell-browser", "server/session-spec-work-looks-browser", "server/session-spec-work-looks-more-browser"].map((f) => `${f}.integration.test.ts`);
    const own = globSync("server/{session-spec,spec-kept}*.integration.test.ts", { cwd: REPO }).sort();
    assert.deepEqual(own.filter((f) => groupOf(f)?.name === "spec-tab"), all, "no other file of the tab's by its name alone");
    assert.ok(own.length > all.length && own.every((f) => all.includes(f) || groupOf(f) === null), "the rest are everyday");
    const run = (changed: string[], mode: "landing" | "changed") => selectFiles([...own, everyday], changed, { mode, closure: () => [] });
    for (const f of [
      "server/session-spec.ts", "server/session-spec-work.ts", "server/session-spec-routes.ts", "server/session-spec-run-acts.test.helper.ts", "shared/session-spec.ts", "shared/spec-report.ts", // the tab
      "src/components/SessionSpec.tsx", "src/components/SessionSpecWork.tsx", "src/session-spec.css", "src/lib/spec-work.ts", "src/lib/spec-prose.ts", "src/lib/spec-table.ts",
      "src/components/AlignDocCard.tsx", "src/lib/jump.ts", "src/lib/general-draft.ts", // beside it
      "src/lib/waiting.ts", "server/sessions-index.ts", "server/attention.ts", "server/docs-preview.ts", // what says a chat waits, and the try of its drafts
      "server/spec-kept.ts", "migrations/spec-kept-copies/index.ts", "server/spec-work/store.ts", "shared/spec-ledger.ts", "server/spec-draft-rows.ts", "server/spec-tools.ts", "server/harness/state-kinds.ts", // kept with the chat and with the work
      "server/align-state.ts", "pi-config/extensions/mode/align.ts", "pi-config/extensions/mode/events.ts", "pi-config/extensions/mode/end-review.ts", "server/end-review.ts", // the card, End review
      "pi-config/extensions/spec/core/agreed.mjs", "pi-config/extensions/spec/core/sova-spec-draft.mjs", "pi-config/extensions/subagents/agreed-handout.ts", "server/reports.ts", // the list and the reports
      "server/spec-review-needed.ts", "server/review-callers.ts", "server/chat-workers.ts", "server/review-tool-words.ts", "pi-config/extensions/mode/prompt.ts", "server/spec-open-lists.ts", // the gate, who may review, its words, the open lists
      "pi-config/extensions/worktrees/index.ts", "server/merge-readiness.ts", "server/ready-to-land.ts", "server/worktrees-state.ts", // the mark and the row
      "server/merge-queue/landed-drafts.ts", "server/merge-queue/run.ts", "server/spec-landing.ts", "server/merge-queue/wire.ts", "server/merge-queue/landed-works.ts", "server/nothing-left.ts", // the landing
      "server/worktree-remove.ts", "server/worktree-retire.ts", "server/worktree-remove-discard.ts", "server/project-worktrees.ts", // a removal, which saves the list and the promises first
      "server/session-shares.ts", "server/share/session-live.ts", // a public share, which never shows it
      all[0]!,
    ])
      for (const mode of ["landing", "changed"] as const) {
        const r = run([f], mode);
        assert.ok(r.ran.includes("spec-tab"), `${f} (${mode})`);
        assert.deepEqual(r.files.filter((x) => groupOf(x)?.name === "spec-tab"), all, `${f} (${mode}): every one`);
      }
    for (const f of ["src/components/Sidebar.tsx", "server/spec-lookup.ts", "server/merge-queue/rules.ts", "server/session-spec-work.test.ts", "server/session-spec-tab-browser.integration.test.ts", "package.json"]) assert.ok(!run([f], "landing").ran.includes("spec-tab"), f);
  });

  test("a changed test file triggers only its own group, never the area it sits in", () => {
    assert.deepEqual(triggersHit(["server/team-inbox.test.ts"]).trial, []);
    assert.deepEqual(triggersHit([trial]).trial, [trial]);
    assert.deepEqual(landing([trial]).ran, ["trial"]);
    assert.deepEqual(triggersHit([tour]).trial, [], "a tour test's change is no trial trigger");
  });
});

describe("what a session's --changed adds", () => {
  test("a tours-only change selects the Tours under --changed", () => {
    const r = changedRun(["server/tours/runner.ts"]);
    assert.deepEqual(r.ran, ["tours"]);
    assert.ok(r.files.includes(tour) && r.files.includes(nearTours));
    assert.ok(!r.files.includes(trial));
  });

  test("a group's file is never chosen by its imports alone: the closure decides only the everyday files", () => {
    // A closure that would pick every file it is given.
    const r = changedRun(["server/some-helper.ts"], (fs) => fs);
    assert.deepEqual(r.ran, []);
    assert.deepEqual(r.files, [tourNoChrome, everyday]);
  });

  test("a subagents extension change adds Chat processes, as at landing", () => {
    assert.deepEqual(changedRun(["pi-config/extensions/subagents/team.ts"]).ran, ["trial", "settings-sweeps", "spec-tab"]);
  });
});

describe("--groups", () => {
  test("only the named groups' files; all is every group", () => {
    assert.deepEqual(selectFiles(files, [], { mode: "groups", only: ["tours"] }).files, [tour, nearTours]);
    assert.deepEqual(selectFiles(files, [], { mode: "groups", only: ["all"] }).ran, ["trial", "tours", "merge-queue", "forms", "retire-lab", "homes-scale", "settings-sweeps", "spec-tab"]);
  });
});
