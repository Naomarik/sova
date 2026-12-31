import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionSummary } from "../../shared/protocol";
import { archivedGlance, COMPARED_FIELDS, EXEMPT_FIELDS, inOpenScope, reuseUnchanged, sameSummary } from "./summary-diff";
import { isMainThread, isOrdinarySession, sidebarRegion } from "./regions";

/** A summary with EVERY field set, so a change to any one of them is a real change. */
const full = (): Required<SessionSummary> => ({
  id: "01a0",
  path: "/s/a.jsonl",
  cwd: "/w",
  title: "Title",
  originalTitle: "first message",
  titleBy: "user",
  fixedName: "overseer",
  createdAt: "2026-09-20T00:00:00.000Z",
  lastActiveAt: "2026-09-20T00:01:00.000Z",
  model: "ollama-cloud/glm-5.3",
  outlineNow: "now",
  outlineGist: "gist",
  outlineAt: 1,
  outlineTopics: 2,
  context: { tokens: 10, window: 100 },
  live: { pid: 1, status: "idle", workers: { working: 0, total: 1 } },
  workers: { working: 0, total: 1 },
  workerSession: true,
  workerOf: { id: "p", path: "/s/p.jsonl", name: "spec writer" },
  busy: false,
  chat: { model: "zai/glm-5.3", thinking: "high", mode: "delegate", minorModes: ["align"], strict: false, applies: "now" },
  jobsRunning: 1,
  origin: "web",
  archived: false,
  scratch: true,
  compressed: true,
  moved: { to: "b", peer: "b", tid: "tr_x", at: "2026-01-01T00:00:00Z" },
  align: { openDocs: 2, openQuestions: 3, questionDocs: 1, lead: { id: "al_1", title: "Export" } },
  alignOpen: { alignments: 2, questions: 4 },
  differencesCard: { questions: 1, alignOn: true, noReplySince: true },
  groupId: "g",
  parent: "/s/p.jsonl",
  parentId: "p",
  target: "box",
  remoteCwd: "/r",
  draftPreview: "draft",
  hasDraft: true,
  overseer: true,
  baton: { holder: "Tony", state: "open" },
  projectOverseer: { projectId: "prj_a" },
  org: { orgId: "org_a", orgName: "Acme", projectId: "prj_a", projectName: "Site", kind: "overseer" },
  folderOrg: { orgId: "org_a", orgName: "Acme", projectId: "prj_a", projectName: "Site" },
  project: { projectId: "prj_a", projectName: "Site", kind: "overseer" },
  activity: { state: "idle", since: 5 },
  pendingDialogs: 1,
  seenAt: 10,
  unread: true,
  unreadReplies: 3,
  signals: { at: 11, turnId: "e1", provider: "jev", stuck: { score: 2, confidence: 0.9 }, kinds: ["looping"] },
  workerSignals: { stuck: 1 },
  turnError: { message: "overloaded" },
  tags: { topic: "feature" },
  labels: { "team-x": { owner: "kim" } },
  profile: { id: "reviewer", label: "Read-only reviewer", icon: "eye", source: "sova" },
  queueChat: { role: "reviewer" },
  checkChat: { extension: "boxes", title: "Boxes" },
  readiness: { trees: [{ path: "/w/t", branch: "feat/x", state: "ready", why: "checks passed" }], badge: "ready", branch: "feat/x", since: 12 },
  branches: [{ path: "/w/t", branch: "feat/x", status: "active", exists: true, queue: { state: "queued", commit: "abc", position: 1 }, mergeServed: true }],
});

/** A different value of the same shape, reaching inside objects. */
function changed(v: unknown): unknown {
  if (typeof v === "string") return `${v}!`;
  if (typeof v === "number") return v + 1;
  if (typeof v === "boolean") return !v;
  if (v && typeof v === "object") {
    const [k, inner] = Object.entries(v).at(-1)!;
    return { ...v, [k]: changed(inner) };
  }
  return "x";
}

test("every field is either compared or exempt with a reason, never neither", () => {
  const all = Object.keys(full()).sort();
  assert.deepEqual([...COMPARED_FIELDS, ...EXEMPT_FIELDS].sort(), all);
  assert.deepEqual(EXEMPT_FIELDS, ["seenAt"]);
});

