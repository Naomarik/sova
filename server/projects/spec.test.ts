import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { Hono } from "hono";
import { bindingOf, checkFileOf } from "../../pi-config/extensions/spec/core/checks.mjs";
import { DEFAULT_SPEC, ROOT_FILE } from "../../pi-config/extensions/spec/core/layout.mjs";
import type { SessionSummary } from "../../shared/protocol";
import type { SpecActivityAnswer, SpecActivityQuery } from "../../shared/spec-activity";
import type { SpecDetail, SpecView } from "../../shared/spec-view";
import { linkPiConfigExtensions } from "../testing/agent-dir";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "project-spec-")));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
const agent = join(tmp, "agent");
process.env.PI_CODING_AGENT_DIR = agent;
mkdirSync(join(agent, "sessions", "live"), { recursive: true });
linkPiConfigExtensions(agent);
const { registerProjectRoutes } = await import("./routes");
const { closeAllOrgHosts } = await import("../org-engine");
const { readSpecDetail, readSpecView, specInterval } = await import("./spec");
const { activityMetrics } = await import("./spec-metrics");
const { readRuleUpdates } = await import("./spec-updates");
const { readSpecActivity, readSessionRecord } = await import("../spec-activity");
const { projectKey } = await import("../merge-queue/store");
const { stateRoot } = await import("../state-root");
const { RELAYED_HEADER } = await import("../mesh/proxy");
after(() => closeAllOrgHosts());
const app = new Hono();
registerProjectRoutes(app);

const interval = specInterval("2024-02-29", "2024-03-01");
const start = "2024-02-29T00:00:00Z", end = "2024-03-01T00:00:00Z";
const top = "§" + "fruit/bowl", id = "§" + "fruit.bowl/pear";
const previous = `dec_${randomUUID()}`, next = `dec_${randomUUID()}`;
const note = top.replace("/", ".") + "/orchard", section = top.replace("/", ".") + "/items";
const earlier = "a".repeat(40), later = "b".repeat(40);
const path = "fruit/bowl.md";
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const put = (root: string, rel: string, body: string) => {
  mkdirSync(join(root, rel, ".."), { recursive: true });
  writeFileSync(join(root, rel), body);
};
const folder = () => mkdtempSync(join(tmp, "fruit-"));
function fixture(root: string, statement: string) {
  const prose = `## ${id} — Pear\n\nThe fruit is green unless it is ripe.\n\n\`\`\`md\n## ${top}\n\`\`\`\n`;
  const record = {
    kind: "behavior", authority: "accepted", evidence: "verified", code: ["fruit.ts"],
    agreed: { by: "author", at: start, source: "private-reference" },
    decisions: [
      { id: previous, statement, at: "2024-02-28T23:00:00-01:00", recordedBy: "writer" },
      { id: next, statement: "Ripe too", at: end, recordedBy: "writer", by: "owner", basis: "stated", reason: "New variety", supersedes: previous },
    ],
  };
  const spec = join(root, DEFAULT_SPEC);
  put(spec, ROOT_FILE, JSON.stringify({ formatVersion: 1, claims: {
    [top]: { kind: "surface" }, [id]: record, [note]: { kind: "note" }, [section]: { kind: "section" },
  } }));
  put(spec, `claims/${path}`, `# ${top} — Bowl\n\n${prose}`);
  put(spec, checkFileOf(id), JSON.stringify({
    [id]: { ...bindingOf(record, prose), by: "reader", at: start, commit: "earlier", files: [{ path: "fruit.ts", state: "present", oid: "old" }], note: "private-note" },
    tests: { [id]: { named: ["green", "ripe", "yellow"], results: [
      { test: "green", state: "passing", revision: earlier, day: interval.since },
      { test: "green", state: "failed", revision: later, day: interval.until },
      { test: "ripe", state: "failed", revision: later, day: interval.until },
    ] } },
  }));
  return prose;
}

test("UTC dates round trip, default ends tomorrow, and malformed or inverted intervals are refused", () => {
  assert.deepEqual(specInterval(undefined, undefined, Date.parse("2024-03-01T00:01:00Z")), { since: "2024-02-01", until: "2024-03-02", bounds: "[)" });
  for (const since of [undefined, "", "2024-02-30", "2024-03-01", "2025-01-01", start]) {
    assert.throws(() => specInterval(since, interval.until), { status: 400 });
  }
});

