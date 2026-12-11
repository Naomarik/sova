// Run: pnpm test server/read-only-requests.test.ts
// Which POSTs only read, so they start no session listing afresh (server/read-only-requests.ts, used by server/app.ts,
// §app.session-list/listing-reuse): over every project verb there is, a verb is let through only when it is a read
// (status, logs, doctor, merge.status/logs/events/history/live, release.status/logs, deploy.status/logs/check), keyed by the
// verb itself; the Time Spent report too; any other method, path or a path that only starts like one, never. Its run on
// a real server, with the read-out's counters, is read-only-requests.integration.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEPLOY_VERBS, MERGE_VERBS, RELEASE_VERBS, VERBS } from "../shared/project-contract";
import { readOnlyRequest } from "./read-only-requests";

const READS = new Set(["status", "logs", "doctor", "merge.status", "merge.logs", "merge.events", "merge.history", "merge.live", "release.status", "release.logs", "deploy.status", "deploy.logs", "deploy.check"]);

test("a project verb's POST is read-only exactly when the verb only reads", () => {
  const all = [...VERBS, ...DEPLOY_VERBS, ...MERGE_VERBS, ...RELEASE_VERBS];
  for (const verb of READS) assert.ok(all.includes(verb as never), `${verb} is a verb`);
  for (const verb of all) assert.equal(readOnlyRequest("POST", `/api/project-services/${verb}`), READS.has(verb), verb);
});

test("only a POST to the exact route: never another method, a longer path or a look-alike", () => {
  assert.equal(readOnlyRequest("POST", "/api/time-spent/report"), true, "a window's time report");
  for (const [method, path] of [
    ["PUT", "/api/project-services/status"],
    ["DELETE", "/api/project-services/status"],
    ["PUT", "/api/time-spent/report"],
    ["POST", "/api/project-services/status/x"],
    ["POST", "/api/project-services/"],
    ["POST", "/api/project-services/statuses"],
    ["POST", "/api/project-services-x/status"],
    ["POST", "/peer/abc/api/project-services/status"],
    ["POST", "/api/time-spent/report/x"],
    ["POST", "/api/project-services/%E0%A4%A"],
  ])
    assert.equal(readOnlyRequest(method!, path!), false, `${method} ${path}`);
});
