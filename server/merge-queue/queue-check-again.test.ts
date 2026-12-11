// Nothing to fix (§app.merge-queue/back-in-line, §app.merge-queue/needs-user "Check Again"): the branch's chat answers
// Can't because nothing on the branch needs fixing; the merge thread's check-again ruling or the user's own Check Again
// puts the entry back in line as it is, at the newest commit its Land covers. Its run counts one try, and failing the
// same way again stops it. Real git underneath (queue-kit.ts); the run is a stand-in whose verdict each test scripts.
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { checkAgainOffered, type MergeEntry } from "../../shared/merge-queue";
import type { ThreadEvent } from "./contract";
import type { Caller } from "../project-services/engine";
import { merger } from "./routes";
import { makeKit, until } from "./testing/queue-kit";

const withChat = async (k: ReturnType<typeof makeKit>, id: string) => until(async () => ((await k.entry(id)).state === "with-chat" ? k.entry(id) : null), `${id} back with its chat`);
const lastRequest = (e: MergeEntry) => e.requests![e.requests!.length - 1]!;

/** A kit whose merge thread takes the events `up` lets through (none: it isn't running). */
function kit(o: { thread?: (ev: ThreadEvent) => boolean } = {}) {
  const events: ThreadEvent[] = [];
  const thread = { up: o.thread ?? ((_ev: ThreadEvent) => false) };
  const k = makeKit({ deps: { draftsHash: () => ({ hash: "h1", names: ["x"] }), draftsFingerprint: () => "h1", docsCheck: () => ({ problems: [] }), thread: (ev) => (events.push(ev), thread.up(ev)) } });
  return { k, events, thread };
}

/** The routes as the page, a chat's script, a card, the thread and the branch's chat call them. */
function routesOf(k: ReturnType<typeof makeKit>) {
  return merger({
    queues: k.queues,
    served: { isOff: () => false, isListed: () => true, served: async () => true, bareView: async () => { throw new Error("every root here is served"); } },
    rootOf: async (p) => (p.startsWith(k.repo.scratch) ? k.repo.root : null),
    isThreadChat: (root, sid) => root === k.repo.root && sid === "thread-1",
    isReviewerChat: (sid) => sid === "reviewer-1",
  });
}
const session = (k: ReturnType<typeof makeKit>, id: string): Caller => ({ kind: "session", id, root: k.repo.root, own: [] });

