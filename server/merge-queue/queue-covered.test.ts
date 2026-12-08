// The newest commit one Land covers (§app.merge-queue/standing-approval): a fix the queue itself asked for is never
// "work the merge queue didn't ask for", drafts that moved with a fix go to the merge thread with it, and after a
// checked fix every re-queue takes the checked fix's commit, never the first Land's. Each case replays a recorded
// sequence that raised a false "Land again" card (or ran the old commit twice). Real git underneath (queue-kit.ts).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import type { MergeEntry } from "../../shared/merge-queue";
import type { ThreadEvent } from "./contract";
import { makeKit, sh, until } from "./testing/queue-kit";

const lastRequest = (e: MergeEntry) => e.requests![e.requests!.length - 1]!;
const landed = async (k: ReturnType<typeof makeKit>, id: string) => until(async () => (await k.entry(id)).state === "landed", `${id} landed`);
const withChat = async (k: ReturnType<typeof makeKit>, id: string) => until(async () => ((await k.entry(id)).state === "with-chat" ? k.entry(id) : null), `${id} back with its chat`);

/** A kit whose merge thread takes fixes and conflicts, with drafts and a docs check the test moves by hand. */
function coveredKit() {
  const d = { hash: "h1", check: { problems: [] as string[] } as { problems: string[] } | "pending" };
  const events: ThreadEvent[] = [];
  const k = makeKit({
    deps: {
      draftsHash: () => ({ hash: d.hash, names: ["x"] }),
      draftsFingerprint: () => d.hash,
      docsCheck: () => d.check,
      thread: (ev) => (events.push(ev), ev.kind === "fix" || ev.kind === "conflict" || ev.kind === "chat-answer"),
    },
  });
  return { k, d, events };
}

