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
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { buildIdleFixture, type IdleFixture, startHeartbeats } from "../scripts/idle-fixture.mjs";
import { FS_SAMPLE } from "./idle-readout";
import { type HermeticServer, startHermeticServer } from "./testing/hermetic-server";

interface Known {
  /** A moved counter's dotted key (as `moved` names it) this entry covers. */
  match: RegExp;
  branch: string;
  why: string;
  /** The fixture doesn't set this source off (yet): it matches nothing before or after its fix. */
  unexercised?: true;
}

// prettier-ignore
const KNOWN: Known[] = [
  // File-system calls outside /proc and /sys: judged by their sampled callers (fs.sampledCallers.*), each named
  // below like a spawn's; the totals are summaries of those.
  { match: /^fs\.(total|byFunction\.|counting|sampleEvery)/, branch: "(each fs.sampledCallers entry)", why: "totals of the sampled callers" },
  // Kept, bounded (asserted below): the chat supervisor's look at each chat under the detached driver (no unit events)
  // stats the chat's unit record; the record itself is read again only when it changed (reads.detached unit records
  // stays unexplained: an unchanged record re-read fails).
  { match: /^calls\.chat supervisor chat look( |$)/, branch: "(kept: the supervisor's looks at its chats, what the record stats are bounded by)", why: "counts every chat each pass looks at" },
  { match: /^fs\.sampledCallers\.statSync server\/project-services\/drivers\.ts:\d+ < .*server\/chat-runtime\/supervisor\.ts:/, branch: "(kept: a detached chat's record stamp, one stat a look)", why: "asserted below: at most 2 stats a look" },
  { match: /^fs\.sampledCallers\..*(server\/sessions-index\.ts|server\/worker-sessions\.ts|server\/session-groups\.ts|server\/session-tags\.ts|server\/message-label|server\/decide-|server\/live\.ts|server\/chat-homes\/|server\/project-folder\.ts|server\/project-sessions\.ts|server\/orgs\.ts|server\/projects\/contributions\.ts|server\/overseer\.ts|server\/owner-attention\.ts|server\/outreach\/log\.ts|server\/spec-drafts-state\.ts|server\/session-shares\.ts|server\/share\/session-live\.ts|server\/project-services\/(release|deploy)|server\/sova-chat-names\.ts|server\/session-titles\.ts|server\/archive-compress\/|server\/signals-store\.ts|server\/attention-signals\.ts|server\/seen\.ts|server\/session-archive|server\/drafts|server\/preview-kept|server\/public-links\.ts|server\/share\/ingress\.ts)/, branch: "feat/idle-session-list", why: "what rides each list build and the 10 s ticks: rows' stats and reads, project rows' folders, the attention digest (orgs, owner, outreach, release and deploy items), tags, labels, decision secrets, live and home lookups" },
  { match: /^fs\.sampledCallers\..*(server\/worktrees\.ts|server\/merge-readiness\.ts|server\/merge-queue\/|server\/project-worktrees\.ts|pi-config\/extensions\/worktrees\/|server\/worktree-retire|server\/cleanup-switch\.ts|server\/project-root\.ts|server\/projects\/(setup-chat|runtime|chat-record)\.ts|server\/project-services\/(on-merge|observe)\.ts)/, branch: "feat/idle-git", why: "readiness and worktree stamps, the queue's reads" },
  { match: /^fs\.sampledCallers\..*server\/tours\//, branch: "(kept: §app.tours/storage periodic sweep, stats recorded owner files only)", why: "the 60 s deleted-chat sweep's own reads: its state folders' times and each recorded owner file's stat; bounded per pass below" },
  { match: /^calls\.tour sweep pass( |$)/, branch: "(kept: the tour sweep's pass count, what its file calls are bounded by)", why: "counts every pass, cheap or not" },
  { match: /^fs\.sampledCallers\..*server\/wake-keeper\.ts/, branch: "feat/idle-session-list", why: "a10: the wake keeper's 10 s sweep stats every chat home's wakes folder" },
  // a2–a4, a10: the session list and the feed.
  { match: /^(list\.|changes\.|feed\.|calls\.list build( |$))/, branch: "feat/idle-session-list", why: "list builds, store bumps and feed diffs (feed safety net, keep expiry, unwatched builds of the 10 s ticks)" },
  { match: /^reads\.ws frame\./, branch: "feat/idle-session-list", why: "the feed's rows frames that follow its diffs" },
  { match: /^reads\.session summaries save\./, branch: "feat/idle-session-list", why: "the saved list rewritten whole when marked changed" },
  { match: /^timers\.(attention signals tick|message labels tick)$/, branch: "feat/idle-session-list", why: "a3: 10 s ticks over the whole list" },
  { match: /^spawns\.byCaller\.server\/project-root\.ts:/, branch: "feat/idle-session-list", why: "project rows read Git's root on each list build" },
  { match: /^spawns\.byCaller\.server\/networks\/probe\.ts:/, branch: "feat/idle-session-list", why: "a10: the network probe's `ip` every few seconds" },
  { match: /^reads\.live records\./, branch: "feat/idle-session-list", why: "a10: each terminal chat's 3 s heartbeat makes the next live listing re-read its record" },
  { match: /^spawns\.byCaller\..*(server\/decide-llm\.ts|server\/claude-status\.ts):/, branch: "feat/idle-session-list", why: "a3: the decision features' model calls (the stand-in `claude`) and their retries, set off by the 10 s ticks" },
  // Kept only under the detached chat driver (the hermetic server's default, which this test uses; macOS, no user
  // manager): it has no unit events, so the supervisor polls /proc every 2 s while a chat runs (the adopted build's
  // chat below), with no child process. Under systemd (a9) the watch makes no pass.
  { match: /^timers\.chat supervisor watch$/, branch: "(kept: detached chat driver, no unit events; a9 covers systemd only)", why: "the 2 s /proc poll of detached chats, no child process" },
  // a5 (coding sessions: build-merged's 30 s re-read of each build, adopted builds' whole transcripts re-read for their
  // worktree) is fixed on its branch; an adopted build below (adoptedBuild) exercises it.
  // a8: Git.
  { match: /^timers\.(merge queue served pass|readiness re-read by age)$/, branch: "feat/idle-git", why: "the 5 s served-roots pass; idle readiness re-reads" },
  { match: /^spawns\.byCaller\.(server\/merge-queue\/guard\.ts:|server\/project-services\/engine\.ts:.* < server\/project-services\/deploy-recipe\.ts:|server\/worktrees\.ts:)/, branch: "feat/idle-git", why: "the served pass's git (symbolic-ref, rev-parse, show of the definition); readiness git" },
  { match: /^spawns\.byCaller\..*(server\/merge-queue\/served\.ts|server\/project-services\/observe\.ts|server\/projects\/setup-chat\.ts|server\/projects\/runtime\.ts|server\/project-services\/on-merge\.ts):/, branch: "feat/idle-git", why: "the 5-minute project loops (observe, setupSoon, the on-merge HEAD check) and the served pass's definition reads" },
  { match: /^spawns\.byCaller\..*(server\/merge-queue\/copy\.ts:\d+ < server\/merge-queue\/copy\.ts|server\/merge-queue\/strategy\.ts):/, branch: "feat/idle-git", why: "the queue's reads of a served root (modulesOf, the landing suggestion's `git remote`): seen once in the first window" },
  // Kept by design (q1): the feed's once-a-minute safety check while a window is open. It stays; what it may set
  // off (a list build, a bump, a diff) is the session list's entries above, and goes when they do.
  { match: /^timers\.feed safety net$/, branch: "(kept: the window's once-a-minute safety check)", why: "asserted below: fires with a client, never without" },
  // Summaries of the per-caller rows above: covered while any caller is.
  { match: /^spawns\.(total|byProgram\.|byCommand\.)/, branch: "(each spawns.byCaller entry above)", why: "totals of the callers" },
];

const SCALE = 0.03;
/** idlePeriod under SCALE (server/idle-readout.ts): never below 1 s nor above the period itself. */
const scaled = (ms: number) => Math.max(Math.min(ms, 1000), Math.round(ms * SCALE));
/** Each window outlasts the longest scaled idle period (5 minutes → 9 s) twice, and so every shorter one. */
const WINDOW_MS = 20_000;
const STRICT = process.env.SOVA_IDLE_STRICT === "1";
/** The read-out samples one file-system call's callers in this many (read from it in the control test). */
let SAMPLE_EVERY = 64;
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
async function window(): Promise<{ counters: Record<string, number>; childTicks: number }> {
  const r0 = await readout();
  const c0 = childTicks(server.pid);
  await sleep(WINDOW_MS); // proves nothing happens: the window outlasts every scaled idle period
  const r1 = await readout();
  return { counters: moved(r0, r1), childTicks: childTicks(server.pid) - c0 };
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

const used = new Set<Known>();
/** The moved keys no entry explains (and, strict, those only a branch-named entry explains). */
function unexplained(counters: Record<string, number>): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(counters)) {
    const hit = KNOWN.find((e) => e.match.test(k));
    if (hit) used.add(hit);
    if (!hit) out.push(`${k}: +${v}`);
    else if (STRICT && !hit.branch.startsWith("(")) out.push(`${k}: +${v} (still allowed for ${hit.branch})`);
  }
  return out;
}

