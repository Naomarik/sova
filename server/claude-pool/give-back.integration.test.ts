// A login moved to this Sova from a linked one, taken back while reservations are off here and this Sova has a pool of
// its own with another device (§app.claude-logins/move-to-linked, /pool): the pool never lends it, on or off, what it
// does with one it had already lent, and what it keeps of it after. This Sova is the running agent (mountClaudePool on a stand-in mesh),
// the keeper of a pool with device "desk"; desk's calls are made on the agent as its routes make them. Integration: the
// agent reads this host's real process list.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { Hono } from "hono";
import type { CommitReply, LendReply } from "./agent";

const agentDir = mkdtempSync(join(tmpdir(), "sova-give-back-"));
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.SOVA_CLAUDE_POOL_TICK_MS = String(24 * 3_600_000); // each test ticks it
mkdirSync(join(agentDir, "sova"), { recursive: true });
writeFileSync(join(agentDir, "sova", "peers.json"), JSON.stringify({ version: 1, self: { id: "shared", label: "Shared" }, peers: [{ id: "desk", label: "Desk", nodeId: "n-desk", dnsName: "desk.example.invalid" }] }));

const { mountClaudePool, poolAgent } = await import("./index");
const { emptyDoc, newPoolLogin, reg } = await import("./doc");
const { arrive, callOff, check, giveBack, release } = await import("../claude-handover");
const { ClaudeLogins, loginDir, readAccounts, readLeaving } = await import("../../pi-config/extensions/claude-code/accounts.ts");
const { forgetReservationsForTest, readReservations, reservationsPath, updateReservations } = await import("../../pi-config/extensions/claude-code/login-reservations.ts");

let stopMesh = () => {};
mountClaudePool(new Hono(), {
  self: () => ({ id: "shared", label: "Shared" }),
  peers: () => [{ id: "desk", label: "Desk" }],
  settings: () => ({}),
  peerFetch: async () => { throw new Error("desk is away"); },
  requestPeer: () => null,
  onMeshStart: (fn: () => void) => fn(),
  onMeshStop: (fn: () => void) => void (stopMesh = fn),
  onPeerUp: () => {},
} as never);
const agent = poolAgent()!;
after(() => {
  stopMesh();
  rmSync(agentDir, { recursive: true, force: true });
});

const X = "peer:lan:laptop";
const files = (tag: string) => ({ credentials: JSON.stringify({ claudeAiOauth: { accessToken: `fake-access-${tag}`, refreshToken: `fake-refresh-${tag}` } }), claudeJson: {} });
const switchTo = (on: boolean) => updateReservations(agentDir, (r) => { r.on = on; r.groups = [{ id: "gx", label: "Computer X", callers: [X] }]; });
const logins = new ClaudeLogins({ agentDir, env: { PI_CODING_AGENT_DIR: agentDir, CLAUDE_CONFIG_DIR: join(agentDir, "default") } });
const registered = (id: string) => readAccounts(agentDir).value.logins.find((l) => l.id === id);
const lend = (id: string, requestId = `r-${Math.random().toString(16).slice(2, 10)}`): Promise<LendReply> => agent.lend("desk", { requestId, only: id });
const code = (r: unknown) => (r as { code?: string }).code;

/** X's login, moved here while reservations were on, then in this Sova's pool (a restart puts every login here in it) and reservations off. */
async function movedIn(id: string): Promise<void> {
  switchTo(true);
  assert.deepEqual(await arrive(X, { login: { id, identity: { accountUuid: `acct-${id}`, email: "x@example.com" }, addedAt: 5 }, group: "gx", files: files(id) }), { ok: true });
  agent.migrate();
  switchTo(false);
  await agent.tick();
  assert.deepEqual([agent.doc().logins[id]?.holder.device, agent.doc().logins[id]?.removed.value], ["shared", false], "in the pool");
}
/** Reserved for X's group as it was when it moved here, or no longer (what a pool does with one before it is reserved). */
const reservedAgain = (id: string, on: boolean) => updateReservations(agentDir, (r) => {
  if (on) {
    (r.reserved.claude ??= {})[id] = "gx";
    (r.broughtBy ??= {})[id] = X;
  } else delete r.reserved.claude![id];
});
/** Let go by a Return while it wasn't reserved, as the pool does: kept free here, for any device to borrow. */
async function freed(id: string): Promise<void> {
  reservedAgain(id, false);
  assert.equal(agent.askReturn(id), true);
  await agent.tick();
  assert.deepEqual([agent.doc().logins[id]!.holder.free, registered(id)?.device], [true, null], "free at the keeper");
}
/** Nothing of it here, nor in the pool for anyone to expect, borrow or register again. */
async function gone(id: string): Promise<void> {
  agent.migrate(); // a restart
  await agent.tick();
  assert.equal(registered(id), undefined);
  assert.equal(existsSync(loginDir(agentDir, id)), false);
  assert.equal(agent.view().logins.some((l) => l.id === id), false);
  assert.equal(agent.doc().logins[id]?.removed.value, true, "every device of the pool is told it is gone");
  assert.ok("none" in (await lend(id)));
  assert.deepEqual(agent.askPull(id), { refused: "unknown" });
  const r = readReservations(agentDir) as { record: { reserved: { claude?: Record<string, string> }; broughtBy?: Record<string, string> } };
  assert.deepEqual([r.record.reserved.claude?.[id], r.record.broughtBy?.[id]], [undefined, undefined]);
}

