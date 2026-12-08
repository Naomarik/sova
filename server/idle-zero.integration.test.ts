// The standing idle check: a hermetic server on the idle fixture (scripts/idle-fixture.mjs), left alone with no
// client and then with one idle session-feed client, must do no work: no list build, no store bump, no feed diff,
// no child process, no named read, no timer that did work (the idle read-out, GET /api/monitor/idle), and no child
// processor time (/proc). Timer periods are shortened (SOVA_IDLE_TICK_SCALE, server/idle-readout.ts idlePeriod) so
// each window outlasts twice the longest idle period (5 minutes, scaled) and every shorter one.
//
// The rule rests on name-free totals (child processes, list builds, rows built, store bumps, feed diffs, timer work,
// bytes read, children's processor time): each one that moved must be explained, key by key, by a KNOWN entry; a
// renamed timer, a new reader or a new spawning line is a key no entry names, and fails. KNOWN lists the idle work
// today's code still does, each with the branch that removes it: when your branch removes a source, delete its entry
// in the same change (the run prints entries that matched nothing). SOVA_IDLE_STRICT=1 (the final run, all branches
// merged) fails on any branch-named entry that still matches. An entry marked `unexercised` names a source the fixture
// doesn't set off yet: it can't move here, so deleting it proves nothing.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { buildIdleFixture, type IdleFixture, startHeartbeats } from "../scripts/idle-fixture.mjs";
import { type HermeticServer, startHermeticServer } from "./testing/hermetic-server";
import { FS_SAMPLE } from "./idle-readout";

interface Known {
  /** A moved counter's dotted key (as `moved` names it) this entry covers. */
  match: RegExp;
  branch: string;
  why: string;
  /** The fixture doesn't set this source off (yet): it matches nothing before or after its fix. */
  unexercised?: true;
  /** Explains a key only in a window where a counter matching this moved too (a sampled chain cut short before the
      frame that names its owner, taken as that owner's only while the owner's own pass ran). */
  onlyWith?: RegExp;
}

