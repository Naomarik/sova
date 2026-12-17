import "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { MergeRun } from "../../shared/merge-queue";
import { locate, proofDir, readEntry, readIndex } from "../spec-proof";
import { activateSpec, checkSpec } from "../spec-readiness";
import { join } from "node:path";
import { test } from "node:test";
import { realGit } from "./guard";
import { confirmDelivery, deliveryWork, prepareDelivery, queueSpecGate } from "./spec-gate";
import { landTip, recoverCheckout } from "./land";
import { makeKit, makeRepo, sh, until } from "./testing/queue-kit";

const refusal = { ready: false, required: true, rows: [], reason: "missing independent check" };

test("Every approval option waits without a receipt, leaving committed drafts, target and remote intact", async () => {
  for (const withoutReview of [true, false]) for (const withoutSpecs of [true, false]) {
    const k = makeKit({ checks: "none", deps: { specGate: async work => {
      assert.equal(work.candidate?.withoutSpecs, withoutSpecs);
      if (withoutSpecs) assert.deepEqual(work.candidate.drafts, []);
      return refusal;
    } } });
    try {
      const base = k.repo.head();
      const f = ".sova/spec/drafts/My.Draft/spec/claim.md";
      const branch = k.repo.branch("topic", { [f]: "proposal", "a.txt": "changed" });
      const q = await k.q();
      const { entry } = await q.add({ branch: "topic", by: "land-button", withoutSpecs, withoutReview });
      assert.equal(entry.state, "with-chat");
      assert.match(entry.reason!, /missing independent check/);
      assert.equal(k.repo.head("topic"), branch.head);
      assert.equal(sh(branch.path, "show", `HEAD:${f}`), "proposal");
      assert.equal(k.repo.head(), base);
      assert.equal(sh(k.repo.origin, "rev-parse", "master"), base);
      assert.equal(k.run.inputs.length, 0);
    } finally { await k.done(); }
  }
});

test("The fix timer leaves a Spec hold idle, then checks the approval afresh before requeueing it", async () => {
  const starts: boolean[] = [];
  const k = makeKit({ deps: { specGate: async (work, start) => {
    starts.push(start);
    return checkSpec(work); // same verifier, no paid reviewer
  } } });
  try {
    const branch = "waiting";
    const b = k.repo.branch(branch, { "a.txt": "approved" });
    writeFileSync(join(k.repo.root, ".git/info/exclude"), ".sova/spec/drafts/\n");
    const dir = join(b.path, ".sova/spec/drafts");
    const lock = () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, ".lock"), "active");
    };
    lock();
    const q = await k.q();
    await q.pause("inspect the line before scheduling");
    const { entry } = await q.add({ branch, by: "land-button", withoutSpecs: true });
    assert.equal(entry.state, "with-chat");
    const head = readIndex().head;
    await q.recheckNow();
    await q.recheckNow();
    assert.deepEqual(starts, [true], "unchanged holds don't capture again");
    assert.equal(readIndex().head, head, "no new journal entries while waiting");
    const work = deliveryWork(k.repo.root, k.repo.target, entry, k.repo.head());
    for (const stale of [true, false]) {
      rmSync(dir, { recursive: true });
      if (stale) {
        const proof = await checkSpec(work);
        assert.ok(proof.ready, proof.reason);
        lock();
      } // second repair: no explicit recheck or new proof event
      await q.recheckNow();
      assert.equal(q.entry(entry.id)?.state, stale ? "with-chat" : "queued");
    }
    assert.deepEqual(starts, [true, false, false], "a timer may verify, never start review");
    assert.equal(q.entry(entry.id)?.approval.at, entry.approval.at);
    assert.equal(q.entry(entry.id)?.commit, b.head);
  } finally { await k.done(); }
});

