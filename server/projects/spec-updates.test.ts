import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULT_SPEC, ROOT_FILE } from "../../pi-config/extensions/spec/core/layout.mjs";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "spec-updates-")));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
const agent = join(tmp, "agent");
process.env.PI_CODING_AGENT_DIR = agent;
mkdirSync(agent, { recursive: true });
const { readRuleUpdates, readSessionLandings, readSessionsLandings } = await import("./spec-updates");
const { projectKey } = await import("../merge-queue/store");
const { stateRoot } = await import("../state-root");

const interval = { since: "2024-02-01", until: "2024-03-01", bounds: "[)" as const };
const wide = { since: "2024-02-01", until: "2024-03-10", bounds: "[)" as const };
const top = "§" + "fruit/bowl", id = "§" + "fruit.bowl/pear", extra = "§" + "fruit.bowl/plum";
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const put = (file: string, body: string) => {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, body);
};
const folder = () => mkdtempSync(join(tmp, "project-"));
const historyFile = (root: string, month: string) => join(stateRoot(), "merge-queue", projectKey(root), "history", `${month}.jsonl`);

/** A landing's history row: the queue's own optional session id, and the two revisions it landed between. */
const landing = (entry: string, at: string, from: string, revision: string, session?: string) =>
  JSON.stringify({ id: entry, finalAt: at, state: "landed", entry: { ...(session !== undefined && { session }), landed: { at, from, sha: revision } } });

/**
 * Write the spec tree and its mapped file, then commit both. `words.top` changes only the top promise's
 * wording; `words.id` only the behavior promise's. A commit always touches fruit.ts, so a landing's diff
 * touches both promises' mapped code. `withExtra` adds a third behavior promise mapping the same file.
 */
