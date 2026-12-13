// Run: npx tsx --test src/lib/new-session.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError } from "./api";
import { createThenArchive, dropArchived, NEW_SCRATCH_WHERE, newFromScratch, folderProjectHint, hostByHand, hostChoices, hostForTab, thisHostSessions, folderStart, folderStartedToast, hiddenRecentNote, MAX_RECENT, NEW_SESSION_TABS, newSessionCwd, offersCwd, PROJECT_TAB_START, projectAt, projectChoices, recentFolders, recentRemoteFolders, startInProject, tabsForHost, whereForHost } from "./new-session";
import type { ProjectSummary } from "../../shared/projects";

test("newSessionCwd prefers the chat's own folder", () => {
  assert.equal(newSessionCwd({ cwd: "/a" }, [{ cwd: "/b", lastActiveAt: "2026-01-02T00:00:00Z" }]), "/a");
});

test("newSessionCwd on a project's page: the project's root, after the open session's folder, before the latest session's", () => {
  const sessions = [{ cwd: "/latest", lastActiveAt: "2026-01-02T00:00:00Z" }];
  assert.equal(newSessionCwd(undefined, sessions, undefined, "/src/acme"), "/src/acme");
  assert.equal(newSessionCwd({ cwd: "/a" }, sessions, undefined, "/src/acme"), "/a");
  // A hidden root is skipped as any hidden prefill is.
  assert.equal(newSessionCwd(undefined, sessions, (cwd) => !cwd.includes("/."), "/src/.hidden"), "/latest");
  assert.equal(newSessionCwd(undefined, sessions, undefined, null), "/latest");
});

test("newSessionCwd falls back to the most recently active session, then to nothing", () => {
  const sessions = [
    { cwd: "/old", lastActiveAt: "2026-01-01T00:00:00Z" },
    { cwd: "/new", lastActiveAt: "2026-01-03T00:00:00Z" },
    { cwd: "/mid", lastActiveAt: "2026-01-02T00:00:00Z" },
  ];
  assert.equal(newSessionCwd(undefined, sessions), "/new");
  assert.equal(newSessionCwd({ cwd: "" }, sessions), "/new");
  assert.equal(newSessionCwd(null, []), null);
  assert.equal(newSessionCwd(null, [{ cwd: "", lastActiveAt: "2026-01-01T00:00:00Z" }]), null);
});

test("the Overseer's folder is never a new session's folder: not from its page, not as the latest (E2E F5)", () => {
  const sessions = [
    { cwd: "/state/overseer", lastActiveAt: "2026-01-09T00:00:00Z", overseer: true as const },
    { cwd: "/work", lastActiveAt: "2026-01-02T00:00:00Z" },
  ];
  assert.equal(newSessionCwd({ cwd: "/state/overseer", overseer: true }, sessions), "/work");
  assert.equal(newSessionCwd(null, sessions), "/work");
  assert.equal(newSessionCwd(null, [sessions[0]!]), null);
});

const WORKTREE = "/home/u/webapps/.worktrees/sova-x";
const OFF = (cwd: string) => offersCwd(cwd, false);

/** A remote session's local cwd is a placeholder; the path ON the target is what matters. */
const PLACEHOLDER = "/home/u/.pi/agent/sova/targets/acme/home/deploy/.cache";
const PLACEHOLDER_VISIBLE = "/home/u/.pi/agent/sova/targets/acme/home/deploy/site";

test("a hidden folder is offered only while Show hidden folders is on", () => {
  assert.equal(offersCwd(WORKTREE, false), false);
  assert.equal(offersCwd(WORKTREE, true), true);
  assert.equal(offersCwd("/home/u/webapps/sova", false), true);
});

test("a remote folder is judged by its path on the target, never by the hidden placeholder", () => {
  assert.equal(offersCwd(PLACEHOLDER_VISIBLE, false), true);
  assert.equal(offersCwd(PLACEHOLDER, false), false);
});

