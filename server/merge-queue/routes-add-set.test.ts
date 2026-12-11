// Land All in the Worktrees box (merge.add-set): the user's own click queues the ready worktrees as one set, in the
// order the confirm showed, all or none; nothing else may send it, and no agent's tool lists it. Real git underneath
// (queue-kit.ts); the run is a stand-in and the queue is paused, so nothing lands.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Caller } from "../project-services/engine";
import { mergeToolParams, sessionVerbsTool } from "../project-services/tools";
import { merger } from "./routes";
import { makeKit } from "./testing/queue-kit";

const op: Caller = { kind: "operator" };

function setup() {
  const k = makeKit();
  const thread = "thread-1";
  const call = merger({
    queues: k.queues,
    served: { isOff: () => false, isListed: () => true, served: async () => true, bareView: async () => { throw new Error("every root here is served"); } },
    rootOf: async (p) => (p.startsWith(k.repo.scratch) ? k.repo.root : null),
    isThreadChat: (root, sid) => root === k.repo.root && sid === thread,
  });
  const session = (id: string): Caller => ({ kind: "session", id, root: k.repo.root, own: [] });
  return { k, call, thread: session(thread), chat: session("chat-1") };
}

describe("Land All (merge.add-set)", () => {
  test("in order: one set in the order given (not the order made), each strict, each at the commit shown", async () => {
    const { k, call } = setup();
    try {
      await call("merge.pause", { project: k.repo.root, why: "lining up" }, op);
      const z = k.repo.branch("feat/z", { "z.txt": "z\n" });
      await call("merge.add", { checkout: z.path }, op);
      const a = k.repo.branch("feat/a", { "a.txt": "a\n" });
      const b = k.repo.branch("feat/b", { "b.txt": "b\n" });
      const r = await call("merge.add-set", { checkouts: [b.path, a.path], commits: [b.head, a.head], strict: true }, op);
      assert.equal(r.ok, true, r.error?.message);
      assert.deepEqual(r.merge!.entries!.map((e) => [e.branch, e.commit, e.approval.order, e.approval.set?.order, e.approval.set?.place, e.approval.set?.size, e.approval.by]), [
        ["feat/b", b.head, "strict", "in-order", 1, 2, "land-button"],
        ["feat/a", a.head, "strict", "in-order", 2, 2, "land-button"],
      ]);
      // After the branch already in line; each with its place, like any set.
      assert.deepEqual(r.merge!.view!.waiting.map((w) => [w.branch, w.lands?.place, w.lands?.after]), [
        ["feat/z", 1, undefined],
        ["feat/b", 2, "feat/z"],
        ["feat/a", 3, "feat/b"],
      ]);
    } finally {
      await k.done();
    }
  });

  test("any order: one set, none strict", async () => {
    const { k, call } = setup();
    try {
      await call("merge.pause", { project: k.repo.root, why: "lining up" }, op);
      const a = k.repo.branch("feat/a", { "a.txt": "a\n" });
      const b = k.repo.branch("feat/b", { "b.txt": "b\n" });
      const r = await call("merge.add-set", { checkouts: [a.path, b.path] }, op);
      assert.equal(r.ok, true, r.error?.message);
      assert.deepEqual(r.merge!.entries!.map((e) => [e.branch, e.approval.order, e.approval.set?.order]), [
        ["feat/a", undefined, "any"],
        ["feat/b", undefined, "any"],
      ]);
    } finally {
      await k.done();
    }
  });

  test("all or none: a branch that can't be queued refuses the set, naming it and why; nothing is queued", async () => {
    const { k, call } = setup();
    try {
      await call("merge.pause", { project: k.repo.root, why: "lining up" }, op);
      const a = k.repo.branch("feat/a", { "a.txt": "a\n" });
      const t = k.repo.branch("feat/t", { "t.txt": "t\n" }, { message: "TEMP wip" });
      const r = await call("merge.add-set", { checkouts: [a.path, t.path], strict: true }, op);
      assert.equal(r.ok, false);
      assert.match(r.error!.message, /^feat\/t can't be queued: .*TEMP.*None of the 2 branches was queued\.$/);
      const v = await call("merge.status", { project: k.repo.root }, op);
      assert.deepEqual([...v.merge!.view!.waiting, ...v.merge!.view!.needsYou, ...v.merge!.view!.needsFix].map((e) => e.branch), []);
    } finally {
      await k.done();
    }
  });

  test("the request itself: two or more worktrees, one commit each when commits are named, all in this project", async () => {
    const { k, call } = setup();
    try {
      const a = k.repo.branch("feat/a", { "a.txt": "a\n" });
      const b = k.repo.branch("feat/b", { "b.txt": "b\n" });
      assert.match((await call("merge.add-set", { checkouts: [a.path] }, op)).error!.message, /two or more worktrees/);
      assert.match((await call("merge.add-set", { checkouts: [a.path, b.path], commits: [a.head] }, op)).error!.message, /one commit per worktree/);
      assert.equal((await call("merge.add-set", { checkouts: [a.path, "/elsewhere/feat-c"] }, op)).error!.code, "not-found");
    } finally {
      await k.done();
    }
  });

  test("only the user's own click: a chat's script, a card's command, a request not from the page, the merge thread and a chat are refused; nothing is queued", async () => {
    const { k, call, thread, chat } = setup();
    try {
      await call("merge.pause", { project: k.repo.root, why: "lining up" }, op);
      const a = k.repo.branch("feat/a", { "a.txt": "a\n" });
      const b = k.repo.branch("feat/b", { "b.txt": "b\n" });
      for (const who of [{ kind: "operator", fromChat: true } as Caller, { kind: "operator", fromCard: true } as Caller, { kind: "operator", notPage: true } as Caller, thread, chat]) {
        const r = await call("merge.add-set", { checkouts: [a.path, b.path] }, who);
        assert.equal(r.ok, false, JSON.stringify(who));
        assert.equal(r.error!.code, "forbidden", JSON.stringify(who));
      }
      const v = await call("merge.status", { project: k.repo.root }, op);
      assert.equal(v.merge!.view!.waiting.length, 0);
    } finally {
      await k.done();
    }
  });

  test("no agent's tool lists it: not the merge thread's, not a chat's", () => {
    const enumOf = (p: unknown) => (p as { properties: { verb: { enum: string[] } } }).properties.verb.enum;
    assert.ok(!enumOf(mergeToolParams()).includes("merge.add-set"));
    assert.ok(enumOf(mergeToolParams()).includes("merge.add"), "the check can fail: the enum holds the other merge verbs");
    const chatTool = sessionVerbsTool(() => {
      throw new Error("not called");
    });
    assert.ok(!enumOf(chatTool.parameters).includes("merge.add-set"));
    assert.ok(enumOf(chatTool.parameters).includes("merge.status"));
  });
});