test("snapshot rows stay put; period counts include start, exclude end and never combine units or unlinked rows", async () => {
  const root = folder();
  fixture(root, "Pear");
  const project = { root, id: randomUUID() };
  put(stateRoot(), `spec-observations/${project.id}.json`, JSON.stringify({ format: "spec-observations-1", observations: [
    { test: "green", state: "passing", revision: earlier, day: interval.since },
    { test: "yellow", state: "failed", revision: earlier, day: interval.since },
  ] }));
  const activity = async (q: SpecActivityQuery): Promise<SpecActivityAnswer> => {
    assert.equal(q.projectId, project.id);
    assert.equal(q.projectRoot, root);
    assert.deepEqual(q.promises.find((p) => p.id === id)?.code, ["fruit.ts"]);
    assert.equal(q.promises.find((p) => p.id === id)?.mappedSince, undefined, "agreement is not evidence of mapping");
    const actor = { key: "a1", kind: "parent" as const, label: "Chat" };
    const local = { statement: "Pear", basis: "stated" as const, at: start };
    assert.deepEqual(q.promises.map((p) => p.id), [id, top]);
    return {
      activity: {
        read: "ok", interval, mappingGaps: [], unread: [], adoption: [],
        actors: [{ actor, rows: ["edit"], counts: {
          before: 0, after: 0, partial: 0, "title-only": 0, "none-full-capture": 0, "incomplete-record": 0, unknown: 1,
        } }],
        rows: [{ id: "edit", preExisting: true, promise: id, promiseTitle: "Pear", actor, edit: { at: start, tool: "write", path: "fruit.ts" }, classification: "unknown" }],
      },
      decisions: { read: "ok", decisions: [
        { ...local, id: "d1", promise: null, ask: "private-ask" },
        { ...local, id: "d2", promise: id + "s" },
        { ...local, id: "d3", promise: null, at: end, statement: "private-outside" },
        { ...local, id: "d4", promise: id, durableId: previous, statement: "private-local" },
        { ...local, id: "d5", promise: null, statementGap: "legacy", statement: "private-legacy" },
        { ...local, id: "d6", promise: note },
        { ...local, id: "d7", promise: section },
        { ...local, id: "d8", promise: id, durableId: "private-not-exported", supersedes: "d5" },
      ] },
    };
  };
  const view = await readSpecView(project, interval, true, activity);
  assert.ok(view.activity.rows.length > 0 && view.activity.actors.length > 0);
  for (const row of view.activity.rows) {
    const group = view.activity.actors.find((g) => g.actor.key === row.actor.key);
    assert.ok(group?.rows.includes(row.id), "each row belongs to its own actor's group");
  }
  let readLocal = false;
  const relayed = await readSpecView(project, interval, false, async (q) => { readLocal = true; return activity(q); });
  assert.equal(readLocal, false, "a relay must not even open the project session index");
  assert.equal(relayed.activity.read, "not-read");
  assert.equal(relayed.unlinked.read, "not-read");
  assert.ok(relayed.metrics.every((m) => m.read === "not-read" && m.why));
  assert.deepEqual(relayed.decisions, view.decisions);
  assert.deepEqual(relayed.tests.flatMap((t) => t.local ?? []), []);
  assert.deepEqual(view.tests.flatMap((t) => t.local ?? []), [{ state: "local", observed: "failed", revision: earlier, day: interval.since }]);
  assert.doesNotMatch(JSON.stringify(view), /private-/);
  assert.ok(view.unlinked.read === "ok" && view.unlinked.hasOutsidePeriod);
  assert.equal(view.unlinked.decisions[2]?.statementGap, "legacy");
  assert.equal(view.unlinked.decisions[5]?.supersedes, "d3");
  assert.deepEqual(view.unlinked.decisions.map((d) => d.unlinked), ["no-target", "target-absent-from-spec", "no-target", "target-a-note", "target-not-a-promise", "export-missing"]);
  assert.deepEqual(view.decisions.map((d) => [d.basis, d.inPeriod, d.supersedes]), [["unknown", true, undefined], ["stated", false, previous]]);
  assert.equal(view.decisions[0]?.at, new Date(start).toISOString());
  assert.deepEqual(view.promises.find((p) => p.id === top)?.decisionIds, []);
  assert.equal(view.promises.find((p) => p.id === top)?.testState, "none-linked");
  assert.equal(view.promises.find((p) => p.id === id)?.testState, "partial");
  assert.deepEqual(view.tests.map((t) => [t.name, t.state, t.results.map((r) => r.revision)]), [["green", "stale", [later, earlier]], ["ripe", "stale", [later]], ["yellow", "missing", []]]);
  assert.match(view.snapshot[0]!.definition, /behavior and surface/i);
  assert.ok(view.snapshot.every((c) => c.denominatorLabel === "current promises"));
  assert.deepEqual(view.events.map((c) => c.denominatorLabel), [
    "decisions on current promises", "unlinked decisions in readable sessions in this period",
    "recorded test results", "observed actor and promise pairs with mapped edits in this period",
  ]);
  for (const c of [...view.snapshot, ...view.events]) assert.ok(c.definition && c.denominatorLabel);
  assert.deepEqual(view.snapshot.map((c) => [c.id, c.denominator, c.rows]), [
    ["promises", 2, [id, top]], ["checked", 2, [id]], ["with-decisions", 2, [id]], ["with-tests", 2, [id]],
  ]);
  assert.deepEqual(view.events.map((c) => [c.id, c.denominator, c.rows]), [
    ["decisions", 2, [previous]], ["unlinked", 6, ["d1", "d2", "d3", "d4", "d5", "d6"]], ["results", 3, [view.tests[0]!.results[1]!.id]], ["edits", 1, ["edit"]],
  ]);
});