describe("the merge thread's check-again", () => {
  test("after the chat's Can't that nothing needs fixing: back in line at the same commit, no try counted now, and it lands", async () => {
    const { k } = kit({ thread: (ev) => ev.kind === "chat-answer" });
    try {
      let runs = 0;
      k.run.set(() => (++runs === 1 ? { verdict: "failed", blame: "branch", why: "unit tests failed in alpha" } : {}));
      const q = await k.q();
      const b = k.repo.branch("feat/flaky", { "f.txt": "f\n" });
      const { entry } = await q.add({ branch: "feat/flaky", by: "land-button", session: "s1" });
      const back = await withChat(k, entry.id);
      assert.equal(back.tries?.used, 1, "the failed run counted try 1");
      // Nothing to rule on before the chat's Can't: check-again answers only a Can't.
      await assert.rejects(q.rule(entry.id, { ruling: "check-again", text: "flaky" }), /answers a chat's Can't/);
      assert.equal(checkAgainOffered(back), false, "no Check Again before the chat's Can't");
      await q.respond(lastRequest(back).id, "s1", { answer: "cant", text: "nothing to fix: the alpha test is flaky, it passes here 20 times out of 20" });
      const cant = await k.entry(entry.id);
      assert.equal(checkAgainOffered(cant), true, "Check Again once the chat answered Can't");
      await assert.rejects(q.rule(entry.id, { ruling: "check-again" }), /say why nothing on the branch needs fixing/);

      const e = await q.rule(entry.id, { ruling: "check-again", text: "the alpha failure is a timing flake, not in this branch's diff" });
      assert.equal(e.state, "queued", "back in line");
      assert.equal(e.commit, b.head, "as it is: the commit its Land covers");
      assert.equal(e.tries?.used, 1, "no try counted now: its run counts one if it fails");
      assert.equal(e.ruling, undefined, "the Can't is settled: no 'can't be settled without you' follows");
      assert.equal(e.decision, undefined);
      assert.ok(q.events({ entry: entry.id, limit: 50 }).events.some((x) => x.kind === "note" && x.note === "check-again" && x.by === "thread" && /Checking again · try 2 of 3/.test(x.why)), "recorded with its try");
      await until(async () => (await k.entry(entry.id)).state === "landed", "landed");
      assert.equal(runs, 2, "every check ran again");
    } finally {
      await k.done();
    }
  });

  test("failing the same way again stops it: Failed the same way twice, one run more", async () => {
    const { k } = kit({ thread: (ev) => ev.kind === "chat-answer" });
    try {
      let runs = 0;
      k.run.set(() => (runs++, { verdict: "failed", blame: "branch", why: "unit tests failed in alpha" }));
      const q = await k.q();
      k.repo.branch("feat/wrong-call", { "w.txt": "w\n" });
      const { entry } = await q.add({ branch: "feat/wrong-call", by: "land-button", session: "s1" });
      const back = await withChat(k, entry.id);
      await q.respond(lastRequest(back).id, "s1", { answer: "cant", text: "nothing to fix: flaky" });
      await q.rule(entry.id, { ruling: "check-again", text: "looks flaky" });
      const out = await until(async () => ((await k.entry(entry.id)).decision?.kind === "out-of-tries" ? k.entry(entry.id) : null), "stopped");
      assert.match(out.decision!.question, /Failed the same way twice/);
      assert.equal(out.tries?.used, 2, "the rerun counted one try");
      assert.equal(runs, 2, "a wrong call cost one run");
    } finally {
      await k.done();
    }
  });

  test("a different failure on the rerun goes back to the chat as try 2", async () => {
    const { k } = kit({ thread: (ev) => ev.kind === "chat-answer" });
    try {
      const whys = ["unit tests failed in alpha", "unit tests failed in beta"];
      let runs = 0;
      k.run.set(() => ({ verdict: "failed", blame: "branch", why: whys[runs++] ?? "again" }));
      const q = await k.q();
      k.repo.branch("feat/other-fail", { "o.txt": "o\n" });
      const { entry } = await q.add({ branch: "feat/other-fail", by: "land-button", session: "s1" });
      const back = await withChat(k, entry.id);
      await q.respond(lastRequest(back).id, "s1", { answer: "cant", text: "nothing to fix: flaky" });
      await q.rule(entry.id, { ruling: "check-again", text: "flake" });
      const again = await until(async () => {
        const x = await k.entry(entry.id);
        return x.state === "with-chat" && x.tries?.used === 2 ? x : null;
      }, "back with its chat at try 2");
      assert.deepEqual(again.standing?.phase === "with-chat" ? { try: again.standing.try, of: again.standing.of } : null, { try: 2, of: 3 });
    } finally {
      await k.done();
    }
  });

  test("a checked fix the pin never moved to (held by an uncommitted file, cleared since): checked again at that fix, never the old commit", async () => {
    const { k } = kit({ thread: (ev) => ev.kind === "fix" || ev.kind === "chat-answer" });
    try {
      const seen: string[] = [];
      let runs = 0;
      k.run.set((input) => (seen.push(input.commit), ++runs === 1 ? { verdict: "failed", blame: "branch", why: "unit tests failed" } : {}));
      const q = await k.q();
      const b = k.repo.branch("feat/held-fix", { "h.txt": "h\n" });
      const { entry } = await q.add({ branch: "feat/held-fix", by: "land-button", session: "s1" });
      const back = await withChat(k, entry.id);
      const fix = k.repo.commitOn(b.path, { "h.txt": "h fixed\n" }, "fix the test");
      writeFileSync(join(b.path, "scratch.txt"), "left over\n");
      const fixRq = lastRequest(back).id;
      await q.respond(fixRq, "s1", { answer: "fixed", commit: fix });
      await q.fixRuling(entry.id, fixRq, true, "");
      const held = await k.entry(entry.id);
      assert.equal(held.state, "with-chat", "held out of line by the uncommitted file");
      const blocked = lastRequest(held);
      assert.equal(blocked.kind, "blocked");
      await q.respond(blocked.id, "s1", { answer: "cant", text: "nothing on the branch to fix: the scratch file is gone now" });
      // Still there, it holds the fix as it held it before (the same holds as any requeued checked fix).
      const still = await q.rule(entry.id, { ruling: "check-again", text: "the fix was checked" });
      assert.equal(still.state, "with-chat", "the uncommitted file still holds it");
      assert.match(still.reason ?? "", /uncommitted file/);
      const blocked2 = lastRequest(still);
      assert.equal(blocked2.kind, "blocked", "the chat is told what still holds it");
      // Can't first (the timer's re-check waits while a Can't waits for the thread), then the file goes.
      await q.respond(blocked2.id, "s1", { answer: "cant", text: "nothing on the branch to fix: the scratch file is gone now" });
      rmSync(join(b.path, "scratch.txt"));
      const e = await q.rule(entry.id, { ruling: "check-again", text: "the fix was checked; the file is gone" });
      assert.equal(e.state, "queued");
      assert.equal(e.commit, fix, "the newest commit the Land covers: the checked fix");
      assert.equal(e.approval.commit, fix);
      assert.deepEqual(e.approval.fixes?.map((f) => [f.request, f.commit]), [[fixRq, fix]], "the Land carries the checked fix, once");
      await until(async () => (await k.entry(entry.id)).state === "landed", "landed");
      assert.equal(seen.at(-1), fix, "the run checked the fix");
    } finally {
      await k.done();
    }
  });
});

