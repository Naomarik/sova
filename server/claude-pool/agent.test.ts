// Run: pnpm test -- server/claude-pool/agent.test.ts. Everything is under a mkdtemp dir: synthetic
// credentials (`fake-…` tokens, example.com emails), no network, no `claude`, no process of its own.
// Devices are PoolAgents wired to each other in-process (pool-test-fixtures.ts); a crash is an agent
// that throws at a named step and is replaced by a fresh one over the same directories (which replays
// the journal). Processes on a login are faked pids here; with real ones: agent.integration.test.ts.
import { reservationsPath, updateReservations } from "../../pi-config/extensions/claude-code/login-reservations.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { after, describe, test } from "node:test";
import {
  ClaudeLogins,
  claudeRunsOn,
  clearLeaving,
  markLeaving,
  parseEtime,
  readAccounts,
  readLeaving,
  writeGiveBack,
  readLoginPicks,
  writeAccounts,
  writeLoginPick,
  type ClaudeAccountsFile,
} from "../../pi-config/extensions/claude-code/accounts.ts";
import { KeychainExecError, keychainService, resetKeychainMtimes, type KeychainOptions } from "../../pi-config/extensions/claude-code/keychain.ts";
import { clearPicksOf } from "./agent";
import { emptyDoc, mergeDocs, newPoolLogin, poolOrder, reg, returnAskState } from "./doc";
import { readJournal } from "./journal";
import { copies, credentialsOf, credsPath, holder, invariant, L1, L2, L3, makeWorld, MIN, pool, root, seedLogin, usableOn, want, type Device, type ProcView } from "./pool-test-fixtures";

after(() => rmSync(root, { recursive: true, force: true }));

// `pnpm test` loads pi-config/extensions/claude-code/tests/hermetic-env.mjs with `--import`: every
// test process gets a throwaway HOME and none of the inherited agent-dir / Claude-directory
// variables, so no test here or elsewhere reaches the real `~/.pi/agent` or a real login's directory.
test("unit tests run in a throwaway home, whatever they inherited", () => {
  const home = process.env.SOVA_TEST_HOME;
  assert.ok(home, "pnpm test did not --import tests/hermetic-env.mjs");
  const inside = (dir: string, parent: string) => { const rel = relative(parent, dir); return !rel.startsWith("..") && !isAbsolute(rel); };
  assert.ok(inside(realpathSync(home), realpathSync(tmpdir())), `${home} is not a temp dir`);
  assert.ok(inside(homedir(), home), "HOME is outside the throwaway home");
  for (const name of ["CLAUDE_CONFIG_DIR", "PI_CODING_AGENT_DIR", "PI_AGENT_DIR", "SOVA_DEVICE_ID"]) assert.equal(process.env[name], undefined, `${name} is inherited`);
});

describe("pool document", () => {
  test("edits of different fields on two devices both survive; the holder with the larger seq wins", () => {
    const a = emptyDoc();
    a.logins[L1] = newPoolLogin({ addedAt: 1, identity: null, enabled: true, device: "k", free: true, now: 10 });
    const b = structuredClone(a);
    a.logins[L1]!.pin = reg("d", 20, "a");
    b.logins[L1]!.label = reg("work", 21, "b");
    b.logins[L1]!.holder = { device: "d", free: false, seq: 2, at: 15 };
    a.keeper = reg("k", 5, "a");
    const ab = mergeDocs(a, b);
    const ba = mergeDocs(b, a);
    assert.deepEqual(ab, ba, "commutative");
    assert.deepEqual(mergeDocs(ab, a), ab, "idempotent");
    assert.equal(ab.logins[L1]!.pin.value, "d");
    assert.equal(ab.logins[L1]!.label.value, "work");
    assert.equal(ab.logins[L1]!.holder.device, "d");
    assert.equal(ab.keeper.value, "k");
  });
});

describe("accounts, then logins", () => {
  test("the pool's order keeps an account's logins together, where its first falls, whatever order was saved", () => {
    const doc = emptyDoc();
    const add = (id: string, account: string | null, addedAt: number) => {
      doc.logins[id] = newPoolLogin({ addedAt, identity: account ? { accountUuid: account, email: `${account}@example.com` } : null, enabled: true, device: "k", free: true, now: 1 });
    };
    add(L1, "acct-one", 1);
    add(L2, "acct-two", 2);
    add(L3, "acct-one", 3);
    add("l-000000a4", null, 4);
    assert.deepEqual(poolOrder(doc), [L1, L3, L2, "l-000000a4"], "by age, grouped");
    doc.order = reg([L2, L1, "l-000000a4", L3], 5, "d");
    assert.deepEqual(poolOrder(doc), [L2, L1, L3, "l-000000a4"], "a saved order that splits acct-one is read grouped");
  });

  test("a device follows the document for the logins it has: a rename, Use and a move made elsewhere reach its registry", async () => {
    const { w, clock, k } = await pool(["k", "d", "e"], [[L1, "acct-one"], [L2, "acct-two"], [L3, "acct-one"]]);
    const d = w.dev("d");
    // d borrows twice: it holds acct-one's first login, then (after a want excluding it) another.
    want(d);
    await d.agent.tick();
    want(d, { excludeLogins: [L1] });
    await d.agent.tick();
    const held = readAccounts(d.agentDir).value.logins.filter((l) => l.device === "d").map((l) => l.id).sort();
    assert.equal(held.length, 2, `d holds two logins (${held.join(", ")})`);
    // Edits made on e, which holds nothing.
    const e = w.dev("e");
    clock.now += 1000;
    e.agent.setLabel(held[0]!, "Work laptop");
    e.agent.setEnabled(held[1]!, false);
    const order = poolOrder(e.agent.doc());
    e.agent.setOrder([...order].reverse());
    await w.syncAll();
    await d.agent.tick();
    const after = readAccounts(d.agentDir).value;
    assert.equal(after.logins.find((l) => l.id === held[0])!.label, "Work laptop");
    assert.equal(after.logins.find((l) => l.id === held[1])!.enabled, false);
    const wanted = poolOrder(d.agent.doc()).filter((id) => held.includes(id));
    assert.deepEqual(new ClaudeLogins({ agentDir: d.agentDir, env: { HOME: d.agentDir, CLAUDE_CONFIG_DIR: d.claudeDir } }).order().filter((id) => id !== "default"), wanted, "its spawns try them in the pool's order");
    // A rename cleared elsewhere clears it here too; nothing is written when nothing differs.
    clock.now += 1000;
    e.agent.setLabel(held[0]!, null);
    await w.syncAll();
    await d.agent.tick();
    assert.equal(readAccounts(d.agentDir).value.logins.find((l) => l.id === held[0])!.label, undefined);
    const file = join(d.agentDir, "claude-accounts.json");
    const before = readFileSync(file, "utf8");
    await d.agent.tick();
    assert.equal(readFileSync(file, "utf8"), before);
    void k;
  });
});

describe("migration from a phase-1 registry", () => {
  test("logins stay where they are, held by this device, which becomes the keeper; nothing is deleted", async () => {
    const clock = { now: 5_000 };
    const w = makeWorld(["desk", "vps"], clock);
    const desk = w.dev("desk");
    seedLogin(desk, L1, "acct-one", "local");
    seedLogin(desk, L2, "acct-two", "desk");
    const accounts = readAccounts(desk.agentDir).value;
    accounts.devices = { local: { order: [L2, L1, "default"] } };
    writeAccounts(desk.agentDir, accounts);
    const before = [readFileSync(credsPath(desk, L1), "utf8"), readFileSync(credsPath(desk, L2), "utf8")];
    desk.agent.migrate();
    const doc = desk.agent.doc();
    assert.equal(doc.keeper.value, "desk");
    assert.deepEqual(doc.order.value, [L2, L1]);
    for (const id of [L1, L2]) assert.deepEqual({ device: doc.logins[id]!.holder.device, free: doc.logins[id]!.holder.free }, { device: "desk", free: false });
    const after = readAccounts(desk.agentDir).value;
    assert.deepEqual(after.logins.map((l) => l.device), ["desk", "desk"], "`local` became the mesh id");
    assert.ok(after.devices.desk && !after.devices.local);
    assert.deepEqual([readFileSync(credsPath(desk, L1), "utf8"), readFileSync(credsPath(desk, L2), "utf8")], before, "credentials untouched");
    assert.deepEqual(usableOn(w, L1), ["desk"]);
    await w.syncAll();
    assert.equal(holder(w.dev("vps"), L1)?.device, "desk", "the other device learns the pool");
  });
});

describe("borrowing", () => {
  test("a device with no login borrows a free one; the keeper keeps no copy", async () => {
    const { w, k } = await pool();
    const d = w.dev("d");
    want(d);
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"]);
    assert.equal(existsSync(credsPath(k, L1)), false, "the keeper deleted its copy as plain files");
    assert.equal(readFileSync(credsPath(d, L1), "utf8"), credentialsOf(L1), "byte for byte");
    assert.deepEqual(JSON.parse(readFileSync(join(d.agentDir, "claude-accounts", L1, ".claude.json"), "utf8")).oauthAccount.emailAddress, "acct-one@example.com");
    assert.ok(!JSON.parse(readFileSync(join(d.agentDir, "claude-accounts", L1, ".claude.json"), "utf8")).projects, "only the login's own keys travel");
    assert.deepEqual({ device: holder(k, L1)!.device, free: holder(k, L1)!.free }, { device: "d", free: false });
    assert.deepEqual(readJournal(d.stateDir).ops, {});
    assert.deepEqual(readJournal(k.stateDir).ops, {});
  });

  test("exclusions: a limited account is skipped, and so is a login pinned to another device", async () => {
    const { w, k } = await pool(["k", "d", "e"], [[L1, "acct-one"], [L2, "acct-two"], [L3, "acct-one"]]);
    k.agent.setPin(L2, "e");
    const d = w.dev("d");
    want(d, { excludeAccounts: ["acct-one"] });
    await d.agent.tick();
    assert.deepEqual([usableOn(w, L1), usableOn(w, L2), usableOn(w, L3)], [[], [], []], "L1/L3 share the excluded account, L2 is pinned to e");
    const e = w.dev("e");
    await w.syncAll();
    await e.agent.tick();
    assert.deepEqual(usableOn(w, L2), ["e"], "the pinned device takes its login as soon as it is free");
  });

  test("a want naming one login (a pick in the composer) borrows that one, even while another is held; none when it isn't free", async () => {
    const { w } = await pool();
    const d = w.dev("d");
    const e = w.dev("e");
    const wants = (x: Device) => (existsSync(join(x.agentDir, "claude-pool", "wants")) ? readdirSync(join(x.agentDir, "claude-pool", "wants")) : []);
    want(d);
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"], "d holds the first free login");
    want(d, { only: L2 });
    await d.agent.tick();
    assert.deepEqual([usableOn(w, L1), usableOn(w, L2)], [["d"], ["d"]], "and borrows L2 by name while holding L1");
    assert.deepEqual(wants(d), [], "the want is answered");
    want(d, { only: L2 });
    await d.agent.tick();
    assert.deepEqual(wants(d), [], "L2 is here already: answered with no borrow");
    await w.syncAll();
    want(e, { only: L1 });
    await e.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"], "L1 is held by d: the keeper lends it to nobody else");
    assert.deepEqual(readAccounts(e.agentDir).value.logins.filter((l) => l.device === "e"), [], "e got no other login instead");
    assert.deepEqual(wants(e), [], "the want is answered: nothing to borrow");
  });

  for (const step of ["lend-offered", "borrow-staged", "lend-committing", "lend-deleting", "borrow-activating"]) {
    test(`a crash at ${step}: never two holders, never lost, and it settles`, async () => {
      const { w, clock, k } = await pool();
      const d = w.dev("d");
      const crashed = step.startsWith("lend") ? k : d;
      crashed.crashAt = step;
      want(d);
      await d.agent.tick().catch(() => {});
      assert.ok(w.crashed.has(step), `the crash at ${step} happened`);
      invariant(w, L1, `after the crash at ${step}`);
      w.restart(crashed.id);
      invariant(w, L1, `after ${crashed.id} restarted`);
      // Time passes (offers expire), both sides tick and sync until the journal is empty.
      for (let i = 0; i < 4; i++) {
        clock.now += 3 * MIN;
        await w.tickAll();
        invariant(w, L1, `round ${i}`);
        await w.syncAll();
        invariant(w, L1, `round ${i}, synced`);
      }
      want(d);
      await w.tickAll(2);
      await w.syncAll();
      invariant(w, L1, "settled");
      assert.deepEqual(readJournal(d.stateDir).ops, {}, "the borrower's journal is empty");
      assert.deepEqual(readJournal(k.stateDir).ops, {}, "the keeper's journal is empty");
      const on = usableOn(w, L1);
      const h = holder(k, L1)!;
      if (on.length) assert.deepEqual([on[0], h.device, h.free], [h.device, h.device, false], "the document names the one device that runs it");
      else assert.deepEqual([h.device, h.free, existsSync(credsPath(k, L1))], ["k", true, true], "or it is free at the keeper");
      assert.equal(copies(w, L1), 1, "exactly one copy remains");
    });
  }
});

