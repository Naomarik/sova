// Run: bun test server/project-mode-menu.test.ts (or pnpm test)
// The mode menu's project rows and the turn-on check (server/project-mode-menu.ts), on hand-built listings.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProjectModeListing, ProjectModeSnapshot } from "../shared/project-modes";
import { approvalNeededText, checkProjectSwitch, listingFor, parseApprovals, parseProjectModes, projectModesInfo } from "./project-mode-menu";
import { mergeModeListings } from "./modes/personal";
import { defaultPatchOf, parseModePatch, parseModeRequest, pinEntryFor } from "./mode-state";

const H = (c: string) => c.repeat(64);
const snap = (id: string, over: Partial<ProjectModeSnapshot> = {}): ProjectModeSnapshot => ({
  v: 1,
  id,
  dir: `/repo/.sova/minor-modes/${id}`,
  description: `${id} words`,
  workers: false,
  tools: [],
  text: `# Project minor mode: ${id}`,
  sha: H("1"),
  toolsHash: "",
  ...over,
});
const tool = { name: "status", description: "Shows it", params: { type: "object", properties: {} }, command: ["./status.sh", "--x"], timeoutS: 60 };
const listing = (modes: ProjectModeSnapshot[], problems: ProjectModeListing["problems"] = []): ProjectModeListing => ({ root: "/repo", name: "repo", modes, problems });
const never = () => false;
/** A switch's check without the versions it was for, which a test of their own covers. */
const switchOf = (...args: Parameters<typeof checkProjectSwitch>) => {
  const { offered: _, ...rest } = checkProjectSwitch(...args) as { offered?: unknown };
  return rest;
};

test("rows: every mode offered, off, with its command line and the hash an approval approves", () => {
  const l = listing([snap("plain"), snap("rel", { tools: [tool], toolsHash: H("a") })], [{ id: "Bad_Name", kind: "bad-id", path: "/repo/.sova/minor-modes/Bad_Name", error: "not a mode name" }]);
  const info = projectModesInfo(l, [], new Map(), never);
  assert.equal("projectModes" in info, false, "nothing on: absent, not empty");
  assert.deepEqual(info.project, { root: "/repo", name: "repo" });
  assert.deepEqual(info.projectMinors, [
    { id: "plain", description: "plain words", workers: false, tools: [], dir: "/repo/.sova/minor-modes/plain" },
    { id: "rel", description: "rel words", workers: false, tools: [{ name: "status", description: "Shows it", command: ["./status.sh", "--x"] }], dir: "/repo/.sova/minor-modes/rel", needsApproval: true, toolsHash: H("a") },
    { id: "Bad_Name", description: "", workers: false, tools: [], dir: "/repo/.sova/minor-modes/Bad_Name", problem: "/repo/.sova/minor-modes/Bad_Name: not a mode name" },
  ]);
  const approved = projectModesInfo(l, [], new Map(), (root, id, hash) => root === "/repo" && id === "rel" && hash === H("a"));
  assert.equal(approved.projectMinors?.find((m) => m.id === "rel")?.needsApproval, undefined, "approved: no ask");
});

test("rows: an on mode shows the copy it runs; changed when the files differ; removed when gone", () => {
  const kept = snap("a", { description: "old words", sha: H("1") });
  const gone = snap("gone", { sha: H("2") });
  const now = listing([snap("a", { description: "new words", sha: H("3") }), snap("same", { sha: H("4") })]);
  const info = projectModesInfo(now, [{ id: "a", sha: H("1") }, { id: "same", sha: H("4") }, { id: "gone", sha: H("2") }], new Map([[H("1"), kept], [H("2"), gone], [H("4"), snap("same", { sha: H("4") })]]), never);
  assert.deepEqual(info.projectModes, ["a", "same", "gone"]);
  const row = (id: string) => info.projectMinors!.find((m) => m.id === id)!;
  assert.equal(row("a").description, "old words", "what the chat runs, not the files");
  assert.equal(row("a").changed, true);
  assert.equal(row("same").changed, undefined);
  assert.equal(row("gone").removed, true);
  assert.equal(row("gone").description, "gone words");
});

