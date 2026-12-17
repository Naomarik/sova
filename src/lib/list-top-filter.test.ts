// Run: pnpm test -- src/lib/list-top-filter.test.ts
// Which sessions the top of the list shows (src/lib/list-top-filter.ts): by a label's value, own or inherited; what "no label"
// means; that everything hidden is counted; and that it stays one pass over the rows.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { SessionSummary } from "../../shared/protocol";
import { validateListTopAnswer, type TopExtension, type TopShow } from "./list-top";
import { countTop, readTop, type LabelsLanded } from "./list-top-filter";
import * as mesh from "./mesh";

const PEER = "/peer/sessions/";
mesh.notePeerSessions("node-lee", [`${PEER}remote.jsonl`, `${PEER}kims.jsonl`]);
const row = (id: string, owner?: string, over: Partial<SessionSummary> = {}): SessionSummary =>
  ({ id, path: `/state/sessions/${id}.jsonl`, cwd: "/w", title: id, live: null, origin: "web", archived: false, ...(owner ? { labels: { team: { owner } } } : {}), ...over }) as SessionSummary;
const ids = (rows: readonly SessionSummary[]) => rows.map((r) => r.id);
const yes: LabelsLanded = () => true;
const mine: TopShow = { ext: "team", key: "owner", is: ["kim"], unlabelled: "here" };
const read = (conditions: TopShow[], pool: SessionSummary[], over: Partial<Parameters<typeof readTop>[0]> = {}) => readTop({ conditions, all: pool, pool, landed: yes, ...over });

// The person `self` types as this computer's own page (`operator`), so her extension says `unlabelled: "here"`.
const local = row("local");
const parent = row("parent", "kim");
const helper = row("helper", undefined, { workerOf: { id: "parent", path: parent.path } });
const remote = row("remote", undefined, { path: `${PEER}remote.jsonl` });
const lees = row("lees", "lee");
const leesHelper = row("lees-helper", undefined, { workerOf: { id: "lees", path: lees.path } });

describe("Mine / Team", () => {
  test("Mine keeps the unlabelled local session and the helper of an own one; not the remote unlabelled, nor another owner's", () => {
    const pool = [local, helper, remote, lees];
    const all = [...pool, parent];
    const r = read([mine], pool, { all });
    assert.deepEqual(ids(r.rows), ["local", "helper"]);
    assert.deepEqual(r.hidden, { open: 2, archived: 0 });
    // Needs you and search ask the same rule row by row.
    assert.deepEqual(pool.map(r.passes), [true, true, false, false]);
    // And the tab's number is the same.
    const ext: TopExtension = { id: "team", title: "Team", commands: [], page: false };
    const answer = validateListTopAnswer({ controls: [{ kind: "tabs", id: "view", label: "Whose", options: [{ id: "mine", label: "Mine", show: { label: { key: "owner" }, is: ["kim"], unlabelled: "here" } }, { id: "team", label: "Team" }] }] }, ext).answer;
    const n = countTop({ answers: [{ ext, answer }], all, pool, landed: yes });
    assert.deepEqual([n("team", "view", "mine"), n("team", "view", "team"), n("team", "view", "gone")], [2, 4, null]);
  });
  test("a helper's own label wins over its parent's; another's helper is another's", () => {
    const own = row("own", "kim", { workerOf: { id: "lees", path: lees.path } });
    assert.deepEqual(ids(read([mine], [lees, leesHelper, own]).rows), ["own"]);
  });
});

test("unlabelled means no value under the key: a value not in the list never is", () => {
  const other = row("other", undefined, { labels: { team: { client: "x" } } });
  const is = (unlabelled?: "here" | "all", values = ["kim"]): TopShow => ({ ext: "team", key: "owner", is: values, ...(unlabelled ? { unlabelled } : {}) });
  const pool = [local, remote, lees, parent, other];
  assert.deepEqual(ids(read([is()], pool).rows), ["parent"]);
  assert.deepEqual(ids(read([is("here")], pool).rows), ["local", "parent", "other"]);
  assert.deepEqual(ids(read([is("all")], pool).rows), ["local", "remote", "parent", "other"]);
  assert.deepEqual(ids(read([is("all", [])], pool).rows), ["local", "remote", "other"], "no label at all");
});

test("conditions are met together, and with none the pool comes back itself", () => {
  const a: TopShow = { ext: "ci", key: "build", is: ["failed"] };
  const both = row("both", undefined, { labels: { team: { owner: "kim" }, ci: { build: "failed" } } });
  assert.deepEqual(ids(read([mine, a], [both, parent, local]).rows), ["both"]);
  const pool = [local, lees];
  assert.equal(read([], pool).rows, pool);
  assert.equal(read([mine], [local, parent]).rows.length, 2);
});

