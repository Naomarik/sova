// Moving a Claude login between two plain linked Sovas (§app.claude-logins/move-to-linked), no extension anywhere:
// two hermetic servers paired through the mesh (a LAN pairing on loopback, each granting the other `sessions`).
// Each adds a login through Settings → Accounts' sign-in (the stand-in `claude`), moves it to the other and takes it
// back. The receiving side refuses (reservations off, no such group, a group that doesn't list the caller) with
// nothing stored, and accepts only a linked computer its named group lists. Taking a login back while a reply runs on
// it there (a lease stands in for the reply): past a peer call's timeout, cut at the drain's end, across a restart of
// the other Sova, pressed twice, failing to store, and back here with its release still owed. And with the two unlinked
// since: what the list and a take-back say, and linking the same computer again, under its old peer id and a new one.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { type HermeticServer, startHermeticServer } from "../testing/hermetic-server";
import { RESERVATIONS_ROUTE as R } from "../login-reservations";
import { readLeaving } from "../../pi-config/extensions/claude-code/accounts.ts";

/** How long a reply may go on before a take-back stops it: longer than one call between two Sovas waits (20 s). */
const DRAIN_MS = 26_000;

let A: HermeticServer;
let B: HermeticServer;
/** Each computer as the other records it: the caller its group lists. */
let bOnA = "";
let aOnB = "";
/** A's pairing of B, and B's of A under the peer id given: the same two computers each time. */
let pairA: () => Promise<unknown>;
let pairB: (id: string) => Promise<unknown>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, fn: () => Promise<T | undefined | null | false>, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => undefined);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(200);
  }
}
const freePort = () =>
  new Promise<number>((ok, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });
async function call(hs: HermeticServer, method: string, path: string, body?: unknown): Promise<{ status: number; text: string; json: () => any }> {
  const res = await fetch(`${hs.base}${path}`, {
    method,
    headers: { "x-sova-token": hs.token, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return { status: res.status, text, json: () => JSON.parse(text) };
}
async function ok(hs: HermeticServer, method: string, path: string, body?: unknown): Promise<any> {
  const r = await call(hs, method, path, body);
  assert.ok(r.status < 300, `${method} ${path} -> ${r.status} ${r.text}`);
  return r.text ? r.json() : null;
}
/** Who started the newest chat on `hs`, from its who-started record. */
const newestStarter = (hs: HermeticServer): string => {
  const lines = readFileSync(join(hs.agentDir, "sova", "session-started-by.jsonl"), "utf8").trim().split("\n");
  return (JSON.parse(lines.at(-1)!) as { by: string }).by;
};
/** A new login on `hs`, signed in through the stand-in `claude`. */
async function addLogin(hs: HermeticServer, name: string): Promise<string> {
  await ok(hs, "POST", "/api/claude/accounts/flow", {});
  const done = await ok(hs, "POST", "/api/claude/accounts/flow/code", { code: `ok-${name}#s` });
  assert.equal(done.state, "done", JSON.stringify(done));
  return done.login.id as string;
}
const loginsOf = async (hs: HermeticServer): Promise<Array<{ id: string; reservedFor?: { group: string; label: string } }>> => (await ok(hs, "GET", "/api/claude/accounts")).logins;

const linked = (a = "a") =>
  until("the pairing's channels", async () => {
    const p = ((await ok(B, "GET", "/api/mesh/lan")).pairings as { id: string; channels?: { answer?: { state: string }; ask?: { state: string } } }[]).find((x) => x.id === a);
    return p?.channels?.answer?.state === "connected" && p?.channels?.ask?.state === "connected" && (await call(B, "GET", `/peer/${a}/api/sessions`)).status === 200;
  });

before(async () => {
  // Each under the name the other links it by, as two computers are (both would take this machine's host name).
  const boot = (id: string) => startHermeticServer({ bootTimeoutMs: 90_000, prepare: ({ agentDir }) => writeFileSync(join(agentDir, "sova", "peers.json"), JSON.stringify({ version: 1, self: { id }, peers: [] })), env: { SOVA_LOGIN_RETURN_DRAIN_MS: String(DRAIN_MS), SOVA_CLAUDE_POOL_TICK_MS: "300" } });
  [A, B] = await Promise.all([boot("a"), boot("b")]);
  const aPin = (await ok(A, "POST", "/api/mesh/lan/key")).fingerprint as string;
  const bPin = (await ok(B, "POST", "/api/mesh/lan/key")).fingerprint as string;
  const relayPort = await freePort();
  await ok(A, "PUT", "/api/mesh/lan/relay", { relay: { host: "127.0.0.1", port: relayPort } });
  pairA = () => ok(A, "POST", "/api/mesh/lan/pairings", { id: "b", label: "Copy B", role: "accept", pin: bPin, grant: "sessions" });
  pairB = async (id) => {
    await ok(B, "POST", "/api/mesh/lan/pairings", { id, label: "Copy A", role: "dial", pin: aPin, host: "127.0.0.1", port: relayPort });
    await ok(B, "PUT", "/api/mesh/access", { peer: id, grant: { preset: "sessions" } });
  };
  await pairA();
  await pairB("a");
  await linked();
  // Learn each computer's caller as the other records it: reservations on (no group yet), a chat started across.
  await ok(A, "PUT", R, { on: true });
  await ok(B, "PUT", R, { on: true });
  await until("B starts a chat on A", async () => (await call(B, "POST", "/peer/a/api/sessions", { cwd: A.work })).status === 201);
  await until("A starts a chat on B", async () => (await call(A, "POST", "/peer/b/api/sessions", { cwd: B.work })).status === 201);
  bOnA = newestStarter(A);
  aOnB = newestStarter(B);
  assert.match(bOnA, /^peer:/);
  assert.match(aOnB, /^peer:/);
}, { timeout: 240_000 });

after(async () => {
  await Promise.all([A?.stop(), B?.stop()]);
});

/** `from` moves a new login to `to` (its peer id there `peer`), refused first, then accepted and taken back. */
async function both(from: HermeticServer, to: HermeticServer, peer: string, fromCaller: string, name: string): Promise<void> {
  const id = await addLogin(from, name);
  const move = (group: string) => call(from, "POST", `/api/claude/accounts/${id}/hand-over`, { peer, group });
  const nothingStored = async (why: string) => {
    assert.equal((await loginsOf(to)).some((l) => l.id === id), false, `${why}: nothing stored there`);
    assert.equal(existsSync(join(to.agentDir, "claude-accounts", id)), false, `${why}: no files there`);
    assert.equal((await loginsOf(from)).some((l) => l.id === id), true, `${why}: still here`);
  };
  assert.equal((await call(from, "POST", `/api/claude/accounts/${id}/hand-over`, { peer })).status, 400, "a group is named");
  await ok(to, "PUT", R, { on: false });
  const off = await move("g");
  assert.deepEqual([off.status, off.json().code], [409, "reservations-off"]);
  await nothingStored("off");
  await ok(to, "PUT", R, { on: true });
  const none = await move("g");
  assert.deepEqual([none.status, none.json().code], [409, "not-in-group"]);
  await nothingStored("no such group");
  await ok(to, "PUT", `${R}/groups/g`, { label: "Group G", callers: ["peer:someone-else"] });
  const other = await move("g");
  assert.deepEqual([other.status, other.json().code], [409, "not-in-group"]);
  await nothingStored("a group that doesn't list it");

  await ok(to, "PUT", `${R}/groups/g`, { label: "Group G", callers: [fromCaller] });
  const moved = await ok(from, "POST", `/api/claude/accounts/${id}/hand-over`, { peer, group: "g" });
  assert.equal(moved.handedOver.group, "g");
  const there = (await loginsOf(to)).find((l) => l.id === id);
  assert.deepEqual(there?.reservedFor, { group: "g", label: "Group G" }, "reserved there from its arrival");
  const here = await ok(from, "GET", "/api/claude/accounts");
  assert.equal(here.logins.some((l: { id: string }) => l.id === id), false, "gone from here");
  assert.deepEqual(here.handedOver.map((h: { id: string; group: string; peer: string }) => [h.id, h.group, h.peer]), [[id, "g", peer]]);
  assert.equal("handOver" in here, false);
  assert.ok(!JSON.stringify(here).includes("fake"), "no credential in the answer");

  assert.deepEqual(await ok(from, "POST", `/api/claude/accounts/${id}/take-back`, {}), { ok: true });
  assert.equal((await loginsOf(from)).some((l) => l.id === id), true, "back here");
  await until("its copy there dropped", async () => !(await loginsOf(to)).some((l) => l.id === id));
  assert.equal((await ok(from, "GET", "/api/claude/accounts")).handedOver, undefined, "the note is gone");
  assert.equal((await ok(to, "GET", R)).reserved.claude?.[id], undefined, "and its reservation there");
}

describe("moving a login between two plain linked Sovas", { timeout: 240_000 }, () => {
  test("B to A: refused with nothing stored until A's group lists B; then moved, reserved, and taken back", async () => {
    await both(B, A, "a", bOnA, "bee");
  });
  test("A to B: the same the other way", async () => {
    await both(A, B, "b", aOnB, "ay");
  });
});

describe("taking a login back while it is in use there", { timeout: 240_000 }, () => {
  const takeBack = (id: string) => call(B, "POST", `/api/claude/accounts/${id}/take-back`, {});
  const loginDirOn = (hs: HermeticServer, id: string) => join(hs.agentDir, "claude-accounts", id);
  const has = async (hs: HermeticServer, id: string) => (await loginsOf(hs)).some((l) => l.id === id);
  /** Whether A's chats could take it: there, and not set aside. */
  const worksOnA = async (id: string) => (await has(A, id)) && readLeaving(A.agentDir, id) === undefined;
  /** A login of B's, moved to A. */
  async function moved(name: string): Promise<string> {
    const id = await addLogin(B, name);
    await ok(B, "POST", `/api/claude/accounts/${id}/hand-over`, { peer: "a", group: "g" });
    return id;
  }
  /** A reply running on login `id` at A until the returned function ends it: its process's lease, rewritten each second. */
  function reply(id: string, children: number[] = []): () => void {
    const dir = join(loginDirOn(A, id), ".sova-leases");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${process.pid}.json`);
    const write = () => writeFileSync(file, JSON.stringify({ v: 1, owner: process.pid, users: 1, busy: 1, children, lastActiveAt: Date.now(), at: Date.now() }));
    write();
    const timer = setInterval(write, 1_000);
    return () => {
      clearInterval(timer);
      rmSync(file, { force: true });
    };
  }
  before(async () => {
    await ok(A, "PUT", R, { on: true, groups: [{ id: "g", label: "Group G", callers: [bOnA] }] });
  });

  test("a reply longer than one call waits, ends by itself, then the login comes back; one that goes on is stopped at the drain's end", async () => {
    const [long, endless] = [await moved("long"), await moved("endless")];
    const endLong = reply(long);
    // A Claude process on the login, as the lease and its environment name it.
    const bin = join(A.scratch, "claude");
    symlinkSync(process.execPath, bin);
    const child = spawn(bin, ["-e", "setInterval(() => {}, 1000)"], { env: { PATH: process.env.PATH, CLAUDE_CONFIG_DIR: loginDirOn(A, endless) }, stdio: "ignore" });
    const stopped = new Promise<string | null>((done) => child.once("exit", (_code, signal) => done(signal)));
    const endEndless = reply(endless, [child.pid!]);
    void stopped.then(endEndless);
    try {
      const began = Date.now();
      const back = [takeBack(long), takeBack(endless)];
      setTimeout(endLong, 22_000);
      await until("the login set aside at A", async () => readLeaving(A.agentDir, long) !== undefined);
      assert.deepEqual([await has(A, long), await has(B, long)], [true, false], "not here before its reply ended");
      const [first, second] = await Promise.all(back);
      assert.deepEqual([first!.status, first!.text], [200, '{"ok":true}']);
      assert.deepEqual([second!.status, second!.text], [200, '{"ok":true}']);
      assert.equal(await stopped, "SIGTERM");
      assert.ok(Date.now() - began >= DRAIN_MS, "never before the drain's end");
      for (const id of [long, endless]) {
        assert.deepEqual([await has(B, id), await has(A, id)], [true, false]);
        assert.equal(existsSync(loginDirOn(A, id)), false, "no copy left there");
      }
    } finally {
      endLong();
      endEndless();
      child.kill("SIGKILL");
    }
  });

  test("the other Sova restarts meanwhile, and Take Back is pressed twice: the one take-back goes on, and both answers say it came back", async () => {
    const id = await moved("restart");
    const end = reply(id);
    try {
      const presses = [takeBack(id), takeBack(id)];
      await until("the login set aside at A", async () => readLeaving(A.agentDir, id) !== undefined);
      await A.restart();
      assert.notEqual(readLeaving(A.agentDir, id), undefined, "still set aside");
      end();
      for (const r of await Promise.all(presses)) assert.deepEqual([r.status, r.text], [200, '{"ok":true}']);
      assert.deepEqual([await has(B, id), await has(A, id)], [true, false]);
    } finally {
      end();
    }
  });

  test("the files can't be stored here: refused, nothing of them kept, and the login works there again; then taken back", async () => {
    const id = await moved("store");
    writeFileSync(loginDirOn(B, id), "in the way");
    const failed = await takeBack(id);
    assert.deepEqual([failed.status, failed.json()], [409, { code: "refused", error: "Its sign-in couldn't be stored on this computer." }]);
    await until("the login working at A again", () => worksOnA(id));
    assert.deepEqual([existsSync(loginDirOn(B, id)), await has(B, id)], [false, false]);
    assert.equal((await takeBack(id)).status, 200);
    assert.equal(await has(B, id), true);
  });

  test("stopped between storing it and noting so: the next take-back asks only for its release, never for the old files again", async () => {
    const id = await moved("note");
    const file = join(B.agentDir, "sova", "claude-handed-over.json");
    const note = readFileSync(file, "utf8");
    assert.equal((await takeBack(id)).status, 200);
    writeFileSync(join(loginDirOn(B, id), ".credentials.json"), '{"claudeAiOauth":{"accessToken":"fake-newer"}}');
    writeFileSync(file, note); // as it stood before the take-back
    assert.deepEqual((await takeBack(id)).json(), { ok: true });
    assert.equal(readFileSync(join(loginDirOn(B, id), ".credentials.json"), "utf8").includes("fake-newer"), true);
    assert.equal((await ok(B, "GET", "/api/claude/accounts")).handedOver, undefined, "and the note is gone");
  });

  test("reservations off there, the login in that Sova's own pool: taken back from a chat's reply, and no trace of it stays, across a restart", async () => {
    const id = await moved("off");
    const inPool = async () => ((await ok(A, "GET", "/api/claude/accounts")).pool?.logins as Array<{ id: string }> | undefined)?.some((l) => l.id === id);
    await ok(A, "PUT", R, { on: false });
    await A.restart(); // a start puts every login here in its pool
    await until("the login in A's pool", inPool);
    await linked();
    const end = reply(id);
    try {
      const back = takeBack(id);
      await until("the login set aside at A", async () => readLeaving(A.agentDir, id) !== undefined);
      assert.equal(await has(B, id), false);
      end();
      const r = await back;
      assert.deepEqual([r.status, r.text], [200, '{"ok":true}']);
    } finally {
      end();
    }
    for (const when of ["after the release", "after a restart"]) {
      assert.deepEqual([await has(B, id), await has(A, id), await inPool(), existsSync(loginDirOn(A, id))], [true, false, false, false], when);
      if (when === "after the release") await A.restart();
    }
    assert.equal((await ok(A, "GET", R)).reserved.claude?.[id], undefined);
    // Moved there again: the pool's record of it gone doesn't cost the new copy (several of its passes later).
    await ok(A, "PUT", R, { on: true });
    await linked();
    await ok(B, "POST", `/api/claude/accounts/${id}/hand-over`, { peer: "a", group: "g" });
    await sleep(1_500);
    assert.deepEqual([await has(A, id), existsSync(join(loginDirOn(A, id), ".credentials.json"))], [true, true]);
    assert.equal((await takeBack(id)).status, 200);
  });

  test("that Sova has another computer as its mover: refused, naming that Sova, and it works there still", async () => {
    const id = await moved("mover");
    const record = join(A.agentDir, "login-reservations.json");
    const good = readFileSync(record, "utf8");
    const r = JSON.parse(good);
    assert.equal(r.broughtBy[id], bOnA);
    writeFileSync(record, JSON.stringify({ ...r, broughtBy: { ...r.broughtBy, [id]: "peer:someone-else" } }));
    const refused = await takeBack(id);
    assert.deepEqual([refused.status, refused.json()], [409, { code: "not-mover", error: "Only the computer that moved this login to Copy A can take it back." }]);
    assert.equal(await worksOnA(id), true);
    writeFileSync(record, good);
    assert.equal((await takeBack(id)).status, 200);
  });

  test("a link that shares logins both ways: refused before anything stops; shared one way, it moves; shared again after, each side keeps the copy it has", async () => {
    const share = async (bToA: boolean, aToB: boolean) => {
      await ok(B, "PUT", "/api/mesh/access", { peer: "a", grant: { preset: "sessions", caps: { "sync.logins": bToA } } });
      await ok(A, "PUT", "/api/mesh/access", { peer: "b", grant: { preset: "sessions", caps: { "sync.logins": aToB } } });
    };
    const poolOf = async (hs: HermeticServer) => (await ok(hs, "GET", "/api/claude/accounts")).pool.logins as Array<{ id: string; label?: string; holder: { device: string } }>;
    /** The two pools exchange their documents: a name given at B is read at A. */
    const met = async (name: string) => {
      await ok(B, "PATCH", `/api/claude/accounts/${other}`, { label: name });
      await until(`${name} at A`, async () => (await poolOf(A)).some((l) => l.id === other && l.label === name));
      await sleep(1_500); // several passes of each pool
    };
    const other = await addLogin(B, "other");
    const id = await addLogin(B, "shared");
    const move = () => call(B, "POST", `/api/claude/accounts/${id}/hand-over`, { peer: "a", group: "g" });
    await share(true, true);
    await met("one pool");
    const lease = join(loginDirOn(B, id), ".sova-leases", `${process.pid}.json`);
    mkdirSync(join(loginDirOn(B, id), ".sova-leases"), { recursive: true });
    const credentials = readFileSync(join(loginDirOn(B, id), ".credentials.json"), "utf8");
    const reservedBefore = JSON.stringify((await ok(A, "GET", R)).reserved);
    writeFileSync(lease, JSON.stringify({ v: 1, owner: process.pid, users: 1, busy: 1, children: [], lastActiveAt: Date.now(), at: Date.now() }));
    const began = Date.now();
    const refused = await move();
    assert.deepEqual([refused.status, refused.json()], [409, {
      code: "shares-logins",
      error: "This computer and Copy A share logins, so both already use one pool of Claude logins and a login can't be moved between them. On the Mesh page, turn off Sync logins for Copy A first, then move it.",
    }]);
    assert.ok(Date.now() - began < 5_000, "at once: the reply running on it isn't waited for");
    assert.deepEqual([await has(B, id), readLeaving(B.agentDir, id), readFileSync(join(loginDirOn(B, id), ".credentials.json"), "utf8"), (await poolOf(B)).some((l) => l.id === id)], [true, undefined, credentials, true], "works here as before");
    assert.deepEqual([await has(A, id), existsSync(loginDirOn(A, id)), JSON.stringify((await ok(A, "GET", R)).reserved)], [false, false, reservedBefore], "nothing there");
    rmSync(lease);
    // What the refusal says to do. A still grants its side: nothing passes one way.
    await share(false, true);
    const went = await move();
    assert.equal(went.status, 200, went.text);
    await sleep(1_500);
    const there = () => existsSync(join(loginDirOn(A, id), ".credentials.json"));
    const here = () => existsSync(join(loginDirOn(B, id), ".credentials.json"));
    assert.deepEqual([there(), here()], [true, false], "moved, and A's pool, which knew it as B's, keeps it");
    // And one A's pool never heard of, moved while nothing was shared.
    await share(false, false);
    const unknown = await moved("unheard");
    assert.equal((await poolOf(A)).some((l) => l.id === unknown), false);
    await share(true, true);
    await met("one pool again");
    assert.deepEqual([there(), here(), existsSync(join(loginDirOn(A, unknown), ".credentials.json"))], [true, false, true], "B's word that they are gone reached A: A keeps them");
    assert.deepEqual((await poolOf(B)).filter((l) => l.id === id || l.id === unknown).map((l) => l.holder.device), ["a", "a"], "and B reads them as A's");
    assert.equal((await takeBack(id)).status, 200);
    await met("after the take-back");
    assert.deepEqual([there(), here(), await has(B, id)], [false, true, true], "and so does B once it is back");
    await share(false, false);
  });

  test("its group removed there: still reserved, named in words, and its computer takes it back; another is removed there", async () => {
    const [id, gone] = [await moved("orphan"), await moved("gone")];
    await ok(A, "DELETE", `${R}/groups/g`);
    for (const l of [id, gone]) assert.deepEqual((await loginsOf(A)).find((x) => x.id === l)?.reservedFor, { group: "g", label: "a group that was removed" });
    assert.equal((await takeBack(id)).status, 200);
    assert.deepEqual([await has(B, id), await has(A, id)], [true, false]);
    await ok(A, "DELETE", `/api/claude/accounts/${gone}`);
    assert.equal((await ok(A, "GET", R)).reserved.claude?.[gone], undefined);
  });

  // Last: it leaves the two linked under another peer id.
  test("unlinked since: the list and Take Back say which Sova, and to link again; the same computer linked again, under its old peer id or a new one, takes it back", async () => {
    await ok(A, "PUT", R, { on: true, groups: [{ id: "g", label: "Group G", callers: [bOnA] }] });
    const [first, second] = [await moved("unlinked-one"), await moved("unlinked-two")];
    const listed = async () => Object.fromEntries(((await ok(B, "GET", "/api/claude/accounts")).handedOver ?? []).map((h: { id: string; peer: string; unlinked?: true }) => [h.id, [h.peer, h.unlinked]]));
    const refused = async () => {
      assert.deepEqual((await listed())[second], ["a", true]);
      const r = await takeBack(second);
      assert.deepEqual([r.status, r.json()], [409, { code: "peer-offline", error: "This computer is no longer linked to Copy A. Link this same computer to it again, then take the login back." }]);
    };
    assert.deepEqual((await listed())[second], ["a", undefined]);
    for (const [id, as] of [[first, "a"], [second, "copy-a"]] as const) {
      // Both sides drop the link, the only one either has: no mesh at all is left here.
      await ok(B, "DELETE", "/api/mesh/lan/pairings/a");
      await ok(A, "DELETE", "/api/mesh/lan/pairings/b");
      assert.equal((await ok(B, "GET", "/api/claude/accounts")).pool, undefined, "the mesh is off");
      await refused();
      if (as !== "a") {
        // Another computer linked meanwhile: the mesh is on, and that Sova still isn't linked.
        await ok(B, "POST", "/api/mesh/lan/pairings", { id: "other", label: "Other", role: "accept", pin: "AB".repeat(16) });
        await refused();
        await ok(B, "DELETE", "/api/mesh/lan/pairings/other");
      }
      await pairA();
      await pairB(as);
      await linked(as);
      assert.deepEqual((await listed())[id], [as, undefined]);
      const back = await takeBack(id);
      assert.deepEqual([back.status, back.text], [200, '{"ok":true}']);
      assert.deepEqual([await has(B, id), await has(A, id), (await listed())[id]], [true, false, undefined]);
    }
  });
});