test("rows: no rows and nothing on is nothing at all", () => {
  assert.deepEqual(projectModesInfo({ root: null, name: "", modes: [], problems: [] }, [], new Map(), never), {});
  assert.deepEqual(projectModesInfo({ root: "/repo", name: "repo", modes: [], problems: [] }, [], new Map(), never), {}, "a checkout with no modes: the frame it always sent");
});

test("turn-on: unknown and broken refuse; tools need approval unless approved now, or by the Overseer", () => {
  const l = listing([snap("plain"), snap("rel", { tools: [tool], toolsHash: H("a") })], [{ id: "broken", kind: "parse", path: "/repo/.sova/minor-modes/broken/MODE.md", error: "no description" }]);
  assert.match((checkProjectSwitch(l, [], ["nope"], [], false, never) as { error: string }).error, /No project mode "nope"/);
  assert.match((checkProjectSwitch(l, [], ["broken"], [], false, never) as { error: string }).error, /no description/);
  assert.deepEqual(switchOf(l, [], ["plain"], [], false, never), { ok: true, ids: ["plain"], record: [] }, "no tools: no approval");
  const ask = checkProjectSwitch(l, [], ["plain", "rel"], [], false, never);
  assert.ok("needsApproval" in ask);
  assert.deepEqual(ask.needsApproval.map((m) => [m.id, m.toolsHash]), [["rel", H("a")]]);
  const stale = checkProjectSwitch(l, [], ["rel"], [{ id: "rel", hash: H("b") }], false, never);
  assert.ok("needsApproval" in stale, "a stale hash approves nothing");
  assert.equal(approvalNeededText(stale), "The tools of rel changed since you looked; check them again.");
  assert.equal(approvalNeededText(ask), "Approve the tools of rel to turn it on.");
  const kits = { needsApproval: ask.needsApproval.map((m) => ({ ...m, extension: { id: "kit", title: "The Kit" } })), stale: [] };
  assert.equal(approvalNeededText(kits), "Approve the tools of rel to turn it on. If other chats had rel on, this approval turns it on again there.");
  assert.deepEqual(switchOf(l, [], ["rel"], [{ id: "rel", hash: H("a") }], false, never), { ok: true, ids: ["rel"], record: [{ id: "rel", hash: H("a"), root: "/repo" }] });
  assert.deepEqual(switchOf(l, [], ["rel"], [], true, never), { ok: true, ids: ["rel"], record: [{ id: "rel", hash: H("a"), root: "/repo" }] }, "the Overseer's turn-on approves (q7)");
  assert.deepEqual(switchOf(l, [], ["rel"], [], false, () => true), { ok: true, ids: ["rel"], record: [] }, "already approved");
  assert.deepEqual(switchOf(l, ["gone"], [], [], false, never), { ok: true, ids: [], record: [] }, "off is always allowed, removed ones too");
  assert.deepEqual(switchOf(l, ["gone"], ["gone"], [], false, never), { ok: true, ids: ["gone"], record: [] }, "staying on is never re-checked");
});

test("turn-on: the check names the exact version it was for, and refuses a row whose id another mode has taken since", () => {
  const l = listing([snap("rel", { tools: [tool], toolsHash: H("a"), sha: H("9"), dir: "/kit/modes/rel" }), snap("on")]);
  const ok = checkProjectSwitch(l, ["on"], ["on", "rel"], [], false, () => true, [{ id: "rel", dir: "/kit/modes/rel" }]);
  assert.ok("ok" in ok);
  assert.deepEqual([...ok.offered], [["rel", H("9")]], "only what is turned on");
  assert.match((checkProjectSwitch(l, [], ["rel"], [], false, () => true, [{ id: "rel", dir: "/repo/.sova/minor-modes/rel" }]) as { error: string }).error, /another mode than the one the menu showed/);
  assert.deepEqual(parseModePatch({ projectModes: ["rel"], shown: [{ id: "rel", dir: "/a", more: 1 }] }), { projectModes: ["rel"], shown: [{ id: "rel", dir: "/a" }] });
  assert.ok("error" in parseModePatch({ projectModes: ["rel"], shown: [{ id: "rel" }] }));
  assert.ok("error" in parseModePatch({ shown: [] }));
});

