// The standing idle check: a hermetic server on the idle fixture (scripts/idle-fixture.mjs), left alone with no
// client and then with one idle session-feed client, must do no work: no list build, no store bump, no feed diff,
// no child process, no named read, no timer that did work (the idle read-out, GET /api/monitor/idle), and no child
// processor time (/proc). Timer periods are shortened (SOVA_IDLE_TICK_SCALE) so each window outlasts the minute
// timers' periods.
//
// KNOWN lists the idle work today's code still does, each with the branch that removes it. When your branch removes
// a source, delete its entry here in the same change: the run prints entries that matched nothing, and the checker
// holds them to it. Anything that moves and no entry names fails the test: new idle work.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { buildIdleFixture, type IdleFixture } from "../scripts/idle-fixture.mjs";
import { type HermeticServer, startHermeticServer } from "./testing/hermetic-server";

interface Known {
  /** A moved counter's dotted key (as `moved` names it) this entry covers. */
  match: RegExp;
  branch: string;
  why: string;
}

// prettier-ignore
const KNOWN: Known[] = [
  // a2–a4, a10: the session list and the feed.
  { match: /^(list|changes|feed)\./, branch: "feat/idle-session-list", why: "list builds, store bumps and feed diffs (feed safety net, keep expiry, unwatched builds of the 10 s ticks)" },
  { match: /^reads\.ws frame\./, branch: "feat/idle-session-list", why: "the feed's rows frames that follow its diffs" },
  { match: /^reads\.session summaries save\./, branch: "feat/idle-session-list", why: "the saved list rewritten whole when marked changed" },
  { match: /^timers\.(attention signals tick|message labels tick)$/, branch: "feat/idle-session-list", why: "a3: 10 s ticks over the whole list" },
  { match: /^spawns\.byCaller\.server\/project-root\.ts:/, branch: "feat/idle-session-list", why: "project rows read Git's root on each list build" },
  { match: /^spawns\.byCaller\.server\/networks\/probe\.ts:/, branch: "feat/idle-session-list", why: "a10: the network probe's `ip` every few seconds" },
  // a5: coding sessions.
  { match: /^timers\.build merged read$/, branch: "feat/idle-coding-sessions", why: "build-merged's 30 s re-read of each build" },
  { match: /^reads\.transcript whole read\./, branch: "feat/idle-coding-sessions", why: "adopted builds' whole transcripts re-read for their worktree" },
  // a6: tours.
  { match: /^timers\.tour owner sweep$/, branch: "feat/idle-tours", why: "the 60 s owner sweep" },
  { match: /^reads\.tour owner headers\./, branch: "feat/idle-tours", why: "the sweep's header read of every transcript" },
  // a7: background jobs.
  { match: /^(timers\.jobs keeper|reads\.job records\.)/, branch: "feat/idle-jobs", why: "the 5 s keeper re-reads every job record" },
  // a8: Git.
  { match: /^timers\.(merge queue served pass|readiness re-read by age)$/, branch: "feat/idle-git", why: "the 5 s served-roots pass; idle readiness re-reads" },
  { match: /^spawns\.byCaller\.(server\/merge-queue\/guard\.ts:|server\/project-services\/engine\.ts:.* < server\/project-services\/deploy-recipe\.ts:|server\/worktrees\.ts:)/, branch: "feat/idle-git", why: "the served pass's git (symbolic-ref, rev-parse, show of the definition); readiness git" },
  // a9: services.
  { match: /^timers\.(services restart-limit watch|chat supervisor watch)$/, branch: "feat/idle-services", why: "systemctl polls every 10 s and 2 s" },
  { match: /^spawns\.byCaller\.server\/project-services\/drivers\.ts:/, branch: "feat/idle-services", why: "systemctl list-units of the project units" },
  // a11: the statecharts log.
  { match: /^reads\.statecharts log rows\./, branch: "feat/idle-project-log", why: "the whole log re-read per read" },
  // Kept by design (q1): the feed's once-a-minute safety check while a window is open. It stays; what it may set
  // off (a list build, a bump, a diff) is the session list's entries above, and goes when they do.
  { match: /^timers\.feed safety net$/, branch: "(kept: the window's once-a-minute safety check)", why: "asserted below: fires with a client, never without" },
  // Summaries of the per-caller rows above: covered while any caller is.
  { match: /^spawns\.(total|byProgram\.|byCommand\.)/, branch: "(each spawns.byCaller entry above)", why: "totals of the callers" },
];

const SCALE = "0.1";
/** Each window outlasts the scaled minute timers (60 s × 0.1 = 6 s) twice. */
const WINDOW_MS = 13_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function moved(a: unknown, b: unknown, prefix = "", out: Record<string, number> = {}): Record<string, number> {
  const x = (a ?? {}) as Record<string, unknown>;
  const y = (b ?? {}) as Record<string, unknown>;
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
    if (!prefix && ["startedAt", "at", "cpuMicros"].includes(k)) continue;
    if (k === "listeners") continue;
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof x[k] === "number" || typeof y[k] === "number") {
      const d = ((y[k] as number) ?? 0) - ((x[k] as number) ?? 0);
      if (d !== 0) out[key] = d;
    } else if (y[k] && typeof y[k] === "object") moved(x[k], y[k], key, out);
  }
  return out;
}

