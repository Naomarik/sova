import { describe, test } from "node:test";
import { expect } from "./testing/expect";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseDefinition, type ProjectDef } from "../../shared/project-contract";
import { SPEC_CORE } from "../spec-runner";
import { scratchRoot } from "../test-scratch";
import { checksOf, envOf, failingFilesIn, freshOf, planChecks, readCheckOut, rerunArgvOf, reusedWords, templateVarsOf, testKey } from "./checks";
import { isReleaseRun, passedEnd } from "./run";

const svc = { web: { cmd: ["node", "web.js"], ports: { http: { base: 5100 } } } };
const def = (extra: Record<string, unknown>): ProjectDef => parseDefinition(JSON.stringify({ version: 1, services: svc, ...extra }));
const declared = def({
  merge: {
    checks: [
      { id: "typecheck", run: ["tsc"] },
      { id: "unit", label: "Unit tests", run: ["node", "t.mjs"], rerun: true },
      { id: "replay", run: ["node", "replay.mjs"] },
      { id: "tour", label: "Tours", run: ["node", "tours.mjs"], optional: true, rerun: true },
    ],
  },
});

describe("what a run checks", () => {
  test("checksOf: a declared list, one test command, none declared, or not set up", () => {
    expect(checksOf(declared)).toBe("declared");
    expect(checksOf(def({ merge: { checks: "none" } }))).toBe("none");
    expect(checksOf(def({ test: { run: ["npm", "test"], smoke: ["a"] } }))).toBe("test-command");
    // A merge section without checks falls back to the test command.
    expect(checksOf(def({ merge: { target: "main" }, test: { run: ["npm", "test"], smoke: ["a"] } }))).toBe("test-command");
    expect(checksOf(def({}))).toBe("unset");
    expect(checksOf(null)).toBe("unset");
  });

  test("the required set in order; optional checks only when picked", () => {
    expect(planChecks(declared).map((c) => [c.id, c.source])).toEqual([["typecheck", "required"], ["unit", "required"], ["replay", "required"]]);
  });

  test("picks add, never drop: an optional check, a narrowed rerun of a required one, a required one forced; unknown ids dropped", () => {
    const list = planChecks(declared, [
      { id: "tour", label: "x", source: "picked", why: "composer changed", select: ["server/tours/composer.integration.test.ts"] },
      { id: "unit", label: "x", source: "picked", why: "store changed", select: ["src/lib/store.test.ts", "--evil"] },
      { id: "replay", label: "x", source: "picked", why: "spec engine touched" },
      { id: "rm-rf", label: "x", source: "picked", why: "nope" },
      { id: "typecheck", label: "x", source: "picked", why: "again" },
    ]);
    expect(list.map((c) => c.id)).toEqual(["typecheck", "unit", "replay", "tour", "unit+1"]);
    expect(list.every((c) => c.id !== "rm-rf")).toBe(true);
    const replay = list.find((c) => c.id === "replay")!;
    expect(replay).toMatchObject({ source: "picked", why: "spec engine touched", picked: true });
    expect(list.find((c) => c.id === "typecheck")).toMatchObject({ source: "picked", why: "again" });
    const tour = list.find((c) => c.id === "tour")!;
    expect(tour).toMatchObject({ source: "picked", why: "composer changed", select: ["server/tours/composer.integration.test.ts"], label: "Tours (server/tours/composer.integration.test.ts)" });
    // A selector that reads as a flag is dropped.
    expect(list.find((c) => c.id === "unit+1")!.select).toEqual(["src/lib/store.test.ts"]);
  });

  test("one test command is the list (with its services); none and unset give nothing", () => {
    const t = planChecks(def({ services: { ...svc, db: { cmd: ["db"], ports: { p: { base: 6000 } } } }, test: { run: ["npm", "test"], requires: ["db"], smoke: ["a"], timeout: 1200 } }));
    expect(t).toEqual([{ id: "test", label: "Tests", run: ["npm", "test"], timeoutSec: 1200, rerun: true, requires: ["db"], source: "required" }]);
    expect(planChecks(def({ merge: { checks: "none" } }))).toEqual([]);
    expect(planChecks(def({}))).toEqual([]);
  });

  test("the environment: no chat or secret variable reaches a check; the merge's facts do", () => {
    process.env.CLAUDE_CONFIG_DIR = "/leak";
    process.env.SOVA_CHAT_ID = "leak";
    process.env.ANTHROPIC_API_KEY = "leak";
    process.env.MISE_STATE_DIR = "/ws/mise-state";
    process.env.MISE_GITHUB_TOKEN = "leak";
    process.env.XDG_DATA_HOME = "/ws/data";
    process.env.SOVA_SPEC_CORE = "/old/sova/pi-config/extensions/spec/core";
    const priorLocks = process.env.GIT_OPTIONAL_LOCKS;
    process.env.GIT_OPTIONAL_LOCKS = "1";
    try {
      const scope = { project: "/p/demo", projectId: "demo1", copy: "/p/.worktrees/demo-merge", slot: 19, data: "/s/data", target: "master", base: "b".repeat(40), tip: "t".repeat(40), changedFile: "/s/changed.txt" };
      const e = envOf(declared, scope, { step: "unit", out: "/s/out.json", picked: true });
      expect(e.CLAUDE_CONFIG_DIR).toBeUndefined();
      expect(e.SOVA_CHAT_ID).toBeUndefined();
      expect(e.ANTHROPIC_API_KEY).toBeUndefined();
      // mise's own settings and the XDG homes reach a check (its mise is the server's), never a mise token.
      expect(e.MISE_STATE_DIR).toBe("/ws/mise-state");
      expect(e.XDG_DATA_HOME).toBe("/ws/data");
      expect(e.MISE_GITHUB_TOKEN).toBeUndefined();
      // The spec tools are the running Sova's own, whatever the server's env or the agent dir's links say.
      expect(e.SOVA_SPEC_CORE).toBe(SPEC_CORE);
      // No optional git locks in any queue step (setup, install, check), whatever the server's own env says.
      expect(e.GIT_OPTIONAL_LOCKS).toBe("0");
      expect(envOf(declared, scope, { step: "setup:deps" }).GIT_OPTIONAL_LOCKS).toBe("0");
      expect(envOf(declared, scope, { step: "install" }).GIT_OPTIONAL_LOCKS).toBe("0");
      // No names set up for this project: a file that doesn't exist (scan secrets only, push held), never the server's.
      expect(e.SOVA_LEAK_NAMES).toBe("/s/data/no-private-names.json");
      expect(envOf(declared, { ...scope, leakNames: "/s/names.json" }).SOVA_LEAK_NAMES).toBe("/s/names.json");
      expect(e).toMatchObject({ SOVA_VERB: "merge", SOVA_STEP: "unit", SOVA_OUT: "/s/out.json", SOVA_MERGE_BASE: scope.base, SOVA_MERGE_TIP: scope.tip, SOVA_MERGE_TARGET: "master", SOVA_MERGE_CHANGED: "/s/changed.txt", SOVA_MERGE_PICKED: "1", SOVA_CHECKOUT: scope.copy, SOVA_PORT_WEB_HTTP: String(5100 + 19) });
      expect(templateVarsOf(declared, scope)).toMatchObject({ "merge.base": scope.base, "merge.tip": scope.tip, "merge.target": "master", checkout: scope.copy, main: "/p/demo", "ports.web.http": String(5100 + 19) });
    } finally {
      delete process.env.CLAUDE_CONFIG_DIR;
      if (priorLocks === undefined) delete process.env.GIT_OPTIONAL_LOCKS;
      else process.env.GIT_OPTIONAL_LOCKS = priorLocks;
      delete process.env.SOVA_SPEC_CORE;
      delete process.env.SOVA_CHAT_ID;
      delete process.env.ANTHROPIC_API_KEY;
      delete process.env.MISE_STATE_DIR;
      delete process.env.MISE_GITHUB_TOKEN;
      delete process.env.XDG_DATA_HOME;
    }
  });

  test("a check's report: counts, skipped why, failures, every failing file; garbage reads as null", () => {
    const dir = scratchRoot("mq-checks-");
    mkdirSync(dir, { recursive: true });
    const f = join(dir, "out.json");
    writeFileSync(f, JSON.stringify({ passed: 3, failed: 1, skipped: 2, failures: [{ name: "x", file: "a.test.ts", message: "boom" }, { bogus: 1 }], failingFiles: ["a.test.ts", "b.test.ts"], notes: ["n"] }));
    expect(readCheckOut(f)).toEqual({ passed: 3, failed: 1, skipped: 2, failures: [{ name: "x", file: "a.test.ts", message: "boom" }], failingFiles: ["a.test.ts", "b.test.ts"], failingNames: ["x"], failingTests: [{ test: "x", file: "a.test.ts" }], notes: ["n"] });
    writeFileSync(f, JSON.stringify({ passed: 0, failed: 0, skipped: "no change to its paths" }));
    expect(readCheckOut(f)).toMatchObject({ skippedWhy: "no change to its paths", skipped: null });
    writeFileSync(f, JSON.stringify({ failures: [{ file: "c.test.ts" }] }));
    expect(readCheckOut(f)!.failingFiles).toEqual(["c.test.ts"]);
    // Names beyond the 50 failures kept for display are still every one (attribution follows them by name).
    writeFileSync(f, JSON.stringify({ failed: 60, failures: Array.from({ length: 60 }, (_, i) => ({ name: `t${i % 55}` })) }));
    expect(readCheckOut(f)!.failingNames.length).toBe(55);
    // Kaocha's lines: one test, whatever line or verdict word, is one name.
    writeFileSync(f, JSON.stringify({ failed: 3, failures: [{ name: "FAIL in (app.access-test/account-sign-in) (access_test.clj:74)" }, { name: "FAIL in (app.access-test/account-sign-in) (access_test.clj:75)" }, { name: "ERROR in (app.onboarding-test/practice-widget) (onboarding_test.clj:168)" }] }));
    expect(readCheckOut(f)!.failingNames).toEqual(["app.access-test/account-sign-in", "app.onboarding-test/practice-widget"]);
    writeFileSync(f, "not json");
    expect(readCheckOut(f)).toBeNull();
    expect(readCheckOut(join(dir, "missing.json"))).toBeNull();
  });

  test("testKey: the test, without its verdict word or location", () => {
    expect(testKey("FAIL in (a.b-test/c) (b_test.clj:12)")).toBe("a.b-test/c");
    expect(testKey("ERROR in (a.b-test/c) (b_test.clj:3:4)")).toBe("a.b-test/c");
    expect(testKey("src/x.test.ts:41")).toBe("src/x.test.ts");
    expect(testKey("not ok 3 - adds numbers")).toBe("adds numbers");
    expect(testKey("plain name")).toBe("plain name");
  });

  test("failing files from a runner's own output, relative only", () => {
    expect(failingFilesIn("FAIL server/a.test.ts (exit 1)\nnot ok 2 - src/b.test.ts\n✖ /abs/c.test.ts\n")).toEqual(["server/a.test.ts", "src/b.test.ts"]);
  });
});

