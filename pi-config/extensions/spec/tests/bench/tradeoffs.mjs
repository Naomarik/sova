// A small, paired retrieval probe, not replay and not a model or UI benchmark.
// From the repo root, archive the old pi-config/extensions/spec/core into .cache/base,
// then: node pi-config/extensions/spec/tests/bench/tradeoffs.mjs .cache/base/pi-config/extensions/spec/core
// Only use trusted copies of the CLI. Both read the same disposable project, with no Git history.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { writeSpec } from "../spec-fixture.mjs";

if (process.argv.length !== 3) throw new Error("expected the baseline core directory");
const before = resolve(process.argv[2], "sova-spec.mjs");
const after = fileURLToPath(new URL("../../core/sova-spec.mjs", import.meta.url));
const id = n => `dec_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const choice = (n, statement, details) => ({ id: id(n), at: `2026-05-0${n}`, recordedBy: "writer", statement, ...details });
const retry = choice(1, "Never retry charges.", { basis: "stated", by: "Pat", reason: "Bank callbacks may arrive twice." });
const expiry = choice(2, "Keep receipts forever.", { basis: "stated", by: "Kim", reason: "Resolve archived disputes." });
const retention = choice(3, "Erase receipts after seven years.", { basis: "stated", by: "Pat", reason: "Limit financial exposure.", supersedes: expiry.id });
const alerts = choice(4, "Send a daily digest.", { basis: "accepted-recommendation", by: "Kim" });
const receipt = "§shop.orders/receipts", charge = "§shop.orders/charges", mail = "§shop.orders/alerts";
const record = (...decisions) => ({ kind: "behavior", authority: "accepted", requires: [], decisions });
const fixture = {
  layout: 2,
  claims: { "shop/orders.md": `# §shop/orders — Orders

Order management for the shop.

## ${charge} — Card charges

Failed card charges require manual review. No automatic retries.

## ${receipt} — Receipt retention

Delete stored receipts after seven years.

## ${mail} — Order alerts