/** A commit on `path` dated `date` (commit times are whole seconds: the tests date them apart from the requests). */
function datedCommit(path: string, file: string, text: string, message: string, date: string): string {
  writeFileSync(join(path, file), text);
  sh(path, "add", file);
  execFileSync("git", ["commit", "-q", "-m", message], { cwd: path, env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid", GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date } });
  return sh(path, "rev-parse", "HEAD");
}

/** Land at a commit that conflicts with master; the thread rules it the chat's; the chat merges master in (commit M). */
async function conflictFixed(k: ReturnType<typeof makeKit>, branch: string) {
  const q = await k.q();
  const b = k.repo.branch(branch, { "a.txt": "ONE\ntwo\nthree\n" });
  k.repo.commitOn(k.repo.root, { "a.txt": "uno\ntwo\nthree\n" }, "master moves");
  const { entry } = await q.add({ branch, by: "land-button", session: "s1" });
  await until(async () => (await k.entry(entry.id)).state === "conflict", "the run finds the conflict");
  await q.resolve(entry.id, { verdict: "chat-fixes", ours: "master says uno", theirs: "the branch says ONE", proposal: "merge master in, keep uno" });
  const rq = lastRequest(await withChat(k, entry.id));
  try {
    sh(b.path, "merge", "-q", "--no-edit", "master");
  } catch {
    /* the conflict: resolved and committed below */
  }
  const merged = k.repo.commitOn(b.path, { "a.txt": "UNO\ntwo\nthree\n" }, "merge master in");
  return { q, b, entry, rq, merged };
}

describe("a commit the queue asked for is never work it didn't ask for (t3)", () => {
  // The recorded sequences: a fix commit C made for request 1 is offered again for a follow-up of that request (the
  // checked fix held out of line → "blocked"; the thread raised a decision → the user's answer as "decision"; the
  // chat answered Can't → "other-approach"). C counts as the Land's in every one. A commit the user asked for before
  // request 1 still counts, under every follow-up: the rule is "the request that started the work", never "nothing".
  // (Under "blocked" the thread's first check already asked about it, so that pairing never reaches a follow-up.)
  for (const follow of ["blocked", "decision", "other-approach"] as const)
    for (const userWork of follow === "blocked" ? [false] : [false, true])
      test(`fix C made for request 1, answered again for a '${follow}' follow-up${userWork ? ", on top of the user's own earlier commit" : ""}: ${userWork ? "only that commit counts" : "nothing counts"}`, async () => {
        const { k, d } = coveredKit();
        try {
          k.run.set(() => ({ verdict: "failed", blame: "branch", why: "unit tests failed" }));
          const q = await k.q();
          const b = k.repo.branch(`feat/asked-${follow}-${userWork}`, { "c.txt": "c\n" });
          const { entry } = await q.add({ branch: `feat/asked-${follow}-${userWork}`, by: "land-button", session: "s1" });
          const rq1 = lastRequest(await withChat(k, entry.id));
          lastRequest(q.entry(entry.id) as MergeEntry).at = "2019-01-01T00:00:00.000Z";
          if (userWork) datedCommit(b.path, "u.txt", "the user's\n", "work the user asked for", "2018-01-01T00:00:00Z");
          const c = datedCommit(b.path, "c.txt", "c1\n", "fix one", "2020-01-01T00:00:00Z");
          k.run.set(null);
          let rq2;
          if (follow === "blocked") {
            await q.respond(rq1.id, "s1", { answer: "fixed", commit: c });
            d.check = { problems: ["§z/x: no verification note"] }; // checked, but its drafts don't fit: held
            const held = await q.fixRuling(entry.id, rq1.id, true, "");
            rq2 = lastRequest(held);
            d.check = { problems: [] };
            d.hash = "h2";
          } else if (follow === "decision") {
            await q.respond(rq1.id, "s1", { answer: "fixed", commit: c });
            const asked = await q.rule(entry.id, { ruling: "needs-user", text: "Which word should the button say?", choices: ["Store", "Save"] });
            await q.decisionAnswered(entry.id, asked.decision!.id, "Save");
            rq2 = lastRequest(await k.entry(entry.id));
          } else {
            await q.respond(rq1.id, "s1", { answer: "cant", text: "the merge didn't settle it" });
            await q.rule(entry.id, { ruling: "try-again", text: "keep master's side" });
            rq2 = lastRequest(await k.entry(entry.id));
          }
          assert.equal(rq2.kind, follow);
          await q.respond(rq2.id, "s1", { answer: "fixed", commit: c });
          const e = await q.fixRuling(entry.id, rq2.id, true, "");
          if (userWork) {
            assert.equal(e.decision?.kind, "fix-ok");
            assert.match(e.decision?.question ?? "", /on top of 1 commit the merge queue didn't ask for/);
          } else {
            assert.ok(!e.decision || e.decision.answered, `no card: ${e.decision?.question}`);
            assert.equal(e.commit, c, "back in line at C");
            await landed(k, entry.id);
          }
        } finally {
          await k.done();
        }
      });
});

describe("after a checked fix, the queue takes its commit, never the first Land's (t5, t12)", () => {
  test("a conflict fixed by a merge commit, checked, held for drafts that don't fit; the drafts fixed with no commit: back in line at the merge commit, and it lands (recorded: the old commit ran twice)", async () => {
    const { k, d } = coveredKit();
    try {
      const { q, entry, rq, merged } = await conflictFixed(k, "feat/held-drafts");
      await q.respond(rq.id, "s1", { answer: "fixed", commit: merged });
      d.check = { problems: ["§z/x: its base moved"] };
      const held = await q.fixRuling(entry.id, rq.id, true, "");
      assert.equal(held.standing?.phase, "waiting-fix");
      const rq2 = lastRequest(held);
      d.check = { problems: [] };
      d.hash = "h2";
      await q.respond(rq2.id, "s1", { answer: "fixed", drafts: true });
      const e = await q.fixRuling(entry.id, rq2.id, true, "");
      assert.equal(e.commit, merged, "at the checked merge commit");
      assert.equal(e.approval.drafts?.hash, "h2");
      await landed(k, entry.id);
    } finally {
      await k.done();
    }
  });

  test("a checked merge-commit fix held by an uncommitted file: once the file is gone it goes back in line by itself at the merge commit", async () => {
    const { k } = coveredKit();
    try {
      const { q, b, entry, rq, merged } = await conflictFixed(k, "feat/held-file");
      await q.respond(rq.id, "s1", { answer: "fixed", commit: merged });
      writeFileSync(join(b.path, "scratch.txt"), "left\n");
      const held = await q.fixRuling(entry.id, rq.id, true, "");
      assert.equal(held.standing?.phase, "waiting-fix");
      rmSync(join(b.path, "scratch.txt"));
      await q.recheckNow();
      await landed(k, entry.id);
      assert.equal((await k.entry(entry.id)).commit, merged);
    } finally {
      await k.done();
    }
  });
});

describe("one round after a conflict (t4, a2)", () => {
  test("the request asks for the merge and the drafts together; one Fixed with a commit whose drafts moved, undeclared, goes to the thread as both and lands with no second round", async () => {
    const { k, d, events } = coveredKit();
    try {
      const { q, entry, rq, merged } = await conflictFixed(k, "feat/one-round");
      assert.match(rq.text, /spec drafts/, "the conflict's request asks for the drafts too");
      d.hash = "h2"; // the chat refreshed its drafts against master's spec, and said only commit
      const r = await q.respond(rq.id, "s1", { answer: "fixed", commit: merged });
      assert.equal(r.request.answer?.kind === "fixed" && r.request.answer.changed, "both");
      assert.equal(events.find((ev) => ev.kind === "fix" && ev.request === rq.id)?.drafts, true, "the thread judges the drafts with the fix");
      const e = await q.fixRuling(entry.id, rq.id, true, "");
      assert.equal(e.decision, undefined, `no card: ${e.decision?.question}`);
      assert.equal(e.approval.drafts?.hash, "h2");
      await landed(k, entry.id);
      assert.equal((await k.entry(entry.id)).requests?.length, 1, "one request, one answer");
    } finally {
      await k.done();
    }
  });
});
