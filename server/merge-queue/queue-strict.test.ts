// Strict order in the merge queue (al_1): a strict approval holds every approval made after it until it lands or is
// removed, whatever it waits for; back in line it runs first. Let others pass stays as before (queue.test.ts "a
// failure blamed on the branch hands it back…"). Real git underneath (queue-kit.ts); the run is a stand-in.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { MergeEntry } from "../../shared/merge-queue";
import type { ThreadEvent } from "./contract";
import { MergeSetRefused } from "./queue";
import { HOLDING_STATES } from "./strict";
import { rmSync, writeFileSync } from "node:fs";
import { makeKit, makeRepo, type Repo, sh, until, untilAborted } from "./testing/queue-kit";

type Kit = ReturnType<typeof makeKit>;
type Q = Awaited<ReturnType<Kit["q"]>>;

/** A kit whose merge thread checks fixes (and nothing else), recording what it is told. */
function strictKit(o: { repo?: Repo; alerts?: { title: string; body: string; tag: string }[]; heldNoticeMs?: number } = {}) {
  const told: ThreadEvent[] = [];
  const k = makeKit({
    ...(o.repo ? { repo: o.repo } : {}),
    deps: {
      thread: (ev) => (told.push(ev), ev.kind === "fix"),
      ...(o.alerts ? { alert: (a: { title: string; body: string; tag: string }) => void o.alerts!.push(a) } : {}),
      ...(o.heldNoticeMs ? { heldNoticeMs: o.heldNoticeMs } : {}),
    },
  });
  return { k, told };
}
const settled = async (q: Q) => {
  await new Promise<void>((r) => queueMicrotask(r));
  await q.serial(async () => {});
  await new Promise((r) => setTimeout(r, 30));
  await q.serial(async () => {});
};
const landed = (k: Kit, id: string) => until(async () => (await k.entry(id)).state === "landed", `${id} landed`);
const withChat = (k: Kit, id: string) => until(async () => ((await k.entry(id)).state === "with-chat" && (await k.entry(id)).requests?.length ? k.entry(id) : null), `${id} back with its chat`);
const lastRequest = (e: MergeEntry) => e.requests![e.requests!.length - 1]!;
const ran = (k: Kit) => k.run.inputs.map((i) => i.entry.branch);
/** The chat fixes it and the merge thread checks the fix: back in line by itself. */
async function fix(k: Kit, q: Q, id: string, path: string, session: string, file: string) {
  const e = await withChat(k, id);
  const sha = k.repo.commitOn(path, { [file]: `fixed ${Date.now()}\n` }, "fix");
  await q.respond(lastRequest(e).id, session, { answer: "fixed", commit: sha });
  await q.fixRuling(id, lastRequest(e).id, true, "");
}