function commit(root: string, words: { top?: string; id?: string; extra?: string }, withExtra = false, files: Record<string, string> = { "fruit.ts": "text" }): string {
  const claims: Record<string, { kind: string; code: string[] }> = {
    [top]: { kind: "surface", code: ["fruit.ts"] },
    [id]: { kind: "behavior", code: ["fruit.ts"] },
    ...(withExtra ? { [extra]: { kind: "behavior", code: ["fruit.ts"] } } : {}),
  };
  put(join(root, `${DEFAULT_SPEC}/${ROOT_FILE}`), JSON.stringify({ claims }));
  put(join(root, `${DEFAULT_SPEC}/claims/fruit/bowl.md`),
    `# ${top} — Bowl\n\n${words.top ?? ""}\n\n## ${id} — Pear\n\n${words.id ?? ""}\n${withExtra ? `\n## ${extra} — Plum\n\n${words.extra ?? ""}\n` : ""}`);
  for (const [rel, body] of Object.entries(files)) put(join(root, rel), body);
  git(root, "add", "-f", DEFAULT_SPEC, ...Object.keys(files));
  git(root, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "commit");
  return git(root, "rev-parse", "HEAD");
}

function project(): string {
  const root = folder();
  git(root, "init", "-q");
  return root;
}

test("one landing touching two promises keeps the pair table and its denominator, and counts once as a landing and once for its session", async () => {
  const root = project();
  const old = commit(root, { id: "Old" }, false, { "fruit.ts": "Old" });
  const next = commit(root, { id: "New" }, false, { "fruit.ts": "New" });
  const session = randomUUID(), other = randomUUID();
  put(historyFile(root, "2024-02"), landing("mq_one", "2024-02-29T01:00:00.000Z", old, next, session));

  const metric = await readRuleUpdates(root, interval, true);
  assert.ok(metric.read === "ok");
  assert.equal(metric.denominator, 2, "the pair table keeps one denominator unit per landing and touched promise");
  assert.deepEqual(metric.landings.map((r) => [r.promise, r.state]), [[top, "neutral"], [id, "updated"]]);
  assert.deepEqual(metric.buckets.map((b) => [b.id, b.rows.length]), [["updated", 1], ["neutral", 1], ["unknown", 0]]);
  const distinct = metric.distinctLandings;
  assert.ok(distinct);
  assert.deepEqual(
    [distinct.total, distinct.updated, distinct.neutral, distinct.unknown],
    [1, 1, 0, 0],
    "one landing that changed one touched promise's wording is updated once, not twice and not one updated plus one neutral",
  );
  assert.match(distinct.definition, /once per landing/);
  assert.match(distinct.denominatorLabel, /landed changes/);
  assert.doesNotMatch(JSON.stringify(metric), new RegExp(session), "no queue session id reaches the project read");

  const mine = await readSessionLandings(root, session, true);
  assert.ok(mine.state === "linked");
  assert.equal(mine.denominator, 1, "the session counts one distinct landing, not one per promise");
  assert.deepEqual(mine.counts, { updated: 1, neutral: 0, unknown: 0 });
  assert.equal(mine.landings.length, 1);
  assert.equal(mine.landings[0]!.updated, true);
  assert.deepEqual(mine.landings[0]!.promises.map((p) => [p.id, p.changed]), [[top, false], [id, true]]);
  assert.doesNotMatch(JSON.stringify(mine), new RegExp(session), "no session id on the session read either");
  assert.doesNotMatch(JSON.stringify(mine), new RegExp(tmp.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "no host path");

  const elsewhere = await readSessionLandings(root, other, true);
  assert.ok(elsewhere.state === "unknown");
  assert.match(elsewhere.why, /No landed change names this session/);
  assert.equal("landings" in elsewhere, false, "an unlinked session is not a zero-row linked answer");

  const batch = await readSessionsLandings(root, [session, other], true);
  assert.deepEqual([...batch.keys()], [session, other]);
  assert.equal(batch.get(session)?.state, "linked");
  assert.equal(batch.get(other)?.state, "unknown");

  const remote = await readSessionLandings(root, session, false);
  assert.ok(remote.state === "not-read");
  assert.ok(remote.why);
});

test("distinct landings count the same landings across sessions, while each session reads only its exact id over all history", async () => {
  const root = project();
  const old = commit(root, { id: "Old" }, false, { "fruit.ts": "Old" });
  const next = commit(root, { id: "New" }, false, { "fruit.ts": "New" });
  const neutral = commit(root, { id: "New" }, false, { "fruit.ts": "code only" });
  const session = randomUUID(), parent = randomUUID(), worker = randomUUID();
  put(historyFile(root, "2024-02"), [
    landing("mq_bad_feb", "2024-02-27T01:00:00.000Z", next, "b".repeat(40)),
    landing("mq_none", "2024-02-28T01:00:00.000Z", next, neutral),
    landing("mq_feb", "2024-02-29T01:00:00.000Z", old, next, session),
  ].join("\n"));
  put(historyFile(root, "2024-03"), [
    landing("mq_mar", "2024-03-01T01:00:00.000Z", next, neutral, session),
    landing("mq_bad", "2024-03-02T01:00:00.000Z", next, "a".repeat(40), session),
    landing("mq_parent", "2024-03-03T01:00:00.000Z", next, neutral, parent),
    landing("mq_none_mar", "2024-03-04T01:00:00.000Z", next, neutral),
    landing("mq_worker", "2024-03-05T01:00:00.000Z", next, neutral, worker),
  ].join("\n"));

  const metric = await readRuleUpdates(root, interval, true);
  assert.ok(metric.read === "ok");
  assert.equal(metric.denominator, 5, "the pair table counts the in-period landings' touched promises, unknown history included");
  const distinct = metric.distinctLandings;
  assert.ok(distinct);
  assert.deepEqual(
    [distinct.total, distinct.updated, distinct.neutral, distinct.unknown],
    [3, 1, 1, 1],
    "the distinct figure counts sessionless, unlinked and failed-history landings alike, outside any actor filter",
  );
  assert.doesNotMatch(JSON.stringify(metric), new RegExp(`${session}|${parent}|${worker}`), "no session id reaches the project read");

  const mine = await readSessionLandings(root, session, true);
  assert.ok(mine.state === "linked");
  assert.equal(mine.denominator, 3, "the session read covers the whole history, not the project's selected period");
  assert.deepEqual(mine.counts, { updated: 1, neutral: 1, unknown: 1 });
  assert.deepEqual(mine.landings.map((l) => l.updated), [true, false, null]);
  assert.deepEqual(mine.landings[0]!.promises.map((p) => p.changed), [false, true]);
  assert.match(mine.landings[2]!.why!, /history couldn't be read/);

  const parentRead = await readSessionLandings(root, parent, true);
  assert.ok(parentRead.state === "linked");
  assert.equal(parentRead.denominator, 1, "the parent never inherits the worker's landing");
  assert.deepEqual(parentRead.counts, { updated: 0, neutral: 1, unknown: 0 });
  const workerRead = await readSessionLandings(root, worker, true);
  assert.ok(workerRead.state === "linked", "an entry naming the worker is the worker's own, never its parent's");
  assert.equal(workerRead.denominator, 1);
  assert.deepEqual(workerRead.counts, { updated: 0, neutral: 1, unknown: 0 });

  const batch = await readSessionsLandings(root, [session, parent, worker], true);
  assert.equal(batch.get(session)?.state, "linked");
  assert.equal(batch.get(parent)?.state, "linked");
  assert.equal(batch.get(worker)?.state, "linked");

  put(historyFile(root, "2024-02"), landing("mq_feb", "2024-02-29T01:00:00.000Z", old, next, session) + "\nprivate-broken-line\n");
  const damaged = await readSessionLandings(root, session, true);
  assert.ok(damaged.state === "not-read");
  assert.match(damaged.why!, /couldn't be read/);
  assert.doesNotMatch(JSON.stringify(damaged), /private-broken-line/);
  const projectDamaged = await readRuleUpdates(root, interval, true);
  assert.ok(projectDamaged.read === "not-read");
});

test("a landing with no observed change and an unread promise is unknown; one observed change makes it updated", async () => {
  const root = project();
  const first = commit(root, { id: "Old" }, false, { "fruit.ts": "Old" });
  const added = commit(root, { id: "Old", extra: "Plum" }, true, { "fruit.ts": "New" });
  const changed = commit(root, { top: "Top words", id: "Old", extra: "Plum" }, true, { "fruit.ts": "Third" });
  const session = randomUUID();
  put(historyFile(root, "2024-02"), [
    landing("mq_unknown", "2024-02-20T01:00:00.000Z", first, added, session),
    landing("mq_updated", "2024-02-21T01:00:00.000Z", added, changed, session),
  ].join("\n"));

  const metric = await readRuleUpdates(root, wide, true);
  assert.ok(metric.read === "ok");
  const distinct = metric.distinctLandings;
  assert.ok(distinct);
  assert.deepEqual(
    [distinct.total, distinct.updated, distinct.neutral, distinct.unknown],
    [2, 1, 0, 1],
    "the landing that only added an unread promise is unknown, never neutral; the observed change is updated",
  );
  assert.equal(metric.denominator, 6, "the pair table keeps all six landing and promise rows");
  assert.deepEqual(metric.landings.map((r) => [r.promise, r.state]), [
    [top, "neutral"], [id, "neutral"], [extra, "unknown"],
    [top, "updated"], [id, "neutral"], [extra, "neutral"],
  ]);

  const mine = await readSessionLandings(root, session, true);
  assert.ok(mine.state === "linked");
  assert.deepEqual(mine.landings.map((l) => l.updated), [null, true]);
  assert.deepEqual(mine.landings[0]!.promises.map((p) => p.changed), [false, false, null]);
  assert.deepEqual(mine.landings[1]!.promises.map((p) => p.changed), [true, false, false]);
  assert.deepEqual(mine.counts, { updated: 1, neutral: 0, unknown: 1 });
  assert.equal(mine.denominator, 2);
});
