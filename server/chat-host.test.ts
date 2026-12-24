// Run: pnpm test -- server/chat-host.test.ts. The router that decides where an ordinary chat runs
// (§app.chat-processes/surface), over a fake driver: each "unit" is a chat-runtime host in this
// process, linked to the router over an in-memory stream pair (the unit tier opens no sockets). On a
// throwaway PI_CODING_AGENT_DIR with no credentials: no model is ever called.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Duplex } from "node:stream";
import { after, afterEach, test } from "node:test";
import { CHAT_WIRE_PROTO, CHAT_WIRE_MIN_PROTO, DEFAULT_RUNTIME_SETTINGS, type ExitCause } from "../shared/chat-runtime-wire";
import type { StartBoostCpu } from "./chat-host";

const agentDir = mkdtempSync(join(tmpdir(), "sova-chat-host-router-"));
process.on("exit", () => rmSync(agentDir, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = agentDir; // before chat-manager computes its paths
const sessionsDir = join(agentDir, "sessions", "--tmp-chathost-router--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
const cwd = join(agentDir, "cwd");
mkdirSync(cwd, { recursive: true });

const { ChatHostRouter, NoProcess, workerStartError } = await import("./chat-host");
const { SlowStartError, START_BUDGET_MS } = await import("./chat-runtime/start-budget");
const { ChatRuntimeHost } = await import("./chat-runtime/host");
const { Link, awaitFrame } = await import("./chat-runtime/link");
const { FakeDriver } = await import("./chat-runtime/fake-driver");
const { ChatSupervisor } = await import("./chat-runtime/supervisor");
const { activeConfigFailure, BusyError, ConfigError, disposeAllChats, serverToolSpec } = await import("./chat-manager");
const { canonicalPath } = await import("./paths");
const { targetDir } = await import("./targets");
// Start times as on Linux (/proc); on macOS none (no ps spawned: the unit tier forbids it), so locks read by pid alone.
const { procStart, setProcStartForTest } = await import("./chat-runtime/writer-lock");
setProcStartForTest((pid) => procStart(pid, "linux"));
const { PROFILE_ENTRY } = await import("../shared/profiles");
const { LINK_MEMBER_ENTRY } = await import("../shared/mesh-links");
const { CHAT_CLOSED_CLOSE_CODE } = await import("../shared/protocol");
const { isPermanentClose } = await import("../src/lib/socket");
const { UNREACHABLE } = await import("./chat-handle-remote");
const { ArchivedError } = await import("./chat-handle");
const { setArchived } = await import("./archived-sessions");

after(async () => {
  await disposeAllChats();
});

let n = 0;
/** A session file, older than the 120 s foreign-write window unless `fresh`. */
function session(o: { extra?: object[]; fresh?: boolean } = {}): { path: string; id: string } {
  const id = `01a0-rt${n}`;
  const path = join(sessionsDir, `2026-10-12T00-00-0${n}-000Z_${id}.jsonl`);
  n++;
  const lines = [
    { type: "session", version: 3, id, timestamp: "2026-10-12T00:00:00.000Z", cwd },
    { type: "message", id: "u1", parentId: null, timestamp: "2026-10-12T00:00:01.000Z", message: { role: "user", content: [{ type: "text", text: "first ask" }] } },
    { type: "message", id: "a1", parentId: "u1", timestamp: "2026-10-12T00:00:02.000Z", message: { role: "assistant", content: [{ type: "text", text: "first answer" }], provider: "zai", model: "glm-5.3", stopReason: "stop" } },
    ...(o.extra ?? []),
  ];
  writeFileSync(path, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  if (!o.fresh) {
    const old = new Date(Date.now() - 10 * 60_000);
    utimesSync(path, old, old);
  }
  return { path: canonicalPath(path), id };
}

/** Two ends of an in-memory stream, as a connected socket pair. `later`: each write lands on the
    other end on a later turn, as over a socket, so a frame answered at once doesn't re-enter the
    link that is still reading the frame before it. */
function pair(later = false): [Duplex, Duplex] {
  const ends: Duplex[] = [];
  for (let i = 0; i < 2; i++)
    ends.push(
      new Duplex({
        allowHalfOpen: false, // as a socket: one end closing closes the other
        read() {},
        write(chunk, _enc, cb) {
          if (later) setImmediate(() => ends[1 - i]!.push(chunk));
          else ends[1 - i]!.push(chunk);
          cb();
        },
        final(cb) {
          if (later) setImmediate(() => ends[1 - i]!.push(null));
          else ends[1 - i]!.push(null);
          cb();
        },
      }),
    );
  return [ends[0]!, ends[1]!];
}

const quiet = () => {};
let epoch = 1_000;

/** A router over a fake driver whose started units answer as chat-runtime hosts in this process. */
type ResumeCall = { path: string; since: number; done?: () => void };

/** The Bun chat processes run on, on either runtime (the fake driver runs nothing): a test of the
    router never depends on the server's own runtime, which on Node has none (a case passes its own). */
const anyBun = () => process.execPath;

/** What each test made, ended after it: no router, chat host, link or interval outlives its test. */
const made = { routers: [] as { detach(): void }[], hosts: [] as InstanceType<typeof ChatRuntimeHost>[], links: [] as { close(): void }[] };
afterEach(async () => {
  for (const r of made.routers.splice(0)) r.detach();
  for (const l of made.links.splice(0)) l.close();
  await new Promise((r) => setImmediate(r));
  await Promise.all(made.hosts.splice(0).map((h) => h.close("operator", { dispose: true }).catch(() => {})));
});

type Connect = typeof import("./chat-runtime/link").connectLink;
/** The agents' CPU as a start sees it, recorded instead of systemd (server/agent-cpu.ts boostStart & co). */
function fakeCpu(): { cpu: StartBoostCpu; calls: string[]; resets: string[][] } {
  const calls: string[] = [];
  const resets: string[][] = [];
  return {
    calls,
    resets,
    cpu: {
      boostStart: async (unit) => void calls.push(`boost ${unit}`),
      endStartBoost: async (unit) => void calls.push(`end ${unit}`),
      resetStartBoosts: async (units) => void resets.push([...units]),
    },
  };
}
/** `wrap`: the router's connect seen through it (a link that misbehaves). */
/** `sup`: the supervisor's own knobs (its clock, idle time, exit wait). */
/** `deps`: the router's test-only waits; `openTrail`: each in-process chat host's open trail. */
function setup(o: { bun?: string | null; build?: string; gen?: { id: string; dir: string; live: boolean }; resumes?: ResumeCall[]; wrap?: (c: Connect) => Connect; sup?: { now?: () => number; idleMs?: number; exitWaitMs?: number; cpuSeconds?: (pid: number) => number | null; isChatProcess?: (pid: number, who?: { chatId: string; unit: string }) => boolean }; later?: boolean; deps?: { bootWaitMs?: number; openWaitMs?: number; slowStartMs?: number; startBudgetMs?: number; cpuSampleMs?: number; cpuWindowMs?: number; busyRefusedMs?: number; relinkForMs?: number }; openTrail?: ConstructorParameters<typeof ChatRuntimeHost>[0]["openTrail"]; cpu?: StartBoostCpu } = {}) {
  const driver = new FakeDriver();
  // Its own records and socket paths: a later router takes back only these units.
  const dir = mkdtempSync(join(agentDir, "sup-"));
  // The fake driver's pids are no real process's (and a unit test runs no ps).
  const supervisor = { registryDir: () => join(dir, "registry"), deathsFile: () => join(dir, "deaths.jsonl"), socketPath: (id: string, suffix?: string) => join(dir, `${id}${suffix ?? ""}.sock`), isChatProcess: () => false };
  const hosts = new Map<string, InstanceType<typeof ChatRuntimeHost>>();
  /** Per chat, as serveLink keeps them: the highest controller epoch seen, and the link in control. */
  const control = new Map<string, { epoch: number; link: InstanceType<typeof Link> | null }>();
  const startOf = new Map<string, unknown>();
  const exits: ExitCause[] = [];
  let connects = 0;
  const connect = (async (sock: string, opts: { epoch: number; build: string; since: number | null; settings: never }) => {
    connects++;
    // The latest start on this socket: a new start is a new process (its own controller epoch).
    const spec = [...driver.started].reverse().find((s) => s.env.SOVA_CHAT_SOCK === sock);
    if (!spec || !driver.table.has(spec.unit)) throw new Error(`nothing listens on ${sock}`);
    let host = hosts.get(sock);
    if (!host || startOf.get(sock) !== spec) {
      startOf.set(sock, spec);
      control.delete(sock);
      host = new ChatRuntimeHost({ path: spec.env.SOVA_CHAT_PATH!, sessionId: spec.env.SOVA_CHAT_ID!, unit: spec.unit, build: opts.build, startedAt: 1, exit: (c) => exits.push(c), log: quiet, tickMs: 60_000, ...(o.openTrail ? { openTrail: o.openTrail } : {}) });
      hosts.set(sock, host);
      made.hosts.push(host);
    }
    const [a, b] = pair(o.later);
    const runtimeEnd = new Link(a as never, { log: quiet });
    const link = new Link(b as never, { log: quiet });
    made.links.push(runtimeEnd, link);
    const hello = { t: "hello" as const, proto: CHAT_WIRE_PROTO, minProto: CHAT_WIRE_MIN_PROTO, epoch: 0, ...host.hello() };
    // The control reaches the chat later, as over a socket: after the caller is listening.
    const h = host;
    setImmediate(() => {
      // serveLink's rule: a stale epoch, or an equal one while its controller is linked, is refused.
      const c = control.get(sock) ?? { epoch: 0, link: null };
      control.set(sock, c);
      if (opts.epoch < c.epoch) return runtimeEnd.close({ reason: "closed" }, { t: "refuse", reason: "stale-epoch", message: `epoch ${opts.epoch} is below ${c.epoch}` });
      if (opts.epoch === c.epoch && c.link?.isOpen) return runtimeEnd.close({ reason: "closed" }, { t: "refuse", reason: "busy-controller", message: `epoch ${c.epoch} already controls this chat` });
      c.epoch = opts.epoch;
      const before = c.link;
      c.link = runtimeEnd;
      if (before?.isOpen) before.close({ reason: "replaced" });
      h.onControl(runtimeEnd, { t: "control", proto: CHAT_WIRE_PROTO, epoch: opts.epoch, serverPid: 1, serverStartedAt: 1, build: opts.build, since: opts.since, settings: opts.settings });
    });
    return { link, hello };
  }) as never;
  // A crash resume, recorded (never sent: its 5 s wait is the test's to end, or a server stop's), in
  // every test: the real one would act on the shared in-flight markers.
  const resumes = o.resumes ?? [];
  const resumeCrashed = (path: string, since: number, _before: unknown, done?: () => void) => void resumes.push({ path, since, ...(done ? { done } : {}) });
  const router = new ChatHostRouter(++epoch, o.build ?? "b1", { driver, connect: o.wrap ? o.wrap(connect) : connect, supervisor: { ...supervisor, ...o.sup }, bun: "bun" in o ? () => o.bun ?? null : anyBun, ...(o.gen ? { gen: o.gen } : {}), resumeCrashed, ...(o.cpu ? { cpu: o.cpu } : {}), ...o.deps });
  made.routers.push(router);
  // The next server: a router over the same units (a restart), with a higher epoch.
  // `delayMs`: each of its connects takes that long first (a slow take-back).
  const again = (delayMs = 0) => {
    const next = new ChatHostRouter(++epoch, "b1", {
      driver,
      connect: delayMs ? (((sock: string, opts: never) => new Promise((r) => setTimeout(r, delayMs)).then(() => (connect as (s: string, o: never) => Promise<unknown>)(sock, opts))) as never) : connect,
      supervisor,
      bun: anyBun,
      resumeCrashed,
      ...(o.cpu ? { cpu: o.cpu } : {}),
    });
    made.routers.push(next);
    return next;
  };
  return { router, driver, hosts, exits, connects: () => connects, again, connect: connect as typeof import("./chat-runtime/link").connectLink, supervisor };
}

test("an ordinary chat runs in a process of its own; a link member is ordinary", async () => {
  const t = setup();
  const s = session();
  const h = await t.router.acquire(s.path, false);
  assert.ok(h, "a remote handle");
  assert.equal(h.where, "process");
  assert.equal(t.driver.started.length, 1);
  assert.equal(t.driver.started[0]!.env.SOVA_CHAT_PATH, s.path);
  assert.equal(t.router.get(s.path), h);
  assert.deepEqual(t.router.all(), [h]);
  // Acquired again: the same process, no second unit.
  assert.equal(await t.router.acquire(s.path, false), h);
  assert.equal(t.driver.started.length, 1);

  const member = session({ extra: [{ type: "custom", id: "lm", parentId: "a1", timestamp: "2026-10-12T00:00:03.000Z", customType: LINK_MEMBER_ENTRY, data: { v: 1 } }] });
  const m = await t.router.acquire(member.path, false);
  assert.equal(m?.where, "process");
  assert.equal(t.driver.started.length, 2);
  t.router.detach();
});

/** A tab on chat `h`, as the server holds it (attach in this process would run the pane's whole
    greeting through the in-memory link at once), and the chat's state as it reports it: `quiet`,
    with that tab attached. */
function paneOn(router: unknown, h: unknown, client: { send(m: unknown): void; close(code?: number): void }, quiet = true): void {
  const handle = h as { clients: Map<string, unknown>; ids: Map<unknown, string>; mirror: { quiet: { quiet: boolean; clients: number; since: number } } };
  handle.clients.set("k1", client);
  handle.ids.set(client, "k1");
  handle.mirror = { ...handle.mirror, quiet: { ...handle.mirror.quiet, quiet, clients: 1, since: Date.now() } };
  (router as { hooks: { state(h: unknown): void } }).hooks.state(h);
}

test("idle stop: a quiet chat with a tab attached closes after the idle time; the tab is told it closed, and only its next open starts the chat again", async () => {
  // The supervisor's clock, moved on by hand (its waits still pass in real time).
  let ahead = 0;
  const t = setup({ later: true, sup: { now: () => Date.now() + ahead, idleMs: 30 * 60_000, exitWaitMs: 50 } });
  const sup = (t.router as unknown as { sup: InstanceType<typeof ChatSupervisor> }).sup;
  const s = session();
  const h = await t.router.acquire(s.path, false);
  const got: { type: string; code?: string; reason?: string }[] = [];
  const closes: number[] = [];
  // A tab attached, as ws.ts attaches one; the chat reports its state with it attached.
  h.attach({ wire: 2, send: (m) => void got.push(m as never), close: (code) => void closes.push(code ?? 0) });
  const said = () => (h as unknown as { mirror: { quiet: { quiet: boolean; clients: number } } }).mirror.quiet;
  for (let i = 0; i < 50 && said().clients !== 1; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(said().clients, 1, "the chat says the tab is attached");
  assert.equal(said().quiet, true);
  assert.ok(got.some((m) => m.type === "hello"), "the tab had its hello");
  // 29 minutes on: still running.
  ahead += 29 * 60_000;
  await sup.tick();
  assert.deepEqual(t.exits, []);
  assert.equal(t.router.get(s.path), h);
  // 31: asked to close, it accepts though the tab is attached.
  ahead += 2 * 60_000;
  await sup.tick();
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(t.exits, ["idle"]);
  assert.equal(t.router.get(s.path), undefined, "the router is done with it");
  // The tab: told it closed, never told to reconnect; its socket closed by the server.
  assert.deepEqual(got.filter((m) => m.type === "closed" || m.type === "error"), [{ type: "closed", reason: "idle" }]);
  assert.deepEqual(closes, [CHAT_CLOSED_CLOSE_CODE], "a code no tab retries: an older bundle, which doesn't know `closed`, stays down too");
  assert.ok(isPermanentClose(CHAT_CLOSED_CLOSE_CODE));
  // Nothing starts it again on its own.
  ahead += 60 * 60_000;
  await sup.tick();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(t.driver.started.length, 1, "no second process");
  // The tab's send opens it again (ws.ts acquires on its connect, then hands the message on): one new process.
  const again = await t.router.acquire(s.path, false);
  assert.notEqual(again, h);
  assert.equal(t.driver.started.length, 2);
  t.router.detach();
});

test("archive: a tab on the chat is told it closed, never to reconnect (which would start the archived chat again)", async () => {
  const t = setup({ later: true });
  const s = session();
  const h = await t.router.acquire(s.path, false);
  const got: { type: string; code?: string; reason?: string }[] = [];
  const closes: number[] = [];
  h.attach({ wire: 2, send: (m) => void got.push(m as never), close: (code) => void closes.push(code ?? 0) });
  for (let i = 0; i < 50 && !got.some((m) => m.type === "hello"); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(got.some((m) => m.type === "hello"), "the tab had its hello");
  // As archiveSession closes it (sessions-index.ts).
  assert.equal(await t.router.close(s.path, "Session archived; its runtime was closed.", { quiet: "archived" }), true);
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(t.exits, ["archived"]);
  assert.deepEqual(got.filter((m) => m.type === "closed" || m.type === "error"), [{ type: "closed", reason: "archived" }], "no `reloaded`: a tab that reconnects reopens the chat");
  assert.deepEqual(closes, [CHAT_CLOSED_CLOSE_CODE], "a code no tab retries: an older bundle, which doesn't know `closed`, stays down too");
  assert.ok(isPermanentClose(CHAT_CLOSED_CLOSE_CODE));
  assert.equal(t.router.get(s.path), undefined);
  assert.equal(t.driver.started.length, 1);
  // The tab reconnects anyway (an older build, a reload): archived, so it is refused and nothing starts.
  setArchived(s.id, true);
  await assert.rejects(t.router.acquire(s.path, false), ArchivedError);
  assert.equal(t.driver.started.length, 1, "no second process after the archive");
  t.router.detach();
});

test("archive: a chat archived while it is still starting ends closed the moment its start is done; no handle is left", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const t = setup({ later: true, wrap: (c) => (async (sock: string, opts: never) => (await gate, (c as (s: string, o: never) => Promise<unknown>)(sock, opts))) as never });
  const s = session();
  const opening = t.router.acquire(s.path, false).then(
    () => "opened",
    (err: unknown) => err,
  );
  for (let i = 0; i < 50 && t.driver.started.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(t.driver.started.length, 1, "its start is in flight");
  // As markArchived does: the mark, then the close, which finds nothing to close yet.
  setArchived(s.id, true);
  assert.equal(await t.router.close(s.path, "Session archived; its runtime was closed.", { quiet: "archived" }), false);
  release();
  const out = await opening;
  assert.ok(out instanceof ArchivedError, `the open is refused as archived: ${String(out)}`);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(t.router.get(s.path), undefined, "no handle remains");
  assert.deepEqual(t.exits, ["archived"], "its process was closed, as an archive");
  assert.equal((t.router as unknown as { remotes: Map<string, unknown> }).remotes.has(s.path), false);
  t.router.detach();
});

test("scratch Delete while the chat is still starting is refused as working; once started, Delete closes it and no handle is left", async () => {
  const { setChatRouter } = await import("./chat-handle");
  const { deleteScratchSession } = await import("./sessions-index");
  const { markScratch } = await import("./scratch-sessions");
  const { SCRATCH_WORKING } = await import("../shared/scratch-sessions");
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const t = setup({ later: true, wrap: (c) => (async (sock: string, opts: never) => (await gate, (c as (s: string, o: never) => Promise<unknown>)(sock, opts))) as never });
  setChatRouter(t.router as never);
  try {
    const s = session();
    markScratch(s.id);
    const opening = t.router.acquire(s.path, false).then(
      () => "opened",
      (err: unknown) => err,
    );
    for (let i = 0; i < 50 && t.driver.started.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(t.driver.started.length, 1, "its start is in flight");
    assert.deepEqual(await deleteScratchSession(s.path), { ok: false, status: 409, error: SCRATCH_WORKING });
    assert.equal(existsSync(s.path), true, "nothing went");
    release();
    assert.equal(await opening, "opened");
    assert.deepEqual(await deleteScratchSession(s.path), { ok: true, id: s.id });
    assert.equal(t.router.get(s.path), undefined, "no handle remains");
    assert.equal(existsSync(s.path), false);
  } finally {
    setChatRouter(null);
    t.router.detach();
  }
});

test("archive: a chat left running while archived is closed quietly when the next server takes it back, and never started again", { timeout: 30_000 }, async () => {
  const t = setup({ later: true });
  const s = session();
  await t.router.acquire(s.path, false);
  t.router.detach();
  // Archived while no server held it (a mark from before this rule, or another server's).
  setArchived(s.id, true);
  const next = t.again();
  try {
    next.start();
    await next.ready();
    assert.equal(next.get(s.path), undefined, "not held: closed at its take-back");
    for (let i = 0; i < 50 && t.exits.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(t.exits, ["archived"]);
    await assert.rejects(next.acquire(s.path, false), ArchivedError);
    assert.equal(t.driver.started.length, 1, "no second unit");
  } finally {
    next.detach();
  }
});

test("archive: what the chat took before it closed reaches its tab first (a send's answer) or its caller (a call's), never handed back as unreachable", async () => {
  const t = setup({ later: true });
  const s = session();
  const h = await t.router.acquire(s.path, false);
  const got: { type: string; clientId?: string; code?: string }[] = [];
  const client = { wire: 2 as const, send: (m: unknown) => void got.push(m as never), close: () => {} };
  h.attach(client);
  for (let i = 0; i < 50 && !got.some((m) => m.type === "hello"); i++) await new Promise((r) => setTimeout(r, 20));
  // A send from the tab and a call from the server, both on their way when the archive starts.
  h.clientMessage(client, { type: "prompt", text: "taken before the archive", clientId: "c-taken" } as never);
  const call = h.send({ text: "a server's send", origin: "server" }).then(
    (r) => ({ ok: true as const, r }),
    (err: unknown) => ({ ok: false as const, message: err instanceof Error ? err.message : String(err) }),
  );
  await t.router.close(s.path, "Session archived; its runtime was closed.", { quiet: "archived" });
  await new Promise((r) => setTimeout(r, 100));
  const named = got.findIndex((m) => m.clientId === "c-taken");
  const closed = got.findIndex((m) => m.type === "closed");
  assert.ok(closed >= 0, "told closed");
  assert.ok(named >= 0 && named < closed, `the chat's answer to the send reached the tab before \`closed\`: ${JSON.stringify(got.slice(-6))}`);
  assert.notEqual(got[named]!.code, "refused", "the chat took it");
  assert.ok(!got.some((m) => m.type === "error" && m.code === "reloaded"), "no reconnect");
  const outcome = await call;
  assert.ok(outcome.ok || !outcome.message.includes(UNREACHABLE), `a call the chat took is answered by it, never failed as unreachable: ${JSON.stringify(outcome)}`);
  t.router.detach();
});

test("a close for a cleared Overseer or a moved project still tells its tabs to reconnect (they reopen the chat)", async () => {
  const t = setup({ later: true });
  const s = session();
  const h = await t.router.acquire(s.path, false);
  const got: { type: string; code?: string }[] = [];
  h.attach({ wire: 2, send: (m) => void got.push(m as never), close: () => {} });
  for (let i = 0; i < 50 && !got.some((m) => m.type === "hello"); i++) await new Promise((r) => setTimeout(r, 20));
  await t.router.close(s.path, "The Overseer was cleared. Opening the new conversation.");
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(got.some((m) => m.type === "error" && m.code === "reloaded"), "told to reconnect");
  assert.ok(!got.some((m) => m.type === "closed"));
  t.router.detach();
});

test("idle stop: a chat with a working worker, a tab attached or not, is never asked to close", async () => {
  let ahead = 0;
  const t = setup({ later: true, sup: { now: () => Date.now() + ahead, idleMs: 30 * 60_000, exitWaitMs: 50 } });
  const sup = (t.router as unknown as { sup: InstanceType<typeof ChatSupervisor> }).sup;
  const s = session();
  const h = await t.router.acquire(s.path, false);
  // The chat says a worker works (not quiet), with the tab attached.
  paneOn(t.router, h, { send: () => {}, close: () => {} }, false);
  ahead += 120 * 60_000;
  await sup.tick();
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(t.exits, [], "never asked: not quiet");
  assert.equal(t.router.get(s.path), h);
  t.router.detach();
});

test("with no Bun anywhere every chat open is refused, and no process starts", async () => {
  const t = setup({ bun: null });
  await assert.rejects(t.router.acquire(session().path, false), /Chats need Bun to run Sova's chat runtime/);
  assert.equal(t.driver.started.length, 0);
  t.router.detach();
});

test("a link that ends at once each time it is dialed again is dialed about once a second, never in a spin", async () => {
  let flapping = false;
  let last: { close(end?: unknown): void } | null = null;
  /** When each dial's link came up, and who waits for the next. */
  const dialedAt: number[] = [];
  let onDial: (() => void) | null = null;
  const t = setup({
    wrap: (c) =>
      (async (sock: string, opts: never) => {
        const r = await (c as (s: string, o: never) => Promise<{ link: { close(end?: unknown): void } }>)(sock, opts);
        last = r.link;
        dialedAt.push(Date.now());
        if (flapping) setTimeout(() => r.link.close({ reason: "closed" }), 5);
        onDial?.();
        return r;
      }) as never,
  });
  /** Wait (on the dials themselves) until `n` dials have come up in all. */
  const dialed = async (n: number) => {
    while (dialedAt.length < n) await new Promise<void>((r) => (onDial = r));
  };
  const s = session();
  const h = await t.router.acquire(s.path, false);
  assert.equal(h?.where, "process");
  const before = dialedAt.length;
  flapping = true;
  last!.close({ reason: "closed" });
  // Three redials of a link that ends at once each time, then one that holds.
  await dialed(before + 3);
  flapping = false;
  await dialed(before + 4);
  const gaps = dialedAt.slice(before + 1).map((at, i) => at - dialedAt[before + i]!);
  assert.ok(gaps.every((g) => g >= 900 && g < 3_000), `about once a second, never in a spin: ${gaps.join(", ")} ms apart`);
  await new Promise((r) => setImmediate(r));
  assert.equal(t.router.get(s.path), h, "the chat is still this server's");
  t.router.detach();
});

/** A router whose dials can be made to fail as a chat refusing them would (`refuse`: the next dials, each refused for
    that reason), and a wait on the dials themselves. */
type SetupOpts = NonNullable<Parameters<typeof setup>[0]>;
function dialing(o: { sup?: SetupOpts["sup"]; deps?: SetupOpts["deps"]; before?: () => Promise<void> } = {}) {
  const refuse: ("busy-controller" | "stale-epoch")[] = [];
  const dials: { refused: string | null; link: InstanceType<typeof Link> }[] = [];
  let hello: unknown = null;
  let onDial: (() => void) | null = null;
  const t = setup({
    ...o,
    wrap: (c) =>
      (async (sock: string, opts: never) => {
        const reason = refuse.shift();
        let r: { link: InstanceType<typeof Link>; hello: unknown };
        if (reason) {
          // The chat says hello, then refuses the control, as serveLink does.
          const [a, b] = pair();
          const runtimeEnd = new Link(a as never, { log: quiet });
          r = { link: new Link(b as never, { log: quiet }), hello };
          made.links.push(runtimeEnd, r.link);
          setImmediate(() => runtimeEnd.close({ reason: "closed" }, { t: "refuse", reason, message: `refused (${reason})` }));
        } else {
          await o.before?.();
          r = await (c as (s: string, o: never) => Promise<typeof r>)(sock, opts);
          hello ??= r.hello;
        }
        dials.push({ refused: reason ?? null, link: r.link });
        onDial?.();
        return r;
      }) as never,
  });
  const dialed = async (n: number) => {
    while (dials.length < n) await new Promise<void>((r) => (onDial = r));
  };
  return { t, refuse, dials, dialed };
}

test("a dropped link whose chat's unit reads gone while the chat's own process still runs is dialed again and the handle repointed: no death, the chat stays this server's", async () => {
  let pid = 0;
  const { t, dials, dialed } = dialing({ sup: { isChatProcess: (p, who) => p === pid && who?.unit === t.driver.started[0]?.unit } });
  const s = session();
  const h = await t.router.acquire(s.path, false);
  assert.equal(h?.where, "process");
  const unit = t.driver.started[0]!.unit;
  pid = (t.driver.table.get(unit)!.status.pid as number) ?? 0;
  // Every status read says the unit is gone (a user manager that can't be asked): only the second look sees the process.
  t.driver.status = async () => ({ state: "missing", pid: null });
  const before = dials.length;
  dials.at(-1)!.link.close({ reason: "lost" });
  await dialed(before + 1);
  await new Promise((r) => setImmediate(r));
  assert.equal(t.router.get(s.path), h, "the same handle, still this server's");
  const at = (h as unknown as { at: { unit: string; pid: number } }).at;
  assert.deepEqual([at.unit, at.pid], [unit, pid], "repointed to the chat's own process");
  assert.deepEqual(t.driver.stopped, [], "never stopped");
});

test("a reconnect the chat refuses: for holding this server's own previous link (busy controller) it is dialed again until the chat lets go, for 90 s at most; for another server's epoch the chat is let go", async () => {
  // Busy, then accepted: the same handle on a new link.
  {
    const { t, refuse, dials, dialed } = dialing();
    const s = session();
    const h = await t.router.acquire(s.path, false);
    const before = dials.length;
    refuse.push("busy-controller");
    dials.at(-1)!.link.close({ reason: "lost" });
    await dialed(before + 2);
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(dials.slice(before).map((d) => d.refused), ["busy-controller", null]);
    assert.equal(t.router.get(s.path), h, "kept through its own stale link's refusal");
    assert.deepEqual(t.driver.stopped, []);
  }
  // Busy past the cap (here 0.5 s): a chat that stopped answering, stopped as any lost chat.
  {
    const { t, refuse, dials, dialed } = dialing({ deps: { busyRefusedMs: 500 } });
    const s = session();
    await t.router.acquire(s.path, false);
    const unit = t.driver.started[0]!.unit;
    const before = dials.length;
    refuse.push("busy-controller", "busy-controller", "busy-controller");
    dials.at(-1)!.link.close({ reason: "lost" });
    await dialed(before + 2);
    for (let i = 0; i < 200 && !t.driver.stopped.includes(unit); i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(t.driver.stopped, [unit], "stopped once the refusals outlast the cap");
    assert.equal(dials.length, before + 2, "no dial after it");
  }
  // Each look at the unit slow (a stalled user manager: a status read that takes 11 s, more than the gap between two
  // refusals ever was): the run's clock still counts from its first refusal, and the cap (here 20 s) trips.
  {
    const realNow = Date.now;
    let skew = 0;
    Date.now = () => realNow() + skew;
    try {
      const { t, refuse, dials, dialed } = dialing({ deps: { busyRefusedMs: 20_000 } });
      const s = session();
      await t.router.acquire(s.path, false);
      const unit = t.driver.started[0]!.unit;
      const real = t.driver.status.bind(t.driver);
      t.driver.status = async (u) => ((skew += 11_000), real(u));
      const before = dials.length;
      refuse.push("busy-controller", "busy-controller", "busy-controller", "busy-controller");
      dials.at(-1)!.link.close({ reason: "lost" });
      await dialed(before + 3);
      for (let i = 0; i < 200 && !t.driver.stopped.includes(unit); i++) await new Promise((r) => setTimeout(r, 10));
      assert.deepEqual(t.driver.stopped, [unit], "stopped once the run outlasts the cap, however slow each look");
    } finally {
      Date.now = realNow;
    }
  }
  // Another server's epoch (stale): it controls the chat now; no dial again.
  {
    const { t, refuse, dials, dialed } = dialing();
    const s = session();
    await t.router.acquire(s.path, false);
    const before = dials.length;
    refuse.push("stale-epoch");
    dials.at(-1)!.link.close({ reason: "lost" });
    await dialed(before + 1);
    for (let i = 0; i < 100 && t.router.get(s.path); i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(t.router.get(s.path), undefined, "let go");
    assert.deepEqual(t.driver.stopped, [], "another server's chat is never stopped");
  }
});

/** Every status read of `unit` says it is gone (a user manager that can't be asked) until the unit is stopped. */
function statusReadsGone(driver: InstanceType<typeof FakeDriver>, unit: string): void {
  const real = driver.status.bind(driver);
  driver.status = async (u) => (u === unit && !driver.stopped.includes(unit) ? { state: "missing", pid: null } : real(u));
}

test("a chat whose own process hangs (alive, never answering a dial) while its unit reads gone is not kept forever: dialed for the reconnect window, then stopped as lost, and its next open starts a fresh process", async () => {
  let hung = false;
  let last: InstanceType<typeof Link> | null = null;
  let unit = "";
  let pid = 0;
  const t: ReturnType<typeof setup> = setup({
    deps: { relinkForMs: 300 },
    // The second look: the recorded pid is this chat's own process until its unit is stopped.
    sup: { isChatProcess: (p, who) => p === pid && who?.unit === unit && !t.driver.stopped.includes(unit) },
    wrap: (c) =>
      (async (sock: string, opts: never) => {
        // A hung process: its socket takes the dial, its hello never comes (connectLink's hello wait, shortened).
        if (hung) {
          await new Promise((r) => setTimeout(r, 20));
          throw new Error(`The chat process at ${sock} didn't say hello in time.`);
        }
        const r = await (c as (s: string, o: never) => Promise<{ link: InstanceType<typeof Link>; hello: unknown }>)(sock, opts);
        last = r.link;
        return r;
      }) as never,
  });
  const s = session();
  const h = await t.router.acquire(s.path, false);
  unit = t.driver.started[0]!.unit;
  pid = t.driver.table.get(unit)!.status.pid as number;
  hung = true;
  statusReadsGone(t.driver, unit);
  // Its pings go unanswered: the link is lost.
  last!.close({ reason: "lost" });
  for (let i = 0; i < 300 && t.router.get(s.path) === h; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(t.router.get(s.path), undefined, "the hung process's chat is let go, not kept forever");
  assert.deepEqual(t.driver.stopped, [unit], "its process stopped");
  assert.equal(deathsOf(t).at(-1)?.detail, "it stopped answering");
  // Its next open: a fresh process, which answers.
  hung = false;
  const again = await t.router.acquire(s.path, false);
  assert.notEqual(again, h);
  assert.equal(t.driver.started.length, 2);
  assert.notEqual(t.driver.table.get(unit)!.status.pid, pid);
});

test("an open of a chat this server has no link to, whose unit reads gone while its own process still runs and answers, links to that process: never stopped, never a second one", async () => {
  let pid = 0;
  let unit = "";
  let slow = false;
  // The dial takes a while (a busy machine): longer than a look at the unit's status.
  const { t, refuse, dials, dialed } = dialing({
    sup: { isChatProcess: (p, who) => p === pid && who?.unit === unit && !t.driver.stopped.includes(unit) },
    before: () => (slow ? new Promise((r) => setTimeout(r, 300)) : Promise.resolve()),
  });
  const s = session();
  await t.router.acquire(s.path, false);
  unit = t.driver.started[0]!.unit;
  pid = t.driver.table.get(unit)!.status.pid as number;
  // The link drops and its redial is refused for another epoch: the router lets the chat go, its process tracked still.
  const before = dials.length;
  refuse.push("stale-epoch");
  dials.at(-1)!.link.close({ reason: "lost" });
  await dialed(before + 1);
  for (let i = 0; i < 100 && t.router.get(s.path); i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(t.router.get(s.path), undefined);
  slow = true;
  statusReadsGone(t.driver, unit);
  const h = await t.router.acquire(s.path, false);
  assert.equal((h as unknown as { at: { pid: number } }).at.pid, pid, "linked to the chat's own process");
  assert.deepEqual(t.driver.stopped, [], "never stopped");
  assert.equal(t.driver.started.length, 1, "no second process");
});

test("a chat whose profile grants powers runs in a process of its own too", async () => {
  const t = setup();
  const powers = session({ extra: [{ type: "custom", id: "p1", parentId: "a1", timestamp: "2026-10-12T00:00:03.000Z", customType: PROFILE_ENTRY, data: { v: 1, profile: { id: "ops", name: "Ops", grant: ["shell"], remove: [] } } }] });
  const p = await t.router.acquire(powers.path, false);
  assert.equal(p?.where, "process");
  assert.equal(t.driver.started.length, 1);
  t.router.detach();
});

test("two opens of one chat at once start one process (single-flight)", async () => {
  const t = setup();
  const s = session();
  const [a, b] = await Promise.all([t.router.acquire(s.path, false), t.router.acquire(s.path, false)]);
  assert.ok(a);
  assert.equal(a, b);
  assert.equal(t.driver.started.length, 1);
  t.router.detach();
});

test("B1: a chat whose process can't start, with no older copy, is refused with the reason; never opened in the server", async () => {
  const t = setup();
  const s = session();
  t.driver.failNextStart = "systemd-run: boom";
  await assert.rejects(t.router.acquire(s.path, false), /This chat's process didn't start: it could not start its process \(.*boom/);
  assert.equal(t.driver.started.length, 0);
  // Not remembered: the next open tries again, and starts.
  const h = await t.router.acquire(s.path, false);
  assert.equal(h.where, "process");
  t.router.detach();
});

test("B1: a chat whose process can't start on the current copy starts on the last good one, and shows why", async () => {
  const { codeRoot, generationDir } = await import("./chat-runtime/generations");
  mkdirSync(generationDir("g1"), { recursive: true });
  writeFileSync(join(generationDir("g1"), ".complete"), "{}\n");
  writeFileSync(join(codeRoot(), "good"), "g1\n");
  const t = setup({ build: "g2", gen: { id: "g2", dir: "/copies/g2", live: false } });
  const s = session();
  t.driver.failNextStart = "systemd-run: boom";
  const h = await t.router.acquire(s.path, false);
  assert.equal(h.where, "process");
  assert.equal(t.driver.started.length, 1);
  assert.equal(t.driver.started[0]!.env.SOVA_CHAT_BUILD, "g1", "on the last good copy");
  assert.equal(t.driver.started[0]!.cwd, generationDir("g1"));
  t.router.detach();
  rmSync(codeRoot(), { recursive: true, force: true });
});

test("a cheap refusal comes before any process: a file written moments ago by someone else", async () => {
  const t = setup();
  const s = session({ fresh: true });
  await assert.rejects(t.router.acquire(s.path, false), (err: unknown) => err instanceof BusyError && err.code === "recent");
  assert.equal(t.driver.started.length, 0);
  assert.equal(t.connects(), 0);
});

test("shutdown: a chat process is told goodbye and runs on; no unit is stopped", async () => {
  const t = setup();
  const s = session();
  const h = await t.router.acquire(s.path, false);
  assert.ok(h);
  t.router.detach();
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(t.driver.stopped, []);
  assert.equal(t.driver.table.get(t.driver.started[0]!.unit)?.status.state, "active");
  assert.deepEqual(t.exits, [], "the chat did not exit");
});

test("a chat process's model calls are counted once in the server (its producer folded), and no longer once it is forgotten", async () => {
  const { snapshot } = await import("../pi-config/extensions/llm-inflight/tracker.ts");
  const t = setup();
  const s = session();
  const h = await t.router.acquire(s.path, false);
  assert.ok(h);
  const r = t.router as unknown as { hooks: { state(h: unknown): void; exit(h: unknown, cause: string): void } };
  const own = snapshot();
  const llm = { ...own, producer: "chat-proc-1", pid: 4242, folded: [], active: 1, approximate: 0, claudeTurns: 0, degraded: false };
  (h as { mirror: object }).mirror = { ...(h as { mirror: object }).mirror, llm };
  r.hooks.state(h);
  r.hooks.state(h); // a repeated state replaces, never adds
  const counted = snapshot();
  assert.ok(counted.folded.includes("chat-proc-1"));
  assert.equal(counted.active, own.active + 1);
  // Its process ended: its counts go with it.
  t.router.detach();
  r.hooks.exit(h, "idle");
  assert.ok(!snapshot().folded.includes("chat-proc-1"));
  assert.equal(snapshot().active, own.active);
});

test("B6: a worker's and a hidden chat's model calls, reported with their state over the link, are in this server's own count", async () => {
  const { snapshot } = await import("../pi-config/extensions/llm-inflight/tracker.ts");
  const { hostCount } = await import("./llm-inflight");
  const t = setup();
  const parent = session();
  const before = hostCount(snapshot(), Date.now()).count;
  const r = t.router as unknown as { hooks: { state(h: unknown): void; exit(h: unknown, cause: string): void }; remotes: Map<string, unknown> };
  const handles: unknown[] = [];
  for (const [i, kind] of (["pi", "btw"] as const).entries()) {
    const spec = { kind, parent: { sessionId: parent.id, path: parent.path, workerId: `ag_0${i + 1}` }, cwd, model: null, thinking: null, builtins: null, extensions: [], flags: {}, appendSystemPrompt: null, env: {}, agentDir: null, lowered: true as const };
    const ref = await t.router.workers.start({ key: `b6:${kind}`, spec: spec as never, session: { new: { dir: join(agentDir, "sessions", "--b6--") } }, task: null });
    const h = r.remotes.get(ref.sessionFile)!;
    assert.ok(h, `${kind}: its process's handle`);
    const llm = { ...snapshot(), producer: `b6-${kind}`, pid: 5000 + i, folded: [], active: 1, approximate: 0, claudeTurns: 0, degraded: false };
    (h as { mirror: object }).mirror = { ...(h as { mirror: object }).mirror, llm };
    r.hooks.state(h);
    handles.push(h);
  }
  assert.equal(hostCount(snapshot(), Date.now()).count, before + 2, "each counted once");
  t.router.detach();
  for (const h of handles) r.hooks.exit(h, "idle");
  assert.equal(hostCount(snapshot(), Date.now()).count, before);
});

test("when a designer's think began crosses the link as its process saw it, into the record its tile counts from", async () => {
  const store = await import("./design/store");
  const t = setup({ later: true });
  const parent = session();
  const spec = { kind: "design", parent: { sessionId: parent.id, path: parent.path, workerId: "design-A" }, cwd, model: null, thinking: null, builtins: null, extensions: [], flags: {}, appendSystemPrompt: null, env: {}, agentDir: null, lowered: true as const };
  const ref = await t.router.workers.start({ key: "since:design", spec: spec as never, session: { new: { dir: join(agentDir, "sessions", "--since--") } }, task: null });
  const at = new Date().toISOString();
  store.changeDesigns(parent.id, (s) => void s.designs.push({ label: "A", runId: "r", direction: "Minimalist", model: "zai/a", modelName: "a", parents: [], status: "writing", route: "tool", versions: [], workerState: "working", vision: false, sessionId: ref.chatId, createdAt: at, updatedAt: at }));
  const host = [...t.hosts.values()].at(-1) as unknown as { designLive: { onEvent(e: unknown): void; now(): number } };
  const hears = (kind: string) => host.designLive.onEvent({ type: "message.update", role: "assistant", stream: { kind, index: 0 } });
  // The think began 7 minutes before its first sign gets through.
  const began = Date.now() - 7 * 60_000;
  host.designLive.now = () => began;
  hears("thinking.start");
  host.designLive.now = Date.now;
  hears("thinking.sign");
  const record = () => store.designOf(parent.id, "A")!;
  for (let i = 0; i < 100 && !record().thinking; i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual([record().thinking, record().thinkingSince], [true, new Date(began).toISOString()]);
  t.router.detach();
});

test("every open, an ordinary chat's and a worker's alike, says whether the chat's folder is a project's (its process has no engines to ask)", async () => {
  const opens: Record<string, unknown>[] = [];
  // The frames the router sends each process, as its socket would carry them.
  const t = setup({
    wrap: (c) =>
      (async (...a: Parameters<Connect>) => {
        const r = await c(...a);
        const send = r.link.send.bind(r.link);
        r.link.send = ((f: Record<string, unknown>) => (f.t === "open" && opens.push(f), send(f as never))) as never;
        return r;
      }) as never,
  });
  const parent = session();
  await t.router.acquire(parent.path, false);
  const spec = { kind: "pi", parent: { sessionId: parent.id, path: parent.path, workerId: "ag_01" }, cwd, model: null, thinking: null, builtins: null, extensions: [], flags: {}, appendSystemPrompt: null, env: {}, agentDir: null, lowered: true as const };
  await t.router.workers.start({ key: "fact:pi", spec: spec as never, session: { new: { dir: join(agentDir, "sessions", "--fact--") } }, task: null });
  // A plain folder in no project: each says so, never leaving it out.
  assert.deepEqual(opens.map((f) => [!!f.worker, f.inProject]), [[false, false], [true, false]]);
  t.router.detach();
});

test("each chat's output tokens land on its board row: workers' on their parent's, kept after their processes exit, a reload's added (§app.insights/session-token-rate)", async () => {
  const { snapshot } = await import("../pi-config/extensions/llm-inflight/tracker.ts");
  const { sessionTokens } = await import("./session-tokens");
  const t = setup();
  const parent = session();
  const r = t.router as unknown as { hooks: { state(h: unknown): void; exit(h: unknown, cause: string): void }; remotes: Map<string, unknown> };
  const slot = Math.floor(Date.now() / 30_000);
  const ring = (n: number) => ({ bucketMs: 30_000, end: slot, out: [...new Array<number>(59).fill(0), n] });
  const report = (h: unknown, producer: string, n: number) => {
    const llm = { ...snapshot(), producer, pid: 6000, folded: [], active: 0, approximate: 0, claudeTurns: 0, degraded: false, tokens: ring(n) };
    (h as { mirror: object }).mirror = { ...(h as { mirror: object }).mirror, llm };
    r.hooks.state(h);
  };
  const main = await t.router.acquire(parent.path, false);
  assert.ok(main);
  const mainId = (main as { mirror: { sessionId: string } }).mirror.sessionId;
  report(main, "tok-main", 100);
  const workers: unknown[] = [];
  for (const [i, kind] of (["pi", "btw"] as const).entries()) {
    const spec = { kind, parent: { sessionId: mainId, path: parent.path, workerId: `ag_0${i + 1}` }, cwd, model: null, thinking: null, builtins: null, extensions: [], flags: {}, appendSystemPrompt: null, env: {}, agentDir: null, lowered: true as const };
    const ref = await t.router.workers.start({ key: `tok:${kind}`, spec: spec as never, session: { new: { dir: join(agentDir, "sessions", "--tok--") } }, task: null });
    const h = r.remotes.get(ref.sessionFile)!;
    report(h, `tok-${kind}`, 10 * (i + 1));
    report(h, `tok-${kind}`, 10 * (i + 1)); // a repeated state replaces, never adds
    workers.push(h);
  }
  const row = () => sessionTokens().view()[mainId];
  assert.deepEqual(row()?.own, [100]);
  assert.deepEqual(row()?.workers, [30], "both kinds of worker chat, each once");
  t.router.detach();
  for (const h of workers) r.hooks.exit(h, "idle");
  assert.deepEqual(row()?.workers, [30], "kept after the workers' processes exit");
  report(main, "tok-main-reloaded", 5);
  assert.deepEqual(row()?.own, [105], "a reload's new process adds to the old one's tokens");
});

test("after a restart, a taken-back chat's server-hosted tools run here: a call queued while no server was there, and a new one", async () => {
  process.env.SOVA_CHAT_TEST_SERVED = "1";
  after(() => void delete process.env.SOVA_CHAT_TEST_SERVED);
  const t = setup();
  const s = session();
  // The previous server, by hand: it started the chat and opened it with its served tools declared.
  // This process never served them, as a restarted server hasn't.
  const prev = new ChatSupervisor({
    driver: t.driver,
    epoch: ++epoch,
    ...t.supervisor,
    launch: (c) => ({ argv: ["bun"], env: { SOVA_CHAT_PATH: c.sessionPath, SOVA_CHAT_ID: c.chatId, SOVA_CHAT_SOCK: c.sock } }),
    log: quiet,
  });
  const rec = await prev.start({ chatId: s.id, sessionPath: s.path, cwd });
  const { link } = await t.connect(rec.sock, { epoch: epoch, build: "b1", settings: DEFAULT_RUNTIME_SETTINGS, since: null });
  const decl = { name: "trial_served_sleep", label: "Trial served sleep", description: "sleeps", parameters: { type: "object", properties: { ms: { type: "number" } }, required: ["ms"] } };
  const opened = awaitFrame(link, "opened", 5_000);
  link.send({ t: "open", id: "o1", path: s.path, force: true, link: null, served: [decl] });
  assert.equal((await opened).ok, true);
  prev.detach();
  link.close(); // the previous server is gone; the chat runs on
  await new Promise((r) => setTimeout(r, 50));
  const queued = serverToolSpec(s.path, decl).execute("tc-1", { ms: 0 }, undefined, undefined, undefined);

  const next = t.again();
  try {
    next.start();
    await next.ready();
    assert.equal(next.get(s.path)?.where, "process", "taken back");
    const answer = (p: Promise<unknown>) =>
      Promise.race([p.then(() => "ran", (e: Error) => e.message), new Promise<string>((r) => setTimeout(() => r("no answer"), 3_000))]);
    assert.equal(await answer(queued), "ran", "the queued call ran once the chat was taken back");
    assert.equal(await answer(serverToolSpec(s.path, decl).execute("tc-2", { ms: 0 }, undefined, undefined, undefined)), "ran", "a new call runs too");
  } finally {
    next.detach();
  }
});

test("opening a chat while the next server is still taking chats back waits for it: the surviving process, never a second one", async () => {
  const t = setup();
  const s = session();
  const first = await t.router.acquire(s.path, false);
  assert.equal(first?.where, "process");
  t.router.detach();
  const next = t.again(300);
  try {
    next.start();
    // No ready() first: an open that comes before the take-back is done (a boot sweep, a slow build).
    const h = await next.acquire(s.path, false);
    assert.equal(h?.where, "process", "the chat taken back");
    assert.equal(t.driver.started.length, 1, "no second unit");
    assert.equal(t.connects(), 2, "the first open and the take-back: no start attempted meanwhile");
  } finally {
    next.detach();
  }
});

test("while another chat's take-back is slow, a chat with no process left opens at once; the taken-back one waits for its own", async () => {
  const t = setup();
  const kept = session();
  await t.router.acquire(kept.path, false);
  t.router.detach();
  const slow = t.driver.started[0]!.env.SOVA_CHAT_SOCK;
  const later = (sock: string) => (sock === slow ? new Promise((r) => setTimeout(r, 1_500)) : Promise.resolve());
  const next = new ChatHostRouter(++epoch, "b1", {
    driver: t.driver,
    connect: ((sock: string, opts: never) => later(sock).then(() => t.connect(sock, opts))) as never,
    supervisor: t.supervisor,
    bun: anyBun,
  });
  try {
    next.start();
    let back = false;
    const keptOpen = next.acquire(kept.path, false).then((h) => ((back = true), h));
    const fresh = await next.acquire(session().path, false);
    assert.equal(fresh?.where, "process");
    assert.equal(back, false, "opened before the other chat was taken back");
    assert.equal((await keptOpen)?.where, "process", "the surviving process");
    assert.equal(t.driver.started.length, 2, "one new unit, never a second for the surviving chat");
  } finally {
    next.detach();
  }
});

test("a worker's own session file is refused for good with the subagent-session text", async () => {
  {
    const t = setup();
    const s = session({ extra: [{ type: "custom", customType: "subagents-worker-session", id: "w1", parentId: "a1", timestamp: "2026-10-12T00:00:03.000Z", data: {} }] });
    await assert.rejects(t.router.acquire(s.path, false), (e: Error) => e instanceof ConfigError && /is a subagent's own session; act on the session that runs it\.$/.test(e.message));
    assert.equal(t.driver.started.length, 0);
  }
});

test("a remote chat whose placeholder folder is gone is refused before any process, and remembered until the folder is back", async () => {
  const t = setup();
  const gone = targetDir("acme", "/srv/gone");
  mkdirSync(gone, { recursive: true });
  const s = session();
  writeFileSync(s.path, readFileSync(s.path, "utf8").replace(JSON.stringify(cwd), JSON.stringify(gone)));
  const old = new Date(Date.now() - 10 * 60_000);
  utimesSync(s.path, old, old);
  rmSync(gone, { recursive: true });
  for (let i = 0; i < 2; i++) await assert.rejects(t.router.acquire(s.path, false), (err: unknown) => err instanceof ConfigError && err.cwd === gone);
  assert.ok(activeConfigFailure(s.path) instanceof ConfigError, "remembered");
  assert.equal(t.driver.started.length, 0, "no process for a doomed open");
  mkdirSync(gone, { recursive: true });
  assert.equal(activeConfigFailure(s.path), undefined, "the folder came back");
  const h = await t.router.acquire(s.path, false);
  assert.equal(h?.where, "process");
  t.router.detach();
});

test("a local chat whose folder is gone is not refused: its process starts, to open it in the home folder (§app.shell/missing-folder-home)", async () => {
  const t = setup();
  const gone = join(agentDir, "gone-local");
  const s = session();
  writeFileSync(s.path, readFileSync(s.path, "utf8").replace(JSON.stringify(cwd), JSON.stringify(gone)));
  const old = new Date(Date.now() - 10 * 60_000);
  utimesSync(s.path, old, old);
  const h = await t.router.acquire(s.path, false);
  assert.equal(h?.where, "process");
  assert.equal(activeConfigFailure(s.path), undefined);
  t.router.detach();
});

test("a chat starting again on its previous code after a failed open keeps that code in use until it has started", async () => {
  const t = setup({ build: "g2", gen: { id: "g2", dir: "/copies/g2", live: false } });
  const priv = t.router as unknown as {
    builds: Map<string, string>;
    startOnce: (path: string) => Promise<unknown>;
    rollout: { deps: { onReloadOpenFailed(id: string, path: string, reason: string): void } };
  };
  let started!: () => void;
  priv.startOnce = () => new Promise<void>((r) => (started = r));
  priv.builds.set("c1", "g1");
  try {
    priv.rollout.deps.onReloadOpenFailed("c1", "/s/c1.jsonl", "the chat did not open on the new code");
    assert.ok(t.router.buildsInUse().includes("g1"), "between the forget and the new record: kept");
    started();
    await new Promise((r) => setTimeout(r, 0));
    assert.ok(!t.router.buildsInUse().includes("g1"), "started (its record names it from now on): no longer held here");
  } finally {
    t.router.detach();
  }
});

test("a take-back that fails starts no collection of unused code (a chat it missed may run from one), yet opens go on", async () => {
  const t = setup();
  const next = new ChatHostRouter(++epoch, "g1", { driver: t.driver, connect: t.connect, supervisor: t.supervisor, bun: anyBun, gen: { id: "g1", dir: "/copies/g1", live: false } });
  const priv = next as unknown as { sup: { adopt: () => Promise<unknown> }; gc: unknown };
  priv.sup.adopt = async () => {
    throw new Error("registry unreadable");
  };
  try {
    next.start();
    await next.ready();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(priv.gc, null, "no collection this server life");
    const h = await next.acquire(session().path, false);
    assert.equal(h?.where, "process", "an open does not wait on the failed take-back");
  } finally {
    next.detach();
  }
});

test("an open that waited on a chat whose process went meanwhile (an operator stop) opens it anew, never failing as unreachable", async () => {
  const t = setup();
  const s = session();
  const first = await t.router.acquire(s.path, false);
  assert.equal(first?.where, "process");
  const { noAnswer } = await import("../shared/chat-runtime");
  const priv = t.router as unknown as { forget: (path: string) => void };
  // The reacquire was waiting for the link when the process exited on the operator's word: forgotten, then failed.
  (first as unknown as { call: () => Promise<never> }).call = async () => {
    // Its process is gone: its link to this server ends with it (the next process takes control anew).
    (first as unknown as { link: { close(): void } }).link.close();
    priv.forget(s.path);
    throw noAnswer("The chat's process is not reachable right now.");
  };
  try {
    const again = await t.router.acquire(s.path, false);
    assert.notEqual(again, first);
    assert.equal(again?.where, "process", "opened in a new process");
  } finally {
    t.router.detach();
  }
});

test("a crash resume the server had not sent yet when it stopped is sent by the next server once; the resumed run cut off again is not resumed", async () => {
  const resumes: ResumeCall[] = [];
  const t = setup({ resumes });
  const s = session();
  const { inflightDir } = await import("./chat-runtime/inflight");
  const marker = join(inflightDir(), `${encodeURIComponent(s.id)}.json`);
  mkdirSync(inflightDir(), { recursive: true });
  const died = (r: unknown) => (r as { died(d: unknown): void }).died({ chatId: s.id, sessionPath: s.path, exit: 1, signal: null, logTail: [], at: new Date().toISOString(), endedAt: new Date().toISOString() });
  // It dies mid-run: one resume scheduled. The server stops within its delay (the timer goes with it).
  writeFileSync(marker, JSON.stringify({ v: 1, path: s.path, since: 1000 }));
  died(t.router);
  assert.equal(resumes.length, 1);
  t.router.detach();
  // The next server, once it has taken its chats back: the resume, once.
  const next = t.again();
  next.start();
  await next.ready();
  assert.equal(resumes.length, 2, "the next server sends it");
  assert.deepEqual({ path: resumes[1]!.path, since: resumes[1]!.since }, { path: s.path, since: 1000 });
  // It was sent: the resumed run started (its process writes a marker of its own, an automatic resume's).
  writeFileSync(marker, JSON.stringify({ v: 1, path: s.path, since: 2000, auto: true }));
  resumes[1]!.done?.();
  const third = t.again();
  third.start();
  await third.ready();
  assert.equal(resumes.length, 2, "a marker of a run in flight is no resume to send");
  // That resumed run is cut off too: not resumed a second time.
  died(third);
  assert.equal(resumes.length, 2);
});

test("a death the next server finds at its start: the dead process's last writes are the server's when its end is known, never an append after it, nor with its end unknown", async () => {
  const t = setup();
  const { lockFileOf, locksDir, readLock } = await import("./chat-runtime/writer-lock");
  const { recentForeignWriteAgeSec } = await import("./write-guard");
  const DEAD = 0x3ffffff;
  const die = (s: { path: string; id: string }, endedAt: string | undefined) => {
    mkdirSync(locksDir(), { recursive: true });
    writeFileSync(lockFileOf(s.path), JSON.stringify({ pid: DEAD, start: "S0", at: 1, unit: "u", path: s.path }));
    // No handle and no record in this server: as found at boot.
    (t.router as unknown as { died(d: unknown): void }).died({ chatId: s.id, sessionPath: s.path, unit: "u", cause: "lost", exit: null, signal: null, logTail: [], pid: DEAD, ...(endedAt ? { endedAt } : {}), at: new Date().toISOString() });
  };
  // Written a moment before it ended (after its last own-write record): the server's.
  const a = session({ fresh: true });
  die(a, new Date(Date.now() + 1000).toISOString());
  assert.equal(recentForeignWriteAgeSec(a.path), null, "opens for chat at once");
  assert.equal(readLock(a.path), null, "its lock let go");
  // Appended after it ended: not the server's.
  const b = session({ fresh: true });
  die(b, new Date(Date.now() - 60_000).toISOString());
  assert.notEqual(recentForeignWriteAgeSec(b.path), null);
  // When it ended is unknown (the detached driver): not taken for the server's; its lock still goes.
  const c = session({ fresh: true });
  die(c, undefined);
  assert.notEqual(recentForeignWriteAgeSec(c.path), null);
  assert.equal(readLock(c.path), null);
});

// ---- the start-up trail (§app.chat-processes/boot-log) -------------------------------------------------

/** What the router logs (`[chat-host] …`) while `fn` runs. */
async function routerLog<T>(fn: () => Promise<T>): Promise<{ lines: string[]; result: PromiseSettledResult<T> }> {
  const lines: string[] = [];
  const was = console.log;
  console.log = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  try {
    const result = await fn().then(
      (value) => ({ status: "fulfilled" as const, value }),
      (reason: unknown) => ({ status: "rejected" as const, reason }),
    );
    return { lines: lines.filter((l) => l.startsWith("[chat-host]")), result };
  } finally {
    console.log = was;
  }
}

/** A chat process that answers on its socket and then never gets further: still booting (with the steps
    `boot` sends, none for older code), or ready with an open that never answers (`opening` steps). */
function stuckRuntime(driver: () => InstanceType<typeof FakeDriver>, o: { state: "booting" | "ready"; boot?: object[]; opening?: object[] }): Connect {
  return (async (sock: string, opts: { build: string }) => {
    const spec = [...driver().started].reverse().find((s) => s.env.SOVA_CHAT_SOCK === sock)!;
    const [a, b] = pair();
    const runtimeEnd = new Link(a as never, { log: quiet });
    const link = new Link(b as never, { log: quiet });
    made.links.push(runtimeEnd, link);
    const hello = { t: "hello" as const, proto: CHAT_WIRE_PROTO, minProto: CHAT_WIRE_MIN_PROTO, epoch: 0, build: opts.build, pid: 4242, startedAt: 1, unit: spec.unit, sessionId: spec.env.SOVA_CHAT_ID!, path: spec.env.SOVA_CHAT_PATH!, state: o.state, seq: 0 };
    setImmediate(() => {
      for (const f of o.boot ?? []) runtimeEnd.send(f as never);
    });
    runtimeEnd.on("open", () => {
      for (const f of o.opening ?? []) runtimeEnd.send(f as never);
    });
    return { link, hello };
  }) as never;
}

const deathsOf = (t: { supervisor: { deathsFile(): string } }) =>
  readFileSync(t.supervisor.deathsFile(), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { detail?: string });

test("a start that never says ready while its process lives is slow, not broken code: the step is logged, the person is told why, and no older code starts", async () => {
  let t: ReturnType<typeof setup>;
  t = setup({
    deps: { bootWaitMs: 150, cpuSampleMs: 5, cpuWindowMs: 0 },
    sup: { cpuSeconds: () => Date.now() / 1000 }, // alive and using CPU: only slow
    wrap: () =>
      stuckRuntime(() => t.driver, {
        state: "booting",
        boot: [
          { t: "boot", phase: "starting", step: "chat code", stepMs: 0, totalMs: 40 },
          { t: "boot", phase: "starting", step: "extensions start", stepMs: 1_500, totalMs: 2_000 },
        ],
      }),
  });
  const s = session();
  const { lines, result } = await routerLog(() => t.router.acquire(s.path, false));
  assert.equal(result.status, "rejected");
  const reason = (result as PromiseRejectedResult).reason as Error & { name?: string };
  assert.equal(reason.name, "SlowStartError", "a live process out of budget is a slow start, never a failed process");
  assert.match(reason.message, /^Its process was still starting after \d+ s\.$/);
  const said = lines.find((l) => l.includes(`${s.id}: not ready after`));
  assert.match(said ?? lines.join("\n"), /: not ready after \d+\.\d s; stuck in extensions start for 1\.\d s \(answered after \d+\.\d s\)$/);
  // Its unit still runs: the slow start is stopped and recorded as the loss it is, never as broken code on older code.
  const detail = deathsOf(t).at(-1)?.detail ?? "";
  assert.match(detail, /^no hello: The chat process didn't answer \(hello\) in time\.; stuck in extensions start for 1\.\d s \(answered after \d+\.\d s\)$/);
});

test("a start whose link ends at once while its process lives is a failed process, not a slow start", async () => {
  let t: ReturnType<typeof setup>;
  // The hello never comes: the link is closed by the chat 10 ms in, its process still up.
  t = setup({
    deps: { cpuSampleMs: 5, cpuWindowMs: 0 },
    sup: { cpuSeconds: () => Date.now() / 1000 },
    wrap: () =>
      (async (sock: string, opts: never) => {
        const c = await (t.connect as unknown as (s: string, o: never) => Promise<{ link: InstanceType<typeof Link>; hello: object }>)(sock, opts);
        setTimeout(() => c.link.close({ reason: "lost" }), 10);
        return { link: c.link, hello: { ...c.hello, state: "booting" } };
      }) as never,
  });
  const s = session();
  const { result } = await routerLog(() => t.router.acquire(s.path, false));
  assert.equal(result.status, "rejected");
  const reason = (result as PromiseRejectedResult).reason as Error & { name?: string };
  assert.notEqual(reason.name, "SlowStartError", "a quick link end is no slow start, whatever the CPU");
  assert.match(reason.message, /This chat's process didn't start: it could not start its process/);
});

test("a live process that used no CPU while it never answered is not slow either: a process waiting on a lock is a failed start", async () => {
  let t: ReturnType<typeof setup>;
  t = setup({ deps: { bootWaitMs: 150, cpuSampleMs: 5, cpuWindowMs: 0 }, sup: { cpuSeconds: () => 1 }, wrap: () => stuckRuntime(() => t.driver, { state: "booting" }) });
  const s = session();
  const { result } = await routerLog(() => t.router.acquire(s.path, false));
  assert.equal(result.status, "rejected");
  const reason = (result as PromiseRejectedResult).reason as Error & { name?: string };
  assert.notEqual(reason.name, "SlowStartError");
  assert.match(reason.message, /This chat's process didn't start: it could not start its process/);
});

test("one deadline: a hello that says booting late gets only what is left of the 60 s, not a fresh boot wait", async () => {
  let t: ReturnType<typeof setup>;
  t = setup({
    deps: { startBudgetMs: 400, bootWaitMs: 400, cpuSampleMs: 5, cpuWindowMs: 0 },
    sup: { cpuSeconds: () => Date.now() / 1000 },
    wrap: () =>
      (async (sock: string, opts: never) => {
        await new Promise((r) => setTimeout(r, 200)); // the socket answers 200 ms in, still booting
        return (stuckRuntime(() => t.driver, { state: "booting" }) as unknown as (s: string, o: never) => Promise<unknown>)(sock, opts);
      }) as never,
  });
  const s = session();
  const t0 = Date.now();
  const { result } = await routerLog(() => t.router.acquire(s.path, false));
  const took = Date.now() - t0;
  assert.equal(result.status, "rejected");
  assert.equal(((result as PromiseRejectedResult).reason as Error & { name?: string }).name, "SlowStartError");
  assert.ok(took >= 380 && took < 600, `failed at the one 400 ms deadline, not 200 + 400 (${took} ms)`);
});

test("one start budget: the socket gets all 60 s, and a late answer inside it is no caller's failure", async () => {
  let retryForMs: number | undefined;
  const t = setup({
    wrap: (c) =>
      ((sock: string, opts: never) => {
        retryForMs = (opts as unknown as { retryForMs?: number }).retryForMs;
        return c(sock, opts);
      }) as never,
  });
  const s = session();
  await t.router.acquire(s.path, false);
  assert.equal(START_BUDGET_MS, 60_000, "the one value every start wait uses");
  assert.ok(retryForMs !== undefined && retryForMs > START_BUDGET_MS - 1_000 && retryForMs <= START_BUDGET_MS, `a socket still loading its code may take what the one deadline has left (${retryForMs} of ${START_BUDGET_MS})`);
});

test("a process that ends before it answers fails at once, never after the start budget", async () => {
  let t: ReturnType<typeof setup>;
  // A socket that never answers: only the process's end can end this start.
  t = setup({ wrap: () => (async () => new Promise(() => {})) as never });
  const s = session();
  const opening = t.router.acquire(s.path, false).then(
    (h) => ({ ok: true as const, h }),
    (err: Error) => ({ ok: false as const, err }),
  );
  for (let i = 0; i < 100 && t.driver.started.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(t.driver.started.length, 1, "its start is in flight");
  const t0 = Date.now();
  t.driver.die(t.driver.started[0]!.unit);
  const outcome = await Promise.race([opening, new Promise<null>((r) => setTimeout(() => r(null), 3_000))]);
  assert.ok(outcome, "the start was answered, not left to the budget");
  assert.ok(Date.now() - t0 < 3_000, `answered at once (${Date.now() - t0} ms), never 60 s`);
  assert.equal(outcome.ok, false);
  assert.match(outcome.ok ? "" : outcome.err.message, /This chat's process didn't start: it could not start its process \(its process ended before it answered\)/);
  t.router.detach();
});

test("a starting unit gets a head start, and its usual weight back once its hello says ready", async () => {
  const f = fakeCpu();
  const t = setup({ cpu: f.cpu });
  const s = session();
  const h = await t.router.acquire(s.path, false);
  const unit = t.driver.started[0]!.unit;
  assert.deepEqual(f.calls, [`boost ${unit}`, `end ${unit}`], "boosted from its start, ended at ready");
  assert.equal(h.where, "process");
  t.router.detach();
});

test("a start that fails gives the head start back too (a process that ended, a slow hello)", async () => {
  // Its process ends before it answers.
  const dead = fakeCpu();
  let deadT: ReturnType<typeof setup>;
  deadT = setup({ cpu: dead.cpu, wrap: () => (async () => new Promise(() => {})) as never });
  const deadOpen = deadT.router.acquire(session().path, false).catch((err: Error) => err);
  for (let i = 0; i < 100 && deadT.driver.started.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
  deadT.driver.die(deadT.driver.started[0]!.unit);
  await deadOpen;
  const unit1 = deadT.driver.started[0]!.unit;
  assert.deepEqual(dead.calls, [`boost ${unit1}`, `end ${unit1}`], "a dead process's start ends its head start");
  // Its hello never says ready while it lives.
  const slow = fakeCpu();
  let slowT: ReturnType<typeof setup>;
  slowT = setup({ cpu: slow.cpu, deps: { bootWaitMs: 100, cpuSampleMs: 5, cpuWindowMs: 0 }, sup: { cpuSeconds: () => Date.now() / 1000 }, wrap: () => stuckRuntime(() => slowT.driver, { state: "booting" }) });
  await slowT.router.acquire(session().path, false).catch(() => {});
  const unit2 = slowT.driver.started[0]!.unit;
  assert.deepEqual(slow.calls, [`boost ${unit2}`, `end ${unit2}`], "a slow start ends its head start too");
  deadT.router.detach();
  slowT.router.detach();
});

test("a worker's failed start tells its agent the cause once, the hold once, and to try again shortly", async () => {
  const slow = new SlowStartError("banner text", { chatId: "c", unit: "u", pid: 1, seconds: 60, answeredAfter: 0, stuck: null, holding: true, cores: 21 });
  assert.equal(
    workerStartError(slow, { step: "mr_1", max: 28, cores: 21 }).message,
    "The worker's process did not start: it was still starting after 60 s. The merge queue is checking a branch, so agents get at most 21 cores. Try again shortly.",
    "the hold clause once, never twice",
  );
  const dead = new NoProcess("its process ended before it answered");
  assert.equal(workerStartError(dead, null).message, "The worker's process did not start: its process ended before it answered. Try again shortly.");
  assert.equal(workerStartError(new Error("other"), null).message, "other", "anything else is its own error");
});

test("a server's start resets the head start of every chat it takes back", async () => {
  const f = fakeCpu();
  const t = setup({ cpu: f.cpu });
  const s = session();
  await t.router.acquire(s.path, false);
  const unit = t.driver.started[0]!.unit;
  t.router.detach();
  const next = t.again();
  try {
    next.start();
    await next.ready();
    assert.equal(next.get(s.path)?.where, "process", "taken back");
    assert.deepEqual(f.resets, [[unit]], "its unit's weight is set back at this server's start");
  } finally {
    next.detach();
  }
});

test("a start on older code reports no step: the record says so", async () => {
  let t: ReturnType<typeof setup>;
  // Alive but using no CPU: not the slow-start rule, so the old failed start (no older code here).
  t = setup({ deps: { bootWaitMs: 100 }, sup: { cpuSeconds: () => 0 }, wrap: () => stuckRuntime(() => t.driver, { state: "booting" }) });
  const s = session();
  const { lines, result } = await routerLog(() => t.router.acquire(s.path, false));
  assert.equal(result.status, "rejected");
  assert.match(lines.find((l) => l.includes(`${s.id}: not ready after`)) ?? "", /; no step reported \(answered after/);
  assert.match(deathsOf(t).at(-1)?.detail ?? "", /; no step reported \(answered after \d+\.\d s\)$/);
});

test("an open that never answers while the process lives and uses CPU is a slow start: no older code, and the head start lasts through the open", async () => {
  const events: { what: string; at: number }[] = [];
  const cpu = {
    boostStart: async () => void events.push({ what: "boost", at: Date.now() }),
    endStartBoost: async () => void events.push({ what: "end", at: Date.now() }),
    resetStartBoosts: async () => {},
  };
  let t: ReturnType<typeof setup>;
  t = setup({
    cpu,
    deps: { openWaitMs: 150, cpuSampleMs: 5, cpuWindowMs: 0 },
    sup: { cpuSeconds: () => Date.now() / 1000 },
    wrap: () => stuckRuntime(() => t.driver, { state: "ready", opening: [{ t: "boot", phase: "opening", step: "extensions start", stepMs: 0, totalMs: 300 }] }),
  });
  const s = session();
  const t0 = Date.now();
  const { lines, result } = await routerLog(() => t.router.acquire(s.path, false));
  assert.equal(result.status, "rejected");
  const reason = (result as PromiseRejectedResult).reason as Error & { name?: string };
  assert.equal(reason.name, "SlowStartError", "a live process using CPU whose open ran out is slow, never broken code");
  assert.match(reason.message, /still starting after \d+ s/);
  assert.equal(t.driver.started.length, 1, "one process, never a fallback start on older code");
  assert.deepEqual(events.map((e) => e.what), ["boost", "end"], "the head start is given and ended");
  assert.ok(events[1]!.at - t0 >= 130, `the head start lasted through the open wait (${events[1]!.at - t0} ms), not ended at ready`);
  assert.match(
    lines.find((l) => l.includes(`${s.id}: its open got no answer`)) ?? lines.join("\n"),
    /: its open got no answer after \d+\.\d s \(The chat process didn't answer \(opened\) in time\.\): stuck in extensions start for 0\.\d s$/,
  );
});

test("an open that never answers on a live process that used no CPU is still the old failed open: no older code here", async () => {
  let t: ReturnType<typeof setup>;
  t = setup({
    deps: { openWaitMs: 150, cpuSampleMs: 5, cpuWindowMs: 0 },
    sup: { cpuSeconds: () => 1 }, // alive but flat: waiting, not working
    wrap: () => stuckRuntime(() => t.driver, { state: "ready", opening: [{ t: "boot", phase: "opening", step: "extensions start", stepMs: 0, totalMs: 300 }] }),
  });
  const s = session();
  const { lines, result } = await routerLog(() => t.router.acquire(s.path, false));
  assert.equal(result.status, "rejected");
  const reason = (result as PromiseRejectedResult).reason as Error & { name?: string };
  assert.notEqual(reason.name, "SlowStartError", "a process that used no CPU is a hang, not a slow start");
  assert.equal(reason.message, "This chat's process didn't start: it did not open in its process (The chat process didn't answer (opened) in time.)");
  assert.equal(t.driver.started.length, 1, "no older code exists here: nothing to start");
  assert.match(lines.find((l) => l.includes(`${s.id}: it did not open in its process`)) ?? lines.join("\n"), /no older code to start it on/);
});

test("a chat's open names its steps in order, and its server hears them; a fast start adds no line to the server's log, a slow one adds one", async () => {
  const steps: string[] = [];
  const ends: boolean[] = [];
  const heard: string[] = [];
  const t = setup({
    openTrail: (send) => ({
      step: (name) => {
        steps.push(name);
        send({ t: "boot", phase: "opening", step: name, stepMs: 0, totalMs: 0 });
      },
      finish: (ok = true) => void ends.push(ok),
    }),
    wrap: (c) =>
      (async (sock: string, opts: never) => {
        const r = await (c as (s: string, o: never) => Promise<{ link: InstanceType<typeof Link> }>)(sock, opts);
        r.link.on("boot", (f) => void heard.push(f.step));
        return r;
      }) as never,
  });
  const fast = await routerLog(() => t.router.acquire(session().path, false));
  assert.equal(fast.result.status, "fulfilled");
  assert.deepEqual(steps, ["open file", "loadout", "extensions load", "session", "extensions start", "finish"]);
  assert.deepEqual(ends, [true]);
  assert.deepEqual(heard, steps, "each step reached the server");
  assert.deepEqual(fast.lines.filter((l) => / started in /.test(l)), []);

  const slow = setup({ deps: { slowStartMs: 0 } });
  const s = session();
  const logged = await routerLog(() => slow.router.acquire(s.path, false));
  assert.equal(logged.result.status, "fulfilled");
  assert.match(logged.lines.find((l) => l.includes(`${s.id}: started in`)) ?? "", /: started in \d+\.\d s \(answered after \d+\.\d s, ready after \d+\.\d s, opened after \d+\.\d s\)$/);
});

// An ask that needs the chat's handle is left for it (held by the link until the handle listens): the archive and
// idle-stop tests above fail when the open swallows the asks a real chat makes as it opens.
test("a chat's MCP list, asked while it opens, is answered before its open is, so no start waits on it; an ask that needs its handle isn't answered during the open", async () => {
  // A chat process that asks the server for its MCP list and for its links during its open (session_start runs
  // before `opened`, server/harness/pi/mcp.ts) and answers the open only once the list is answered or 2 s pass.
  const answers: { method: string; frame: unknown }[] = [];
  let t: ReturnType<typeof setup>;
  t = setup({
    deps: { openWaitMs: 5_000 },
    wrap: () =>
      (async (sock: string, opts: { build: string }) => {
        const spec = [...t.driver.started].reverse().find((s) => s.env.SOVA_CHAT_SOCK === sock)!;
        const [a, b] = pair(true);
        const runtimeEnd = new Link(a as never, { log: quiet });
        const link = new Link(b as never, { log: quiet });
        made.links.push(runtimeEnd, link);
        const hello = { t: "hello" as const, proto: CHAT_WIRE_PROTO, minProto: CHAT_WIRE_MIN_PROTO, epoch: 0, build: opts.build, pid: 4242, startedAt: 1, unit: spec.unit, sessionId: spec.env.SOVA_CHAT_ID!, path: spec.env.SOVA_CHAT_PATH!, state: "ready", seq: 0 };
        const methods = new Map([["q1", "mcp.list"], ["q2", "special.runStart"]]);
        runtimeEnd.on("answer", (f) => void answers.push({ method: methods.get(f.id) ?? f.id, frame: f }));
        runtimeEnd.on("open", (f) => {
          runtimeEnd.send({ t: "ask", id: "q1", method: "mcp.list", args: { path: f.path, cwd, sandboxOn: false, offMcp: [], onMcp: [] } });
          runtimeEnd.send({ t: "ask", id: "q2", method: "special.runStart", args: { leafId: null } });
          const until = Date.now() + 2_000;
          const answerOpen = () => {
            if (!answers.some((x) => x.method === "mcp.list") && Date.now() < until) return void setTimeout(answerOpen, 10);
            runtimeEnd.send({ t: "opened", id: f.id, ok: false, error: { message: "scripted: the open ends here" } });
          };
          answerOpen();
        });
        return { link, hello };
      }) as never,
  });
  const s = session();
  await routerLog(() => t.router.acquire(s.path, false));
  // A folder with no servers lists none: the server's own answer, as request() frames it.
  assert.deepEqual(answers, [{ method: "mcp.list", frame: { t: "answer", id: "q1", ok: true, result: { v: 1, servers: [] } } }]);
});

test("a Lookbook's Creative Director at work reads as running, though its chat is no ordinary one", async () => {
  const t = setup();
  const inside = t.router as unknown as { workers: { record(id: string): unknown }; remotes: Map<string, unknown>; workerPaths: Set<string>; workerStatus(id: string): string | undefined };
  const mirror = { running: false, starting: false, compacting: false };
  const rec = { chatId: "cd", path: "/w/cd.jsonl", state: "open" };
  inside.workers.record = (id) => (id === "cd" ? rec : undefined);
  inside.workerPaths.add(rec.path);
  inside.remotes.set(rec.path, { closed: false, path: rec.path, mirror });
  try {
    assert.equal(t.router.get(rec.path), undefined, "never handed out as an ordinary chat");
    assert.equal(inside.workerStatus("cd"), "idle");
    mirror.running = true;
    assert.equal(inside.workerStatus("cd"), "running");
    assert.equal(inside.workerStatus("other"), undefined);
    rec.state = "ended";
    assert.equal(inside.workerStatus("cd"), "ended");
  } finally {
    inside.remotes.delete(rec.path);
  }
});