test("adoption includes sessions without edits; use requires an existing promise; handoffs keep unknowns and each worker separate", () => {
  const chat = { key: "a1", label: "Chat", kind: "parent" as const };
  const worker = { key: "a2", parent: "a1", label: "Worker 1", kind: "worker" as const };
  const peer = { ...worker, key: "a3", label: "Worker 2" };
  const row = { promise: id, promiseTitle: "Pear", edit: { at: start, path: "fruit.ts", tool: "edit" as const }, preExisting: true };
  const [adoption, use, handoffs] = activityMetrics({
    read: "ok", interval, unread: [], actors: [], mappingGaps: [],
    adoption: [
      { id: "s1", firstTurnAt: start, actor: chat, mode: { spec: true, rest: "" } },
      { id: "s2", firstTurnAt: start, actor: { ...chat, key: "a4" }, mode: { spec: false, rest: "" } },
      { id: "s3", firstTurnAt: start, actor: { ...chat, key: "a5" } },
    ],
    rows: [
      { ...row, id: "r1", actor: chat, classification: "before" },
      { ...row, id: "r2", actor: chat, promise: top, classification: "before", preExisting: false },
      { ...row, id: "r3", actor: worker, classification: "after", handoff: "attached" },
      { ...row, id: "r4", actor: peer, preExisting: null, classification: "before", handoff: "attached" },
      { ...row, id: "r5", actor: peer, promise: top, classification: "before", handoff: "independent" },
      { ...row, id: "r6", actor: worker, promise: top, classification: "before", handoff: "attached", preExisting: false },
    ],
  });
  assert.ok(adoption?.read === "ok" && use?.read === "ok" && handoffs?.read === "ok");
  assert.deepEqual(adoption.buckets.map((b) => b.rows), [["s1"], ["s2"], ["s3"]]);
  assert.deepEqual(use.groups.map((g) => [g.actor.key, g.timely]), [["a1", ["r1"]], ["a2", []], ["a3", ["r5"]]]);
  assert.deepEqual(handoffs.groups.map((g) => [g.actor.key, g.denominator, g.timely, g.buckets.find((b) => b.unknown)?.rows]), [
    ["a1", 1, ["r1"], undefined], ["a2", 1, [], []], ["a3", 2, ["r5"], ["r4"]],
  ]);
  assert.deepEqual(use.buckets.map((b) => [b.id, b.rows]), [
    ["before", ["r1", "r5"]], ["after", ["r3"]], ["partial", []], ["title-only", []], ["none-full-capture", []], ["unknown", ["r4"]],
  ]);
  assert.deepEqual(handoffs.buckets.map((b) => [b.id, b.rows]), [
    ["attached", ["r3"]], ["independent", ["r5"]], ["unknown", ["r4"]],
  ]);
  for (const metric of [use, handoffs]) {
    assert.ok(metric.buckets.find((b) => b.id === "unknown")?.unknown);
    for (const bucket of metric.buckets) {
      const perActor = metric.groups.flatMap((g) => g.buckets.find((b) => b.id === bucket.id)?.rows ?? []);
      assert.deepEqual(perActor.sort(), [...bucket.rows].sort());
    }
  }
  for (const metric of [adoption, use, handoffs]) {
    const all = metric.buckets.flatMap((b) => b.rows);
    assert.equal(new Set(all).size, metric.denominator);
    assert.equal(all.length, metric.denominator);
    assert.ok(metric.definition && metric.denominatorLabel);
  }
});

test("a mapping added after the edit contributes neither delivery nor a handoff, even if the reader found a passage", () => {
  const row = { promise: id, promiseTitle: "Pear", edit: { at: start, path: "fruit.ts", tool: "edit" as const }, preExisting: false };
  const handoff = activityMetrics({
    read: "ok", interval, unread: [], actors: [], mappingGaps: [], adoption: [],
    rows: [
      { ...row, id: "one", actor: { key: "a1", label: "Chat", kind: "parent" }, classification: "before" },
      { ...row, id: "two", actor: { key: "a2", parent: "a1", label: "Worker 1", kind: "worker" }, classification: "unknown", handoff: "unknown" },
    ],
  }).find((m) => m.id === "worker-handoffs");
  assert.ok(handoff?.read === "ok");
  assert.equal(handoff.denominator, 0);
  assert.deepEqual(handoff.groups, []);
  assert.deepEqual(handoff.buckets.flatMap((b) => b.rows), []);
});