test("Production ingress: malformed committed draft stays intact when both optional steps are skipped", async () => {
  const k = makeKit({ deps: { specGate: queueSpecGate } });
  try {
    const base = k.repo.head();
    const draft = ".sova/spec/drafts/My.Draft/draft.json";
    const b = k.repo.branch("malformed", { [draft]: "{", "a.txt": "work" });
    const q = await k.q();
    const { entry } = await q.add({ branch: "malformed", by: "land-button", withoutReview: true, withoutSpecs: true });
    assert.equal(entry.state, "with-chat");
    assert.match(entry.reason!, /Spec review/);
    assert.equal(k.repo.head("malformed"), b.head);
    assert.equal(sh(b.path, "show", `HEAD:${draft}`), "{");
    assert.equal(k.repo.head(), base);
    assert.equal(k.run.inputs.length, 0);
    await q.cancel(entry.id);
  } finally { await k.done(); }
});

test("A missing checkout or unreadable proof index cannot block Remove, Switch Off or shutdown", async () => {
  for (const change of ["deleted", "replaced", "damaged"]) {
    const k = makeKit({ deps: { specGate: async () => refusal } });
    const file = join(proofDir(), "index.json");
    let backup: Buffer | undefined;
    try {
      const branch = `broken-${change}`;
      const { path: root, head } = k.repo.branch(branch, { "a.txt": "pending" });
      const work = { root, branch, project: k.repo.root };
      const saved = await activateSpec({ ...work, late: true });
      assert.ok(saved.epoch);
      const q = await k.q();
      const { entry } = await q.add({ branch, by: "land-button" });
      assert.equal(entry.state, "with-chat");
      assert.equal(q.entry(entry.id)?.specRequired, true);
      assert.equal(entry.worktree, root);
      if (change === "deleted") rmSync(root, { recursive: true });
      if (change === "replaced") {
        sh(k.repo.root, "worktree", "move", root, `${root}-old`);
        sh(k.repo.root, "worktree", "add", "-b", "replacement", root);
      }
      if (change === "damaged") {
        backup = readFileSync(file);
        writeFileSync(file, "{");
        assert.throws(() => locate(work), /Restore local/);
        await q.stop();
        assert.equal(q.entry(entry.id)?.state, "with-chat", "shutdown preserves standing approval");
        assert.deepEqual((await q.switchOff()).map(e => e.id), [entry.id]);
      } else {
        assert.throws(() => locate(work), /work moved/i);
        assert.equal((await q.cancel(entry.id)).state, "cancelled");
        assert.ok(k.notices.some(n => n.kind === "removed" && n.branch === branch));
      }
      assert.equal(q.entry(entry.id)?.state, "cancelled");
      assert.equal(k.repo.head(branch), head);
      if (backup) writeFileSync(file, backup);
      assert.ok(readIndex().active.some(m => m.epoch === saved.epoch), "removing a landing is not discard");
    } finally {
      if (backup) writeFileSync(file, backup);
      await k.done();
    }
  }
});