describe("a rerun of named files", () => {
  const def = (testRun?: string[]) => ({ test: testRun ? { run: testRun } : undefined }) as unknown as Parameters<typeof rerunArgvOf>[0];
  test("a check that is the test command with selection flags reruns the test command alone (any wrapper kept)", () => {
    const run = ["node", "scripts/nice.mjs", "node", "scripts/run-tests.mjs", "--integration", "--landing", "--base", "${merge.base}"];
    const rendered = run.map((a) => (a === "${merge.base}" ? "abc123" : a));
    expect(rerunArgvOf(def(["node", "scripts/run-tests.mjs"]), { run }, rendered)).toEqual(["node", "scripts/nice.mjs", "node", "scripts/run-tests.mjs"]);
  });
  test("anything else keeps its own command and selectors", () => {
    expect(rerunArgvOf(def(["node", "scripts/run-tests.mjs"]), { run: ["node", "checks/unit.mjs"], select: ["x"] }, ["node", "checks/unit.mjs"])).toEqual(["node", "checks/unit.mjs", "x"]);
    expect(rerunArgvOf(def(), { run: ["pytest", "-m", "slow"] }, ["pytest", "-m", "slow"])).toEqual(["pytest", "-m", "slow"]);
    // The check IS the test command (no flags after it): unchanged.
    expect(rerunArgvOf(def(["npm", "test"]), { run: ["npm", "test"] }, ["npm", "test"])).toEqual(["npm", "test"]);
  });
  test("SOVA_OUT's ranFiles is read when a runner writes it, and absent when it doesn't", () => {
    const dir = scratchRoot("mq-ran-");
    const f = join(dir, "o.json");
    writeFileSync(f, JSON.stringify({ passed: 1, failed: 0, ranFiles: ["a.test.ts", "a.test.ts", 3] }));
    expect(readCheckOut(f)?.ranFiles).toEqual(["a.test.ts"]);
    writeFileSync(f, JSON.stringify({ passed: 1, failed: 0 }));
    expect(readCheckOut(f)?.ranFiles).toBeUndefined();
  });
  test("SOVA_OUT's passedByFile is read as written, capped and lenient, and changes nothing else in the report", () => {
    const dir = scratchRoot("mq-passed-");
    const f = join(dir, "o.json");
    const base = { passed: 2, failed: 0, ranFiles: ["a.test.ts"] };
    writeFileSync(f, JSON.stringify(base));
    const without = readCheckOut(f);
    expect(without?.passedByFile).toBeUndefined();
    writeFileSync(f, JSON.stringify({ ...base, passedByFile: { "a.test.ts": ["FAIL in (looks like a verdict) (x.ts:3)", "grp > ok", "grp > ok", 7, ""], "": ["x"], "b.test.ts": "not a list", "c.test.ts": [] } }));
    const withIt = readCheckOut(f);
    // A name is kept exactly as the runner wrote it: never read through testKey, never trimmed.
    expect(withIt?.passedByFile).toEqual({ "a.test.ts": ["FAIL in (looks like a verdict) (x.ts:3)", "grp > ok"] });
    expect({ ...withIt, passedByFile: undefined }).toEqual({ ...without, passedByFile: undefined });
    expect(withIt?.passedNames).toBeUndefined();
    writeFileSync(f, JSON.stringify({ ...base, passedByFile: ["a.test.ts"] }));
    expect(readCheckOut(f)?.passedByFile).toBeUndefined();
  });
  test("SOVA_OUT's failedByFile names every failed test, past the 50 failures kept for display, and changes nothing else", () => {
    const dir = scratchRoot("mq-failed-");
    const f = join(dir, "o.json");
    const failures = Array.from({ length: 60 }, (_, i) => ({ name: `case ${i + 1}`, file: "big.test.ts" }));
    const base = { passed: 0, failed: 60, failures, failingFiles: ["big.test.ts"] };
    writeFileSync(f, JSON.stringify(base));
    const without = readCheckOut(f);
    expect(without?.failures.length).toBe(50);
    expect(without?.failedByFile).toBeUndefined();
    writeFileSync(f, JSON.stringify({ ...base, failedByFile: { "big.test.ts": [...failures.map((x) => x.name), "case 60", 7, ""], "": ["x"], "b.test.ts": "no list" } }));
    const withIt = readCheckOut(f);
    expect(withIt?.failedByFile?.["big.test.ts"]?.length).toBe(60);
    expect(withIt?.failedByFile?.["big.test.ts"]?.[59]).toBe("case 60");
    expect(Object.keys(withIt?.failedByFile ?? {})).toEqual(["big.test.ts"]);
    expect({ ...withIt, failedByFile: undefined }).toEqual({ ...without, failedByFile: undefined });
  });
});