/** One window's verdict: every moved key explained; children's time only where a child was counted. */
function judge(label: string, w: { counters: Record<string, number>; childTicks: number }): void {
  const t = totals(w.counters, w.childTicks);
  console.log(`[idle-zero] ${label}: totals ${JSON.stringify(t)}\n  moved ${JSON.stringify(w.counters)}`);
  assert.deepEqual(unexplained(w.counters), [], `new idle work (${label})`);
  if (t.spawns === 0) assert.equal(t.childTicks, 0, `children ran that the read-out didn't count (${label})`);
  judgeTourSweep(label, w.counters);
  judgeChatLooks(label, w.counters);
}

/** The tour sweep's kept file calls, bounded: a pass stats its state folders and each recorded owner's file (3 calls
    an owner at most), never every transcript or every chat home. Sampled one in `sampleEvery`, so the bound is loose:
    a pass that read each owner's record again (about 35 calls an owner) or walked the homes is far above it. */
const TOUR_PASS_CALLS = (owners: number) => 3 * owners + 50;
function judgeTourSweep(label: string, c: Record<string, number>): void {
  const passes = c["calls.tour sweep pass"] ?? 0;
  const sampled = Object.entries(c).filter(([k]) => k.startsWith("fs.sampledCallers.") && k.includes("server/tours/")).reduce((n, [, v]) => n + v, 0);
  const owners = fixture.tourOwners + fixture.tourOrphans;
  console.log(`[idle-zero] ${label}: tour sweep ${passes} passes, ${sampled} sampled file calls (bound ${passes} × ${TOUR_PASS_CALLS(owners)} / ${SAMPLE_EVERY})`);
  assert.ok(passes >= 1, `the tour sweep ran in the window (${label}): the control for its bound`);
  assert.ok(sampled * SAMPLE_EVERY <= passes * TOUR_PASS_CALLS(owners), `the tour sweep's file calls per pass (${label}): about ${Math.round((sampled * SAMPLE_EVERY) / passes)}, bound ${TOUR_PASS_CALLS(owners)}`);
  assert.equal(c["calls.tour owner roots listed"] ?? 0, 0, `an idle tour pass never lists every session folder (${label})`);
}