test("a hidden prefill is passed over for the newest visible session's folder", () => {
  const sessions = [
    { cwd: WORKTREE, lastActiveAt: "2026-01-03T00:00:00Z" },
    { cwd: "/home/u/webapps/sova", lastActiveAt: "2026-01-02T00:00:00Z" },
  ];
  assert.equal(newSessionCwd({ cwd: WORKTREE }, sessions, OFF), "/home/u/webapps/sova");
  assert.equal(newSessionCwd(null, sessions, OFF), "/home/u/webapps/sova");
  assert.equal(newSessionCwd({ cwd: WORKTREE }, sessions, () => true), WORKTREE, "with the toggle on it is kept");
});

test("nothing visible to prefill leaves the field empty", () => {
  const sessions = [{ cwd: WORKTREE, lastActiveAt: "2026-01-03T00:00:00Z" }];
  assert.equal(newSessionCwd(null, sessions, OFF), null);
  assert.equal(newSessionCwd({ cwd: WORKTREE, overseer: true }, sessions, OFF), null);
});

test("recent folders: remote placeholders out, hidden out while off, newest first, capped", () => {
  const cwds = [WORKTREE, "/home/u/webapps/sova", PLACEHOLDER_VISIBLE, "/home/u/webapps/other"];
  assert.deepEqual(recentFolders(cwds, false), ["/home/u/webapps/sova", "/home/u/webapps/other"]);
  assert.deepEqual(recentFolders(cwds, true), [WORKTREE, "/home/u/webapps/sova", "/home/u/webapps/other"]);
  const many = Array.from({ length: MAX_RECENT + 5 }, (_, i) => `/home/u/p${i}`);
  assert.equal(recentFolders(many, false).length, MAX_RECENT);
  assert.equal(recentFolders(many, false)[0], "/home/u/p0", "the order given is kept, no re-sorting");
});

test("recent remote folders: judged by the remote path, up to the same cap", () => {
  const cwds = [PLACEHOLDER_VISIBLE, PLACEHOLDER, "/home/u/webapps/sova"];
  assert.deepEqual(recentRemoteFolders(cwds, false), [{ target: "acme", remoteCwd: "/home/deploy/site" }]);
  assert.deepEqual(
    recentRemoteFolders(cwds, true).map((p) => p.remoteCwd),
    ["/home/deploy/site", "/home/deploy/.cache"],
  );
});

test("the caption counts what was dropped, and reads right for one", () => {
  assert.equal(hiddenRecentNote(1), "1 hidden folder is not listed.");
  assert.equal(hiddenRecentNote(3), "3 hidden folders are not listed.");
});

test("createThenArchive creates first, then archives the source", async () => {  const calls: string[] = [];
  const out = await createThenArchive("/w", "/s.jsonl", {
    create: async (cwd) => (calls.push(`create ${cwd}`), { path: "/n.jsonl" }),
    archive: async (path) => calls.push(`archive ${path}`),
  });
  assert.deepEqual(calls, ["create /w", "archive /s.jsonl"]);
  assert.deepEqual(out, { ok: true, session: { path: "/n.jsonl" }, archiveError: null });
});

test("createThenArchive leaves the source alone when creating fails", async () => {
  let archived = false;
  const out = await createThenArchive("/w", "/s.jsonl", {
    create: async () => {
      throw new Error("That folder doesn't exist.");
    },
    archive: async () => (archived = true),
  });
  assert.equal(archived, false);
  assert.deepEqual(out, { ok: false, error: "That folder doesn't exist." });
});

test("createThenArchive keeps the new session when archiving fails", async () => {
  const out = await createThenArchive("/w", "/s.jsonl", {
    create: async () => "new",
    archive: async () => {
      throw new Error("Not found.");
    },
  });
  assert.deepEqual(out, { ok: true, session: "new", archiveError: "Not found." });
});

test("createThenArchive archives nothing for a source the caller keeps", async () => {
  let archived = false;
  const out = await createThenArchive("/w", null, {
    create: async () => "new",
    archive: async () => (archived = true),
  });
  assert.equal(archived, false);
  assert.deepEqual(out, { ok: true, session: "new", archiveError: null });
});