test("off, held here: nobody uses it, the pool never lends it; taken back, it is set aside from every chat, the pool leaves it alone, and after the release nothing of it stays", async () => {
  const id = "l-000000b1";
  await movedIn(id);
  for (const starter of ["operator", X]) assert.equal(logins.walk(undefined, { starter }).includes(id), false, "reserved, and off: unused by everyone");
  assert.equal(agent.moveRefusal(id, "desk"), "That Claude login is reserved for Computer X.");
  agent.askReturn(id);
  await agent.tick();
  assert.equal(registered(id)?.device, "shared", "a Return asked elsewhere never frees it");
  assert.ok("none" in (await lend(id)));
  const leases = join(loginDir(agentDir, id), ".sova-leases");
  mkdirSync(leases, { recursive: true });
  const lease = join(leases, `${process.pid}.json`);
  writeFileSync(lease, JSON.stringify({ v: 1, owner: process.pid, users: 1, busy: 1, children: [], lastActiveAt: Date.now(), at: Date.now() }));
  for (let i = 0; i < 3; i++) assert.deepEqual(await giveBack(X, { id, attempt: "one" }), { waiting: true }, "a chat's reply still runs on it: waited for");
  agent.askReturn(id);
  agent.setPin(id, "desk");
  await agent.tick();
  assert.ok("none" in (await lend(id)), "no Return, pin or borrow moves it meanwhile");
  assert.deepEqual([registered(id)?.device, readLeaving(agentDir, id)?.giveBack?.by], ["shared", X]);
  rmSync(lease);
  assert.deepEqual(((await giveBack(X, { id, attempt: "one" })) as { files: unknown }).files, files(id));
  await agent.tick();
  assert.ok("none" in (await lend(id)));
  // Its files are out: no process starts on it, not even with every other login out.
  for (const l of logins.order().filter((x) => x !== id)) logins.recordFailure({ id: l, label: l, env: {} }, { kind: "limit", resetsAt: Date.now() + 3_600_000 });
  try {
    assert.notEqual(logins.select().id, id);
    assert.notEqual(logins.select(id).id, id, "nor one whose chat ran on it");
  } finally {
    rmSync(join(agentDir, "claude-accounts-state.json"), { force: true });
  }
  assert.deepEqual(release(X, { id }), { ok: true });
  await gone(id);
  // Moved in again later: the pool's word that it is gone doesn't have this device drop the new copy.
  await movedIn(id);
  await agent.tick();
  assert.equal(readFileSync(join(loginDir(agentDir, id), ".credentials.json"), "utf8"), files(id).credentials);
  assert.deepEqual([agent.doc().logins[id]!.pin.value, agent.doc().logins[id]!.enabled.value], [null, true]);
});

test("off, one the pool lent before it was reserved: busy while the loan is under way, refused naming the device that has it, and taken back once it is here again", async () => {
  const id = "l-000000b2";
  await movedIn(id);
  await freed(id);
  const offer = await lend(id, "loan");
  assert.ok("offer" in offer, JSON.stringify(offer));
  reservedAgain(id, true);
  assert.equal(code(await giveBack(X, { id, attempt: "one" })), "busy");
  const done: CommitReply = await agent.commit("desk", { requestId: "loan", id, seq: offer.offer.seq });
  assert.ok("ok" in done, "the refusal changed nothing: the loan goes through");
  const state = () => JSON.stringify([agent.doc(), readAccounts(agentDir).value, readReservations(agentDir), existsSync(loginDir(agentDir, id))]);
  const before = state();
  assert.deepEqual(await giveBack(X, { id, attempt: "two" }), { code: "refused", error: "That Claude login is on Desk now: the linked Sova's pool moved it there. Take it back once it is on that Sova again." });
  assert.equal(state(), before, "nothing changed");
  // Desk returns it: free here, which is here.
  const back = await agent.receiveReturn("desk", { id, seq: offer.offer.seq, files: files("newer"), standing: null, identity: null, addedAt: 5 });
  assert.ok("ok" in back, JSON.stringify(back));
  assert.deepEqual(await giveBack(X, { id, attempt: "three" }), { waiting: true });
  assert.ok("none" in (await lend(id)), "being taken back: not lent again");
  assert.deepEqual(((await giveBack(X, { id, attempt: "three" })) as { files: unknown }).files, files("newer"), "as desk left it");
  assert.ok("none" in (await lend(id)));
  assert.deepEqual(release(X, { id }), { ok: true });
  await gone(id);
});

