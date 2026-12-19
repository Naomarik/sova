// Settings → General's "Limit agents' CPU" (`agent-cpu` store, <state root>/agent-cpu.json), one read point (rule R3,
// the template of read-point-session-titles.test.ts): general.agent-cpu's value in force comes from
// server/agent-cpu.ts agentCpuInForce, read afresh at every call through the shared in-force rule, and AgentCpu.saved()
// (the state, the routes, holdFact and the card's read) answers through the same read. Generated over saved values: write
// A through the owner's writer (writeAgentCpuFile), read; write B, read; rewrite the file by hand, in place, keeping its
// time, size and inode, read. A cached answer anywhere on the path fails at the second write or the hand edit. Then what
// is stored and why: no file holds the default null (off); a whole number of cores ≥ 1 is stored; an explicit null is a
// stored none; an unreadable file or one holding no whole maxCores counts as off with the saved() warning. Then the
// scans: only the owner opens agent-cpu.json, callers are declared places or show-only, each setting a caller reads is
// one it is a place of, and AgentCpu.saved() answers through the read point.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { AgentCpu, agentCpuInForce, writeAgentCpuFile, type AgentCpuInForce } from "../agent-cpu";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";
import { reachableBody } from "./function-body.test.helper";

type Id = keyof AgentCpuInForce;
const ID = "general.agent-cpu";
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "agent-cpu");
const dirs: string[] = [];
const freshDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-agentcpu-read-point-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const fileIn = (dir: string) => join(dir, "agent-cpu.json");
const VALUES = [1, 4];

/** Each way the ceiling is read: the read point and the server's AgentCpu.saved(). */
function reads(file: string) {
  const p = agentCpuInForce(file)[ID];
  return { agentCpuInForce: { value: p.value, why: p.why, stored: p.stored }, "AgentCpu.saved() (the server's read)": new AgentCpu({ file: () => file }).saved() };
}
const all = (v: number) => ({ agentCpuInForce: { value: v, why: "stored", stored: v }, "AgentCpu.saved() (the server's read)": v });
const off = { agentCpuInForce: { value: null, why: "default", stored: undefined }, "AgentCpu.saved() (the server's read)": null };

describe("the agents' CPU ceiling read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the ceiling", () => {
    assert.equal((STORES["agent-cpu"] as Store).owner, "server/agent-cpu.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
  });

  for (const [a, b] of pairs(VALUES) as [number, number][])
    test(`save ${a}, save ${b}, edit by hand back to ${a}`, () => {
      const file = fileIn(freshDir());
      writeAgentCpuFile(a, file);
      assert.deepEqual(reads(file), all(a), "after the first write");
      writeAgentCpuFile(b, file);
      writeFileSync(file, `${readFileSync(file, "utf8")}${" ".repeat(128)}`);
      const edited = handEdit(file, (doc) => ({ ...doc, maxCores: a }), () => reads(file));
      assert.deepEqual(edited.before, all(b), "after the second write");
      assert.deepEqual(edited.after, all(a), "after the hand edit");
    });

  test("turning it off removes the file: the default null is in force; an explicit null in the file is a stored none", () => {
    const file = fileIn(freshDir());
    writeAgentCpuFile(4, file);
    assert.deepEqual(reads(file), all(4));
    writeAgentCpuFile(null, file);
    assert.deepEqual(reads(file), off, "off removes the file");
    writeFileSync(file, JSON.stringify({ maxCores: null }));
    assert.deepEqual(reads(file), { agentCpuInForce: { value: null, why: "stored", stored: null }, "AgentCpu.saved() (the server's read)": null }, "a hand-written null is a stored none");
  });
});

