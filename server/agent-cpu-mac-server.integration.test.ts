// Run: pnpm test:int server/agent-cpu-mac-server.integration.test.ts
// The agents' CPU limit on macOS end to end, on a whole hermetic server (server/testing/hermetic-server.ts) with
// real chat processes and the scripted stand-in model, which runs the agent's own bash tool: the limit turned on from
// the page's own route (SOVA_AGENT_CPU=own: this copy holds its own agents, never another server's), then
// - a chat's command asking for 6 cores is held to 2, at utility QoS;
// - review blocker 1: at 1 core, `( yes & yes & ) ; exit` leaves two processes adopted by launchd, and together they
//   still use at most about 1 core once the call has returned (they are found by the session the command noted);
// - review blocker 2: the server is killed with SIGKILL while it holds a reparented grandchild paused, the limit saved
//   on; the next server on the same state root continues it before anything else (it runs again);
// - a server that stops (SIGTERM) continues everything it paused on its way out, as Linux lifts its hold.
// Every process measured or signalled here is one this file's server started; each is killed at the end. macOS on
// Bun only. Times are generous: the machine may be busy.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { loadLibproc } from "./agent-cpu-mac/libproc";
import { readSessions, sessionsDirOf } from "./agent-cpu-mac/sessions";
import type { ProcReader } from "./agent-cpu-mac/throttler";
import { authCookieName } from "./auth";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";

const reader = loadLibproc();
const skip = process.platform === "darwin" && reader ? false : "macOS on Bun only";
let s: HermeticServer | undefined;
/** Every process this file's chats started, killed at the end. */
const theirs = new Set<number>();