test("a change to any compared field, however deep, is a different row", () => {
  for (const k of COMPARED_FIELDS) {
    const a = full();
    const b = { ...full(), [k]: changed(a[k]) } as SessionSummary;
    assert.equal(sameSummary(a, b), false, `a change to ${k} must reach the row`);
    const gone = { ...full() } as Partial<SessionSummary>;
    delete gone[k];
    assert.equal(sameSummary(a, gone as SessionSummary), false, `${k} going absent must reach the row`);
  }
  assert.equal(sameSummary(full(), full()), true);
});

test("the unread dot clears: a row whose unread went away gets a new object (E2E F3)", () => {
  const before = { ...full(), unread: true as const };
  const { unread: _, ...after } = before;
  const [kept] = reuseUnchanged([after as SessionSummary], [before]);
  assert.notEqual(kept, before);
  assert.equal(kept!.unread, undefined);
  const [same] = reuseUnchanged([{ ...before, seenAt: 99 }], [before]);
  assert.equal(same, before, "an exempt field alone keeps the old object");
});

test("a list where nothing changed comes back as the previous array itself, so nothing downstream re-runs", () => {
  const a = { ...full(), path: "/a.jsonl" };
  const b = { ...full(), path: "/b.jsonl" };
  const prev = [a, b];
  assert.equal(reuseUnchanged([{ ...a }, { ...b, seenAt: 7 }], prev), prev, "equal rows: the same array");
  const changed = reuseUnchanged([{ ...a }, { ...b, title: "renamed" }], prev);
  assert.notEqual(changed, prev, "one changed row: a new array");
  assert.equal(changed[0], a, "with the unchanged row's object kept");
  const moved = reuseUnchanged([{ ...b }, { ...a }], prev);
  assert.notEqual(moved, prev, "a reorder is a change");
  assert.deepEqual(moved, [b, a]);
  assert.notEqual(reuseUnchanged([{ ...a }], prev), prev, "a removed row is a change");
});

/** Every kind of row the first read must decide on: live or not, a worker's or not, archived or not, owned by an org, a
    project (coding, overseer) or only in a project's folder, the Overseer's own, in one of two folders. */
function everyKind(): SessionSummary[] {
  const out: SessionSummary[] = [];
  let i = 0;
  for (const live of [null, { pid: 1, status: "idle" }])
    for (const workerSession of [undefined, true as const])
      for (const archived of [false, true])
        for (const owner of ["none", "org", "coding", "overseer", "folder", "overseer-file"] as const)
          for (const cwd of ["/a", "/b"]) {
            const id = `k${i++}`;
            out.push({
              id, path: `/s/${id}.jsonl`, cwd, title: id, createdAt: "", lastActiveAt: "", model: null, live, busy: false, origin: "web", archived,
              ...(workerSession ? { workerSession } : {}),
              ...(owner === "org" ? { org: { id: "o", name: "O" } as never } : {}),
              ...(owner === "coding" || owner === "overseer" || owner === "folder" ? { project: { id: "p", name: "P", kind: owner } as never } : {}),
              ...(owner === "overseer-file" ? { overseer: true as const } : {}),
            });
          }
  return out;
}

test("the first read keeps every row a region draws outside the Archive, and holds back only workers' sessions and Archive rows", () => {
  for (const s of everyKind()) {
    const shown = isMainThread(s) && sidebarRegion(s) !== "archive";
    if (shown || s.live !== null) assert.ok(inOpenScope(s), `kept: ${JSON.stringify(s)}`);
    if (!inOpenScope(s)) assert.ok(s.workerSession === true || sidebarRegion(s) === "archive", `held back: ${JSON.stringify(s)}`);
  }
});

test("archivedGlance: the open rows' counts plus it are the whole list's, over any part of every kind of row", () => {
  const all = everyKind();
  // Several cuts of the list, so a folder sits on either side of the scope or on both.
  for (let step = 1; step <= 7; step++) {
    const list = all.filter((_, i) => i % step === 0);
    const g = archivedGlance(list);
    const open = list.filter(inOpenScope);
    const main = (rows: SessionSummary[]) => rows.filter(isMainThread);
    const folders = (rows: SessionSummary[]) => new Set(main(rows).map((s) => s.cwd)).size;
    assert.equal(main(open).length + g.main, main(list).length);
    assert.equal(folders(open) + g.folders, folders(list));
    assert.equal(g.archive, list.filter((s) => !inOpenScope(s) && isOrdinarySession(s)).length);
  }
  // Seen failing: counting every held-back folder (not only those no open main thread is in) double-counts /a and /b
  // at step 1, where both folders hold open and held-back main threads.
  assert.ok(archivedGlance(all).main > 0 && archivedGlance(all).folders === 0);
});
