// Run: pnpm test -- server/settings-proof/read-point-agent-cpu.test.ts
// Settings → General's file (the `agent-cpu` store), one read point (rule R3): the agents' CPU ceiling comes from
// server/agent-cpu.ts agentCpuInForce, read afresh on every call, which AgentCpu.saved() (and so the row's GET
// /api/settings/agent-cpu through state()) and every consumer follow. Generated from the declaration (no ceiling, 1
// core, 4 cores): save through the owner's writer (AgentCpu.set on a stand-in systemd), read; save another; rewrite the
// file by hand in place keeping its time, size and inode, read. A cached answer fails at the second save or the hand
// edit. A missing file is no ceiling; an invalid one counts as off. Then a scan: only the owner names the file, and every
// module importing the owner's readers is a declared place or show-only.
// Time (R6): under 1 s fresh; the stand-in systemd is in memory, no process runs.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { AgentCpu, agentCpuInForce, agentCpuPath } from "../agent-cpu";
import { importsOf } from "./imports.test.helper";
import { handEdit } from "./read-point.test.helper";

const ID = "general.agent-cpu";
const DECL = settingsList().find((d): d is Setting => isSetting(d) && d.id === ID)!;
const FILE = () => agentCpuPath();
const pairs = (vs: unknown[]) => vs.flatMap((a) => vs.filter((b) => !Object.is(a, b)).map((b) => [a, b] as const));

const slices = new Map<string, { quota: string; weight: string }>();
const sliceOf = (name: string) => (slices.has(name) ? slices : slices.set(name, { quota: "infinity", weight: "[not set]" })).get(name)!;
const said = (stdout: string) => ({ code: 0, stdout, stderr: "" });
const standInSystemd = async (file: string, args: string[]) => {
  if (file === "systemd-run" && args[0] === "--version") return said("systemd 258 (258)\n");
  if (file !== "systemctl" || args[0] !== "--user") return { code: 1, stdout: "", stderr: "no" };
  const [verb, ...rest] = args.slice(1);
  if (verb === "show" && rest[0] === "--property=Version") return said("Version=258\n");
  if (verb === "show") return said(`CPUWeight=${sliceOf(rest[0]!).weight}\nCPUQuotaPerSecUSec=${sliceOf(rest[0]!).quota}\n`);
  if (verb === "start" || verb === "stop") return said("");
  if (verb === "set-property" && rest[0] === "--runtime") {
    const it = sliceOf(rest[1]!);
    for (const a of rest.slice(2)) {
      const [k, v] = a.split("=") as [string, string];
      if (k === "CPUWeight") it.weight = v;
      if (k === "CPUQuota") it.quota = v === "" ? "infinity" : `${Number(v.replace("%", "")) / 100}s`;
    }
    return said("");
  }
  return { code: 1, stdout: "", stderr: "no" };
};
const cpu = new AgentCpu({ exec: standInSystemd, env: {}, platform: "linux", cores: () => 8, ownCgroup: () => "0::/user.slice/user-1000.slice/user@1000.service/app.slice/sova-runtime.service\n", legacyBusy: () => false, ppid: () => 4321 });

/** Each way the value is read: the read point, the owner's saved(), and the row's GET (state()). */
async function reads() {
  return { agentCpuInForce: agentCpuInForce()[ID].value, saved: cpu.saved(), "GET /api/settings/agent-cpu": (await cpu.state()).maxCores };
}
const all = (v: unknown) => ({ agentCpuInForce: v, saved: v, "GET /api/settings/agent-cpu": v });

