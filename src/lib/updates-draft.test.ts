import assert from "node:assert/strict";
import { test } from "node:test";
import type { UpdateRelease, UpdatesState } from "../../shared/protocol";
import { gatedForms } from "./settings-draft";
import { goBackConfirm, goBackWhyNot, offerOf, releaseChoices, releaseOptionLabel, resultLine, runningLine, sameSource, upgradedLine, upgradeLabel } from "./updates";
import { fromUpdatesDraft, holdsAutoOff, rebaseUpdates, sameUpdates, toUpdatesDraft, updatesProblem } from "./updates-draft";
import { validBranchName } from "../../shared/branch-name";

/** The Updates form and the section's words: what runs, what a check found. */

test("the Updates form is a Save-gated form on General", () => {
  const form = gatedForms().find((f) => f.label === "Updates");
  assert.ok(form, "joined the registry");
  assert.equal(form.tab, "general");
});

test("a branch source keeps its name; an empty one holds Save with a sentence naming the form", () => {
  const d = toUpdatesDraft({ source: { kind: "branch", branch: "feat/x" }, autoCheck: true, autoUpgrade: false });
  assert.deepEqual(d, { source: "branch", branch: "feat/x", tag: "", autoCheck: true, autoUpgrade: false });
  assert.deepEqual(fromUpdatesDraft({ ...d, branch: " feat/y " }).source, { kind: "branch", branch: "feat/y" });
  assert.equal(updatesProblem({ ...d, branch: "  " }), "Updates: Name the branch.");
  assert.equal(updatesProblem({ ...d, source: "stable", branch: "" }), null, "a name left over from a branch choice holds nothing");
  const stable = { source: { kind: "stable" as const }, autoCheck: true, autoUpgrade: false };
  assert.equal(sameUpdates({ ...toUpdatesDraft(stable), branch: "left over" }, stable), true);
  assert.equal(sameUpdates({ ...toUpdatesDraft(stable), autoUpgrade: true }, stable), false);
});

const running = (over: Partial<UpdatesState["running"]> = {}): UpdatesState["running"] => ({
  head: "a".repeat(40),
  startedHead: "a".repeat(40),
  version: null,
  baseVersion: "v0.3.2",
  pastBase: 86,
  branch: "master",
  kind: "developer",
  canUpgrade: true,
  whyNot: null,
  ...over,
});

test("what runs, in one line", () => {
  assert.equal(runningLine(running({ version: "v0.3.2", kind: "installer", branch: null, pastBase: 0 })), "Sova v0.3.2 · stable release");
  assert.equal(runningLine(running()), "master · 86 changes past v0.3.2");
  assert.equal(runningLine(running({ branch: null, pastBase: 1 })), "detached · 1 change past v0.3.2");
});

test("the button names the act, and the result line says what was found", () => {
  const t = { sha: "b".repeat(40), label: "v0.3.3", version: "v0.3.3", count: 4, subject: "Release v0.3.3", notes: null, notesUrl: null };
  assert.equal(upgradeLabel({ kind: "stable" }, t, running()), "Upgrade to v0.3.3");
  assert.equal(upgradeLabel({ kind: "master" }, { ...t, label: "master", version: null }, running({ branch: "feat/x" })), "Switch to master");
  assert.equal(upgradeLabel({ kind: "master" }, { ...t, label: "master", version: null }, running()), "Upgrade to Latest master");
  assert.equal(resultLine({ state: "available", target: t }, { kind: "stable" }), "Update available: v0.3.3");
  assert.equal(resultLine({ state: "available", target: { ...t, version: null, label: "feat/x", count: 12, subject: "Fix it" } }, { kind: "branch", branch: "feat/x" }), "12 new commits · latest: Fix it");
  assert.equal(resultLine({ state: "up-to-date" }, { kind: "master" }), "Up to date with master.");
});

test("settings saved elsewhere move the fields you left alone, never the ones you changed: nothing reads unsaved by itself", () => {
  const base = { source: { kind: "stable" as const }, autoCheck: true, autoUpgrade: false };
  const fresh = { source: { kind: "branch" as const, branch: "feat/x" }, autoCheck: false, autoUpgrade: false };
  const untouched = rebaseUpdates(toUpdatesDraft(base), base, fresh);
  assert.equal(sameUpdates(untouched, fresh), true, "a draft nobody edited is the server's again");
  const edited = rebaseUpdates({ ...toUpdatesDraft(base), autoUpgrade: true }, base, fresh);
  assert.deepEqual(edited, { source: "branch", branch: "feat/x", tag: "", autoCheck: false, autoUpgrade: true });
});

test("a branch name git won't take holds Save in the form, with the server's sentence (Settings QA D6)", () => {
  const d = toUpdatesDraft({ source: { kind: "branch", branch: "feat/x" }, autoCheck: true, autoUpgrade: false });
  for (const bad of ["my branch", "feat..x", "-x", "x.lock", "a:b", "feat/", "~x"]) assert.equal(updatesProblem({ ...d, branch: bad }), `Updates: ${bad} isn't a branch name git takes.`, bad);
  assert.equal(updatesProblem({ ...d, branch: " feat/x " }), null, "trimmed, as the server trims");
  assert.equal(validBranchName("feat/settings-forms-qa"), true);
  assert.equal(validBranchName("my branch"), false);
});

