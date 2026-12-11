import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePsLook, type AsyncExec } from "../../pi-config/extensions/process-facts/process-facts.ts";
import { hostPortOwner, lsofPortOwner, parseLsofListen, parsePs, procReadEnv, psTable, unitMembers, type ProcEntry, type SyncExec } from "./proctable";

const e = (pid: number, ppid: number, pgid: number, sid: number | null = null, zombie = false): ProcEntry => ({ pid, ppid, pgid, sid, zombie });

test("ps lines parse, with and without a session column; zombies are marked", () => {
  assert.deepEqual(parsePs("  100     1   100 Ss   100\n  101   100   101 S+   100\n  102   101   101 Z    100\n", true), [e(100, 1, 100, 100), e(101, 100, 101, 100), e(102, 101, 101, 100, true)]);
  assert.deepEqual(parsePs("100 1 100 Ss\nnot a line\n\n101 100 100 R\n", false), [e(100, 1, 100), e(101, 100, 100)]);
});

test("with session ids, a unit is its leader's session, process groups inside it included", () => {
  const table = [e(100, 1, 100, 100), e(101, 100, 101, 100), e(102, 101, 101, 100, true), e(200, 1, 200, 200), e(300, 100, 300, 300)];
  assert.deepEqual(unitMembers(table, 100, true), [100, 101], "the zombie is not a member; the child that left for a session of its own (300) escapes");
});

test("without session ids (macOS ps), a unit is its leader's tree and the groups its members created", () => {
  const table = [
    e(100, 1, 100), // the leader
    e(101, 100, 101), // a child in a group of its own (pnpm exec, set -m)
    e(102, 1, 101), // an orphan in that group: its parent died, the group is a member's
    e(103, 102, 103), // the orphan's child, by the tree
    e(104, 1, 104), // an orphan that left for a group of its own: escapes (documented)
    e(200, 1, 200), // unrelated
    e(201, 200, 200),
    e(105, 100, 100, null, true), // a zombie child
  ];
  assert.deepEqual(unitMembers(table, 100, false).sort(), [100, 101, 102, 103]);
  // The leader is gone: what is left of its group is still the unit's.
  assert.deepEqual(unitMembers([e(101, 1, 100), e(102, 101, 100), e(200, 1, 200)], 100, false).sort(), [101, 102]);
  assert.deepEqual(unitMembers([e(200, 1, 200)], 100, false), []);
});

/** A fake `ps` answering like macOS's (no `sid` keyword) or Linux's. */
function fakePs(withSid: boolean, rows: string, lstart = "Wed Oct  1 12:00:00 2026"): { exec: SyncExec; calls: string[][] } {
  const calls: string[][] = [];
  const exec: SyncExec = (file, args) => {
    calls.push([file, ...args]);
    assert.equal(file, "ps");
    const cols = args[args.indexOf("-o") + 1]!;
    if (cols === "sid=") return withSid ? { code: 0, stdout: " 4242\n" } : { code: 1, stdout: "" };
    if (cols === "lstart=") return { code: 0, stdout: `${lstart}\n` };
    assert.equal(cols.includes("sid="), withSid, `columns ${cols}`);
    if (args.includes("-p")) {
      const pid = args[args.indexOf("-p") + 1];
      return { code: 0, stdout: rows.split("\n").filter((l) => l.trim().split(/\s+/)[0] === pid).join("\n") };
    }
    return { code: 0, stdout: rows };
  };
  return { exec, calls };
}

test("the ps table: no session column on macOS, so sessions are off; lstart is the start time", () => {
  const mac = fakePs(false, "  1 0 1 Ss\n 100 1 100 Ss\n 101 100 101 S\n");
  const t = psTable(mac.exec);
  assert.equal(t.kind, "ps");
  assert.equal(t.sessions, false);
  assert.equal(t.list().length, 3);
  assert.deepEqual(t.get(101), e(101, 100, 101));
  assert.equal(t.get(999), null);
  assert.equal(t.startOf(100), "Wed Oct 1 12:00:00 2026", "spaces folded, so a reread compares equal");
  assert.equal(mac.calls.filter((c) => c.includes("sid=")).length, 1, "the column is probed once");
  const linux = psTable(fakePs(true, " 100 1 100 Ss 100\n").exec);
  assert.equal(linux.sessions, true);
  assert.deepEqual(linux.get(100), e(100, 1, 100, 100));
});