test("dropArchived prunes the archived session from the created rows", () => {
  const created = new Map([["/a.jsonl", { path: "/a.jsonl" }], ["/b.jsonl", { path: "/b.jsonl" }]]);
  assert.equal(dropArchived(created, "/a.jsonl", true), true);
  assert.deepEqual([...created.keys()], ["/b.jsonl"]);
});

test("dropArchived leaves an unarchived session, and a path it never created, alone", () => {
  const created = new Map([["/b.jsonl", { path: "/b.jsonl" }]]);
  assert.equal(dropArchived(created, "/b.jsonl", false), false);
  assert.equal(dropArchived(created, "/gone.jsonl", true), false);
  assert.deepEqual([...created.keys()], ["/b.jsonl"]);
});

// ---- the Project tab ---------------------------------------------------------------------------------------

const proj = (id: string, name: string, root: string, extra: Partial<ProjectSummary> = {}): ProjectSummary => ({
  id,
  name,
  root,
  origin: "folder",
  createdAt: "2026-10-01T00:00:00Z",
  space: { kind: "standalone" },
  ...extra,
});

test("the Project tab lists every project that isn't archived, by name, each with its organization or Standalone", () => {
  const rows = projectChoices([
    proj("prj_b", "billing", "/w/billing", { space: { kind: "org", orgId: "o1", orgName: "Acme Corp" } }),
    proj("prj_old", "Archive me", "/w/old", { archived: { at: "2026-10-02T00:00:00Z" } }),
    proj("prj_a", "Atlas", "/w/atlas"),
    proj("prj_c", "cobalt", "/w/cobalt", { space: { kind: "org", orgId: "o2", orgName: "Beta" } }),
  ]);
  assert.deepEqual(
    rows.map((r) => [r.id, r.name, r.place]),
    [
      ["prj_a", "Atlas", "Standalone"],
      ["prj_b", "billing", "Acme Corp"],
      ["prj_c", "cobalt", "Beta"],
    ],
    "case-insensitive by name, the archived one left out",
  );
});

test("the open session's folder preselects the project it is in: its root or inside it, the deepest root winning", () => {
  const rows = projectChoices([proj("prj_w", "web", "/w/web"), proj("prj_api", "api", "/w/web/api"), proj("prj_x", "x", "/w/web-x")]);
  assert.equal(projectAt(rows, "/w/web"), "prj_w");
  assert.equal(projectAt(rows, "/w/web/src"), "prj_w");
  assert.equal(projectAt(rows, "/w/web/api/routes"), "prj_api", "the deepest root wins");
  assert.equal(projectAt(rows, "/w/web-x/a"), "prj_x", "a sibling sharing a prefix is not inside /w/web");
  assert.equal(projectAt(rows, "/w"), null);
  assert.equal(projectAt(rows, ""), null);
  assert.equal(projectAt(projectChoices([proj("prj_r", "r", "/w/r/")]), "/w/r/a"), "prj_r", "a root's trailing slash");
});

test("tabs: Project, This Computer, Remote in that order; Project only on the host serving the page", () => {
  assert.deepEqual(
    NEW_SESSION_TABS.map((t) => [t.id, t.label, t.icon]),
    [
      ["project", "Project", "branch"],
      ["local", "This Computer", "folder"],
      ["remote", "Remote", "terminal"],
    ],
  );
  assert.deepEqual(tabsForHost(null).map((t) => t.id), ["project", "local", "remote"]);
  assert.deepEqual(tabsForHost("peer-1").map((t) => t.id), ["local", "remote"]);
  assert.equal(whereForHost("project", "peer-1"), "local", "choosing another host while on Project moves to This Computer");
  assert.equal(whereForHost("remote", "peer-1"), "remote");
  assert.equal(whereForHost("project", null), "project");
});