test("the adoption measure discloses excluded candidates separately from sessions with an unknown mode", async () => {
  const root = folder(), project = { id: randomUUID(), root };
  const candidates = ["known", "missing", "undated"].map((label) => {
    const session = randomUUID();
    const path = join(tmp, `${session}.jsonl`);
    const header = { type: "session", version: 3, id: session, timestamp: start, cwd: root };
    const turn = { type: "message", id: "turn", parentId: null, timestamp: start, message: { role: "user", content: "private-content" } };
    if (label !== "missing") writeFileSync(path, (label === "known" ? [header, turn] : [header]).map((v) => JSON.stringify(v)).join("\n") + "\n");
    return { id: session, path, cwd: root, createdAt: start, lastActiveAt: start, project: { projectId: project.id, kind: "coding" } } as SessionSummary;
  });
  const measure = async (sessions: SessionSummary[]) => {
    const { activity } = await readSpecActivity({ projectId: project.id, projectRoot: root, promises: [], ...interval }, {
      listSessions: async () => sessions, readSession: readSessionRecord,
    });
    return activityMetrics(activity).find((m) => m.id === "spec-adoption")!;
  };
  const mixed = await measure(candidates);
  assert.ok(mixed.read === "ok");
  assert.equal(mixed.denominator, 1);
  assert.deepEqual(mixed.buckets.find((b) => b.unknown)?.rows, [mixed.sessions[0]!.id]);
  assert.deepEqual(mixed.excluded?.map((e) => e.why), ["session-missing", "first-turn-unknown"]);
  const missing = await measure([candidates[1]!]);
  assert.ok(missing.read === "not-read" && missing.why);
  assert.deepEqual(missing.excluded?.map((e) => e.why), ["session-missing"]);
  assert.ok(mixed.excluded?.every((e) => e.actor.key !== mixed.sessions[0]!.actor.key));
  assert.doesNotMatch(JSON.stringify(mixed), /private-content/);
  const actor = { key: "a1", label: "Chat", kind: "parent" as const };
  const ownership = { actor: { key: "a2", label: "Worker 1", kind: "worker" as const }, why: "session-ownership-unknown" as const };
  const empty = { read: "ok" as const, interval, unread: [ownership], actors: [], rows: [], mappingGaps: [], adoption: [] };
  const absent = activityMetrics(empty)[0]!;
  assert.ok(absent.excludedWhy);
  const reported = activityMetrics({ ...empty, unknownFirstTurn: [actor] })[0]!;
  assert.equal(reported.excludedWhy, undefined);
  assert.deepEqual(reported.excluded, [ownership, { actor, why: "first-turn-unknown" }]);
  assert.equal(activityMetrics({ ...empty, unknownFirstTurn: [] })[0]!.excludedWhy, undefined);
});

test("the activity read joins the file mapping at the edit, never a later mapping or a restamped agreement", async () => {
  const root = folder(), project = { id: randomUUID(), root };
  git(root, "init", "-q");
  const land = (code: string[], at: string) => {
    put(root, `${DEFAULT_SPEC}/${ROOT_FILE}`, JSON.stringify({ claims: {
      [id]: { kind: "behavior", code, agreed: { by: "author", at: end } },
    } }));
    put(root, `${DEFAULT_SPEC}/claims/${path}`, `# ${top} — Bowl\n\n## ${id} — Pear\n`);
    git(root, "add", "-f", DEFAULT_SPEC);
    git(root, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "mapping");
    const sha = git(root, "rev-parse", "HEAD");
    return JSON.stringify({ id: sha, finalAt: at, state: "landed", entry: { landed: { at, sha } } });
  };
  const journal = [land(["x.ts"], "2024-02-29T01:00:00Z"), land(["x.ts", "y.ts"], "2024-02-29T03:00:00Z")];
  put(join(stateRoot(), "merge-queue", projectKey(root)), "history/2024-02.jsonl", journal.join("\n"));
  const sessions = ["x.ts", "y.ts", "x.ts"].map((file, n) => {
    const session = randomUUID(), at = n === 2 ? start : "2024-02-29T02:00:00Z";
    put(root, file, "text");
    const path = join(tmp, `${session}.jsonl`);
    writeFileSync(path, [
      { type: "session", version: 3, id: session, timestamp: at, cwd: root },
      { type: "message", id: "e1", parentId: null, timestamp: at, message: { role: "assistant", content: [{ type: "toolCall", id: "edit", name: "edit", arguments: { path: file } }] } },
      { type: "message", id: "e2", parentId: "e1", timestamp: at, message: { role: "toolResult", toolName: "edit", toolCallId: "edit", content: [{ type: "text", text: "ok" }], isError: false } },
    ].map((o) => JSON.stringify(o)).join("\n") + "\n");
    return { id: session, path, cwd: root, createdAt: at, lastActiveAt: at, project: { projectId: project.id, kind: "coding" } } as SessionSummary;
  });
  const view = await readSpecView(project, interval, true, (q) => readSpecActivity(q, { listSessions: async () => sessions, readSession: readSessionRecord }));
  assert.deepEqual(view.activity.rows.map((r) => String(r.preExisting)).sort(), ["false", "null", "true"]);
  const use = view.metrics.find((m) => m.id === "rule-use");
  assert.ok(use?.read === "ok");
  assert.equal(use.denominator, 2);
  const gap = view.activity.rows.find((r) => r.preExisting === null)!;
  assert.ok(use.groups.some((g) => g.buckets.some((b) => b.unknown && b.rows.includes(gap.id))));
});

