// The regenerate step (§app.merge-queue/regenerate) in one merge run on real throwaway repositories: a conflict wholly
// in the files the target's definition regenerates settles itself after setup and the install; a conflict holding any
// other file, or a command that changes anything else, goes the usual way; a dry run rehearses it.
import { after, describe, test } from "node:test";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "./testing/expect";
import type { MergeEntry, MergeEventInput, RunStep } from "../../shared/merge-queue";
import { parseDefinition } from "../../shared/project-contract";
import type { RunInput } from "./contract";
import { Fixture, git, REPO_ROOT } from "./testing/repo";
import { makeRunMerge } from "./run";

// The install puts the lockfile's dependencies where the command reads them (ignored, as installed packages are); the
// command builds gen/out.txt from them and a source file, and records how it was called in the run's data folder.
const INSTALL = `import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
mkdirSync(".deps", { recursive: true });
writeFileSync(".deps/installed.txt", readFileSync("deps.lock", "utf8").trim());
`;
const REGEN = `import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
writeFileSync(join(process.env.SOVA_DATA, "regen.json"), JSON.stringify({ argv: process.argv.slice(2), paths: process.env.SOVA_REGENERATE_PATHS }));
const deps = readFileSync(".deps/installed.txt", "utf8");
writeFileSync("gen/out.txt", "built from " + deps + " with " + readFileSync("src/feature.txt", "utf8").trim() + "\\n");
if (existsSync("src/stray-mode")) writeFileSync("src/stray.txt", "not a generated file\\n");
`;

const fixtures: Fixture[] = [];
after(() => {
  for (const f of fixtures) f.dispose();
});
const REGENERATE = { paths: ["gen/**"], run: ["node", "regen.mjs"] };
const fixture = (o: { declared?: boolean } = {}) => {
  const f = new Fixture({
    merge: { install: { run: ["node", "inst.mjs"], inputs: ["deps.lock"] }, ...(o.declared === false ? {} : { regenerate: REGENERATE }) },
    files: {
      ".gitignore": ".setup-done\n.sova/spec/drafts/\nnode_modules/\n.agent/\n.deps/\n",
      "inst.mjs": INSTALL,
      "regen.mjs": REGEN,
      "src/feature.txt": "none\n",
      "gen/out.txt": "built from v1 with none\n",
    },
  });
  fixtures.push(f);
  return f;
};

let n = 0;
async function run(fx: Fixture, br: { branch: string; commit: string }, o: { tryOnly?: boolean } = {}) {
  const runId = `mr_g${++n}`;
  const runDir = join(fx.root, "runs", runId);
  mkdirSync(runDir, { recursive: true });
  const base = fx.head();
  const commit = o.tryOnly ? base : br.commit;
  const entry = { id: `me_${n}`, project: "p1", target: fx.target, branch: br.branch, commit, approval: { by: "land-button", at: new Date().toISOString(), commit }, state: "checking", runs: [runId], picks: [], notes: [], createdAt: "", updatedAt: "" } as MergeEntry;
  const steps = new Map<string, RunStep>();
  const order: string[] = [];
  const events: MergeEventInput[] = [];
  const input: RunInput = {
    runId,
    entry,
    project: { id: "p1", root: fx.project, target: fx.target, def: parseDefinition(fx.fileAt(base, ".sova/project.json")!) },
    base,
    commit,
    runDir,
    picks: [],
    review: false,
    signal: new AbortController().signal,
    ...(o.tryOnly ? { tryOnly: true as const } : {}),
    awaitReview: () => new Promise(() => {}),
  };
  const out = await makeRunMerge({ specCore: join(REPO_ROOT, "pi-config/extensions/spec/core") })(input, {
    step: (s) => {
      if (!steps.has(s.id)) order.push(s.id);
      steps.set(s.id, s);
    },
    checks: () => {},
    event: (e) => events.push(e),
  });
  const data = join(runDir, "data", "regen.json");
  const regen = existsSync(data) ? (JSON.parse(readFileSync(data, "utf8")) as { argv: string[]; paths: string }) : null;
  return { out, steps, order, events, regen };
}

