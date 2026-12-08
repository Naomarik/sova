// The served rule asks Git only when a ref its setup answer rests on moved (idle CPU a8): each case below is a move the
// stamp must see (a re-read, with the new answer) or a stand-still it must not pay for (no Git at all).
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { definitionAt } from "../project-services/deploy-recipe";
import { checksOf } from "./checks";
import { type Git, realGit } from "./guard";
import { ServedRule, servedWork, startServedWriter } from "./served";
import { makeRepo, type Repo, sh } from "./testing/queue-kit";

/** Commit a .sova/project.json on the checked-out branch. */
function declare(repo: Repo, text: string): void {
  mkdirSync(join(repo.root, ".sova"), { recursive: true });
  writeFileSync(join(repo.root, ".sova", "project.json"), text);
  sh(repo.root, "add", ".sova/project.json");
  sh(repo.root, "commit", "-q", "-m", "declare");
}

/** A rule over `repo` whose every Git spawn is counted (definitionAt's included). */
function counted(repo: Repo, opts: { ttlMs?: number; now?: () => number; stamp?: (root: string, refs: readonly string[]) => string | null } = {}) {
  const calls: string[] = [];
  const git: Git = (args, cwd, o) => {
    calls.push(args.join(" "));
    return realGit(args, cwd, o);
  };
  const rule = new ServedRule({ listed: () => [{ root: repo.root }], definitionAt: (r, ref) => definitionAt(r, ref, git), checksOf, git, ttlMs: opts.ttlMs ?? 0, ...(opts.now ? { now: opts.now } : {}), ...(opts.stamp ? { stamp: opts.stamp } : {}) });
  return { rule, calls };
}

const NONE = JSON.stringify({ version: 1, merge: { checks: "none" } });

describe("the served rule's setup: Git only when its refs move", () => {
  test("unmoved refs: no Git, however often asked and however long after (ttl 0)", async () => {
    const repo = makeRepo({ prefix: "mq-stamp-" });
    try {
      declare(repo, NONE);
      const { rule, calls } = counted(repo);
      assert.equal((await rule.setupOf(repo.root)).setUp, true);
      const first = calls.length;
      assert.ok(first > 0);
      for (let i = 0; i < 20; i++) assert.equal(await rule.servedTarget(repo.root), "master");
      assert.equal(calls.length, first, "nothing moved: no Git");
    } finally {
      repo.done();
    }
  });

  test("each move it rests on re-reads, with the new answer: a commit on the target, packed refs, a branch switch, config, a new replace ref", async () => {
    const repo = makeRepo({ prefix: "mq-stamp-" });
    try {
      const { rule, calls } = counted(repo);
      assert.equal((await rule.setupOf(repo.root)).setUp, false, "no setup yet");
      let n = calls.length;
      const moved = async (what: string) => {
        await rule.setupOf(repo.root);
        assert.ok(calls.length > n, `${what}: read again`);
        n = calls.length;
        await rule.setupOf(repo.root);
        assert.equal(calls.length, n, `${what}: then stands`);
      };
      declare(repo, NONE);
      await moved("a commit on the target");
      assert.equal((await rule.setupOf(repo.root)).setUp, true, "the new setup is seen");
      sh(repo.root, "pack-refs", "--all");
      await moved("packed refs");
      sh(repo.root, "checkout", "-q", "-b", "side");
      await moved("a branch switch");
      assert.equal((await rule.setupOf(repo.root)).target, "side", "the main checkout's branch is the target");
      sh(repo.root, "config", "sova.test", "1");
      await moved("config");
      sh(repo.root, "replace", sh(repo.root, "rev-parse", "HEAD~1").trim(), sh(repo.root, "rev-parse", "HEAD").trim());
      await moved("a replace ref");
    } finally {
      repo.done();
    }
  });

  test("a target the definition names: read once more to stamp it, then a move of that branch re-reads", async () => {
    const repo = makeRepo({ prefix: "mq-stamp-" });
    try {
      declare(repo, JSON.stringify({ version: 1, merge: { checks: "none", target: "release" } }));
      sh(repo.root, "branch", "release");
      const { rule, calls } = counted(repo);
      assert.equal((await rule.setupOf(repo.root)).target, "release");
      await rule.setupOf(repo.root);
      const n = calls.length;
      await rule.setupOf(repo.root);
      assert.equal(calls.length, n, "stamped with its target: stands");
      sh(repo.root, "branch", "-f", "release", "HEAD~1");
      await rule.setupOf(repo.root);
      assert.ok(calls.length > n, "the target moved: read again");
    } finally {
      repo.done();
    }
  });

  test("nothing to stamp (a reftable or unreadable layout) or no head: the brief bound, as before", async () => {
    const repo = makeRepo({ prefix: "mq-stamp-" });
    try {
      declare(repo, NONE);
      let t = 0;
      const { rule, calls } = counted(repo, { ttlMs: 2000, now: () => t, stamp: () => null });
      await rule.setupOf(repo.root);
      const n = calls.length;
      t = 1999;
      await rule.setupOf(repo.root);
      assert.equal(calls.length, n, "within the bound: kept");
      t = 2000;
      await rule.setupOf(repo.root);
      assert.ok(calls.length > n, "past it: read again");
      // A target with no commit (detached HEAD, no master/main): never kept past the bound, stamp or not.
      const bare = makeRepo({ prefix: "mq-stamp-" });
      try {
        sh(bare.root, "checkout", "-q", "--detach");
        sh(bare.root, "branch", "-D", "master");
        const c = counted(bare, { ttlMs: 2000, now: () => t });
        assert.equal((await c.rule.setupOf(bare.root)).head, "");
        const m = c.calls.length;
        t += 2000;
        await c.rule.setupOf(bare.root);
        assert.ok(c.calls.length > m, "no head: read again after the bound");
      } finally {
        bare.done();
      }
    } finally {
      repo.done();
    }
  });
});

describe("the served writer: an unchanged answer touches neither Git nor the file", () => {
  test("passes over unmoved refs spawn no Git and write nothing; a file removed by someone else is written again", async () => {
    const repo = makeRepo({ prefix: "mq-stamp-" });
    try {
      declare(repo, NONE);
      const { rule, calls } = counted(repo);
      const file = join(repo.state, "merge-served.json");
      const w = startServedWriter(rule, file, { everyMs: 10 });
      const settle = () => new Promise<void>((done) => setTimeout(done, 120));
      try {
        await w.first;
        const mtime = statSync(file, { bigint: true }).mtimeNs;
        const n = calls.length;
        const { passes, fileWrites } = servedWork;
        await settle();
        assert.ok(servedWork.passes > passes + 3, "the passes ran");
        assert.equal(calls.length, n, "no Git");
        assert.equal(servedWork.fileWrites, fileWrites, "no write");
        assert.equal(statSync(file, { bigint: true }).mtimeNs, mtime, "the file as it was");
        rmSync(file);
        await settle();
        assert.equal(JSON.parse(readFileSync(file, "utf8")).roots.length, 1, "written again");
        assert.equal(calls.length, n, "still no Git: only the file moved");
      } finally {
        w.stop();
      }
    } finally {
      repo.done();
    }
  });
});