test("an extension's tab stands after Sova's own on every Host, and choosing a Host keeps it selected", () => {
  const ext = [
    { id: "ext:acme" as const, label: "Office Box", icon: "building" },
    { id: "ext:zed" as const, label: "Zed", icon: "sliders" },
  ];
  for (const host of [null, "peer-1"]) {
    const ids = tabsForHost(host, ext).map((t) => t.id);
    assert.deepEqual(ids.slice(-2), ["ext:acme", "ext:zed"], "extension tabs last, in the order given");
    assert.ok(tabsForHost(host, ext).filter((t) => t.ext).every((t) => t.id.startsWith("ext:")), "only extension tabs are marked ext");
    for (const t of ext) assert.equal(whereForHost(t.id, host, ext), t.id, `${t.id} stays selected on ${host ?? "this host"}`);
  }
  assert.equal(whereForHost("ext:gone", "peer-1", ext), "local", "a tab no extension offers this time falls back to This Computer");
  assert.deepEqual(tabsForHost(null).map((t) => t.id), ["project", "local", "remote"], "no extension tabs: the strip is exactly today's");
});

test("the Project tab posts exactly {worktree: \"later\"}: nothing that names, picks a model or prompts", () => {
  assert.deepEqual({ ...PROJECT_TAB_START }, { worktree: "later" });
});

test("once the Project tab's start has answered, an unreadable summary never reaches the error path: the session opens by its path", async () => {
  let starts = 0;
  const created: unknown[] = [];
  const opened: string[] = [];
  const toasts: string[] = [];
  let error: unknown = null;
  const path = "/home/u/.pi/agent/sessions/--w--/2026-10-08T00-00-00-000Z_abc.jsonl";
  await startInProject(
    "prj_a",
    {
      start: async (_pid, input) => {
        starts++;
        assert.deepEqual(input, { worktree: "later" });
        return { path, sessionId: "abc" };
      },
      summary: async () => {
        throw new ApiError("Not found", 404);
      },
    },
    { toast: (t) => toasts.push(t), created: (s) => created.push(s), open: (h) => opened.push(h) },
  ).catch((e) => (error = e));
  assert.equal(error, null, "nothing for the dialog's field error or banner");
  assert.equal(starts, 1);
  assert.deepEqual(created, []);
  assert.deepEqual(opened, [`#/s/${encodeURIComponent(path)}`]);
  assert.deepEqual(toasts, ["Coding session started in the project root."]);
});

test("the Project tab's start: a summary hands the session over; a refused start is the caller's to show, with nothing opened", async () => {
  const created: unknown[] = [];
  const opened: string[] = [];
  const toasts: string[] = [];
  await startInProject("prj_a", { start: async () => ({ path: "/p.jsonl", sessionId: "s1", modeNotSet: "Started, but its mode could not be set." }), summary: async (id) => ({ id }) }, { toast: (t) => toasts.push(t), created: (s) => created.push(s), open: (h) => opened.push(h) });
  assert.deepEqual([created, opened, toasts], [[{ id: "s1" }], [], ["Started, but its mode could not be set."]]);
  const refused = new ApiError("demo is archived.", 409);
  await assert.rejects(startInProject("prj_a", { start: async () => { throw refused; }, summary: async () => ({}) }, { toast: (t) => toasts.push(t), created: (s) => created.push(s), open: (h) => opened.push(h) }), (e) => e === refused);
  assert.deepEqual([created.length, opened.length, toasts.length], [1, 0, 1]);
});