// prettier-ignore
const KNOWN: Known[] = [
  // Kept by design: a terminal chat's heartbeat (a write from outside, every 3 s) is read alone: its own record, never
  // the folder (live.ts), and once more after its settle window. Asserted below: at most two reads per heartbeat written.
  { match: /^reads\.live records\./, branch: "(kept: each heartbeat's own record, read alone)", why: "asserted below: at most two reads per heartbeat" },
  // Kept, bounded (asserted below): the wake keeper's tick stats the state root's wakes folder and each home known to hold
  // wakes (server/wake-keeper.ts WakeHomes), here the fixture's job chats' end cards; no walk of every home.
  { match: /^(reads\.wake folders checked\.count|fs\.sampledCallers\.statSync server\/wake-keeper\.ts:\d+ < server\/wake-keeper\.ts:.*)$/, branch: "(kept: the wake keeper's check of the folders holding wakes)", why: "asserted below: at most one stat per such folder per tick" },
  // File-system calls outside /proc and /sys: judged by their sampled callers (fs.sampledCallers.*), each named
  // below like a spawn's; the totals are summaries of those.
  { match: /^fs\.(total|byFunction\.|counting|sampleEvery)/, branch: "(each fs.sampledCallers entry)", why: "totals of the sampled callers" },
  // Kept by design: a heartbeat's own record (live.ts: one open and read of it) and the folder's stat each reader takes,
  // from the feed watch's live check 200 ms after the event. Bounded by the heartbeat reads asserted below.
  { match: /^fs\.sampledCallers\.\S+ server\/live\.ts:\d+ < server\/live\.ts:\d+ < (server\/live\.ts|server\/session-feed-watch\.ts|server\/index\.ts):\d+/, branch: "(kept: each heartbeat's own record and the live folder's stat)", why: "bounded with the heartbeat reads asserted below" },
  // Before the session list's entry, so a chain through the tour sweep (its owner roots: chat-homes/root.ts, orgs.ts)
  // is the tours' own.
  { match: /^fs\.sampledCallers\..*server\/tours\//, branch: "feat/idle-tours", why: "the sweep's owner roots and headers" },
  // The tour sweep's owner roots (tours/ownership.ts → paths.ts extraSessionRoots → the org index's stat), sampled
  // with the chain cut before server/tours/: the tours' own only in a window where a tour sweep pass ran.
  { match: /^fs\.sampledCallers\.statSync server\/orgs\.ts:\d+ < server\/orgs\.ts:\d+ < server\/orgs\.ts:\d+ < server\/paths\.ts:\d+$/, branch: "feat/idle-tours", why: "the sweep's owner roots, the chain cut before server/tours/", onlyWith: /^(timers\.tour owner sweep|calls\.tour sweep pass)$/ },
  // listProjects (projects/spaces.ts:84 → contributions.ts spaceOf) checks the org index's stat once per project per call;
  // at idle its callers are the merge queue's 5 s served pass (merge-queue/served.ts:113) and setup-chat's loop.
  { match: /^fs\.sampledCallers\.statSync server\/orgs\.ts:\d+ < server\/orgs\.ts:\d+ < server\/orgs\.ts:\d+ < server\/projects\/contributions\.ts:\d+/, branch: "feat/idle-git", why: "the served pass's listProjects: one org-index stat per project per pass" },
  // The homes' change log, polled at most once a second while something reads the homes' records (chat-homes/records.ts
  // CHECK_MS), and the backstop's stat of every active home's chat/ folder every 5 minutes (BACKSTOP_MS, unscaled):
  // seen with a client (the safety check's build reads seen, titles, signals). The backstop is the open question.
  { match: /^fs\.sampledCallers\..*server\/chat-homes\//, branch: "feat/idle-session-list", why: "the homes' change-log poll (1 s) and the records backstop's stat of every active home (5 min)" },
  // Kept, bounded: the Overseer's 20 s tick checks its settings and state by their stat (stamp-memo.ts), reading neither
  // unless one changed: a stat or two per tick, whatever the chats.
  { match: /^fs\.sampledCallers\.statSync server\/stamp-memo\.ts:\d+ < server\/overseer-store\.ts:\d+ < server\/overseer\.ts:\d+/, branch: "(kept: the Overseer's tick checks its own state's stat)", why: "a stat or two per 20 s tick" },
  // Kept, bounded: the schedules keeper's 30 s tick checks its store's stat (schedules.ts readStore), reading and parsing
  // it only when it changed.
  { match: /^fs\.sampledCallers\.statSync server\/schedules\.ts:\d+ < server\/schedules\.ts:\d+/, branch: "(kept: the schedules tick checks its store's stat)", why: "one stat per 30 s tick" },
  // Kept, bounded: the outreach sender watch (outreach/core.ts, every 60 s, unscaled, even with no sender configured)
  // reads its settings file to know which senders are in use. Asserted below: at most one read a minute (+1).
  { match: /^(reads\.outreach settings\.|fs\.sampledCallers\.\S+ server\/outreach\/settings\.ts:\d+ < server\/outreach\/settings\.ts:\d+ < server\/outreach\/targets\.ts:\d+ < server\/outreach\/core\.ts:\d+$)/, branch: "(kept: the outreach sender watch reads its settings once a minute)", why: "asserted below: at most one read a minute, plus one" },
  // Kept with a client only (asserted in the no-client test below).
  { match: /^fs\.sampledCallers\..*(server\/sessions-index\.ts|server\/worker-sessions\.ts|server\/session-groups\.ts|server\/session-tags\.ts|server\/message-label|server\/decide-|server\/live\.ts|server\/project-folder\.ts|server\/project-sessions\.ts|server\/orgs\.ts|server\/projects\/contributions\.ts|server\/overseer\.ts|server\/owner-attention\.ts|server\/outreach\/log\.ts|server\/spec-drafts-state\.ts|server\/session-shares\.ts|server\/share\/session-live\.ts|server\/project-services\/(release|deploy)|server\/sova-chat-names\.ts|server\/session-titles\.ts|server\/archive-compress\/|server\/signals-store\.ts|server\/attention-signals\.ts|server\/seen\.ts|server\/session-archive|server\/drafts|server\/preview-kept|server\/public-links\.ts|server\/share\/ingress\.ts)/, branch: "(kept with a client: what the safety check's build and comparison read)", why: "rows' stats and reads, project rows' folders, the Overseer's digest at each comparison (orgs, owner, outreach, release and deploy items), tags, labels, decision secrets, live and home lookups; asserted below: none with no client" },
  { match: /^fs\.sampledCallers\..*(job-store\.ts|server\/background-jobs\.ts)/, branch: "feat/idle-jobs", why: "the keeper's job-record reads (and the monitor's running-job count)" },
  { match: /^fs\.sampledCallers\..*(server\/worktrees\.ts|server\/merge-readiness\.ts|server\/merge-queue\/|server\/project-worktrees\.ts|pi-config\/extensions\/worktrees\/|server\/worktree-retire|server\/cleanup-switch\.ts|server\/project-root\.ts|server\/projects\/(setup-chat|runtime|chat-record)\.ts|server\/project-services\/(on-merge|observe)\.ts)/, branch: "feat/idle-git", why: "readiness and worktree stamps, the queue's reads" },
  { match: /^fs\.sampledCallers\..*server\/projects\/icon\.ts/, branch: "unassigned", why: "listProjects (projects/spaces.ts:91) reads each project's icon on every call" },
  // a5: coding sessions.
  { match: /^timers\.build merged read$/, branch: "feat/idle-coding-sessions", why: "build-merged's 30 s re-read of each build", unexercised: true },
  { match: /^reads\.transcript whole read\./, branch: "feat/idle-coding-sessions", why: "adopted builds' whole transcripts re-read for their worktree", unexercised: true },
  // a6: tours.
  { match: /^timers\.tour owner sweep$/, branch: "feat/idle-tours", why: "the 60 s owner sweep" },
  { match: /^reads\.tour owner headers\./, branch: "feat/idle-tours", why: "the sweep's header read of every transcript (the fixture has no orphan tour)", unexercised: true },
  // a7: background jobs.
  { match: /^(timers\.jobs keeper|reads\.job records\.)/, branch: "feat/idle-jobs", why: "the 5 s keeper re-reads every job record" },
  // a8: Git.
  { match: /^timers\.(merge queue served pass|readiness re-read by age)$/, branch: "feat/idle-git", why: "the 5 s served-roots pass; idle readiness re-reads" },
  { match: /^spawns\.byCaller\.server\/project-root\.ts:/, branch: "feat/idle-git", why: "readiness reads ask the queue for a tree's project root (merge-queue/wire.ts projectOf, 5 s memo): git rev-parse" },
  { match: /^spawns\.byCaller\..*(server\/decide-llm\.ts|server\/claude-status\.ts):/, branch: "feat/idle-git", why: "branch summaries written for the queue's trees at its first view after the start (merge-queue/branch-summaries.ts, purpose git-branch-summary), with the Claude CLI check" },
  { match: /^spawns\.byCaller\.(server\/merge-queue\/guard\.ts:|server\/project-services\/engine\.ts:.* < server\/project-services\/deploy-recipe\.ts:|server\/worktrees\.ts:)/, branch: "feat/idle-git", why: "the served pass's git (symbolic-ref, rev-parse, show of the definition); readiness git" },
  { match: /^spawns\.byCaller\..*(server\/merge-queue\/served\.ts|server\/project-services\/observe\.ts|server\/projects\/setup-chat\.ts|server\/projects\/runtime\.ts|server\/project-services\/on-merge\.ts):/, branch: "feat/idle-git", why: "the 5-minute project loops (observe, setupSoon, the on-merge HEAD check) and the served pass's definition reads" },
  { match: /^spawns\.byCaller\..*(server\/merge-queue\/copy\.ts:\d+ < server\/merge-queue\/copy\.ts|server\/merge-queue\/strategy\.ts):/, branch: "feat/idle-git", why: "the queue's reads of a served root (modulesOf, the landing suggestion's `git remote`): seen once in the first window" },
  // a9: services.
  { match: /^timers\.(services restart-limit watch|chat supervisor watch)$/, branch: "feat/idle-services", why: "systemctl polls every 10 s and 2 s" },
  { match: /^spawns\.byCaller\.server\/project-services\/drivers\.ts:/, branch: "feat/idle-services", why: "systemctl list-units of the project units" },
  // a11: the statecharts log.
  { match: /^reads\.statecharts log rows\./, branch: "feat/idle-project-log", why: "the whole log re-read per read (a Project page's poll: no page here)", unexercised: true },
  // Kept by design (q1): the feed's once-a-minute safety check while a window is open, and what it sets off: one build
  // that keeps every row (no row built, no bump: those stay unexplained), its comparison and its rows_check frame.
  { match: /^timers\.feed safety net$/, branch: "(kept: the window's once-a-minute safety check)", why: "asserted below: fires with a client, never without" },
  { match: /^(list\.(builds|rowsKept|tracked\.(builds|full|statSweeps|joined))|feed\.diffs|reads\.ws frame\.(count|bytes)|calls\.list build( server\/sessions-index\.ts:\d+ < server\/sessions-index\.ts:\d+.*)?)$/, branch: "(kept: what the safety check sets off: a build keeping every row, its comparison, its rows_check frame)", why: "with a client only (asserted); list.rowsBuilt and any bump stay unexplained" },
  // Kept by design: behind its watch the live folder is listed again at most once a minute (VIEW_MAX_AGE_MS, a missed
  // event), and then only when a heartbeat asks for the records. Asserted below: at most once a window.
  // Kept, bounded: a reader in the same turn as a heartbeat's write, before its event, lists the folder to see it (and once
  // more when the folder's stamp was too young to keep): asserted below, at most two per write.
  { match: /^list\.liveCatchUps$/, branch: "(kept: a reader's catch-up with a write before its event)", why: "asserted below: at most two per heartbeat written" },
  { match: /^list\.liveListings$/, branch: "(kept: the live folder's once-a-minute listing behind its watch)", why: "asserted below: at most once a window" },
  // Kept while a window listens (§app.decisions/push): the feed watch's 5 s live check and its 60 s folder re-sync.
  // Asserted below: never without a client (the watch stays armed, its clock doesn't run).
  { match: /^timers\.feed watch (live check|re-sync)$/, branch: "(kept while a window listens: the feed watch's live check and re-sync)", why: "asserted below: never without a client" },
  // Summaries of the per-caller rows above: covered while any caller is.
  { match: /^spawns\.(total|byProgram\.|byCommand\.)/, branch: "(each spawns.byCaller entry above)", why: "totals of the callers" },
];

const SCALE = 0.03;
/** idlePeriod under SCALE (server/idle-readout.ts): never below 1 s nor above the period itself. */
const scaled = (ms: number) => Math.max(Math.min(ms, 1000), Math.round(ms * SCALE));
/** Each window outlasts the longest scaled idle period (5 minutes → 9 s) twice, and so every shorter one. */
const WINDOW_MS = 20_000;
const STRICT = process.env.SOVA_IDLE_STRICT === "1";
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
let beats: { stop(): void } | null = null;
const readout = async (): Promise<Record<string, unknown>> => {
  const r = await fetch(`${server.base}/api/monitor/idle`, { headers: { "x-sova-token": server.token } });
  assert.equal(r.status, 200);
  return (await r.json()) as Record<string, unknown>;
};

/** What one idle window moved: the read-out's counters, and children's processor time. */
async function window(): Promise<{ counters: Record<string, number>; childTicks: number; writers: number }> {
  const r0 = await readout();
  const c0 = childTicks(server.pid);
  await sleep(WINDOW_MS); // proves nothing happens: the window outlasts every scaled idle period
  const r1 = await readout();
  return { counters: moved(r0, r1), childTicks: childTicks(server.pid) - c0, writers: liveWriters() };
}

/** The name-free totals of a window: what the rule rests on. */
function totals(c: Record<string, number>, childTicks: number): Record<string, number> {
  const sum = (re: RegExp) => Object.entries(c).filter(([k]) => re.test(k)).reduce((n, [, v]) => n + v, 0);
  return {
    spawns: c["spawns.total"] ?? 0,
    listBuilds: c["list.builds"] ?? 0,
    rowsBuilt: c["list.rowsBuilt"] ?? 0,
    storeBumps: (c["changes.sessionsChanged"] ?? 0) + (c["changes.listInputsMoved"] ?? 0),
    feedDiffs: c["feed.diffs"] ?? 0,
    timerWork: sum(/^timers\.(?!feed safety net$)/),
    readBytes: sum(/^reads\..*\.bytes$/),
    fsCalls: c["fs.total"] ?? 0,
    childTicks,
  };
}

/** The entry that explains a moved key in this window: the first whose match fits (and whose `onlyWith` moved too). */
function ownerOf(key: string, counters: Record<string, number>): Known | undefined {
  return KNOWN.find((e) => e.match.test(key) && (!e.onlyWith || Object.keys(counters).some((m) => e.onlyWith!.test(m))));
}

const used = new Set<Known>();
/** The moved keys no entry explains (and, strict, those only a branch-named entry explains). */
function unexplained(counters: Record<string, number>): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(counters)) {
    const hit = ownerOf(k, counters);
    if (hit) used.add(hit);
    if (!hit) out.push(`${k}: +${v}`);
    else if (STRICT && !hit.branch.startsWith("(")) out.push(`${k}: +${v} (still allowed for ${hit.branch})`);
  }
  return out;
}