describe("the agents' CPU ceiling read point says what is stored and why", () => {
  test("missing, unreadable and refused files count as off; unreadable and bad files warn once, as saved() did", () => {
    const file = fileIn(freshDir());
    assert.deepEqual(reads(file), off, "no file: off");
    writeFileSync(file, JSON.stringify({ maxCores: 2 }));
    assert.deepEqual(reads(file), all(2));
    writeFileSync(file, JSON.stringify({ maxCores: 2, other: "kept" }));
    assert.deepEqual(reads(file), all(2), "an extra key doesn't refuse the stored ceiling");
    for (const text of ["not json", "{", "null", "[]", "3", JSON.stringify({ maxCores: 0 }), JSON.stringify({ maxCores: 2.5 }), JSON.stringify({ maxCores: "4" }), JSON.stringify({ maxCores: true })]) {
      writeFileSync(file, text);
      assert.deepEqual(reads(file), off, text);
    }
    for (const text of [JSON.stringify({}), JSON.stringify({ maxCores: null })]) {
      writeFileSync(file, text);
      const p = agentCpuInForce(file)[ID];
      assert.equal(p.value, null, text);
      assert.equal(new AgentCpu({ file: () => file }).saved(), null, text);
    }
    const logs: string[] = [];
    const old = console.log;
    console.log = (l: string) => void logs.push(l);
    try {
      writeFileSync(file, "not json");
      assert.equal(agentCpuInForce(file)[ID].value, null);
      writeFileSync(file, JSON.stringify({ maxCores: 0 }));
      assert.equal(agentCpuInForce(file)[ID].value, null);
      rmSync(file, { force: true });
      mkdirSync(file);
      assert.equal(agentCpuInForce(file)[ID].value, null);
      assert.equal(new AgentCpu({ file: () => file }).saved(), null);
      rmSync(file, { recursive: true, force: true });
    } finally {
      console.log = old;
    }
    assert.ok(logs.some((l) => /holds no whole maxCores; no ceiling/.test(l)), logs.join("\n"));
    assert.ok(logs.some((l) => /unreadable \(.*\); no ceiling/.test(l)), logs.join("\n"));
    assert.equal(agentCpuInForce(file)[ID].value, null, "removed again: off");
  });

  test("each directory's file is its own and the read point reads it afresh", () => {
    const one = fileIn(freshDir());
    const two = fileIn(freshDir());
    writeAgentCpuFile(2, one);
    assert.equal(agentCpuInForce(one)[ID].value, 2);
    assert.deepEqual(reads(two), off, "the second file is its own");
    writeAgentCpuFile(6, two);
    assert.equal(agentCpuInForce(two)[ID].value, 6);
    assert.equal(agentCpuInForce(one)[ID].value, 2, "another file doesn't change the first");
    writeFileSync(one, JSON.stringify({ maxCores: 3 }));
    assert.equal(agentCpuInForce(one)[ID].value, 3, "read afresh on every call");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/agent-cpu.ts";
const OWNER_MODULE = "server/agent-cpu";
/** The read point and the owner's AgentCpu service and factory. */
const READ_POINT = ["agentCpuInForce", "agentCpu", "AgentCpu"];
/** What any module may take from the owner beside the read point: types, the file path/name, the writer, slice helpers, routes. */
const ANY = [
  "AGENTS_CPU_WEIGHT", "AGENTS_SLICE", "AGENT_CPU_FILE", "AGENT_SLICES", "AgentCpuDeps", "AgentCpuError", "AgentCpuInForce",
  "CEILING_SLICE", "CHECKS_CPU_WEIGHT", "CHECKS_SLICE", "DEFAULT_CPU_WEIGHT", "HELD_SHARE", "LEGACY_SLICES", "REAL_TREE",
  "SOVA_SERVICE_UNITS", "START_CPU_WEIGHT", "SliceTree", "agentCpuPath", "childSlice", "heldQuotaPercent", "launchdPid",
  "legacyBusy", "ownTreeObstacle", "ownUnit", "quotaProperty", "registerAgentCpuRoutes", "setAgentCpuForTest", "sliceTree",
  "staticObstacle", "timespanSeconds", "writeAgentCpuFile",
];
/** Modules that may take more from the owner: none. */
const PER: Record<string, { names: string[]; why: string }> = {};
/** Product modules that name agent-cpu.json outside the owner, and why none of them opens the file behind the read point. */
const NAMES_FILE: Record<string, string> = {
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that only show or save the ceiling, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/sova-settings.ts": { shows: "all", why: "a Create chat's settings card reads and writes the agents' CPU ceiling as the screen does (agentCpu().saved() and set())" },
};

const sources = productSources();
const declared = settingsList().filter((d) => isSetting(d) && d.store === "agent-cpu");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER).sort();
/** Every read of the read point is the one setting the file keeps. */
const READERS: Record<string, (use: Use) => readonly Id[]> = Object.fromEntries(READ_POINT.map((n) => [n, () => [ID as Id]]));

describe("the agents' CPU ceiling has one read point", () => {
  test("only the owner reaches the owner's readers or opens agent-cpu.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the agents' CPU ceiling through server/agent-cpu.ts agentCpuInForce or AgentCpu.saved()");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const name = /["'`](?:[^"'`\n]*\/)?agent-cpu\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens agent-cpu.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, or show-only", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the agents' CPU ceiling is one of its places: add it to the follower's by");
    for (const m of [
      "server/agent-cpu-wiring.ts",
      "server/chat-host.ts",
      "server/index.ts",
      "server/merge-queue/cpu-limit.ts",
      "server/merge-queue/queue.ts",
      "server/sova-settings.ts",
      "server/ws.ts",
    ])
      assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers()
      .filter((m) => !SHOW_ONLY[m])
      .flatMap((m) => {
        const src = sources.find((f) => f.path === m)!;
        const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
        return readsThrough(src.text, READERS, taken)
          .filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads the agents' CPU ceiling is one of its places");
  });

  test("AgentCpu.saved() answers through agentCpuInForce, never opening the file on its own", () => {
    const source = readFileSync(join(import.meta.dirname, "..", "..", "server", "agent-cpu.ts"), "utf8");
    const body = reachableBody(source, "saved", ["agentCpuInForce"]);
    assert.match(body, /agentCpuInForce\(/, "AgentCpu.saved() calls the read point");
    assert.ok(!/readFileSync|JSON\.parse|readState\(/.test(body), `AgentCpu.saved() opens no file itself or through a helper:\n${body}`);
  });
});
