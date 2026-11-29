import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { describe, test } from "node:test";
import { SWITCHED_OFF } from "./queue";
import type { QueueFile } from "./store";
import { inLineOf, RELEASE_OPEN_WORDS, SAVE_WAITS_WORDS, setSwitchOffDepsForTest, switchBlocked, turnOff } from "./switch-off";
import { makeKit, sh, until, untilAborted } from "./testing/queue-kit";

/** A kit whose queues and releases switch-off.ts reads. */
function kitWith(open: { tag?: string; state: string } | null = null, switchedOn?: () => boolean) {
  const k = makeKit(switchedOn ? { deps: { switchedOn } } : {});
  setSwitchOffDepsForTest({ queues: () => k.queues, openRelease: () => open });
  return {
    k,
    async done() {
      setSwitchOffDepsForTest(null);
      await k.done();
    },
  };
}

describe("turning a project's merge queue off (al_1 q2)", () => {
  test("the running check stops, every branch in line leaves it as 'merge queue switched off', each chat is told once, landed history stays, nothing of a branch is deleted, and the queue unloads", async () => {
    const { k, done } = kitWith();
    try {
      const q = await k.q();
      k.repo.branch("feat/landed", { "l.txt": "l\n" });
      const l = await q.add({ branch: "feat/landed", by: "land-button", session: "s0" });
      await until(async () => (await k.entry(l.entry.id)).state === "landed", "the first branch landed");
      k.run.set((input) => untilAborted(input));
      const a = k.repo.branch("feat/a", { "a.txt": "a\n" });
      k.repo.branch("feat/b", { "b.txt": "b\n" });
      const before = k.repo.head();
      const ea = await q.add({ branch: "feat/a", by: "land-button", session: "s1" });
      const eb = await q.add({ branch: "feat/b", by: "land-button", session: "s2" });
      await until(() => k.run.inputs.length === 2, "a's run");
      assert.deepEqual(await inLineOf(k.repo.root), { waiting: 1, checking: 1, branches: ["feat/a", "feat/b"] });
      k.notices.length = 0;

      assert.deepEqual(await turnOff(k.repo.root), { removed: 2 });
      assert.equal(k.queues.peek(k.repo.root), null, "the queue is unloaded");
      assert.deepEqual(
        k.notices.map((n) => [n.kind, n.branch, n.session]),
        [
          ["switched-off", "feat/a", "s1"],
          ["switched-off", "feat/b", "s2"],
        ],
        "each branch's chat is told once",
      );
      assert.equal(k.repo.head(), before, "master stays where it was");
      assert.ok(existsSync(a.path), "the branch's folder stays");
      assert.equal(sh(k.repo.root, "rev-parse", "refs/heads/feat/a"), a.head, "its commits stay");

      // Read afresh from its records: nothing comes back into line.
      for (const id of [ea.entry.id, eb.entry.id]) {
        const e = await k.entry(id);
        assert.equal(e.state, "cancelled");
        assert.equal(e.reason, SWITCHED_OFF);
        assert.equal(e.standing, undefined, "its standing Land ended");
      }
      assert.equal((await k.entry(l.entry.id)).state, "landed", "landed history stays");
      const pq = await k.q();
      assert.equal(pq.store.readRun(k.run.inputs[1]!.runId)!.verdict, "cancelled", "the running check was stopped");
      await pq.idle();
      assert.equal(k.run.inputs.length, 2, "nothing runs after the reload");
    } finally {
      await done();
    }
  });

  test("a branch a cut-short turn-off left in line on disk: an off queue starts no run for it, the turn-off (run again before turning on) removes it, and on again nothing resumes", async () => {
    let on = true;
    const { k, done } = kitWith(null, () => on);
    try {
      const q = await k.q();
      await q.pause("held");
      k.repo.branch("feat/a", { "a.txt": "a\n" });
      const { entry } = await q.add({ branch: "feat/a", by: "land-button", session: "s1" });
      // The server stops with the switch already off and the entry still in line.
      await k.queues.unload(k.repo.root);
      on = false;
      const runs = k.run.inputs.length;
      const loaded = await k.q();
      await loaded.resume();
      await loaded.idle();
      assert.equal(k.run.inputs.length, runs, "an off queue starts no run");
      await k.queues.unload(k.repo.root);
      assert.deepEqual(await turnOff(k.repo.root), { removed: 1 }, "found on disk, removed");
      assert.equal(k.queues.peek(k.repo.root), null);
      on = true;
      const back = await k.q();
      await back.idle();
      assert.equal(back.entry(entry.id)!.state, "cancelled");
      assert.equal(k.run.inputs.length, runs, "nothing resumes once on");
    } finally {
      await done();
    }
  });

  test("with nothing loaded there is nothing in line and nothing to remove (no queue is loaded to answer)", async () => {
    const { k, done } = kitWith();
    try {
      assert.deepEqual(await inLineOf(k.repo.root), { waiting: 0, checking: 0, branches: [] });
      assert.deepEqual(await turnOff(k.repo.root), { removed: 0 });
      assert.equal(k.queues.peek(k.repo.root), null);
    } finally {
      await done();
    }
  });

  test("refused while a release is open or a settings save waits; otherwise not", async () => {
    const open = kitWith({ tag: "v1.2.0", state: "checking" });
    try {
      assert.equal(await switchBlocked(open.k.repo.root), RELEASE_OPEN_WORDS);
    } finally {
      await open.done();
    }
    const { k, done } = kitWith();
    try {
      assert.equal(await switchBlocked(k.repo.root), null, "nothing loaded, nothing open");
      const q = await k.q();
      assert.equal(await switchBlocked(k.repo.root), null);
      const file = (q as unknown as { q: QueueFile }).q;
      file.pendingSave = { at: new Date().toISOString(), changes: {} };
      assert.equal(await switchBlocked(k.repo.root), SAVE_WAITS_WORDS);
      file.pendingSave = { at: new Date().toISOString(), changes: {}, failed: "it couldn't be made" };
      assert.equal(await switchBlocked(k.repo.root), null, "a failed save waits for nothing");
    } finally {
      await done();
    }
  });
});
