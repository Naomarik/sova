#!/usr/bin/env node
// The idle measurement: a hermetic Sova on the idle fixture (scripts/idle-fixture.mjs), left alone, with its
// processor time read from /proc and its idle read-out (GET /api/monitor/idle) read before and after each phase.
// Never the live server, never ~/.pi: the server is server/testing/hermetic-server.ts's throwaway one (Bun, as the
// service runs it, a stand-in model, a sentinel home), removed at the end.
//
//   node scripts/idle-measure.mjs [--seconds 600] [--warmup 90] [--phases none,ws,browser] [--out <file.json>]
//                                 [--strict] [--fs-budget 50] [--sessions 6000] [--jobs 1500] [--worktrees 60] [--adopted 10] [--live 5] [--projects 0] [--no-fs-counter] [--env KEY=VALUE ...] [--keep]
//
// Phases, one after another on the same server:
//   none     no client at all.
//   ws       one idle session-feed client (WS /ws/watch?feed=sessions&rows=1), as a window's list holds open.
//   browser  one idle Sova tab in a headless Chrome or Chromium (SOVA_TOUR_BROWSER, else chromium /
//            google-chrome-stable on PATH), opened on the chat list and left there: the page's own polls included.
// --strict fails (exit 1) on any counter of the no-client or feed-socket phase that isn't kept by decision (KEPT),
// and on file-system calls above --fs-budget per second (default 50; needs the preload, which this script sets):
// the check for sources slower than the standing test's 20 s windows and for stat-only sweeps.
// --no-fs-counter: no preload, as the live server runs (the counter's own cost, a few % of the main thread's busy time,
// is measurement); the read-out's fs.* counters then stay empty and --strict can't judge file-system calls.
// For each: the server's own CPU (utime+stime), the CPU of the children it started and reaped (cutime+cstime), the
// CPU of its live descendants, all as % of one core averaged over the phase, the peak 10 s window, and the read-out's
// counters that moved (list builds and causes, store bumps by line, feed diffs, child processes by program, command
// and line, named reads, timers that did work).
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildIdleFixture, seedAdoptedBuilds, startHeartbeats } from "./idle-fixture.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const val = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const all = (k) => args.flatMap((a, i) => (a === k ? [args[i + 1]] : []));
const seconds = Number(val("--seconds", "600"));
const warmup = Number(val("--warmup", "90"));
const phases = String(val("--phases", "none,ws")).split(",").filter(Boolean);
const out = val("--out");
const strict = args.includes("--strict");
/** --strict's budget of file-system calls per second (outside /proc, /sys). A stamp check by stat is fine at idle;
    a sweep that stats every chat or session file is not, and it is what this catches. */