describe("returning", () => {
  async function borrowed(procs: ProcView = {}) {
    const p = await pool(undefined, undefined, undefined, procs);
    const d = p.w.dev("d");
    want(d);
    await d.agent.tick();
    assert.deepEqual(usableOn(p.w, L1), ["d"]);
    return { ...p, d };
  }

  test("a limit returns the login with its standing; the keeper lends another account next", async () => {
    const { w, k, d, clock } = await borrowed();
    // What accounts.ts failoverAsync does on a limit: the state file, and the leaving mark.
    writeFileSync(join(d.agentDir, "claude-accounts-state.json"), JSON.stringify({ version: 1, logins: { [L1]: { kind: "limit", at: clock.now, until: clock.now + 60 * MIN, window: "five_hour" } } }));
    markLeaving(d.agentDir, L1, "limit", clock.now);
    assert.deepEqual(usableOn(w, L1), [], "leaving: nothing picks it");
    want(d, { excludeAccounts: ["acct-one"], excludeLogins: [L1] });
    await d.agent.tick();
    assert.equal(existsSync(credsPath(d, L1)), false, "d deleted its copy after the keeper stored it");
    assert.equal(readFileSync(credsPath(k, L1), "utf8"), credentialsOf(L1));
    assert.deepEqual({ device: holder(k, L1)!.device, free: holder(k, L1)!.free }, { device: "k", free: true });
    assert.equal(k.agent.doc().logins[L1]!.standing.value?.kind, "limit");
    assert.deepEqual(usableOn(w, L2), ["d"], "and borrowed the next free login, of another account");
    // Until the reset, nobody gets L1.
    const e = w.dev("e");
    want(e);
    await w.syncAll();
    await e.agent.tick();
    assert.deepEqual(usableOn(w, L1), [], "a limited login is not lent before its reset");
    clock.now += 61 * MIN;
    want(e);
    await e.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["e"]);
  });

  for (const step of ["return-sending", "return-stored", "return-deleting"]) {
    test(`a crash at ${step}: never two holders, never lost, and it settles`, async () => {
      const { w, k, d, clock } = await borrowed();
      const crashed = step === "return-stored" ? k : d;
      crashed.crashAt = step;
      markLeaving(d.agentDir, L1, "user", clock.now);
      await d.agent.tick().catch(() => {});
      assert.ok(w.crashed.has(step), `the crash at ${step} happened`);
      invariant(w, L1, `after the crash at ${step}`);
      w.restart(crashed.id);
      for (let i = 0; i < 4; i++) {
        clock.now += MIN;
        await w.tickAll();
        invariant(w, L1, `round ${i}`);
        await w.syncAll();
        invariant(w, L1, `round ${i}, synced`);
      }
      assert.deepEqual(readJournal(d.stateDir).ops, {});
      assert.equal(existsSync(credsPath(d, L1)), false);
      assert.equal(copies(w, L1), 1);
      assert.deepEqual({ device: holder(k, L1)!.device, free: holder(k, L1)!.free }, { device: "k", free: true });
    });
  }

  test("a login is not handed over while a process runs on it; at the cut its claude is stopped (the process faked)", async () => {
    // The claude child is a pid no process has: whether it lives and runs claude on L1 is this
    // test's say. With a real process named claude: agent.integration.test.ts.
    const CLAUDE = 2 ** 30;
    let running = true;
    const { w, d, k, clock } = await borrowed({ pidAlive: (pid) => pid === process.pid || (pid === CLAUDE && running), runsOn: (pid) => pid === CLAUDE && running });
    const leases = join(d.agentDir, "claude-accounts", L1, ".sova-leases");
    mkdirSync(leases, { recursive: true });
    const lease = () => writeFileSync(join(leases, `${process.pid}.json`), JSON.stringify({ v: 1, owner: process.pid, users: 1, busy: 1, children: [CLAUDE], lastActiveAt: clock.now, at: clock.now }));
    lease();
    k.agent.askReturn(L1);
    await w.syncAll();
    await d.agent.tick();
    assert.equal(readLeaving(d.agentDir, L1)?.reason, "user");
    assert.ok(existsSync(credsPath(d, L1)), "still here: a process runs on it");
    assert.deepEqual(usableOn(w, L1), [], "but no new process may take it");
    clock.now += 16 * MIN;
    lease();
    await d.agent.tick();
    assert.deepEqual(w.killed, [CLAUDE], "the cut stops the claude process still on it");
    running = false;
    rmSync(leases, { recursive: true });
    await d.agent.tick();
    assert.equal(existsSync(credsPath(d, L1)), false, "then it goes");
    assert.equal(holder(k, L1)!.free, true);
  });

  test("a stale lease (its owner gone, its child pid reused by another process) holds nothing and nothing is stopped (the pids faked)", async () => {
    // The owner is a pid no process has, and this test's own pid runs no claude: as the real checks
    // find them (agent.integration.test.ts).
    const { w, d, k, clock } = await borrowed({ pidAlive: (pid) => pid === process.pid, runsOn: () => false });
    const leases = join(d.agentDir, "claude-accounts", L1, ".sova-leases");
    mkdirSync(leases, { recursive: true });
    // A dead owner whose recorded child pid now belongs to an unrelated live process (this test's),
    // and a live pid as owner that stopped rewriting its lease long ago (a reused owner pid).
    const dead = 2 ** 30;
    writeFileSync(join(leases, `${dead}.json`), JSON.stringify({ v: 1, owner: dead, users: 1, busy: 1, children: [process.pid, process.pid], lastActiveAt: clock.now, at: clock.now }));
    writeFileSync(join(leases, `${process.pid}.json`), JSON.stringify({ v: 1, owner: process.pid, users: 1, busy: 1, children: [], lastActiveAt: clock.now - 5 * MIN, at: clock.now - 5 * MIN }));
    k.agent.askReturn(L1);
    await w.syncAll();
    await d.agent.tick();
    await d.agent.tick();
    assert.deepEqual(w.killed, [], "no pid from a stale lease is signalled");
    assert.equal(existsSync(credsPath(d, L1)), false, "the login went back without waiting for a cut");
    assert.equal(holder(k, L1)!.free, true);
  });

  test("the holder publishes its usage reading (numbers only) for every device's row", async () => {
    const { w, d, k } = await borrowed();
    mkdirSync(join(d.agentDir, "cache"), { recursive: true });
    writeFileSync(join(d.agentDir, "cache", "usage-status.json"), JSON.stringify({ claudeAccounts: { [L1]: { data: { state: "ok", fiveHour: { pct: 41.6, resetsAt: "2030-01-01T00:00:00.000Z" }, sevenDay: { pct: 18 } }, nextFetchAt: 0 } } }));
    await d.agent.tick();
    await w.syncAll();
    assert.deepEqual(k.agent.view().logins.find((l) => l.id === L1)!.usage, { fiveHour: 42, fiveHourResetsAt: Date.parse("2030-01-01T00:00:00.000Z"), sevenDay: 18, at: k.agent.doc().logins[L1]!.usage.at });
  });

  test("idle for 30 minutes goes back; a login pinned to its holder never does", async () => {
    const { w, d, k, clock } = await borrowed();
    clock.now += 29 * MIN;
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"], "29 minutes: kept");
    clock.now += 2 * MIN;
    await d.agent.tick();
    await d.agent.tick();
    assert.equal(holder(k, L1)!.free, true, "31 minutes idle: returned");
    // Pinned to d: d takes it back at once, and keeps it however idle.
    k.agent.setPin(L1, "d");
    await w.syncAll();
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"]);
    clock.now += 120 * MIN;
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"], "pinned: never returned for idleness");
  });

  test("a child's exit does not reset idleness: the last activity seen on a login is remembered", async () => {
    const { w, d, k, clock } = await borrowed();
    const leases = join(d.agentDir, "claude-accounts", L1, ".sova-leases");
    mkdirSync(leases, { recursive: true });
    clock.now += 20 * MIN;
    writeFileSync(join(leases, `${process.pid}.json`), JSON.stringify({ v: 1, owner: process.pid, users: 1, busy: 0, children: [], lastActiveAt: clock.now, at: clock.now }));
    await d.agent.tick();
    // The child is reaped: its lease goes, and with it the only record of the turn at +20 min.
    rmSync(leases, { recursive: true });
    clock.now += 11 * MIN;
    await d.agent.tick();
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"], "31 minutes after the borrow but 11 after its last use: kept");
    clock.now += 20 * MIN;
    await d.agent.tick();
    await d.agent.tick();
    assert.equal(holder(k, L1)!.free, true, "31 minutes after its last use: returned");
  });

  test("a login a chat here picked by hand is never returned for idleness; Return still moves it", async () => {
    const { w, d, k, clock } = await borrowed();
    want(d, { excludeLogins: [L1] });
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L2), ["d"]);
    writeLoginPick(d.agentDir, L2, "chat-picked", clock.now);
    clock.now += 61 * MIN;
    await d.agent.tick();
    await d.agent.tick();
    assert.equal(holder(k, L1)!.free, true, "L1, unpicked, went back");
    assert.deepEqual(usableOn(w, L2), ["d"], "L2, picked, stays past twice the idle time");
    clearPicksOf(d.agentDir, "another-chat");
    assert.equal(readLoginPicks(d.agentDir, L2).length, 1, "another chat's archive leaves the pick");
    k.agent.askReturn(L2);
    await w.syncAll();
    await d.agent.tick();
    await d.agent.tick();
    assert.equal(existsSync(credsPath(d, L2)), false, "the user's Return moves it all the same");
    assert.equal(holder(k, L2)!.free, true);
  });

  test("archiving or deleting the chat ends its pick: the login goes back once idle", async () => {
    const { w, d, k, clock } = await borrowed();
    writeLoginPick(d.agentDir, L1, "chat-picked", clock.now);
    clock.now += 61 * MIN;
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"]);
    clearPicksOf(d.agentDir, "chat-picked");
    assert.deepEqual(readLoginPicks(d.agentDir, L1), []);
    await d.agent.tick();
    await d.agent.tick();
    assert.equal(holder(k, L1)!.free, true);
  });

  test("pinned to another device: the holder returns it and that device takes it", async () => {
    const { w, d, k } = await borrowed();
    k.agent.setPin(L1, "e");
    await w.syncAll();
    await d.agent.tick();
    await d.agent.tick();
    assert.equal(existsSync(credsPath(d, L1)), false);
    await w.syncAll();
    await w.dev("e").agent.tick();
    assert.deepEqual(usableOn(w, L1), ["e"]);
  });
});