Order alerts go into a single daily email digest.
` },
  records: {
    "§shop/orders": { kind: "surface", authority: "accepted", requires: [charge, receipt, mail] },
    [charge]: record(retry), [receipt]: record(expiry, retention), [mail]: record(alerts),
  },
};
// Each task gives a search and a rephrase if there are no results. The answer key below
// scores what came back; it never picks a search result or decides when to stop.
const tasks = [
  ["failed card charges", null, charge, "No automatic retries.", 1, { reason: "Bank callbacks may arrive twice.", by: "Pat" }],
  ["bank callbacks twice", "failed card charges", charge, "No automatic retries.", 1, { reason: "Bank callbacks may arrive twice.", by: "Pat" }],
  ["stored receipts retention", null, receipt, "Delete stored receipts after seven years.", 3, { reason: "Limit financial exposure.", by: "Pat" }],
  ["resolve archived disputes", "stored receipts retention", receipt, "Delete stored receipts after seven years.", 3, { reason: "Limit financial exposure.", by: "Pat" }],
  ["daily email digest", null, mail, "single daily email digest.", 4, { basis: "accepted-recommendation", reason: undefined, rationale: undefined }],
];
// The older CLI would reject new fields: keep these separate from the paired results.
const newTasks = [
  ["avoid inbox fatigue", "daily email digest", mail, "single daily email digest.", 4, { by: "Kim", reason: undefined, recommendation: "Daily digest", rationale: "Avoid inbox fatigue.", recommendedBy: "example/planner" }],
  ["concurrent ledger writes", "failed card charges", charge, "No automatic retries.", 5, { basis: "delegated", by: undefined, reason: "Avoid concurrent ledger writes.", reasonBy: "example/builder", decidedByModel: "example/builder" }],
  ["stored receipts retention", null, receipt, "Delete stored receipts after seven years.", 3, { reason: "Limit financial exposure.", by: "Pat", reasonBy: "Pat", recommendation: "Ten years", rationale: "Cover late appeals." }],
];
const root = mkdtempSync(join(tmpdir(), "tradeoffs-"));
function run(cli, ...args) {
  const result = spawnSync(process.execPath, [cli, ...args, "--root", root, "--json"], {
    cwd: root, env: { HOME: root, PATH: process.env.PATH, GIT_CEILING_DIRECTORIES: root },
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !(result.status === 1 && args[0] === "where")) throw new Error(`${result.stderr}${result.stdout}`);
  return result.stdout;
}
function probe(cli, [query, fallback, owner, rule, current, expected]) {
  let calls = 0, bytes = 0;
  const start = performance.now();
  function request(...args) {
    const output = run(cli, ...args);
    calls++; bytes += output.length;
    return JSON.parse(output);
  }
  const search = words => request("where", ...words.split(" ")).lines.find(row => row.id)?.id;
  const first = search(query);
  const hit = first || (fallback && search(fallback));
  const passage = hit && request("read", hit).items[0];
  const ms = performance.now() - start;
  const decisions = passage?.decisions ?? [];
  // One current choice per fixture. Treat returning a superseded answer as current as a
  // mistaken reversal. Separately count exposure to it in the first slot (not an action).
  const replaced = new Set(decisions.map(d => d.supersedes).filter(Boolean));
  const answer = decisions.find(d => !replaced.has(d.id));
  const stale = d => owner === receipt && d?.id === id(2);
  const found = passage?.id === owner && passage.text.includes(rule);
  return { firstHit: first === owner, rule: found,
    why: found && answer?.id === id(current) && Object.entries(expected).every(([key, value]) => answer[key] === value),
    reversal: stale(answer), staleFirst: stale(decisions[0]), calls, bytes, ms };
}
function report(label, rows) {
  const sum = key => rows.reduce((n, row) => n + Number(row[key]), 0);
  const totals = Object.fromEntries(Object.keys(rows[0]).map(key => [key, Math.round(sum(key))]));
  console.log(JSON.stringify({ label, tasks: rows.length, ...totals }));
}
try {
  writeSpec(root, fixture);
  const old = [], now = [];
  // Alternate order to avoid always charging one arm for the first lookup.
  for (const [i, task] of tasks.entries()) {
    const pair = [[old, before], [now, after]];
    for (const [rows, cli] of i % 2 ? pair.reverse() : pair) rows.push(probe(cli, task));
  }
  report("baseline", old);
  report("candidate", now);
  // Separate size check. 24 consecutive choices, all but the most recent replaced.
  const chain = Array.from({ length: 24 }, (_, i) => ({
    ...retention, id: id(i + 10), statement: `Erase receipts after ${i === 23 ? 7 : i + 10} years.`,
    supersedes: i ? id(i + 9) : undefined,
  }));
  fixture.records[receipt] = record(...chain);
  writeSpec(root, fixture);
  for (const [label, cli] of [["baseline", before], ["candidate", after]]) {
    const bytes = owner => run(cli, "read", owner).length;
    console.log(JSON.stringify({ label, readBytes: { none: bytes("§shop/orders"), one: bytes(charge), chain: bytes(receipt) } }));
  }
  fixture.records[mail] = record({ ...alerts, recommendation: "Daily digest", rationale: "Avoid inbox fatigue.", recommendedBy: "example/planner" });
  fixture.records[charge] = record(choice(5, "Never retry charges.", { basis: "delegated", reason: "Avoid concurrent ledger writes.", reasonBy: "example/builder", decidedByModel: "example/builder" }));
  fixture.records[receipt] = record(expiry, { ...retention, reasonBy: "Pat", recommendation: "Ten years", rationale: "Cover late appeals." });
  writeSpec(root, fixture);
  report("candidate only: new attribution", newTasks.map(task => probe(after, task)));
} finally {
  rmSync(root, { recursive: true, force: true });
}