/** How many live records the folder holds now: each one is rewritten every few seconds by its writer. */
const liveWriters = (): number => {
  try {
    return readdirSync(join(server.agentDir, "sessions", "live")).filter((n) => n.endsWith(".json") && !n.startsWith(".")).length;
  } catch {
    return 0;
  }
};

/** Chats with ended jobs in the fixture: each job's end card is a wake in its chat's home, which the wake keeper follows. */
const JOB_CHATS = 20;
/** The wake keeper's tick (server/wake-keeper.ts TICK_MS, not scaled). */
const WAKE_TICK_MS = 10_000;

/** Heartbeating chats (startHeartbeats below) and their period. */
const BEATING = 5;
const BEAT_MS = 3000;

/** One window's verdict: every moved key explained; children's time only where a child was counted. */
function judge(label: string, w: { counters: Record<string, number>; childTicks: number; writers?: number }): void {
  const t = totals(w.counters, w.childTicks);
  // The kept heartbeat reads: the record written, read when the watch names it and once more after its settle window
  // (live.ts), never a listing per heartbeat. Every live record heartbeats (the fixture's terminal chats, and any real
  // chat the setup started, as pi's presence does every 3 s).
  const beats = 2 * Math.max(BEATING, w.writers ?? 0) * (Math.ceil(WINDOW_MS / BEAT_MS) + 1);
  assert.ok((w.counters["reads.live records.count"] ?? 0) <= beats, `at most two reads per heartbeat (${label}): ${w.counters["reads.live records.count"]} > ${beats}`);
  assert.ok((w.counters["list.liveListings"] ?? 0) <= Math.ceil(WINDOW_MS / 60_000), `the live folder listed at most once a minute (${label}): ${w.counters["list.liveListings"]}`);
  const outreach = w.counters["reads.outreach settings.count"] ?? 0;
  assert.ok(outreach <= Math.ceil(WINDOW_MS / 60_000) + 1, `the outreach settings read at most once a minute (${label}): ${outreach}`);
  assert.ok((w.counters["list.liveCatchUps"] ?? 0) <= beats, `at most two catch-up listings per heartbeat (${label}): ${w.counters["list.liveCatchUps"]} > ${beats}`);
  // The kept wake-keeper checks: one stat per followed folder (the homes holding wakes, here the job chats') and the
  // state root's, per tick; never a walk of every home.
  const checks = (JOB_CHATS + 1) * (Math.ceil(WINDOW_MS / WAKE_TICK_MS) + 1);
  assert.ok((w.counters["reads.wake folders checked.count"] ?? 0) <= checks, `the wake keeper checks only the folders holding wakes (${label}): ${w.counters["reads.wake folders checked.count"]} > ${checks}`);
  console.log(`[idle-zero] ${label}: totals ${JSON.stringify(t)}\n  moved ${JSON.stringify(w.counters)}`);
  assert.deepEqual(unexplained(w.counters), [], `new idle work (${label})`);
  if (t.spawns === 0) assert.equal(t.childTicks, 0, `children ran that the read-out didn't count (${label})`);
}

