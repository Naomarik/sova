import assert from "node:assert/strict";
import { test } from "node:test";
import type { AttentionItem, SessionSummary } from "../../shared/protocol";
import { sessionsGlance } from "./home-sessions";
import { yoursOf, type ListDeclaration } from "./list-place";

const session = (id: string, extra: Partial<SessionSummary> = {}): SessionSummary =>
  ({
    id,
    path: `/s/${id}.jsonl`,
    cwd: "/w/a",
    title: id,
    createdAt: "2026-01-01T00:00:00Z",
    lastActiveAt: "2026-01-01T00:00:00Z",
    model: null,
    live: null,
    busy: false,
    origin: "external",
    archived: false,
    ...extra,
  }) as SessionSummary;

const act = (id: string, since: number): AttentionItem => ({ id: `i-${id}`, path: `/s/${id}.jsonl`, title: id, where: "~/w", tier: "act", kind: "baton-needs-you", since, href: `#/s/${id}` }) as AttentionItem;

const list = [
  session("a", { cwd: "/w/b", lastActiveAt: "2026-01-03T00:00:00Z", origin: "web" }),
  session("b", { live: { pid: 1, status: "idle" } as SessionSummary["live"], activity: { state: "working" } }),
  session("c", { origin: "web", busy: true, lastActiveAt: "2026-01-02T00:00:00Z" }),
  session("d", { archived: true, lastActiveAt: "2026-01-09T00:00:00Z" }),
  session("w", { workerSession: true, lastActiveAt: "2026-01-10T00:00:00Z" }),
  session("o", { overseer: true }),
];

test("counts main threads only; live is every open session; working is a working record or a busy web run", () => {
  const g = sessionsGlance(list, undefined, "badge");
  assert.equal(g.total, 4, "no worker, no overseer; archived counts");
  assert.equal(g.folders, 2);
  assert.equal(g.live, 3, "a (web), b (terminal), c (web); d is archived");
  assert.equal(g.working, 2, "b working, c busy");
  assert.equal(g.last?.id, "a", "newest not archived, not a worker");
  assert.equal(g.needsYou, 0);
});

test("needs you: the region's rows, first two newest first; none while proactivity is Off or unknown", () => {
  const digest = { items: [act("a", 1), act("b", 3), act("c", 2), act("w", 9)] };
  const g = sessionsGlance(list, digest, "badge");
  assert.equal(g.needsYou, 3, "the worker's item has no main-thread row");
  assert.deepEqual(g.needsYouFirst.map((s) => s.id), ["b", "c"]);
  assert.equal(sessionsGlance(list, digest, "off").needsYou, 0);
  assert.equal(sessionsGlance(list, digest, undefined).needsYouFirst.length, 0);
});

test("needs you with a list declaration that asks for Mine / Team: only the sessions `yours` passes, as the pane's Needs you", () => {
  const digest = { items: [act("a", 1), act("b", 3), act("c", 2)] };
  const g = sessionsGlance(list, digest, "badge", null, (s) => s.id !== "b");
  assert.equal(g.needsYou, 2, "b is someone else's");
  assert.deepEqual(g.needsYouFirst.map((s) => s.id), ["c", "a"]);
  assert.equal(g.total, 4, "the other counts are the whole list's still");
  assert.equal(sessionsGlance(list, digest, "badge", null, undefined).needsYou, 3, "no filter: every session");
});

test("needs you by the declaration itself: `self` alone counts every session, `mineTeam` only yours", () => {
  const digest = { items: [act("a", 1), act("b", 3)] };
  const person = (id: string, callers: string[]) => ({ id, name: id, initials: "XX", callers });
  const decl = { extension: "c", extensionTitle: "C", ownerExt: "c", ownerKey: "owner", people: [person("kim", ["operator"]), person("lee", [])], self: "kim" };
  const rows = list.map((s) => (s.id === "b" ? { ...s, labels: { c: { owner: "lee" } } } : s));
  const ids = (d: ListDeclaration) => sessionsGlance(rows, digest, "badge", null, yoursOf(d, rows)).needsYouFirst.map((s) => s.id);
  assert.deepEqual(ids(decl), ["b", "a"]);
  assert.deepEqual(ids({ ...decl, mineTeam: true }), ["a"]);
});

test("an empty list", () => {
  assert.deepEqual(sessionsGlance([], undefined, "badge"), { total: 0, folders: 0, live: 0, working: 0, needsYou: 0, needsYouFirst: [], last: null });
});