describe("offline devices", () => {
  test("keeper offline: no borrow, a holder keeps working, and its return waits until the keeper is back", async () => {
    const { w, k, clock } = await pool();
    const d = w.dev("d");
    const e = w.dev("e");
    want(d);
    await d.agent.tick();
    k.offline = true;
    want(e);
    await e.agent.tick();
    assert.deepEqual(usableOn(w, L2), [], "borrowing stops while the keeper is offline");
    assert.deepEqual(usableOn(w, L1), ["d"], "the holder keeps working");
    markLeaving(d.agentDir, L1, "user", clock.now);
    await d.agent.tick();
    assert.ok(existsSync(credsPath(d, L1)), "the return waits, the login unused");
    assert.deepEqual(usableOn(w, L1), []);
    k.offline = false;
    await d.agent.tick();
    assert.equal(existsSync(credsPath(d, L1)), false);
    assert.equal(holder(k, L1)!.free, true);
  });

  test("holder offline: the login is stuck there; signed in again elsewhere, the old copy is deleted when it is back", async () => {
    const { w, k } = await pool();
    const d = w.dev("d");
    want(d);
    await d.agent.tick();
    await w.syncAll();
    d.offline = true;
    const view = k.agent.view();
    assert.deepEqual(view.logins.find((l) => l.id === L1)!.holder, { device: "d", label: "D", free: false, stuck: true, since: view.logins.find((l) => l.id === L1)!.holder.since });
    await k.agent.tick();
    assert.equal(holder(k, L1)!.device, "d", "the keeper never reclaims it on its own");
    // The user signs L1 in again on e (a new refresh chain): e holds it now.
    const e = w.dev("e");
    seedLogin(e, L1, "acct-one", "e", "resigned");
    e.agent.addedHere(L1, { identity: { accountUuid: "acct-one" }, addedAt: 1 });
    await w.syncAll();
    d.offline = false;
    await w.syncAll();
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["e"], "d's old copy is never used again once d sees the newer holder");
    await d.agent.tick();
    assert.equal(existsSync(credsPath(d, L1)), false, "and d deletes it (no logout)");
    assert.equal(readFileSync(credsPath(e, L1), "utf8"), credentialsOf("resigned"));
  });
});

describe("accounts.ts in the pool", () => {
  test("acquire borrows when nothing but default is usable; failoverAsync returns the login and borrows the next", async () => {
    const { w, k, clock } = await pool();
    const d = w.dev("d");
    const env = { HOME: d.agentDir, CLAUDE_CONFIG_DIR: d.claudeDir } as NodeJS.ProcessEnv;
    const logins = new ClaudeLogins({ agentDir: d.agentDir, env, wantPollMs: 20, wantWaitMs: 5_000, now: () => clock.now });
    // The agent heartbeat (this process) and a ticking agent.
    await d.agent.tick();
    // Every tick the interval starts, chained: a tick started while one runs is a no-op that ends at once, so the
    // newest call alone may not be the tick still running.
    let inflight = Promise.resolve();
    const ticking = setInterval(() => (inflight = Promise.all([inflight, d.agent.tick()]).then(() => {})), 30);
    try {
      const first = await logins.acquire();
      assert.equal(first.id, L1);
      assert.equal(first.env.CLAUDE_CONFIG_DIR, join(d.agentDir, "claude-accounts", L1));
      const next = await logins.failoverAsync(first, { kind: "limit", resetsAt: clock.now + 60 * MIN, window: "five_hour" });
      assert.equal(next?.id, L2, "the next login of another account, borrowed");
      // A tick already running makes another a no-op: stop the ticking, let every one it started end, then tick.
      clearInterval(ticking);
      await inflight;
      await d.agent.tick();
      assert.equal(existsSync(credsPath(d, L1)), false, "the limited login went back");
      assert.equal(holder(k, L1)?.device, "k");
    } finally {
      clearInterval(ticking);
    }
  });

  test("with the mesh off every login here is used, kept ones included (phase 1)", () => {
    const clock = { now: 1 };
    const w = makeWorld(["solo"], clock);
    const s = w.dev("solo");
    seedLogin(s, L1, "acct-one", null);
    rmSync(join(s.agentDir, "sova", "peers.json"));
    const logins = new ClaudeLogins({ agentDir: s.agentDir, env: { HOME: s.agentDir, CLAUDE_CONFIG_DIR: s.claudeDir } });
    assert.deepEqual(logins.order(), [L1, "default"]);
  });
});

void ({} as ClaudeAccountsFile);

describe("processes without a lease (started before this version, or by hand)", () => {

  test("a login with such a process is never lent, never returned for idleness, and at the cut it is stopped", async () => {
    let pids: number[] = [];
    const scan = (agentDir: () => string) => () => new Map(pids.length ? [[join(agentDir(), "claude-accounts", L1), pids]] : []);
    let keeperDir = "";
    const { w, k, clock } = await pool(["k", "d"], [[L1, "acct-one"]], () => scan(() => keeperDir)());
    keeperDir = k.agentDir;
    pids = [process.pid]; // alive: a claude on the keeper's kept copy, started by hand
    const d = w.dev("d");
    want(d);
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), [], "not lent while a claude runs on the keeper's copy");
    pids = [];
    want(d);
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"]);
    // On the holder now: a process without a lease keeps it from idling out.
    keeperDir = d.agentDir;
    pids = [process.pid];
    clock.now += 60 * MIN;
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"], "not returned for idleness while it runs");
    markLeaving(d.agentDir, L1, "user", clock.now);
    await d.agent.tick();
    assert.ok(existsSync(credsPath(d, L1)), "draining");
    clock.now += 16 * MIN;
    await d.agent.tick();
    assert.ok(w.killed.includes(process.pid), "the cut stops it");
    pids = [];
    await d.agent.tick();
    assert.equal(existsSync(credsPath(d, L1)), false, "then the login goes back");
  });
  test("with no chats running, a claude found by the /proc scan holds its login; ticks reuse the scan for a minute", async () => {
    let scans = 0;
    let keeperDir = "";
    const scan = () => { scans++; return new Map(keeperDir ? [[join(keeperDir, "claude-accounts", L1), [process.pid]]] : []); };
    const { w, k, clock } = await pool(["k", "d"], [[L1, "acct-one"]], scan, { procScanMs: 60_000 });
    keeperDir = k.agentDir;
    const d = w.dev("d");
    clock.now += 61_000;
    want(d);
    await d.agent.tick();
    await k.agent.tick();
    assert.deepEqual(usableOn(w, L1), [], "held by the hand-started claude: not lent");
    const before = scans;
    clock.now += 5_000;
    await k.agent.tick();
    await k.agent.tick();
    assert.equal(scans, before, "ticks within the minute reuse the scan");
  });
});