test("a held release keeps its tag, saves Upgrade automatically off, and holds Save until one is chosen", () => {
  const saved = { source: { kind: "release" as const, tag: "v0.18.2" }, autoCheck: true, autoUpgrade: false };
  const d = toUpdatesDraft(saved);
  assert.equal(d.tag, "v0.18.2");
  assert.equal(holdsAutoOff(d), true);
  assert.deepEqual(fromUpdatesDraft(d).source, { kind: "release", tag: "v0.18.2" });
  // The switch on from before stays the user's, but a release source never saves it on.
  const was = toUpdatesDraft({ source: { kind: "stable" }, autoCheck: true, autoUpgrade: true });
  assert.equal(fromUpdatesDraft({ ...was, source: "release", tag: "v0.18.2" }).autoUpgrade, false);
  assert.equal(fromUpdatesDraft(was).autoUpgrade, true, "back on Stable, the switch is as it was");
  assert.equal(sameUpdates({ ...d, autoUpgrade: true }, saved), true, "nothing to save: the hold keeps it off either way");
  assert.equal(sameUpdates({ ...d, tag: "v0.18.1" }, saved), false);
  assert.equal(updatesProblem({ ...d, tag: "" }), "Updates: Choose a release.");
  assert.equal(updatesProblem(d), null);
  assert.equal(sameSource({ kind: "release", tag: "v0.18.2" }, { kind: "release", tag: "v0.18.1" }), false);
  assert.equal(sameSource({ kind: "release", tag: "v0.18.2" }, { kind: "stable" }), false);
  // Another tab moved the hold: a tag you didn't touch follows it, one you picked stays.
  const moved = { ...saved, source: { kind: "release" as const, tag: "v0.19.0" } };
  assert.equal(rebaseUpdates(d, saved, moved).tag, "v0.19.0");
  assert.equal(rebaseUpdates({ ...d, tag: "v0.17.0" }, saved, moved).tag, "v0.17.0");
});

test("each check result while holding a release, in its line", () => {
  const src = { kind: "release" as const, tag: "v0.18.2" };
  const t = { sha: "b".repeat(40), label: "v0.18.2", version: "v0.18.2", count: null, subject: null, notes: null, notesUrl: null };
  assert.equal(resultLine({ state: "up-to-date" }, src), "You're on v0.18.2, the release you chose.");
  assert.equal(resultLine({ state: "up-to-date", newest: "v0.19.0" }, src), "Holding v0.18.2. v0.19.0 is the newest release.");
  assert.equal(resultLine({ state: "available", target: t }, src), "You chose v0.18.2, which is newer than this copy.");
  assert.equal(upgradeLabel(src, t, running({ kind: "installer" })), "Upgrade to v0.18.2");
  assert.equal(resultLine({ state: "back", target: t, leaving: ["v0.19.0"], predates: false, message: "" }, src), "You chose v0.18.2, which is older than this copy.");
  const w = { state: "hold-withdrawn" as const, tag: "v0.18.2", why: "data loss", at: "2026-11-01T00:00:00Z", message: "" };
  assert.equal(resultLine({ ...w, target: { ...t, label: "v0.19.0", version: "v0.19.0" } }, src), "v0.19.0 is the newest release you can move to.");
  assert.equal(resultLine({ ...w, target: null }, src), "Choose another release under Update from.");
});

test("only an installed copy goes back from here; the others are told why", () => {
  assert.equal(goBackWhyNot("installer"), null);
  assert.equal(goBackWhyNot("developer"), "This is a developer copy, so it goes back with git, not from here.");
  assert.match(goBackWhyNot("check-only")!, /only checks/);
});

test("the go-back confirm names what you leave, what's saved first, and what holds you there", () => {
  const lines = goBackConfirm({ target: "v0.18.2", running: "v0.19.0", leaving: ["v0.19.0", "v0.18.3"], predates: false });
  assert.deepEqual(lines, [
    "Going back to v0.18.2 leaves 2 releases: v0.19.0 and v0.18.3. Settings saved by them may not be read by v0.18.2, and may be dropped.",
    "We save a copy of your settings files first; chats aren't copied or changed. Sova restarts once v0.18.2 is built, and if it doesn't start within a minute we put v0.19.0 back. Upgrade automatically is switched off.",
  ]);
  const one = goBackConfirm({ target: "v0.18.2", running: null, leaving: ["v0.18.3"], predates: true });
  assert.match(one[0]!, /leaves the release: v0\.18\.3\. Settings saved by it/);
  assert.match(one[1]!, /we put this version back/);
  assert.equal(goBackConfirm({ target: "v0.18.2", running: "v0.19.0", leaving: [], predates: false })[0], "Settings saved by newer versions may not be read by v0.18.2, and may be dropped.");
  assert.match(goBackConfirm({ target: "v0.1.0", running: null, leaving: ["v0.4.0", "v0.3.0", "v0.2.0"], predates: false })[0]!, /leaves 3 releases: v0\.4\.0, v0\.3\.0, and v0\.2\.0\./);
  assert.equal(one[2], "v0.18.2 doesn't know about holding a release: once there, Update from shows Stable releases and offers updates again. Keeping Upgrade automatically off is what holds you there.");
});