test("Queue confirmation retires the included session only, never an unfinished checkout", async () => {
  const r = makeRepo();
  try {
    const base = r.head();
    for (const branch of ["exact", "dirty", "newer", "without", "ignored"]) {
      const { path: root, head: commit } = r.branch(branch, { "a.txt": branch });
      const session = `owner-${branch}`;
      const own = { root, sessionId: session };
      const saved = await activateSpec(own);
      const other = await activateSpec({ root, sessionId: `other-${branch}`, late: true });
      assert.ok(saved.epoch && other.epoch);
      const at = new Date().toISOString();
      const approval = { by: "land-button" as const, at, commit, ...(branch === "without" ? { withoutSpecs: true as const } : {}) };
      const e = { branch, commit, approval, worktree: root, session };
      const run: MergeRun = { id: branch, entry: branch, project: r.root, branch, base, commit, tip: commit,
        steps: [], checks: [], verdict: "passed", startedAt: at };
      const work = deliveryWork(r.root, r.target, e, base, run.tip);
      const proof = await checkSpec(work);
      assert.ok(proof.ready && proof.epoch, proof.reason);
      type Event = { previous?: string; event: string; detail: { snapshot: string; source: string } };
      let event = readEntry<Event>(readIndex().head!);
      while (event.event !== "snapshot" && event.previous) event = readEntry<Event>(event.previous);
      assert.equal(event.detail.snapshot, proof.snapshot);
      assert.match(event.detail.source, /^[a-f0-9]{64}$/, "journal only the source digest, not another inventory");
      await prepareDelivery(realGit, r.root, r.state, e, run, proof);
      const active = () => readIndex().active.filter(m => m.root === root).map(m => m.epoch);
      const before = [saved.epoch, other.epoch, proof.epoch];
      assert.deepEqual(active(), before, "Ready alone retires neither marker");
      const confirm = (actual: string) => confirmDelivery(realGit, r.root, r.target, r.state, e, run, actual);
      assert.equal(await confirm(base), false);
      assert.deepEqual(active(), before, "unconfirmed landing");
      if (branch === "dirty") writeFileSync(join(root, "a.txt"), "uncommitted");
      if (branch === "newer") r.commitOn(root, { "a.txt": "not approved" });
      if (branch === "ignored") {
        writeFileSync(join(r.root, ".git/info/exclude"), ".sova/spec/drafts/\n");
        const ignored = join(root, ".sova/spec/drafts/pending");
        mkdirSync(ignored, { recursive: true });
        writeFileSync(join(ignored, "draft.json"), "{}");
        assert.equal(sh(root, "status", "--porcelain"), "");
      }
      sh(r.root, "update-ref", `refs/heads/${r.target}`, commit, base);
      assert.equal(await confirm(commit), true);
      if (branch === "exact") assert.deepEqual(active(), [other.epoch]);
      else assert.ok(active().includes(saved.epoch), branch);
      sh(r.root, "update-ref", `refs/heads/${r.target}`, base, commit);
    }
  } finally { r.done(); }
});

test("A delivery without a checkout does not collide with its owner's main checkout", async () => {
  const r = makeRepo();
  try {
    const session = "shared-owner";
    const main = { root: r.root, sessionId: session };
    const original = await activateSpec(main);
    assert.ok(original.epoch);
    const branch = "branch-only";
    const { path, head: commit } = r.branch(branch, { "a.txt": "changed" });
    sh(r.root, "worktree", "remove", path);
    const e = { branch, commit, session, approval: { by: "land-button" as const, commit, at: new Date().toISOString() } };
    const work = deliveryWork(r.root, r.target, e, r.head(), commit);
    const proof = await checkSpec({ ...work, required: true });
    assert.ok(proof.ready && proof.epoch && proof.epoch !== original.epoch, proof.reason);
    assert.equal(locate(main).marker?.epoch, original.epoch);
  } finally { r.done(); }
});

test("The mixed set checks all members before the first set-aside", async () => {
  const k = makeKit({ deps: { specGate: async w => ({ ...refusal, ready: w.branch === "first" }) } });
  try {
    const draft = ".sova/spec/drafts/own/spec/file";
    const first = k.repo.branch("first", { [draft]: "draft", "x": "x" });
    k.repo.branch("second", { "y": "y" });
    await assert.rejects((await k.q()).addSet(["first", "second"].map(branch => ({ branch, by: "land-button" as const })), { order: "any" }), /missing independent check/);
    assert.equal(k.repo.head("first"), first.head);
    assert.equal(sh(first.path, "show", `HEAD:${draft}`), "draft");
    assert.deepEqual(k.approvals, []);
    assert.equal(k.run.inputs.length, 0);
  } finally { await k.done(); }
});