describe("strict order", () => {
  test("held while it is fixed (nothing approved after it starts, one approved before still runs), first when back, then the rest", async () => {
    const { k } = strictKit();
    try {
      const fails = new Map([["feat/x", 1], ["feat/s", 1]]);
      k.run.set((input) => {
        const n = fails.get(input.entry.branch) ?? 0;
        if (!n) return {};
        fails.set(input.entry.branch, n - 1);
        return { verdict: "failed", blame: "branch", why: `${input.entry.branch} unit failed` };
      });
      const q = await k.q();
      await q.pause("lining up");
      const x = k.repo.branch("feat/x", { "x.txt": "x\n" });
      const s = k.repo.branch("feat/s", { "s.txt": "s\n" });
      k.repo.branch("feat/y", { "y.txt": "y\n" });
      const X = (await q.add({ branch: "feat/x", by: "land-button", session: "sx" })).entry;
      const S = (await q.add({ branch: "feat/s", by: "land-button", session: "ss", order: "strict" })).entry;
      const Y = (await q.add({ branch: "feat/y", by: "land-button", session: "sy" })).entry;
      assert.equal(S.approval.order, "strict");
      assert.ok(X.approval.rank! < S.approval.rank! && S.approval.rank! < Y.approval.rank!, "ranks in the order approved");
      await q.resume();
      await withChat(k, X.id);
      await withChat(k, S.id);
      await settled(q);
      assert.deepEqual(ran(k), ["feat/x", "feat/s"], "y never starts while s is out of line");
      assert.equal((await k.entry(Y.id)).state, "queued");
      let v = await q.view();
      assert.equal(v.held?.entry, S.id);
      assert.equal(v.held?.waiting, 1);
      assert.match(v.held!.waitsFor, /^back with its chat · try 1 of 3/);
      const wy = v.waiting.find((w) => w.id === Y.id)!;
      assert.equal(wy.heldBy, "feat/s");
      assert.equal(wy.eta, undefined, "no eta while held");
      assert.equal(v.needsFix.find((e) => e.id === S.id)?.holding, 1);
      assert.ok(q.events({ entry: Y.id }).events.some((ev) => ev.kind === "waiting" && /feat\/s, which is being fixed/.test(ev.why)));

      // x was approved before s: its fix rejoins (let others pass: at the end) and runs while s still holds.
      await fix(k, q, X.id, x.path, "sx", "x.txt");
      await landed(k, X.id);
      await settled(q);
      assert.equal((await k.entry(Y.id)).state, "queued", "still held");

      // s back: it runs first, then y.
      await fix(k, q, S.id, s.path, "ss", "s.txt");
      await landed(k, S.id);
      await landed(k, Y.id);
      assert.deepEqual(ran(k), ["feat/x", "feat/s", "feat/x", "feat/s", "feat/y"]);
      v = await q.view();
      assert.equal(v.held, undefined);
      assert.equal(v.recent.find((r) => r.entry.id === S.id)?.entry.lands, undefined, "a landed entry shows no place");
    } finally {
      await k.done();
    }
  });

  test("let others pass: the same failure lets the next one go (as before)", async () => {
    const { k } = strictKit();
    try {
      k.run.set((input) => (input.entry.branch === "feat/p" ? { verdict: "failed", blame: "branch", why: "unit failed" } : {}));
      const q = await k.q();
      k.repo.branch("feat/p", { "p.txt": "p\n" });
      k.repo.branch("feat/y", { "y.txt": "y\n" });
      const P = (await q.add({ branch: "feat/p", by: "land-button", session: "sp" })).entry;
      const Y = (await q.add({ branch: "feat/y", by: "land-button", session: "sy" })).entry;
      await landed(k, Y.id);
      assert.equal((await k.entry(P.id)).state, "with-chat");
      assert.equal((await q.view()).held, undefined);
    } finally {
      await k.done();
    }
  });

  test("every holding state holds the line; Remove from Queue frees it at once and the thread hears idle", async () => {
    for (const state of HOLDING_STATES) {
      const { k, told } = strictKit();
      try {
        const q = await k.q();
        await q.pause("lining up");
        k.repo.branch("feat/s", { "s.txt": "s\n" });
        k.repo.branch("feat/y", { "y.txt": "y\n" });
        const S = (await q.add({ branch: "feat/s", by: "land-button", session: "ss", order: "strict" })).entry;
        const Y = (await q.add({ branch: "feat/y", by: "land-button", session: "sy" })).entry;
        await q.serial(async () => {
          const e = q.entry(S.id)!;
          e.state = state;
          if (state === "with-chat") e.standing = { phase: "waiting-fix", why: "uncommitted files" };
          q.save();
        });
        await q.resume();
        await settled(q);
        assert.equal(k.run.inputs.length, 0, `${state}: nothing starts`);
        assert.equal((await k.entry(Y.id)).state, "queued");
        assert.equal((await q.view()).held?.branch, "feat/s", `${state}: the view reads held`);
        assert.equal(q.restartFacts().busy, false, `${state}: a held line counts as quiet for a restart`);
        await q.cancel(S.id);
        await landed(k, Y.id);
        await until(() => told.some((t) => t.kind === "idle"), `${state}: idle after the line ran`);
      } finally {
        await k.done();
      }
    }
  });

  test("a held line counts idle: the thread hears it after the strict branch's failure, with branches still waiting", async () => {
    const { k, told } = strictKit();
    try {
      k.run.set((input) => (input.entry.branch === "feat/s" ? { verdict: "failed", blame: "branch", why: "unit failed" } : {}));
      const q = await k.q();
      await q.pause("lining up");
      k.repo.branch("feat/s", { "s.txt": "s\n" });
      k.repo.branch("feat/y", { "y.txt": "y\n" });
      const S = (await q.add({ branch: "feat/s", by: "land-button", session: "ss", order: "strict" })).entry;
      const Y = (await q.add({ branch: "feat/y", by: "land-button", session: "sy" })).entry;
      await q.resume();
      await withChat(k, S.id);
      await until(() => told.some((t) => t.kind === "idle"), "idle while held");
      assert.equal((await k.entry(Y.id)).state, "queued");
      assert.equal(q.restartFacts().busy, false);
    } finally {
      await k.done();
    }
  });

  test("a release still goes ahead of a held branch", async () => {
    const { k } = strictKit();
    try {
      const q = await k.q();
      await q.pause("lining up");
      k.repo.branch("feat/s", { "s.txt": "s\n" });
      k.repo.branch("feat/y", { "y.txt": "y\n" });
      const S = (await q.add({ branch: "feat/s", by: "land-button", session: "ss", order: "strict" })).entry;
      await q.add({ branch: "feat/y", by: "land-button", session: "sy" });
      await q.serial(async () => {
        const e = q.entry(S.id)!;
        e.state = "needs-user";
        q.save();
      });
      await q.resume();
      await q.freezeForRelease({ id: "rl_1" });
      const r = k.repo.branch("release/1", { "VERSION": "1\n" });
      const R = await q.addReleaseEntry({ release: "rl_1", branch: "release/1", commit: r.head });
      await landed(k, R.id);
      assert.deepEqual(ran(k), ["release/1"]);
    } finally {
      await k.done();
    }
  });

  test("approved again while checking: the newer commit still goes first, ahead of a strict entry approved after its first Land", async () => {
    const { k } = strictKit();
    try {
      let first = true;
      k.run.set((input) => (input.entry.branch === "feat/l" && first ? ((first = false), untilAborted(input)) : {}));
      const q = await k.q();
      const l = k.repo.branch("feat/l", { "l.txt": "l\n" });
      k.repo.branch("feat/s", { "s.txt": "s\n" });
      const L = (await q.add({ branch: "feat/l", by: "land-button", session: "sl" })).entry;
      await until(() => k.run.inputs.length === 1, "l checking");
      const S = (await q.add({ branch: "feat/s", by: "land-button", session: "ss", order: "strict" })).entry;
      const newer = k.repo.commitOn(l.path, { "l.txt": "l2\n" }, "more");
      const L2 = (await q.add({ branch: "feat/l", by: "land-button", session: "sl" })).entry;
      assert.equal(L2.approval.rank, L.approval.rank, "the same branch approved again keeps its rank");
      await landed(k, L2.id);
      await landed(k, S.id);
      assert.deepEqual(ran(k), ["feat/l", "feat/l", "feat/s"]);
      assert.equal(k.run.inputs[1]!.commit, newer);
    } finally {
      await k.done();
    }
  });

  test("a strict entry approved again keeps its order and place: it still holds the line and runs first", async () => {
    const { k } = strictKit();
    try {
      let fail = true;
      k.run.set((input) => (input.entry.branch === "feat/s" && fail ? ((fail = false), { verdict: "failed", blame: "branch", why: "unit failed" }) : {}));
      const q = await k.q();
      await q.pause("lining up");
      const s = k.repo.branch("feat/s", { "s.txt": "s\n" });
      k.repo.branch("feat/y", { "y.txt": "y\n" });
      const S = (await q.add({ branch: "feat/s", by: "land-button", session: "ss", order: "strict" })).entry;
      const Y = (await q.add({ branch: "feat/y", by: "land-button", session: "sy" })).entry;
      await q.resume();
      await withChat(k, S.id);
      k.repo.commitOn(s.path, { "s.txt": "s2\n" }, "rework");
      const S2 = (await q.add({ branch: "feat/s", by: "land-button", session: "ss" })).entry;
      assert.notEqual(S2.id, S.id);
      assert.equal(S2.approval.order, "strict", "a plain Land replacing a strict approval keeps strict");
      assert.equal(S2.approval.rank, S.approval.rank);
      await landed(k, S2.id);
      await landed(k, Y.id);
      assert.deepEqual(ran(k), ["feat/s", "feat/s", "feat/y"]);
    } finally {
      await k.done();
    }
  });

  test("the held line's notice: once after its wait, never again after a restart", async () => {
    const repo = makeRepo();
    const alerts: { title: string; body: string; tag: string }[] = [];
    let { k } = strictKit({ repo, alerts, heldNoticeMs: 80 });
    try {
      let q = await k.q();
      await q.pause("lining up");
      repo.branch("feat/s", { "s.txt": "s\n" });
      repo.branch("feat/y", { "y.txt": "y\n" });
      const S = (await q.add({ branch: "feat/s", by: "land-button", session: "ss", order: "strict" })).entry;
      await q.add({ branch: "feat/y", by: "land-button", session: "sy" });
      await q.serial(async () => {
        const e = q.entry(S.id)!;
        e.state = "needs-user";
        q.save();
      });
      assert.ok((await k.entry(S.id)).heldLine?.since, "the hold's start kept on the entry");
      await until(() => alerts.length === 1, "the notice");
      assert.match(alerts[0]!.body, /feat\/s has held 1 branch in strict order/);
      assert.ok((await k.entry(S.id)).heldLine?.told);
      await new Promise((r) => setTimeout(r, 200));
      assert.equal(alerts.length, 1, "once");
      await k.queues.stop();
      ({ k } = strictKit({ repo, alerts, heldNoticeMs: 80 }));
      q = await k.q();
      await settled(q);
      await new Promise((r) => setTimeout(r, 200));
      assert.equal(alerts.length, 1, "a restart doesn't repeat it");
    } finally {
      await k.done();
      repo.done();
    }
  });
});

