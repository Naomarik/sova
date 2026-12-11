// One merge run, alone (no queue), on real throwaway repositories: where the copy goes, what each step does, and
// whose failure a red check is. The queue around it is tested in the scenario suite.
import { after, describe, test } from "node:test";
import { spawnSync } from "node:child_process";
import { expect } from "./testing/expect";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { MergeEntry, RunStep } from "../../shared/merge-queue";
import { parseDefinition } from "../../shared/project-contract";
import type { RunInput, RunOutcome } from "./contract";
import { mergeCopyPath } from "./copy";
import { Fixture, git, REPO_ROOT } from "./testing/repo";
import { deliverReview, type StartReviewer } from "./review-step";
import { engineServices, makeRunMerge, type RunDeps } from "./run";

const fixtures: Fixture[] = [];
after(() => {
  for (const f of fixtures) f.dispose();
});
const fixture = (o: ConstructorParameters<typeof Fixture>[0] = {}) => {
  const f = new Fixture(o);
  fixtures.push(f);
  return f;
};

let n = 0;
async function run(fx: Fixture, br: { branch: string; commit: string; checkout?: string }, o: { deps?: RunDeps; resolution?: string; drafts?: boolean; review?: boolean; picks?: RunInput["picks"]; signal?: AbortSignal; awaitReview?: RunInput["awaitReview"]; tryOnly?: boolean; release?: boolean; releaseChecks?: RunInput["releaseChecks"]; reuse?: false; onStep?: (s: RunStep) => void } = {}) {
  const runId = `mr_t${++n}`;
  const runDir = join(fx.root, "runs", runId);
  mkdirSync(runDir, { recursive: true });
  const base = fx.head();
  const defText = fx.fileAt(base, ".sova/project.json");
  const entry = { id: `me_${n}`, project: "p1", target: fx.target, branch: br.branch, commit: br.commit, approval: { by: "land-button", at: new Date().toISOString(), commit: br.commit }, state: "checking", runs: [runId], picks: [], notes: [], createdAt: "", updatedAt: "", ...(o.release ? { release: "rl_t", releaseKind: "release" } : {}) } as MergeEntry;
  const parsed = defText ? parseDefinition(defText) : null;
  const def = parsed && o.reuse === false ? { ...parsed, merge: { ...parsed.merge, reuse: false } } : parsed;
  const steps = new Map<string, RunStep>();
  const order: string[] = [];
  let checks: unknown[] = [];
  let merged: string | undefined;
  const events: import("../../shared/merge-queue").MergeEventInput[] = [];
  const input: RunInput = {
    runId,
    entry,
    project: { id: "p1", root: fx.project, target: fx.target, def },
    base,
    commit: br.commit,
    ...(o.resolution ? { resolution: o.resolution } : {}),
    runDir,
    ...(o.drafts && br.checkout ? { draftsDir: join(br.checkout, ".sova/spec/drafts") } : {}),
    picks: o.picks ?? [],
    ...(o.releaseChecks ? { releaseChecks: o.releaseChecks } : {}),
    review: !!o.review,
    signal: o.signal ?? new AbortController().signal,
    // The review answers through deliverReview here (review-step.ts), never the queue's own waiter.
    ...(o.tryOnly ? { tryOnly: true as const } : {}),
    awaitReview: o.awaitReview ?? (() => new Promise(() => {})),
  };
  const out: RunOutcome = await makeRunMerge({ specCore: join(REPO_ROOT, "pi-config/extensions/spec/core"), ...o.deps })(input, {
    step: (s) => {
      if (!steps.has(s.id)) order.push(s.id);
      steps.set(s.id, s);
      o.onStep?.(s);
    },
    checks: (l) => (checks = l),
    merged: (sha) => (merged = sha),
    event: (e) => events.push(e),
  });
  const log = (id: string) => readFileSync(join(runDir, steps.get(id)!.log), "utf8");
  return { out, steps, order, checks, merged, base, runDir, log, events };
}

const callsAt = (fx: Fixture, script: string) => fx.calls().filter((c) => c.script === script);