describe("nothing hidden unsaid", () => {
  const archived = row("archived", "lee", { archived: true });
  test("the open session is listed, passes, and isn't counted", () => {
    const r = read([mine], [local, lees], { selected: lees.path });
    assert.deepEqual([ids(r.rows), ids(r.outside), r.passes(lees), r.hides], [["local", "lees"], [], true, false]);
    assert.deepEqual(ids(read([mine], [local, lees], { selected: local.path }).outside), ["lees"]);
  });
  test("archived means what the pane's Archive holds: an archived build of a project too, never one live", () => {
    const build = row("build", "lee", { archived: true, project: { projectId: "p", kind: "coding" } as SessionSummary["project"] });
    const live = row("live", "lee", { archived: true, live: { pid: 1, status: "idle" } as SessionSummary["live"] });
    assert.deepEqual(read([mine], [build, live, lees]).hidden, { open: 2, archived: 1 });
  });
  test("archived rows are counted apart, and hiding them alone, or perhaps, still says so", () => {
    const r = read([mine], [local, archived]);
    assert.deepEqual([r.hidden, r.hides], [{ open: 0, archived: 1 }, true]);
    assert.equal(read([mine], [local], { archivedUnread: 3 }).hides, true);
    assert.equal(read([mine], [local], { archivedUnread: 0 }).hides, false);
    assert.equal(read([mine], [lees], { archivedUnread: 3, landed: () => false }).hides, false, "its label isn't read yet: nothing is filtered");
    assert.equal(read([], [local], { archivedUnread: 3 }).hides, false, "no filter: nothing to say");
  });
  test("rows whose labels haven't arrived are shown, this computer's and linked ones each on their own", () => {
    const pool = [lees, remote];
    assert.deepEqual(ids(read([mine], pool, { landed: () => false }).rows), ["lees", "remote"]);
    assert.deepEqual(ids(read([mine], pool, { landed: (_, host) => host === null }).rows), ["remote"]);
    assert.deepEqual(ids(read([mine], pool, { landed: (_, host) => host === "node-lee" }).rows), ["lees"]);
  });
});

test("counts: each option alone, archived left out, and no number before its label was read", () => {
  const ext: TopExtension = { id: "team", title: "Team", commands: [], page: false };
  const opt = (id: string, is: string[], unlabelled?: string) => ({ id, label: id, show: { label: { key: "owner" }, is, unlabelled } });
  const answer = validateListTopAnswer({ controls: [{ kind: "menu", id: "m", label: "M", options: [{ id: "all", label: "All" }, opt("both", ["kim", "lee"]), opt("lee", ["lee"]), opt("none", [], "all")] }] }, ext).answer;
  const pool = [local, remote, parent, lees, row("old", "lee", { archived: true }), row("build", "lee", { archived: true, project: { projectId: "p", kind: "coding" } as SessionSummary["project"] })];
  const n = countTop({ answers: [{ ext, answer }], all: pool, pool, landed: yes });
  assert.deepEqual(["all", "both", "lee", "none"].map((o) => n("team", "m", o)), [4, 2, 1, 2]);
  const early = countTop({ answers: [{ ext, answer }], all: pool, pool, landed: () => false });
  assert.deepEqual(["all", "both"].map((o) => early("team", "m", o)), [4, null]);
});

test("10,000 rows and 12 options: one look at each row's label, however many options read it", () => {
  const ext: TopExtension = { id: "team", title: "Team", commands: [], page: false };
  let looks = 0;
  const pool = Array.from({ length: 10_000 }, (_, i) => {
    const labels = { owner: `p${i % 11}` };
    return Object.defineProperty(row(`s${i}`), "labels", { get: () => (looks++, { team: labels }) });
  });
  const options = [{ id: "all", label: "All" }, ...Array.from({ length: 11 }, (_, i) => ({ id: `o${i}`, label: `P ${i}`, show: { label: { key: "owner" }, is: [`p${i}`] } }))];
  const answer = validateListTopAnswer({ controls: [{ kind: "menu", id: "m", label: "M", options }] }, ext).answer;
  const n = countTop({ answers: [{ ext, answer }], all: pool, pool, landed: yes });
  assert.equal(n("team", "m", "o0"), Math.ceil(10_000 / 11));
  assert.equal(looks, 10_000);
  looks = 0;
  const r = read([{ ext: "team", key: "owner", is: ["p0"] }], pool);
  assert.equal(r.rows.length + r.hidden.open, 10_000);
  assert.equal(looks, 10_000);
});