describe("an idle server does no work", { skip: process.platform !== "linux" && "reads /proc" }, () => {
  before(async () => {
    server = await startHermeticServer({
      bootTimeoutMs: 120_000,
      // The file-system counter wraps node:fs before the server's modules link (server/idle-fs-preload.ts).
      env: { SOVA_IDLE_TICK_SCALE: String(SCALE), BUN_OPTIONS: `--preload ${new URL("./idle-fs-preload.ts", import.meta.url).pathname}` },
      prepare: ({ agentDir, chatHomes, work }) => {
        fixture = buildIdleFixture({ agentDir, chatHomes, work, sessions: 300, jobs: 60, jobChats: JOB_CHATS, repos: 2, worktrees: 6, bigSessions: 3, bigBytes: 200_000 });
      },
    });
    for (const root of fixture.repos) {
      const r = await fetch(`${server.base}/api/projects`, { method: "POST", headers: { "x-sova-token": server.token, "content-type": "application/json" }, body: JSON.stringify({ root }) });
      assert.ok(r.ok, `registering a fixture project: ${r.status} ${await r.text()}`);
    }
    // Chats open in a terminal: their live records' 3 s heartbeats run through both windows.
    beats = startHeartbeats({ agentDir: server.agentDir, sessions: fixture.liveCandidates.slice(0, BEATING), everyMs: BEAT_MS });
    // The start's own work and the projects' first passes, which no idle window may count: every scaled period
    // twice, and the merge queue's first view of each project (unscaled, about 28 s after the start).
    await sleep(Math.max(2 * scaled(5 * 60_000) + 2000, 40_000)); // waits out the start's one-time work
  });
  after(async () => {
    beats?.stop();
    await server?.stop();
    const stale = KNOWN.filter((e) => !used.has(e) && !e.branch.startsWith("(") && !e.unexercised);
    if (stale.length) console.log(`[idle-zero] allowlist entries that matched nothing (remove them if your branch fixed them):\n${stale.map((e) => `  ${e.match} (${e.branch})`).join("\n")}`);
    const open = KNOWN.filter((e) => e.unexercised);
    if (open.length) console.log(`[idle-zero] not exercised by the fixture (unverified either way):\n${open.map((e) => `  ${e.match} (${e.branch})`).join("\n")}`);
  });

  test("each window outlasts twice the longest scaled idle period", () => {
    assert.ok(WINDOW_MS >= 2 * scaled(5 * 60_000), `${WINDOW_MS} ms against ${scaled(5 * 60_000)} ms`);
  });

  test("the read-out counts in this server (the control: the start spawned and built)", async () => {
    const r = (await readout()) as { spawns: { total: number }; list: { builds: number }; fs: { counting: boolean; total: number } };
    assert.ok(r.spawns.total > 0, "the start ran git: a read-out that counts nothing proves nothing");
    assert.ok(r.fs.counting && r.fs.total > 0, "the file-system counter is on and counted the start's reads");
    assert.ok(r.list.builds > 0);
  });

  test("with no client, nothing moves that no known entry names", async () => {
    const w = await window();
    assert.equal(w.counters["timers.feed safety net"] ?? 0, 0, "no window, no safety check");
    assert.equal((w.counters["timers.feed watch live check"] ?? 0) + (w.counters["timers.feed watch re-sync"] ?? 0), 0, "no window, no watch clock");
    assert.equal(w.counters["feed.diffs"] ?? 0, 0, "no window, no comparison");
    assert.equal(w.counters["list.builds"] ?? 0, 0, "no window, no list build");
    const withClient = KNOWN.find((e) => e.branch.startsWith("(kept with a client:"))!;
    assert.deepEqual(Object.keys(w.counters).filter((k) => ownerOf(k, w.counters) === withClient), [], "no window, none of what the safety check reads");
    judge("no client", w);
  });

  test("with one idle feed client, nothing moves that no known entry names", async () => {
    const { default: WebSocket } = await import("ws");
    const ws = new WebSocket(`${server.base.replace(/^http/, "ws")}/ws/watch?feed=sessions&rows=1`, { headers: { "x-sova-token": server.token } });
    await new Promise((ok, fail) => (ws.once("open", ok), ws.once("error", fail)));
    try {
      await sleep(3000); // the connection's own first full list, which is no idle work
      const w = await window();
      // The control for this window: the client's safety check ran (more than once a window at this scale), so the
      // window really had a client and outlasted a scaled minute.
      assert.ok((w.counters["timers.feed safety net"] ?? 0) >= 1, "the feed's safety check ran in the window");
      assert.equal(w.counters["list.rowsBuilt"] ?? 0, 0, "the safety check's builds keep every row");
      // What the safety check reads is kept, but bounded per run: about 1.5 file-system calls per listed row today (a
      // stat of each session file, its worker scan, the digest; measured 4,480–4,608 of 7,810 in 11 runs of 300 rows).
      // Capped at 2.2 per row plus 50 per run: a loop stat'ing every session file each second (or each scaled period,
      // idlePeriod) fails here (measured 10,560); one at an unscaled 5 s is within the sampling noise of this window.
      const withClient = KNOWN.find((e) => e.branch.startsWith("(kept with a client:"))!;
      const sampled = Object.entries(w.counters).filter(([k]) => ownerOf(k, w.counters) === withClient).reduce((n, [, v]) => n + v, 0);
      const runs = w.counters["timers.feed safety net"] ?? 0;
      const rows = Math.ceil((w.counters["list.rowsKept"] ?? 0) / Math.max(1, w.counters["list.builds"] ?? 0));
      const cap = runs * (rows * 2.2 + 50);
      console.log(`[idle-zero] safety check reads: ${sampled * FS_SAMPLE} of ${cap} (${runs} runs, ${rows} rows)`);
      assert.ok(sampled * FS_SAMPLE <= cap, `what the safety check reads, per run (${sampled} sampled × ${FS_SAMPLE} > ${runs} runs × (${rows} rows × 2.2 + 50))`);
      judge("one feed client", w);
    } finally {
      ws.close();
    }
  });
});