test("body: projectModes and approve are checked; the closed minorModes list stays closed", () => {
  assert.deepEqual(parseProjectModes(["a", "a", "b-2"]), ["a", "b-2"]);
  assert.ok("error" in (parseProjectModes(["Bad"]) as object));
  assert.ok("error" in (parseApprovals([{ id: "a", hash: "x" }]) as object));
  assert.deepEqual(parseModePatch({ projectModes: ["rel"], approve: [{ id: "rel", hash: H("a") }] }), { projectModes: ["rel"], approve: [{ id: "rel", hash: H("a") }] });
  assert.ok("error" in parseModePatch({ approve: [] }), "approve alone means nothing");
  assert.ok("error" in parseModePatch({ minorModes: ["rel"] }), "a project id is never a minor mode");
  assert.equal((parseModePatch({ projectModes: ["x"], approvedBy: "overseer" }) as { approvedBy?: string }).approvedBy, undefined, "a body never approves as the Overseer");
  assert.ok("error" in parseModeRequest({ saveDefault: true, projectModes: [] }));
});

test("save as default never stores project modes; a pin keeps the chat's on set and never adds one", () => {
  const state = { mode: "normal" as const, strict: false, minorModes: ["spec" as const] };
  assert.deepEqual(Object.keys(defaultPatchOf({ ...state, projectModes: [{ id: "a", sha: H("1") }] } as never)).sort(), ["minorModes", "mode", "strict"]);
  const branch = [{ type: "custom", customType: "mode", data: { mode: "normal", active: { version: 1, mode: "normal", strict: false, minorModes: [], projectModes: [{ id: "a", sha: H("1") }] } } }];
  const pin = pinEntryFor(branch, state);
  assert.deepEqual(pin?.data.active.projectModes, [{ id: "a", sha: H("1") }]);
  assert.equal(pinEntryFor([], state)?.data.active.projectModes, undefined);
});

// ── Personal modes (§chat.mode-menu/personal-modes) ──────────────────────────
const HOME = "/home/u/.pi/agent/sova/minor-modes";
const mine = (id: string, over: Partial<ProjectModeSnapshot> = {}) => snap(id, { dir: `${HOME}/${id}`, ...over });
const merged = (project: ProjectModeListing, personal: ProjectModeSnapshot[]) =>
  mergeModeListings(project, { root: HOME, name: "", modes: personal, problems: [] });

test("personal rows: marked personal, yours replaces the project's id (one row, `replaces`), the project's own rows unmarked", () => {
  const l = merged(listing([snap("lint"), snap("rel", { description: "theirs" })]), [mine("rel", { description: "mine" }), mine("tidy")]);
  const info = projectModesInfo(l, [], new Map(), never);
  assert.deepEqual(
    info.projectMinors!.map((m) => [m.id, m.description, m.personal ?? false, m.replaces ?? false]),
    [
      ["lint", "lint words", false, false],
      ["rel", "mine", true, true],
      ["tidy", "tidy words", true, false],
    ],
  );
  assert.deepEqual(info.project, { root: "/repo", name: "repo" }, "the group label is still the project's");
});

test("personal approval: asked and recorded for your folder, not the chat's checkout, so one approval holds in every project", () => {
  const asked: string[] = [];
  const approvedIn = (root: string) => (r: string) => (asked.push(r), r === root);
  const l = merged(listing([snap("lint", { tools: [tool], toolsHash: H("c") })]), [mine("tidy", { tools: [tool], toolsHash: H("d") })]);
  // Approved for the personal folder: no approval asked, in any project.
  assert.deepEqual(switchOf(l, [], ["tidy"], [], false, approvedIn(HOME)), { ok: true, ids: ["tidy"], record: [] });
  const other = merged({ root: "/elsewhere", name: "elsewhere", modes: [], problems: [] }, [mine("tidy", { tools: [tool], toolsHash: H("d") })]);
  assert.deepEqual(switchOf(other, [], ["tidy"], [], false, approvedIn(HOME)), { ok: true, ids: ["tidy"], record: [] });
  // Approved now: recorded for the folder; a project mode's for the checkout.
  assert.deepEqual(switchOf(l, [], ["tidy", "lint"], [{ id: "tidy", hash: H("d") }, { id: "lint", hash: H("c") }], false, never), {
    ok: true,
    ids: ["tidy", "lint"],
    record: [
      { id: "tidy", hash: H("d"), root: HOME },
      { id: "lint", hash: H("c"), root: "/repo" },
    ],
  });
  // The menu asks the store with the same key.
  asked.length = 0;
  const rows = projectModesInfo(l, [], new Map(), approvedIn(HOME)).projectMinors!;
  assert.equal(rows.find((m) => m.id === "tidy")!.needsApproval, undefined);
  assert.equal(rows.find((m) => m.id === "lint")!.needsApproval, true);
  assert.deepEqual(asked.sort(), ["/repo", HOME].sort());
});

