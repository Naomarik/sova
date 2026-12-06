// The "Scan for private names and secrets" setting (scan-level.ts): names and secrets (the default), secrets only, or
// off, from this computer's choice ?? the project file's merge.scan; read when a run plans and before each push or
// publication; changed only by the user's own page (scan-routes.ts) or a branch that edits the project file.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { Hono } from "hono";
import type { RunStep } from "../../shared/merge-queue";
import { SCAN_LEVELS, type ScanLevel } from "../../shared/merge-queue-settings";
import { parseDefinition, type ProjectDef } from "../../shared/project-contract";
import { pageOnlyRefusal, type NotPage } from "../page-only";
import { envOf, planChecks } from "./checks";
import type { RunMerge } from "./contract";
import { realGit } from "./guard";
import { factsOf, runScan, SCAN_STEP_ID, SCAN_STEP_LABEL, scanDetail, scanPlanned, scanResultOf } from "./names-step";
import { type PlanFacts, planOf, settingsOf } from "./plan";
import { pushBranch } from "./publish";
import { readScanOverride, SCAN_FILE, scanSetting, writeScanOverride } from "./scan-level";
import { registerMergeScanRoutes, SCAN_WORDS_NOT_PAGE } from "./scan-routes";
import { changeWords, editSettingsText, parseChange, SCAN_NOT_HERE, SettingsEditError } from "./settings-edit";
import { DEF, makeKit, makeRepo, sh, standInRun, until } from "./testing/queue-kit";

const NAME = "zorblaxcorp";
const KEY = "const k = 'AKIA" + "ABCDEFGHIJKLMNOP';\n";

describe("where the setting comes from", () => {
  test("this computer's choice ?? the project file's ?? names and secrets, for every pair", () => {
    const repo = makeRepo();
    try {
      const dir = join(repo.state, "q");
      for (const project of [undefined, ...SCAN_LEVELS])
        for (const computer of [null, ...SCAN_LEVELS]) {
          writeScanOverride(dir, computer, "2026-12-04T00:00:00.000Z");
          const s = scanSetting(project, dir);
          assert.equal(s.effective, computer ?? project ?? "names-and-secrets", `${project} / ${computer}`);
          assert.equal(s.from, computer ? "computer" : project ? "project" : "default");
          assert.equal(s.project, project);
          assert.equal(s.computer, computer ?? undefined);
        }
    } finally {
      repo.done();
    }
  });

  test("the file is this computer's own (0600), removed when cleared; one that doesn't parse, or names no level, is no choice", () => {
    const repo = makeRepo();
    try {
      const dir = join(repo.state, "q");
      writeScanOverride(dir, "off", "2026-12-04T00:00:00.000Z");
      assert.equal(statSync(join(dir, SCAN_FILE)).mode & 0o777, 0o600);
      assert.deepEqual(readScanOverride(dir), { level: "off", at: "2026-12-04T00:00:00.000Z" });
      assert.equal(scanSetting(undefined, dir).computerAt, "2026-12-04T00:00:00.000Z");
      writeScanOverride(dir, null);
      assert.equal(existsSync(join(dir, SCAN_FILE)), false);
      for (const bad of ["{not json", JSON.stringify({ v: 1, level: "maybe" }), JSON.stringify({ v: 2, level: "off" })]) {
        writeFileSync(join(dir, SCAN_FILE), bad);
        assert.equal(scanSetting("secrets-only", dir).effective, "secrets-only", bad);
      }
    } finally {
      repo.done();
    }
  });

  test("merge.scan in the project file takes the three values and nothing else; a check may mark itself a leak scan", () => {
    const def = (scan: unknown, extra: Record<string, unknown> = {}) => JSON.stringify({ version: 1, merge: { scan, checks: [{ id: "leak", run: ["true"], ...extra }] } });
    for (const v of SCAN_LEVELS) assert.equal(parseDefinition(def(v)).merge?.scan, v);
    for (const v of ["secrets", "on", true, 1]) assert.throws(() => parseDefinition(def(v)), /merge\.scan/);
    assert.equal(parseDefinition(def("off", { leakScan: true })).merge?.checks !== "none" && (parseDefinition(def("off", { leakScan: true })).merge!.checks as { leakScan?: true }[])[0]!.leakScan, true);
    assert.throws(() => parseDefinition(def("off", { leakScan: "yes" })), /leakScan/);
  });
});