test("landing pairs compare exact wording at both revisions, not the whole file or pending text", async () => {
  const root = folder();
  const save = (words: string) => {
    const spec = join(root, DEFAULT_SPEC);
    put(spec, ROOT_FILE, JSON.stringify({ claims: {
      [top]: { kind: "surface", code: ["fruit.ts"] }, [id]: { kind: "behavior", code: ["fruit.ts"] }, [note]: { kind: "note", code: ["fruit.ts"] },
    } }));
    put(spec, `claims/${path}`, `# ${top} — Bowl\n\n## ${id} — Pear\n\n${words}\n`);
    put(root, "fruit.ts", words);
    git(root, "add", "-f", DEFAULT_SPEC, "fruit.ts");
    git(root, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "fruit");
    return git(root, "rev-parse", "HEAD");
  };
  git(root, "init", "-q");
  const from = save("Old"), sha = save("New");
  assert.equal((await readRuleUpdates(root, interval, true)).read, "not-read");
  const line = (id: string, at: string, revision: string) => JSON.stringify({ id, finalAt: at, state: "landed", entry: { landed: { at, from, sha: revision } } });
  const history = join(stateRoot(), "merge-queue", projectKey(root), "history");
  put(history, "2024-02.jsonl", [line("first", start, sha), line("lost", start, earlier)].join("\n"));
  put(history, "2024-03.jsonl", line("late", end, sha));
  const draft = join(root, DEFAULT_SPEC, "drafts", "wording");
  for (const tree of ["base", "spec"]) {
    put(draft, `${tree}/${ROOT_FILE}`, JSON.stringify({ claims: { [top]: { kind: "surface" } } }));
    put(draft, `${tree}/claims/${path}`, `# ${top} — Bowl\n\n${tree}\n`);
  }
  const metric = await readRuleUpdates(root, interval, true);
  assert.ok(metric.read === "ok");
  assert.equal(metric.denominator, 3);
  assert.deepEqual(metric.buckets.map((b) => b.rows.length), [1, 1, 1]);
  assert.deepEqual(metric.landings.map((r) => [r.promise, r.state]), [[top, "neutral"], [id, "updated"], [null, "unknown"]]);
  assert.deepEqual(metric.pending.map((p) => p.promise), [top]);
  assert.equal((await readRuleUpdates(root, interval, false)).read, "not-read");
  put(history, "2024-02.jsonl", line("first", start, sha) + "\nprivate-broken-line\n");
  const damaged = await readRuleUpdates(root, interval, true);
  assert.ok(damaged.read === "not-read" && damaged.why);
  assert.doesNotMatch(JSON.stringify(damaged), /private-broken-line/);
});

test("unread local sessions are unknown; a saved session with only an unconfirmed edit contributes one gap but no edit", async () => {
  const root = folder();
  fixture(root, "Fresh");
  const project = { id: randomUUID(), root };
  const actor = { key: "a1", kind: "parent" as const, label: "Chat" };
  const why = "No candidate session was readable.";
  const view = await readSpecView(project, interval, true, async () => ({
    activity: { read: "not-read", why, interval, adoption: [], unread: [{ actor, why: "session-missing" }], actors: [], rows: [], mappingGaps: [] },
    decisions: { read: "not-read", why },
  }));
  assert.equal(view.activity.why, why);
  assert.deepEqual(view.metrics.find((m) => m.id === "spec-adoption")?.excluded, [{ actor, why: "session-missing" }]);
  assert.deepEqual(view.unlinked, { read: "not-read", why });
  for (const count of view.events.filter((e) => e.id === "edits" || e.id === "unlinked")) {
    assert.deepEqual([count.rows, count.denominator, count.why], [null, null, why]);
  }
  const gap = await readSpecView(project, interval, true, async () => ({
    activity: { read: "ok", interval, adoption: [], unread: [], actors: [], rows: [], mappingGaps: [{ id: "g1", actor, at: start, why: "edit-unconfirmed" }] },
    decisions: { read: "ok", decisions: [] },
  }));
  assert.deepEqual(gap.events.find((c) => c.id === "edits")?.rows, []);
  assert.deepEqual(gap.activity.mappingGaps.map((g) => g.why), ["edit-unconfirmed"]);
});

