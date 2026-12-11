// The head start a starting chat or worker unit gets (al_1 a4, server/agent-cpu.ts boostStart & co) against a
// stand-in systemctl: never the real user manager. A unit's weight is the only thing set, with the agents' limit
// on; a failure is logged, never thrown; and the at-start reset ends a boost a previous server left behind.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { DEFAULT_CPU_WEIGHT, AgentCpu, START_CPU_WEIGHT } from "./agent-cpu";
import { REAL_TREE } from "./agent-slices";
import type { Exec } from "./project-services/drivers";

const root = mkdtempSync(join(tmpdir(), "agent-cpu-boost-"));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;

const INSTALLED = "0::/user.slice/user-1000.slice/user@1000.service/app.slice/sova-runtime.service\n";

/** A user manager holding one weight per unit (`[not set]` when absent), and sova.slice's weight and ceiling. */
function fakeManager(o: { unitWeights?: Record<string, string>; failSet?: boolean } = {}) {
  const units = new Map(Object.entries(o.unitWeights ?? {}));
  const calls: string[][] = [];
  const exec: Exec = async (file, args) => {
    assert.equal(file, "systemctl");
    assert.equal(args[0], "--user");
    calls.push(args.slice(1));
    const [verb, ...rest] = args.slice(1);
    if (verb === "show" && rest[0] === "--property=Version") return { code: 0, stdout: "Version=258\n", stderr: "" };
    if (verb === "show") {
      const weight = rest[0] === REAL_TREE.ceiling ? "20" : (units.get(rest[0]!) ?? "[not set]");
      const quota = rest[0] === REAL_TREE.ceiling ? "4s" : "infinity";
      return { code: 0, stdout: `CPUWeight=${weight}\nCPUQuotaPerSecUSec=${quota}\n`, stderr: "" };
    }
    if (verb === "set-property") {
      if (o.failSet) return { code: 1, stdout: "", stderr: "Access denied" };
      const unit = rest[1]!;
      for (const a of rest.slice(2)) {
        const [k, v] = a.split("=") as [string, string];
        if (k === "CPUWeight") units.set(unit, v);
      }
      return { code: 0, stdout: "", stderr: "" };
    }
    return { code: 1, stdout: "", stderr: `unexpected ${verb}` };
  };
  return { exec, calls, units, weight: (unit: string) => units.get(unit) };
}

function make(m: ReturnType<typeof fakeManager>, o: { saved?: number | null; platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv } = {}) {
  const file = join(root, `cpu-${++n}.json`);
  if (o.saved !== undefined && o.saved !== null) writeFileSync(file, JSON.stringify({ maxCores: o.saved }));
  const cpu = new AgentCpu({
    exec: m.exec,
    env: o.env ?? {},
    platform: o.platform ?? "linux",
    cores: () => 16,
    ownCgroup: () => INSTALLED,
    file: () => file,
    tree: REAL_TREE,
    legacyBusy: () => false,
    mac: () => ({ readable: () => false, set: () => false, cores: () => null, landings: () => 0 }),
  });
  return { cpu, file };
}

test("a starting unit's weight goes up with the limit on, ten times its running siblings' 100", async () => {
  const m = fakeManager();
  const { cpu } = make(m, { saved: 4 });
  await cpu.boostStart("unit-a");
  assert.equal(m.weight("unit-a"), String(START_CPU_WEIGHT));
  assert.ok(START_CPU_WEIGHT >= DEFAULT_CPU_WEIGHT * 10);
  await cpu.endStartBoost("unit-a");
  assert.equal(m.weight("unit-a"), String(DEFAULT_CPU_WEIGHT), "ready: its usual weight again");
  const before = m.calls.length;
  await cpu.endStartBoost("unit-a");
  assert.equal(m.calls.length, before, "a unit never boosted asks systemd for nothing");
});

test("with the limit off nothing is asked of systemd, and a copy it may not touch leaves the unit alone", async () => {
  const off = fakeManager();
  await make(off, { saved: null }).cpu.boostStart("unit-a");
  await make(off, { saved: null }).cpu.endStartBoost("unit-a");
  assert.deepEqual(off.calls, []);
  const away = fakeManager();
  await make(away, { saved: 4, env: { SOVA_AGENT_CPU: "off" } }).cpu.boostStart("unit-a");
  assert.deepEqual(away.calls, []);
  const mac = fakeManager();
  await make(mac, { saved: 4, platform: "darwin" }).cpu.boostStart("unit-a");
  assert.deepEqual(mac.calls, []);
});

test("a set-property failure is a log line, never the start's failure", async () => {
  const m = fakeManager({ failSet: true });
  const { cpu } = make(m, { saved: 4 });
  await cpu.boostStart("unit-a");
  await cpu.endStartBoost("unit-a");
  assert.ok(m.calls.some((c) => c[0] === "set-property"), "it tried");
});

test("at a server's start every adopted unit at the boosted weight goes back; another weight someone chose stays", async () => {
  const m = fakeManager({ unitWeights: { "unit-boosted": String(START_CPU_WEIGHT), "unit-chosen": "200", "unit-plain": String(DEFAULT_CPU_WEIGHT) } });
  const { cpu } = make(m, { saved: null }); // the limit off: a crash can still leave an old boost behind
  await cpu.resetStartBoosts(["unit-boosted", "unit-chosen", "unit-plain"]);
  assert.equal(m.weight("unit-boosted"), String(DEFAULT_CPU_WEIGHT));
  assert.equal(m.weight("unit-chosen"), "200", "never a weight someone else set");
  assert.equal(m.weight("unit-plain"), String(DEFAULT_CPU_WEIGHT));
  assert.deepEqual(
    m.calls.filter((c) => c[0] === "set-property").map((c) => c[2]),
    ["unit-boosted"],
  );
  await cpu.resetStartBoosts([]);
});