describe("the keeper, removal, and a device that holds no subscription login", () => {
  test("the keeper never returns a login it holds for idleness", async () => {
    const { w, k, clock } = await pool();
    want(k);
    await k.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["k"], "the keeper took L1 for itself");
    clock.now += 120 * MIN;
    await k.agent.tick();
    await k.agent.tick();
    assert.deepEqual({ device: holder(k, L1)!.device, free: holder(k, L1)!.free }, { device: "k", free: false });
    assert.equal(readAccounts(k.agentDir).value.logins.find((l) => l.id === L1)!.device, "k");
    assert.equal(readLeaving(k.agentDir, L1), undefined);
    assert.deepEqual(usableOn(w, L1), ["k"]);
  });

  test("nothing free: a peer's borrow gets an idle login the keeper holds, never a picked one, and only on a borrow", async () => {
    const { w, k, clock } = await pool();
    const d = w.dev("d");
    const e = w.dev("e");
    want(k);
    await k.agent.tick();
    want(k, { excludeLogins: [L1] });
    await k.agent.tick();
    assert.deepEqual([usableOn(w, L1), usableOn(w, L2)], [["k"], ["k"]], "the keeper holds both");
    writeLoginPick(k.agentDir, L2, "chat-on-k", clock.now);
    await w.syncAll();
    want(d);
    await d.agent.tick();
    assert.deepEqual([usableOn(w, L1), usableOn(w, L2)], [["k"], ["k"]], "used moments ago: not lent");
    clock.now += 60 * MIN;
    await w.tickAll(2);
    assert.deepEqual([usableOn(w, L1), usableOn(w, L2)], [["k"], ["k"]], "no borrow: nothing moves");
    // L1 has an idle chat child at the keeper; it lets go once the login is marked leaving.
    const leases = join(k.agentDir, "claude-accounts", L1, ".sova-leases");
    mkdirSync(leases, { recursive: true });
    writeFileSync(join(leases, `${process.pid}.json`), JSON.stringify({ v: 1, owner: process.pid, users: 1, busy: 0, children: [], lastActiveAt: clock.now - 45 * MIN, at: clock.now }));
    // The child lets go once it sees the login marked leaving (the lend waits up to 8 s for that).
    let markedFirst = false;
    const release = setInterval(() => {
      if (readLeaving(k.agentDir, L1)?.reason !== "idle") return;
      markedFirst = true;
      rmSync(leases, { recursive: true, force: true });
      clearInterval(release);
    }, 10);
    want(d);
    await d.agent.tick();
    clearInterval(release);
    assert.ok(markedFirst, "its idle children were asked to let go first");
    assert.deepEqual(usableOn(w, L1), ["d"], "d borrowed L1, the keeper's idle login");
    assert.equal(existsSync(credsPath(k, L1)), false);
    await w.syncAll();
    want(e);
    await e.agent.tick();
    assert.deepEqual(usableOn(w, L2), ["k"], "L2, picked by a chat on the keeper, is never lent");
    assert.deepEqual(readAccounts(e.agentDir).value.logins.filter((l) => l.device === "e"), []);
  });

  test("a new keeper: the old one hands every free login over; borrowing then goes to the new one", async () => {
    const { w, k, clock } = await pool();
    const d = w.dev("d");
    clock.now += 1_000; // a later edit than the pool's first keeper
    k.agent.setKeeper("d");
    await w.syncAll();
    await k.agent.tick();
    await k.agent.tick();
    for (const id of [L1, L2]) {
      assert.equal(existsSync(credsPath(k, id)), false, `${id} left the old keeper`);
      assert.ok(existsSync(credsPath(d, id)), `${id} is kept by the new one`);
      assert.deepEqual({ device: holder(d, id)!.device, free: holder(d, id)!.free }, { device: "d", free: true });
      assert.deepEqual(usableOn(w, id), [], "kept, not used");
    }
    const e = w.dev("e");
    await w.syncAll();
    want(e);
    await e.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["e"], "e borrows from the new keeper");
  });

  test("Remove on any device: the holder drains and deletes its copy (plain files); the login leaves the pool", async () => {
    const { w, k } = await pool();
    const d = w.dev("d");
    want(d);
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"]);
    w.dev("e").agent.remove(L1);
    await w.syncAll();
    await d.agent.tick();
    await d.agent.tick();
    assert.equal(copies(w, L1), 0, "gone everywhere");
    assert.ok(!k.agent.view().logins.some((l) => l.id === L1), "and out of the list");
  });

  test("an API-keys-only device never borrows, and the keeper never takes a return there", async () => {
    const clock = { now: 1_000_000 };
    const w = makeWorld(["k", "d"], clock, () => new Map(), ["d"]);
    const k = w.dev("k");
    seedLogin(k, L1, "acct-one", null);
    k.agent.migrate();
    await w.syncAll();
    const d = w.dev("d");
    want(d);
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), []);
    assert.equal(d.agent.view().apiKeysOnly, true);
  });
});

describe("what Accounts shows of a login's standing (§app.claude-logins/accounts-tab; Linux: the sign-in is a file)", () => {
  const stateFile = (d: Device) => join(d.agentDir, "claude-accounts-state.json");
  const writeState = (d: Device, logins: Record<string, unknown>) => writeFileSync(stateFile(d), JSON.stringify({ version: 1, logins }));

  test("a login held here shows this device's own mark, reason included; one kept free here or held elsewhere shows the pool's", async () => {
    // d holds L1, the keeper k keeps L2 free, e holds L3; three accounts, so no limit is shared.
    const { w, k, clock } = await pool(["k", "d", "e"], [[L1, "acct-one"], [L2, "acct-two"], [L3, "acct-three"]]);
    const d = w.dev("d");
    const e = w.dev("e");
    want(d);
    await d.agent.tick();
    want(e, { excludeLogins: [L1, L2] });
    await e.agent.tick();
    await w.syncAll();
    assert.deepEqual([holder(d, L1), holder(d, L2), holder(d, L3)].map((h) => h && { device: h.device, free: h.free }), [{ device: "d", free: false }, { device: "k", free: true }, { device: "e", free: false }]);
    const until = clock.now + 60 * MIN;
    const marks = {
      auth: (dev: Device, id: string) => ({ kind: "auth", at: clock.now, message: "OAuth token has expired", ...(existsSync(credsPath(dev, id)) ? { credentialsMtime: statSync(credsPath(dev, id)).mtimeMs } : {}) }),
      limit: () => ({ kind: "limit", at: clock.now, until, window: "five_hour" }),
      none: () => undefined,
    };
    const places = { "held here": { viewer: d, id: L1 }, "kept free here": { viewer: k, id: L2 }, "held elsewhere": { viewer: d, id: L3 } };
    const expected: Record<keyof typeof places, Record<keyof typeof marks, unknown>> = {
      "held here": { auth: { state: "auth", message: "OAuth token has expired" }, limit: { state: "limited", until, window: "five_hour" }, none: { state: "ready" } },
      // This device's own record is read only for a login it holds; otherwise the pool's standing, which knows nothing here.
      "kept free here": { auth: { state: "ready" }, limit: { state: "ready" }, none: { state: "ready" } },
      "held elsewhere": { auth: { state: "ready" }, limit: { state: "ready" }, none: { state: "ready" } },
    };
    for (const [place, { viewer, id }] of Object.entries(places) as Array<[keyof typeof places, (typeof places)[keyof typeof places]]>) {
      for (const [mark, make] of Object.entries(marks) as Array<[keyof typeof marks, (dev: Device, id: string) => unknown]>) {
        const s = make(viewer, id);
        writeState(viewer, s ? { [id]: s } : {});
        assert.deepEqual(viewer.agent.view().logins.find((l) => l.id === id)!.standing, expected[place][mark], `${mark} mark, ${place}`);
      }
    }
    // Signed in again here: the file rewritten after the mark ends it, though the mark is still recorded.
    writeState(d, { [L1]: marks.auth(d, L1) });
    const later = new Date(statSync(credsPath(d, L1)).mtimeMs + 60_000);
    utimesSync(credsPath(d, L1), later, later);
    assert.deepEqual(d.agent.view().logins.find((l) => l.id === L1)!.standing, { state: "ready" });
  });

  test("held here and ready here, it still shows a limit its account hit on another device", async () => {
    // L1 and L3 share acct-one: d holds L1; e borrows L3, hits the limit, and L3 goes back to the keeper with it.
    const { w, k, clock } = await pool(["k", "d", "e"], [[L1, "acct-one"], [L2, "acct-two"], [L3, "acct-one"]]);
    const d = w.dev("d");
    const e = w.dev("e");
    want(d);
    await d.agent.tick();
    want(e, { excludeLogins: [L1, L2] });
    await e.agent.tick();
    assert.equal(holder(e, L3)?.device, "e");
    const until = clock.now + 60 * MIN;
    writeState(e, { [L3]: { kind: "limit", at: clock.now, until, window: "five_hour" } });
    markLeaving(e.agentDir, L3, "limit", clock.now);
    await e.agent.tick();
    await w.syncAll();
    assert.deepEqual({ device: holder(k, L3)!.device, free: holder(k, L3)!.free, standing: k.agent.doc().logins[L3]!.standing.value?.kind }, { device: "k", free: true, standing: "limit" });
    assert.equal(existsSync(stateFile(d)), false, "d recorded nothing: the limit was hit elsewhere");
    assert.equal(holder(d, L1)?.device, "d");
    assert.deepEqual(d.agent.view().logins.find((l) => l.id === L1)!.standing, { state: "limited", until, window: "five_hour" });
    // Its own sign-in mark comes first: signing in again is what it needs, whatever the account's limit.
    writeState(d, { [L1]: { kind: "auth", at: clock.now, credentialsMtime: statSync(credsPath(d, L1)).mtimeMs } });
    assert.deepEqual(d.agent.view().logins.find((l) => l.id === L1)!.standing, { state: "auth" });
    rmSync(stateFile(d));
    clock.now = until + 1;
    assert.deepEqual(d.agent.view().logins.find((l) => l.id === L1)!.standing, { state: "ready" }, "until its reset");
  });
});

