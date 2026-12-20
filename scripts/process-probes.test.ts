// Run: pnpm test scripts/process-probes.test.ts. Where Sova's code starts a macOS system tool to learn something
// about the computer or its processes (`ps`, `lsof`, `pmset`, `sysctl`, `launchctl`, …). A unit test file may start
// no program (scripts/test-tier-guard.mjs), and on Linux those reads come from /proc and /sys instead, so a new one
// fails only on a Mac. This check runs on every system: the process facts (start time, memory, session, program
// name, port owner) are read through pi-config/extensions/process-facts/process-facts.ts, whose unit-tier reader
// answers in-process, and every other place that runs such a tool is one listed here, with the seam its unit tests
// stand in at. A new place fails here, on Linux as on a Mac.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "..");
const SCANNED = ["server", "shared", "src", "pi-config/extensions"];
const PROGRAMS = ["ps", "lsof", "pmset", "sysctl", "ioreg", "launchctl", "defaults", "sw_vers", "vm_stat", "system_profiler", "scutil", "security"];

/** Each place that runs one, and what keeps its unit tests from running it. */
const KNOWN: Record<string, { programs: string[]; seam: string }> = {
  "pi-config/extensions/process-facts/process-facts.ts": { programs: ["lsof", "ps"], seam: "the module itself: SOVA_PROCESS_FACTS=in-process in unit files" },
  "server/chat-runtime/generations.ts": { programs: ["lsof", "ps"], seam: "scanProcesses(platform, proc, exec)" },
  "server/chat-runtime/supervisor.ts": { programs: ["ps"], seam: "an injected exec" },
  "server/resource-monitor.ts": { programs: ["ps"], seam: "the monitor's platform and readers" },
  "server/worktree-cleanup.ts": { programs: ["lsof"], seam: "scanProcesses(platform, lsof); the retirement's processes dep" },
  "server/project-services/drivers.ts": { programs: ["launchctl", "ps"], seam: "launchdAdoptedStatus's exec" },
  "server/agent-cpu.ts": { programs: ["launchctl"], seam: "an injected exec" },
  "server/updates/install-kind.ts": { programs: ["launchctl"], seam: "its probe's exec" },
  "server/updates/runner.ts": { programs: ["launchctl"], seam: "deps.run" },
  "server/mesh/details-collect.ts": { programs: ["pmset", "sysctl"], seam: "the Machine (route tests: app-test-fixtures' blankMachine)" },
  "server/voice/platform.ts": { programs: ["sysctl"], seam: "its probe's run" },
  "server/link-launcher.ts": { programs: ["defaults"], seam: "an injected run" },
  "server/mesh/localapi-endpoint.ts": { programs: ["lsof"], seam: "its discovery's test dependencies (platform, lsof)" },
  "server/merge-queue/restart.ts": { programs: ["launchctl"], seam: "runsAsUnit's platform" },
  // Read like one, but aren't: a container engine's `ps` subcommand; a code fence's language name.
  "server/project-services/container-ports.ts": { programs: ["ps"], seam: "not a probe: `<engine> ps`, through the injected query" },
  "src/lib/markdown.ts": { programs: ["ps"], seam: "not a probe: the PostScript fence name" },
};

// The one generated data file (the find box's table) runs nothing: skipped by its exact path, never by a glob, so
// another *.generated.ts is scanned like any other source.
const GENERATED_TABLE = join("src", "lib", "settings", "find-table.generated.ts");
const isScanned = (f: string) => /\.(ts|mjs|js)$/.test(f) && !/\.test\.[cm]?[jt]s$/.test(f) && !/\.(fixture|d)\.ts$/.test(f);

function* files(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else if (isScanned(e.name) && relative(ROOT, p) !== GENERATED_TABLE) yield p;
  }
}

const names = PROGRAMS.join("|");
// A program's name as the first item of an argv: `exec("ps", [...])`, `run(["sysctl", ...])`, a path to it too.
const AS_ARGV = new RegExp(`(?:["'\`](?:/usr/s?bin/|/bin/)?(${names})["'\`]\\s*,\\s*\\[)|(?:\\[\\s*["'\`](?:/usr/s?bin/|/bin/)?(${names})["'\`]\\s*,)`, "g");
// The program of a child_process call, whatever its arguments are held in.
const AS_CALL = new RegExp(`\\b(?:execFile|execFileSync|spawn|spawnSync|execSync|exec)\\(\\s*["'\`](?:/usr/s?bin/|/bin/)?(${names})\\b`, "g");
// A path to one, kept in a constant (keychain.ts's SECURITY).
const AS_PATH = new RegExp(`["'\`]/usr/s?bin/(${names})["'\`]`, "g");

/** The probe programs a source text starts (comments ignored), sorted. Pure. */
export function probesIn(text: string): string[] {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
  const found = new Set<string>();
  for (const re of [AS_ARGV, AS_CALL, AS_PATH]) for (const m of code.matchAll(re)) found.add((m[1] ?? m[2])!);
  return [...found].sort();
}

test("the reading: a program as an argv's first item or as a path, never in a comment or as a word", () => {
  assert.deepEqual(probesIn(`execFile("ps", ["-o", "rss="]); run(["sysctl", "-n", "hw.model"]); const S = "/usr/bin/security";`), ["ps", "security", "sysctl"]);
  assert.deepEqual(probesIn(`exec('lsof', ['-nP']); spawnSync("/bin/ps", [])`), ["lsof", "ps"]);
  assert.deepEqual(probesIn(`execFile("ps", args, opts); execSync("pmset -g batt")`), ["pmset", "ps"], "a call's program, its arguments held elsewhere");
  assert.deepEqual(probesIn(`// execFile("ps", ["x"])\n/* run(["lsof", 1]) */\nconst word = "ps"; docker(["ps", "-aq"]);`), ["ps"], "a docker subcommand reads like one: listed, so it would need a line here");
  assert.deepEqual(probesIn(`const u = "https://x/ps"; f("ps")`), []);
});

test("every macOS system tool Sova's code runs is the process-facts module or a listed place", () => {
  const seen: Record<string, string[]> = {};
  for (const dir of SCANNED)
    for (const f of files(join(ROOT, dir))) {
      const found = probesIn(readFileSync(f, "utf8"));
      if (found.length) seen[relative(ROOT, f)] = found;
    }
  // keychain.ts runs `security` only when keychainApplies() (the user's own home on a Mac); its own tests inject exec.
  const known: Record<string, string[]> = { ...Object.fromEntries(Object.entries(KNOWN).map(([f, k]) => [f, k.programs])), "pi-config/extensions/claude-code/keychain.ts": ["security"] };
  const added = Object.keys(seen).filter((f) => JSON.stringify(seen[f]) !== JSON.stringify(known[f]));
  assert.deepEqual(
    added.map((f) => `${f}: ${seen[f]!.join(", ")}`),
    [],
    "a new place starts a macOS system tool: read a process's facts through pi-config/extensions/process-facts/process-facts.ts (unit tests on a Mac get its in-process reader), or give the place a seam its unit tests stand in at and list it in KNOWN here",
  );
  assert.deepEqual(Object.keys(known).filter((f) => !seen[f]).sort(), [], "a listed place runs none of them now: take it off the list");
});