/** The detached supervisor's kept file calls, bounded: a look at a chat stats its unit record (owns), and the driver's
    status every 30 s stats it once more; never a read of an unchanged record. Sampled one in `fs.sampleEvery`, so one
    sample of slack. Holds with no chat too (no look, no stat). */
const STATS_A_LOOK = 2;
function judgeChatLooks(label: string, c: Record<string, number>): void {
  const looks = c["calls.chat supervisor chat look"] ?? 0;
  const every = FS_SAMPLE;
  const sampled = Object.entries(c)
    .filter(([k]) => /^fs\.sampledCallers\.statSync server\/project-services\/drivers\.ts:\d+ < .*server\/chat-runtime\/supervisor\.ts:/.test(k))
    .reduce((n, [, v]) => n + v, 0);
  console.log(`[idle-zero] ${label}: chat supervisor ${looks} looks, ${sampled} sampled record stats (bound ${STATS_A_LOOK} a look)`);
  assert.ok(sampled * every <= STATS_A_LOOK * looks + every, `a chat look's record stats (${label}): about ${looks ? Math.round((sampled * every) / looks) : sampled * every} a look, bound ${STATS_A_LOOK}`);
}

/** A project coding session that adopted a worktree its own session made (a5's source: its merged mark, and where its
    worktree is, are read from Git and its conversation): started over the API with `worktree: "later"`, the `worktree`
    tool's entry written into its conversation as a terminal pi would, and adopted by the Project page's read. */