/** Reaped children's processor time (cutime + cstime, in ticks) of a pid. */
function childTicks(pid: number): number {
  const s = readFileSync(`/proc/${pid}/stat`, "utf8");
  const f = s.slice(s.lastIndexOf(")") + 2).split(" ");
  return Number(f[13]) + Number(f[14]);
}

let server: HermeticServer;
let fixture: IdleFixture;
const readout = async (): Promise<Record<string, unknown>> => {
  const r = await fetch(`${server.base}/api/monitor/idle`, { headers: { "x-sova-token": server.token } });
  assert.equal(r.status, 200);
  return (await r.json()) as Record<string, unknown>;
};

/** What one idle window moved: the read-out's counters, and children's processor time. */
async function window(): Promise<{ counters: Record<string, number>; childTicks: number }> {
  const r0 = await readout();
  const c0 = childTicks(server.pid);
  await sleep(WINDOW_MS); // proves nothing happens: the window outlasts every scaled idle period
  const r1 = await readout();
  return { counters: moved(r0, r1), childTicks: childTicks(server.pid) - c0 };
}

const used = new Set<Known>();
function unexplained(counters: Record<string, number>): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(counters)) {
    const hit = KNOWN.find((e) => e.match.test(k));
    if (hit) used.add(hit);
    else out.push(`${k}: +${v}`);
  }
  return out;
}

describe("an idle server does no work", { skip: process.platform !== "linux" && "reads /proc" }, () => {
  before(async () => {
    server = await startHermeticServer({
      bootTimeoutMs: 120_000,
      env: { SOVA_IDLE_TICK_SCALE: SCALE },
      prepare: ({ agentDir, chatHomes, work }) => {
        fixture = buildIdleFixture({ agentDir, chatHomes, work, sessions: 300, jobs: 60, jobChats: 20, repos: 2, worktrees: 6, bigSessions: 3, bigBytes: 200_000 });
      },
    });
    for (const root of fixture.repos) {
      const r = await fetch(`${server.base}/api/projects`, { method: "POST", headers: { "x-sova-token": server.token, "content-type": "application/json" }, body: JSON.stringify({ root }) });
      assert.ok(r.ok, `registering a fixture project: ${r.status} ${await r.text()}`);
    }
    // The start's own work and the projects' first passes, which no idle window may count.
    await sleep(15_000); // waits out the start: its first passes run within a scaled minute
  });
  after(async () => {
    await server?.stop();
    const stale = KNOWN.filter((e) => !used.has(e) && !e.branch.startsWith("("));
    if (stale.length) console.log(`[idle-zero] allowlist entries that matched nothing (remove them if your branch fixed them):\n${stale.map((e) => `  ${e.match} (${e.branch})`).join("\n")}`);
  });

  test("the read-out counts in this server (the control: the start spawned and built)", async () => {
    const r = (await readout()) as { spawns: { total: number }; list: { builds: number } };
    assert.ok(r.spawns.total > 0, "the start ran git: a read-out that counts nothing proves nothing");
    assert.ok(r.list.builds > 0);
  });

  test("with no client, nothing moves that no known entry names", async () => {
    const w = await window();
    console.log(`[idle-zero] no client: ${JSON.stringify(w)}`);
    assert.equal(w.counters["timers.feed safety net"] ?? 0, 0, "no window, no safety check");
    assert.deepEqual(unexplained(w.counters), [], "new idle work with no client");
    if (!Object.keys(w.counters).some((k) => k.startsWith("spawns."))) assert.equal(w.childTicks, 0, "children ran that the read-out didn't count");
  });

  test("with one idle feed client, nothing moves that no known entry names", async () => {
    const { default: WebSocket } = await import("ws");
    const ws = new WebSocket(`${server.base.replace(/^http/, "ws")}/ws/watch?feed=sessions&rows=1`, { headers: { "x-sova-token": server.token } });
    await new Promise((ok, fail) => (ws.once("open", ok), ws.once("error", fail)));
    try {
      await sleep(3000); // the connection's own first full list, which is no idle work
      const w = await window();
      console.log(`[idle-zero] one feed client: ${JSON.stringify(w)}`);
      // The control for this window: the client's safety check ran (twice a window at this scale), so the window
      // really had a client and outlasted a scaled minute.
      assert.ok((w.counters["timers.feed safety net"] ?? 0) >= 1, "the feed's safety check ran in the window");
      assert.deepEqual(unexplained(w.counters), [], "new idle work with one feed client");
      if (!Object.keys(w.counters).some((k) => k.startsWith("spawns."))) assert.equal(w.childTicks, 0, "children ran that the read-out didn't count");
    } finally {
      ws.close();
    }
  });
});