test("the folder tab: a folder in a project starts that project's coding session there; any other folder, or another Host, a plain session", () => {
  const rows = projectChoices([
    proj("prj_w", "web", "/w/web"),
    proj("prj_api", "api", "/w/web/api"),
    proj("prj_x", "x", "/w/web-x"),
    proj("prj_o", "site", "/w/site", { space: { kind: "org", orgId: "o1", orgName: "Acme Corp" } }),
    proj("prj_old", "old", "/w/old", { archived: { at: "2026-10-02T00:00:00Z" } }),
  ]);
  const at = (cwd: string, host: string | null = null) => {
    const r = folderStart(rows, cwd, host);
    return r.kind === "project" ? [r.project.id, r.cwd] : ["plain", r.cwd];
  };
  assert.deepEqual(at("/w/web"), ["prj_w", "/w/web"]);
  assert.deepEqual(at("/w/web/server"), ["prj_w", "/w/web/server"], "the subfolder is kept");
  assert.deepEqual(at("/w/web/api/routes"), ["prj_api", "/w/web/api/routes"], "the deepest root wins");
  assert.deepEqual(at("/w/.worktrees/web-feat/src"), ["prj_w", "/w/.worktrees/web-feat/src"], "a worktree as Sova names it");
  assert.deepEqual(at("/w/.worktrees/web-x-feat"), ["prj_x", "/w/.worktrees/web-x-feat"], "the longest worktree prefix wins");
  assert.deepEqual(at("/w/site/app"), ["prj_o", "/w/site/app"], "a project an organization places too");
  assert.deepEqual(at("/w/old/a"), ["plain", "/w/old/a"], "an archived project is not offered");
  assert.deepEqual(at("/w"), ["plain", "/w"], "a folder above the root");
  assert.deepEqual(at("/w/web-y"), ["plain", "/w/web-y"], "a sibling sharing a prefix");
  assert.deepEqual(at("/w/.worktrees/web-"), ["plain", "/w/.worktrees/web-"]);
  assert.deepEqual(at("/w/web/server", "laptop"), ["plain", "/w/web/server"], "projects are this host's: another Host starts a plain session");
  assert.equal(folderProjectHint("web"), "This folder is in web: the session starts as one of its coding sessions.");
});

test("the folder tab's project start posts the folder with the Project tab's start, and says where it started", async () => {
  const toasts: string[] = [];
  const inputs: unknown[] = [];
  const ui = { toast: (t: string) => toasts.push(t), created: () => {}, open: () => {} };
  const api = { start: async (_pid: string, input: unknown) => (inputs.push(input), { path: "/p.jsonl", sessionId: "s1" }), summary: async () => ({}) };
  await startInProject("prj_w", api, ui, { cwd: "/w/web/server", started: folderStartedToast("web", "~/web/server", false) });
  await startInProject("prj_w", api, ui, { cwd: "/w/web", started: folderStartedToast("web", "~/web", true) });
  assert.deepEqual(inputs, [{ worktree: "later", cwd: "/w/web/server" }, { worktree: "later", cwd: "/w/web" }]);
  assert.deepEqual(toasts, ["Coding session of web started in ~/web/server.", "Coding session started in the project root."]);
});

test("an extension's tab takes the Host and a built-in tab gives back the one it replaced, unless picked by hand", () => {
  const held = { ext: true, host: "office" };
  const free = { ext: true, host: null };
  const builtIn = { ext: false, host: null };
  // This computer → Office Box (holds office) → This Computer's tab: back on this computer.
  let s = hostForTab({ host: null, hold: null }, held);
  assert.deepEqual(s, { host: "office", hold: { before: null } });
  assert.deepEqual(hostForTab(s, builtIn), { host: null, hold: null });
  // From a peer the person had chosen: back to that peer.
  assert.deepEqual(hostForTab(hostForTab({ host: "peer-b", hold: null }, held), builtIn), { host: "peer-b", hold: null });
  // Through another extension tab that names no host, the Host to give back is kept.
  s = hostForTab(hostForTab({ host: null, hold: null }, held), free);
  assert.deepEqual(s, { host: "office", hold: { before: null } });
  assert.deepEqual(hostForTab(s, builtIn).host, null);
  // A second holding tab never overwrites what to give back.
  assert.deepEqual(hostForTab(s, { ext: true, host: "other" }).hold, { before: null });
  // A Host picked by hand meanwhile stays: nothing is given back over it.
  s = hostByHand("peer-b");
  assert.deepEqual(hostForTab(s, builtIn), { host: "peer-b", hold: null });
  // No hold: a built-in tab changes nothing.
  assert.deepEqual(hostForTab({ host: "peer-b", hold: null }, builtIn), { host: "peer-b", hold: null });
  // A tab naming this computer's own id holds the Host at this computer, like any other named host (tabHolds: null).
  const self = { ext: true, host: null, holds: true };
  s = hostForTab({ host: "peer-b", hold: null }, self);
  assert.deepEqual(s, { host: null, hold: { before: "peer-b" } });
  assert.deepEqual(hostForTab(s, builtIn), { host: "peer-b", hold: null });
});