describe("the plan and the run read it", () => {
  const facts = (over: Partial<PlanFacts> = {}): PlanFacts => ({
    def: LEAK_DEF,
    target: "main",
    base: "b".repeat(40),
    commit: "c".repeat(40),
    picks: [],
    rules: { hash: "r1", own: false, triggers: [] },
    changed: ["src/a.ts"],
    review: { hash: null, skip: "no kit" },
    how: "local",
    scan: { run: true },
    push: { will: "run" },
    ...over,
  });
  const at = "2026-12-04T00:00:00.000Z";
  const planned = (level: ScanLevel) => {
    const scan = scanPlanned({ def: LEAK_DEF, how: "local", hasRemote: true, level });
    return planOf(facts({ scan, ...(level !== "names-and-secrets" ? { scanLevel: level } : {}) }), at);
  };

  test("off: no scan step and no leak-scan check at all (absent, never skipped); secrets only says so; each level its own fingerprint", () => {
    const all = planned("names-and-secrets");
    const only = planned("secrets-only");
    const off = planned("off");
    assert.deepEqual(all, planOf(facts(), at), "names and secrets plans exactly as before the setting existed");
    assert.equal(all.plan.steps.find((s) => s.id === "scan")?.will, "run");
    assert.match(only.plan.steps.find((s) => s.id === "scan")?.why ?? "", /secrets only/);
    assert.equal(off.plan.steps.some((s) => s.id === "scan"), false);
    assert.deepEqual(off.planned.map((c) => c.id), ["unit"]);
    assert.equal(off.plan.steps.some((s) => s.id === "check:leak" || s.id === "check:leak-opt"), false, "a leak scan the plan leaves out isn't listed as left out either");
    assert.deepEqual(only.planned.map((c) => c.id), ["unit", "leak"]);
    assert.equal(new Set([all, only, off].map((p) => p.plan.fingerprint)).size, 3);
    assert.deepEqual(settingsOf(facts({ scanLevel: "off" }), []).find((s) => s.name === "Scan for private names and secrets")?.value, "off");
    assert.equal(settingsOf(facts(), []).some((s) => s.name === "Scan for private names and secrets"), false);
  });

  test("planChecks leaves a leak scan out only when off, wherever it comes from: required, picked, a rule or a release gate", () => {
    const pick = [{ id: "leak-opt", label: "x", source: "picked" as const, why: "picked" }];
    const rel = [{ id: "rel-leak", label: "Leak since release", run: ["true"], timeout: 60, rerun: false, requires: [], leakScan: true as const }, { id: "rel-other", label: "Other", run: ["true"], timeout: 60, rerun: false, requires: [] }];
    const ids = (level?: ScanLevel) => planChecks(LEAK_DEF, pick, rel, pick, level).map((c) => c.id);
    assert.deepEqual(ids(), ["unit", "leak", "leak-opt", "rel-leak", "rel-other"]);
    assert.deepEqual(ids("secrets-only"), ids());
    assert.deepEqual(ids("off"), ["unit", "rel-other"]);
  });

  test("scanPlanned: off is off wherever the landing publishes; secrets only runs where names and secrets would", () => {
    for (const how of ["local", "github-pr", "push-branch"] as const)
      for (const hasRemote of [true, false]) {
        const base = scanPlanned({ def: null, how, hasRemote });
        assert.deepEqual(scanPlanned({ def: null, how, hasRemote, level: "names-and-secrets" }), base);
        assert.deepEqual(scanPlanned({ def: null, how, hasRemote, level: "off" }), { run: false, why: "the scan is turned off for this project", off: true });
        assert.equal(scanPlanned({ def: null, how, hasRemote, level: "secrets-only" }).run, base.run);
      }
  });

  test("a check hears the level as SOVA_LEAK_SCAN (names and secrets when the run has none)", () => {
    const scope = { project: "/p", projectId: "p", copy: "/c", slot: 3, data: "/d", target: "main", base: "b" };
    const def = parseDefinition('{"version": 1}');
    assert.equal(envOf(def, scope).SOVA_LEAK_SCAN, "names-and-secrets");
    assert.equal(envOf(def, { ...scope, leakScan: "off" }).SOVA_LEAK_SCAN, "off");
  });

  test("the step, secrets only: a name isn't matched and nothing waits for the names interview, with or without a names list; a secret still fails it", async () => {
    const repo = makeRepo();
    try {
      const names = join(repo.state, "names.json");
      writeFileSync(names, JSON.stringify({ v: 1, privateNames: [NAME] }));
      const base = repo.head();
      const n = repo.branch("feat/n", { "n.txt": `${NAME}\n` });
      for (const namesFile of [undefined, names]) {
        const f = factsOf(await runScan(realGit, { copy: repo.root, base, tip: n.head, ...(namesFile ? { namesFile } : {}), allowFile: join(repo.state, "a.json"), secretsOnly: true }));
        assert.deepEqual([f.state, scanResultOf(f)], ["clean", "passed"], String(namesFile));
        assert.doesNotMatch(scanDetail(f), /waits/);
      }
      const k = repo.branch("feat/k", { "k.ts": KEY });
      const f = factsOf(await runScan(realGit, { copy: repo.root, base, tip: k.head, namesFile: names, allowFile: join(repo.state, "a.json"), secretsOnly: true }));
      assert.equal(f.state, "hits");
    } finally {
      repo.done();
    }
  });
});