test("absent, empty, unreadable and not-read are distinct; a linked directory cannot supply another project's evidence", async () => {
  const root = folder(), other = folder();
  fixture(other, "Never show this");
  const read = () => readSpecView({ root, id: randomUUID() }, interval, true, async () => { throw new Error("private-session"); });
  assert.equal((await read()).state, "no-spec");
  put(root, `${DEFAULT_SPEC}/${ROOT_FILE}`, JSON.stringify({ claims: {} }));
  const empty = await read();
  assert.equal(empty.state, "no-records");
  assert.deepEqual(empty.events.map((c) => c.rows), [[], null, [], null]);
  assert.deepEqual(empty.events.map((c) => c.denominator), [0, null, 0, null]);
  assert.ok(empty.activity.read === "not-read" && empty.activity.why);
  assert.ok(empty.events.every((c) => c.why));
  assert.doesNotMatch(JSON.stringify(empty), /private-session/);
  fixture(root, "Kept");
  const checks = join(root, DEFAULT_SPEC, "checks");
  put(checks, "malformed.json", "private-broken-file");
  symlinkSync(other, join(checks, "foreign"));
  const partial = await read();
  assert.equal(partial.checks.read, "partial");
  assert.deepEqual(partial.checks.problems.map((p) => p.code).sort(), ["checks-link-not-read", "checks-not-json"]);
  assert.equal(partial.promises.find((p) => p.id === id)?.check.mark, "checked");
  assert.equal(partial.tests.length, 3);
  assert.doesNotMatch(JSON.stringify(partial.checks), /private-/);
  assert.ok(!JSON.stringify(partial.checks).includes(tmp));
  rmSync(checks, { recursive: true });
  symlinkSync(join(other, DEFAULT_SPEC, "checks"), checks);
  const blocked = await read();
  assert.ok(blocked.checks.read === "not-read" && blocked.checks.why);
  assert.equal(blocked.checks.problems[0]?.code, "checks-not-a-directory");
  for (const checks of [partial.checks, blocked.checks]) {
    assert.ok(checks.problems.length > 0 && checks.problems.every((p) => p.message.trim()));
  }
  assert.equal(blocked.promises.length, 2);
  for (const count of [...blocked.snapshot, ...blocked.events].filter((c) => ["checked", "with-tests", "results"].includes(c.id))) {
    assert.ok(count.rows === null && count.denominator === null && count.why);
  }
  rmSync(join(root, DEFAULT_SPEC), { recursive: true });
  symlinkSync(join(other, DEFAULT_SPEC), join(root, DEFAULT_SPEC));
  const unreadable = await read();
  assert.ok(unreadable.state === "unreadable" && unreadable.why);
  for (const section of [unreadable.checks, unreadable.activity, unreadable.unlinked]) {
    assert.ok(section.read === "not-read" && section.why.trim());
  }
  assert.ok([...unreadable.snapshot, ...unreadable.events].every((c) => c.rows === null && c.denominator === null && c.why));
});