/** The target moves on: a source the generated file reads changes, and the file is rebuilt there. */
const moveTarget = (fx: Fixture, more: Record<string, string> = {}) => fx.commitIn(fx.project, { "src/feature.txt": "feature-A\n", "gen/out.txt": "built from v1 with feature-A\n", ...more }, "master: feature A");

describe("the regenerate step", () => {
  test("a branch that changes an install input and conflicts in a file built from the installed dependencies reaches the checks with the file rebuilt", async () => {
    const fx = fixture();
    const br = fx.branch("deps", { "deps.lock": "v2\n", "gen/out.txt": "built from v2 with none\n" });
    moveTarget(fx);
    const r = await run(fx, br);
    expect(r.out.verdict).toBe("passed");
    // Merge, setup, install, regenerate, then the checks: the command saw the branch's dependencies and the target's source.
    const at = (id: string) => r.order.indexOf(id);
    expect(at("merge")).toBeLessThan(at("setup:prep"));
    expect(at("setup:prep")).toBeLessThan(at("install"));
    expect(at("install")).toBeLessThan(at("regenerate"));
    expect(at("regenerate")).toBeLessThan(at("check:build"));
    expect(r.steps.get("regenerate")).toMatchObject({ kind: "regenerate", label: "Regenerate conflicted files", result: "passed" });
    expect(git(fx.project, ["show", `${r.out.tip}:gen/out.txt`])).toBe("built from v2 with feature-A");
    expect(r.regen).toEqual({ argv: ["gen/out.txt"], paths: "gen/out.txt" });
    // Folded into the merge commit: still the merge of exactly the approved commit onto the target.
    expect(git(fx.project, ["rev-parse", `${r.out.tip}^2`])).toBe(br.commit);
    expect(r.out.notes.find((x) => x.kind === "regenerated")?.text).toContain("gen/out.txt");
    expect(r.events.some((e) => e.kind === "note" && e.note === "regenerated")).toBe(true);
  });

  test("a conflict holding a hand-written file goes the usual way: nothing is regenerated", async () => {
    const fx = fixture();
    const br = fx.branch("mixed", { "deps.lock": "v2\n", "gen/out.txt": "built from v2 with none\n", "src/list.txt": "alpha\nbravo\ndelta\n" });
    moveTarget(fx, { "src/list.txt": "alpha\nbravo\necho\n" });
    const r = await run(fx, br);
    expect(r.out).toMatchObject({ verdict: "conflict", conflict: { files: ["gen/out.txt", "src/list.txt"] } });
    expect(r.steps.has("regenerate")).toBe(false);
    expect(r.regen).toBeNull();
    expect(git(r.out.copy!, ["status", "--porcelain"])).toBe("");
  });

  test("a command that changes a file outside the declared paths goes the usual way, with the step's log", async () => {
    const fx = fixture();
    const br = fx.branch("stray", { "deps.lock": "v2\n", "gen/out.txt": "built from v2 with none\n", "src/stray-mode": "on\n" });
    moveTarget(fx);
    const r = await run(fx, br);
    expect(r.out).toMatchObject({ verdict: "conflict", conflict: { files: ["gen/out.txt"] } });
    expect(r.steps.get("regenerate")).toMatchObject({ result: "failed" });
    expect(r.steps.get("regenerate")!.detail).toContain("src/stray.txt");
    expect(r.out.why).toContain(r.steps.get("regenerate")!.log);
    expect(r.order).not.toContain("check:build");
    expect(r.events.some((e) => e.kind === "note" && e.note === "regenerate-fell-back")).toBe(true);
  });

  test("read from the target's definition only: a branch that declares it for itself gets no regenerate step", async () => {
    const fx = fixture({ declared: false });
    const def = fx.definition() as { merge: Record<string, unknown> };
    def.merge = { ...def.merge, regenerate: REGENERATE };
    const br = fx.branch("own-key", { ".sova/project.json": JSON.stringify(def, null, 2) + "\n", "deps.lock": "v2\n", "gen/out.txt": "built from v2 with none\n" });
    moveTarget(fx);
    const r = await run(fx, br);
    expect(r.out).toMatchObject({ verdict: "conflict", conflict: { files: ["gen/out.txt"] } });
    expect(r.steps.has("regenerate")).toBe(false);
    expect(r.regen).toBeNull();
  });

  // Setup (or the install) may rebuild a declared file itself, e.g. a codegen postinstall: the command then changes
  // nothing on top of it, and what is committed must still be what the checks see, the branch's entry included.
  test("a generated file setup already rebuilt is committed as the checks see it; a dry run whose committed file setup rewrites fails", async () => {
    const GEN = `import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
mkdirSync("gen", { recursive: true });
writeFileSync("gen/index.txt", readdirSync("src/entries").sort().map((f) => f.replace(/\\.txt$/, "")).join("\\n") + "\\n");
`;
    // Setup's own step "gen" runs the generator too (fresh copy per fixture: setup really runs, nothing cached).
    const setupBuilds = () => {
      const f = new Fixture({ merge: { regenerate: { paths: ["gen/**"], run: ["node", "gen.mjs"] } }, files: { "gen.mjs": GEN, "src/entries/a.txt": "a\n", "gen/index.txt": "a\n" } });
      fixtures.push(f);
      const def = f.definition() as { setup: unknown[] };
      def.setup = [...def.setup, { id: "gen", run: ["node", "gen.mjs"] }];
      f.commitIn(f.project, { ".sova/project.json": JSON.stringify(def, null, 2) + "\n" }, "setup builds the index");
      return f;
    };
    const fx = setupBuilds();
    const br = fx.branch("entry-b", { "src/entries/b.txt": "b\n", "gen/index.txt": "a\nb\n" });
    fx.commitIn(fx.project, { "src/entries/c.txt": "c\n", "gen/index.txt": "a\nc\n" }, "master: entry c");
    const r = await run(fx, br);
    expect(r.out.verdict).toBe("passed");
    expect(r.steps.get("regenerate")).toMatchObject({ result: "passed" });
    // What lands is what the checks ran on: the branch's entry and the target's, never the target's side alone.
    expect(git(fx.project, ["show", `${r.out.mergeSha}:gen/index.txt`])).toBe("a\nb\nc");
    expect(git(fx.project, ["show", `${r.out.tip}:gen/index.txt`])).toBe("a\nb\nc");
    // The dry run is held to the same: a committed generated file that setup rewrites isn't up to date.
    const stale = setupBuilds();
    stale.commitIn(stale.project, { "src/entries/d.txt": "d\n" }, "master: entry d, index not rebuilt");
    const dry = await run(stale, { branch: stale.target, commit: stale.head() }, { tryOnly: true });
    expect(dry.steps.get("setup:gen")).toMatchObject({ result: "passed" });
    expect(dry.out.verdict).toBe("failed");
    expect(dry.out.why).toContain("gen/index.txt as committed differs from what setup, the install and the regenerate command build");
  });

  test("a dry run rehearses it after setup and the install: on an up-to-date copy the command must change nothing", async () => {
    const fx = fixture();
    const ok = await run(fx, { branch: fx.target, commit: fx.head() }, { tryOnly: true });
    expect(ok.out.verdict).toBe("passed");
    expect(ok.order.indexOf("install")).toBeLessThan(ok.order.indexOf("regenerate"));
    expect(ok.steps.get("regenerate")).toMatchObject({ result: "passed" });
    expect(ok.regen?.argv).toEqual(["gen/out.txt"]);
    fx.commitIn(fx.project, { "gen/out.txt": "stale\n" }, "master: a stale generated file");
    const stale = await run(fx, { branch: fx.target, commit: fx.head() }, { tryOnly: true });
    expect(stale.out.verdict).toBe("failed");
    expect(stale.out.why).toContain("changes gen/out.txt on an up-to-date copy");
    expect(stale.order).not.toContain("check:build");
  });
});