const LEAK_DEF = {
  version: 1,
  merge: {
    checks: [
      { id: "unit", label: "Unit tests", run: ["true"], timeout: 60, rerun: false, requires: [] },
      { id: "leak", label: "Leak scan", run: ["true"], timeout: 60, rerun: false, requires: [], leakScan: true },
      { id: "leak-opt", label: "Leak scan (picked)", run: ["true"], timeout: 60, rerun: false, requires: [], optional: true, leakScan: true },
    ],
  },
} as unknown as ProjectDef;

describe("publishing a branch reads it", () => {
  test("off publishes with no scan; secrets only matches no names but still refuses a secret", async () => {
    const repo = makeRepo();
    try {
      const base = repo.head();
      const n = repo.branch("feat/n", { "n.txt": `${NAME}\n` });
      const k = repo.branch("feat/k", { "k.ts": KEY });
      const names = join(repo.state, "names.json");
      writeFileSync(names, JSON.stringify({ v: 1, privateNames: [NAME] }));
      assert.equal((await pushBranch(realGit, repo.root, { branch: "feat/n", tip: n.head, base, namesFile: names })).state, "refused", "names and secrets, as before");
      assert.equal((await pushBranch(realGit, repo.root, { branch: "feat/n", tip: n.head, base, scan: "secrets-only" })).state, "pushed", "no names list needed");
      assert.equal((await pushBranch(realGit, repo.root, { branch: "feat/k", tip: k.head, base, scan: "secrets-only" })).state, "refused");
      assert.equal((await pushBranch(realGit, repo.root, { branch: "feat/k", tip: k.head, base, scan: "off" })).state, "pushed");
      assert.equal(sh(repo.origin, "rev-parse", "refs/heads/feat/k"), k.head);
    } finally {
      repo.done();
    }
  });
});

/** A stand-in run ending with the real scan step, as run.ts withScan does (secrets only included). */
function scanningRun(): { stand: ReturnType<typeof standInRun>; run: RunMerge } {
  const stand = standInRun();
  const run: RunMerge = async (input, hooks) => {
    const o = await stand.run(input, hooks);
    if (!input.scan || !o.tip) return o;
    const only = !!input.scan.secretsOnly;
    const facts = factsOf(await runScan(realGit, { copy: input.project.root, base: input.base, tip: o.tip, ...(input.scan.namesFile && !only ? { namesFile: input.scan.namesFile } : {}), ...(only ? { secretsOnly: true } : {}), allowFile: input.scan.allowFile }));
    const step: RunStep = { id: SCAN_STEP_ID, kind: "scan", label: SCAN_STEP_LABEL, result: scanResultOf(facts), ms: 1, log: "logs/02-scan.log", scan: facts };
    hooks.step(step);
    return { ...o, scan: facts };
  };
  return { stand, run };
}

