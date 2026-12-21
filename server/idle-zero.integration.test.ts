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
import { appendFileSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { buildIdleFixture, type IdleFixture, startHeartbeats } from "../scripts/idle-fixture.mjs";
import { countersMoved, scaledPeriod } from "./idle-readout";
import type { IdleReadout } from "./idle-readout-view";
import { type HermeticServer, startHermeticServer } from "./testing/hermetic-server";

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

/** The schedules keeper's old pace (SOVA_SCHEDULE_TICK_MS, default 30 s), shortened so a tick it keeps re-running at
    idle (a paused schedule's past fire taken for a due time) shows many times a window. */
const SCHEDULE_TICK_MS = 1000;

/** The idle periods' scale (SOVA_IDLE_TICK_SCALE, server/idle-readout.ts idlePeriod). */
const SCALE = 0.03;
/** An idle period as the standing server scales it (idle-readout.ts scaledPeriod, what its idlePeriod returns). */
const scaled = (ms: number) => scaledPeriod(ms, SCALE);

/** The standing server's environment, every knob set here and only here: the scale, the schedules keeper's pace,
    every file-system call's callers recorded, and the chat driver (hermetic-server's default too, named so the
    allowlist's assumption is written down), which decides whether the supervisor's poll is expected. */
const STANDING_ENV: Record<string, string> = { SOVA_IDLE_TICK_SCALE: String(SCALE), SOVA_SCHEDULE_TICK_MS: String(SCHEDULE_TICK_MS), SOVA_IDLE_FS_SAMPLE: "1", SOVA_CHAT_DRIVER: "detached" };
const chatsDetached = STANDING_ENV.SOVA_CHAT_DRIVER === "detached";

/** The Overseer's tick (server/overseer.ts TICK_MS, not scaled) and its kept stats of its own state. */
const OVERSEER_TICK_MS = 20_000;
const OVERSEER_STATS = /^fs\.sampledCallers\.statSync server\/stamp-memo\.ts:\d+ < server\/overseer-store\.ts:\d+ < server\/overseer\.ts:\d+$/;
/** The Overseer's 20 s tick reads its settings afresh (read-point rule R3: overseer.json through readOverseerSettings). */
const OVERSEER_SETTINGS_READS = /^fs\.sampledCallers\.readFileSync server\/overseer-store\.ts:\d+ < server\/overseer-store\.ts:\d+ < server\/overseer\.ts:\d+$/;
/** The Overseer's 20 s tick also checks whether phone push is wanted (push.ts pushWanted -> push-store.ts readPushSettings -> pushInForce). */
const OVERSEER_PUSH_READS = /^fs\.sampledCallers\.readFileSync server\/push-store\.ts:\d+ < server\/push-store\.ts:\d+(?: < server\/push-store\.ts:\d+)? < server\/push\.ts:\d+(?: < server\/overseer\.ts:\d+)?$/;
/** The Resource monitor's 30 s rollup append (server/resource-monitor.ts -> server/resource-monitor-history.ts MonitorLog.append). */
const MONITOR_ROLLUP_MS = 30_000;
const MONITOR_ROLLUP_APPEND = /^fs\.sampledCallers\.promises\.appendFile server\/resource-monitor-history\.ts:\d+( < server\/resource-monitor\.ts:\d+)?$/;
/** The Resource monitor's 15 s fixed-name memo refresh per live session (sessions-index.ts monitorFixedOf -> orgOfSessionPath). */
const MONITOR_FIXED_MS = 15_000;
const MONITOR_FIXED_ORG_STATS = /^fs\.sampledCallers\.statSync server\/orgs\.ts:\d+ < server\/orgs\.ts:\d+ < server\/orgs\.ts:\d+ < server\/orgs\.ts:\d+$/;
/** Registry push's 60 s route refresh check (server/share/registry-push.ts REFRESH_MS -> gateway-client.ts -> public-links.ts). */
const REGISTRY_REFRESH_READS = /^fs\.sampledCallers\.readFileSync server\/public-links\.ts:\d+ < server\/public-links\.ts:\d+ < server\/public-links\.ts:\d+ < server\/share\/gateway-client\.ts:\d+$/;
/** Static previews' 60 s expiry/sibling-link sweep (server/project-previews.ts startStaticPreviews -> preview-links.ts). */
const PREVIEW_SWEEP_STATS = /^fs\.sampledCallers\.statSync server\/preview-links\.ts:\d+ < server\/preview-links\.ts:\d+ < server\/preview-links\.ts:\d+ < server\/project-previews\.ts:\d+$/;
/** Release stall watch's 60 s quiet check (server/project-services/release.ts startWatch -> checkQuiet -> roots). The
    4-frame readFileSync chain is also hit once per feed comparison (attentionFacts -> roots -> requests). */
const RELEASE_STALL_DIRS = /^fs\.sampledCallers\.readdirSync server\/project-services\/release\.ts:\d+ < server\/project-services\/release\.ts:\d+$/;
const RELEASE_STALL_READS = /^fs\.sampledCallers\.readFileSync server\/project-services\/release\.ts:\d+ < server\/project-services\/release\.ts:\d+ < server\/project-services\/release\.ts:\d+ < server\/project-services\/release\.ts:\d+$/;
/** Archive-compress store stat (server/archive-compress/store.ts compressedRows, 1 s memo): hit once by compressedGuard()
    on GET /api/monitor/idle itself, and at most once per list build in sessions-index.ts. */
const COMPRESSED_STORE_STATS = /^fs\.sampledCallers\.statSync server\/archive-compress\/store\.ts:\d+ < server\/archive-compress\/store\.ts:\d+ < server\/archive-compress\/store\.ts:\d+ < server\/archive-compress\/store\.ts:\d+$/;
/** A schedules step's stat of its store. */
const SCHEDULE_STATS = /^fs\.sampledCallers\.statSync server\/schedules\.ts:\d+ < server\/schedules\.ts:\d+/;

// prettier-ignore
const KNOWN: Known[] = [
  // Kept by design: a terminal chat's heartbeat (a write from outside, every 3 s) is read alone: its own record, never
  // the folder (live.ts), and once more after its settle window. Asserted below: at most two reads per heartbeat written.
  { match: /^reads\.live records\./, branch: "(kept: each heartbeat's own record, read alone)", why: "asserted below: at most two reads per heartbeat" },
  // Kept, bounded (asserted below): the wake keeper's tick stats the state root's wakes folder and each home known to hold
  // wakes (server/wake-keeper.ts WakeHomes), here the fixture's job chats' end cards; no walk of every home.
  { match: /^(reads\.wake folders checked\.count|fs\.sampledCallers\.statSync server\/wake-keeper\.ts:\d+ < server\/wake-keeper\.ts:.*)$/, branch: "(kept: the wake keeper's check of the folders holding wakes)", why: "asserted below: at most one stat per such folder per tick" },
  // Kept (a nudge nothing told of may fire up to an hour late): the wake keeper's full pass over every home, at its first
  // tick and then once an hour (WAKE_PASS_MS, not scaled), finds a wakes folder nothing told of. No window sees one: the
  // control test shows the first pass on this counter, and each window's end asserts the passes since the start.
  { match: /^timers\.wake keeper sweep$/, branch: "(kept: the wake keeper's hourly full pass)", why: "asserted below: one at the start, then one an hour", unexercised: true },
  // Kept by design: a heartbeat's own record (live.ts: one open and read of it) and the folder's stat each reader takes,
  // from the feed watch's live check 200 ms after the event. Bounded by the heartbeat reads asserted below.
  { match: /^fs\.sampledCallers\.\S+ server\/live\.ts:\d+ < server\/live\.ts:\d+ < (server\/live\.ts|server\/session-feed-watch\.ts|server\/index\.ts):\d+/, branch: "(kept: each heartbeat's own record and the live folder's stat)", why: "bounded with the heartbeat reads asserted below" },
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
  // Kept, bounded (asserted below): the homes' change log, polled at most once a second while something reads the homes'
  // records (chat-homes/records.ts CHECK_MS) and at each list build (session-files.ts), and the backstop's stat of every
  // active home every 5 minutes (BACKSTOP_MS, unscaled): seen with a client (the safety check's build reads seen,
  // titles, signals).
  { match: /^fs\.sampledCallers\..*server\/chat-homes\//, branch: "(kept: the homes' change-log poll and the backstop's stat of every active home)", why: "asserted below: a poll's calls a second and a list build, one backstop a window" },
  // Kept, bounded (asserted below): the Overseer's 20 s tick checks its state by its stat (stamp-memo.ts), reads its
  // settings afresh (readOverseerSettings, rule R3), and checks pushWanted() (push-store.ts readPushSettings): 1 stat +
  // 1 settings read + 1 push read per tick.
  { match: OVERSEER_STATS, branch: "(kept: the Overseer's tick checks its own state's stat)", why: "asserted below: at most two stats per 20 s tick" },
  { match: OVERSEER_SETTINGS_READS, branch: "(kept: the Overseer's tick reads its settings afresh)", why: "asserted below: at most one read per 20 s tick" },
  { match: OVERSEER_PUSH_READS, branch: "(kept: the Overseer's tick checks push settings)", why: "asserted below: at most one read per 20 s tick" },
  // Kept, bounded (asserted below): the Resource monitor's 30 s rollup append to <stateRoot>/monitor/YYYY-MM-DD.jsonl
  // (server/resource-monitor-history.ts MonitorLog.append via server/resource-monitor.ts).
  { match: MONITOR_ROLLUP_APPEND, branch: "(kept: the Resource monitor's 30 s rollup append)", why: "asserted below: at most one append per 30 s (+1)" },
  // Kept, bounded (asserted below): the Resource monitor's 5 s tick refreshes each live session's fixed-name memo every
  // 15 s (sessions-index.ts monitorFixedOf -> orgOfSessionPath -> orgs.ts statSync).
  { match: MONITOR_FIXED_ORG_STATS, branch: "(kept: the Resource monitor's 15 s fixed-name check)", why: "asserted below: at most one org-index stat per 15 s (+1)" },
  // Kept, bounded (asserted below): registry push's 60 s refresher checks the public-links route setting
  // (server/share/registry-push.ts REFRESH_MS -> gateway-client.ts -> public-links.ts), only while routed: none here.
  { match: REGISTRY_REFRESH_READS, branch: "(kept: registry push's 60 s route check, only while routed)", why: "asserted below: none with no client (not routed), at most one public-links read per 60 s (+1) with one" },
  // Kept, bounded (asserted below): static previews' 60 s sweep checks preview-links.json for expired/sibling links
  // (server/project-previews.ts startStaticPreviews -> preview-links.ts), only while there is something to sweep.
  { match: PREVIEW_SWEEP_STATS, branch: "(kept: static previews' 60 s expiry sweep, only while a preview may end)", why: "asserted below: its first pass only with no client (no preview), at most one preview-links stat per 60 s (+1) with one" },
  // Kept, bounded (asserted below): the release stall watch checks for quiet open releases every 60 s
  // (server/project-services/release.ts startWatch -> checkQuiet -> roots).
  { match: RELEASE_STALL_DIRS, branch: "(kept: the release stall watch's 60 s folder check)", why: "asserted below: at most one readdir per 60 s (+1)" },
  { match: RELEASE_STALL_READS, branch: "(kept: the release stall watch's 60 s requests check)", why: "asserted below: at most one read per 60 s (+1), plus one per feed comparison" },
  // Kept, bounded (asserted below): compressedGuard() checks compressedRows() on GET /api/monitor/idle itself, and
  // list builds check it once per build (1 s stat memo in archive-compress/store.ts).
  { match: COMPRESSED_STORE_STATS, branch: "(kept: archive-compress store stat on readout request and list builds)", why: "asserted below: at most one stat per list build plus one for GET /api/monitor/idle" },
  // Kept, bounded (asserted below): a schedules keeper's tick, due only at a schedule's next fire or a limit's end (none
  // at idle here: the fixture's one approved schedule is paused, its next fire long past), and a store step's stat of
  // its store (schedules.ts readStore), reading and parsing it only when it changed.
  { match: /^timers\.schedules tick$/, branch: "(kept: a schedules tick, at a due time only)", why: "asserted below: at most one a window" },
  { match: SCHEDULE_STATS, branch: "(kept: a schedules tick checks its store's stat)", why: "asserted below: one stat per tick" },
  // The tour sweep's owner roots (tours/ownership.ts → paths.ts extraSessionRoots → the org index's stat), sampled
  // with the chain cut before server/tours/: the tours' own only in a window where a tour sweep pass ran. Ahead of the
  // client-only entry below, which matches the org index's files too: listed after it, it never explained this chain.
  { match: /^fs\.sampledCallers\.statSync server\/orgs\.ts:\d+ < server\/orgs\.ts:\d+ < server\/orgs\.ts:\d+ < server\/paths\.ts:\d+$/, branch: "(kept: §app.tours/storage periodic sweep, stats recorded owner files only)", why: "the sweep's owner roots, the chain cut before server/tours/", onlyWith: /^(timers\.tour owner sweep|calls\.tour sweep pass)$/ },
  // Kept with a client only (asserted in the no-client test below).
  { match: /^fs\.sampledCallers\..*(server\/sessions-index\.ts|server\/worker-sessions\.ts|server\/session-groups\.ts|server\/session-tags\.ts|server\/message-label|server\/decide-|server\/live\.ts|server\/project-folder\.ts|server\/project-sessions\.ts|server\/orgs\.ts|server\/projects\/contributions\.ts|server\/overseer\.ts|server\/owner-attention\.ts|server\/outreach\/log\.ts|server\/spec-drafts-state\.ts|server\/session-shares\.ts|server\/share\/session-live\.ts|server\/project-services\/(release|deploy)|server\/sova-chat-names\.ts|server\/session-titles\.ts|server\/archive-compress\/|server\/signals-store\.ts|server\/attention-signals\.ts|server\/seen\.ts|server\/session-archive|server\/drafts|server\/preview-kept|server\/public-links\.ts|server\/share\/ingress\.ts)/, branch: "(kept with a client: what the safety check's build and comparison read)", why: "rows' stats and reads, project rows' folders, the Overseer's digest at each comparison (orgs, owner, outreach, release and deploy items), tags, labels, decision secrets, live and home lookups; asserted below: none with no client" },
  { match: /^fs\.sampledCallers\..*(server\/worktrees\.ts|server\/merge-readiness\.ts|server\/merge-queue\/|server\/project-worktrees\.ts|pi-config\/extensions\/worktrees\/|server\/worktree-retire|server\/cleanup-switch\.ts|server\/project-root\.ts|server\/projects\/(setup-chat|runtime|chat-record)\.ts|server\/project-services\/(on-merge|observe)\.ts)/, branch: "(kept: readiness and worktree stamps, the queue's passes, the project tick)", why: "asserted below: each measured pass within its bound, and every sampled call in these files covered by them" },
  { match: /^fs\.sampledCallers\..*server\/tours\//, branch: "(kept: §app.tours/storage periodic sweep, stats recorded owner files only)", why: "the 60 s deleted-chat sweep's own reads: its state folders' times and each recorded owner file's stat; bounded per pass below" },
  { match: /^calls\.tour sweep pass( |$)/, branch: "(kept: the tour sweep's pass count, what its file calls are bounded by)", why: "counts every pass, cheap or not" },
  // a5 (coding sessions: build-merged's 30 s re-read of each build, adopted builds' whole transcripts re-read for their
  // worktree) is fixed on its branch; an adopted build below (adoptedBuild) exercises it.
  // a8: Git.
  // Kept by design (q1): the feed's once-a-minute safety check while a window is open. It stays; what it may set
  // off (a list build, a bump, a diff) is the session list's entries above, and goes when they do.
  { match: /^timers\.feed safety net$/, branch: "(kept: the window's once-a-minute safety check)", why: "asserted below: fires with a client, never without" },
  { match: /^(list\.(builds|rowsKept|tracked\.(builds|full|statSweeps|joined))|feed\.diffs|reads\.ws frame\.(count|bytes)|calls\.list build( server\/sessions-index\.ts:\d+ < server\/sessions-index\.ts:\d+.*)?)$/, branch: "(kept: what the safety check sets off: a build keeping every row, its comparison, its rows_check frame)", why: "with a client only (asserted); list.rowsBuilt and any bump stay unexplained" },
  // Kept by design: behind its watch the live folder is listed again at most once a minute (VIEW_MAX_AGE_MS, a missed
  // event), and then only when a heartbeat asks for the records. Asserted below: at most once a window.
  // Kept, bounded: a reader in the same turn as a heartbeat's write, before its event, lists the folder to see it (and once
  // more when the folder's stamp was too young to keep): asserted below, at most two per write.
  { match: /^list\.liveCatchUps$/, branch: "(kept: a reader's catch-up with a write before its event)", why: "asserted below: at most two per heartbeat written" },
  // Kept, bounded: a heartbeat's rename moves the folder's stamp as a record added or removed does (whose event the watch
  // may drop), so reading a named heartbeat also looks at the folder's names (no stat), and once more after its settle
  // window when that look came too early. Asserted below: at most two per heartbeat written.
  { match: /^list\.liveNameChecks$/, branch: "(kept: a look at the live folder's names when its stamp moved under a heartbeat)", why: "asserted below: at most two per heartbeat written" },
  { match: /^list\.liveListings$/, branch: "(kept: the live folder's once-a-minute listing behind its watch)", why: "asserted below: at most once a window" },
  // Kept while a window listens (§app.decisions/push): the feed watch's 5 s live check and its 60 s folder re-sync.
  // Asserted below: never without a client (the watch stays armed, its clock doesn't run).
  { match: /^timers\.feed watch (live check|re-sync)$/, branch: "(kept while a window listens: the feed watch's live check and re-sync)", why: "asserted below: never without a client" },
  // Summaries of the per-caller rows above: covered while any caller is.
  { match: /^spawns\.(total|byProgram\.|byCommand\.)/, branch: "(each spawns.byCaller entry above)", why: "totals of the callers" },
];

/** Each window outlasts the longest scaled idle period (5 minutes → 9 s) twice, and so every shorter one. */
const WINDOW_MS = 20_000;
const STRICT = process.env.SOVA_IDLE_STRICT === "1";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Reaped children's processor time (cutime + cstime, in ticks) of a pid. */
function childTicks(pid: number): number {
  const s = readFileSync(`/proc/${pid}/stat`, "utf8");
  const f = s.slice(s.lastIndexOf(")") + 2).split(" ");
  return Number(f[13]) + Number(f[14]);
}

let server: HermeticServer;
let fixture: IdleFixture;
let beats: { stop(): void } | null = null;
const readout = async (): Promise<IdleReadout> => {
  const r = await fetch(`${server.base}/api/monitor/idle`, { headers: { "x-sova-token": server.token } });
  assert.equal(r.status, 200);
  return (await r.json()) as IdleReadout;
};

/** What one idle window moved: the read-out's counters, this process's own CPU, and children's processor time. */
interface WindowResult {
  counters: Record<string, number>;
  childTicks: number;
  writers: number;
  cpuMs: number;
  cpuPct: number;
  /** The read-out recorded one file-system call's callers in this many (fs.sampleEvery): a sampled count times it
      estimates the calls. */
  sampleEvery: number;
  /** The wake keeper's full passes since the server started, and how long ago that was, at the window's end. */
  wakePasses: number;
  upMs: number;
}

async function window(): Promise<WindowResult> {
  const r0 = await readout();
  const c0 = childTicks(server.pid);
  await sleep(WINDOW_MS); // proves nothing happens: the window outlasts every scaled idle period
  const r1 = await readout();
  const cpuMs = ((r1.cpuMicros.user - r0.cpuMicros.user) + (r1.cpuMicros.system - r0.cpuMicros.system)) / 1000;
  const cpuPct = (cpuMs / Math.max(1, r1.at - r0.at)) * 100;
  assert.equal(r1.fs.sampleEvery, r0.fs.sampleEvery, "the read-out's sampling rate held through the window");
  return { counters: countersMoved(r0, r1), childTicks: childTicks(server.pid) - c0, writers: liveWriters(), cpuMs, cpuPct, sampleEvery: r1.fs.sampleEvery, wakePasses: r1.timers["wake keeper sweep"] ?? 0, upMs: r1.at - r1.startedAt };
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
/** The wake keeper's full pass over every home (server/wake-keeper.ts WAKE_HOMES_PASS_MS, not scaled). */
const WAKE_PASS_MS = 60 * 60_000;

/** Heartbeating chats (startHeartbeats below) and their period. */
const BEATING = 5;
const BEAT_MS = 3000;

/** Idle server CPU ceiling (% of a single core) under SCALE=0.03 + SOVA_IDLE_FS_SAMPLE=1. Calibrated empirically
    (~1.5% no-client, ~2.5% one-client baseline on a quiet host), leaving generous headroom for parallel test load
    and JIT/GC spikes while staying well below an ~80–100% spin loop. */
const CPU_PCT_LIMIT_NO_CLIENT = 20;
const CPU_PCT_LIMIT_CLIENT = 35;

/** Waits out what a new feed client sets off once, on its events: its first full list arrives; the feed watch's live
    check runs once since it connected (the first after a window opens re-syncs the folders, session-feed-watch.ts);
    and the joining work it starts (its list, the merge queue's view read with its git) ends: no child process and no
    listing handed out for QUIET_MS. An idle client starts neither, so the quiet comes; a source that never quiets
    fails here, with the counters that kept moving. */
const QUIET_MS = 3000;
async function settledClient(r0: IdleReadout, firstList: Promise<void>): Promise<void> {
  const limit = Date.now() + 90_000;
  const timeout = (what: string, last: IdleReadout) => assert.fail(`a new feed client's own work never ${what}: ${JSON.stringify(countersMoved(r0, last))}`);
  await Promise.race([firstList, sleep(90_000).then(() => assert.fail("a new feed client never had its first full list"))]);
  const checks = (r: IdleReadout) => r.timers["feed watch live check"] ?? 0;
  let r = await readout();
  for (; checks(r) <= checks(r0); r = await readout()) {
    if (Date.now() > limit) timeout("ran a live check", r);
    await sleep(200);
  }
  const busy = (r: IdleReadout) => `${r.spawns.total} ${r.list.listed}`;
  for (let still = Date.now(), seen = busy(r); Date.now() - still < QUIET_MS; ) {
    if (Date.now() > limit) timeout("quieted", r);
    await sleep(250);
    r = await readout();
    if (busy(r) !== seen) (seen = busy(r)), (still = Date.now());
  }
}

/** One window's verdict: every moved key explained; children's time only where a child was counted. */
function judge(label: string, w: WindowResult, client: boolean): void {
  const t = totals(w.counters, w.childTicks);
  const every = w.sampleEvery;
  // The kept heartbeat reads: the record written, read when the watch names it and once more after its settle window
  // (live.ts), never a listing per heartbeat. Every live record heartbeats (the fixture's terminal chats, and any real
  // chat the setup started, as pi's presence does every 3 s).
  const beats = 2 * Math.max(BEATING, w.writers ?? 0) * (Math.ceil(WINDOW_MS / BEAT_MS) + 1);
  assert.ok((w.counters["reads.live records.count"] ?? 0) <= beats, `at most two reads per heartbeat (${label}): ${w.counters["reads.live records.count"]} > ${beats}`);
  assert.ok((w.counters["list.liveListings"] ?? 0) <= Math.ceil(WINDOW_MS / 60_000), `the live folder listed at most once a minute (${label}): ${w.counters["list.liveListings"]}`);
  assert.ok((w.counters["list.liveNameChecks"] ?? 0) <= beats, `at most two looks at the live folder's names per heartbeat (${label}): ${w.counters["list.liveNameChecks"]} > ${beats}`);
  assert.ok((w.counters["list.liveCatchUps"] ?? 0) <= beats, `at most two catch-up listings per heartbeat (${label}): ${w.counters["list.liveCatchUps"]} > ${beats}`);
  // The kept wake-keeper checks: one stat per followed folder (the homes holding wakes, here the job chats') and the
  // state root's, per tick; never a walk of every home.
  const checks = (JOB_CHATS + 1) * (Math.ceil(WINDOW_MS / WAKE_TICK_MS) + 1);
  assert.ok((w.counters["reads.wake folders checked.count"] ?? 0) <= checks, `the wake keeper checks only the folders holding wakes (${label}): ${w.counters["reads.wake folders checked.count"]} > ${checks}`);
  // Its full pass over every home: one at its first tick, then one a period (a pass every 30 s would be 3 or more here).
  const passesMost = Math.floor(w.upMs / WAKE_PASS_MS) + 1;
  assert.ok(w.wakePasses <= passesMost, `the wake keeper's full pass at the start, then once an hour (${label}): ${w.wakePasses} in ${Math.round(w.upMs / 1000)} s, bound ${passesMost}`);
  const cpuLimit = client ? CPU_PCT_LIMIT_CLIENT : CPU_PCT_LIMIT_NO_CLIENT;
  console.log(`[idle-zero] ${label}: cpu ${w.cpuMs.toFixed(1)} ms (${w.cpuPct.toFixed(2)}% of a core, bound ${cpuLimit}%); totals ${JSON.stringify(t)}\n  moved ${JSON.stringify(w.counters)}`);
  assert.ok(w.cpuPct <= cpuLimit, `idle server CPU (${label}): ${w.cpuMs.toFixed(1)} ms (${w.cpuPct.toFixed(2)}% of a core), bound ${cpuLimit}%`);
  judgeKeptPolls(label, w.counters, client, every); // before the keys: its counts are exact, a stray key's sample is chance
  assert.deepEqual(unexplained(w.counters), [], `new idle work (${label})`);
  if (t.spawns === 0) assert.equal(t.childTicks, 0, `children ran that the read-out didn't count (${label})`);
  judgeTourSweep(label, w.counters, every);
  judgeChatLooks(label, w.counters, every);
  // The detached driver's 2 s poll (kept above): at most once a scaled period a window.
  const watches = w.counters["timers.chat supervisor watch"] ?? 0;
  assert.ok(watches <= firesIn(scaled(2_000)), `the chat supervisor's watch (${label}): ${watches} passes, bound ${firesIn(scaled(2_000))} a window`);
  judgeOrgIndexStats(label, w.counters);
  judgeProjectListReads(label, w.counters);
  judgeGitWork(label, w.counters, client, every);
}

/** How many sampled calls (one in the read-out's sampleEvery) a key family made in the window. */
const sampledOf = (c: Record<string, number>, re: RegExp) => Object.entries(c).filter(([k]) => re.test(k)).reduce((n, [, v]) => n + v, 0);

/** Chat homes in the fixture: the backstop stats each active one once. */
let homes = 0;
/** A change-log poll's file calls (the log's stat, open, read, close, a stat of each home a line names), with room. */
const POLL_CALLS = 10;

/** The kept polls, each within its period: the Overseer's tick (two stats + one push-settings read a tick), the
    schedules keeper (no tick at idle but one a store step in the window can cause, one stat a tick), the homes' change
    log (a poll a second and one a list build, plus one backstop of every home), the Resource monitor's 30 s rollup
    append and 15 s fixed-name check, the 60 s registry-push / preview-sweep / release-stall checks, and the
    archive-compress store's stat on GET /api/monitor/idle and list builds. Sampled one in `every` calls. */
function judgeKeptPolls(label: string, c: Record<string, number>, client: boolean, every: number): void {
  const sampleSlack = every > 1 ? every : 0;
  const overseer = sampledOf(c, OVERSEER_STATS) * every;
  const overseerMost = 2 * firesIn(OVERSEER_TICK_MS) + sampleSlack;
  const overseerSettings = sampledOf(c, OVERSEER_SETTINGS_READS) * every;
  const overseerSettingsMost = firesIn(OVERSEER_TICK_MS) + sampleSlack;
  const overseerPush = sampledOf(c, OVERSEER_PUSH_READS) * every;
  const overseerPushMost = firesIn(OVERSEER_TICK_MS) + sampleSlack;
  const monitorAppends = sampledOf(c, MONITOR_ROLLUP_APPEND) * every;
  const monitorAppendsMost = Math.ceil(WINDOW_MS / MONITOR_ROLLUP_MS) + 1 + sampleSlack;
  const monitorFixed = sampledOf(c, MONITOR_FIXED_ORG_STATS) * every;
  const monitorFixedMost = firesIn(MONITOR_FIXED_MS) + sampleSlack;
  const registryRefresh = sampledOf(c, REGISTRY_REFRESH_READS) * every;
  const previewSweep = sampledOf(c, PREVIEW_SWEEP_STATS) * every;
  const releaseDirs = sampledOf(c, RELEASE_STALL_DIRS) * every;
  const releaseReads = sampledOf(c, RELEASE_STALL_READS) * every;
  const minuteMost = firesIn(60_000) + sampleSlack;
  const releaseReadsMost = minuteMost + (c["feed.diffs"] ?? 0);
  const compressedStats = sampledOf(c, COMPRESSED_STORE_STATS) * every;
  const compressedMost = (c["list.builds"] ?? 0) + (client ? 2 : 1) + sampleSlack;
  const ticks = c["timers.schedules tick"] ?? 0;
  const scheduleStats = sampledOf(c, SCHEDULE_STATS) * every;
  const homeCalls = sampledOf(c, /^fs\.sampledCallers\..*server\/chat-homes\//) * every;
  const homesMost = POLL_CALLS * (firesIn(1000) + (c["list.builds"] ?? 0)) + homes + every;
  console.log(
    `[idle-zero] ${label}: Overseer stats ${overseer} (bound ${overseerMost}), settings reads ${overseerSettings} (bound ${overseerSettingsMost}), push reads ${overseerPush} (bound ${overseerPushMost}); ` +
      `monitor appends ${monitorAppends} (bound ${monitorAppendsMost}), fixed-name stats ${monitorFixed} (bound ${monitorFixedMost}); ` +
      `60s checks registry=${registryRefresh} preview=${previewSweep} releaseDirs=${releaseDirs} (bound ${minuteMost}) releaseReads=${releaseReads} (bound ${releaseReadsMost}); ` +
      `compressed stats ${compressedStats} (bound ${compressedMost}); ` +
      `${ticks} schedules ticks, store stats ${scheduleStats}; chat homes' calls ${homeCalls} (bound ${homesMost})`,
  );
  assert.ok(overseer <= overseerMost, `the Overseer's stats of its state (${label}): ${overseer}, bound ${overseerMost} a window`);
  assert.ok(overseerSettings <= overseerSettingsMost, `the Overseer's settings reads (${label}): ${overseerSettings}, bound ${overseerSettingsMost} a window`);
  assert.ok(overseerPush <= overseerPushMost, `the Overseer's push-settings reads (${label}): ${overseerPush}, bound ${overseerPushMost} a window`);
  assert.ok(monitorAppends <= monitorAppendsMost, `the Resource monitor's 30 s rollup appends (${label}): ${monitorAppends}, bound ${monitorAppendsMost} a window`);
  assert.ok(monitorFixed <= monitorFixedMost, `the Resource monitor's 15 s fixed-name org stats (${label}): ${monitorFixed}, bound ${monitorFixedMost} a window`);
  // The fixture is routed through no gateway and has no preview: with no client, the refresher never stands and the
  // sweep makes only its first pass after start, two stats: its sweep and its look whether to go on (a client's own reads
  // may share these chains).
  const registryMost = client ? minuteMost : 0;
  const previewMost = client ? minuteMost : 2 + sampleSlack;
  assert.ok(registryRefresh <= registryMost, `registry push's 60 s route checks (${label}): ${registryRefresh}, bound ${registryMost} a window`);
  assert.ok(previewSweep <= previewMost, `static previews' 60 s expiry sweep stats (${label}): ${previewSweep}, bound ${previewMost} a window`);
  assert.ok(releaseDirs <= minuteMost, `the release stall watch's 60 s folder checks (${label}): ${releaseDirs}, bound ${minuteMost} a window`);
  assert.ok(releaseReads <= releaseReadsMost, `the release stall watch's requests reads (${label}): ${releaseReads}, bound ${releaseReadsMost} a window`);
  assert.ok(compressedStats <= compressedMost, `the archive-compress store's stats (${label}): ${compressedStats}, bound ${compressedMost} a window`);
  assert.ok(ticks <= 1, `schedules ticks with nothing due (${label}): ${ticks}, bound 1 a window`);
  assert.ok(scheduleStats <= ticks + every, `the schedules store's stats (${label}): ${scheduleStats} for ${ticks} ticks`);
  assert.ok(homeCalls <= homesMost, `the chat homes' change-log polls and backstop (${label}): ${homeCalls}, bound ${homesMost} a window`);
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
function judgeGitWork(label: string, c: Record<string, number>, client: boolean, every: number): void {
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
  console.log(`[idle-zero] ${label}: feat/idle-git's files: ${sampled} sampled file-system calls (about ${sampled * every}), ${measured} measured`);
  assert.ok(sampled * every <= 1.5 * measured + 4 * every, `file-system calls in feat/idle-git's files that no measured pass made (${label}): about ${sampled * every}, measured ${measured}`);
}

/** How many times a timer of this period can fire in one window, with one of slack. */
const firesIn = (periodMs: number) => Math.ceil(WINDOW_MS / periodMs) + 1;

/** Each known caller of the Projects list, with its per-window bound: a timer's from its period, a list build's or a
    feed comparison's from that count in the same window. A known caller reading the list faster than that (a loop of
    its own) fails; a caller not here fails as new idle work (the KNOWN entry above). */
const PROJECT_LIST_CALLERS: { name: string; match: RegExp; bound: (c: Record<string, number>) => number }[] = [
  // The served pass (every 5 s, scaled): one read a pass.
  { name: "the served pass", match: /< server\/merge-queue\/served\.ts:\d+(?!.*wire\.ts)/, bound: () => firesIn(scaled(5_000)) },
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
  { name: "the project tick", match: /< server\/projects\/runtime\.ts:/, bound: () => firesIn(scaled(5 * 60_000)) },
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
function judgeTourSweep(label: string, c: Record<string, number>, every: number): void {
  const passes = c["calls.tour sweep pass"] ?? 0;
  const sampled = Object.entries(c).filter(([k]) => k.startsWith("fs.sampledCallers.") && k.includes("server/tours/")).reduce((n, [, v]) => n + v, 0);
  const owners = fixture.tourOwners + fixture.tourOrphans;
  console.log(`[idle-zero] ${label}: tour sweep ${passes} passes, ${sampled} sampled file calls (bound ${passes} × ${TOUR_PASS_CALLS(owners)} / ${every})`);
  assert.ok(passes >= 1, `the tour sweep ran in the window (${label}): the control for its bound`);
  assert.ok(sampled * every <= passes * TOUR_PASS_CALLS(owners), `the tour sweep's file calls per pass (${label}): about ${Math.round((sampled * every) / passes)}, bound ${TOUR_PASS_CALLS(owners)}`);
  assert.equal(c["calls.tour owner roots listed"] ?? 0, 0, `an idle tour pass never lists every session folder (${label})`);
}

/** The detached supervisor's kept file calls, bounded: a look at a chat stats its unit record (owns), and the driver's
    status every 30 s stats it once more; never a read of an unchanged record. Sampled one in `fs.sampleEvery`, so one
    sample of slack. Holds with no chat too (no look, no stat). */
const STATS_A_LOOK = 2;
function judgeChatLooks(label: string, c: Record<string, number>, every: number): void {
  const looks = c["calls.chat supervisor chat look"] ?? 0;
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
      env: { ...STANDING_ENV, BUN_OPTIONS: `--preload ${new URL("./idle-fs-preload.ts", import.meta.url).pathname}` },
      prepare: ({ agentDir, chatHomes, work }) => {
        fixture = buildIdleFixture({ agentDir, chatHomes, work, sessions: 300, jobs: 60, jobChats: JOB_CHATS, repos: 2, worktrees: 6, bigSessions: 3, bigBytes: 200_000 });
        homes = readdirSync(chatHomes).length;
        // An approved schedule that is paused (its playbook is gone), its next fire long past: no due time at idle.
        mkdirSync(join(agentDir, "sova"), { recursive: true });
        writeFileSync(join(agentDir, "sova", "schedules.json"), JSON.stringify({ version: 1, seq: 1, logins: {}, schedules: [{ id: "s1", root: fixture.repos[0], playbook: "gone-round", approved: { pin: "0000000000000000", at: 1 }, next: { at: 2, trigger: "every 30m" }, fires: [] }] }));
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
    beats = startHeartbeats({ agentDir: server.agentDir, sessions: fixture.liveCandidates.slice(0, BEATING), everyMs: BEAT_MS });
    // The start's own work and the projects' first passes, which no idle window may count: every scaled period
    // twice, and the chats' first readiness reads (Git, slower with each removed worktree's chat in the fixture).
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
    const r = await readout();
    assert.equal(r.fs.sampleEvery, 1, "SOVA_IDLE_FS_SAMPLE=1 samples every file-system call");
    assert.ok(r.spawns.total > 0, "the start ran git: a read-out that counts nothing proves nothing");
    assert.ok(r.fs.counting && r.fs.total > 0, "the file-system counter is on and counted the start's reads");
    assert.ok(r.list.builds > 0);
    // The hourly full pass no window sees (its KNOWN entry): the start's own pass moved its counter, so the name the
    // window bound reads is the one the wake keeper counts.
    assert.ok((r.timers["wake keeper sweep"] ?? 0) >= 1, "the wake keeper's start pass counted as `wake keeper sweep`");
  });

  test("with no client, nothing moves that no known entry names", async () => {
    const w = await window();
    assert.equal(w.counters["timers.feed safety net"] ?? 0, 0, "no window, no safety check");
    assert.equal((w.counters["timers.feed watch live check"] ?? 0) + (w.counters["timers.feed watch re-sync"] ?? 0), 0, "no window, no watch clock");
    assert.equal(w.counters["feed.diffs"] ?? 0, 0, "no window, no comparison");
    assert.equal(w.counters["list.builds"] ?? 0, 0, "no window, no list build");
    const withClient = KNOWN.find((e) => e.branch.startsWith("(kept with a client:"))!;
    assert.deepEqual(Object.keys(w.counters).filter((k) => ownerOf(k, w.counters) === withClient), [], "no window, none of what the safety check reads");
    judge("no client", w, false);
  });

  test("with one idle feed client, nothing moves that no known entry names", async () => {
    const { default: WebSocket } = await import("ws");
    const r0 = await readout();
    const ws = new WebSocket(`${server.base.replace(/^http/, "ws")}/ws/watch?feed=sessions&rows=1`, { headers: { "x-sova-token": server.token } });
    const firstList = new Promise<void>((ok) =>
      ws.on("message", (data) => {
        let m: { type?: string; full?: boolean } = {};
        try {
          m = JSON.parse(String(data)) as typeof m;
        } catch {
          // not a feed frame
        }
        if (m.type === "marks" && m.full) ok();
      }),
    );
    await new Promise((ok, fail) => (ws.once("open", ok), ws.once("error", fail)));
    try {
      await settledClient(r0, firstList); // the connection's own work, which is no idle work
      // The connection's own first checks also read each served project's merge queue view once (no view is kept before
      // a client asks: Git, about 30 spawns a project). Under load that read may outlast the wait above and its spawns
      // land in the window, so wait for it to finish; once kept, the feed's check reads it again only when its stamps move.
      const viewReads = async () => (await readout()).work["merge queue view read"]?.passes ?? 0;
      for (const t = Date.now(); (await viewReads()) < fixture.repos.length; await sleep(250))
        if (Date.now() - t > 60_000) assert.fail(`each project's first merge queue view read with a client (${await viewReads()} of ${fixture.repos.length})`);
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
      console.log(`[idle-zero] safety check reads: ${sampled * w.sampleEvery} of ${cap} (${runs} runs, ${rows} rows)`);
      assert.ok(sampled * w.sampleEvery <= cap, `what the safety check reads, per run (${sampled} sampled × ${w.sampleEvery} > ${runs} runs × (${rows} rows × 2.2 + 50))`);
      judge("one feed client", w, true);
    } finally {
      ws.close();
    }
  });
});