test("a release in the list says its date, and whether it's the newest, runs now, or was withdrawn", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  const r = { tag: "v0.19.0", sha: "c".repeat(40), date: "2026-10-14", newest: true, running: false, older: false, withdrawn: null, notesUrl: null };
  assert.equal(releaseOptionLabel(r, now), "v0.19.0 · Oct 14 · newest");
  assert.equal(releaseOptionLabel({ ...r, newest: false, running: true, date: "2025-09-30" }, now), "v0.19.0 · Sep 30, 2025 · runs now");
  assert.equal(releaseOptionLabel({ ...r, newest: false, date: null, withdrawn: { why: "x", at: "" } }, now), "v0.19.0 · withdrawn");
});

test("going back leaves its own quiet line", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  const job = { id: "j", kind: "installer" as const, from: { sha: null, label: "v0.19.0" }, to: { sha: "d".repeat(40), label: "v0.18.2" }, auto: false, startedAt: "2026-12-03T10:00:00Z", step: "done" as const, state: "succeeded" as const, detail: null, logPath: "/x", endedAt: "2026-12-03T10:00:00Z" };
  assert.equal(upgradedLine(job, now), "Upgraded to v0.18.2 2h ago.");
  assert.equal(upgradedLine({ ...job, back: true, settingsCopy: "/s/updates/before-j" }, now), "Went back to v0.18.2 2h ago.");
});

test("the button: the dot gates every offer but a held release's, and going back is an installed copy's alone", () => {
  const t = { sha: "b".repeat(40), label: "v0.18.2", version: "v0.18.2", count: null, subject: null, notes: null, notesUrl: null };
  const held = { source: { kind: "release" as const, tag: "v0.18.2" }, autoCheck: true, autoUpgrade: false };
  const st = (kind: UpdatesState["running"]["kind"], available = false, settings: UpdatesState["settings"] = held) => ({ available, running: running({ kind, canUpgrade: kind !== "check-only" }), settings });
  const back = { state: "back" as const, target: t, leaving: ["v0.19.0"], predates: false, message: "" };
  assert.deepEqual(offerOf(st("installer"), back), { target: t, back: true });
  assert.equal(offerOf(st("developer"), back), null);
  assert.equal(offerOf(st("check-only"), back), null);
  assert.deepEqual(offerOf(st("developer"), { state: "available", target: t }), { target: t, back: false }, "forward to the held release, with no dot");
  assert.equal(offerOf(st("check-only"), { state: "available", target: t }), null, "a check-only copy never moves");
  assert.equal(offerOf(st("installer"), { state: "up-to-date", newest: "v0.19.0" }), null);
  const w = { state: "hold-withdrawn" as const, tag: "v0.18.2", why: "x", at: "", message: "" };
  assert.deepEqual(offerOf(st("installer", true), { ...w, target: t }), { target: t, back: false });
  assert.equal(offerOf(st("installer", true), { ...w, target: null }), null);
  const stable = { source: { kind: "stable" as const }, autoCheck: true, autoUpgrade: false };
  assert.equal(offerOf(st("installer", false, stable), { state: "available", target: t }), null, "off a held release, no dot, no button");
  assert.deepEqual(offerOf(st("installer", true, stable), { state: "available", target: t }), { target: t, back: false });
});

test("the Release box always has a row for the release the form holds, whichever arrives first", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  const rel = (tag: string, over: Partial<UpdateRelease> = {}): UpdateRelease => ({ tag, sha: "c".repeat(40), date: null, newest: false, running: false, older: false, withdrawn: null, notesUrl: null, ...over });
  const tags = (rows: { tag: string }[]) => rows.map((r) => r.tag);
  // Saved settings hold v0.18.2 before any list is read: the box names it instead of drawing blank.
  assert.deepEqual(releaseChoices(null, "v0.18.2", now), [{ tag: "v0.18.2", label: "v0.18.2", disabled: false }]);
  assert.deepEqual(releaseChoices(undefined, "", now), [], "nothing held, nothing listed: the placeholder alone");
  // The list arrives and has it: the list's own row, never a second one.
  const list = [rel("v0.19.0", { newest: true }), rel("v0.18.3", { withdrawn: { why: "x", at: "" } }), rel("v0.18.2")];
  assert.deepEqual(tags(releaseChoices(list, "v0.18.2", now)), ["v0.19.0", "v0.18.3", "v0.18.2"]);
  assert.equal(releaseChoices(list, "v0.18.2", now)[1]!.disabled, true, "a withdrawn release can't be chosen");
  // A list without it (older than a save from another tab): the held tag keeps a row, so the box never shows v0.19.0 instead.
  assert.deepEqual(tags(releaseChoices(list.slice(0, 2), "v0.18.2", now)), ["v0.19.0", "v0.18.3", "v0.18.2"]);
});