describe("a Mac's keychain-only login (§app.claude-logins/macos-keychain)", () => {
  /** The item text Claude Code keeps on a Mac: the file's shape plus fields only the keychain has (sent verbatim). */
  const itemText = (tag: string) => JSON.stringify({ claudeAiOauth: { accessToken: `fake-access-token-${tag}`, refreshToken: `fake-refresh-token-${tag}`, expiresAt: 4102444800000, refreshTokenExpiresAt: 4102444900000, scopes: ["user:inference"], subscriptionType: "max", loginEnded: false } });

  /**
   * Keeper `k` (or `m` itself with `macKeeper`); Mac `m` holds L3 and L2, whose sign-ins are only
   * keychain items (their directories have no file). `fail` makes the next secret reads or deletes fail.
   */
  async function macWorld(platform: NodeJS.Platform = "darwin", opts: { macKeeper?: boolean; ids?: string[] } = {}) {
    resetKeychainMtimes();
    const clock = { now: 1_000_000 };
    const items = new Map<string, string>();
    const queries: string[][] = [];
    const item = { mdat: "20261004130350Z" };
    const fail = { read: [] as KeychainExecError[], delete: 0, rewriteAfterRead: false, query: false };
    /** Per delete: whether the keeper already had the login's file then. */
    const deletes: Array<{ service: string; keeperHad: boolean }> = [];
    const execSync = (_file: string, args: string[]) => {
      queries.push(args);
      if (args.includes("-w")) throw new Error("secrets are read with the async exec");
      if (fail.query) throw new KeychainExecError(undefined, true);
      if (!items.has(args[2]!)) throw new KeychainExecError(44);
      return `    "mdat"<timedate>=0x00  "${item.mdat}\\000"\n`;
    };
    let keeperDev: Device | undefined;
    let pendingId: string | undefined;
    const exec = async (_file: string, args: string[]) => {
      queries.push(args);
      const service = args[2]!;
      if (args[0] === "find-generic-password" && args.includes("-w")) {
        const f = fail.read.shift();
        if (f) throw f;
        if (!items.has(service)) throw new KeychainExecError(44);
        if (fail.rewriteAfterRead) item.mdat = "20261004150000Z"; // Claude Code refreshed it just after
        return `${items.get(service)}\n`;
      }
      if (args[0] === "delete-generic-password") {
        if (fail.delete > 0) { fail.delete--; throw new KeychainExecError(1); }
        if (!items.has(service)) throw new KeychainExecError(44);
        deletes.push({ service, keeperHad: !!keeperDev && !!pendingId && [...w.devices.values()].some((d) => d !== m && existsSync(credsPath(d, pendingId!))) });
        items.delete(service);
        return "";
      }
      throw new Error(`unexpected security ${args[0]}`);
    };
    const ids = opts.ids ?? ["k", "m"];
    const w = makeWorld(ids, clock, undefined, [], { m: { platform, env: { USER: "someone" }, home: "/fixture/home", userHome: "/fixture/home", execSync, exec } });
    const k = w.dev("k");
    const m = w.dev("m");
    keeperDev = opts.macKeeper ? m : k;
    const service = (id: string) => keychainService(join(m.agentDir, "claude-accounts", id));
    for (const [id, account] of [[L3, "acct-mac"], [L2, "acct-mac"]] as const) {
      seedLogin(m, id, account, "m");
      rmSync(credsPath(m, id));
      items.set(service(id), itemText(id));
    }
    k.agent.migrate();
    m.agent.migrate();
    clock.now += 1; // after migrate's own pick, so this choice wins everywhere
    (opts.macKeeper ? m : k).agent.setKeeper(opts.macKeeper ? "m" : "k");
    await w.syncAll();
    const stays = (id = L3) => {
      assert.ok(existsSync(join(m.agentDir, "claude-accounts", id)), "its directory is never deleted");
      assert.equal(readAccounts(m.agentDir).value.logins.find((l) => l.id === id)?.device, "m", "held by the Mac in its registry");
      assert.deepEqual({ device: holder(m, id)!.device, free: holder(m, id)!.free }, { device: "m", free: false });
      assert.ok(!readLeaving(m.agentDir, id), "not leaving: spawns here still pick it");
      assert.deepEqual(readJournal(m.stateDir).ops, {});
      assert.ok(items.has(service(id)), "its item is kept");
    };
    const secretReads = () => queries.filter((q) => q.includes("-w")).length;
    const expectMove = (id: string) => { pendingId = id; };
    return { w, k, m, clock, queries, stays, item, items, service, fail, deletes, secretReads, expectMove };
  }

  test("it never goes back by itself: not when idle, limited, at a new keeper, or mid-move for such a reason; its secret is never read for that", async () => {
    const { w, k, m, clock, stays, secretReads } = await macWorld();
    clock.now += 31 * MIN;
    await m.agent.tick();
    await m.agent.tick();
    stays();
    markLeaving(m.agentDir, L3, "limit", clock.now);
    await m.agent.tick();
    stays();
    m.agent.leave(L3, "return", "idle"); // a move already under way (an older version, a crash) is called off
    await m.agent.tick();
    stays();
    updateAccountsFor(m.agentDir, L3, null); // kept free here while the keeper is elsewhere: taken back
    await m.agent.tick();
    stays();
    assert.equal(secretReads(), 0);
    const row = m.agent.view().logins.find((l) => l.id === L3)!;
    assert.equal(row.staysHere, true);
    await w.syncAll();
    assert.equal(k.agent.view().logins.find((l) => l.id === L3)?.staysHere, undefined, "only the Mac knows");
  });

  test("Return moves it: the item is read once, sent verbatim as the credentials file, deleted only after the keeper stored it; the Mac keeps its other login", async () => {
    const { w, k, m, stays, items, service, deletes, secretReads, expectMove } = await macWorld();
    expectMove(L3);
    assert.ok(k.agent.askReturn(L3));
    await w.syncAll();
    assert.equal(m.agent.view().logins.find((l) => l.id === L3)!.returnAsked, true, "the Mac shows it as asked, beside staysHere");
    await m.agent.tick();
    assert.equal(readFileSync(credsPath(k, L3), "utf8"), itemText(L3), "the keeper's file is the item's text, byte for byte");
    assert.deepEqual({ device: holder(k, L3)!.device, free: holder(k, L3)!.free }, { device: "k", free: true });
    assert.equal(secretReads(), 1);
    assert.deepEqual(deletes, [{ service: service(L3), keeperHad: true }], "deleted once, after the keeper had its copy");
    assert.ok(!items.has(service(L3)));
    assert.ok(!existsSync(join(m.agentDir, "claude-accounts", L3)), "its directory goes too");
    assert.equal(readAccounts(m.agentDir).value.logins.some((l) => l.id === L3), false);
    stays(L2);
  });

  test("a pin to another device moves it there", async () => {
    const { w, k, m, expectMove, items, service } = await macWorld();
    expectMove(L3);
    k.agent.setPin(L3, "k");
    await w.syncAll();
    await m.agent.tick();
    await w.syncAll();
    await k.agent.tick();
    assert.deepEqual({ device: holder(k, L3)!.device, free: holder(k, L3)!.free }, { device: "k", free: false }, "the keeper took it for itself");
    assert.equal(readFileSync(credsPath(k, L3), "utf8"), itemText(L3));
    assert.ok(!items.has(service(L3)));
  });

  test("a locked keychain: it stays, every device is told why for this hold only, the same request is not retried; a new Return is", async () => {
    const { w, k, m, clock, stays, fail, secretReads, expectMove } = await macWorld();
    fail.read.push(new KeychainExecError(36));
    k.agent.askReturn(L3);
    await w.syncAll();
    await m.agent.tick();
    stays();
    await w.syncAll();
    const row = k.agent.view().logins.find((l) => l.id === L3)!;
    assert.equal(row.cantHandOver?.reason, "keychain-locked");
    assert.equal(row.returnAsked, undefined, "the request it answered is spent: Return is offered again");
    assert.equal(JSON.stringify(k.agent.doc()).includes("fake-"), false, "no secret in the document");
    clock.now += MIN;
    await m.agent.tick();
    await m.agent.tick();
    assert.equal(secretReads(), 1, "not read again for the same request");
    stays();
    fail.read.push(new KeychainExecError(undefined, true));
    k.agent.askReturn(L3);
    await w.syncAll();
    await m.agent.tick();
    await w.syncAll();
    assert.equal(k.agent.view().logins.find((l) => l.id === L3)!.cantHandOver?.reason, "keychain-timeout");
    clock.now += MIN;
    expectMove(L3);
    k.agent.askReturn(L3);
    await w.syncAll();
    await m.agent.tick();
    await w.syncAll();
    assert.equal(holder(k, L3)!.device, "k");
    assert.equal(k.agent.view().logins.find((l) => l.id === L3)!.cantHandOver, undefined, "the report was for the old hold");
  });

  test("the delete fails after the keeper stored it: never used on the Mac again, and tried again until the item is gone", async () => {
    const { w, k, m, items, service, fail, expectMove } = await macWorld();
    expectMove(L3);
    fail.delete = 2;
    k.agent.askReturn(L3);
    await w.syncAll();
    await m.agent.tick();
    assert.equal(holder(k, L3)!.device, "k");
    assert.ok(items.has(service(L3)), "still there");
    assert.equal(readAccounts(m.agentDir).value.logins.some((l) => l.id === L3), false, "out of the Mac's registry: no spawn picks it");
    assert.equal(readJournal(m.stateDir).ops[L3]?.op, "leave", "journalled");
    await m.agent.tick();
    assert.ok(items.has(service(L3)));
    await m.agent.tick();
    assert.ok(!items.has(service(L3)), "gone at the third try");
    assert.deepEqual(readJournal(m.stateDir).ops, {});
  });

  test("its item was rewritten between the read and the delete (a refresh): the move stands, the item is kept, never the only live copy destroyed", async () => {
    const { w, k, m, items, service, fail, deletes, expectMove } = await macWorld();
    expectMove(L3);
    fail.rewriteAfterRead = true;
    k.agent.askReturn(L3);
    await w.syncAll();
    await m.agent.tick();
    assert.equal(holder(k, L3)!.device, "k");
    assert.ok(items.has(service(L3)), "not deleted");
    assert.deepEqual(deletes, []);
    assert.deepEqual(readJournal(m.stateDir).ops, {}, "the move is done");
    assert.equal(readAccounts(m.agentDir).value.logins.some((l) => l.id === L3), false, "never used on the Mac again");
    assert.ok(w.logs.some((l) => l.includes("may have changed since it was sent")));
  });

  test("a failed attribute query (a timeout) is never taken for \"no item\": nothing leaves by itself, a Return reports it, the item and directory stay", async () => {
    const { w, k, m, clock, items, service, fail, deletes, secretReads } = await macWorld();
    fail.query = true;
    resetKeychainMtimes();
    clock.now += 31 * MIN;
    markLeaving(m.agentDir, L3, "limit", clock.now);
    await m.agent.tick();
    assert.deepEqual(readJournal(m.stateDir).ops, {}, "no idle or limit return starts");
    k.agent.askReturn(L3);
    await w.syncAll();
    await m.agent.tick();
    await m.agent.tick();
    assert.ok(items.has(service(L3)), "never deleted");
    assert.deepEqual(deletes, []);
    assert.equal(secretReads(), 0);
    assert.ok(existsSync(join(m.agentDir, "claude-accounts", L3)), "its directory stays");
    assert.equal(readAccounts(m.agentDir).value.logins.find((l) => l.id === L3)?.device, "m");
    await w.syncAll();
    assert.equal(k.agent.view().logins.find((l) => l.id === L3)!.cantHandOver?.reason, "keychain-unreadable");
  });

  test("a restart between the send and the delete keeps the guard: the sent item's time is in the journal, and a rewritten item is never deleted", async () => {
    const { w, k, m, items, service, fail, queries, item, expectMove } = await macWorld();
    expectMove(L3);
    fail.delete = 5;
    k.agent.askReturn(L3);
    await w.syncAll();
    await m.agent.tick();
    assert.equal(holder(k, L3)!.device, "k");
    const op = readJournal(m.stateDir).ops[L3];
    assert.deepEqual([op?.op, op?.op === "leave" && op.state, op && "itemMtime" in op && typeof op.itemMtime], ["leave", "deleting", "number"], "the reading is saved with the op");
    w.restart("m");
    item.mdat = "20261004160000Z"; // Claude Code refreshed it meanwhile
    resetKeychainMtimes();
    fail.delete = 0;
    const before = queries.length;
    await w.dev("m").agent.tick();
    assert.deepEqual(queries.slice(before).filter((q) => q[0] === "delete-generic-password"), [], "no delete after the restart");
    assert.ok(items.has(service(L3)), "the live item is kept");
    assert.deepEqual(readJournal(m.stateDir).ops, {}, "the move is finished");
  });

  test("a keeper Mac that can't read a login kept for a pull says why: the requester's pull fails with the reason, not after 20 minutes", async () => {
    const { w, m, fail, secretReads, clock } = await macWorld("darwin", { macKeeper: true, ids: ["k", "m", "e"] });
    const e = w.dev("e");
    assert.deepEqual(e.agent.askPull(L3), { ok: true });
    await w.syncAll();
    await m.agent.tick();
    assert.deepEqual({ free: holder(m, L3)!.free, reservedFor: m.agent.view().logins.find((l) => l.id === L3)!.reservedFor }, { free: true, reservedFor: "e" });
    fail.read.push(new KeychainExecError(36));
    assert.deepEqual(await m.agent.lend("e", { requestId: "r-locked", only: L3 }), { none: "its sign-in could not be read" });
    await w.syncAll();
    assert.deepEqual(e.agent.pullStatus(L3), { state: "failed", why: "cant-hand-over", detail: "keychain-locked" });
    assert.equal(e.agent.view().logins.find((l) => l.id === L3)!.cantHandOver?.reason, "keychain-locked");
    const reads = secretReads();
    await e.agent.tick(); // its takePinned asks the keeper again
    assert.deepEqual(await m.agent.lend("e", { requestId: "r-again", only: L3 }), { none: "no free login" });
    assert.equal(secretReads(), reads, "the item is not read again until asked again");
    clock.now += MIN;
    m.agent.setPin(L3, "e"); // asked again (Settings → Accounts)
    await w.syncAll();
    assert.equal(e.agent.view().logins.find((l) => l.id === L3)!.cantHandOver, undefined, "a newer pin clears the report in the view, as the keeper will read it again");
  });

  test("a Mac that is the keeper keeps one pinned elsewhere free and lends it only to that device, from its item", async () => {
    const { w, m, items, service, expectMove } = await macWorld("darwin", { macKeeper: true, ids: ["k", "m", "e"] });
    const e = w.dev("e");
    expectMove(L3);
    m.agent.setPin(L3, "e");
    await m.agent.tick();
    assert.deepEqual({ device: holder(m, L3)!.device, free: holder(m, L3)!.free }, { device: "m", free: true }, "free at the keeper Mac");
    await m.agent.tick();
    assert.equal(holder(m, L3)!.free, true, "not taken back while pinned elsewhere");
    await w.syncAll();
    want(e); // an unnamed borrow never gets it
    want(w.dev("k"));
    await w.dev("k").agent.tick();
    assert.notEqual(holder(m, L3)!.device, "k");
    await e.agent.tick();
    await e.agent.tick();
    assert.equal(holder(e, L3)?.device, "e");
    assert.equal(readFileSync(credsPath(e, L3), "utf8"), itemText(L3));
    assert.ok(!items.has(service(L3)), "the item went once e had it");
  });
  test("a sign-in mark here shows in its view, though the pool never learns it, until its item changes", async () => {
    const { w, k, m, clock, stays, item } = await macWorld();
    const written = Date.UTC(2026, 9, 4, 13, 3, 50);
    writeFileSync(join(m.agentDir, "claude-accounts-state.json"), JSON.stringify({ version: 1, logins: { [L3]: { kind: "auth", at: clock.now, credentialsMtime: written } } }));
    await m.agent.tick();
    stays();
    assert.equal(m.agent.doc().logins[L3]!.standing.value, null, "the pool's standing is unchanged: it never left");
    assert.deepEqual(m.agent.view().logins.find((l) => l.id === L3)!.standing, { state: "auth" }, "Accounts shows this device's standing, as Usage does");
    await w.syncAll();
    assert.deepEqual(k.agent.view().logins.find((l) => l.id === L3)!.standing, { state: "ready" }, "another device shows the pool's");
    item.mdat = "20261004140000Z"; // Claude Code signed it in again: the item was rewritten
    resetKeychainMtimes();
    assert.deepEqual(m.agent.view().logins.find((l) => l.id === L3)!.standing, { state: "ready" });
  });

  test("one kept free here (as the keeper's) is taken back and used here; Accounts then shows this device's standing, not the pool's stale one", async () => {
    const { m, clock, stays } = await macWorld();
    // Kept free with a sign-in mark (keepHere hands the standing to the pool), then signed in again here: no mark left.
    m.agent.updateDoc((doc) => { doc.logins[L3]!.standing = reg({ kind: "auth" }, clock.now, "m"); });
    updateAccountsFor(m.agentDir, L3, null);
    await m.agent.tick();
    stays();
    assert.deepEqual(m.agent.doc().logins[L3]!.standing.value, { kind: "auth" }, "taking it back leaves the pool's standing as it was");
    assert.deepEqual(m.agent.view().logins.find((l) => l.id === L3)!.standing, { state: "ready" });
  });

  test("not macOS: nothing is asked of a keychain", async () => {
    const { m, clock, queries } = await macWorld("linux");
    clock.now += 31 * MIN;
    await m.agent.tick();
    assert.deepEqual(queries, []);
    assert.equal(m.agent.view().logins.find((l) => l.id === L3)?.staysHere, undefined);
  });
});