test("org sessions: counted in the total, never live, Last active or Needs you", () => {
  const org = { orgId: "o", orgName: "O", kind: "gathering" } as SessionSummary["org"];
  const withOrg = [...list, session("g", { org, origin: "web", lastActiveAt: "2026-02-01T00:00:00Z" })];
  const g = sessionsGlance(withOrg, { items: [act("g", 99), act("a", 1)] }, "badge");
  assert.equal(g.total, 5, "the org row is still a session");
  assert.equal(g.live, 3, "a web org session is not live");
  assert.equal(g.last?.id, "a", "the newest org row is not Last active");
  assert.equal(g.needsYou, 1, "the global Needs you leaves the org row to its region");
  assert.deepEqual(g.needsYouFirst.map((s) => s.id), ["a"]);
});

test("Last active is a profile session when it moved last, like any other", () => {
  const profile = { id: "reviewer", label: "Reviewer", icon: "eye" } as SessionSummary["profile"];
  const withProfile = [...list, session("p", { profile, origin: "web", lastActiveAt: "2026-02-01T00:00:00Z" })];
  assert.equal(sessionsGlance(list, undefined, "badge").last?.id, "a");
  assert.equal(sessionsGlance(withProfile, undefined, "badge").last?.id, "p");
});

test("a session in a project's folder: live (though Folders leaves it to its project), Last active and Needs you count it, a build does not", () => {
  const folder = { projectId: "p", projectName: "P", kind: "folder" } as SessionSummary["project"];
  const coding = { projectId: "p", projectName: "P", kind: "coding" } as SessionSummary["project"];
  const rows = [
    ...list,
    session("f", { project: folder, live: { pid: 2, status: "idle" } as SessionSummary["live"], lastActiveAt: "2026-02-01T00:00:00Z" }),
    session("k", { project: coding, origin: "web", lastActiveAt: "2026-03-01T00:00:00Z" }),
  ];
  const g = sessionsGlance(rows, { items: [act("f", 50), act("k", 60), act("a", 1)] }, "badge");
  assert.equal(g.live, 4, "the live folder session counts as live (with a, b and c); the web build does not");
  assert.equal(g.last?.id, "f");
  assert.equal(g.needsYou, 2, "the waiting folder session is in Needs you; the build waits in its region");
  assert.deepEqual(g.needsYouFirst.map((s) => s.id), ["f", "a"]);
});

test("Last active is Recent's first row: the operator's own build counts, live still does not", () => {
  const mine = { projectId: "p", projectName: "P", kind: "coding", operator: true } as SessionSummary["project"];
  const g = sessionsGlance([...list, session("k", { project: mine, origin: "web", lastActiveAt: "2026-03-01T00:00:00Z" })], undefined, "badge");
  assert.equal(g.last?.id, "k");
  assert.equal(g.live, 3, "a, b and c: the build lives in its project's block");
});

test("a list of the open scope plus what the server says it left out counts exactly what the whole list counts", async () => {
  const { archivedGlance, inOpenScope } = await import("./summary-diff");
  const whole = [
    ...list,
    session("arch-new-folder", { archived: true, origin: "web", cwd: "/w/only-archived" }),
    session("arch-same-folder", { archived: true, origin: "web", cwd: "/w/b" }),
    session("arch-two-in-one", { archived: true, cwd: "/w/old" }),
    session("arch-two-in-one-b", { archived: true, cwd: "/w/old" }),
    session("worker-ended", { workerSession: true, cwd: "/w/worker-only" }),
    session("org-archived", { archived: true, org: { orgId: "o1" } as SessionSummary["org"], cwd: "/w/org" }),
    session("live-archived", { archived: true, live: { pid: 2, status: "idle" } as SessionSummary["live"], cwd: "/w/live" }),
  ];
  const g = archivedGlance(whole);
  const open = whole.filter(inOpenScope);
  assert.ok(open.length < whole.length);
  const a = sessionsGlance(whole, undefined, undefined);
  const b = sessionsGlance(open, undefined, undefined, [g.main, g.folders]);
  assert.equal(b.total, a.total);
  assert.equal(b.folders, a.folders);
  assert.equal(b.live, a.live);
});

test("a scratch session's folder is Sova's own, never one of your folders: counted as a session, never as a folder", () => {
  const g = sessionsGlance([session("s", { cwd: "/state/scratch/x", scratch: true, origin: "web" }), session("t", { cwd: "/state/scratch/y", scratch: true, origin: "web" }), session("p", { cwd: "/w/app", origin: "web" })], undefined, "badge");
  assert.equal(g.total, 3);
  assert.equal(g.folders, 1);
  assert.equal(g.live, 3);
});
