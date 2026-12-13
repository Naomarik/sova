import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { Hono } from "hono";
import { bindingOf, checkFileOf } from "../../pi-config/extensions/spec/core/checks.mjs";
import { DEFAULT_SPEC, ROOT_FILE } from "../../pi-config/extensions/spec/core/layout.mjs";
import type { SpecActivity, SpecActivityQuery } from "../../shared/spec-activity";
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
const { readSpecView, specInterval } = await import("./spec");
const { RELAYED_HEADER } = await import("../mesh/proxy");
after(() => closeAllOrgHosts());
const app = new Hono();
registerProjectRoutes(app);

const interval = specInterval("2024-02-29", "2024-03-01");
const start = "2024-02-29T00:00:00Z", end = "2024-03-01T00:00:00Z";
const top = "§" + "fruit/bowl", id = "§" + "fruit.bowl/pear";
const previous = `dec_${randomUUID()}`, next = `dec_${randomUUID()}`;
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
      { id: previous, statement, at: start, recordedBy: "writer" },
      { id: next, statement: "Ripe too", at: end, recordedBy: "writer", by: "owner", basis: "stated", reason: "New variety", supersedes: previous },
    ],
  };
  const spec = join(root, DEFAULT_SPEC);
  put(spec, ROOT_FILE, JSON.stringify({ formatVersion: 1, claims: { [top]: { kind: "surface" }, [id]: record } }));
  put(spec, `claims/${path}`, `# ${top} — Bowl\n\n${prose}`);
  put(spec, checkFileOf(id), JSON.stringify({
    [id]: { ...bindingOf(record, prose), by: "reader", at: start, commit: "earlier", files: [{ path: "fruit.ts", state: "present", oid: "old" }], note: "private-note" },
    tests: { [id]: { named: ["green", "ripe", "yellow"], results: [
      { test: "green", state: "passing", revision: "earlier", day: interval.since },
      { test: "ripe", state: "failed", revision: "later", day: interval.until },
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
  const activity = async (q: SpecActivityQuery): Promise<SpecActivity> => {
    assert.equal(q.projectId, project.id);
    assert.equal(q.projectRoot, root);
    assert.deepEqual(q.promises.find((p) => p.id === id)?.code, ["fruit.ts"]);
    const actor = { key: "a1", kind: "parent" as const, label: "Chat" };
    const local = { statement: "Pear", basis: "stated" as const, at: start };
    return {
      read: "ok", interval, mappingGaps: [], actors: [], unread: [],
      rows: [{ id: "edit", promise: id, promiseTitle: "Pear", actor, edit: { at: start, tool: "write", path: "fruit.ts" }, classification: "unknown" }],
      decisions: [
        { ...local, id: "d1", promise: null, ask: "private-ask" },
        { ...local, id: "d2", promise: id + "s" },
        { ...local, id: "d3", promise: null, at: end, statement: "private-outside" },
        { ...local, id: "d4", promise: id, statement: "private-local" },
        { ...local, id: "d5", promise: null, legacy: true, statement: "private-legacy" },
      ],
    };
  };
  const view = await readSpecView(project, interval, undefined, activity);
  assert.doesNotMatch(JSON.stringify(view), /private-/);
  assert.deepEqual(view.unlinked, { read: "ok", hasOutsidePeriod: true });
  assert.equal(view.decisions.find((d) => d.id === "d5")?.statementGap, "legacy");
  assert.deepEqual(view.decisions.slice(2).map((d) => d.unlinked), ["names-no-promise", "promise-not-in-spec", "names-no-promise"]);
  assert.deepEqual(view.decisions.slice(0, 2).map((d) => [d.basis, d.inPeriod, d.supersedes]), [["unknown", true, undefined], ["stated", false, previous]]);
  assert.deepEqual(view.promises.find((p) => p.id === top)?.decisionIds, []);
  assert.equal(view.promises.find((p) => p.id === top)?.testState, "none-linked");
  assert.equal(view.promises.find((p) => p.id === id)?.testState, "partial");
  assert.deepEqual(view.tests.map((t) => [t.name, t.state, t.results[0]?.revision]), [["green", "stale", "earlier"], ["ripe", "stale", "later"], ["yellow", "missing", undefined]]);
  for (const c of [...view.snapshot, ...view.events]) assert.ok(c.definition && c.denominatorLabel);
  assert.deepEqual(view.snapshot.map((c) => [c.id, c.denominator, c.rows]), [
    ["promises", 2, [id, top]], ["checked", 2, [id]], ["with-decisions", 2, [id]], ["with-tests", 2, [id]],
  ]);
  assert.deepEqual(view.events.map((c) => [c.id, c.denominator, c.rows]), [
    ["decisions", 2, [previous]], ["unlinked", 4, ["d1", "d2", "d5"]], ["results", 2, [view.tests[0]!.results[0]!.id]], ["edits", 1, ["edit"]],
  ]);
});

test("absent, empty, unreadable and not-read are distinct; a linked directory cannot supply another project's evidence", async () => {
  const root = folder(), other = folder();
  fixture(other, "Never show this");
  const read = () => readSpecView({ root, id: randomUUID() }, interval, undefined, async () => { throw new Error("private-session"); });
  assert.equal((await read()).state, "no-spec");
  put(root, `${DEFAULT_SPEC}/${ROOT_FILE}`, JSON.stringify({ claims: {} }));
  const empty = await read();
  assert.equal(empty.state, "no-records");
  assert.deepEqual(empty.events.map((c) => c.rows), [[], null, [], null]);
  assert.ok(empty.events.every((c) => c.why));
  assert.doesNotMatch(JSON.stringify(empty), /private-session/);
  symlinkSync(join(other, DEFAULT_SPEC, "checks"), join(root, DEFAULT_SPEC, "checks"));
  await assert.rejects(read(), { status: 409 });
  rmSync(join(root, DEFAULT_SPEC), { recursive: true });
  symlinkSync(join(other, DEFAULT_SPEC), join(root, DEFAULT_SPEC));
  await assert.rejects(read(), { status: 409 });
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