describe("Return and a chat's pull: who they reach, how long they live (§app.claude-logins/borrow-return)", () => {
  /** Keeper k with L2 free; d holds L1 (borrowed); e has nothing. */
  async function held() {
    const p = await pool();
    const d = p.w.dev("d");
    want(d, { only: L1 });
    await d.agent.tick();
    await p.w.syncAll();
    assert.equal(holder(p.k, L1)!.device, "d");
    return { ...p, d, e: p.w.dev("e") };
  }

  test("a Return not carried out within 20 minutes is dropped: never started later, shown as not returned, Return offered again", async () => {
    const { w, k, d, clock } = await held();
    d.offline = true;
    k.agent.askReturn(L1);
    assert.equal(k.agent.view().logins.find((l) => l.id === L1)!.returnAsked, true);
    clock.now += 21 * MIN;
    const row = k.agent.view().logins.find((l) => l.id === L1)!;
    assert.deepEqual([row.returnAsked, row.returnExpired, typeof row.returnAskedAt], [undefined, true, "number"]);
    d.offline = false;
    await w.syncAll();
    await d.agent.tick();
    await d.agent.tick();
    assert.equal(holder(k, L1)!.device, "d", "the old request never fires");
    assert.deepEqual(readJournal(d.stateDir).ops, {});
  });

  test("an expired Return is rewritten the same on every device, so a holder on an older build (no expiry) never carries it out", async () => {
    const { w, k, d, e, clock } = await held();
    k.agent.askReturn(L1);
    clock.now += 21 * MIN;
    await k.agent.tick();
    await e.agent.syncAll();
    await e.agent.tick();
    const ask = k.agent.doc().logins[L1]!.returnAsk;
    assert.deepEqual(e.agent.doc().logins[L1]!.returnAsk, ask, "the same rewrite everywhere");
    // An older build's rule: return when returnAsk >= its holder seq.
    assert.ok(ask.value === null || ask.value < holder(k, L1)!.seq, "an older holder never fires it");
    await w.syncAll();
    const row = d.agent.view().logins.find((l) => l.id === L1)!;
    assert.deepEqual([row.returnExpired, row.returnAsked, row.returnAskedAt], [true, undefined, 1_000_000], "shown with its own ask time");
    clock.now += MIN;
    k.agent.askReturn(L1);
    await w.syncAll();
    await d.agent.tick();
    assert.equal(holder(k, L1)!.free, true, "a new Return works");
  });

  test("a device expiring an old Return it alone still has never overrides a Return asked since", async () => {
    const { w, k, d, e, clock } = await held();
    k.agent.askReturn(L1); // t0
    await w.syncAll();
    w.cut.add("e>k").add("e>d"); // e keeps only the t0 ask
    clock.now += 5 * MIN;
    k.agent.askReturn(L1); // asked again (as after "couldn't return it")
    d.offline = true; // the holder hears of it only later
    await k.agent.syncAll();
    clock.now += 16 * MIN;
    await e.agent.tick(); // e expires the t0 ask
    assert.equal(e.agent.doc().logins[L1]!.returnAsk.by, "expired");
    w.cut.clear();
    d.offline = false;
    await w.syncAll();
    await w.syncAll();
    assert.equal(returnAskState(k.agent.doc().logins[L1]!, clock.now), "live", "the later ask stands");
    await d.agent.tick();
    assert.equal(holder(k, L1)!.free, true, "and is carried out");
  });

  test("the keeper keeps a pulled login for its requester even before gossip told it: the returning holder carries the pull", async () => {
    const { w, k, d, e } = await held();
    w.cut.add("e>k");
    e.agent.askPull(L1);
    await e.agent.syncAll(); // reaches d only
    assert.equal(k.agent.doc().logins[L1]!.pullFor.value, null, "the keeper hasn't heard");
    await d.agent.tick();
    assert.equal(k.agent.view().logins.find((l) => l.id === L1)!.reservedFor, "e");
    want(d);
    await d.agent.tick();
    assert.notDeepEqual(usableOn(w, L1), ["d"], "another borrow can't take it");
  });

  test("a pull: the holder hands it over, the keeper keeps it for the requester (another borrow gets another login), the requester takes it", async () => {
    const { w, k, d, e } = await held();
    assert.deepEqual(e.agent.askPull(L1), { ok: true });
    assert.equal(e.agent.pullStatus(L1).state, "asked");
    await w.syncAll();
    assert.equal(k.agent.view().logins.find((l) => l.id === L1)!.pullFor, "e");
    await d.agent.tick();
    await w.syncAll();
    assert.deepEqual({ free: holder(k, L1)!.free, reservedFor: k.agent.view().logins.find((l) => l.id === L1)!.reservedFor }, { free: true, reservedFor: "e" });
    assert.equal(e.agent.pullStatus(L1).state, "reserved");
    want(d);
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L2), ["d"], "d's unnamed borrow gets the other login");
    assert.equal(holder(k, L1)!.free, true, "L1 stays kept for e");
    await e.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["e"]);
    assert.deepEqual(e.agent.pullStatus(L1), { state: "here" });
    assert.equal(e.agent.doc().logins[L1]!.pullFor.value, null, "the pull is done");
  });

  test("the keeper's own pull: it takes the returned login itself", async () => {
    const { w, k, d } = await held();
    assert.deepEqual(k.agent.askPull(L1), { ok: true });
    await w.syncAll();
    await d.agent.tick();
    await k.agent.tick();
    assert.deepEqual({ device: holder(k, L1)!.device, free: holder(k, L1)!.free }, { device: "k", free: false });
  });

  test("a pull cancelled before the holder lets go withdraws the Return; once free, it simply stays free for anyone; a restart drops this device's pulls", async () => {
    const { w, k, d, e } = await held();
    e.agent.askPull(L1);
    await w.syncAll();
    assert.ok(e.agent.cancelPull(L1));
    assert.deepEqual(e.agent.pullStatus(L1), { state: "none" });
    await w.syncAll();
    await d.agent.tick();
    assert.equal(holder(k, L1)!.device, "d", "not returned");
    e.agent.askPull(L1);
    await w.syncAll();
    await d.agent.tick();
    await w.syncAll();
    e.agent.dropOwnPulls(); // its server restarted: nothing here waits for the pull
    await w.syncAll();
    assert.equal(k.agent.view().logins.find((l) => l.id === L1)!.reservedFor, undefined);
    want(d, { only: L1 });
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"], "free for anyone");
  });

  test("a pull's 20 minutes run out at the keeper: the login is free for anyone again, and the requester reads expired", async () => {
    const { w, d, e, clock } = await held();
    e.agent.askPull(L1);
    await w.syncAll();
    await d.agent.tick();
    await w.syncAll();
    clock.now += 21 * MIN;
    assert.deepEqual(e.agent.pullStatus(L1), { state: "failed", why: "expired" });
    want(d, { only: L1 });
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"]);
  });

  test("what a pull can't ask: here, free, pinned elsewhere, off, an offline or grant-kept holder; a pin here doesn't refuse", async () => {
    const { w, k, d, e, clock } = await held();
    assert.deepEqual(d.agent.askPull(L1), { refused: "here" });
    assert.deepEqual(e.agent.askPull(L2), { refused: "free" });
    k.agent.setPin(L1, "k");
    await w.syncAll();
    assert.deepEqual(e.agent.askPull(L1), { refused: "pinned" });
    clock.now += 1;
    k.agent.setPin(L1, "e");
    await w.syncAll();
    w.access.set("e>d", { shared: false });
    assert.deepEqual(e.agent.askPull(L1), { refused: "not-shared" });
    w.access.set("e>d", { denied: true });
    assert.deepEqual(e.agent.askPull(L1), { refused: "denied" });
    w.access.delete("e>d");
    d.offline = true;
    assert.deepEqual(e.agent.askPull(L1), { refused: "offline" });
    d.offline = false;
    k.agent.setEnabled(L1, false);
    await w.syncAll();
    assert.deepEqual(e.agent.askPull(L1), { refused: "off" });
    clock.now += 1;
    k.agent.setEnabled(L1, true);
    await w.syncAll();
    assert.deepEqual(e.agent.askPull(L1), { ok: true }, "pinned to the asker: pullable");
  });

  test("a holder this device doesn't share logins with (or that refuses it) reads as such, never stuck; Return and a pin elsewhere are refused with why", async () => {
    const { w, k } = await held();
    w.access.set("k>d", { shared: false });
    const row = () => k.agent.view().logins.find((l) => l.id === L1)!;
    assert.deepEqual([row().holder.access, row().holder.stuck], ["not-shared", false]);
    w.dev("d").offline = true;
    assert.deepEqual([row().holder.access, row().holder.stuck], ["not-shared", false], "not stuck even when it is away");
    assert.equal(k.agent.moveRefusal(L1), "This device doesn't share logins with D, so it can't ask for this login.");
    assert.equal(k.agent.moveRefusal(L1, "k"), "This device doesn't share logins with D, so it can't ask for this login.");
    assert.equal(k.agent.moveRefusal(L1, null), null, "unpinning always passes");
    assert.equal(k.agent.moveRefusal(L1, "d"), null, "a pin to its holder changes nothing there");
    w.access.set("k>d", { denied: true });
    assert.equal(row().holder.access, "denied");
    assert.equal(k.agent.moveRefusal(L1), "D doesn't share logins with this device, so it can't ask for this login.");
    w.access.delete("k>d");
    w.dev("d").offline = false;
    assert.equal(row().holder.access, undefined);
    assert.equal(k.agent.moveRefusal(L1), null);
  });
});