test("Skipping both still checks the actual combined tip against the pinned source, not later work", async () => {
  let seen = "";
  const k = makeKit({ deps: { specGate: async w => {
    const c = w.candidate!;
    if (!c.final) return { ...refusal, ready: true };
    seen = sh(c.root, "show", `${c.head}:a.txt`);
    return refusal;
  } } });
  try {
    const { path, head } = k.repo.branch("topic", { "a.txt": "approved" });
    k.repo.commitOn(path, { "a.txt": "unapproved" });
    const base = k.repo.head();
    const q = await k.q();
    const { entry } = await q.add({ branch: "topic", commit: head, by: "land-button", withoutSpecs: true, withoutReview: true });
    await until(() => q.entry(entry.id)?.state === "with-chat", "final candidate hold");
    assert.equal(seen, "approved");
    assert.equal(k.repo.head(), base);
    assert.equal(readFileSync(join(k.repo.root, "a.txt"), "utf8"), "one\ntwo\nthree\n");
    assert.equal(sh(k.repo.origin, "rev-parse", "master"), base);
  } finally { await k.done(); }
});

test("A draft changed during approval review never replaces the reviewed version", async () => {
  const draft = ".sova/spec/drafts/topic/spec/file";
  const k = makeKit({ deps: {
    draftsHash: root => ({ hash: readFileSync(join(root, draft), "utf8"), names: ["topic"] }),
    specGate: async work => {
      writeFileSync(join(work.root, draft), "later version");
      return { ...refusal, ready: true };
    },
  } });
  try {
    const base = k.repo.head();
    const b = k.repo.branch("edited", { [draft]: "approved", "a.txt": "work" });
    const q = await k.q();
    const { entry } = await q.add({ branch: "edited", by: "land-button" });
    assert.equal(entry.state, "with-chat");
    assert.equal(entry.approval.drafts?.hash, "approved");
    assert.equal(k.repo.head("edited"), b.head);
    assert.equal(k.repo.head(), base);
    assert.equal(k.run.inputs.length, 0);
  } finally { await k.done(); }
});

test("Removing a landing interrupts the final review even when it returns a late pass", async () => {
  let reviewing = false;
  const k = makeKit({ deps: { specGate: async work => {
    if (work.candidate?.final) {
      reviewing = true;
      await new Promise<void>(resolve => work.signal!.addEventListener("abort", () => resolve(), { once: true }));
    }
    return { ...refusal, ready: true };
  } } });
  try {
    const base = k.repo.head();
    k.repo.branch("cancelled", { "a.txt": "not approved any more" });
    const q = await k.q();
    const { entry } = await q.add({ branch: "cancelled", by: "land-button" });
    await until(() => reviewing, "final review");
    assert.equal((await q.cancel(entry.id)).state, "cancelled");
    assert.equal(k.repo.head(), base);
    assert.equal(sh(k.repo.origin, "rev-parse", "master"), base);
  } finally { await k.done(); }
});

test("Crash after the target CAS: finish an untouched checkout once, never overwrite a later edit", async () => {
  for (const edited of [false, true]) {
    const r = makeRepo();
    try {
      const base = r.head();
      const { head } = r.branch("topic", { "a.txt": "new version" });
      sh(r.root, "update-ref", `refs/heads/${r.target}`, head, base);
      const file = join(r.root, "a.txt");
      if (edited) writeFileSync(file, "manual changes");
      for (let i = 0; i < 2; i++) {
        assert.equal(await recoverCheckout(realGit, r.root, r.target, base, head), !edited);
        assert.equal(readFileSync(file, "utf8"), edited ? "manual changes" : "new version");
      }
    } finally { r.done(); }
  }
});

test("A checked-out target that moves at the last instant is never fast-forwarded from an untested base", async () => {
  const r = makeRepo();
  try {
    const base = r.head();
    const b = r.branch("topic", { "a.txt": "new base" });
    const tip = r.commitOn(b.path, { "a.txt": "tested" });
    const result = await landTip(async (args, cwd, opts) => {
      if (args[0] === "update-ref") sh(r.root, "merge", "--ff-only", b.head);
      return realGit(args, cwd, opts);
    }, r.root, r.target, base, tip);
    assert.equal(result.kind, "moved");
    assert.equal(r.head(), b.head);
    assert.equal(readFileSync(join(r.root, "a.txt"), "utf8"), "new base");
  } finally { r.done(); }
});