/** The target's (or any ref's) own .sova/project.json when it has one, else the kit's DEF. */
const definitionAt = async (root: string, ref: string) => {
  try {
    return { def: parseDefinition(execFileSync("git", ["show", `${ref}:.sova/project.json`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })), error: null };
  } catch {
    return { def: DEF, error: null };
  }
};

function kit(names: string | null = JSON.stringify({ v: 1, privateNames: [NAME] })) {
  const { stand, run } = scanningRun();
  const k = makeKit({ deps: { runMerge: run, definitionAt } });
  const file = join(k.repo.state, "merge-round.json");
  if (names === null) writeFileSync(file, "{}");
  else writeFileSync(file, names);
  return { k, stand };
}
const pushed = (k: ReturnType<typeof makeKit>) => sh(k.repo.origin, "rev-parse", k.repo.target) === k.repo.head();

describe("the queue reads it at each run and each push", () => {
  test("off on this computer: a planted name and key land and are pushed with no step and no names wait; the view says off and nothing of names", async () => {
    const { k, stand } = kit(null);
    try {
      const q = await k.q();
      await q.setScan("off", "computer");
      k.repo.branch("feat/x", { "x.ts": `// ${NAME}\n${KEY}` });
      const { entry } = await q.add({ branch: "feat/x", by: "land-button", session: "s1" });
      await until(async () => (await k.entry(entry.id)).state === "landed", "landed");
      await until(() => pushed(k), "pushed, unscanned, with no names list");
      const input = stand.inputs.at(-1)!;
      assert.equal(input.scan, undefined, "no scan step");
      assert.equal(input.scanLevel, "off", "the project's own leak checks hear it");
      const run = q.store.readRun((await k.entry(entry.id)).run!)!;
      assert.equal(run.steps.some((s) => s.id === SCAN_STEP_ID), false);
      assert.ok(run.plan, "the run was planned");
      assert.equal(run.plan!.steps.some((s) => s.id === "scan"), false, "absent from the plan too");
      assert.equal(run.plan!.steps.find((s) => s.id === "push")?.will, "run", "the plan's push waits for no names interview");
      const v = await q.view();
      assert.equal(v.scan, "off");
      assert.equal(v.names, undefined);
      assert.equal(k.thread.some((ev) => ev.kind === "names"), false, "the thread is never woken for the interview");
      assert.deepEqual((await q.settings()).landing.scan, { effective: "off", from: "computer", computer: "off", computerAt: readScanOverride(q.store.dir)!.at });
    } finally {
      await k.done();
    }
  });

  test("secrets only: a name lands and is pushed with no names list and no wait; a key is held as before", async () => {
    const { k } = kit(null);
    try {
      const q = await k.q();
      await q.setScan("secrets-only", "computer");
      k.repo.branch("feat/n", { "n.txt": `${NAME}\n` });
      const n = await q.add({ branch: "feat/n", by: "land-button", session: "s1" });
      await until(async () => (await k.entry(n.entry.id)).state === "landed", "landed");
      await until(() => pushed(k), "pushed with no names list");
      assert.equal(q.store.readRun((await k.entry(n.entry.id)).run!)!.plan?.steps.find((s) => s.id === "push")?.will, "run");
      assert.equal(k.thread.some((ev) => ev.kind === "names"), false);
      assert.equal((await q.view()).scan, "secrets-only");
      assert.equal((await q.view()).names, undefined);
      k.repo.branch("feat/k", { "k.ts": KEY });
      const kk = await q.add({ branch: "feat/k", by: "land-button", session: "s2" });
      const e = await until(async () => ((await k.entry(kk.entry.id)).state === "needs-user" ? k.entry(kk.entry.id) : null), "held for the key");
      assert.equal(e.decision?.kind, "private-names");
      // Turned off now: what waits for the user's answer still waits (new runs only).
      await q.setScan("off", "computer");
      const still = await k.entry(kk.entry.id);
      assert.deepEqual([still.state, still.decision], ["needs-user", e.decision]);
    } finally {
      await k.done();
    }
  });

  test("a push already held for a hit stays held after the scan is turned off; a later landing doesn't carry it out", async () => {
    // The plain stand-in run has no scan step: the hit is the push's own.
    const k = makeKit();
    try {
      writeFileSync(join(k.repo.state, "merge-round.json"), JSON.stringify({ v: 1, privateNames: [NAME] }));
      const q = await k.q();
      k.repo.branch("feat/h", { "h.txt": `${NAME}\n` });
      const h = await q.add({ branch: "feat/h", by: "land-button", session: "s1" });
      await until(async () => (await k.entry(h.entry.id)).state === "landed", "landed");
      const held = await until(async () => (await q.view()).heads.pushScan, "the push held for the hit");
      assert.equal(held.state, "hits");
      await q.setScan("off", "computer");
      k.repo.branch("feat/later", { "later.txt": "later\n" });
      const later = await q.add({ branch: "feat/later", by: "land-button", session: "s2" });
      await until(async () => (await k.entry(later.entry.id)).state === "landed", "the later one lands");
      await until(async () => (await k.entry(later.entry.id)).landed?.pushed !== "pending", "its push tried");
      assert.equal(pushed(k), false, "still not pushed");
      assert.deepEqual((await q.view()).heads.pushScan, held, "the hold is the one the user answers");
    } finally {
      await k.done();
    }
  });

  /** A kit whose landings push straight away (no scan step in the run), with `NAME` listed, a push held for a hit of
   *  `files`, then the scan turned off on this computer. `failing`: git's rev-list of the scan fails while it is true. */
  async function heldThenOff(files: Record<string, string>, o: { failing?: { on: boolean }; alerts?: string[] } = {}) {
    const lists: string[][] = [];
    const git: typeof realGit = (args, cwd, opts) => {
      if (args[0] === "rev-list" && args[1] === "--reverse") {
        lists.push(args);
        if (o.failing?.on) return Promise.resolve({ code: 128, stdout: "", stderr: "fatal: bad range" });
      }
      return realGit(args, cwd, opts);
    };
    const k = makeKit({ deps: { git, alert: (a) => void o.alerts?.push(a.body) } });
    writeFileSync(join(k.repo.state, "merge-round.json"), JSON.stringify({ v: 1, privateNames: [NAME] }));
    const q = await k.q();
    k.repo.branch("feat/h", files);
    const h = await q.add({ branch: "feat/h", by: "land-button", session: "s1" });
    await until(async () => (await k.entry(h.entry.id)).state === "landed", "landed");
    const held = await until(async () => (await q.view()).heads.pushScan, "the push held");
    await q.setScan("off", "computer");
    return { k, q, held, lists };
  }

  test("a held push is answered by Retry with the full scan it was held under: clean now (the name off the list), it goes", async () => {
    const { k, q, held } = await heldThenOff({ "h.txt": `${NAME}\n` });
    try {
      assert.equal(held.state, "hits");
      writeFileSync(join(k.repo.state, "merge-round.json"), JSON.stringify({ v: 1, privateNames: ["someone-else"] }));
      await q.retry();
      assert.equal(pushed(k), true, "pushed once the full scan is clean");
      assert.equal((await q.view()).heads.pushScan, undefined, "the hold is gone");
    } finally {
      await k.done();
    }
  });

  test("a hit still there (a later commit removing a key leaves the commit that added it): Retry keeps it held, told once", async () => {
    const alerts: string[] = [];
    const { k, q, held } = await heldThenOff({ "k.ts": KEY }, { alerts });
    try {
      assert.equal(held.state, "hits");
      assert.equal(alerts.length, 1);
      // The key removed on the target by a landing: the commit that added it is still in what the remote lacks.
      k.repo.branch("feat/fix", { "k.ts": "const k = process.env.K;\n" });
      const fix = await q.add({ branch: "feat/fix", by: "land-button", session: "s2" });
      await until(async () => (await k.entry(fix.entry.id)).state === "landed", "the fix lands");
      await until(async () => (await k.entry(fix.entry.id)).landed?.pushed !== "pending", "its push tried");
      assert.equal(pushed(k), false);
      await q.retry();
      assert.equal(pushed(k), false, "still held");
      assert.equal((await q.view()).heads.pushScan?.state, "hits");
      assert.equal(alerts.length, 1, "the same alert, never a second");
    } finally {
      await k.done();
    }
  });

  test("a held push whose scan couldn't look stays held through a landing, and Retry runs the full scan (names included)", async () => {
    const failing = { on: true };
    const { k, q, held, lists } = await heldThenOff({ "h.txt": `${NAME}\n` }, { failing });
    try {
      assert.equal(held.state, "unreadable");
      failing.on = false;
      k.repo.branch("feat/later", { "later.txt": "later\n" });
      const before = lists.length;
      const later = await q.add({ branch: "feat/later", by: "land-button", session: "s2" });
      await until(async () => (await k.entry(later.entry.id)).state === "landed", "the later one lands");
      await until(async () => (await k.entry(later.entry.id)).landed?.pushed !== "pending", "its push tried");
      assert.equal(pushed(k), false, "a landing never carries it out");
      assert.equal(lists.length, before, "nor scans it under the lowered setting");
      assert.deepEqual((await q.view()).heads.pushScan, held);
      await q.retry();
      assert.equal(lists.length, before + 1, "Retry scans");
      const now = (await q.view()).heads.pushScan;
      assert.equal(now?.state, "hits", "the full scan: it found the private name that off or secrets only would not");
      assert.equal(now?.hits?.[0]?.kind, "name");
      assert.equal(pushed(k), false);
    } finally {
      await k.done();
    }
  });

  test("a branch that turns the scan off in its own project file is still scanned: the target's file as it stands decides", async () => {
    const { k, stand } = kit();
    try {
      const q = await k.q();
      k.repo.branch("feat/sneak", { ".sova/project.json": JSON.stringify({ version: 1, merge: { scan: "off", checks: "none" } }), "s.txt": `${NAME}\n` });
      const { entry } = await q.add({ branch: "feat/sneak", by: "land-button", session: "s1" });
      const e = await until(async () => ((await k.entry(entry.id)).state === "needs-user" ? k.entry(entry.id) : null), "held for the name");
      assert.equal(e.decision?.kind, "private-names");
      assert.ok(stand.inputs.at(-1)!.scan, "scanned");
      assert.equal(stand.inputs.at(-1)!.scanLevel, "names-and-secrets");
    } finally {
      await k.done();
    }
  });

  test("merge.scan on the target applies once it is there; this computer's choice wins over it, and clearing it hands back to the file", async () => {
    const { k, stand } = kit();
    try {
      sh(k.repo.root, "checkout", "-q", k.repo.target);
      mkdirSync(join(k.repo.root, ".sova"), { recursive: true });
      writeFileSync(join(k.repo.root, ".sova/project.json"), JSON.stringify({ version: 1, merge: { scan: "off", checks: "none" } }));
      sh(k.repo.root, "add", ".sova/project.json");
      sh(k.repo.root, "commit", "-q", "-m", "scan off in the project file");
      sh(k.repo.root, "push", "-q", "origin", k.repo.target);
      const q = await k.q();
      q.settingsChanged();
      assert.deepEqual((await q.settings()).landing.scan, { effective: "off", from: "project", project: "off" });
      k.repo.branch("feat/a", { "a.txt": `${NAME}\n` });
      const a = await q.add({ branch: "feat/a", by: "land-button", session: "s1" });
      await until(async () => (await k.entry(a.entry.id)).state === "landed", "landed unscanned");
      assert.equal(stand.inputs.at(-1)!.scan, undefined);

      await q.setScan("names-and-secrets", "computer");
      k.repo.branch("feat/b", { "b.txt": `${NAME}\n` });
      const b = await q.add({ branch: "feat/b", by: "land-button", session: "s2" });
      await until(async () => (await k.entry(b.entry.id)).state === "needs-user", "this computer's choice scans it");
      await q.clearScanOverride();
      assert.equal((await q.settings()).landing.scan.effective, "off");
    } finally {
      await k.done();
    }
  });
});