/** A failed run sent back, a fix commit `subject` that the thread checked, and the requeue held by its temporary subject:
 *  the chat then answers the blocked request Can't. */
async function heldTempFix(k: ReturnType<typeof makeKit>, branch: string) {
  let runs = 0;
  k.run.set(() => (++runs === 1 ? { verdict: "failed", blame: "branch", why: "unit tests failed" } : {}));
  const q = await k.q();
  const b = k.repo.branch(branch, { "t.txt": "t\n" });
  const { entry } = await q.add({ branch, by: "land-button", session: "s1" });
  const back = await withChat(k, entry.id);
  const fixRq = lastRequest(back).id;
  const fix = k.repo.commitOn(b.path, { "t.txt": "t fixed\n" }, "temp: wip");
  await q.respond(fixRq, "s1", { answer: "fixed", commit: fix });
  await q.fixRuling(entry.id, fixRq, true, "");
  const held = await k.entry(entry.id);
  assert.equal(held.state, "with-chat");
  assert.match(held.reason ?? "", /its commit is a temporary commit/);
  assert.equal(held.commit, b.head, "the pin never moved to the held fix");
  await q.respond(lastRequest(held).id, "s1", { answer: "cant", text: "nothing on the branch to fix" });
  return { q, entry, old: b.head, fix, runs: () => runs };
}

describe("a held checked fix stays held", () => {
  test("the thread's check-again over a fix held by its temporary commit subject: still with its chat, never queued or landed", async () => {
    const { k } = kit({ thread: (ev) => ev.kind === "fix" || ev.kind === "chat-answer" });
    try {
      const h = await heldTempFix(k, "feat/temp-thread");
      const e = await h.q.rule(h.entry.id, { ruling: "check-again", text: "looks flaky" });
      assert.equal(e.state, "with-chat");
      assert.match(e.reason ?? "", /its commit is a temporary commit/);
      assert.equal(e.standing?.phase, "waiting-fix");
      assert.equal(e.commit, h.old, "never pinned at the held fix");
      assert.equal(e.approval.fixes, undefined, "the Land carries no held fix");
      assert.equal(checkAgainOffered(e), false, "the Can't is settled: it waits for a fix");
      await new Promise((r) => setTimeout(r, 50));
      assert.equal((await k.entry(h.entry.id)).state, "with-chat");
      assert.equal(h.runs(), 1, "no run of the held fix");
    } finally {
      await k.done();
    }
  });

  test("the user's Check Again on \"can't be settled without you\" over the same held fix: still with its chat", async () => {
    const { k } = kit({ thread: (ev) => ev.kind === "fix" });
    try {
      const h = await heldTempFix(k, "feat/temp-user");
      assert.equal((await k.entry(h.entry.id)).decision?.cantSettle, true);
      const e = await h.q.answer(h.entry.id, "check-again");
      assert.equal(e.decision?.answered?.how, "check-again");
      assert.equal(e.state, "with-chat");
      assert.match(e.reason ?? "", /its commit is a temporary commit/);
      assert.equal(e.commit, h.old);
      await new Promise((r) => setTimeout(r, 50));
      assert.equal((await k.entry(h.entry.id)).state, "with-chat");
      assert.equal(h.runs(), 1);
    } finally {
      await k.done();
    }
  });
});

