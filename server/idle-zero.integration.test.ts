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

/** The standing server's environment: the chat driver it names (hermetic-server's default is detached) decides
    whether the supervisor's poll is expected. */
const STANDING_ENV: Record<string, string> = { SOVA_IDLE_TICK_SCALE: "0.03" };
const chatsDetached = (STANDING_ENV.SOVA_CHAT_DRIVER ?? "detached") === "detached";

// prettier-ignore
const KNOWN: Known[] = [
  // File-system calls outside /proc and /sys: judged by their sampled callers (fs.sampledCallers.*), each named
  // below like a spawn's; the totals are summaries of those.
  // Kept, bounded (asserted below, by exact counts): one Projects list read stats the org index once (its stamp, shared
  // in the read: projects/contributions.ts sharedInProjectsRead, counted), never once per project. With no client the
  // merge queue's 5 s served pass reads the list once a pass; the list builds and the projects' 5-minute tick read it
  // too, and a window's feed more.
  { match: /^fs\.sampledCallers\.statSync server\/orgs\.ts:\d+ < server\/projects\/contributions\.ts:\d+ < server\/orgs\.ts:/, branch: "(kept: a Projects list read's org-index stamp, one stat a read)", why: "asserted below: the shared reads, counted exactly, at most one a list read" },
  { match: /^calls\.projects list shared read( |$)/, branch: "(kept: what a Projects list read shares, one read a key)", why: "asserted below: at most one a list read" },
  { match: /^calls\.merge queue served pass( |$)/, branch: "(kept: the served pass's count)", why: "counts every pass, cheap or not; one Projects list read a pass" },
  // Projects list reads, judged by caller like a spawn's: the total is kept, but each caller chain must be one of these
  // (a new caller, a loop or a timer of its own, is new idle work). The served pass; a list build's project rows; the
  // feed's comparison (the Overseer's holds and playbook reviews, deploy and release attention); a queue's view (its
  // settings' project id, once a queue after start or on a change); the 5-minute project tick.
  { match: /^calls\.projects list read$/, branch: "(kept: Projects list reads, total; each caller judged below)", why: "the sum of its callers" },
  { match: /^calls\.projects list read server\/projects\/spaces\.ts:\d+ < server\/(merge-queue\/served|merge-queue\/wire|project-sessions|project-holds|projects\/playbook-review|project-services\/deploy-attention|project-services\/release-wire|projects\/runtime)\.ts:/, branch: "(kept: a Projects list read by a known caller, one org-index stat each)", why: "the served pass, list builds, the feed's comparison, the project tick" },
  // Passes that measure their own file-system calls (idle-readout.ts fsWork): each bounded below by what it went over.
  { match: /^work\./, branch: "(kept: measured passes, each bounded below)", why: "a pass's count, units and file-system calls" },
  { match: /^fs\.(total|byFunction\.|counting|sampleEvery)/, branch: "(each fs.sampledCallers entry)", why: "totals of the sampled callers" },
  // Kept, bounded (asserted below): the chat supervisor's look at each chat under the detached driver (no unit events)
  // stats the chat's unit record; the record itself is read again only when it changed (reads.detached unit records
  // stays unexplained: an unchanged record re-read fails).
  // Kept only under the detached chat driver (macOS, no user manager, the test override): it has no unit events, so
  // the supervisor polls /proc every 2 s while a chat runs (no child process). Under systemd (a9) the watch makes
  // no pass: there this entry is absent and a tick fails. Capped below at one a scaled 2 s period.
  ...(chatsDetached ? [{ match: /^timers\.chat supervisor watch$/, branch: "(kept: detached chat driver, no unit events; a9 covers systemd only)", why: "the 2 s /proc poll of detached chats, no child process" }] : []),
  { match: /^calls\.chat supervisor chat look( |$)/, branch: "(kept: the supervisor's looks at its chats, what the record stats are bounded by)", why: "counts every chat each pass looks at" },
  { match: /^fs\.sampledCallers\.statSync server\/project-services\/drivers\.ts:\d+ < .*server\/chat-runtime\/supervisor\.ts:/, branch: "(kept: a detached chat's record stamp, one stat a look)", why: "asserted below: at most 2 stats a look" },
  { match: /^fs\.sampledCallers\..*(server\/sessions-index\.ts|server\/worker-sessions\.ts|server\/session-groups\.ts|server\/session-tags\.ts|server\/message-label|server\/decide-|server\/live\.ts|server\/chat-homes\/|server\/project-folder\.ts|server\/project-sessions\.ts|server\/orgs\.ts|server\/projects\/contributions\.ts|server\/overseer\.ts|server\/owner-attention\.ts|server\/outreach\/log\.ts|server\/spec-drafts-state\.ts|server\/session-shares\.ts|server\/share\/session-live\.ts|server\/project-services\/(release|deploy)|server\/sova-chat-names\.ts|server\/session-titles\.ts|server\/archive-compress\/|server\/signals-store\.ts|server\/attention-signals\.ts|server\/seen\.ts|server\/session-archive|server\/drafts|server\/preview-kept|server\/public-links\.ts|server\/share\/ingress\.ts)/, branch: "feat/idle-session-list", why: "what rides each list build and the 10 s ticks: rows' stats and reads, project rows' folders, the attention digest (orgs, owner, outreach, release and deploy items), tags, labels, decision secrets, live and home lookups" },
  { match: /^fs\.sampledCallers\..*(server\/worktrees\.ts|server\/merge-readiness\.ts|server\/merge-queue\/|server\/project-worktrees\.ts|pi-config\/extensions\/worktrees\/|server\/worktree-retire|server\/cleanup-switch\.ts|server\/project-root\.ts|server\/projects\/(setup-chat|runtime|chat-record)\.ts|server\/project-services\/(on-merge|observe)\.ts)/, branch: "(kept: readiness and worktree stamps, the queue's passes, the project tick)", why: "asserted below: each measured pass within its bound, and every sampled call in these files covered by them" },
  { match: /^fs\.sampledCallers\..*server\/tours\//, branch: "(kept: §app.tours/storage periodic sweep, stats recorded owner files only)", why: "the 60 s deleted-chat sweep's own reads: its state folders' times and each recorded owner file's stat; bounded per pass below" },
  { match: /^calls\.tour sweep pass( |$)/, branch: "(kept: the tour sweep's pass count, what its file calls are bounded by)", why: "counts every pass, cheap or not" },
  { match: /^fs\.sampledCallers\..*server\/wake-keeper\.ts/, branch: "feat/idle-session-list", why: "a10: the wake keeper's 10 s sweep stats every chat home's wakes folder" },
  // a10: small timers (still open on this branch).
  { match: /^spawns\.byCaller\.server\/networks\/probe\.ts:/, branch: "feat/idle-session-list", why: "a10: the network probe's `ip` every few seconds" },
  { match: /^reads\.live records\./, branch: "feat/idle-session-list", why: "a10: each terminal chat's 3 s heartbeat makes the next live listing re-read its record" },
  // a5 (coding sessions: build-merged's 30 s re-read of each build, adopted builds' whole transcripts re-read for their
  // worktree) is fixed on its branch; an adopted build below (adoptedBuild) exercises it.
  // a8: Git.
  // Kept by design (q1): the feed's once-a-minute safety check while a window is open. It stays; what it may set
  // off (a list build, a bump, a diff) is the session list's entries above, and goes when they do.
  { match: /^timers\.feed safety net$/, branch: "(kept: the window's once-a-minute safety check)", why: "asserted below: fires with a client, never without" },
  { match: /^(list\.(builds|rowsKept|tracked\.(builds|full|statSweeps|joined))|feed\.diffs|reads\.ws frame\.(count|bytes)|calls\.list build( server\/sessions-index\.ts:\d+ < server\/sessions-index\.ts:\d+.*)?)$/, branch: "(kept: what the safety check sets off: a build keeping every row, its comparison, its rows_check frame)", why: "with a client only (asserted); list.rowsBuilt and any bump stay unexplained" },
  // a10: the feed watch stays armed with no window (§app.decisions/attention-signals' events): a live record written
  // (each chat's heartbeat, every 3 s) reads every record again to tell a move from a heartbeat; a per-record memo in
  // live.ts (re-read only the record whose file changed) removes it.
  { match: /^list\.liveListings$/, branch: "feat/idle-session-list", why: "a10: heartbeats re-read every live record (live.ts memo per record)" },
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
function judge(label: string, w: { counters: Record<string, number>; childTicks: number }, client: boolean): void {
  const t = totals(w.counters, w.childTicks);
  console.log(`[idle-zero] ${label}: totals ${JSON.stringify(t)}\n  moved ${JSON.stringify(w.counters)}`);
  assert.deepEqual(unexplained(w.counters), [], `new idle work (${label})`);
  if (t.spawns === 0) assert.equal(t.childTicks, 0, `children ran that the read-out didn't count (${label})`);
  judgeTourSweep(label, w.counters);
  judgeChatLooks(label, w.counters);
  // The detached driver's 2 s poll (kept above): at most once a scaled period a window.
  const watches = w.counters["timers.chat supervisor watch"] ?? 0;
  assert.ok(watches <= firesIn(scaledPeriod(2_000)), `the chat supervisor's watch (${label}): ${watches} passes, bound ${firesIn(scaledPeriod(2_000))} a window`);
  judgeOrgIndexStats(label, w.counters);
  judgeProjectListReads(label, w.counters);
  judgeGitWork(label, w.counters, client);
}

/** The org index's kept stat, bounded by exact counts: a Projects list read shares one read of its stamp
    (sharedInProjectsRead, one key), so the shared reads never outnumber the list reads; one a project would be several
    times them. Every list read's caller is judged by the entries above. */
function judgeOrgIndexStats(label: string, c: Record<string, number>): void {
  const passes = c["calls.merge queue served pass"] ?? 0;
  const reads = c["calls.projects list read"] ?? 0;
  const shared = c["calls.projects list shared read"] ?? 0;
  console.log(`[idle-zero] ${label}: ${passes} served passes, ${reads} Projects list reads, ${shared} shared reads (bound 1 a list read)`);
  assert.ok(shared <= reads, `the org index's stamp reads per Projects list read (${label}): ${shared} for ${reads} list reads, bound 1 a read`);
}

/** feat/idle-git's files: the readiness and worktree stamps, the merge queue's passes, the project tick. */
const GIT_FILES = /(server\/worktrees\.ts|server\/merge-readiness\.ts|server\/merge-queue\/|server\/project-worktrees\.ts|pi-config\/extensions\/worktrees\/|server\/worktree-retire|server\/cleanup-switch\.ts|server\/project-root\.ts|server\/projects\/(setup-chat|runtime|chat-record)\.ts|server\/project-services\/(on-merge|observe)\.ts)/;

/** Each pass that measures its own file-system calls (idle-readout.ts fsWork), with its bound: `perUnit` calls for each
    thing it went over (a tree, a row, a root, a project) plus `perPass` for the pass itself, about twice what the fixture
    shows today. A synchronous pass's count is exact; an awaited one's is an upper bound (whatever ran meanwhile). The
    readiness watch runs only while a window listens. A pass not named here fails. */
const GIT_PASSES: Record<string, { perUnit: number; perPass: number; clientOnly?: boolean }> = {
  // checkReadinessInputs, every 5 s with a window: each tracked tree's .git, index, HEAD and branch ref (≈8 a tree).
  "readiness watch": { perUnit: 15, perPass: 20, clientOnly: true },
  // A listing's look at a row: its stamps, at most a tree's whole quietStamp (≈25) when nothing is shared.
  "readiness listing": { perUnit: 30, perPass: 0 },
  // A readiness read (awaited): the session file's facts and each tree's Git stamps.
  "readiness read": { perUnit: 0, perPass: 400 },
  // The served pass, every 5 s: each served root's ref stamps (≈14), the Projects list and the served file's stat.
  "merge queue served pass": { perUnit: 30, perPass: 30 },
  // The summaries sweep's look at a root, every minute: its refs token (≈41 for the fixture's refs).
  "branch summary sweep look": { perUnit: 100, perPass: 0 },
  // A sweep pass (awaited Git and chats' states), only when a root's refs moved or a chat turned idle.
  "branch summary sweep pass": { perUnit: 0, perPass: 2000 },
  // The feed's 5 s check of each kept queue view: its refs, worktrees and drafts stamps (≈12 a view).
  "merge queue view check": { perUnit: 30, perPass: 10 },
  // A queue view read (awaited Git), when a view's stamps moved.
  "merge queue view read": { perUnit: 0, perPass: 2000 },
  // The projects' 5-minute tick: each project's stamps (≈21 a project, awaited).
  "project tick": { perUnit: 50, perPass: 20 },
  // The setup chats' records, by their stamp.
  "project setup chats read": { perUnit: 5, perPass: 0 },
};

/** feat/idle-git's file-system calls, kept and bounded: each measured pass within its bound (the watch not at all with
    no client), and every sampled call in its files covered by the measured passes, within sampling's noise (half as
    much again, and 4 samples), so a loop of its own in those files (say every tree stamped each second) fails. */
function judgeGitWork(label: string, c: Record<string, number>, client: boolean): void {
  const names = [...new Set(Object.keys(c).filter((k) => k.startsWith("work.")).map((k) => k.slice(5, k.lastIndexOf("."))))];
  let measured = 0;
  for (const name of names) {
    const [passes, units, fs] = [c[`work.${name}.passes`] ?? 0, c[`work.${name}.units`] ?? 0, c[`work.${name}.fs`] ?? 0];
    const bound = GIT_PASSES[name];
    assert.ok(bound, `a measured pass with no bound (${label}): ${name}`);
    if (bound.clientOnly && !client) assert.equal(passes, 0, `${name} runs only while a window listens (${label})`);
    const most = bound.perUnit * units + bound.perPass * passes;
    console.log(`[idle-zero] ${label}: ${name}: ${passes} passes over ${units}, ${fs} file-system calls (bound ${most})`);
    assert.ok(fs <= most, `${name}'s file-system calls (${label}): ${fs} over ${units} in ${passes} passes, bound ${most}`);
    measured += fs;
  }
  const sampled = Object.entries(c).filter(([k]) => k.startsWith("fs.sampledCallers.") && GIT_FILES.test(k)).reduce((n, [, v]) => n + v, 0);
  const every = 64; // idle-readout.ts FS_SAMPLE
  console.log(`[idle-zero] ${label}: feat/idle-git's files: ${sampled} sampled file-system calls (about ${sampled * every}), ${measured} measured`);
  assert.ok(sampled * every <= 1.5 * measured + 4 * every, `file-system calls in feat/idle-git's files that no measured pass made (${label}): about ${sampled * every}, measured ${measured}`);
}

/** An idle period as the server scales it under SOVA_IDLE_TICK_SCALE (idle-readout.ts idlePeriod). */
const scaledPeriod = (ms: number) => Math.max(Math.min(ms, 1000), Math.round(ms * SCALE));
/** How many times a timer of this period can fire in one window, with one of slack. */
const firesIn = (periodMs: number) => Math.ceil(WINDOW_MS / periodMs) + 1;

/** Each known caller of the Projects list, with its per-window bound: a timer's from its period, a list build's or a
    feed comparison's from that count in the same window. A known caller reading the list faster than that (a loop of
    its own) fails; a caller not here fails as new idle work (the KNOWN entry above). */
const PROJECT_LIST_CALLERS: { name: string; match: RegExp; bound: (c: Record<string, number>) => number }[] = [
  // The served pass (every 5 s, scaled): one read a pass.
  { name: "the served pass", match: /< server\/merge-queue\/served\.ts:\d+(?!.*wire\.ts)/, bound: () => firesIn(scaledPeriod(5_000)) },
  // The feed's 5 s live check (unscaled, session-feed-watch.ts LIVE_CHECK_MS): each served project's queue view.
  { name: "the feed's queue-view check", match: /< server\/merge-queue\/served\.ts:\d+ < server\/merge-queue\/wire\.ts:/, bound: () => firesIn(5_000) * fixture.repos.length },
  // A list build's project rows: one read a build.
  // (+1: a build that started before the window can read the list inside it.)
  { name: "a list build", match: /< server\/project-sessions\.ts:/, bound: (c) => (c["list.builds"] ?? 0) + 1 },
  // The feed's comparison (the Overseer's holds and playbook reviews, deploy and release attention): one read each a comparison.
  { name: "the Overseer's holds", match: /< server\/project-holds\.ts:/, bound: (c) => (c["feed.diffs"] ?? 0) + 1 },
  { name: "the Overseer's playbook reviews", match: /< server\/projects\/playbook-review\.ts:/, bound: (c) => (c["feed.diffs"] ?? 0) + 1 },
  { name: "deploy attention", match: /< server\/project-services\/deploy-attention\.ts:/, bound: (c) => (c["feed.diffs"] ?? 0) + 1 },
  { name: "release attention", match: /< server\/project-services\/release-wire\.ts:/, bound: (c) => (c["feed.diffs"] ?? 0) + 1 },
  // A queue's view (its settings name the project): once a queue after start, or on a change; at most one each a window.
  { name: "a queue view", match: /< server\/merge-queue\/wire\.ts:\d+ < server\/merge-queue\/queue\.ts:/, bound: () => fixture.repos.length },
  // The projects' 5-minute tick (scaled).
  { name: "the project tick", match: /< server\/projects\/runtime\.ts:/, bound: () => firesIn(scaledPeriod(5 * 60_000)) },
];

/** Every Projects list read in the window: by a known caller, within that caller's bound. */
function judgeProjectListReads(label: string, c: Record<string, number>): void {
  const by = new Map<string, number>();
  for (const [k, v] of Object.entries(c)) {
    if (!k.startsWith("calls.projects list read ")) continue;
    const caller = PROJECT_LIST_CALLERS.find((x) => x.match.test(k));
    assert.ok(caller, `a Projects list read by an unknown caller (${label}): ${k}`);
    by.set(caller.name, (by.get(caller.name) ?? 0) + v);
  }
  for (const caller of PROJECT_LIST_CALLERS) {
    const n = by.get(caller.name) ?? 0;
    const bound = caller.bound(c);
    console.log(`[idle-zero] ${label}: Projects list reads by ${caller.name}: ${n} (bound ${bound})`);
    assert.ok(n <= bound, `Projects list reads by ${caller.name} (${label}): ${n}, bound ${bound} a window`);
  }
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
      env: { ...STANDING_ENV, SOVA_IDLE_TICK_SCALE: String(SCALE), BUN_OPTIONS: `--preload ${new URL("./idle-fs-preload.ts", import.meta.url).pathname}` },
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

  test("the server runs the chat driver the allowlist assumes", () => {
    // The supervisor's poll is only expected under the detached driver: the server's own start line says which it chose.
    if (chatsDetached) assert.match(server.log(), /\[chat-host\][^\n]*detached sessions/);
    else assert.doesNotMatch(server.log(), /\[chat-host\][^\n]*detached sessions/);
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
    assert.equal((w.counters["timers.feed watch live check"] ?? 0) + (w.counters["timers.feed watch re-sync"] ?? 0), 0, "no window, no watch clock");
    assert.equal(w.counters["feed.diffs"] ?? 0, 0, "no window, no comparison");
    assert.equal(w.counters["list.builds"] ?? 0, 0, "no window, no list build");
    judge("no client", w, false);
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
      judge("one feed client", w, true);
    } finally {
      ws.close();
    }
  });
});
