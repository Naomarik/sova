import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { MergeRun, MergeTrial } from "../../shared/merge-queue";
import { openingOf, proposalOf, SETUP_FROM, SETUP_KICKOFF, setupContext, setupNoteText, setupRereadLine, setupTitle, setupWorktreeParagraph, startsAtOnce, trialView, type SetupBranchRead, type SetupFrom } from "./setup-chat";
import { parseSetupStart, setupStartLine, SETUP_PLACE } from "../../shared/setup-start";
import { playbookDirsIn, playbookTurnText } from "../../shared/playbooks";
import { codingWorktreeParagraph } from "../project-overseer";
import { FOLDED_PLAYBOOKS, onboardRunMode, resolvePlaybookId, SETUP_MODE, SETUP_PLAYBOOK_ID } from "./onboard";
import { playbookRunMode } from "../project-coding-mode";
import type { ProjectCodingMode } from "../../shared/project-overseer";

describe("the Setup chat's hidden note", () => {
  const base = { name: "Rakiba", root: "/w/rakiba", target: "main", served: false, releaseSteps: [], history: [] };

  test("a project with nothing set up: the four headings, no drawing asked", () => {
    const t = setupContext({ ...base, definition: null });
    for (const h of ["## This project", "## Current setup", "## Earlier setup chats", "## The user's note"]) assert.ok(t.includes(h), h);
    assert.match(t, /Nothing is set up yet: main has no \.sova\/project\.json\./);
    assert.match(t, /not set up \(your proposal is merged with Merge Branch\)/);
    assert.doesNotMatch(t, /drawing/);
  });

  test("a project set up: its pipeline sections verbatim, its release steps, never a drawing asked; earlier chats newest first", () => {
    const t = setupContext({
      ...base,
      served: true,
      definition: { version: 1, merge: { checks: "none" }, release: { playbook: ".sova/playbooks/release" }, open: { endpoint: "web.http" } },
      releaseSteps: ["tag", "publish"],
      history: [
        { sessionId: "a", path: "/s/a.jsonl", startedAt: "1", endedAt: "2", why: "ended" },
        { sessionId: "b", path: "/s/b.jsonl", startedAt: "3", endedAt: "4", why: "fresh", branch: "setup/x" },
      ],
      why: "add a deploy to the VPS",
    });
    assert.match(t, /"checks": "none"/);
    assert.doesNotMatch(t, /"open"/, "only the pipeline sections");
    assert.match(t, /Release playbook steps \(\.sova\/playbooks\/release\): tag, publish/);
    assert.doesNotMatch(t, /drawing/, "drawn only when the user asks (§app.project-setup/drawing)");
    assert.ok(t.indexOf("/s/b.jsonl") < t.indexOf("/s/a.jsonl"));
    assert.match(t, /closed by Start Fresh 4, branch setup\/x/);
    assert.match(t, /add a deploy to the VPS/);
  });

  test("Start Fresh with a proposal open carries on in its folder and branch", () => {
    const t = setupContext({ ...base, definition: null, carryOn: { branch: "setup/x", worktree: "/w/.worktrees/x", from: "/s/b.jsonl" } });
    assert.match(t, /## Carrying on/);
    assert.match(t, /\/w\/\.worktrees\/x\) on its branch setup\/x/);
  });

  test("a Setup chat starts normal with align and vis, spec off; the project's other runs keep the host's default", () => {
    const hostDefault: ProjectCodingMode = { mode: "normal", minorModes: ["spec", "memory"] };
    const run = (id: string) => playbookRunMode(onboardRunMode(id) ?? hostDefault);
    const setup = run(SETUP_PLAYBOOK_ID);
    assert.equal(setup.mode, "normal");
    assert.deepEqual([...setup.minorModes].sort(), ["align", "vis"], "align and vis, nothing else");
    assert.equal(setup.minorModes.includes("spec"), false);
    assert.ok(run("project-verbs").minorModes.includes("spec"), "another playbook run keeps its base's spec");
    assert.ok(run("project-verbs").minorModes.includes("align"));
    // The Start Fresh carry-on chat switches to the same SETUP_MODE (runtime-routes.ts startChat).
    assert.deepEqual([...SETUP_MODE.minorModes].sort(), ["align", "vis"]);
    assert.equal(SETUP_MODE.mode, "normal");
  });

  test("the note names the playbook, never inlines it: its folder read back as a sent playbook's, the order to read it, then the facts", () => {
    const dir = "/opt/sova/system-playbooks/project-setup";
    const t = setupNoteText({ title: "Project setup", dir }, { ...base, projectId: "p_1", definition: null, from: "releases", opens: "at-once", worktree: { branch: "setup/a", target: "main" } });
    assert.deepEqual(playbookDirsIn(t), [dir], "the project verbs tool and the folder check read it as before");
    assert.ok(t.startsWith(playbookTurnText({ title: "Project setup", dir, body: "" }, "").trimEnd()), "the same two head lines");
    assert.match(t, new RegExp(`Read ${dir}/PLAYBOOK\\.md now and follow it`));
    assert.ok(t.indexOf("\n---\n") < t.indexOf("## This project"), "the facts after the separator");
    assert.match(t, /- Project id: p_1/);
    assert.ok(t.includes(setupWorktreeParagraph({ branch: "setup/a", target: "main" })), "the worktree paragraph, out of view");
    assert.match(t, /## How this chat opens\nSova sent the first message/);
  });

  test("the worktree paragraph is every coding chat's, verbatim", () => {
    const w = { branch: "setup/a", target: "main" };
    assert.equal(setupWorktreeParagraph(w), codingWorktreeParagraph(w));
  });

  test("a quiet chat is told to wait for the user; a start at once, to start from Sova's message", () => {
    assert.match(setupContext({ ...base, definition: null, opens: "quiet" }), /Do nothing until they write/);
    assert.doesNotMatch(setupContext({ ...base, definition: null }), /## How this chat opens/, "said only when known");
  });

  test("it starts at once exactly when the part the user came from isn't set up, nothing is, or a note says what to do", () => {
    const parts = { merge: { checks: "none" }, release: { playbook: "r" }, deploy: { targets: {} } } as const;
    const partOf: Record<SetupFrom, keyof typeof parts> = { "merge-queue": "merge", settings: "merge", releases: "release", deploy: "deploy" };
    // Every subset of parts set up, every place (or none), with and without a note.
    for (let mask = 0; mask < 8; mask++) {
      const keys = (Object.keys(parts) as (keyof typeof parts)[]).filter((_, i) => mask & (1 << i));
      const served = keys.includes("merge");
      const definition = keys.length ? Object.fromEntries(keys.map((k) => [k, parts[k]])) : null;
      for (const from of [undefined, ...SETUP_FROM]) {
        for (const why of [undefined, "add a VPS deploy"]) {
          const got = startsAtOnce({ definition, served, ...(from ? { from } : {}), ...(why ? { why } : {}) });
          const unsetHere = !!from && !keys.includes(partOf[from]);
          const want = unsetHere ? SETUP_KICKOFF[partOf[from!]] : !keys.length ? SETUP_KICKOFF.all : why ?? null;
          assert.equal(got, want, `set up: [${keys}] from ${from} why ${why}`);
        }
      }
    }
  });

  test("its title, and the folded playbooks open it", () => {
    assert.equal(setupTitle("/w/rakibadesigns", "Rakiba"), "Setup · rakibadesigns");
    for (const id of FOLDED_PLAYBOOKS) assert.equal(resolvePlaybookId(id), SETUP_PLAYBOOK_ID);
    assert.equal(resolvePlaybookId("project-verbs"), "project-verbs");
  });
});

describe("the opening line (shared/setup-start.ts)", () => {
  const dir = "/opt/sova/system-playbooks/project-setup";
  const facts = { name: "R", root: "/w/r", target: "main", served: false, releaseSteps: [], history: [], definition: null };

  test("the hidden note and an older chat's whole first message read as the same line, by place; nothing else does", () => {
    for (const from of [undefined, ...SETUP_FROM]) {
      const note = setupNoteText({ title: "Project setup", dir }, { ...facts, projectId: "p_9", ...(from ? { from } : {}) });
      const older = `${playbookTurnText({ title: "Project setup", dir, body: "# Project setup\n\n## This project is long\n" }, "")}\n---\n\n${setupContext({ ...facts, ...(from ? { from } : {}) })}\n`;
      const line = from ? `Setup chat started from ${SETUP_PLACE[from]}` : "Setup chat started";
      assert.equal(setupStartLine(from ?? null), line);
      assert.deepEqual(parseSetupStart(note), { line, projectId: "p_9" }, `note from ${from}`);
      assert.deepEqual(parseSetupStart(older), { line, projectId: null }, `older from ${from}`);
    }
    // A chat started before the Deploy tab was named so: its words were "the deploy panel".
    const legacy = `${playbookTurnText({ title: "Project setup", dir, body: "# b\n" }, "")}\n---\n\n## This project\n- Name: R\n\nThey came from the deploy panel: start with deploys.\n`;
    assert.equal(parseSetupStart(legacy)?.line, "Setup chat started from the Deploy tab");
    // Another playbook with the same facts' heading, the setup head with no facts, plain words: none is a Setup chat's.
    assert.equal(parseSetupStart(`${playbookTurnText({ title: "Release", dir: "/opt/sova/playbooks/release", body: "x" }, "")}\n---\n\n${setupContext(facts)}`), null);
    assert.equal(parseSetupStart(playbookTurnText({ title: "Project setup", dir, body: "x" }, "")), null);
    assert.equal(parseSetupStart("## This project\nhi"), null);
    assert.equal(parseSetupStart(""), null);
  });
});

describe("the opening's facts", () => {
  test("each part as the target has it; health only when the digest has a line", () => {
    const definition = { merge: { checks: [{ id: "unit", label: "Unit tests", run: ["t"] }, { id: "lint", run: ["l"] }] }, release: { playbook: "r" }, deploy: { targets: { site: {}, api: {} } } };
    assert.deepEqual(openingOf({ name: "Shop", definition: { ...definition, merge: { ...definition.merge, review: ".sova/playbook-config/review" }, release: { playbook: "r", scheme: "semver" } }, served: true, target: "master", releaseSteps: ["a", "b", "c"] }, { line: "Last 30 days: 3 landed." }), {
      project: "Shop",
      merge: { target: "master", checks: ["Unit tests", "lint"], review: true },
      release: { steps: 3, scheme: "semver" },
      deploy: { targets: ["site", "api"] },
      health: { line: "Last 30 days: 3 landed." },
    });
    assert.deepEqual(openingOf({ name: "Shop", definition: null, served: false, target: "main", releaseSteps: [] }, null), { project: "Shop", merge: null, release: null, deploy: null });
    assert.deepEqual(openingOf({ name: "Shop", definition: { merge: { checks: "none" } }, served: true, target: "main", releaseSteps: [] }, null).merge, { target: "main", checks: [], review: false }, "no checks declared");
  });

  test("the reread line names the manual and the project's own notes", () => {
    const l = setupRereadLine("/opt/sova/system-playbooks/project-setup", "/w/r");
    assert.match(l, /\/opt\/sova\/system-playbooks\/project-setup\/PLAYBOOK\.md again/);
    assert.match(l, /\/w\/r\/\.sova\/playbook-config\/project-setup\/PLAYBOOK\.md/);
    assert.match(l, /before your next change/);
  });
});

describe("the proposal the tab shows", () => {
  const commit = "c".repeat(40);
  const run: MergeRun = {
    id: "mr_t",
    entry: "trial",
    project: "p",
    branch: "setup/x",
    base: commit,
    commit,
    steps: [
      { id: "copy", kind: "copy", label: "Merge copy", result: "passed", ms: 5, log: "a" },
      { id: "check:unit", kind: "check", label: "Unit", result: "passed", ms: 1200, log: "b", source: "required" },
      { id: "check:e2e", kind: "check", label: "E2E", result: "failed", ms: 3000, log: "c", source: "release" },
    ],
    checks: [],
    verdict: "failed",
    startedAt: "s",
  };
  const trial: MergeTrial = { run: "mr_t", commit, branch: "setup/x", verdict: "failed", why: "E2E fails", by: { kind: "chat", session: "s1" }, startedAt: "s", endedAt: "e", notRun: [{ id: "bench", label: "Bench" }] };

  test("each check from the run's steps, unchanged release checks as not run", () => {
    const v = trialView(trial, run);
    assert.deepEqual(v.checks.map((c) => [c.name, c.kind, c.state]), [["Unit", "merge", "passed"], ["E2E", "release", "failed"], ["Bench", "release", "not-run"]]);
    assert.equal(v.pass, false);
    assert.equal(v.checks[0]!.step, "check:unit");
  });

  test("read from the branch at its head; Land waits on the gate's reason", () => {
    const read = { branch: "setup/x", target: "main", commit, hash: "sha256:abc", review: { def: { state: "present", hash: "h" }, services: [], data: [], share: null, open: null, proof: null, merge: { checks: "none" } } } as unknown as SetupBranchRead;
    const files = [{ path: ".sova/project.json", status: "M" as const, setup: true }];
    const p = proposalOf(read, true, [trial], () => run, "This setup branch's trial at ccccccc did not pass (E2E fails): fix it and run a trial again.", files);
    assert.equal(p.hash, "sha256:abc");
    assert.deepEqual(p.merge, { checks: "none" });
    assert.deepEqual(p.files, files);
    assert.equal(p.trial?.id, "mr_t");
    assert.deepEqual(p.land, { can: false, why: "This setup branch's trial at ccccccc did not pass (E2E fails): fix it and run a trial again." });
    assert.deepEqual(proposalOf(read, true, [], () => null, null).land, { can: true });
    assert.deepEqual(proposalOf({ ...read, hash: undefined } as SetupBranchRead, true, [], () => null, null).land.can, false, "no valid setup at the head: nothing to merge");
  });

});