describe("reuse of passes from identical code", () => {
  test("reuse: fresh on a rerun, a release, or merge.reuse false; else the 5% re-check; only a check is told", () => {
    expect(freshOf(declared, {})).toBe(false);
    expect(freshOf(declared, { rerun: true })).toBe(true);
    expect(freshOf(declared, { release: true })).toBe(true);
    const off = def({ merge: { checks: [{ id: "unit", run: ["node", "t.mjs"] }], reuse: false } });
    expect(off.merge?.reuse).toBe(false);
    expect(freshOf(off, {})).toBe(true);
    expect(freshOf(def({ merge: { checks: [{ id: "unit", run: ["node", "t.mjs"] }], reuse: true } }), {})).toBe(false);
    expect(() => def({ merge: { reuse: "no" } })).toThrow(/reuse/);
    const scope = { project: "/p", projectId: "p", copy: "/c", slot: 1, data: "/d", target: "master", base: "b" };
    expect(envOf(declared, scope, { fresh: true })).toMatchObject({ SOVA_FRESH: "1" });
    expect(envOf(declared, scope, { fresh: true }).SOVA_REUSE_SAMPLE).toBeUndefined();
    expect(envOf(declared, scope, { fresh: false })).toMatchObject({ SOVA_REUSE_SAMPLE: "0.05" });
    expect(envOf(declared, scope, { fresh: false }).SOVA_FRESH).toBeUndefined();
    // A setup or install step (no `fresh`) is told nothing; the server's own value never leaks through.
    process.env.SOVA_FRESH = "1";
    process.env.SOVA_REUSE_SAMPLE = "0.9";
    try {
      const e = envOf(declared, scope, { step: "install" });
      expect(e.SOVA_FRESH).toBeUndefined();
      expect(e.SOVA_REUSE_SAMPLE).toBeUndefined();
      expect(envOf(declared, scope, { fresh: false }).SOVA_REUSE_SAMPLE).toBe("0.05");
    } finally {
      delete process.env.SOVA_FRESH;
      delete process.env.SOVA_REUSE_SAMPLE;
    }
    // A release entry: by its release id, gates or none.
    expect(isReleaseRun({ entry: { release: "rl_1" } as never })).toBe(true);
    expect(isReleaseRun({ entry: {} as never, releaseChecks: [] })).toBe(true);
    expect(isReleaseRun({ entry: {} as never })).toBe(false);
  });

  test("reuse: SOVA_OUT's `reused` is read; a string `skipped` keeps the skipped-test count", () => {
    const dir = scratchRoot("mq-checks-reused-");
    mkdirSync(dir, { recursive: true });
    const f = join(dir, "out.json");
    writeFileSync(f, JSON.stringify({ passed: 900, failed: 0, skipped: 3, ranFiles: ["a.test.ts"], reused: { files: 540, of: 980, rechecked: 28, at: "2026-11-05T14:02:00Z", from: "feat/x's chat", list: [{ file: "b.test.ts", at: "2026-11-05T14:02:00Z", from: "feat/x's chat", run: "r1" }, { nope: 1 }] } }));
    expect(readCheckOut(f)!.reused).toEqual({ files: 540, of: 980, rechecked: 28, at: "2026-11-05T14:02:00Z", from: "feat/x's chat", list: [{ file: "b.test.ts", at: "2026-11-05T14:02:00Z", from: "feat/x's chat", run: "r1" }] });
    writeFileSync(f, JSON.stringify({ passed: 9, failed: 0, skipped: "already passed on identical code at 14:02", skippedTests: 2, reused: { files: 4, of: 4 } }));
    expect(readCheckOut(f)).toMatchObject({ passed: 9, failed: 0, skipped: 2, skippedWhy: "already passed on identical code at 14:02", reused: { files: 4, of: 4, rechecked: 0, list: [] } });
    // Unreadable `reused` (more reused than selected, not numbers): absent.
    writeFileSync(f, JSON.stringify({ passed: 1, reused: { files: 5, of: 4 } }));
    expect(readCheckOut(f)!.reused).toBeUndefined();
    writeFileSync(f, JSON.stringify({ passed: 1, reused: { files: "5", of: 9 } }));
    expect(readCheckOut(f)!.reused).toBeUndefined();
  });

  test("reuse: a passed check's detail, never Skipped while the re-check ran a file", () => {
    expect(reusedWords({ files: 540, of: 980, rechecked: 28 })).toBe("412 ran, 568 already passed on identical code (28 re-checked)");
    expect(reusedWords({ files: 3, of: 10, rechecked: 0 })).toBe("7 ran, 3 already passed on identical code");
    expect(reusedWords({ files: 0, of: 10, rechecked: 0 })).toBeNull();
    const rep = (o: object) => ({ report: { passed: 1, failed: 0, skipped: null, failures: [], failingFiles: [], failingNames: [], notes: [], ...o } });
    const counts = { passed: 1, failed: 0, skipped: null };
    expect(passedEnd(rep({ reused: { files: 540, of: 980, rechecked: 28, list: [] } }), counts)).toEqual(["passed", { counts, detail: "412 ran, 568 already passed on identical code (28 re-checked)", reused: 568 }]);
    // Everything reused but one re-checked file: passed, never Skipped, whatever the runner's why.
    expect(passedEnd(rep({ skippedWhy: "already passed on identical code at 14:02", reused: { files: 9, of: 10, rechecked: 1, list: [] } }), counts)[0]).toBe("passed");
    // Everything reused, nothing re-checked (a fresh-less run outside the queue's sample): Skipped with its why.
    expect(passedEnd(rep({ skippedWhy: "already passed on identical code at 14:02", reused: { files: 10, of: 10, rechecked: 0, list: [] } }), counts)).toEqual(["skipped", { counts, detail: "skipped: already passed on identical code at 14:02", reused: 10 }]);
    expect(passedEnd(rep({}), counts)).toEqual(["passed", { counts }]);
    expect(passedEnd(rep({ skippedWhy: "no change to its paths" }), counts)).toEqual(["skipped", { counts, detail: "skipped: no change to its paths" }]);
  });
});