async function adoptedBuild(root: string, projectId: string): Promise<void> {
  const h = { "x-sova-token": server.token, "content-type": "application/json" };
  const r = await fetch(`${server.base}/api/projects/${projectId}/overseer/coding`, { method: "POST", headers: h, body: JSON.stringify({ worktree: "later" }) });
  const text = await r.text();
  assert.ok(r.ok, `a later coding session: ${r.status} ${text}`);
  const made = JSON.parse(text) as { path: string; sessionId: string };
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const wt = join(dirname(root), ".worktrees", `${basename(root)}-adopted`);
  git(root, "worktree", "add", "-q", "-b", "feat/adopted", "--", wt, "HEAD");
  const tree = { path: realpathSync(wt), branch: "feat/adopted", base: git(root, "rev-parse", "HEAD"), baseBranch: "master", status: "active", session: made.sessionId, how: "created", at: Date.now() };
  const last = JSON.parse(readFileSync(made.path, "utf8").trim().split("\n").at(-1)!) as { id?: string };
  // A message first (a session nobody wrote in is no row of the list), then the tool's entry.
  const at = new Date().toISOString();
  appendFileSync(
    made.path,
    `${JSON.stringify({ type: "message", id: "idleask", parentId: last.id ?? null, timestamp: at, message: { role: "user", content: [{ type: "text", text: "Make the change in a worktree." }], timestamp: Date.now() } })}\n` +
      `${JSON.stringify({ type: "custom", customType: "worktrees", id: "idleadopt", parentId: "idleask", timestamp: at, data: { version: 1, trees: [tree] } })}\n`,
  );
  const w = await fetch(`${server.base}/api/projects/${projectId}/overseer/worktrees`, { headers: h });
  const rows = ((await w.json()) as { sessions: { sessionId: string; branch: string | null }[] }).sessions;
  assert.equal(rows.find((s) => s.sessionId === made.sessionId)?.branch, "feat/adopted", "the build adopted its worktree");
  // The control: the session list located it and asked Git once (build-merged), so a window where neither moves
  // means its merged mark stood on stamps, not that the list never reached it.
  const timers = async () => ((await readout()) as { timers: Record<string, number> }).timers;
  for (const t = Date.now(); ((await timers())["build merged read"] ?? 0) < 1; await sleep(200))
    if (Date.now() - t > 30_000) assert.fail("the session list never read the adopted build's merged mark");
}

describe("an idle server does no work", { skip: process.platform !== "linux" && "reads /proc" }, () => {
  before(async () => {
    server = await startHermeticServer({
      bootTimeoutMs: 120_000,
      // The file-system counter wraps node:fs before the server's modules link (server/idle-fs-preload.ts).
      env: { SOVA_IDLE_TICK_SCALE: String(SCALE), BUN_OPTIONS: `--preload ${new URL("./idle-fs-preload.ts", import.meta.url).pathname}` },
      prepare: ({ agentDir, chatHomes, work }) => {
        fixture = buildIdleFixture({ agentDir, chatHomes, work, sessions: 300, jobs: 60, jobChats: 20, repos: 2, worktrees: 6, bigSessions: 3, bigBytes: 200_000 });
      },
    });
    const projects: string[] = [];
    for (const root of fixture.repos) {
      const r = await fetch(`${server.base}/api/projects`, { method: "POST", headers: { "x-sova-token": server.token, "content-type": "application/json" }, body: JSON.stringify({ root }) });
      const text = await r.text();
      assert.ok(r.ok, `registering a fixture project: ${r.status} ${text}`);
      projects.push((JSON.parse(text) as { project: { id: string } }).project.id);
    }
    await adoptedBuild(fixture.repos[0]!, projects[0]!);
    // Chats open in a terminal: their live records' 3 s heartbeats run through both windows.
    beats = startHeartbeats({ agentDir: server.agentDir, sessions: fixture.liveCandidates.slice(0, 5) });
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
    const r = (await readout()) as { spawns: { total: number }; list: { builds: number }; fs: { counting: boolean; total: number; sampleEvery: number } };
    SAMPLE_EVERY = r.fs.sampleEvery;
    assert.ok(r.spawns.total > 0, "the start ran git: a read-out that counts nothing proves nothing");
    assert.ok(r.fs.counting && r.fs.total > 0, "the file-system counter is on and counted the start's reads");
    assert.ok(r.list.builds > 0);
  });

  test("with no client, nothing moves that no known entry names", async () => {
    const w = await window();
    assert.equal(w.counters["timers.feed safety net"] ?? 0, 0, "no window, no safety check");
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
      judge("one feed client", w);
    } finally {
      ws.close();
    }
  });
});