function updateAccountsFor(agentDir: string, id: string, device: string | null): void {
  const read = readAccounts(agentDir).value;
  read.logins.find((l) => l.id === id)!.device = device;
  writeAccounts(agentDir, read);
}

test("off Linux a lease's child counts only as a `claude` started no later than the lease was written (a reused pid is neither)", () => {
  assert.equal(parseEtime("05:07"), 307);
  assert.equal(parseEtime("1:00:00"), 3600);
  assert.equal(parseEtime("2-03:04:05"), 2 * 86400 + 3 * 3600 + 4 * 60 + 5);
  assert.equal(parseEtime("bogus"), null);
  const now = 1_000_000_000;
  const at = now - 60_000; // the lease, written a minute ago
  const ps = (comm: string, ageSec: number) => () => ({ ageSec, comm });
  const me = process.pid; // alive; ps is faked
  assert.equal(claudeRunsOn(me, "/l", at, now, "darwin", ps("claude", 120)), true, "started before the lease");
  assert.equal(claudeRunsOn(me, "/l", at, now, "darwin", ps("/opt/tools/bin/claude", 61)), true, "a path names it too; within ps's whole seconds");
  assert.equal(claudeRunsOn(me, "/l", at, now, "darwin", ps("claude", 30)), false, "started after the lease: a reused pid");
  assert.equal(claudeRunsOn(me, "/l", at, now, "darwin", ps("bun", 120)), false, "not claude");
  assert.equal(claudeRunsOn(me, "/l", at, now, "darwin", () => null), false, "ps can't read it");
  const dead = 2 ** 30; // no process has it
  assert.equal(claudeRunsOn(dead, "/l", at, now, "darwin", ps("claude", 120)), false, "not alive");
});

describe("a peer's forged pool document (§app.claude-logins/pool: stamps more than an hour ahead, a holder counter far ahead)", () => {
  const HOUR = 60 * MIN;

  test("a removal, a keeper and a holder stamped beyond any real edit change nothing and delete nothing, on any device", async () => {
    const { w, k, clock } = await pool();
    const d = w.dev("d");
    const e = w.dev("e");
    want(d);
    await d.agent.tick();
    await w.syncAll();
    assert.deepEqual(usableOn(w, L1), ["d"]);
    const forged = structuredClone(e.agent.doc());
    forged.logins[L1]!.removed = reg(true, 9e15, "x");
    forged.logins[L2]!.holder = { device: "evil", free: false, seq: 2 ** 52, at: clock.now };
    forged.keeper = reg("evil", 9e15, "x");
    // A peer pushes it to e; it gossips on from there.
    e.agent.receiveDoc(JSON.parse(JSON.stringify(forged)), "evil");
    await w.syncAll();
    await w.tickAll(3);
    await w.syncAll();
    await w.tickAll(3);
    assert.deepEqual(usableOn(w, L1), ["d"], "d keeps using L1");
    assert.ok(existsSync(credsPath(k, L2)), "the keeper keeps L2");
    for (const x of w.devices.values()) {
      const doc = x.agent.doc();
      assert.equal(doc.keeper.value, "k", `${x.id}: keeper`);
      assert.equal(doc.logins[L1]!.removed.value, false, `${x.id}: L1 not removed`);
      assert.equal(doc.logins[L2]!.holder.device, "k", `${x.id}: L2's holder`);
    }
    const lines = w.logs.filter((m) => m.startsWith("[e]") && m.includes("ignored"));
    assert.equal(lines.length, 3, `each ignored field logged: ${lines.join(" | ")}`);
    e.agent.receiveDoc(JSON.parse(JSON.stringify(forged)), "evil");
    assert.equal(w.logs.filter((m) => m.startsWith("[e]") && m.includes("ignored")).length, 3, "once per peer and document");
    // A real edit still wins afterwards.
    clock.now += 1000;
    e.agent.setLabel(L1, "still mine");
    await w.syncAll();
    assert.equal(d.agent.doc().logins[L1]!.label.value, "still mine");
  });

  test("an edit 30 minutes ahead applies at once; one 2 hours ahead only once this clock passes it", async () => {
    const { w, k, clock } = await pool();
    const e = w.dev("e");
    const ahead = (label: string, by: number) => {
      const doc = structuredClone(e.agent.doc());
      doc.logins[L1]!.label = reg(label, clock.now + by, "x");
      return JSON.parse(JSON.stringify(doc));
    };
    e.agent.receiveDoc(ahead("soon", 30 * MIN), "x");
    assert.equal(e.agent.doc().logins[L1]!.label.value, "soon");
    const later = ahead("later", 2 * HOUR);
    e.agent.receiveDoc(later, "x");
    assert.equal(e.agent.doc().logins[L1]!.label.value, "soon", "not yet");
    clock.now += HOUR + 1;
    e.agent.receiveDoc(later, "x");
    assert.equal(e.agent.doc().logins[L1]!.label.value, "later", "its time came");
    await w.syncAll();
    assert.equal(k.agent.doc().logins[L1]!.label.value, "later", "and it gossips on");
  });

  test("gossip through a host that pairs with both: an edit, a Remove and a borrow reach a device it never talks to", async () => {
    const { w, k, clock } = await pool();
    w.cut.add("d>e");
    const d = w.dev("d");
    const e = w.dev("e");
    want(d);
    await d.agent.tick();
    await w.syncAll();
    assert.equal(holder(e, L1)!.device, "d", "e learns d's borrow through k");
    clock.now += 1000;
    e.agent.setLabel(L1, "via k");
    await w.syncAll();
    await w.syncAll();
    assert.equal(d.agent.doc().logins[L1]!.label.value, "via k");
    clock.now += 1000;
    e.agent.remove(L1);
    await w.syncAll();
    await w.syncAll();
    await d.agent.tick();
    await d.agent.tick();
    assert.equal(copies(w, L1), 0, "a Remove made on e reaches its holder d through k, which deletes its copy");
    void k;
  });
});

describe("moving a login to a linked Sova that reserves logins (§app.claude-logins/move-to-linked)", () => {
  test("a login held here goes once the receiver stored it: dropped from the registry and the pool, its copy deleted; taken back, it is held here again", async () => {
    const { w } = await pool(["k", "d"], [[L2, "acct-two"]]);
    const d = w.dev("d");
    seedLogin(d, L1, "acct-one");
    d.agent.migrate();
    let sent: { credentials: string } | undefined;
    const done = await d.agent.handOver(L1, async (files, info) => {
      sent = files;
      assert.equal(info.identity?.email, "acct-one@example.com");
      return { ok: true };
    });
    assert.deepEqual(done, { ok: true });
    assert.equal(sent?.credentials, credentialsOf(L1), "its credentials went, byte for byte");
    assert.equal(existsSync(credsPath(d, L1)), false, "its copy here is gone");
    assert.equal(readAccounts(d.agentDir).value.logins.some((l) => l.id === L1), false);
    assert.equal(d.agent.doc().logins[L1]?.removed.value, true, "and it left the pool");
    assert.equal(readLeaving(d.agentDir, L1), undefined);

    await d.agent.takenBack(L1, { credentials: sent!.credentials, claudeJson: {} }, { identity: { accountUuid: "acct-one", email: "acct-one@example.com" }, addedAt: 1 });
    assert.equal(readFileSync(credsPath(d, L1), "utf8"), credentialsOf(L1));
    assert.equal(readAccounts(d.agentDir).value.logins.find((l) => l.id === L1)?.device, "d");
    assert.deepEqual([d.agent.doc().logins[L1]?.removed.value, holder(d, L1)?.device, holder(d, L1)?.free], [false, "d", false], "held here again, in the pool");
    assert.deepEqual(usableOn(w, L1), ["d"]);
  });

  test("a refused hand-over, or a login this device doesn't hold, leaves everything as it was", async () => {
    const { w } = await pool(["k", "d"], [[L2, "acct-two"]]);
    const d = w.dev("d");
    seedLogin(d, L1, "acct-one");
    d.agent.migrate();
    assert.deepEqual(await d.agent.handOver(L1, async () => ({ code: "reservations-off", error: "no" })), { code: "reservations-off", error: "no" });
    assert.equal(readFileSync(credsPath(d, L1), "utf8"), credentialsOf(L1));
    assert.equal(readLeaving(d.agentDir, L1), undefined, "used here again at once");
    assert.deepEqual(usableOn(w, L1), ["d"]);
    let called = false;
    const kept = await d.agent.handOver(L2, async () => { called = true; return { ok: true }; });
    assert.equal("code" in kept && kept.code, "not-held", "the keeper's free login isn't this device's to give");
    assert.equal(called, false);
  });
});