const fsBudget = Number(val("--fs-budget", "50"));
const fixture = { sessions: Number(val("--sessions", "6000")), jobs: Number(val("--jobs", "1500")), worktrees: Number(val("--worktrees", "60")) };
const adoptedBuilds = Number(val("--adopted", "10"));
const liveChats = Number(val("--live", "5"));
/** --projects 0: register none of the fixture's repositories (no merge queue, no project git), to isolate them. */
const registerProjects = val("--projects", "all") !== "0";
const extraEnv = Object.fromEntries(all("--env").map((kv) => [kv.slice(0, kv.indexOf("=")), kv.slice(kv.indexOf("=") + 1)]));
const fsCounter = !args.includes("--no-fs-counter");
// The file-system counter must wrap node:fs before the server's modules link (server/idle-fs-preload.ts).
if (fsCounter) extraEnv.BUN_OPTIONS = `--preload ${join(ROOT, "server", "idle-fs-preload.ts")}${extraEnv.BUN_OPTIONS ? ` ${extraEnv.BUN_OPTIONS}` : ""}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TCK = (() => {
  try {
    return Number(execFileSync("getconf", ["CLK_TCK"]).toString().trim()) || 100;
  } catch {
    return 100;
  }
})();

/** utime, stime, cutime, cstime (ticks) and ppid of a pid, or null. */
function statOf(pid) {
  try {
    const s = readFileSync(`/proc/${pid}/stat`, "utf8");
    const f = s.slice(s.lastIndexOf(")") + 2).split(" ");
    return { ppid: Number(f[1]), utime: Number(f[11]), stime: Number(f[12]), cutime: Number(f[13]), cstime: Number(f[14]) };
  } catch {
    return null;
  }
}

/** Live descendants' own CPU (ticks), by pid. */
function descendants(root) {
  const kids = new Map();
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    const st = statOf(d);
    if (st) kids.set(Number(d), st);
  }
  const want = new Set([root]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [pid, st] of kids) if (!want.has(pid) && want.has(st.ppid)) (want.add(pid), (grew = true));
  }
  want.delete(root);
  const cpu = new Map();
  for (const pid of want) cpu.set(pid, kids.get(pid).utime + kids.get(pid).stime);
  return cpu;
}

/** Each thread's own CPU (ticks), by thread name (Bun's main, GC helpers, the allocator's scavenger, pools…). */
function threads(pid) {
  const out = {};
  try {
    for (const t of readdirSync(`/proc/${pid}/task`)) {
      try {
        const name = readFileSync(`/proc/${pid}/task/${t}/comm`, "utf8").trim().replace(/\d+$/, "#") || "?";
        const st = statOf(`${pid}/task/${t}`);
        if (st) out[name] = (out[name] ?? 0) + st.utime + st.stime;
      } catch {
        // gone
      }
    }
  } catch {
    // gone
  }
  return out;
}

function sample(pid) {
  const st = statOf(pid);
  if (!st) throw new Error("the server is gone");
  return { at: Date.now(), self: st.utime + st.stime, user: st.utime, sys: st.stime, reaped: st.cutime + st.cstime, live: descendants(pid), threads: threads(pid) };
}

/** The numeric leaves that moved between two read-outs, by dotted path. */
function moved(a, b, prefix = "", outMap = {}) {
  for (const k of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) {
    const x = a?.[k];
    const y = b?.[k];
    const key = prefix ? `${prefix}.${k}` : k;
    if (["startedAt", "at", "cpuMicros"].includes(k) && !prefix) continue;
    if (typeof y === "number" || typeof x === "number") {
      const d = (y ?? 0) - (x ?? 0);
      if (d !== 0 && k !== "listeners") outMap[key] = d;
    } else if (y && typeof y === "object") moved(x, y, key, outMap);
  }
  return outMap;
}

async function readout(server) {
  const r = await fetch(`${server.base}/api/monitor/idle`, { headers: { "x-sova-token": server.token } });
  if (!r.ok) throw new Error(`/api/monitor/idle answered ${r.status}`);
  return r.json();
}

async function wsClient(server) {
  const { default: WebSocket } = await import("ws");
  const url = `${server.base.replace(/^http/, "ws")}/ws/watch?feed=sessions&rows=1`;
  const ws = new WebSocket(url, { headers: { "x-sova-token": server.token, host: new URL(server.base).host } });
  let frames = 0;
  let bytes = 0;
  ws.on("message", (d) => {
    frames++;
    bytes += d.length ?? 0;
  });
  await new Promise((ok, fail) => (ws.once("open", ok), ws.once("error", fail)));
  return { stats: () => ({ frames, bytes }), close: async () => ws.close() };
}

function findBrowser() {
  if (process.env.SOVA_TOUR_BROWSER) return process.env.SOVA_TOUR_BROWSER;
  for (const name of ["chromium", "google-chrome-stable", "chromium-browser", "google-chrome"]) {
    try {
      return execFileSync("which", [name]).toString().trim();
    } catch {
      // next
    }
  }
  throw new Error("no Chrome or Chromium on PATH (set SOVA_TOUR_BROWSER)");
}

async function browserClient(server) {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  let requests = 0;
  const byPath = {};
  page.on("request", (r) => {
    requests++;
    const u = new URL(r.url());
    const key = `${r.method()} ${u.pathname.replace(/\/[0-9a-f-]{20,}/g, "/:id")}`;
    byPath[key] = (byPath[key] ?? 0) + 1;
  });
  await page.goto(`${server.base}/`, { waitUntil: "load" });
  await sleep(5000);
  const settledAt = requests;
  return { stats: () => ({ requests: requests - settledAt, byPath }), close: () => browser.close() };
}

const pct = (ticks, ms) => Math.round(((ticks / TCK) * 1000 * 10000) / ms) / 100;

async function phase(server, name) {
  const client = name === "ws" ? await wsClient(server) : name === "browser" ? await browserClient(server) : null;
  // A client's own arrival (its first full list, the page's first reads) is no idle work.
  if (client) await sleep(Math.min(60, warmup) * 1000);
  const r0 = await readout(server);
  const s0 = sample(server.pid);
  const windows = [];
  let prev = s0;
  const end = s0.at + seconds * 1000;
  while (Date.now() < end) {
    await sleep(Math.min(10_000, end - Date.now()));
    const s = sample(server.pid);
    windows.push(pct(s.self - prev.self, s.at - prev.at));
    prev = s;
  }
  const s1 = prev;
  const r1 = await readout(server);
  const ms = s1.at - s0.at;
  let liveTicks = 0;
  for (const [pid, t] of s1.live) liveTicks += t - (s0.live.get(pid) ?? 0);
  const byThread = {};
  for (const [k, v] of Object.entries(s1.threads)) {
    const d = v - (s0.threads[k] ?? 0);
    if (d > 0) byThread[k] = pct(d, ms);
  }
  // The Resource monitor's own sampler (its ticks and their cost), as it reports itself.
  const monitor = await fetch(`${server.base}/api/monitor`, { headers: { "x-sova-token": server.token } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const result = {
    phase: name,
    threads: byThread,
    monitorSampler: monitor?.sampler ?? null,
    seconds: Math.round(ms / 1000),
    cpu: {
      server: pct(s1.self - s0.self, ms),
      serverUser: pct(s1.user - s0.user, ms),
      serverSys: pct(s1.sys - s0.sys, ms),
      reapedChildren: pct(s1.reaped - s0.reaped, ms),
      liveDescendants: pct(liveTicks, ms),
      peak10s: Math.max(0, ...windows),
    },
    fsSampleEvery: r1?.fs?.sampleEvery ?? r0?.fs?.sampleEvery ?? 64,
    counters: moved(r0, r1),
    client: client?.stats() ?? null,
  };
  await client?.close();
  return result;
}

/**
 * --strict: what an idle server may still do over a whole phase, and nothing else. The standing test
 * (server/idle-zero.integration.test.ts) sees 20 s windows; this sees sources slower than that (a sweep every few
 * minutes, a read every few seconds a short window misses). Judged on name-free totals of the no-client and
 * feed-socket phases (the tab's own requests are someone looking): no child process, no row built, no store bump,
 * no named read, no timer work, except what is kept by decision.
 */
const KEPT = [
  // The window's once-a-minute safety check (q1) and what it sets off: a build keeping every row, its comparison and frame.
  /^timers\.feed safety net$/,
  /^(list\.(builds|listed|kept|rowsKept|tracked\.(builds|full|statSweeps|joined))|feed\.diffs|reads\.ws frame\.(count|bytes))$/,
  // The feed watch's own clocks while a window listens (its live check and folder re-sync).
  /^timers\.feed watch (live check|re-sync)$/,
  // The supervisor's /proc poll of running chats under the detached driver only (no unit events): checked below.
  /^timers\.chat supervisor watch$/,
  // File-system calls are judged by their rate against --fs-budget (below), not one by one.
  /^fs\./,
];

/**
 * Kept by decision within a bound, as in the standing test: over the bound a key is listed with its bound.
 * `writers` counts the live records that heartbeat every 3 s (the fixture's terminal chats and the adopted builds' chats).
 */
const BOUNDED = [
  // The live folder is listed again behind its watch at most once a minute.
  { match: /^list\.liveListings$/, bound: (r) => Math.ceil(r.seconds / 60), why: "at most once a minute" },
  // A heartbeat's rename moves the folder's stamp, so its read also looks at the folder's names (live.ts liveNameChecks).
  { match: /^list\.liveNameChecks$/, bound: (r, w) => 2 * w * (Math.ceil(r.seconds / 3) + 1), why: "at most two looks at the names per heartbeat" },
  // A heartbeat's own record is read when the watch names it and once more after its settle window (live.ts).
  { match: /^reads\.live records\.count$/, bound: (r, w) => 2 * w * (Math.ceil(r.seconds / 3) + 1), why: "at most two reads per heartbeat" },
  { match: /^reads\.live records\.bytes$/, bound: () => Infinity, why: "judged by the count" },
  // The tour sweep's 60 s pass (§app.tours/storage keeps a cheap periodic sweep); its file calls are in the fs budget.
  { match: /^calls\.tour sweep pass( |$)/, bound: (r) => Math.ceil(r.seconds / 60) + 1, why: "one pass a minute" },
  // The wake keeper's full pass over every home, every 10 minutes (wake-keeper.ts WAKE_HOMES_PASS_MS), and its tick's
  // checks of the folders known to hold wakes (in the fs budget).
  { match: /^timers\.wake keeper sweep$/, bound: (r) => Math.ceil(r.seconds / 600) + 1, why: "one full pass per 10 minutes" },
  { match: /^reads\.wake folders checked\./, bound: () => Infinity, why: "stats only, in the fs budget" },
  // With a client only: the safety check's build, asked by the list itself (no other caller in its chain).
  { match: /^calls\.list build( server\/sessions-index\.ts:\d+( < server\/sessions-index\.ts:\d+)*( < server\/index\.ts:\d+)?)?$/, bound: (r) => (r.phase === "none" ? 0 : Infinity), why: "the safety check's build, with a client only" },
];

/** The file-system calls of a phase by the deepest in-tree file of each sampled caller chain, estimated (× sampleEvery). */
function fsByFile(counters, sampleEvery = 64) {
  const step = typeof sampleEvery === "number" && Number.isFinite(sampleEvery) && sampleEvery >= 1 ? sampleEvery : 64;
  const by = new Map();
  for (const [k, v] of Object.entries(counters)) {
    if (!k.startsWith("fs.sampledCallers.")) continue;
    const chain = k.slice("fs.sampledCallers.".length).split(" ").slice(1).join(" ").split(" < ");
    const file = (chain.at(-1) ?? "?").replace(/:\d+$/, "");
    by.set(file, (by.get(file) ?? 0) + v * step);
  }
  return [...by].sort((a, b) => b[1] - a[1]);
}
function strictVerdict(results, serverLog) {
  const detached = /\[chat-host\][^\n]*detached sessions/.test(serverLog);
  const writers = (meta.live ?? 0) + (meta.adopted?.started ?? 0);
  const out = [];
  for (const r of results) {
    if (r.phase === "browser") continue;
    for (const [k, v] of Object.entries(r.counters)) {
      if (k === "timers.chat supervisor watch" && !detached) out.push(`${r.phase}: ${k} +${v} (systemd driver: the watch must make no pass)`);
      else if (KEPT.some((re) => re.test(k)) || k.startsWith("changes.storeCallers.")) continue;
      else {
        const b = BOUNDED.find((e) => e.match.test(k));
        const limit = b?.bound(r, writers);
        if (b && v <= limit) continue;
        out.push(b ? `${r.phase}: ${k} +${v} (over its bound ${limit}: ${b.why})` : `${r.phase}: ${k} +${v}`);
      }
    }
    if (r.cpu.reapedChildren > 0 && !(r.counters["spawns.total"] > 0) && !(meta.adopted?.started > 0)) out.push(`${r.phase}: children used ${r.cpu.reapedChildren}% with no child counted`);
    const fsRate = (r.counters["fs.total"] ?? 0) / Math.max(1, r.seconds);
    if (!fsCounter) continue;
    if (fsRate > fsBudget)
      out.push(`${r.phase}: ${fsRate.toFixed(0)} file-system calls/s (budget ${fsBudget}): ${fsByFile(r.counters, r.fsSampleEvery).slice(0, 6).map(([f, n]) => `${f} ~${Math.round(n / r.seconds)}/s`).join(", ")}`);
  }
  return out;
}

function summary(results, meta) {
  const lines = [`Idle measurement: ${meta.fixture.sessions} sessions, ${meta.fixture.jobs} ended jobs, ${meta.fixture.worktrees} worktrees, adopted builds ${JSON.stringify(meta.adopted ?? null)}, ${meta.live ?? 0} terminal chats heartbeating; ${seconds} s per phase after ${warmup} s warm-up; boot ${meta.bootMs} ms${fsCounter ? "" : "; fs counter off (no preload)"}`];
  for (const r of results) {
    lines.push("", `## ${r.phase} (${r.seconds} s)`);
    lines.push(`server ${r.cpu.server}% of a core (user ${r.cpu.serverUser}, sys ${r.cpu.serverSys}); reaped children ${r.cpu.reapedChildren}%; live descendants ${r.cpu.liveDescendants}%; peak 10 s ${r.cpu.peak10s}%`);
    lines.push(`  threads: ${Object.entries(r.threads ?? {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}%`).join(", ")}`);
    if (r.counters["fs.total"]) lines.push(`  file-system calls: ${Math.round(r.counters["fs.total"] / Math.max(1, r.seconds))}/s; by file: ${fsByFile(r.counters, r.fsSampleEvery).slice(0, 6).map(([f, n]) => `${f} ~${Math.round(n / r.seconds)}/s`).join(", ")}`);
    if (r.monitorSampler) lines.push(`  resource monitor: every ${r.monitorSampler.intervalMs} ms, avg tick ${r.monitorSampler.avgTickMs} ms, last ${r.monitorSampler.lastTickMs} ms`);
    const c = Object.entries(r.counters).sort(([a], [b]) => a.localeCompare(b));
    for (const [k, v] of c) lines.push(`  ${k}: ${v}`);
    if (r.client) lines.push(`  client: ${JSON.stringify(r.client)}`);
  }
  return lines.join("\n");
}

const { startHermeticServer } = await import(join(ROOT, "server", "testing", "hermetic-server.ts"));
let built = null;
const t0 = Date.now();
const server = await startHermeticServer({
  bootTimeoutMs: 300_000,
  keep: args.includes("--keep"),
  env: { SOVA_GIT_MAINTENANCE: "off", ...extraEnv },
  prepare: ({ agentDir, chatHomes, work }) => {
    built = buildIdleFixture({ agentDir, chatHomes, work, ...fixture });
  },
});
const meta = { fixture: { ...fixture, ...built, repos: built.repos.length }, bootMs: server.bootMs, setupMs: 0, scratch: server.scratch };
try {
  const api = async (method, path, body) => {
    const r = await fetch(`${server.base}${path}`, { method, headers: { "x-sova-token": server.token, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await r.text();
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text}`);
    return JSON.parse(text);
  };
  const projects = [];
  if (registerProjects) for (const root of built.repos) projects.push((await api("POST", "/api/projects", { root })).project.id);
  // Adopted builds (the report's Z1): coding sessions that adopted a worktree their session made.
  if (adoptedBuilds > 0 && projects.length) meta.adopted = await seedAdoptedBuilds({ api, root: built.repos[0], projectId: projects[0], count: adoptedBuilds });
  // Chats open in a terminal: their live records' 3 s heartbeats, for the whole run.
  const beats = liveChats > 0 ? startHeartbeats({ agentDir: server.agentDir, sessions: built.liveCandidates.slice(0, liveChats) }) : null;
  meta.live = liveChats;
  meta.setupMs = Date.now() - t0;
  console.error(`[idle-measure] server up (boot ${server.bootMs} ms), ${built.sessions} sessions; warming up ${warmup} s`);
  await sleep(warmup * 1000);
  const results = [];
  for (const p of phases) {
    console.error(`[idle-measure] phase ${p}: ${seconds} s`);
    results.push(await phase(server, p));
  }
  beats?.stop();
  const report = { meta, results };
  if (out) writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(summary(results, meta));
  if (strict) {
    const bad = strictVerdict(results, server.log());
    report.strict = bad;
    if (out) writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
    console.log(bad.length ? `\nSTRICT: ${bad.length} idle source(s) left\n${bad.map((b) => `  ${b}`).join("\n")}` : "\nSTRICT: nothing left");
    if (bad.length) process.exitCode = 1;
  }
} finally {
  const changes = await server.stop();
  if (changes.length) console.error(`[idle-measure] the sentinel home changed: ${changes.join(", ")}`);
}