test("what the Sova it came from says of it as gone never deletes it here, and that Sova is told this pool's own word when it goes back", async () => {
  const id = "l-000000b5";
  const pool = { at: Date.now() + 5, by: "laptop", seq: 7 };
  switchTo(true);
  assert.deepEqual(await arrive(X, { login: { id, identity: null, addedAt: 5 }, group: "gx", files: files(id), shares: false, pool }), { ok: true });
  // The laptop's document gets here after all (a link that shares logins by now, or a Sova between them).
  const theirs = emptyDoc();
  theirs.logins[id] = { ...newPoolLogin({ addedAt: 5, identity: null, enabled: true, device: "laptop", seq: 7, now: 5 }), removed: reg(true, pool.at, "laptop") };
  agent.receiveDoc(theirs, "laptop");
  await agent.tick();
  await agent.tick();
  assert.equal(readFileSync(join(loginDir(agentDir, id), ".credentials.json"), "utf8"), files(id).credentials);
  assert.deepEqual([agent.doc().logins[id]!.holder.device, agent.doc().logins[id]!.removed.value], ["shared", false]);
  await giveBack(X, { id, attempt: "one" });
  const first = (await giveBack(X, { id, attempt: "one" })) as { pool: unknown };
  await new Promise((r) => setTimeout(r, 20));
  const again = (await giveBack(X, { id, attempt: "one" })) as { pool: { at: number; by: string; seq: number } };
  assert.deepEqual(again.pool, first.pool, "the same each time it is answered");
  assert.deepEqual(release(X, { id }), { ok: true });
  assert.deepEqual(agent.doc().logins[id]!.removed, { value: true, at: again.pool.at, by: "shared" }, "and what this pool then says");
});

test("a restart between its files going out and the release: it doesn't join the pool it is leaving", async () => {
  const id = "l-000000b7";
  switchTo(true);
  assert.deepEqual(await arrive(X, { login: { id, identity: null, addedAt: 5 }, group: "gx", files: files(id) }), { ok: true });
  await giveBack(X, { id, attempt: "one" });
  assert.ok("files" in (await giveBack(X, { id, attempt: "one" })));
  agent.migrate();
  await agent.tick();
  assert.deepEqual(release(X, { id }), { ok: true });
  agent.migrate();
  assert.equal(agent.doc().logins[id], undefined, "no entry for anyone to wait for");
});

test("the receiving side refuses a login from a computer it shares logins with, before it stores anything", async () => {
  const id = "l-000000b6";
  switchTo(true);
  const body = { login: { id, identity: null, addedAt: 5 }, group: "gx", files: files(id) };
  const state = () => JSON.stringify([agent.doc(), readAccounts(agentDir).value, readReservations(agentDir), existsSync(loginDir(agentDir, id))]);
  const before = state();
  assert.deepEqual([code(check(X, { group: "gx", shares: true }, true)), code(await arrive(X, { ...body, shares: true }, true)), code(await arrive(X, body, true))], ["shares-logins", "shares-logins", "shares-logins"], "also from one that doesn't say");
  assert.equal(state(), before);
  // Sharing one way only, nothing passes between the two pools.
  assert.deepEqual([check(X, { group: "gx", shares: false }, true), check(X, { group: "gx", shares: true }, false)], [{ ok: true }, { ok: true }]);
});

test("off: called off, it is as it was: reserved, and lent to no one; unreserved, or the record unreadable, it is nobody's to take", async () => {
  const id = "l-000000b3";
  await movedIn(id);
  await freed(id);
  reservedAgain(id, true);
  assert.deepEqual(await giveBack(X, { id, attempt: "one" }), { waiting: true });
  assert.deepEqual(callOff(X, { id, attempt: "one" }), { ok: true });
  assert.equal(readLeaving(agentDir, id), undefined);
  assert.ok("none" in (await lend(id)));
  reservedAgain(id, false);
  assert.ok("offer" in (await lend(id)), "unreserved: the pool's again");
  assert.equal(code(await giveBack("peer:lan:stranger", { id, attempt: "x" })), "not-handed");
  const other = "l-000000b4";
  await movedIn(other);
  const { setLoginReservation } = await import("../login-reservations");
  setLoginReservation(other, null, agentDir);
  assert.equal(code(await giveBack(X, { id: other, attempt: "x" })), "not-handed");
  setLoginReservation(other, "gx", agentDir, X);
  writeFileSync(reservationsPath(agentDir), "{ not json");
  forgetReservationsForTest();
  assert.equal(code(await giveBack(X, { id: other, attempt: "x" })), "not-handed");
});