describe("test checks and runs that ran no test", () => {
  test("a test check is one whose command holds the project's test command whole (after a wrapper, before its flags)", async () => {
    const { isTestCheck } = await import("./checks");
    const def = { test: { run: ["node", "scripts/run-tests.mjs"] } } as Pick<ProjectDef, "test">;
    expect(isTestCheck(def, { run: ["node", "scripts/nice.mjs", "node", "scripts/run-tests.mjs", "--integration", "--groups"] })).toBe(true);
    expect(isTestCheck(def, { run: ["node", "scripts/run-tests.mjs"] })).toBe(true);
    expect(isTestCheck(def, { run: ["pnpm", "run", "typecheck"] })).toBe(false);
    expect(isTestCheck(def, { run: ["node", "scripts/run-tests.mjs.bak"] })).toBe(false);
    expect(isTestCheck(null, { run: ["node", "scripts/run-tests.mjs"] })).toBe(false);
    expect(isTestCheck({} as Pick<ProjectDef, "test">, { run: ["node", "x"] })).toBe(false);
  });

  test("Sova's own integration-group check is a test check by that rule, and its build and typecheck aren't", async () => {
    const { isTestCheck } = await import("./checks");
    const { readFileSync } = await import("node:fs");
    const raw = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", ".sova", "project.json"), "utf8")) as { test: { run: string[] }; merge: { checks: { id: string; run: string[] }[] } };
    const by = (id: string) => raw.merge.checks.find((c) => c.id === id)!;
    expect(isTestCheck(raw as unknown as ProjectDef, by("integration-group"))).toBe(true);
    expect(isTestCheck(raw as unknown as ProjectDef, by("unit"))).toBe(true);
    expect(isTestCheck(raw as unknown as ProjectDef, by("typecheck"))).toBe(false);
    expect(isTestCheck(raw as unknown as ProjectDef, by("build"))).toBe(false);
  });

  test("ran no test: a report that counts none and names no failing file or test; no report says nothing; the first line is the error", async () => {
    const { firstOutputLine, ranNoTest } = await import("./checks");
    const report = (o: Partial<{ passed: number | null; failed: number | null; failingNames: string[]; ranFiles: string[] }>) => ({ passed: null, failed: null, skipped: null, failures: [], failingFiles: [], failingNames: [], notes: [], ...o });
    expect(ranNoTest({ failingFiles: [], report: null })).toBe(false); // a crash midway, or a runner that writes none: tests may have run
    expect(ranNoTest({ failingFiles: [], report: report({ passed: 0, failed: 0 }) })).toBe(true);
    expect(ranNoTest({ failingFiles: ["a.test.ts"], report: null })).toBe(false);
    expect(ranNoTest({ failingFiles: [], report: report({ passed: 3, failed: 0 }) })).toBe(false);
    expect(ranNoTest({ failingFiles: [], report: report({ failingNames: ["x"] }) })).toBe(false);
    expect(ranNoTest({ failingFiles: [], report: report({ ranFiles: ["a.test.ts"] }) })).toBe(false);
    expect(firstOutputLine("$ node scripts/run-tests.mjs --integration --groups\n[fresh: every test file runs (SOVA_FRESH=1)]\n\nrun-tests: --groups needs a value\nusage: …\n")).toBe("run-tests: --groups needs a value");
    expect(firstOutputLine("\n\n")).toBe(undefined);
  });
});