test("a relay sees only this host's exact registered project and committed promise, never a same-named promise or a draft", async () => {
  const headers = { [RELAYED_HEADER]: "peer" };
  const get = (pid: string, tail = "") => app.request(`/api/projects/${pid}/spec${tail}`, { headers });
  assert.equal((await get("absent")).status, 404);
  for (const statement of ["Crisp", "Soft"]) {
    const root = folder(), prose = fixture(root, statement);
    git(root, "init", "-q");
    put(root, "fruit.ts", "changed");
    git(root, "add", "-f", DEFAULT_SPEC, "fruit.ts");
    git(root, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "spec");
    fixture(root, "Not committed");
    const added = await app.request("/api/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ root }) });
    assert.equal(added.status, 201);
    const pid = ((await added.json()) as { project: { id: string } }).project.id;
    const response = await get(pid);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const view = await response.json() as SpecView;
    assert.equal(view.decisions[0]?.statement, statement);
    assert.ok(view.activity.read === "not-read" && view.activity.why?.includes("relayed"));
    assert.equal(view.unlinked.read, "not-read");
    const own = await (await app.request(`/api/projects/${pid}/spec`)).json() as SpecView;
    assert.ok(own.activity.read === "not-read" && own.activity.why && !own.activity.why.includes("relay"));
    assert.equal(own.unlinked.read, "not-read");
    assert.equal((await get(pid, `/promise?id=${encodeURIComponent(note)}`)).status, 404);
    assert.equal(view.revisionRead, git(root, "rev-parse", "HEAD"));
    assert.equal((await get(pid, "?since=invalid")).status, 400);
    const tail = `/promise?id=${encodeURIComponent(id)}`;
    assert.equal((await get(pid, tail + "s")).status, 404);
    const detail = await (await get(pid, tail)).json() as SpecDetail;
    assert.equal(detail.text, prose);
    assert.equal(detail.promise.codeMoved, "moved");
    assert.deepEqual(detail.promise, view.promises.find((p) => p.id === id));
  }
});

/** Names tests on promises' own records, as a draft that carries `tests` lands them; `more` adds records. */
function nameInRecords(root: string, names: Record<string, string[]>, more: Record<string, Record<string, unknown>> = {}) {
  const file = join(root, DEFAULT_SPEC, ROOT_FILE);
  const manifest = JSON.parse(readFileSync(file, "utf8")) as { claims: Record<string, Record<string, unknown>> };
  Object.assign(manifest.claims, more);
  for (const [promise, tests] of Object.entries(names)) manifest.claims[promise]!.tests = tests;
  writeFileSync(file, JSON.stringify(manifest));
}
const noSessions = async (): Promise<SpecActivityAnswer> => { throw new Error("private-session"); };

test("a record's test names and its check file's read as one list: each name once, and a result only where the check file or the local store holds one", async () => {
  const root = folder();
  fixture(root, "Kept");
  // The pear's record names one test its check file also keeps and one it doesn't; the bowl has no check file at all.
  const only = "fruit/pear.test.ts > a pear ripens", bowl = "fruit/bowl.test.ts";
  nameInRecords(root, { [id]: ["green", only], [top]: [bowl] });
  const project = { root, id: randomUUID() };
  put(stateRoot(), `spec-observations/${project.id}.json`, JSON.stringify({ format: "spec-observations-1", observations: [
    { test: only, state: "passing", revision: earlier, day: interval.since },
  ] }));
  const view = await readSpecView(project, interval, true, noSessions);
  assert.equal(view.checks.read, "ok");
  assert.deepEqual(view.tests.map((t) => [t.promise, t.name, t.state, t.results.length]), [
    [id, only, "missing", 0], [id, "green", "stale", 2], [id, "ripe", "stale", 1], [id, "yellow", "missing", 0], [top, bowl, "missing", 0],
  ]);
  assert.equal(new Set(view.tests.map((t) => t.id)).size, view.tests.length);
  // A name invents no result: the record's own names are missing, never passing, and the period's results are the check file's 3.
  assert.equal(view.promises.find((p) => p.id === id)?.testState, "partial");
  assert.equal(view.promises.find((p) => p.id === top)?.testState, "missing");
  assert.deepEqual(view.snapshot.find((c) => c.id === "with-tests")?.rows, [id, top]);
  assert.equal(view.events.find((c) => c.id === "results")?.denominator, 3);
  // What the runner saw on this computer for the record's name shows as local, and still gives it no shared result.
  assert.deepEqual(view.tests.find((t) => t.name === only)?.local, [{ state: "local", observed: "passing", revision: earlier, day: interval.since }]);
  const relayed = await readSpecView(project, interval, false, noSessions);
  assert.deepEqual(relayed.tests.map((t) => [t.name, t.state, t.local]), view.tests.map((t) => [t.name, t.state, undefined]));
  const detail = await readSpecDetail(root, top, interval);
  assert.ok(!("state" in detail) && detail.promise.testState === "missing");
});

test("a promise whose own check file wasn't read reads not read, never no result or no test linked; the promises beside it keep what was read", async () => {
  const root = folder(), other = folder();
  fixture(root, "Kept");
  const spec = join(root, DEFAULT_SPEC);
  const plot = "§" + "veg/plot", leek = "§" + "veg.plot/leek", dug = "veg/plot.test.ts > the plot is dug";
  // Two more promises, kept in another check file: the plot's record names a test, the leek's names none.
  nameInRecords(root, { [plot]: [dug] }, { [plot]: { kind: "surface" }, [leek]: { kind: "behavior" } });
  put(spec, "claims/veg/plot.md", `# ${plot} — Plot\n\n## ${leek} — Leek\n\nLeeks stand in rows.\n`);
  assert.equal(checkFileOf(plot), checkFileOf(leek));
  const project = { root, id: randomUUID() };
  put(stateRoot(), `spec-observations/${project.id}.json`, JSON.stringify({ format: "spec-observations-1", observations: [
    { test: dug, state: "passing", revision: earlier, day: interval.since },
  ] }));
  const read = () => readSpecView(project, interval, true, noSessions);
  const states = (view: SpecView) => Object.fromEntries(view.promises.map((p) => [p.id, p.testState]));
  const checkOf = (view: SpecView) => Object.fromEntries(view.promises.map((p) => [p.id, [p.check.mark, p.check.binding, p.codeMoved]]));

  // Read whole, the two are told apart: a named test with no result, and no test named.
  put(spec, checkFileOf(plot), "{}");
  const whole = await read();
  assert.equal(whole.checks.read, "ok");
  assert.deepEqual(states(whole), { [id]: "partial", [top]: "none-linked", [leek]: "none-linked", [plot]: "missing" });
  assert.equal(checkOf(whole)[id]?.[0], "checked");
  for (const promise of [top, plot, leek]) assert.deepEqual(checkOf(whole)[promise], ["unchecked", "no-check", "no-check"], promise);

  // Their check file isn't a JSON object: what it held is unknown, so neither reads as having no result or no test.
  put(spec, checkFileOf(plot), "private-broken-file");
  const partial = await read();
  assert.equal(partial.checks.read, "partial");
  assert.deepEqual(partial.checks.problems.map((p) => p.code), ["checks-not-json"]);
  assert.deepEqual(states(partial), { [id]: "partial", [top]: "none-linked", [leek]: "not-read", [plot]: "not-read" });
  // Nor does either read as unchecked or as keeping no check: whether one is kept wasn't read. The pear's file was read,
  // so its check stands as derived, and it alone counts as checked; the bowl, which keeps none, still says so.
  for (const promise of [plot, leek]) {
    assert.deepEqual(partial.promises.find((p) => p.id === promise)?.check, { mark: "not-read", binding: "no-check" }, promise);
    assert.equal(partial.promises.find((p) => p.id === promise)?.codeMoved, "not-read", promise);
  }
  assert.deepEqual(checkOf(partial)[id], checkOf(whole)[id]);
  assert.deepEqual(checkOf(partial)[top], ["unchecked", "no-check", "no-check"]);
  assert.deepEqual(partial.snapshot.find((c) => c.id === "checked")?.rows, [id]);
  // The record's name still shows, once, with no result, no state drawn from one and no local observation set beside it.
  assert.deepEqual(partial.tests.filter((t) => t.promise === plot), [{ id: JSON.stringify([plot, dug]), promise: plot, name: dug, state: "not-read", results: [] }]);
  assert.deepEqual(partial.tests.filter((t) => t.promise === id).map((t) => [t.name, t.state]), [["green", "stale"], ["ripe", "stale"], ["yellow", "missing"]]);
  // Counts stay what was read: the plot names a test; whether the leek does is unknown, so it isn't counted as naming one.
  assert.deepEqual(partial.snapshot.find((c) => c.id === "with-tests")?.rows, [id, plot]);
  assert.equal(partial.events.find((c) => c.id === "results")?.denominator, 3);
  assert.doesNotMatch(JSON.stringify(partial), /private-/);
  for (const promise of [plot, leek]) {
    const detail = await readSpecDetail(root, promise, interval, project.id);
    assert.ok(!("state" in detail) && detail.promise.testState === "not-read" && detail.checks.read === "partial");
  }

  // The folder their check file is in is a link, skipped whole: the same answer for every promise kept below it.
  rmSync(join(spec, "checks/veg"), { recursive: true });
  symlinkSync(other, join(spec, "checks/veg"));
  const linked = await read();
  assert.deepEqual(linked.checks.problems.map((p) => p.code), ["checks-link-not-read"]);
  assert.deepEqual(states(linked), states(partial));
  assert.deepEqual(checkOf(linked), checkOf(partial));

  // The checks folder itself wasn't read: every promise reads not read, and the counts that need checks have no figure, as before.
  rmSync(join(spec, "checks"), { recursive: true });
  symlinkSync(join(other, "elsewhere"), join(spec, "checks"));
  const blocked = await read();
  assert.ok(blocked.checks.read === "not-read" && blocked.checks.why);
  assert.ok(blocked.promises.length === 4 && blocked.promises.every((p) => p.testState === "not-read"));
  assert.deepEqual(blocked.tests.map((t) => [t.promise, t.name, t.state, t.results]), [[plot, dug, "not-read", []]]);
  for (const count of [...blocked.snapshot, ...blocked.events].filter((c) => ["checked", "with-tests", "results"].includes(c.id))) {
    assert.ok(count.rows === null && count.denominator === null && count.why);
  }
});