describe("general.agent-cpu's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module", () => {
    assert.equal(DECL.store, "agent-cpu");
    assert.equal((STORES["agent-cpu"] as Store).owner, "server/agent-cpu.ts");
    // saved() answers the read point's value in force: a file written behind the writer (no cpu.set) is what it
    // returns, and a stored number the read point refuses (0) is off, as the read point says.
    writeFileSync(FILE(), JSON.stringify({ maxCores: 2 }));
    assert.equal(agentCpuInForce()[ID].value, 2);
    assert.equal(cpu.saved(), 2, "saved() answers the read point's value in force");
    // Divergent: the stored document holds 0, which the read point refuses as the default off.
    writeFileSync(FILE(), JSON.stringify({ maxCores: 0 }));
    assert.equal(JSON.parse(readFileSync(FILE(), "utf8")).maxCores, 0, "the stored document holds the refused number");
    assert.deepEqual(agentCpuInForce()[ID], { value: null, why: "default", stored: undefined });
    assert.equal(cpu.saved(), null, "saved() answers the read point's value in force, not the stored number it refuses");
  });

  for (const [a, b] of pairs([null, 1, 4]))
    test(`save ${String(a)}, save ${String(b)}, edit by hand back to ${String(a)}`, async () => {
      slices.clear();
      await cpu.set(a);
      assert.deepEqual(await reads(), all(a), "after the first save");
      await cpu.set(b);
      assert.deepEqual(await reads(), all(b), "after the second save");
      if (b === null) {
        // Saving off removes the file; writing it by hand brings a ceiling back.
        writeFileSync(FILE(), JSON.stringify({ maxCores: a }));
        assert.deepEqual(await reads(), all(a), "after the file is written again");
      } else {
        const edited = await handEdit(FILE(), (doc) => ({ ...doc, maxCores: a }), reads);
        assert.deepEqual(edited.before, all(b), "after the second save");
        assert.deepEqual(edited.after, all(a), "after the hand edit");
      }
      assert.equal(agentCpuInForce()[ID].value, a);
    });
});

describe("general.agent-cpu's read point says what is stored and why", () => {
  test("no file is no ceiling; an invalid file counts as off; a stored number is stored", () => {
    rmSync(FILE(), { force: true });
    assert.deepEqual(agentCpuInForce()[ID], { value: null, why: "default", stored: undefined });
    writeFileSync(FILE(), JSON.stringify({ maxCores: 0 }));
    assert.deepEqual(agentCpuInForce()[ID], { value: null, why: "default", stored: undefined });
    writeFileSync(FILE(), JSON.stringify({ maxCores: null }));
    assert.deepEqual(agentCpuInForce()[ID], { value: null, why: "stored", stored: null });
    writeFileSync(FILE(), JSON.stringify({ maxCores: 4 }));
    assert.deepEqual(agentCpuInForce()[ID], { value: 4, why: "stored", stored: 4 });
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const ROOT = join(import.meta.dirname, "..", "..");
const OWNER = "server/agent-cpu.ts";
const SHOW_ONLY: Record<string, string> = {
  "server/app.ts": "registers the row's own GET and PUT /api/settings/agent-cpu",
  "server/sova-settings.ts": "a Create chat's settings card reads and writes the ceiling and lists its file",
};
const PLACES = ["server/agent-cpu-wiring.ts", "server/chat-host.ts", "server/index.ts", "server/merge-queue/cpu-limit.ts", "server/merge-queue/queue.ts", "server/ws.ts"];
const READERS = ["agentCpu", "AgentCpu", "agentCpuInForce", "registerAgentCpuRoutes"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) && !/\.test\.|test\.helper|\.fixture\./.test(name) ? [p] : [];
  });
}
const sources = ["server", "src", "shared", "pi-config/extensions"]
  .flatMap((d) => files(join(ROOT, d)))
  .map((p) => {
    const path = relative(ROOT, p);
    const from = (spec: string) => (spec.startsWith(".") ? normalize(join(dirname(path), spec)) : spec).replace(/\.tsx?$/, "");
    const text = readFileSync(p, "utf8");
    return { path, text, found: importsOf(text).map((i) => ({ from: from(i.spec), names: i.names })) };
  });

describe("general.agent-cpu has one read point", () => {
  test("only the owner names the file; every module importing the owner's readers is a declared place or show-only", () => {
    const namers = sources.filter((f) => f.path !== OWNER && /["'`]agent-cpu\.json["'`]|AGENT_CPU_FILE\b/.test(f.text)).map((f) => f.path);
    assert.deepEqual(namers, [], "only server/agent-cpu.ts names agent-cpu.json");
    const callers = sources
      .filter((f) => f.path !== OWNER && f.found.some((i) => i.from === "server/agent-cpu" && i.names.some((n) => n === "*" || READERS.includes(n))))
      .map((f) => f.path)
      .sort();
    const named = new Set(placesOf(DECL).flatMap((p) => p.by ?? []));
    assert.deepEqual(callers.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the ceiling is one of its places (or show-only)");
    for (const m of [...PLACES, ...Object.keys(SHOW_ONLY)]) assert.ok(callers.includes(m), `${m} reads the owner`);
  });
});