describe("who may change it", () => {
  test("every caller that isn't the user's page is refused with where to click, and nothing is written", async () => {
    const calls: string[] = [];
    const routes = (notPage: (c: import("hono").Context) => string | null) => {
      const app = new Hono();
      registerMergeScanRoutes(app, {
        queueOf: async () => ({ setScan: async (l, w) => (calls.push(`${w}:${l}`), { state: "saved" as const }), clearScanOverride: async () => void calls.push("clear") }),
        notPage,
      });
      return app;
    };
    const put = (app: Hono, body: unknown, headers: Record<string, string> = {}) => app.request("/api/merge-queue/projects/p/scan", { method: "PUT", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
    const del = (app: Hono, headers: Record<string, string> = {}) => app.request("/api/merge-queue/projects/p/scan/override", { method: "DELETE", headers });
    for (const who of Object.keys(SCAN_WORDS_NOT_PAGE) as NotPage[]) {
      const app = routes(() => SCAN_WORDS_NOT_PAGE[who]);
      for (const r of [await put(app, { level: "off", where: "computer" }), await put(app, { level: "off", where: "project" }), await del(app)]) {
        assert.equal(r.status, 403, who);
        assert.equal(((await r.json()) as { error: { message: string } }).error.message, SCAN_WORDS_NOT_PAGE[who]);
      }
      assert.match(SCAN_WORDS_NOT_PAGE[who], /Settings → Merge Queue|on the computer it applies to/);
    }
    // The real rule over real marks: a chat's key and a script's token are refused before anything is read.
    const live = routes((c) => pageOnlyRefusal(c, SCAN_WORDS_NOT_PAGE));
    assert.equal((await put(live, { level: "off", where: "computer" }, { "x-sova-caller": "k" })).status, 403);
    assert.equal((await put(live, { level: "off", where: "computer" }, { "x-sova-token": "t" })).status, 403);
    assert.equal((await del(live, { "x-sova-caller": "k" })).status, 403);
    assert.deepEqual(calls, [], "nothing written");

    const page = routes(() => null);
    assert.equal((await put(page, { level: "secrets-only", where: "computer" })).status, 200);
    assert.equal((await put(page, { level: "off", where: "project" })).status, 200);
    assert.equal((await del(page)).status, 200);
    assert.equal((await put(page, { level: "secrets", where: "computer" })).status, 400);
    assert.equal((await put(page, { level: "off", where: "here" })).status, 400);
    assert.deepEqual(calls, ["computer:secrets-only", "project:off", "clear"]);
  });

  test("a settings change naming the scan is taken only from the page's own save; a card's is refused with where to click", () => {
    assert.throws(() => parseChange({ scan: "off" }), (e: Error) => e instanceof SettingsEditError && e.message === SCAN_NOT_HERE);
    assert.deepEqual(parseChange({ scan: "off" }, { scan: true }), { scan: "off" });
    assert.throws(() => parseChange({ scan: "maybe" }, { scan: true }), /names-and-secrets/);
  });

  test("the project file's edit: set where it sits, the default removes the key, every other byte kept", () => {
    const text = '{\n  "version": 1,\n  "merge": {\n    "push": true\n  }\n}\n';
    const off = editSettingsText(text, { scan: "off" });
    assert.equal(off, '{\n  "version": 1,\n  "merge": {\n    "push": true,\n    "scan": "off"\n  }\n}\n');
    assert.equal(editSettingsText(off, { scan: "secrets-only" }), off.replace('"off"', '"secrets-only"'));
    assert.equal(editSettingsText(off, { scan: "names-and-secrets" }), text);
    assert.equal(editSettingsText('{"version": 1}', { scan: "off" }), '{"version": 1, "merge": {"scan": "off"}}');
    assert.equal(changeWords({ scan: "secrets-only" }), "scan for private names and secrets: secrets only");
  });
});