before(async () => {
  if (skip) return;
  s = await startHermeticServer({ env: { SOVA_AGENT_CPU: "own" }, bootTimeoutMs: 60_000 });
});
after(async () => {
  for (const p of theirs)
    try {
      process.kill(p, "SIGKILL");
    } catch {
      /* gone */
    }
  await s?.stop();
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, fn: () => T | undefined | false | null, ms = 30_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(50);
  }
}
async function api(method: string, path: string, body?: unknown, page = false): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { "content-type": "application/json", ...(page ? { cookie: `${authCookieName(s!.agentDir)}=${s!.token}` } : { "x-sova-token": s!.token }) };
  const r = await fetch(`${s!.base}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await r.text();
  try {
    return { status: r.status, body: JSON.parse(text) };
  } catch {
    return { status: r.status, body: text };
  }
}
/** The limit, as the user's page sets it. */
async function limit(maxCores: number | null) {
  const r = await api("PUT", "/api/settings/agent-cpu", { maxCores }, true);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.inForce, maxCores, JSON.stringify(r.body));
}
/** A chat, whose agent runs `command` with its bash tool (the stand-in model's `[[bash:…]]`). */
async function agentRuns(command: string): Promise<{ id: string; path: string }> {
  const ses = (await api("POST", "/api/sessions", { cwd: s!.work })).body as { id: string; path: string };
  const ws = new WebSocket(`${s!.base.replace("http", "ws")}/ws/chat?path=${encodeURIComponent(ses.path)}&tail=rest&wire=2`, { headers: { cookie: `${authCookieName(s!.agentDir)}=${s!.token}` } } as never);
  const frames: any[] = [];
  ws.addEventListener("message", (e) => frames.push(JSON.parse(String(e.data))));
  await until("the socket's hello", () => frames.find((f) => f.type === "hello"));
  ws.send(JSON.stringify({ type: "prompt", text: `[[bash:${command}]]`, clientId: "p1" }));
  return ses;
}
/** The live processes of the sessions a chat's commands noted, remembered for the cleanup. */
function noted(r: ProcReader, chatId: string): number[] {
  const sids = new Set(readSessions(sessionsDirOf(chatId)).map((n) => n.pid));
  const out = r.pids().filter((p) => {
    const i = r.info(p);
    return !!i && sids.has(i.sid) && !i.zombie;
  });
  for (const p of out) theirs.add(p);
  return out;
}
const cpu = (r: ProcReader, pids: number[]) => pids.reduce((t, p) => t + (r.cpuNs(p) ?? 0), 0);
async function coresOver(r: ProcReader, pids: () => number[], ms: number): Promise<number> {
  const c0 = cpu(r, pids());
  const t0 = Date.now();
  await sleep(ms);
  return (cpu(r, pids()) - c0) / ((Date.now() - t0) * 1e6);
}
const toolResult = (path: string) => readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((e) => e.type === "message" && e.message?.role === "toolResult" && e.message.toolName === "bash");
/** CPU time in the utility QoS bucket (rusage_info_v6 word 23), for one pid. */
function utilityTicks(pid: number): number {
  const name = "bun:ffi";
  const { dlopen, FFIType, ptr } = require(name);
  const lib = dlopen("/usr/lib/libSystem.B.dylib", { proc_pid_rusage: { args: [FFIType.i32, FFIType.i32, FFIType.ptr], returns: FFIType.i32 } });
  const ru = new BigUint64Array(64);
  return lib.symbols.proc_pid_rusage(pid, 6, ptr(ru)) === 0 ? Number(ru[23]) : 0;
}
const killAll = (pids: number[]) => {
  for (const p of pids)
    try {
      process.kill(p, "SIGKILL");
    } catch {
      /* gone */
    }
};

test("a chat's command asking for 6 cores is held to 2, at utility QoS", { skip }, async () => {
  const r = reader!;
  await limit(2);
  const ses = await agentRuns("for i in 1 2 3 4 5 6; do yes >/dev/null & done; sleep 30");
  const busy = await until("six busy processes", () => {
    const p = noted(r, ses.id).filter((q) => (r.cpuNs(q) ?? 0) > 5e7);
    return p.length >= 6 && p;
  });
  await sleep(1_000);
  const used = await coresOver(r, () => noted(r, ses.id), 4_000);
  assert.ok(used > 1.6 && used < 2.4, `the command used ${used.toFixed(2)} cores`);
  assert.ok(busy.every((p) => utilityTicks(p) > 0), "at utility QoS");
  killAll(noted(r, ses.id));
});

test("blocker 1: at 1 core, what `( yes & yes & ) ; exit` leaves behind is held to 1 core after the call returns", { skip }, async () => {
  const r = reader!;
  await limit(1);
  const ses = await agentRuns("( yes >/dev/null & yes >/dev/null & ) ; exit");
  await until("the bash call's result", () => toolResult(ses.path));
  const orphans = await until("the two orphans", () => {
    const p = noted(r, ses.id);
    return p.length === 2 && p;
  });
  assert.ok(orphans.every((p) => r.info(p)!.ppid === 1), "adopted by launchd");
  await sleep(500);
  const used = await coresOver(r, () => orphans, 4_000);
  assert.ok(used > 0.6 && used <= 1.2, `the orphans used ${used.toFixed(2)} cores`);
  killAll(orphans);
});

test("blocker 2: a server killed with SIGKILL while a reparented grandchild is paused; the next one on the same state root continues it", { skip }, async () => {
  const r = reader!;
  await limit(1);
  const loop = "sh -c 'while :; do :; done'";
  const ses = await agentRuns(`(${loop} &) ; (${loop} &) ; exit`);
  const kids = await until("the two grandchildren", () => {
    const p = noted(r, ses.id);
    return p.length === 2 && p.every((q) => r.info(q)!.ppid === 1) && p;
  });
  // The moment the throttler holds one paused, the server dies without a word.
  const paused = await until("one held paused", () => kids.find((p) => r.info(p)!.stopped), 20_000);
  process.kill(s!.pid, "SIGKILL");
  await sleep(1_000);
  const stat = (p: number) => spawnSync("ps", ["-o", "stat=", "-p", String(p)], { encoding: "utf8" }).stdout.trim();
  assert.match(stat(paused), /^T/, "left stopped by the killed server");
  // The limit stays saved on, as a crash leaves it (only an 'on' setting can have anything left paused: turning it off
  // continues everything before it saves off). The next server continues what the paused set's file names at start:
  // the one left stopped runs again rather than staying T for good.
  const before = s!.log().length;
  await s!.restart();
  await until("the leftovers continued at start", () => /continued \d+ process\(es\) an earlier server left paused/.test(s!.log().slice(before)), 10_000);
  assert.equal(r.pids().includes(paused), true);
  const own = await coresOver(r, () => [paused], 3_000);
  assert.ok(own > 0.1, `the one left paused runs again: ${own.toFixed(2)} cores`);
  killAll(kids);
});

test("a server that stops (SIGTERM: a restart, Update Sova) continues everything it paused on its way out, before any next start", { skip }, async () => {
  const r = reader!;
  await limit(1);
  const loop = "sh -c 'while :; do :; done'";
  const ses = await agentRuns(`(${loop} &) ; (${loop} &) ; exit`);
  const kids = await until("the two grandchildren", () => {
    const p = noted(r, ses.id);
    return p.length === 2 && p.every((q) => r.info(q)!.ppid === 1) && p;
  });
  await until("one held paused", () => kids.find((p) => r.info(p)!.stopped), 20_000);
  const server = s!.pid;
  process.kill(server, "SIGTERM");
  await until("the server gone", () => !r.info(server) || r.info(server)!.zombie, 30_000);
  const stat = (p: number) => spawnSync("ps", ["-o", "stat=", "-p", String(p)], { encoding: "utf8" }).stdout.trim();
  for (const p of kids) assert.doesNotMatch(stat(p), /^T/, `${p}: ${stat(p)}`);
  assert.equal(existsSync(join(s!.agentDir, "sova", "agent-cpu-paused.json")), false, "nothing left for the next start to continue");
  const used = await coresOver(r, () => kids, 2_000);
  assert.ok(used > 1.5, `running freely: ${used.toFixed(2)} cores`);
  rmSync(join(s!.agentDir, "sova", "agent-cpu.json"), { force: true });
  await s!.restart();
  killAll(kids);
});