describe("a merge run", () => {
  test("clean: merged in the copy beside the project, set up, checked at the merge, logged from the first step; the target unmoved", async () => {
    const fx = fixture();
    const br = fx.branch("ok", { "src/app.txt": "changed\n" });
    const before = fx.head();
    const r = await run(fx, br);
    expect(r.out).toMatchObject({ verdict: "passed", copy: mergeCopyPath(fx.project) });
    expect(r.out.tip).toBe(r.merged!);
    expect(r.out.copy).not.toContain("/.pi/");
    // The tested tip is the merge of exactly the approved commit onto the target's head.
    expect(git(fx.project, ["rev-parse", `${r.out.tip}^1`])).toBe(before);
    expect(git(fx.project, ["rev-parse", `${r.out.tip}^2`])).toBe(br.commit);
    expect(fx.head()).toBe(before);
    expect(r.order.slice(0, 3)).toEqual(["copy", "merge", "setup:prep"]);
    expect(r.order).toContain("check:build");
    expect(r.order).toContain("check:unit");
    expect(r.log("copy")).toMatch(/^== Merge copy/);
    expect(r.log("setup:prep")).toContain("setup: done");
    for (const c of [...callsAt(fx, "build"), ...callsAt(fx, "unit")]) {
      expect(c.cwd).toBe(mergeCopyPath(fx.project));
      expect(c.head).toBe(r.out.tip!);
      expect(c.env.SOVA_VERB).toBe("merge");
      expect(c.env.SOVA_MERGE_BASE).toBe(before);
    }
    expect(r.checks).toEqual([{ id: "build", label: "Build", source: "required" }, { id: "unit", label: "Unit tests", source: "required" }]);
    // A second run reuses the copy and its setup (inputs unchanged): skipped, logged as such.
    const br2 = fx.branch("ok2", { "README.md": "# demo 2\n" });
    const r2 = await run(fx, br2);
    expect(r2.out.verdict).toBe("passed");
    expect(r2.steps.get("setup:prep")).toMatchObject({ result: "skipped", detail: "unchanged since the last run" });
  });

  test("a conflict ends the run at the merge, naming the files; the copy is left clean", async () => {
    const fx = fixture();
    const br = fx.branch("conf", { "src/list.txt": "alpha\nbravo\ncharlie\ndelta\n" });
    fx.commitIn(fx.project, { "src/list.txt": "alpha\nbravo\ncharlie\necho\n" }, "master: echo");
    const r = await run(fx, br);
    expect(r.out).toMatchObject({ verdict: "conflict", conflict: { files: ["src/list.txt"] } });
    expect(r.order).not.toContain("check:unit");
    expect(git(r.out.copy!, ["status", "--porcelain"])).toBe("");
    // The thread's resolution, taken: lands as the tested tip.
    git(fx.project, ["checkout", "-q", "--detach", fx.head()]);
    git(fx.project, ["merge", "--no-ff", "--no-edit", br.commit], { allowFail: true });
    fx.commitIn(fx.project, { "src/list.txt": "alpha\nbravo\ncharlie\necho\ndelta\n" }, "resolve");
    const resolution = git(fx.project, ["rev-parse", "HEAD"]);
    git(fx.project, ["checkout", "-q", fx.target]);
    const r2 = await run(fx, br, { resolution });
    expect(r2.out).toMatchObject({ verdict: "passed", tip: resolution });
  });

  test("a failure of the branch's: the file again on the merge, then on the target alone in the same copy; blamed on the branch", async () => {
    const fx = fixture();
    const br = fx.branch("red", { "tests/a.txt": "fail\n" });
    const r = await run(fx, br);
    expect(r.out).toMatchObject({ verdict: "failed", blame: "branch" });
    expect(r.out.why).toContain("tests/a.txt");
    const units = callsAt(fx, "unit");
    expect(units.map((c) => [c.argv, c.head === r.out.tip ? "tip" : c.head === r.base ? "target" : c.head])).toEqual([
      [[], "tip"],
      [["tests/a.txt"], "tip"],
      [["tests/a.txt"], "target"],
    ]);
    expect(new Set(units.map((c) => c.cwd))).toEqual(new Set([mergeCopyPath(fx.project)]));
    expect(r.order).toEqual(expect.arrayContaining(["rerun-tip:unit", "rerun-master:copy", "rerun-master:unit"]));
    expect(r.steps.get("check:unit")!.failures?.[0]).toMatchObject({ file: "tests/a.txt" });
  });

  test("reuse: a landing's checks may reuse passes (re-checking 5%); reruns on the merge and on the target alone run fresh", async () => {
    const fx = fixture();
    const br = fx.branch("red-reuse", { "tests/a.txt": "fail\n" });
    await run(fx, br);
    const units = callsAt(fx, "unit");
    expect(units.length).toBe(3);
    // The first run on the merge: passes from identical code may stand, a share re-checked; never fresh.
    expect(units[0]!.env).toMatchObject({ SOVA_STEP: "unit", SOVA_REUSE_SAMPLE: "0.05" });
    expect(units[0]!.env.SOVA_FRESH).toBeUndefined();
    // rerun-tip and rerun-master exist to get new evidence: fresh, no sample.
    for (const c of units.slice(1)) {
      expect(c.env.SOVA_FRESH).toBe("1");
      expect(c.env.SOVA_REUSE_SAMPLE).toBeUndefined();
    }
    expect(units.map((c) => c.env.SOVA_STEP)).toEqual(["unit", "rerun-tip:unit", "rerun-master:unit"]);
    // Setup is no check: told nothing about reuse.
    expect(callsAt(fx, "setup").every((c) => c.env.SOVA_FRESH === undefined && c.env.SOVA_REUSE_SAMPLE === undefined)).toBe(true);
  });

  test("a release run is never skipped past a test check that runs nothing: the same failure that is broken-on-target for a branch waits on the user there, its gates unrun", async () => {
    const usage = { unitIsTestCommand: true, files: { "unit.usage": "1\n" } };
    // Control: a branch's run, same fixture, skips and flags.
    const branchFx = fixture(usage);
    const plain = await run(branchFx, branchFx.branch("ok", { "b.txt": "b\n" }));
    expect(plain.out.verdict).toBe("passed");
    expect(plain.out.broken?.[0]?.check).toBe("unit");
    for (const id of ["check:unit", "rerun-tip:unit", "rerun-master:unit"]) expect(plain.steps.get(id)!.result).toBe("skipped");
    expect(plain.steps.get("rerun-master:unit")).toMatchObject({ broken: true, detail: "Unit tests is broken on master: no test ran (unit: --groups needs a value)" });
    expect(plain.log("rerun-master:unit")).toContain("--groups needs a value");
    const gate = { id: "gate", label: "Release gate", run: ["node", "checks/build.mjs"], timeout: 60, rerun: false, requires: [] };
    for (const o of [{ release: true }, { releaseChecks: [gate] }, { release: true, releaseChecks: [gate] }]) {
      const fx = fixture(usage);
      const before = fx.head();
      const r = await run(fx, fx.branch("rel", { "src/app.txt": "rel\n" }), o);
      expect(r.out.verdict).toBe("unattributed");
      expect(r.out.broken).toBeUndefined();
      expect(r.out.unclear?.[0]?.check).toBe("unit");
      for (const id of ["check:unit", "rerun-tip:unit", "rerun-master:unit"]) expect(r.steps.get(id)!.result).toBe("failed");
      expect(fx.head()).toBe(before);
    }
  });

  test("reuse: every check of a release entry runs fresh, the release's own gates too; so does every check when merge.reuse is false", async () => {
    const fx = fixture();
    const gate = { id: "gate", label: "Release gate", run: ["node", "checks/build.mjs"], timeout: 60, rerun: false, requires: [] };
    const r = await run(fx, fx.branch("rel", { "src/app.txt": "rel\n" }), { release: true, releaseChecks: [gate] });
    expect(r.out.verdict).toBe("passed");
    expect(r.order).toEqual(expect.arrayContaining(["check:build", "check:unit", "check:gate"]));
    const ran = [...callsAt(fx, "build"), ...callsAt(fx, "unit")];
    expect(ran.length).toBe(3);
    for (const c of ran) expect(c.env).toMatchObject({ SOVA_FRESH: "1" });
    expect(ran.every((c) => c.env.SOVA_REUSE_SAMPLE === undefined)).toBe(true);
    const fx2 = fixture();
    await run(fx2, fx2.branch("off", { "src/app.txt": "off\n" }), { reuse: false });
    const off = [...callsAt(fx2, "build"), ...callsAt(fx2, "unit")];
    expect(off.length).toBe(2);
    for (const c of off) expect(c.env).toMatchObject({ SOVA_FRESH: "1" });
    // On (the default), a plain landing: each check may reuse.
    const fx3 = fixture();
    await run(fx3, fx3.branch("on", { "src/app.txt": "on\n" }));
    for (const c of [...callsAt(fx3, "build"), ...callsAt(fx3, "unit")]) expect(c.env).toMatchObject({ SOVA_REUSE_SAMPLE: "0.05" });
  });

  test("reuse: a check that reused passes reads 'N ran, M already passed on identical code'; its log lists each file and its source run", async () => {
    const fx = fixture();
    const br = fx.branch("reuse", { "tests/r1.txt": "reused\n", "tests/r2.txt": "reused\n" });
    const r = await run(fx, br);
    expect(r.out.verdict).toBe("passed");
    const unit = r.steps.get("check:unit")!;
    const all = git(fx.project, ["ls-tree", "--name-only", `${r.out.tip}:tests`]).split("\n").filter((f) => f.endsWith(".txt")).length;
    expect(all > 2).toBe(true);
    expect(unit).toMatchObject({ result: "passed", reused: 2, detail: `${all - 2} ran, 2 already passed on identical code` });
    const log = r.log("check:unit");
    expect(log).toContain("[passes from identical code may stand; 5% of them re-checked (SOVA_REUSE_SAMPLE=0.05)]");
    expect(log).toContain("reused tests/r1.txt · passed 2026-11-05T14:02:00.000Z · feat/x's chat · run t_src");
    expect(log).toContain("reused tests/r2.txt");
    // Build reused nothing: no reuse words, no count.
    expect(r.steps.get("check:build")!.reused).toBeUndefined();
  });

  test("flaky (passes on a rerun) and failing on the target too are noted, never blocking", async () => {
    const fx = fixture({ files: { "tests/b.txt": "fail\n" } });
    const br = fx.branch("mixed", { "tests/a.txt": "flaky\n" });
    const r = await run(fx, br);
    expect(r.out.verdict).toBe("passed");
    expect(r.out.notes.map((x) => x.kind).sort()).toEqual(["flaky", "master-red"]);
    expect(r.out.notes.find((x) => x.kind === "flaky")!.text).toContain("tests/a.txt");
    expect(r.out.notes.find((x) => x.kind === "master-red")!.text).toContain("tests/b.txt");
  });

  test("a whole check naming nothing, red on the target too: unattributed (never landed as the target's); red only with the branch: the branch's", async () => {
    const fx = fixture({ files: { "build.conf": "broken\n" } });
    const br = fx.branch("on-red", { "src/app.txt": "x\n" });
    const r = await run(fx, br);
    expect(r.out).toMatchObject({ verdict: "unattributed", why: "can't tell whose failure: Build fails on master too and names no tests", targetRed: ["Build"], unclear: [{ check: "build", label: "Build", step: "rerun-master:build" }] });
    expect(r.out.blame).toBeUndefined();
    // The tested merge is what Land Anyway would land.
    expect(r.out.tip).toBe(r.merged!);
    expect(r.steps.get("rerun-master:build")!.result).toBe("failed");
    const fx2 = fixture();
    const br2 = fx2.branch("breaks-build", { "build.conf": "broken\n" });
    const r2 = await run(fx2, br2);
    expect(r2.out).toMatchObject({ verdict: "failed", blame: "branch", why: "Build failed (passes on master alone)" });
  });

  test("named failures: the target fails as many tests as the merge, other names: the branch's; only the same names: noted", async () => {
    // Names without files (Kaocha): master fails a, the branch fixes a and breaks b. One failure each side.
    const fx = fixture({ files: { "unit.names-only": "1\n", "tests/a.txt": "fail\n", "tests/b.txt": "ok\n" } });
    const br = fx.branch("swap", { "tests/a.txt": "ok\n", "tests/b.txt": "fail\n" });
    const r = await run(fx, br);
    expect(r.out).toMatchObject({ verdict: "failed", blame: "branch" });
    expect(r.out.why).toContain("b.txt");
    expect(r.out.why).not.toContain("a.txt");
    // Named the same on both sides: master's, noted, lands.
    const fx2 = fixture({ files: { "unit.names-only": "1\n", "tests/a.txt": "fail\n" } });
    const r2 = await run(fx2, fx2.branch("same", { "src/app.txt": "x\n" }));
    expect(r2.out.verdict).toBe("passed");
    expect(r2.out.notes.find((n) => n.kind === "master-red")!.text).toContain("a.txt");
  });

  test("D14, Kaocha's names: the target red on test A, the branch breaks B: the branch's, naming B; breaking only A (its lines moved): noted, lands", async () => {
    const fx = fixture({ files: { "unit.kaocha": "1\n", "tests/a.txt": "fail\n", "tests/b.txt": "ok\n" } });
    const br = fx.branch("breaks-b", { "tests/b.txt": "fail\n" });
    const r = await run(fx, br);
    expect(r.out).toMatchObject({ verdict: "failed", blame: "branch" });
    expect(r.out.why).toContain("app.unit-test/b");
    expect(r.out.why).not.toContain("app.unit-test/a");
    expect(r.out.why).not.toContain("unit_test.clj");
    expect(r.out.notes.find((n) => n.kind === "master-red")!.text).toContain("app.unit-test/a");
    // The control: the branch touches only A (still failing, at another line): the same test, master's; it lands.
    const fx2 = fixture({ files: { "unit.kaocha": "1\n", "tests/a.txt": "fail\n", "tests/b.txt": "ok\n" } });
    const r2 = await run(fx2, fx2.branch("moves-a", { "tests/a.txt": "fail\n\n\n" }));
    expect(r2.out.verdict).toBe("passed");
    expect(r2.out.notes.find((n) => n.kind === "master-red")!.text).toContain("app.unit-test/a");
  });

  test("D15, failures reported by a bare file name (no repo path): followed by name, never 'the target hasn't these files'", async () => {
    const files = { "unit.basename": "1\n", "tests/a.txt": "fail\n", "tests/b.txt": "ok\n" };
    const fx = fixture({ files });
    const r = await run(fx, fx.branch("clean", { "doc.txt": "a comment\n" }));
    expect(r.out.verdict).toBe("passed");
    expect(r.out.notes.find((n) => n.kind === "master-red")!.text).toContain("a.txt");
    expect(r.steps.get("rerun-master:unit")!.detail).not.toContain("hasn't these test files");
    const fx2 = fixture({ files });
    const r2 = await run(fx2, fx2.branch("breaks-b", { "tests/b.txt": "fail\n" }));
    expect(r2.out).toMatchObject({ verdict: "failed", blame: "branch" });
    expect(r2.out.why).toContain("b.txt");
    expect(r2.out.why).not.toContain("a.txt");
  });

  test("setup broken on the target too: machine, nobody blamed; broken only by the branch: the branch's, with the setup log", async () => {
    const fx = fixture({ files: { "setup.conf": "broken\n" } });
    const br = fx.branch("innocent", { "src/app.txt": "x\n" });
    const r = await run(fx, br);
    expect(r.out).toMatchObject({ verdict: "machine", blame: "machine" });
    expect(r.out.why).toContain("on master alone too");
    expect(r.log("setup:prep")).toContain("setup: broken");
    expect(r.order).not.toContain("check:unit");
    const fx2 = fixture();
    const br2 = fx2.branch("breaks-setup", { "setup.conf": "broken\n" });
    const r2 = await run(fx2, br2);
    expect(r2.out).toMatchObject({ verdict: "failed", blame: "branch" });
    expect(r2.out.why).toMatch(/setup \(prep\) fails with your branch and passes on master alone \(log: logs\/\d+-rerun-tip_setup_prep\.log\)/);
  });

  test("setup that fails once (a blip) passes on a rerun on the merge: noted flaky, nobody blamed, the run goes on", async () => {
    const fx = fixture();
    const r = await run(fx, fx.branch("blip", { "setup.conf": "broken-once\n" }));
    expect(r.out.verdict).toBe("passed");
    expect(r.out.notes.find((x) => x.kind === "flaky")!.text).toContain("setup (prep)");
    expect(r.steps.get("rerun-tip:setup:prep")).toMatchObject({ result: "passed" });
    expect(r.order).not.toContain("rerun-master:setup:prep");
  });

  test("a dependency change runs the offline install; one that can't install is the branch's", async () => {
    const fx = fixture();
    const br = fx.branch("deps", { "deps.lock": "v2\n" });
    const r = await run(fx, br);
    expect(r.out.verdict).toBe("passed");
    expect(r.steps.get("install")).toMatchObject({ result: "passed", why: "deps.lock changed" });
    expect(callsAt(fx, "install")).toHaveLength(1);
    const br2 = fx.branch("deps-broken", { "deps.lock": "broken\n" });
    const r2 = await run(fx, br2);
    expect(r2.out).toMatchObject({ verdict: "failed", blame: "branch" });
    expect(r2.out.why).toContain("offline install");
    // A branch that doesn't touch the lockfile installs nothing.
    const br3 = fx.branch("no-deps", { "README.md": "x\n" });
    const r3 = await run(fx, br3);
    expect(r3.steps.has("install")).toBe(false);
  });

  // Sova's own setup step (scripts/copy-node-modules.mjs) matches a test copy's packages to its lockfile; in the
  // landing copy it must not, or a lockfile the store can't install would fail as setup and never reach the offline
  // install's "install it once". With the script's SOVA_VERB=merge skip removed, setup runs the stand-in pnpm, fails
  // on the branch and passes on master alone: "setup (node-modules) fails with your branch", and the pnpm calls exist.
  test("the package-matching setup step skips its install in the landing copy: a lockfile that can't install is still the offline install's", async () => {
    const fx = fixture();
    const def = fx.definition();
    def.setup = [{ id: "node-modules", run: ["node", join(REPO_ROOT, "scripts/copy-node-modules.mjs"), "${main}/node_modules", "node_modules"], inputs: ["deps.lock"] }];
    fx.commitIn(fx.project, { ".sova/project.json": JSON.stringify(def, null, 2) }, "setup copies node_modules and matches it");
    mkdirSync(join(fx.project, "node_modules", "pkg"), { recursive: true });
    writeFileSync(join(fx.project, "node_modules", "pkg", "index.js"), "main's\n");
    // A stand-in pnpm first on PATH: it fails on a broken deps.lock, as an install of a lockfile the store lacks would.
    const bin = join(fx.root, "bin");
    const calls = join(fx.state, "pnpm-calls");
    mkdirSync(bin);
    writeFileSync(join(bin, "pnpm"), `#!/bin/sh\necho "$PWD $*" >> ${JSON.stringify(calls)}\nif grep -q broken deps.lock; then echo "pnpm: not in the store"; exit 1; fi\n`, { mode: 0o755 });
    const path = process.env.PATH;
    process.env.PATH = `${bin}:${path}`;
    try {
      const r = await run(fx, fx.branch("deps-unknown", { "deps.lock": "broken\n" }));
      expect(r.out).toMatchObject({ verdict: "failed", blame: "branch" });
      expect(r.out.why).toContain("install it once");
      expect(r.steps.get("setup:node-modules")).toMatchObject({ result: "passed" });
      expect(r.log("setup:node-modules")).toContain("a landing copy");
      expect(readFileSync(join(r.out.copy!, "node_modules", "pkg", "index.js"), "utf8")).toBe("main's\n");
      expect(existsSync(calls)).toBe(false);
    } finally {
      process.env.PATH = path;
    }
  });

  test("the spec drafts become a docs commit on the merge before any check, and the checks run on it", async () => {
    const fx = fixture();
    await fx.withSpec();
    const br = fx.branch("docs", { "src/app.txt": "documented\n" });
    fx.draft(br.checkout, "docs");
    const r = await run(fx, br, { drafts: true });
    expect(r.out.verdict).toBe("passed");
    expect(r.steps.get("docs")!.result).toBe("passed");
    expect(r.out.tip).not.toBe(r.merged);
    expect(git(fx.project, ["rev-parse", `${r.out.tip}^`])).toBe(r.merged!);
    expect(git(fx.project, ["show", `${r.out.tip}:.sova/spec/claims/b/docs.md`])).toContain("The docs feature");
    expect(git(fx.project, ["log", "-1", "--format=%B", r.out.tip!])).toContain("Sova-Spec-Landing: merge-queue");
    expect(r.order.indexOf("docs")).toBeLessThan(r.order.indexOf("check:build"));
    for (const c of callsAt(fx, "unit")) expect(c.head).toBe(r.out.tip!);
    // The drafts never stay in the copy for the next run.
    const r2 = await run(fx, fx.branch("after", { "README.md": "y\n" }));
    expect(r2.out.verdict).toBe("passed");
    expect(existsSync(join(r2.out.copy!, ".sova/spec/drafts/docs"))).toBe(false);
  });

  test("the docs land with the running Sova's own spec tools: never the agent dir's (linked at an older copy with no `land`), nor a SOVA_SPEC_CORE the server was started with", async () => {
    const fx = fixture();
    await fx.withSpec();
    const scratch = join(fx.root, "old-sova");
    // An older copy of Sova whose draft tool predates `land`, and the pi folder's spec link leading into it.
    const oldCore = join(scratch, "old", "pi-config", "extensions", "spec", "core");
    mkdirSync(oldCore, { recursive: true });
    writeFileSync(join(oldCore, "sova-spec-draft.mjs"), 'console.error("unknown command land"); process.exit(2);\n');
    const agent = join(scratch, "agent");
    mkdirSync(join(agent, "extensions"), { recursive: true });
    symlinkSync(join(scratch, "old", "pi-config", "extensions", "spec"), join(agent, "extensions", "spec"));
    const before = { agent: process.env.PI_CODING_AGENT_DIR, core: process.env.SOVA_SPEC_CORE };
    process.env.PI_CODING_AGENT_DIR = agent;
    process.env.SOVA_SPEC_CORE = join(scratch, "bogus", "core");
    try {
      const br = fx.branch("own-tools", { "src/app.txt": "documented\n" });
      fx.draft(br.checkout, "docs");
      // No test override: the run's own default.
      const r = await run(fx, br, { drafts: true, deps: { specCore: undefined } });
      expect(r.out.verdict).toBe("passed");
      expect(r.steps.get("docs")!.result).toBe("passed");
      expect(git(fx.project, ["show", `${r.out.tip}:.sova/spec/claims/b/docs.md`])).toContain("The docs feature");
      expect(r.log("docs")).not.toContain(scratch);
    } finally {
      for (const [k, v] of [["PI_CODING_AGENT_DIR", before.agent], ["SOVA_SPEC_CORE", before.core]] as const) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  describe("tracked spec drafts (a project that commits its drafts)", () => {
    /** Draft i's name: letters only (a § id takes no digits). */
    const nm = (i: number) => `stale${String.fromCharCode(97 + Math.floor(i / 26) % 26)}${String.fromCharCode(97 + (i % 26))}`;
    /** A project whose drafts are tracked: `n` stale drafts on the target, each adding its own §b/<name>. */
    async function tracked(n: number) {
      const fx = fixture();
      await fx.withSpec();
      writeFileSync(join(fx.project, ".sova/spec/.gitignore"), "");
      writeFileSync(join(fx.project, ".gitignore"), readFileSync(join(fx.project, ".gitignore"), "utf8").replace(".sova/spec/drafts/\n", ""));
      fx.draft(fx.project, nm(0));
      const src = join(fx.project, ".sova/spec/drafts", nm(0));
      for (let i = 1; i < n; i++) {
        const name = nm(i);
        const dst = join(fx.project, ".sova/spec/drafts", name);
        cpSync(src, dst, { recursive: true });
        // Its own claim, so a stale draft that landed would show.
        for (const ext of ["md", "json"]) {
          const from = join(dst, "spec/claims/b", `${nm(0)}.${ext}`);
          writeFileSync(join(dst, "spec/claims/b", `${name}.${ext}`), readFileSync(from, "utf8").replaceAll(nm(0), name));
          rmSync(from);
        }
        writeFileSync(join(dst, "draft.json"), readFileSync(join(dst, "draft.json"), "utf8").replaceAll(nm(0), name));
      }
      // Drafts made in the main checkout on the default branch stay uncommitted there (q4): these old ones were
      // committed before that rule, so its ignore file goes before they are.
      rmSync(join(fx.project, ".sova/spec/drafts/.gitignore"), { force: true });
      git(fx.project, ["add", "-A", ".sova/spec", ".gitignore"]);
      git(fx.project, ["commit", "-q", "-m", `${n} tracked drafts`]);
      return fx;
    }
    const claimsAt = (fx: Fixture, rev: string) => git(fx.project, ["ls-tree", "-r", "--name-only", rev, ".sova/spec/claims/b"]).split("\n").filter(Boolean);
    const draftsAt = (fx: Fixture, rev: string) => git(fx.project, ["ls-tree", "-r", "--name-only", rev, ".sova/spec/drafts"]);

    test("a comment-only branch on a project with hundreds of stale tracked drafts lands cleanly: no docs commit, drafts untouched", async () => {
      const fx = await tracked(200);
      const before = fx.head();
      const br = fx.branch("comment", { "README.md": "# demo\n<!-- a comment -->\n" });
      const r = await run(fx, br, { drafts: true });
      expect(r.out.verdict).toBe("passed");
      expect(draftsAt(fx, before).split("\n").filter((f) => f.endsWith(".md")).length).toBeTruthy();
      expect(r.steps.get("docs")).toMatchObject({ result: "skipped", detail: "no spec drafts of the branch's own" });
      expect(r.out.tip).toBe(r.merged);
      expect(claimsAt(fx, r.out.tip!)).toEqual([]);
      expect(draftsAt(fx, r.out.tip!)).toBe(draftsAt(fx, before));
      expect(git(r.out.copy!, ["status", "--porcelain"])).toBe("");
    });

    test("a branch that edits one of hundreds of tracked drafts the target carries: none is made official, and every one stays exactly as the target has it (al_1 q1)", async () => {
      const fx = await tracked(200);
      const before = fx.head();
      const br = fx.branch("one", { "src/app.txt": "changed\n" });
      fx.editDraft(br.checkout, nm(7), "Stale seven, now meant.");
      // A changed draft needs its chat's note again (the record's text changed).
      spawnSync(process.execPath, [join(REPO_ROOT, "pi-config/extensions/spec/core/sova-spec-draft.mjs"), "evidence", nm(7), "--id", `§b/${nm(7)}`, "--by", "chat", "--verification", "checked", "--note", "--write", "--root", br.checkout, "--json"], { cwd: br.checkout });
      git(br.checkout, ["add", "-A", `.sova/spec/drafts/${nm(7)}`]);
      git(br.checkout, ["commit", "-q", "-m", "stale-7 meant"]);
      const commit = git(br.checkout, ["rev-parse", "HEAD"]);
      const r = await run(fx, { ...br, commit }, { drafts: true });
      expect(r.out.verdict, r.out.why).toBe("passed");
      // An old draft on the target is never the branch's own, edited or not: never re-promoted.
      expect(r.steps.get("docs")).toMatchObject({ result: "skipped", detail: "no spec drafts of the branch's own" });
      expect(claimsAt(fx, r.out.tip!)).toEqual([]);
      // The branch's edit never reaches the target's draft either: the drafts folder is the target's, byte for byte.
      expect(git(fx.project, ["ls-tree", "-r", r.out.tip!, "--", ".sova/spec/drafts"])).toBe(git(fx.project, ["ls-tree", "-r", before, "--", ".sova/spec/drafts"]));
      expect(fx.fileAt(r.out.tip!, "src/app.txt")).toBe("changed\n");
      expect(draftsAt(fx, before).length).toBeTruthy();
      expect(git(r.out.copy!, ["status", "--porcelain"])).toBe("");
    });

    test("a branch whose own draft doesn't fit still gets the plain answer", async () => {
      const fx = await tracked(20);
      const br = fx.branch("misfit", { "src/app.txt": "x\n" });
      fx.draft(br.checkout, "mine");
      // Changed after its chat's note: land refuses it.
      fx.editDraft(br.checkout, "mine", "Changed after the note.");
      const r = await run(fx, br, { drafts: true });
      expect(r.out).toMatchObject({ verdict: "failed", blame: "branch" });
      expect(r.out.why).toMatch(/^your spec drafts don't fit/);
      expect(r.out.why).toContain("§b/mine");
      expect(r.out.why).not.toContain("§b/stale");
    });
  });

  test("a copy that would be under the state root is refused before any git command (the Oct 29 failure)", async () => {
    const fx = fixture();
    const br = fx.branch("ok", { "src/app.txt": "x\n" });
    // A state root that holds the project's parent: the copy beside the project would be inside it.
    const r = await run(fx, br, { deps: { state: fx.parent } });
    expect(r.out.verdict).toBe("machine");
    expect(r.out.why).toMatch(/^refused: .*state root/);
    expect(existsSync(mergeCopyPath(fx.project))).toBe(false);
    expect(git(fx.project, ["worktree", "list"])).not.toContain("-merge");
    expect(callsAt(fx, "setup")).toHaveLength(0);
  });

  test("a branch rule naming a check the target runs only with a selection, with none, is refused: the branch's, no check runs", async () => {
    const fx = fixture({ moreChecks: [{ id: "e2e", label: "Walkthroughs", run: ["node", "checks/unit.mjs"], optional: true, needsSelect: true }] });
    // The branch's own copy of e2e drops needsSelect, so its file parses; the target's still says it needs one.
    const def = fx.definition() as { merge: { checks: { id: string; needsSelect?: boolean }[]; rules?: unknown[] } };
    for (const c of def.merge.checks) if (c.id === "e2e") delete c.needsSelect;
    def.merge.rules = [{ paths: ["src/**"], check: "e2e", why: "the UI changed" }];
    const br = fx.branch("rules", { ".sova/project.json": JSON.stringify(def, null, 2), "src/list.txt": "x\n" });
    const r = await run(fx, br);
    expect(r.out).toMatchObject({ verdict: "failed", blame: "branch" });
    expect(r.out.why).toBe(`your branch's folder rules are refused: src/** → e2e: "e2e" runs with a selection on ${fx.target} and this rule names none`);
    expect(callsAt(fx, "unit")).toHaveLength(0);
  });

  test("a check past its time limit is timed on the target alone (never a void); an abort voids the run", async () => {
    const fx = fixture();
    const def = fx.definition();
    (def.merge as { checks: { timeout?: number }[] }).checks[1]!.timeout = 2;
    fx.commitIn(fx.project, { ".sova/project.json": JSON.stringify(def, null, 2) }, "unit times out at 2 s");
    const br = fx.branch("hang", { "tests/a.txt": "hang\n" });
    const r = await run(fx, br);
    // §app.merge-queue/time-limit: it finishes on the target alone, so the time-out is the branch's.
    expect(r.out).toMatchObject({ verdict: "failed", blame: "branch" });
    expect(r.out.why).toMatch(/^Unit tests ran past its 2 s time limit with your branch and finishes in \d+ s on master alone/);
    const ctl = new AbortController();
    const br2 = fx.branch("hang2", { "tests/b.txt": "hang\n" });
    const pending = run(fx, br2, { signal: ctl.signal });
    for (let i = 0; i < 400 && !callsAt(fx, "unit").some((c) => c.argv.length === 0 && (c.result as string) === "hang" && c.head !== r.out.tip); i++) await new Promise((r) => setTimeout(r, 25));
    ctl.abort();
    expect((await pending).out.verdict).toBe("void");
  });

  test("no checks declared: lands after a clean merge, labelled so; one test command: it is the check", async () => {
    const fx = fixture({ checks: "none" });
    const r = await run(fx, fx.branch("x", { "src/app.txt": "x\n" }));
    expect(r.out).toMatchObject({ verdict: "passed", noChecks: true });
    expect(r.out.notes[0]).toMatchObject({ kind: "no-checks" });
    const fx2 = fixture({ checks: "test-command", target: "main" });
    const r2 = await run(fx2, fx2.branch("y", { "tests/a.txt": "fail\n" }));
    expect(r2.checks).toEqual([{ id: "test", label: "Tests", source: "required" }]);
    expect(r2.out).toMatchObject({ verdict: "failed", blame: "branch" });
    expect(r2.out.why).toContain("passes on main alone");
    expect(callsAt(fx2, "runner").map((c) => c.argv)).toEqual([[], ["tests/a.txt"], ["tests/a.txt"]]);
  });

  test("the review runs beside the checks: ok, notes, blocking (waits for the user), and a reviewer that fails twice (never the branch's)", async () => {
    const fx = fixture({ review: true });
    // A stand-in reviewer: reads review.conf at the commit it is given and answers through deliverReview.
    const started: string[] = [];
    // The change Sova wrote for each reviewer (it has no shell): what it held while the reviewer ran.
    const changes: { summary: string; diff: string; summaryText: string; diffText: string }[] = [];
    const startReviewer: StartReviewer = async (o) => {
      started.push(o.commit);
      if (o.change) changes.push({ ...o.change, summaryText: readFileSync(o.change.summary, "utf8"), diffText: readFileSync(o.change.diff, "utf8") });
      const conf = git(fx.project, ["show", `${o.commit}:review.conf`]);
      if (conf === "crash") throw new Error("reviewer crashed");
      setTimeout(() => {
        const [verdict, ...text] = conf.split(":");
        deliverReview(o.runId, { verdict: verdict!.trim() as "ok", ...(text.length ? { text: text.join(":").trim() } : {}) });
      }, 20);
      return { sessionId: `s-${started.length}`, stop: async () => {} };
    };
    const deps = { startReviewer, reviewTimeoutMs: 10_000 };
    const ok = await run(fx, fx.branch("r-ok", { "src/app.txt": "a\n" }), { review: true, deps });
    expect(ok.out).toMatchObject({ verdict: "passed", review: { verdict: "ok" } });
    expect(started[0]).toBe(ok.out.tip!);
    expect(changes[0]!.summaryText).toMatch(/^M\tsrc\/app\.txt$/m);
    expect(changes[0]!.diffText).toContain("+a");
    expect(existsSync(changes[0]!.summary) || existsSync(changes[0]!.diff)).toBe(false);
    const notes = await run(fx, fx.branch("r-notes", { "review.conf": "notes: a helper is duplicated\n" }), { review: true, deps });
    expect(notes.out.verdict).toBe("passed");
    expect(notes.out.notes.find((x) => x.kind === "review")!.text).toBe("a helper is duplicated");
    const blocking = await run(fx, fx.branch("r-block", { "review.conf": "blocking: leaves a workaround in\n" }), { review: true, deps });
    expect(blocking.out).toMatchObject({ verdict: "review-flagged", tip: blocking.merged });
    const crash = await run(fx, fx.branch("r-crash", { "review.conf": "crash\n" }), { review: true, deps });
    expect(crash.out).toMatchObject({ verdict: "machine", blame: "reviewer" });
    expect(crash.log("review")).toContain("starting reviewer 2 of 2");
    // The queue's own waiter answers too (merge.review when nothing waits in review-step).
    const viaQueue: StartReviewer = async (o) => ({ sessionId: `q-${o.attempt}`, stop: async () => {} });
    const q = await run(fx, fx.branch("r-queue", { "src/app.txt": "q\n" }), { review: true, deps: { startReviewer: viaQueue, reviewTimeoutMs: 10_000 }, awaitReview: async () => ({ verdict: "notes", text: "via the queue", commit: "x", at: "y" }) });
    expect(q.out.notes.find((x) => x.kind === "review")!.text).toBe("via the queue");
    // A branch the checks blame: its own failure wins; the review is never waited on.
    const red = await run(fx, fx.branch("r-red", { "tests/a.txt": "fail\n", "review.conf": "ok\n" }), { review: true, deps });
    expect(red.out).toMatchObject({ verdict: "failed", blame: "branch" });
  });

  test("two projects run at once, each in its own copy (same repo name, different folders): no shared lock, no crossing", async () => {
    const a = fixture({ name: "app" });
    const b = fixture({ name: "app" });
    expect(mergeCopyPath(a.project)).not.toBe(mergeCopyPath(b.project));
    // Each holds its unit check at a gate until both are running: they must overlap to pass.
    const ba = a.branch("x", { "tests/a.txt": "gate a\n" });
    const bb = b.branch("y", { "tests/a.txt": "gate b\n" });
    const ra = run(a, ba);
    const rb = run(b, bb);
    for (let i = 0; i < 400 && !(a.atGate("a") && b.atGate("b")); i++) await new Promise((r) => setTimeout(r, 25));
    expect(a.atGate("a") && b.atGate("b")).toBe(true);
    a.openGate("a");
    b.openGate("b");
    const [oa, ob] = await Promise.all([ra, rb]);
    expect(oa.out).toMatchObject({ verdict: "passed", copy: mergeCopyPath(a.project) });
    expect(ob.out).toMatchObject({ verdict: "passed", copy: mergeCopyPath(b.project) });
    expect(new Set(callsAt(a, "unit").map((c) => c.cwd))).toEqual(new Set([mergeCopyPath(a.project)]));
    expect(new Set(callsAt(b, "unit").map((c) => c.cwd))).toEqual(new Set([mergeCopyPath(b.project)]));
  });

  test("a branch worktree where the copy would go (a branch named merge) is refused, never reset", async () => {
    const fx = fixture();
    git(fx.project, ["worktree", "add", "-q", "-b", "merge", mergeCopyPath(fx.project), fx.target]);
    const mine = join(mergeCopyPath(fx.project), "work-in-progress.txt");
    writeFileSync(mine, "unsaved\n");
    const r = await run(fx, fx.branch("z", { "src/app.txt": "z\n" }));
    expect(r.out.verdict).toBe("machine");
    expect(r.out.why).toMatch(/worktree the queue didn't make \(branch merge\)/);
    expect(readFileSync(mine, "utf8")).toBe("unsaved\n");
  });

  test("one test command that needs a service: the service runs in the copy on its own slot's port, then stops", async () => {
    const { ProjectEngine } = await import("../project-services/engine");
    const { DetachedDriver } = await import("../project-services/drivers");
    const fx = fixture({ checks: "test-command", requireService: { portBase: 47610 } });
    const engine = new ProjectEngine({ driver: new DetachedDriver() });
    const r = await run(fx, fx.branch("svc", { "src/app.txt": "svc\n" }), { deps: { services: engineServices(engine) } });
    expect(r.out.verdict).toBe("passed");
    const runner = callsAt(fx, "runner");
    expect(runner).toHaveLength(1);
    expect(runner[0]!.result).toBe("pass");
    expect(runner[0]!.cwd).toBe(mergeCopyPath(fx.project));
    expect(r.steps.get("services")).toMatchObject({ result: "passed" });
    expect(r.log("services")).toMatch(/down .*: stopped/);
    // Without anything that can start services, it's the machine's problem, never the branch's.
    const r2 = await run(fx, fx.branch("svc2", { "src/app.txt": "svc2\n" }), { deps: { services: undefined } });
    expect(r2.out).toMatchObject({ verdict: "machine" });
    expect(r2.out.why).toMatch(/need svc running/);
  });

  test("a cut a stop interrupted is recovered: a detached worktree with no mark, or a locked record with no folder", async () => {
    const fx = fixture();
    const copy = mergeCopyPath(fx.project);
    git(fx.project, ["worktree", "add", "-q", "--detach", copy, fx.target]);
    const r = await run(fx, fx.branch("after-stop", { "src/app.txt": "a\n" }));
    expect(r.out.verdict).toBe("passed");
    const fx2 = fixture();
    const copy2 = mergeCopyPath(fx2.project);
    git(fx2.project, ["worktree", "add", "-q", "--detach", copy2, fx2.target]);
    git(fx2.project, ["worktree", "lock", copy2]);
    rmSync(copy2, { recursive: true, force: true });
    const r2 = await run(fx2, fx2.branch("after-stop2", { "src/app.txt": "b\n" }));
    expect(r2.out.verdict).toBe("passed");
  });

  test("merge.setup dry run: the declared checks on the target itself, nothing merged; red is the project's own", async () => {
    const fx = fixture();
    const before = fx.head();
    const ok = await run(fx, { branch: fx.target, commit: before }, { tryOnly: true });
    expect(ok.out).toMatchObject({ verdict: "passed" });
    expect(ok.out.tip).toBeUndefined();
    expect(ok.order).not.toContain("merge");
    for (const c of callsAt(fx, "unit")) expect(c.head).toBe(before);
    const red = fixture({ files: { "tests/b.txt": "fail\n" } });
    const r = await run(red, { branch: red.target, commit: red.head() }, { tryOnly: true });
    expect(r.out.verdict).toBe("failed");
    expect(r.out.blame).toBeUndefined();
    expect(r.out.why).toBe("Unit tests fails on master itself");
    const none = fixture({ checks: "none" });
    expect((await run(none, { branch: none.target, commit: none.head() }, { tryOnly: true })).out).toMatchObject({ verdict: "passed", noChecks: true });
  });

  // Setting a branch's drafts aside (drafts-out.ts) must change nothing for a branch that changes no draft, as in
  // every project without a spec: its merge is git's own `merge --no-ff`, so the project's merge hooks run on the
  // merge commit, and a release commit the target already holds merges to nothing. Both broke when every merge
  // became `merge --no-commit` + `commit --no-verify` (no hooks; "Aborting commit due to empty commit message").
  test("a branch that changes no spec draft merges as git merges it: the project's merge hooks run on the merge commit", async () => {
    const fx = fixture();
    const hooks = join(fx.root, "hooks");
    const mark = join(fx.root, "pre-merge-commit.ran");
    mkdirSync(hooks, { recursive: true });
    writeFileSync(join(hooks, "commit-msg"), "#!/bin/sh\nprintf '\\nHook-Ran: commit-msg\\n' >> \"$1\"\n", { mode: 0o755 });
    writeFileSync(join(hooks, "pre-merge-commit"), `#!/bin/sh\necho ran >> '${mark}'\n`, { mode: 0o755 });
    // The merge copy is a worktree of the project's repository: it shares this config.
    git(fx.project, ["config", "core.hooksPath", hooks]);
    const r = await run(fx, fx.branch("hooked", { "src/app.txt": "hooked\n" }));
    expect(r.out.verdict).toBe("passed");
    expect(git(r.out.copy!, ["log", "-1", "--format=%B", r.merged!])).toContain("Hook-Ran: commit-msg");
    expect(existsSync(mark)).toBe(true);
  });

  test("a release commit the target already holds merges to nothing, as git merges it: the run changes nothing, never the machine's failure", async () => {
    const rel = fixture();
    const held = rel.head();
    rel.commitIn(rel.project, { "README.md": "# later\n" }, "master moves on");
    const rr = await run(rel, { branch: "release", commit: held }, { release: true });
    expect(rr.steps.get("merge")).toMatchObject({ result: "passed" });
    expect(rr.out.verdict).toBe("nothing");
  });

  test("a minimal definition (merge checks only: no setup, no services) runs and lands", async () => {
    const fx = fixture();
    fx.commitIn(fx.project, { ".sova/project.json": JSON.stringify({ version: 1, merge: { checks: [{ id: "tests", label: "Tests", run: ["sh", "-c", "node checks/unit.mjs"] }] } }) }, "minimal definition");
    const r = await run(fx, fx.branch("min", { "src/app.txt": "m\n" }));
    expect(r.out).toMatchObject({ verdict: "passed" });
    expect(r.order).toEqual(["copy", "merge", "docs", "check:tests"]);
    const r2 = await run(fx, fx.branch("min-red", { "tests/a.txt": "fail\n" }));
    expect(r2.out).toMatchObject({ verdict: "failed", blame: "branch" });
  });

  test("every step's log exists from its first line", async () => {
    const fx = fixture();
    const r = await run(fx, fx.branch("logs", { "tests/a.txt": "fail\n" }));
    const files = readdirSync(join(r.runDir, "logs")).filter((f) => f.endsWith(".log"));
    expect(files.length).toBe(r.steps.size);
    for (const s of r.steps.values()) expect(readFileSync(join(r.runDir, s.log), "utf8")).toMatch(/^== /);
  });
});

/**
 * A stand-in for Sova's own runner (scripts/run-tests.mjs) as the target alone may carry it: tests/group-*.txt are a
 * slow group's files, which `--landing` runs only when the change triggers them (SOVA_MERGE_CHANGED names a file),
 * whatever files are named; everyday files always run. With `runner.reports-ran` in the tree it lists the files it ran
 * in SOVA_OUT (`ranFiles`), as the runner does now; without it, it is the old runner, which lists none.
 */
const LANDING_RUNNER = (calls: string) => `
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
const named = args.filter((a) => !a.startsWith("-") && a.startsWith("tests/"));
appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ argv: args, head: process.env.SOVA_MERGE_TIP }) + "\\n");
const all = readdirSync("tests").filter((f) => f.endsWith(".txt")).sort().map((f) => "tests/" + f);
let files = named.length ? all.filter((f) => named.includes(f)) : all;
if (args.includes("--landing")) {
  const changed = process.env.SOVA_MERGE_CHANGED ? readFileSync(process.env.SOVA_MERGE_CHANGED, "utf8").trim() : "";
  // runner.named-filtered: named files are filtered too, on the merge as well (the landing selection never re-triggers
  // a group for a named file), so a rerun of a group file runs nothing anywhere.
  if (!changed || (named.length && existsSync("runner.named-filtered"))) files = files.filter((f) => !f.startsWith("tests/group-"));
}
const failures = files.filter((f) => readFileSync(f, "utf8").trim() === "fail").map((f) => ({ file: f, name: f }));
const out = { passed: files.length - failures.length, failed: failures.length, errors: 0, skipped: 0, failures, failingFiles: failures.map((f) => f.file) };
if (existsSync("runner.reports-ran")) out.ranFiles = files;
if (process.env.SOVA_OUT) writeFileSync(process.env.SOVA_OUT, JSON.stringify(out));
for (const f of failures) console.log("FAIL " + f.file);
process.exit(failures.length ? 1 : 0);
`;

/** A project whose integration check is the landing selection (no `test` command unless `withTest`). */
function landingProject(o: { newRunner: boolean; withTest?: boolean; files: Record<string, string> }) {
  const fx = fixture({ files: o.files });
  const calls = join(fx.state, "lt-calls.jsonl");
  writeFileSync(calls, "");
  const def = fx.definition();
  (def.merge as Record<string, unknown>).checks = [{ id: "integration", label: "Integration", run: ["node", "lt.mjs", "--integration", "--landing"], rerun: true, timeout: 60 }];
  if (o.withTest) def.test = { run: ["node", "lt.mjs"], timeout: 60, smoke: ["tests/every.txt"] };
  fx.commitIn(fx.project, { "lt.mjs": LANDING_RUNNER(calls), ".sova/project.json": JSON.stringify(def), ...(o.newRunner ? { "runner.reports-ran": "1\n" } : {}) }, "landing runner");
  const ltCalls = () => readFileSync(calls, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { argv: string[] });
  return { fx, ltCalls };
}

describe("whose failure, never on a guess (a file the target's rerun never ran)", () => {
  test("the target's rerun ran only the everyday file (its group file filtered out): unattributed, never the branch's", async () => {
    const { fx } = landingProject({ newRunner: true, files: { "tests/every.txt": "fail\n", "tests/group-slow.txt": "pass\n" } });
    const r = await run(fx, fx.branch("both", { "tests/group-slow.txt": "fail\n" }));
    expect(r.out.verdict).toBe("unattributed");
    expect(r.out.blame).toBeUndefined();
    expect(r.out.unclear?.[0]?.check).toBe("integration");
    expect(r.out.unclear?.[0]?.why).toContain("tests/group-slow.txt");
  });

  test("the target carries the old runner (no ranFiles) and the tip fails a group file: unattributed, not the branch's", async () => {
    const { fx } = landingProject({ newRunner: false, files: { "tests/every.txt": "pass\n", "tests/group-slow.txt": "pass\n" } });
    const r = await run(fx, fx.branch("group", { "tests/group-slow.txt": "fail\n", "runner.reports-ran": "1\n" }));
    expect(r.out.verdict).toBe("unattributed");
    expect(r.out.blame).toBeUndefined();
    expect(r.out.unclear?.[0]?.check).toBe("integration");
  });

  test("a check that is the project's test command with selection flags reruns exactly the failed files with the test command alone", async () => {
    const { fx, ltCalls } = landingProject({ newRunner: false, withTest: true, files: { "tests/every.txt": "pass\n", "tests/group-slow.txt": "pass\n" } });
    const r = await run(fx, fx.branch("group-run", { "tests/group-slow.txt": "fail\n" }));
    // The target alone runs the group file (no landing filter), it passes there: the branch's.
    expect(r.out).toMatchObject({ verdict: "failed", blame: "branch" });
    expect(r.out.why).toContain("tests/group-slow.txt");
    expect(ltCalls().map((c) => c.argv)).toEqual([["--integration", "--landing"], ["tests/group-slow.txt"], ["tests/group-slow.txt"]]);
  });

  test("the rerun on the merge runs none of the failed files (filtered out): not flaky, on to the target alone; with ranFiles or by counts", async () => {
    for (const newRunner of [true, false]) {
      const { fx, ltCalls } = landingProject({ newRunner, files: { "tests/every.txt": "pass\n", "tests/group-slow.txt": "pass\n", "runner.named-filtered": "1\n" } });
      const r = await run(fx, fx.branch(`tip-filter-${newRunner}`, { "tests/group-slow.txt": "fail\n" }));
      // Never "flaky" on a rerun that never ran it: the target's rerun is asked too, and can't tell either.
      expect(r.out.notes.some((x) => x.kind === "flaky")).toBe(false);
      expect(r.out.verdict).toBe("unattributed");
      expect(r.out.unclear?.[0]?.check).toBe("integration");
      expect(r.steps.get("rerun-tip:integration")!.result).toBe("failed");
      expect(ltCalls().length).toBe(3);
    }
  });

  test("the target's rerun ran nothing (a 0/0 report, exit 0): unclear, never the branch's, by whole check and by name", async () => {
    // wc.conf decides: "red" (the tip) fails naming no file (and, with wc.byname, one test by name only); "empty" (the
    // target alone) runs nothing: {passed: 0, failed: 0, ranFiles: []} and exit 0, as run-tests --groups with an empty
    // selection does.
    const WC = `
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const c = existsSync("wc.conf") ? readFileSync("wc.conf", "utf8").trim() : "empty";
const out = (o) => process.env.SOVA_OUT && writeFileSync(process.env.SOVA_OUT, JSON.stringify(o));
if (c === "red") {
  out({ passed: 0, failed: 1, errors: 0, skipped: 0, failures: existsSync("wc.byname") ? [{ name: "app.slow-test/one" }] : [], failingFiles: [] });
  console.log("check: red");
  process.exit(1);
}
out({ passed: 0, failed: 0, errors: 0, skipped: 0, failures: [], failingFiles: [], ranFiles: [] });
console.log("check: nothing to run");
`;
    for (const byName of [false, true]) {
      const fx = fixture();
      const def = fx.definition();
      (def.merge as Record<string, unknown>).checks = [{ id: "slow", label: "Slow group", run: ["node", "wc.mjs"], rerun: true, timeout: 60 }];
      fx.commitIn(fx.project, { "wc.mjs": WC, ".sova/project.json": JSON.stringify(def), ...(byName ? { "wc.byname": "1\n" } : {}) }, "a check that can run nothing");
      const r = await run(fx, fx.branch(`wc-${byName}`, { "wc.conf": "red\n" }));
      expect(r.out.verdict).toBe("unattributed");
      expect(r.out.blame).toBeUndefined();
      expect(r.out.unclear?.[0]?.check).toBe("slow");
      expect(r.steps.get("rerun-master:slow")!.detail).toContain("ran no test");
    }
  });
});


describe("a leftover git lock in the merge copy (§app.merge-queue/run)", () => {
  /** The copy's own git dir, after a first run made the copy. */
  const copyGitDir = (fx: Fixture) => git(mergeCopyPath(fx.project), ["rev-parse", "--path-format=absolute", "--git-dir"]);
  const leaveLock = (file: string, ageMs: number) => {
    writeFileSync(file, "");
    const t = (Date.now() - ageMs) / 1000;
    utimesSync(file, t, t);
  };
  /** A process table of our own (as /proc has it), so another user's git on this host never decides a test. */
  const table = (fx: Fixture, procs: { pid: number; cwd: string }[] = []) => {
    const root = join(fx.root, `proc-${++n}`);
    mkdirSync(root, { recursive: true });
    for (const p of procs) {
      mkdirSync(join(root, String(p.pid)));
      writeFileSync(join(root, String(p.pid), "cmdline"), "/usr/bin/git\0status\0");
      writeFileSync(join(root, String(p.pid), "environ"), "PATH=/usr/bin");
      symlinkSync(p.cwd, join(root, String(p.pid), "cwd"));
    }
    return { procRoot: root, settleMs: 1, hostGits: async () => null };
  };

  test("nothing uses it: cleared, the run goes on and passes; the Copy step's log and the run's activity say so", async () => {
    const fx = fixture();
    expect((await run(fx, fx.branch("first", { "README.md": "# one\n" }))).out.verdict).toBe("passed");
    const lock = join(copyGitDir(fx), "index.lock");
    leaveLock(lock, 34 * 60_000);
    const r = await run(fx, fx.branch("second", { "README.md": "# two\n" }), { deps: { locks: table(fx) } });
    expect(r.out.verdict).toBe("passed");
    expect(existsSync(lock)).toBe(false);
    const line = `Cleared a leftover git lock in the merge copy (${lock}), 34 min old; nothing was using it.`;
    expect(r.log("copy")).toContain(line);
    expect(r.events.filter((e) => e.kind === "note" && e.note === "lock-cleared").map((e) => e.why)).toEqual([line]);
  });

  test("a lock met at the merge itself, later in the run: cleared there and the merge done in the same run", async () => {
    const fx = fixture();
    expect((await run(fx, fx.branch("first", { "README.md": "# one\n" }))).out.verdict).toBe("passed");
    const lock = join(copyGitDir(fx), "index.lock");
    const br = fx.branch("second", { "src/app.txt": "two\n" });
    // Left just as the merge step starts (the copy step before it found none).
    const r = await run(fx, br, { deps: { locks: table(fx) }, onStep: (s) => s.id === "merge" && s.result === "running" && !existsSync(lock) && leaveLock(lock, 34 * 60_000) });
    expect(r.out.verdict).toBe("passed");
    expect(git(fx.project, ["rev-parse", `${r.out.tip}^2`])).toBe(br.commit);
    expect(existsSync(lock)).toBe(false);
    expect(r.log("copy")).not.toContain("Cleared a leftover git lock");
    expect(r.log("merge")).toContain(`Cleared a leftover git lock in the merge copy (${lock}), 34 min old; nothing was using it.`);
  });

  test("a leftover AUTO_MERGE.lock at the merge (git stops after writing the files): cleared, the copy put back, the merge done", async () => {
    const fx = fixture();
    expect((await run(fx, fx.branch("first", { "README.md": "# one\n" }))).out.verdict).toBe("passed");
    const lock = join(copyGitDir(fx), "AUTO_MERGE.lock");
    const br = fx.branch("second", { "src/new.txt": "new\n" });
    const r = await run(fx, br, { deps: { locks: table(fx) }, onStep: (s) => s.id === "merge" && s.result === "running" && !existsSync(lock) && leaveLock(lock, 34 * 60_000) });
    expect(r.out.verdict).toBe("passed");
    expect(git(fx.project, ["rev-parse", `${r.out.tip}^2`])).toBe(br.commit);
    expect(existsSync(lock)).toBe(false);
    expect(r.log("merge")).toContain(`Cleared a leftover git lock in the merge copy (${lock}), 34 min old; nothing was using it.`);
  });

  test("a git working in the copy holds it: never touched; the run is the machine's with the lock's reason, never a conflict", async () => {
    const fx = fixture();
    expect((await run(fx, fx.branch("first", { "README.md": "# one\n" }))).out.verdict).toBe("passed");
    const lock = join(copyGitDir(fx), "index.lock");
    const copy = mergeCopyPath(fx.project);
    // At the merge, so a lock that stays there is never read as the branch's conflict.
    const r = await run(fx, fx.branch("second", { "README.md": "# two\n" }), { deps: { locks: table(fx, [{ pid: 4242, cwd: copy }]) }, onStep: (s) => s.id === "merge" && s.result === "running" && !existsSync(lock) && leaveLock(lock, 34 * 60_000) });
    expect(r.out).toMatchObject({ verdict: "machine", lock: { file: lock, now: false } });
    expect(r.out.why).toBe(`The merge copy's git lock ${lock} (34 min old) is in use by a running git (pid 4242 in ${copy}): Sova never removes a lock a git is using. Resume tries again.`);
    expect(existsSync(lock)).toBe(true);
    expect(r.events.some((e) => e.kind === "note" && e.note === "lock-cleared")).toBe(false);
    rmSync(lock, { force: true });
  });

  test("an unrelated lock in the shared git folder, a git in the main checkout: a conflicting branch is the branch's conflict, never the machine's", async () => {
    const fx = fixture();
    expect((await run(fx, fx.branch("first", { "README.md": "# one\n" }))).out.verdict).toBe("passed");
    const common = git(fx.project, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
    const unrelated = join(common, "refs", "heads", "unrelated.lock");
    writeFileSync(unrelated, "");
    try {
      const br = fx.branch("conf", { "src/list.txt": "alpha\nbravo\ncharlie\ndelta\n" });
      fx.commitIn(fx.project, { "src/list.txt": "alpha\nbravo\ncharlie\necho\n" }, "master: echo");
      const r = await run(fx, br, { deps: { locks: table(fx, [{ pid: 4343, cwd: fx.project }]) } });
      expect(r.out).toMatchObject({ verdict: "conflict", conflict: { files: ["src/list.txt"] } });
      expect(r.out.lock).toBeUndefined();
      expect(existsSync(unrelated)).toBe(true);
    } finally {
      rmSync(unrelated, { force: true });
    }
  });

  test("a merge that conflicts while a git holds one of the copy's own locks it never needed: the branch's conflict", async () => {
    const fx = fixture();
    expect((await run(fx, fx.branch("first", { "README.md": "# one\n" }))).out.verdict).toBe("passed");
    const headLock = join(copyGitDir(fx), "HEAD.lock");
    const br = fx.branch("conf", { "src/list.txt": "alpha\nbravo\ncharlie\ndelta\n" });
    fx.commitIn(fx.project, { "src/list.txt": "alpha\nbravo\ncharlie\necho\n" }, "master: echo");
    // A conflicting merge stops before it moves HEAD: the held HEAD.lock didn't stop it.
    const r = await run(fx, br, { deps: { locks: table(fx, [{ pid: 4444, cwd: mergeCopyPath(fx.project) }]) }, onStep: (s) => s.id === "merge" && s.result === "running" && !existsSync(headLock) && leaveLock(headLock, 34 * 60_000) });
    rmSync(headLock, { force: true });
    expect(r.out).toMatchObject({ verdict: "conflict", conflict: { files: ["src/list.txt"] } });
    expect(r.out.lock).toBeUndefined();
  });

  test("Sova can't see folders and the lock is young: the run says the queue pauses at once", async () => {
    const fx = fixture();
    expect((await run(fx, fx.branch("first", { "README.md": "# one\n" }))).out.verdict).toBe("passed");
    const lock = join(copyGitDir(fx), "index.lock");
    leaveLock(lock, 2 * 60_000);
    const r = await run(fx, fx.branch("second", { "README.md": "# two\n" }), { deps: { locks: { procRoot: join(fx.root, "no-proc"), hostGits: async () => [], settleMs: 1 } } });
    expect(r.out).toMatchObject({ verdict: "machine", lock: { file: lock, now: true } });
    expect(r.out.why).toContain(`The merge copy's git lock ${lock} is 2 min old, and Sova can't see which folder each git on this computer works in`);
    expect(existsSync(lock)).toBe(true);
  });
});