describe("the user's Check Again", () => {
  test("after the chat's Can't, the user's own click only: never a chat's script, a card, the thread or the branch's chat", async () => {
    const { k } = kit({ thread: (ev) => ev.kind === "chat-answer" });
    try {
      let runs = 0;
      k.run.set(() => (++runs === 1 ? { verdict: "failed", blame: "branch", why: "unit tests failed" } : {}));
      const call = routesOf(k);
      const q = await k.q();
      const b = k.repo.branch("feat/user-check", { "u.txt": "u\n" });
      const { entry } = await q.add({ branch: "feat/user-check", by: "land-button", session: "s1" });
      const back = await withChat(k, entry.id);
      const before = await call("merge.answer", { entry: entry.id, answer: "check-again" }, { kind: "operator" } as Caller);
      assert.equal(before.error?.code, "invalid-request", "not before the chat's Can't");
      await q.respond(lastRequest(back).id, "s1", { answer: "cant", text: "nothing to fix: the target fails it too" });
      for (const caller of [{ kind: "operator", fromChat: true } as Caller, { kind: "operator", fromCard: true } as Caller, { kind: "operator", notPage: true } as Caller, session(k, "thread-1"), session(k, "s1")]) {
        const r = await call("merge.answer", { entry: entry.id, answer: "check-again" }, caller);
        assert.equal(r.error?.code, "forbidden", `${JSON.stringify(caller)}: ${JSON.stringify(r.error)}`);
      }
      assert.equal((await k.entry(entry.id)).state, "with-chat", "nothing moved");
      const ok = await call("merge.answer", { entry: entry.id, answer: "check-again" }, { kind: "operator" } as Caller);
      assert.equal(ok.ok, true, JSON.stringify(ok.error));
      const e = await k.entry(entry.id);
      assert.ok(e.state === "queued" || e.state === "checking" || e.state === "landed", e.state);
      assert.equal(e.commit, b.head);
      assert.ok(q.events({ entry: entry.id, limit: 50 }).events.some((x) => x.kind === "note" && x.note === "check-again" && x.by === "user"));
      await until(async () => (await k.entry(entry.id)).state === "landed", "landed");
    } finally {
      await k.done();
    }
  });

  test("on \"can't be settled without you\": the decision offers Check Again, and the click answers it", async () => {
    // No merge thread running: the chat's Can't is the user's at once.
    const { k } = kit();
    try {
      let runs = 0;
      k.run.set(() => (++runs === 1 ? { verdict: "failed", blame: "branch", why: "unit tests failed" } : {}));
      const q = await k.q();
      k.repo.branch("feat/cant-settle", { "c.txt": "c\n" });
      const { entry } = await q.add({ branch: "feat/cant-settle", by: "land-button", session: "s1" });
      const back = await withChat(k, entry.id);
      await q.respond(lastRequest(back).id, "s1", { answer: "cant", text: "nothing to fix: flaky" });
      const raised = await k.entry(entry.id);
      assert.equal(raised.state, "needs-user");
      assert.equal(raised.decision?.cantSettle, true);
      assert.deepEqual(raised.decision?.actions, ["check-again"]);
      assert.equal(checkAgainOffered(raised), true);
      // The thread never overrules the user's decision.
      await assert.rejects(q.rule(entry.id, { ruling: "check-again", text: "flaky" }), /waits for the user's decision/);
      const e = await q.answer(entry.id, "check-again");
      assert.equal(e.decision?.answered?.how, "check-again");
      assert.equal(e.state, "queued");
      assert.equal(e.tries?.used, 1);
      await until(async () => (await k.entry(entry.id)).state === "landed", "landed");
    } finally {
      await k.done();
    }
  });

  test("never on an entry the user removed, or one out of tries", async () => {
    const { k } = kit({ thread: (ev) => ev.kind === "chat-answer" });
    try {
      k.run.set(() => ({ verdict: "failed", blame: "branch", why: "unit tests failed" }));
      const q = await k.q();
      k.repo.branch("feat/removed", { "r.txt": "r\n" });
      const { entry } = await q.add({ branch: "feat/removed", by: "land-button", session: "s1" });
      const back = await withChat(k, entry.id);
      await q.respond(lastRequest(back).id, "s1", { answer: "cant", text: "nothing to fix" });
      await q.rule(entry.id, { ruling: "check-again", text: "flaky" });
      const out = await until(async () => ((await k.entry(entry.id)).decision?.kind === "out-of-tries" ? k.entry(entry.id) : null), "out of tries");
      assert.equal(checkAgainOffered(out), false);
      await assert.rejects(q.answer(entry.id, "check-again"), /Check Again answers a chat's Can't/);
      await q.cancel(entry.id);
      await assert.rejects(q.answer(entry.id, "check-again"), /Check Again answers a chat's Can't/);
    } finally {
      await k.done();
    }
  });
});