test("personal mode on but not offered now (removed, or the listing without yours): still marked personal by its copy's folder", () => {
  const before = process.env.SOVA_CHAT_STATE_ROOT;
  process.env.SOVA_CHAT_STATE_ROOT = "/home/u/.pi/agent/sova";
  try {
    const copy = mine("tidy", { sha: H("9") });
    const info = projectModesInfo(listing([]), [{ id: "tidy", sha: H("9") }], new Map([[H("9"), copy]]), never);
    assert.deepEqual(info.projectMinors!.map((m) => [m.id, m.removed, m.personal]), [["tidy", true, true]]);
    const theirs = projectModesInfo(listing([]), [{ id: "rel", sha: H("8") }], new Map([[H("8"), snap("rel", { sha: H("8") })]]), never);
    assert.equal(theirs.projectMinors![0]!.personal, undefined, "a project copy is never personal");
  } finally {
    if (before === undefined) delete process.env.SOVA_CHAT_STATE_ROOT;
    else process.env.SOVA_CHAT_STATE_ROOT = before;
  }
});

test("listingFor: never without a checkout", () => {
  assert.deepEqual(listingFor(undefined, false), { root: null, name: "", modes: [], problems: [] });
  assert.deepEqual(listingFor("/x", true), { root: null, name: "", modes: [], problems: [] }, "remote: none");
  const rel = listingFor("relative/dir", false);
  assert.equal(rel.root, null);
  assert.equal("personalIds" in rel, false, "no checkout: no personal merge");
});

test("yours are offered beside the project's in every chat with a checkout; one on whose folder is deleted shows removed", async () => {
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { discoverPersonalModes } = await import("./modes/personal");
  const base = mkdtempSync(join(tmpdir(), "personal-on-"));
  const before = process.env.SOVA_CHAT_STATE_ROOT;
  process.env.SOVA_CHAT_STATE_ROOT = join(base, "state");
  try {
    const repo = join(base, "repo");
    mkdirSync(join(repo, ".git"), { recursive: true });
    mkdirSync(join(repo, ".sova", "minor-modes", "lint"), { recursive: true });
    writeFileSync(join(repo, ".sova", "minor-modes", "lint", "MODE.md"), "---\ndescription: Lint\n---\nLint it.\n");
    const tidyDir = join(base, "state", "minor-modes", "tidy");
    mkdirSync(tidyDir, { recursive: true });
    writeFileSync(join(tidyDir, "MODE.md"), "---\ndescription: Tidy\n---\nTidy up.\n");
    const copy = discoverPersonalModes().modes[0]!;

    // Offered, in "Your modes".
    const listing = listingFor(repo, false);
    assert.deepEqual(projectModesInfo(listing, [], new Map(), never).projectMinors!.map((m) => [m.id, m.personal ?? false]), [["lint", false], ["tidy", true]]);

    // On from its copy, then its folder deleted: removed, as a project mode's would be, and it turns off.
    const on = [{ id: "tidy", sha: copy.sha }];
    rmSync(tidyDir, { recursive: true, force: true });
    const after = listingFor(repo, false);
    assert.equal(projectModesInfo(after, on, new Map([[copy.sha, copy]]), never).projectMinors!.find((m) => m.id === "tidy")!.removed, true);
    assert.deepEqual(switchOf(after, ["tidy"], [], [], false, never), { ok: true, ids: [], record: [] }, "turning it off is always allowed");
  } finally {
    if (before === undefined) delete process.env.SOVA_CHAT_STATE_ROOT;
    else process.env.SOVA_CHAT_STATE_ROOT = before;
    rmSync(base, { recursive: true, force: true });
  }
});