test("lsof: the listener on loopback or any address and its cwd; none; no lsof is unknown", () => {
  assert.equal(parseLsofListen("p321\nn127.0.0.1:8761\n"), 321);
  assert.equal(parseLsofListen("p321\nn*:8761\n"), 321);
  assert.equal(parseLsofListen("p321\nn[::1]:8761\n"), 321);
  assert.equal(parseLsofListen("p321\nn192.0.2.5:8761\n"), null, "an address a loopback start doesn't collide with");
  const exec: SyncExec = (file, args) => {
    assert.equal(file, "lsof");
    if (args.includes("-iTCP:8761")) return { code: 0, stdout: "p321\nf7\nn*:8761\n" };
    if (args.includes("-iTCP:8762")) return { code: 1, stdout: "" };
    if (args.includes("cwd")) return { code: 0, stdout: "p321\nfcwd\nn/work/site\n" };
    return { code: 1, stdout: "" };
  };
  assert.deepEqual(lsofPortOwner(8761, exec), { pid: 321, cwd: "/work/site" });
  assert.equal(lsofPortOwner(8762, exec), "none");
  assert.equal(lsofPortOwner(8761, () => ({ code: 127, stdout: "" })), "unknown");
  assert.deepEqual(hostPortOwner(8761, "darwin", exec), { pid: 321, cwd: "/work/site" }, "off Linux, the port's owner comes from lsof");
});

test("process-table reads run in UTC and the C locale, whatever the caller's: a start time (ps lstart, local time) reads the same in a chat process and its server, and across a DST change", () => {
  const env = procReadEnv({ TZ: "Europe/Berlin", LC_ALL: "de_DE.UTF-8", PATH: "/usr/bin" });
  assert.equal(env.TZ, "UTC");
  assert.equal(env.LC_ALL, "C");
  assert.equal(env.PATH, "/usr/bin", "the rest is the caller's");
});

test("a look's lines: the columns, then the start time folded as a single read folds it, with or without a session column", () => {
  assert.deepEqual(parsePsLook("  100     1   100 Ss   Wed Oct  1 12:00:00 2026\n 101 100 100 Z Thu Oct  2 01:02:03 2026\nbad line\n", false), [
    { entry: e(100, 1, 100), start: "Wed Oct 1 12:00:00 2026" },
    { entry: e(101, 100, 100, null, true), start: "Thu Oct 2 01:02:03 2026" },
  ]);
  assert.deepEqual(parsePsLook(" 100 1 100 Ss 100 Wed Oct  1 12:00:00 2026\n", true), [{ entry: e(100, 1, 100, 100), start: "Wed Oct 1 12:00:00 2026" }]);
});

/** A `ps` run asynchronously that answers only when released, so a test sees what waits on it. */
function heldPs(withSid: boolean, rows: string): { exec: AsyncExec; calls: string[][]; release(): void } {
  const calls: string[][] = [];
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const exec: AsyncExec = async (file, args) => {
    calls.push([file, ...args]);
    await gate;
    const cols = args[args.indexOf("-o") + 1]!;
    if (cols === "sid=") return withSid ? { code: 0, stdout: " 4242\n" } : { code: 1, stdout: "" };
    assert.ok(cols.endsWith(",lstart="), `columns ${cols}`);
    if (!args.includes("-p")) return { code: 0, stdout: rows };
    const want = args[args.indexOf("-p") + 1]!.split(",");
    const lines = rows.split("\n").filter((l) => want.includes(l.trim().split(/\s+/)[0]!));
    // ps exits 1 when a pid it was asked for is gone.
    return { code: lines.length === want.length ? 0 : 1, stdout: lines.join("\n") };
  };
  return { exec, calls, release: () => open() };
}