test("an extension's tab is the same strip entry on every Host, so its button (and its focus) survives a Host change", () => {
  const ext = [{ id: "ext:acme" as const, label: "Office Box", icon: "building" }];
  const here = tabsForHost(null, ext).find((t) => t.ext);
  assert.ok(here);
  assert.equal(tabsForHost("peer-1", ext).find((t) => t.ext), here);
  assert.equal(tabsForHost(null, ext).find((t) => t.ext), here);
});

test("each Host keeps its own folder and target: one Host's never shows on another", () => {
  const c = hostChoices(() => ({ cwd: "" }));
  assert.deepEqual(c.swap(null, { cwd: "/Users/me/app" }, "office"), { cwd: "" }, "a Host never chosen starts empty");
  assert.deepEqual(c.swap("office", { cwd: "/var/lib/sova-host/x" }, null), { cwd: "/Users/me/app" }, "back: this computer's own folder");
  assert.deepEqual(c.swap(null, { cwd: "/Users/me/app" }, "office"), { cwd: "/var/lib/sova-host/x" });
});

test("New Session prefills only from this host's sessions", () => {
  const peer = (p: string) => p.startsWith("/peer-home/");
  const local = { path: "/home/me/s1.jsonl", cwd: "/home/me/app" };
  const remote = { path: "/peer-home/s2.jsonl", cwd: "/var/lib/sova-host/x" };
  assert.deepEqual(thisHostSessions(remote, [remote, local], peer), { current: null, sessions: [local] }, "an open session on another host is no prefill");
  assert.deepEqual(thisHostSessions(local, [remote, local], peer), { current: local, sessions: [local] });
});

test("a scratch session's folder is never a new session's folder: not the open one's, not as the latest", () => {
  const at = (d: string) => `2026-01-0${d}T00:00:00Z`;
  const rows = [
    { cwd: "/state/scratch/a", scratch: true as const, lastActiveAt: at("3") },
    { cwd: "/w/app", lastActiveAt: at("2") },
  ];
  assert.equal(newSessionCwd({ cwd: "/state/scratch/a", scratch: true }, rows), "/w/app");
  assert.equal(newSessionCwd(null, rows), "/w/app");
  assert.equal(newSessionCwd({ cwd: "/state/scratch/a", scratch: true }, [rows[0]!]), null);
});

test('"/new" in a scratch session starts another scratch session and leaves the source alone; elsewhere it does nothing', async () => {
  const made: string[] = [];
  const said: string[] = [];
  let creates = 0;
  const api = { create: async () => `s${++creates}` };
  const ui = { adopt: (s: string) => void made.push(s), toast: (t: string) => void said.push(t) };
  assert.equal(await newFromScratch({ scratch: true }, api, ui), NEW_SCRATCH_WHERE);
  assert.deepEqual(made, ["s1"]);
  // Not a scratch session: nothing created, the folder start runs.
  assert.equal(await newFromScratch({}, api, ui), undefined);
  assert.equal(await newFromScratch(null, api, ui), undefined);
  assert.equal(creates, 1);
  // A failed start says so and starts nothing; there is no archive call to make at all.
  assert.equal(await newFromScratch({ scratch: true }, { create: async () => Promise.reject(new Error("Disk full.")) }, ui), null);
  assert.deepEqual(said, ["Couldn't start a new scratch session. Disk full."]);
});
