// Run: pnpm test:int server/read-only-requests.integration.test.ts
// A page's status polls (the Merge Queue, Releases and Deploy tabs, a project's Running Copies) and each window's
// Time Spent report are POSTs that only read: on a real server, each sent 10 times leaves the idle read-out's
// count of every-row bumps (`sessionsChanged`) and its by-line map where they were (§app.session-list/listing-reuse,
// server/read-only-requests.ts). The control: a writing verb through the same route, with the same token, does bump
// (so the read-out sees this route at all), and a request the gate refused would show as 401/403, never as quiet.
// Seen to fail with readOnlyRequest answering false (every read POST bumped twice: 240 bumps).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { startHermeticServer } from "./testing/hermetic-server";

const READ_VERBS = ["status", "logs", "doctor", "merge.status", "merge.logs", "merge.events", "release.status", "release.logs", "deploy.status", "deploy.logs", "deploy.check"];
/** Answered ok on a plain repository with no setup: proof the request reached its verb, not only the gate. */
const OK_ON_A_PLAIN_REPO = ["status", "merge.status", "release.status"];

test("read-only POSTs sent 10 times each bump no list; a writing verb through the same route does", async () => {
  const server = await startHermeticServer();
  try {
    const headers = { "x-sova-token": server.token, "content-type": "application/json" };
    const idle = async () => {
      const r = await fetch(`${server.base}/api/monitor/idle`, { headers });
      assert.equal(r.status, 200, "the idle read-out answers");
      return (await r.json()) as { changes: { sessionsChanged: number; storeCallers: Record<string, number> } };
    };
    const post = async (path: string, body: unknown) => {
      const r = await fetch(`${server.base}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
      assert.ok(r.status !== 401 && r.status !== 403, `${path}: let through the gate (${r.status})`);
      return { status: r.status, body: (await r.json().catch(() => null)) as { ok?: boolean } | null };
    };
    const root = join(server.work, "repo");
    mkdirSync(root, { recursive: true });
    for (const args of [["init", "-q", "-b", "master"], ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init"]])
      assert.equal(spawnSync("git", args, { cwd: root }).status, 0);
    assert.equal((await post("/api/projects", { root })).status, 201, "the project is added");

    // What adding the project set off (its organization's statechart step) settles first: two reads a second apart agree.
    let before = await idle();
    for (let settled = false, t = Date.now(); !settled; ) {
      assert.ok(Date.now() - t < 20_000, "the server settles after the project is added");
      await new Promise((r) => setTimeout(r, 1000));
      const again = await idle();
      settled = JSON.stringify(again.changes) === JSON.stringify(before.changes);
      before = again;
    }
    for (const verb of READ_VERBS)
      for (let i = 0; i < 10; i++) {
        const r = await post(`/api/project-services/${verb}`, { project: root });
        if (OK_ON_A_PLAIN_REPO.includes(verb)) assert.equal(r.body?.ok, true, `${verb}: answered ok`);
      }
    for (let i = 0; i < 10; i++) await post("/api/time-spent/report", { path: join(server.agentDir, "sessions", "none.jsonl"), v: 1 });
    const after = await idle();
    assert.equal(after.changes.sessionsChanged - before.changes.sessionsChanged, 0, "no every-row bump");
    assert.deepEqual(after.changes.storeCallers, before.changes.storeCallers, "no bump from any line");

    // The control: a writing verb, refused or not, bumps before it runs and once it answered.
    await post("/api/project-services/teardown", { project: root, instance: "none" });
    const control = await idle();
    assert.ok(control.changes.sessionsChanged - after.changes.sessionsChanged >= 2, "a writing verb bumps");
  } finally {
    await server.stop();
  }
});