describe("a check in a folder of its own, with its own variables and report", () => {
  const svcs = { web: { cmd: ["node", "web.js"], ports: { http: { base: 5100 } } } };
  const plan = (check: Record<string, unknown>) => {
    const d = parseDefinition(JSON.stringify({ version: 1, services: svcs, merge: { checks: [{ id: "unit", run: ["node", "run.mjs"], rerun: true, ...check }] } }));
    return { d, c: planChecks(d)[0]! };
  };

  test("the definition refuses a check folder outside the checkout, a SOVA_ variable, a report of no kind, a rerunTest without ${test}", () => {
    const refused = (check: Record<string, unknown>) => {
      try {
        plan(check);
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    };
    expect(refused({ cwd: "../x" })).toMatch("cwd");
    expect(refused({ env: { SOVA_SLOT: "1" } })).toMatch("env.SOVA_SLOT");
    expect(refused({ env: { X: "${nope}" } })).toMatch("env.X");
    expect(refused({ report: { xml: "a" } })).toMatch("report");
    expect(refused({ report: { junit: "/abs" } })).toMatch("report.junit");
    expect(refused({ rerunTest: ["-k", "name"] })).toMatch("rerunTest");
    expect(refused({ cwd: "pkg", env: { X: "${checkout}" }, report: { tap: "stdout" }, rerunTest: ["-k", "${test}"] })).toBeNull();
  });
});

describe("one commit per branch (merge.squash)", () => {
  test("the message: the branch's only subject, else its name and every subject; only a local, non-release landing squashes", async () => {
    const { commitMessageOf, squashes } = await import("./run");
    expect(commitMessageOf(["fix the thing"], "feat/x", "main")).toBe("fix the thing\n\nLanded from feat/x onto main as one commit.");
    expect(commitMessageOf(["a", "b"], "feat/x", "main")).toBe("Land feat/x onto main (2 commits)\n\n- a\n- b");
    const on = parseDefinition(JSON.stringify({ version: 1, services: svc, merge: { checks: [{ id: "t", run: ["t"] }], squash: true } }));
    const entry = (approval: Record<string, unknown>, release?: string) => ({ entry: { approval, ...(release ? { release } : {}) } }) as unknown as Parameters<typeof squashes>[1];
    expect(squashes(on, entry({}))).toBe(true);
    expect(squashes(on, entry({ how: "local" }))).toBe(true);
    expect(squashes(on, entry({ how: "github-pr" }))).toBe(false);
    expect(squashes(on, entry({ how: "local", via: "gitlab-mr" }))).toBe(false);
    expect(squashes(on, entry({}, "rl_1"))).toBe(false);
    expect(squashes(declared, entry({}))).toBe(false);
  });
});

describe("which landing shares the test results observed at the revision it builds on", () => {
  test("only an ordinary landing the queue makes itself: never a dry run, a release, a host's landing or a squash", async () => {
    const { sharesPriorResults } = await import("./run");
    const input = (approval: Record<string, unknown>, more: Record<string, unknown> = {}) => ({ entry: { approval, ...(more.release ? { release: more.release } : {}) }, ...(more.tryOnly ? { tryOnly: true } : {}), ...(more.releaseChecks ? { releaseChecks: [] } : {}) }) as unknown as Parameters<typeof sharesPriorResults>[0];
    expect(sharesPriorResults(input({}), false)).toBe(true);
    expect(sharesPriorResults(input({ how: "local" }), false)).toBe(true);
    // A dry run lands nothing; a release is no ordinary landing, by its entry or by its gating checks.
    expect(sharesPriorResults(input({}, { tryOnly: true }), false)).toBe(false);
    expect(sharesPriorResults(input({}, { release: "rl_1" }), false)).toBe(false);
    expect(sharesPriorResults(input({}, { releaseChecks: true }), false)).toBe(false);
    // The host lands a request or a pushed branch: the queue's tested commit is not what the target gets.
    expect(sharesPriorResults(input({ how: "github-pr" }), false)).toBe(false);
    expect(sharesPriorResults(input({ how: "push-branch" }), false)).toBe(false);
    expect(sharesPriorResults(input({ how: "local", via: "gitlab-mr" }), false)).toBe(false);
    // A squash makes one new commit: the tested one never becomes a target head, so it neither carries nor shares.
    expect(sharesPriorResults(input({ how: "local" }), true)).toBe(false);
  });
});