describe("several branches from one go-ahead (addSet)", () => {
  test("in order: each strict, marked as one set, after everything already in line", async () => {
    const { k } = strictKit();
    try {
      const q = await k.q();
      await q.pause("lining up");
      for (const b of ["feat/z", "feat/a", "feat/b"]) k.repo.branch(b, { [`${b.slice(5)}.txt`]: "x\n" });
      const Z = (await q.add({ branch: "feat/z", by: "land-button", session: "sz" })).entry;
      const r = await q.addSet([{ branch: "feat/a", by: "typed", session: "s1" }, { branch: "feat/b", by: "typed", session: "s1" }], { order: "in-order" });
      assert.equal(r.changed, true);
      assert.deepEqual(r.entries.map((e) => [e.branch, e.approval.order, e.approval.set?.place, e.approval.set?.size, e.approval.set?.order]), [
        ["feat/a", "strict", 1, 2, "in-order"],
        ["feat/b", "strict", 2, 2, "in-order"],
      ]);
      assert.equal(r.entries[0]!.approval.set?.id, r.entries[1]!.approval.set?.id);
      const v = await q.view();
      assert.deepEqual(v.waiting.map((w) => [w.branch, w.lands?.place, w.lands?.after]), [
        ["feat/z", 1, undefined],
        ["feat/a", 2, "feat/z"],
        ["feat/b", 3, "feat/a"],
      ]);
      assert.ok(Z);
    } finally {
      await k.done();
    }
  });

  test("all or nothing: one branch that can't be queued refuses the set, naming it; nothing of it is queued", async () => {
    const { k } = strictKit();
    try {
      const q = await k.q();
      await q.pause("lining up");
      k.repo.branch("feat/a", { "a.txt": "a\n" });
      k.repo.branch("feat/t", { "t.txt": "t\n" }, { message: "TEMP wip" });
      const err = await q.addSet([{ branch: "feat/a", by: "typed", session: "s1" }, { branch: "feat/t", by: "typed", session: "s1" }], { order: "any" }).then(
        () => null,
        (e: unknown) => e,
      );
      assert.ok(err instanceof MergeSetRefused);
      assert.equal(err.branch, "feat/t");
      assert.match(err.message, /^feat\/t can't be queued: .*TEMP.*None of the 2 branches was queued\.$/);
      assert.equal(q.entries().length, 0);
      await assert.rejects(q.addSet([{ branch: "feat/a", by: "typed", session: "s1" }, { branch: "feat/a", by: "typed", session: "s1" }], { order: "any" }), /named twice/);
      assert.equal(q.entries().length, 0);
      // A busy folder refuses the set before any branch's drafts are set aside: no branch changed.
      const d = k.repo.branch("feat/d", { "d.txt": "d\n", ".sova/spec/drafts/d/notes.md": "d\n" });
      const e = k.repo.branch("feat/e", { "e.txt": "e\n", ".sova/spec/drafts/e/notes.md": "e\n" });
      const lock = sh(e.path, "rev-parse", "--path-format=absolute", "--git-path", "index.lock");
      writeFileSync(lock, "");
      try {
        await assert.rejects(q.addSet([{ branch: "feat/d", by: "typed", session: "s1" }, { branch: "feat/e", by: "typed", session: "s1" }], { order: "any" }), /^Error: feat\/e can't be queued: .*busy/);
      } finally {
        rmSync(lock, { force: true });
      }
      assert.equal(k.repo.head("feat/d"), d.head, "feat/d's drafts weren't set aside");
      assert.equal(q.entries().length, 0);
    } finally {
      await k.done();
    }
  });
});

describe("the chat reorders its own waiting branches (reorder)", () => {
  test("only within the slots its own branches hold, never ahead of another chat's; noted on the entries and in the activity", async () => {
    const { k } = strictKit();
    try {
      const q = await k.q();
      await q.pause("lining up");
      for (const b of ["feat/a", "feat/o", "feat/c"]) k.repo.branch(b, { [`${b.slice(5)}.txt`]: "x\n" });
      const A = (await q.add({ branch: "feat/a", by: "land-button", session: "s1" })).entry;
      const O = (await q.add({ branch: "feat/o", by: "land-button", session: "s2" })).entry;
      const C = (await q.add({ branch: "feat/c", by: "land-button", session: "s1" })).entry;
      const r = await q.reorder("s1", { branches: ["feat/c", "feat/a"], by: "Chat one" });
      assert.equal(r.moved, true);
      assert.deepEqual(q.queued().map((e) => e.branch), ["feat/c", "feat/o", "feat/a"]);
      assert.equal(q.entry(C.id)!.approval.rank, A.approval.rank, "c took a's slot");
      assert.equal(q.entry(O.id)!.approval.rank, O.approval.rank, "the other chat's untouched");
      assert.match(q.entry(A.id)!.notes.find((n) => n.kind === "reordered")!.text, /^Chat one reordered: feat\/c now lands before feat\/a/);
      assert.ok(q.events({}).events.some((e) => e.kind === "note" && e.note === "reordered"));
      await assert.rejects(q.reorder("s1", { branches: ["feat/o", "feat/a"] }), /isn't this chat's branch/);
      await assert.rejects(q.reorder("s1", { branches: ["feat/a"], order: "in-order" }), /two or more/);
      // q2: the chat never makes the user's plain Lands strict (nor drops the strict the user chose).
      await assert.rejects(q.reorder("s1", { branches: ["feat/c", "feat/a"], order: "in-order" }), /one go-ahead queued together/);
      assert.equal(q.entry(A.id)!.approval.order, undefined);
      assert.equal(q.entry(C.id)!.approval.order, undefined);
    } finally {
      await k.done();
    }
  });

  test("a set one go-ahead queued switches between in order and any order, whole; a strict Land's order is the user's", async () => {
    const { k } = strictKit();
    try {
      const q = await k.q();
      await q.pause("lining up");
      for (const b of ["feat/a", "feat/b", "feat/s", "feat/t"]) k.repo.branch(b, { [`${b.slice(5)}.txt`]: "x\n" });
      const set = await q.addSet([{ branch: "feat/a", by: "typed", session: "s1" }, { branch: "feat/b", by: "typed", session: "s1" }], { order: "any" });
      assert.deepEqual(set.entries.map((e) => e.approval.order), [undefined, undefined]);
      const r = await q.reorder("s1", { branches: ["feat/b", "feat/a"], order: "in-order" });
      assert.deepEqual(r.entries.map((e) => [e.branch, e.approval.order, e.approval.set?.order, e.approval.set?.place]), [
        ["feat/b", "strict", "in-order", 1],
        ["feat/a", "strict", "in-order", 2],
      ]);
      const S = (await q.add({ branch: "feat/s", by: "land-button", session: "s2", order: "strict" })).entry;
      await q.add({ branch: "feat/t", by: "land-button", session: "s2" });
      await assert.rejects(q.reorder("s2", { branches: ["feat/s", "feat/t"], order: "any" }), /one go-ahead queued together/);
      assert.equal(q.entry(S.id)!.approval.order, "strict", "still strict");
    } finally {
      await k.done();
    }
  });
});