test("a look runs ps without blocking: one run gives a moment's entries and start times; nothing runs synchronously", async () => {
  const rows = "  1 0 1 Ss Mon Oct 13 02:00:00 2026\n 100 1 100 Ss Wed Oct  1 12:00:00 2026\n 101 100 100 S Wed Oct  1 12:00:01 2026\n";
  const ps = heldPs(false, rows);
  const t = psTable(() => assert.fail("a look never runs a program synchronously"), 4242, ps.exec);
  const a = t.look!();
  const scoped = t.look!([100, 999]);
  await Promise.resolve();
  ps.release();
  const [whole, one] = await Promise.all([a, scoped]);
  assert.equal(ps.calls.filter((c) => c.includes("sid=")).length, 1, "the session column is probed once, without blocking too");
  assert.equal(whole.kind, "ps");
  assert.equal(whole.sessions, false);
  assert.deepEqual(whole.list().map((x) => x.pid), [1, 100, 101]);
  assert.deepEqual(whole.get(101), e(101, 100, 100));
  assert.equal(whole.startOf(100), "Wed Oct 1 12:00:00 2026", "the same start a single read folds to, so a record compares equal");
  assert.deepEqual(ps.calls.find((c) => c.includes("-p") && !c.includes("sid=")), ["ps", "-ww", "-o", "pid=,ppid=,pgid=,stat=,lstart=", "-p", "100,999"]);
  assert.deepEqual(one.list().map((x) => x.pid), [100], "a scoped ps that exits 1 for a gone pid keeps what it listed");
  assert.equal(one.get(999), null);
  assert.equal(one.startOf(999), null);
});

test("a look asked for while another runs is never answered from that earlier run: it shows what changed since", async () => {
  let rows = " 100 1 100 Ss Wed Oct  1 12:00:00 2026\n";
  const gates: (() => void)[] = [];
  const exec: AsyncExec = async (_file, args) => {
    if (args.includes("sid=")) return { code: 1, stdout: "" };
    const at = rows; // ps reads the table when it starts
    await new Promise<void>((r) => gates.push(r));
    return { code: 0, stdout: at };
  };
  const t = psTable(() => assert.fail("synchronous"), 4242, exec);
  const before = t.look!();
  await new Promise((r) => setImmediate(r));
  rows = ""; // the process ended after the first look began
  const after = t.look!();
  await new Promise((r) => setImmediate(r));
  gates.forEach((g) => g());
  assert.deepEqual((await before).list().map((e) => e.pid), [100]);
  assert.deepEqual((await after).list(), [], "the later look ran ps of its own");
});

test("a look where ps has a session column reads it; a whole table ps can't read is a failed read, never an empty table", async () => {
  const linux = heldPs(true, " 100 1 100 Ss 100 Wed Oct  1 12:00:00 2026\n");
  linux.release();
  const t = await psTable(() => assert.fail("synchronous"), 4242, linux.exec).look!([100]);
  assert.equal(t.sessions, true);
  assert.deepEqual(t.get(100), e(100, 1, 100, 100));
  await assert.rejects(psTable(() => assert.fail("synchronous"), 4242, async () => ({ code: 127, stdout: "" })).look!(), /ps could not be read/);
});

/** A scoped look whose `ps` answers `answer` (the session probe says no session column). */
const scopedLook = (answer: { code: number; stdout: string; stderr?: string }) =>
  psTable(() => assert.fail("synchronous"), 4242, async (_f, args) => (args.includes("sid=") ? { code: 1, stdout: "" } : answer)).look!([4242, 777]);
const self = " 4242 1 4242 Ss Wed Oct  1 12:00:00 2026\n";

test("a scoped look that ps refuses (macOS: exit 1, an error, no rows) is a failed read, never every pid gone", async () => {
  await assert.rejects(scopedLook({ code: 1, stdout: "", stderr: "ps: process id too large: 999999\n" }), /process id too large/);
});

test("a scoped look keeps its rows when a pid is gone: Linux exits 1 silently, macOS exits 0", async () => {
  const linux = await scopedLook({ code: 1, stdout: self, stderr: "" });
  assert.deepEqual(linux.list().map((x) => x.pid), [4242]);
  assert.equal(linux.get(777), null);
  const mac = await scopedLook({ code: 0, stdout: self, stderr: "" });
  assert.deepEqual(mac.list().map((x) => x.pid), [4242]);
  assert.equal(mac.get(777), null);
  assert.deepEqual((await scopedLook({ code: 1, stdout: "" })).list(), [], "every pid gone, silently: an empty table");
});