describe("a login moved between two Sovas whose pools meet (§app.claude-logins/move-to-linked)", () => {
  // `l` moves L1 to `s` (what claude-handover.ts does on each side, on their agents) and takes it back; `t` is a third.
  async function apart(pairs: string[]) {
    const clock = { now: 1_000_000 };
    const w = makeWorld(["l", "s", "t"], clock);
    for (const p of pairs) w.cut.add(p);
    const [l, s] = [w.dev("l"), w.dev("s")];
    seedLogin(l, L1, "acct-one");
    seedLogin(s, L2, "acct-two");
    for (const d of [l, s]) d.agent.migrate();
    const meet = async () => {
      for (let i = 0; i < 3; i++) {
        await w.syncAll();
        await w.tickAll();
      }
    };
    await meet();
    const move = async () => {
      clock.now += 1_000;
      assert.deepEqual(await l.agent.handOver(L1, async (_files, info) => {
        seedLogin(s, L1, "acct-one");
        s.agent.movedIn(L1, info.pool);
        clock.now += 1_000; // the answer takes its time
        return { ok: true };
      }), { ok: true });
    };
    const back = async () => {
      clock.now += 1_000;
      const told = s.agent.goneMark(L1);
      writeGiveBack(s.agentDir, L1, { at: clock.now, giveBack: { by: "peer:lan:l", attempt: "one", sent: true, goneAt: told.at } });
      await l.agent.takenBack(L1, { credentials: credentialsOf(L1), claudeJson: {} }, { identity: { accountUuid: "acct-one" }, addedAt: 1, pool: told });
      clock.now += 1_000; // the release comes after it is in use there
      const accounts = readAccounts(s.agentDir).value;
      accounts.logins = accounts.logins.filter((x) => x.id !== L1);
      writeAccounts(s.agentDir, accounts);
      s.agent.movedOut(L1, told.at);
      rmSync(join(s.agentDir, "claude-accounts", L1), { recursive: true });
    };
    const only = (at: string, when: string) => {
      assert.deepEqual([usableOn(w, L1), copies(w, L1)], [[at], 1], when);
      for (const d of w.devices.values()) {
        const x = d.agent.doc().logins[L1];
        if (x && !x.removed.value) assert.equal(x.holder.device, at, `${when}: as ${d.id} has it`);
      }
    };
    return { w, clock, l, s, t: w.dev("t"), meet, move, back, only };
  }

  test("a link that starts sharing logins after the move: the removed mark of the Sova it left doesn't delete it; nor after it is taken back", async () => {
    const { w, l, s, meet, move, back, only } = await apart(["l>s", "l>t", "s>t"]);
    await move();
    only("s", "moved");
    assert.equal(s.agent.doc().logins[L1], undefined, "the pool there doesn't know it");
    w.cut.delete("l>s");
    await meet();
    only("s", "the two pools met");
    assert.equal(l.agent.doc().logins[L1]!.removed.value, false, "one pool now: held by s, on both");
    w.cut.add("l>s");
    await back();
    only("l", "taken back, apart again");
    w.cut.delete("l>s");
    await meet();
    only("l", "and met again");
    // And round again, the stamps of both earlier rounds behind it.
    w.cut.add("l>s");
    await move();
    w.cut.delete("l>s");
    await meet();
    only("s", "moved a second time");
  });

  test("a third Sova that shares logins with both, in touch all along: it carries the mark and deletes nothing", async () => {
    const { w, meet, move, back, only } = await apart(["l>s"]);
    assert.equal(w.dev("s").agent.doc().logins[L1]?.holder.device, "l", "t carried it");
    await move();
    await meet();
    only("s", "moved");
    await back();
    await meet();
    only("l", "taken back");
  });

  test("a third one that was away keeps its old word, that the first Sova holds it: it doesn't count either", async () => {
    const { w, meet, move, only } = await apart(["l>s", "s>t"]);
    w.cut.add("l>t");
    await move();
    w.cut.delete("s>t");
    await meet();
    only("s", "t met s before it heard of the move");
    w.cut.delete("l>t");
    await meet();
    only("s", "then everyone");
  });

  test("a Remove pressed in the pool after the move is real: the copy goes", async () => {
    const { w, clock, t, meet, move } = await apart(["l>s", "l>t"]);
    await move();
    w.cut.clear();
    await meet();
    clock.now += 1_000;
    t.agent.remove(L1);
    await meet();
    assert.equal(copies(w, L1), 0);
  });
});

describe("a login reserved for a group is never lent (§app.claude-logins/reserved)", () => {
  test("free at the keeper: no borrow takes it; held idle at the keeper: never given up for another device's borrow", async () => {
    const { w, k, clock } = await pool();
    updateReservations(k.agentDir, (r) => { r.on = true; r.groups = [{ id: "gx", label: "Computer X", callers: ["peer:lan:x"] }]; r.reserved = { claude: { [L1]: "gx" } }; });
    const d = w.dev("d");
    want(d);
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), [], "L1, free and reserved, is lent to nobody");
    assert.deepEqual(usableOn(w, L2), ["d"], "the borrow got the other one");
    // Nothing free now; L1 held idle at the keeper for an hour: still never freed for a borrow.
    // Held by the keeper itself, as a login moved in from a linked Sova arrives (its registry names this device).
    const reg = readAccounts(k.agentDir).value;
    reg.logins.find((l) => l.id === L1)!.device = "k";
    writeAccounts(k.agentDir, reg);
    await k.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["k"], "the keeper's own chats may hold it");
    clock.now += 60 * MIN;
    const e = w.dev("e");
    want(e);
    await e.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["k"], "never freed for e's borrow: still held, and usable, at the keeper");
  });

  test("a record that can't be read, with no good copy: the keeper lends nothing at all", async () => {
    const { w, k } = await pool();
    writeFileSync(reservationsPath(k.agentDir), "{ broken");
    const d = w.dev("d");
    want(d);
    await d.agent.tick();
    assert.deepEqual([usableOn(w, L1), usableOn(w, L2)], [[], []], "neither login is lent");
  });

  test("reserved on a device that holds it, not the keeper: it never leaves (idle, a limit, Return, a pin elsewhere, a new keeper, a move under way)", async () => {
    const { w, k, clock } = await pool();
    const d = w.dev("d");
    want(d);
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"]);
    // d reserves the login it holds; the keeper doesn't know.
    updateReservations(d.agentDir, (r) => { r.on = true; r.groups = [{ id: "gx", label: "Computer X", callers: ["peer:lan:x"] }]; r.reserved = { claude: { [L1]: "gx" } }; });
    clock.now += 120 * MIN;
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"], "two hours idle: still at d");
    markLeaving(d.agentDir, L1, "limit", clock.now);
    await d.agent.tick();
    assert.deepEqual([usableOn(w, L1), readLeaving(d.agentDir, L1)], [["d"], undefined], "a limit's mark is called off: it stays");
    // Being handed back to a linked Sova (claude-handover.ts giveBack marks it "user" until the release): left alone.
    markLeaving(d.agentDir, L1, "user", clock.now);
    await d.agent.tick();
    await d.agent.tick();
    assert.deepEqual([usableOn(w, L1), readLeaving(d.agentDir, L1)?.reason, readJournal(d.stateDir).ops[L1]], [[], "user", undefined], "a hand-back's mark stays, unused, and nothing moves it");
    clearLeaving(d.agentDir, L1);
    // Nor once its reservation is gone: the computer it is given back to may have it live already.
    writeGiveBack(d.agentDir, L1, { at: clock.now, giveBack: { by: "peer:lan:x", attempt: "one", sent: true } });
    updateReservations(d.agentDir, (r) => { r.reserved = {}; });
    await d.agent.tick();
    await d.agent.tick();
    assert.deepEqual([usableOn(w, L1), readJournal(d.stateDir).ops[L1]], [[], undefined], "given back: unused, and moved nowhere");
    const elsewhere = await d.agent.handOver(L1, async () => ({ ok: true }));
    assert.equal("code" in elsewhere && elsewhere.code, "busy", "nor handed to another Sova");
    updateReservations(d.agentDir, (r) => { r.reserved = { claude: { [L1]: "gx" } }; });
    clearLeaving(d.agentDir, L1);
    // Return and a pin elsewhere, asked at d: refused with why.
    assert.equal(d.agent.moveRefusal(L1), "That Claude login is reserved for Computer X.");
    assert.equal(d.agent.moveRefusal(L1, "e"), "That Claude login is reserved for Computer X.");
    assert.equal(d.agent.moveRefusal(L1, "d"), null, "pinning it where it is changes nothing");
    // Asked elsewhere (the keeper doesn't know): d still keeps it.
    k.agent.askReturn(L1);
    k.agent.setPin(L1, "e");
    await w.syncAll();
    await d.agent.tick();
    await d.agent.tick();
    assert.deepEqual([usableOn(w, L1), holder(k, L1)!.free], [["d"], false], "Return and a pin elsewhere: still at d");
    k.agent.setPin(L1, null);
    k.agent.setKeeper("e");
    await w.syncAll();
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"], "a new keeper: still at d");
    // A move under way before the reservation is called off.
    updateReservations(d.agentDir, (r) => { r.reserved = {}; });
    d.agent.leave(L1, "return", "idle");
    updateReservations(d.agentDir, (r) => { r.reserved = { claude: { [L1]: "gx" } }; });
    await d.agent.tick();
    assert.deepEqual([usableOn(w, L1), readJournal(d.stateDir).ops[L1]], [["d"], undefined], "the move is called off");
  });

  test("a record that can't be read, with no good copy, on a device that holds logins: none leaves it", async () => {
    const { w, k, clock } = await pool();
    const d = w.dev("d");
    want(d);
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"]);
    writeFileSync(reservationsPath(d.agentDir), "{ broken");
    clock.now += 120 * MIN;
    await d.agent.tick();
    assert.deepEqual(usableOn(w, L1), ["d"], "two hours idle: still at d");
    assert.equal(d.agent.moveRefusal(L1), "Login reservations on this Sova can't be read right now.");
    k.agent.askReturn(L1);
    await w.syncAll();
    await d.agent.tick();
    assert.deepEqual([usableOn(w, L1), holder(k, L1)!.free], [["d"], false], "Return: still at d");
    // Readable again (off): today's rules, and the live Return is carried out.
    rmSync(reservationsPath(d.agentDir));
    await d.agent.tick();
    await d.agent.tick();
    assert.equal(holder(k, L1)!.free, true, "back at the keeper");
  });
});
