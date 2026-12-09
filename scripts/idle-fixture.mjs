#!/usr/bin/env node
// The idle fixture: a hermetic agent dir with a made-up history the size of a long-used Sova, for the idle
// measurement (scripts/idle-measure.mjs) and the standing idle check (server/idle-zero.integration.test.ts).
// Everything is synthetic: nothing is copied or read from ~/.pi or any real conversation.
//
// What it writes (defaults; each is an option):
//   sessions     6,000 conversations: 90% in chat homes (`<chatHomes>/<id>/sessions/`), 10% in the agent dir's
//                legacy `sessions/--<cwd>--/` folders; 80% archived; activity spread over the last 180 days;
//                `bigSessions` of them (coding sessions) long, about `bigBytes` each.
//   jobs         1,500 ended background-job records (with their delivered `.card`) across 380 chats.
//   repos        3 git repositories in `<work>/repos/`, each with `.sova/project.json` declaring merge checks
//                ("none": its queue set up), and 60 worktrees between them, one branch each with a commit of its
//                own; every third worktree has an uncommitted edit. One coding conversation per worktree records it
//                (its `worktrees` entry, as the worktree tool writes it), with its cwd in the worktree. The first
//                repository has a remote (a bare repository) its master was pushed to, then `mergedUnpushed` (1) more
//                branches were merged into master and not pushed: each one's chat holds the tool's merge card.
//   tours      owner records for 6 chats' tours (4 in the agent dir's folders, 2 in homes), and 1 orphan tour job:
//                its chat has no owner record and no transcript anywhere.
//   settings   decisions.json with attention marks, tags and message labels on, as a long-used install has them.
//   live       none written here: startHeartbeats keeps chats "open in a terminal" (result `liveCandidates`).
// Projects are not registered here: registering opens a project's engine, which the server does (POST
// /api/projects {root}); the result's `repos` are the roots to register.
//
// Node built-ins only. As a program: node scripts/idle-fixture.mjs --agent <dir> --homes <dir> --work <dir>
// [--sessions N] [--jobs N] [--worktrees N] [--big N] [--big-bytes N] [--seed N]. It refuses any path inside ~/.pi.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, realpathSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

const DAY = 86_400_000;

/** A small seeded generator: the same options make the same fixture. */
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 0x100000000;
  };
}

const WORDS = "the list build reads every row again when a store changes and nothing in it moved so the idle server spends time on work it already did a timer wakes up looks at the files compares them and goes back to sleep".split(" ");

function uuid(n, prefix = "019a") {
  const h = n.toString(16).padStart(12, "0");
  return `${prefix}${h.slice(0, 4)}-${h.slice(4, 8)}-7000-8000-${String(n).padStart(12, "0")}`;
}

function refuseRealPi(path) {
  const real = join(homedir(), ".pi");
  const p = resolve(path);
  if (p === real || p.startsWith(`${real}/`)) throw new Error(`idle-fixture: refusing a path inside ~/.pi: ${p}`);
}

function words(rand, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(WORDS[Math.floor(rand() * WORDS.length)]);
  return out.join(" ");
}

/** One conversation's JSONL: its header, a model, then `turns` user/assistant pairs of about `turnChars` each. */
function transcript(rand, o) {
  const lines = [];
  let t = o.start;
  const iso = () => new Date(t).toISOString();
  let parent = null;
  let n = 0;
  const id = () => (++n).toString(16).padStart(8, "0");
  const push = (entry) => {
    const eid = id();
    lines.push(JSON.stringify({ ...entry, id: eid, parentId: parent, timestamp: iso() }));
    parent = eid;
  };
  lines.push(JSON.stringify({ type: "session", version: 3, id: o.id, timestamp: iso(), cwd: o.cwd }));
  push({ type: "model_change", provider: "mock", modelId: "m1" });
  push({ type: "thinking_level_change", thinkingLevel: "medium" });
  if (o.worktree) push({ type: "custom", customType: "worktrees", data: { version: 1, trees: [o.worktree] } });
  for (const e of o.extra ?? []) push(e);
  for (let i = 0; i < o.turns; i++) {
    t += Math.floor(rand() * 120_000) + 1000;
    push({ type: "message", message: { role: "user", content: [{ type: "text", text: words(rand, Math.max(3, Math.floor(o.turnChars / 60))) }], timestamp: t } });
    t += Math.floor(rand() * 60_000) + 1000;
    const text = words(rand, Math.max(5, Math.floor(o.turnChars / 6)));
    push({
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "text", text }],
        api: "openai-completions",
        provider: "mock",
        model: "m1",
        usage: { input: 1200, output: 300, cacheRead: 0, cacheWrite: 0, totalTokens: 1500, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        stopReason: "stop",
        timestamp: t,
      },
    });
  }
  return { text: `${lines.join("\n")}\n`, end: t };
}

const fileTs = (ms) => new Date(ms).toISOString().replace(/[:.]/g, "-");
const legacyFolder = (cwd) => `--${cwd.replace(/^\//, "").replace(/\//g, "-")}--`;

function git(cwd, args) {
  return execFileSync("git", ["-c", "user.name=Idle Fixture", "-c", "user.email=fixture@example.invalid", "-c", "init.defaultBranch=master", "-c", "commit.gpgsign=false", ...args], {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_TERMINAL_PROMPT: "0" },
  }).toString();
}

/** Build the fixture. Returns what a caller needs: the repo roots to register, and counts. */
export function buildIdleFixture(opts) {
  const o = {
    sessions: 6000,
    legacyShare: 0.1,
    archivedShare: 0.8,
    jobs: 1500,
    jobChats: 380,
    repos: 3,
    worktrees: 60,
    mergedUnpushed: 1,
    bigSessions: 80,
    bigBytes: 1_500_000,
    seed: 1,
    now: Date.now(),
    ...opts,
  };
  for (const p of [o.agentDir, o.chatHomes, o.work]) {
    if (!p) throw new Error("idle-fixture: agentDir, chatHomes and work are required");
    refuseRealPi(p);
    mkdirSync(p, { recursive: true });
  }
  const rand = rng(o.seed);
  const state = join(o.agentDir, "sova");
  mkdirSync(state, { recursive: true });
  mkdirSync(join(o.agentDir, "sessions", "live"), { recursive: true });
  const stateRoot = realpathSync(state);
  const chatHomes = realpathSync(o.chatHomes);
  const work = realpathSync(o.work);

  // Repositories and their worktrees.
  const repos = [];
  const trees = [];
  for (let r = 0; r < o.repos; r++) {
    const root = join(work, "repos", `project-${r}`);
    mkdirSync(join(root, ".sova"), { recursive: true });
    git(root, ["init", "-q"]);
    for (let f = 0; f < 20; f++) writeFileSync(join(root, `file-${f}.txt`), `${words(rand, 200)}\n`);
    writeFileSync(join(root, ".sova", "project.json"), `${JSON.stringify({ version: 1, merge: { checks: "none" } }, null, 2)}\n`);
    git(root, ["add", "-A"]);
    git(root, ["commit", "-q", "-m", "Initial commit"]);
    repos.push(root);
  }
  const base = Object.fromEntries(repos.map((r) => [r, git(r, ["rev-parse", "HEAD"]).trim()]));
  // The first repository has a remote (a bare repository beside it) that its master was pushed to.
  const remote = join(work, "remotes", "project-0.git");
  mkdirSync(remote, { recursive: true });
  git(remote, ["init", "-q", "--bare"]);
  git(repos[0], ["remote", "add", "origin", remote]);
  git(repos[0], ["push", "-q", "-u", "origin", "master"]);
  for (let w = 0; w < o.worktrees; w++) {
    const root = repos[w % repos.length];
    const branch = `feat/idle-${w}`;
    const path = join(work, "repos", `${root.split("/").pop()}-wt`, `idle-${w}`);
    git(root, ["worktree", "add", "-q", "-b", branch, path, "master"]);
    writeFileSync(join(path, `change-${w}.txt`), `${words(rand, 40)}\n`);
    git(path, ["add", "-A"]);
    git(path, ["commit", "-q", "-m", `Change ${w}`]);
    if (w % 3 === 0) writeFileSync(join(path, "file-0.txt"), `${words(rand, 30)}\n`);
    trees.push({ root, path: realpathSync(path), branch, base: base[root] });
  }

  // A branch merged into master by the worktree tool and not pushed yet: its chat holds the merge card.
  const merged = [];
  for (let m = 0; m < o.mergedUnpushed; m++) {
    const root = repos[0];
    const branch = `feat/idle-merged-${m}`;
    const path = join(work, "repos", "project-0-wt", `idle-merged-${m}`);
    git(root, ["worktree", "add", "-q", "-b", branch, path, "master"]);
    writeFileSync(join(path, `merged-${m}.txt`), `${words(rand, 20)}\n`);
    git(path, ["add", "-A"]);
    git(path, ["commit", "-q", "-m", `Merged change ${m}`]);
    git(root, ["merge", "-q", "--no-ff", "-m", `Merge ${branch}`, branch]);
    merged.push({ root, path: realpathSync(path), branch, base: base[root], sha: git(root, ["rev-parse", "HEAD"]).trim() });
  }

  // A parent folder as today's ~/webapps/.worktrees: 300 folders beside a removed worktree, four of them checkouts of
  // the same repository (a `.git` file naming one of its worktree folders, so the beside listings a gone folder's stamp
  // reads are real checkouts while `git worktree list` gains nothing for the merge queue to serve). The conversations
  // below that tracked a worktree here since removed (their entry stays, the folder and branch are gone, the removal
  // ledger says what became of them) make the 8 Dec check's cost visible: one branch-list read and one listing of this
  // folder for every such chat, per listing (merge-readiness.ts goneStamp).
  const goneParent = join(work, "repos", ".worktrees");
  mkdirSync(goneParent, { recursive: true });
  let gitDirs = [join(repos[0], ".git")];
  try {
    gitDirs = [...gitDirs, ...readdirSync(join(repos[0], ".git", "worktrees")).map((n) => join(repos[0], ".git", "worktrees", n))];
  } catch {
    // no linked worktrees made: the main checkout's own git dir stands in
  }
  // Four distinct checkouts, so each beside folder reads its own refs; the fixture always makes worktrees for project-0
  // (the idle check's 6 split across 2 repos), and the main checkout's own git dir joins them.
  if (gitDirs.length < 4) throw new Error(`idle-fixture: the gone worktrees need 4 git dirs of ${repos[0]}, got ${gitDirs.length}`);
  for (let a = 0; a < 4; a++) {
    const dir = join(goneParent, `project-0-a${a}`);
    mkdirSync(dir);
    writeFileSync(join(dir, ".git"), `gitdir: ${gitDirs[a]}\n`);
  }
  for (let z = 0; z < 296; z++) mkdirSync(join(goneParent, `project-0-z${String(z).padStart(3, "0")}`));
  // 40 gone worktrees is what the idle check's "readiness listing" bound needs: it is an average over every row a listing
  // looks at, so growing `sessions` without growing this weakens the guard (rows without a gone tree dilute it).
  const gone = Array.from({ length: 40 }, (_, g) => ({ path: join(goneParent, `project-0-gone-${g}`), branch: `feat/idle-gone-${g}`, base: base[repos[0]] }));

  // Conversations.
  const ids = [];
  /** Plain chats not archived, in chat homes: the ones startHeartbeats keeps "open in a terminal". */
  const liveCandidates = [];
  let homed = 0;
  let legacy = 0;
  /** Chats that made a tour: each one's owner record names its transcript (4 in the agent dir's folders, 2 in homes). */
  const tourOwners = [];
  const agentSessions = realpathSync(join(o.agentDir, "sessions"));
  let bytes = 0;
  const legacyCount = Math.floor(o.sessions * o.legacyShare);
  let goneUsed = 0;
  for (let i = 0; i < o.sessions; i++) {
    const id = uuid(i);
    ids.push(id);
    const done = i >= trees.length && i < trees.length + merged.length ? merged[i - trees.length] : null;
    const tree = i < trees.length ? trees[i] : done;
    const big = i < o.bigSessions;
    const isLegacy = !tree && !big && i >= o.sessions - legacyCount;
    // A removed worktree is a folder and a branch gone; the session keeps the entry, as one does once its folder went.
    const goneTree = !tree && !isLegacy && goneUsed < gone.length ? gone[goneUsed++] : null;
    const start = o.now - Math.floor(rand() * 180 * DAY) - DAY;
    const cwd = tree ? tree.path : join(work, "repos", `project-${i % o.repos}`);
    const worktree = tree
      ? { path: tree.path, branch: tree.branch, base: tree.base, baseBranch: "master", status: done ? "merged" : "active", ...(done ? { merge: { target: "master", sha: done.sha, at: start + 60_000, how: "tool" } } : {}), session: id, how: "created", at: start }
      : goneTree
        ? { path: goneTree.path, branch: goneTree.branch, base: goneTree.base, baseBranch: "master", status: "active", session: id, how: "created", at: start }
        : undefined;
    const extra = done
      ? [{ type: "custom_message", customType: "worktree-merge", content: `Merged ${done.branch} into master`, display: true, details: { version: 1, path: done.path, branch: done.branch, target: "master", sha: done.sha, commits: 2, added: 1, removed: 0, fastForward: false, how: "tool" } }]
      : [];
    const turnChars = big ? 4000 : 300 + Math.floor(rand() * 900);
    const turns = big ? Math.max(4, Math.floor(o.bigBytes / (turnChars * 1.35))) : 2 + Math.floor(rand() * 10);
    const { text, end } = transcript(rand, { id, cwd, start, turns, turnChars, worktree, extra });
    bytes += text.length;
    const name = `${fileTs(start)}_${id}.jsonl`;
    // The coding sessions (the first ones) are never archived, and live in chat homes, as new chats do.
    const archived = !tree && !big && rand() < o.archivedShare && !goneTree;
    if (isLegacy) {
      const dir = join(o.agentDir, "sessions", legacyFolder(cwd));
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, name), text);
      legacy++;
      if (tourOwners.filter((t) => !t.flat).length < 4) tourOwners.push({ id, file: join(agentSessions, legacyFolder(cwd), name), scope: agentSessions, flat: false });
    } else {
      const home = join(chatHomes, id);
      mkdirSync(join(home, "sessions"), { recursive: true });
      mkdirSync(join(home, "chat"), { recursive: true });
      writeFileSync(join(home, "home.json"), JSON.stringify({ v: 1, id, stateRoot, layout: 1, device: { id: "idle-fixture", name: "idle-fixture" }, createdAt: new Date(start).toISOString() }));
      writeFileSync(
        join(home, "chat", "meta.json"),
        JSON.stringify({ version: 1, id, "session-titles.json#titles": { [id]: { title: `Fixture chat ${i}`, by: "user", at: start } }, ...(archived ? { "archived-sessions.json": [id] } : {}) }),
      );
      writeFileSync(join(home, "chat", "seen.json"), JSON.stringify({ version: 1, id, "seen.json": { [id]: end + 1000 } }));
      writeFileSync(join(home, "sessions", name), text);
      homed++;
      if (!tree && !big && tourOwners.filter((t) => t.flat).length < 2) tourOwners.push({ id, file: join(home, "sessions", name), scope: join(home, "sessions"), flat: true });
      if (!archived && !tree && !goneTree && !big && liveCandidates.length < 20) liveCandidates.push({ id, file: join(home, "sessions", name), cwd });
    }
  }

  // What became of the removed worktrees: the ledger says Sova's cleanup removed them and their branches went, so a gone
  // folder's answer is known without Git (a removal entry, not an unknown one asked again every minute).
  writeFileSync(
    join(state, "removed-worktrees.json"),
    `${JSON.stringify({ v: 1, entries: gone.slice(0, goneUsed).map((g) => ({ v: 1, path: g.path, branch: g.branch, commonDir: join(repos[0], ".git"), tip: g.base, merged: "ancestor", branchDeleted: true, at: o.now - 30 * DAY })) })}\n`,
  );

  // The decision features a long-used install has on (attention marks, tags, message labels), as Settings saves them.
  writeFileSync(
    join(state, "decisions.json"),
    `${JSON.stringify({ version: 1, jev: { enabled: true }, fallback: null, features: { attention: true, tags: true, reconcile: true, messageLabels: true }, exclusions: [], neverSendTui: false }, null, 2)}\n`,
  );

  // Ended background jobs, their end cards delivered.
  const jobsDir = join(state, "background-jobs");
  const perChat = Math.max(1, Math.ceil(o.jobs / o.jobChats));
  let jobs = 0;
  for (let c = 0; c < o.jobChats && jobs < o.jobs; c++) {
    const sessionId = ids[(c * 7) % ids.length];
    const dir = join(jobsDir, encodeURIComponent(sessionId));
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (let j = 1; j <= perChat && jobs < o.jobs; j++, jobs++) {
      const startedAt = o.now - 30 * DAY - Math.floor(rand() * 100 * DAY);
      const rec = {
        v: 1,
        id: `j${j}`,
        sessionId,
        path: join(chatHomes, sessionId, "sessions", "conversation.jsonl"),
        kind: j % 2 ? "kept" : "requested",
        command: "pnpm run dev",
        cwd: work,
        unit: `sova-job-fixture-${c}-${j}.scope`,
        driver: "systemd",
        startedAt,
        bootId: "00000000-0000-0000-0000-000000000000",
        ended: { at: startedAt + 3_600_000, how: "exited", exit: 0, card: "wake" },
      };
      writeFileSync(join(dir, `j${j}.json`), `${JSON.stringify(rec)}\n`, { mode: 0o600 });
      writeFileSync(join(dir, `j${j}.card`), "", { mode: 0o600 });
    }
  }

  // Their tours' owner records, as recording writes them: the sweep's regular pass reads each recorded file.
  const ownersDir = join(state, "tour-owners");
  mkdirSync(ownersDir, { recursive: true, mode: 0o700 });
  for (const t of tourOwners) {
    const record = { v: 1, sessionId: t.id, file: t.file, parentRoot: dirname(t.file), scopeRoot: { path: t.scope, flat: t.flat } };
    writeFileSync(join(ownersDir, `${createHash("sha256").update(t.id).digest("hex")}.json`), JSON.stringify(record), { mode: 0o600 });
  }

  // An orphan tour: a recording job whose chat has no owner record and no transcript in any session folder, as
  // a long-used install has one. The deleted-chat tour sweep can never settle it; a sweep that searches every
  // transcript for it on each pass shows as "tour owner sweep" work and "tour owner headers" reads.
  const tourJobs = join(state, "tour-jobs");
  mkdirSync(tourJobs, { recursive: true, mode: 0o700 });
  const tourAt = new Date(o.now - 40 * DAY).toISOString();
  writeFileSync(
    join(tourJobs, "idle-orphan-job.json"),
    JSON.stringify({ v: 1, id: "idle-orphan-job", tourId: "tour-idle-orphan", sessionId: "idle-orphan-chat", title: "Recording", phase: "interrupted", completed: 0, total: 2, createdAt: tourAt, updatedAt: tourAt }),
    { mode: 0o600 },
  );

  return { repos, liveCandidates, worktrees: trees.length, goneWorktrees: goneUsed, mergedUnpushed: merged.length, sessions: ids.length, homed, legacy, transcriptBytes: bytes, jobs, tourOrphans: 1, tourOwners: tourOwners.length, chatHomes, stateRoot };
}

/**
 * After the server is up and the projects registered: `count` coding sessions of the project that adopt a worktree
 * their session made (the report's Z1 path: build-merged finds an adopted build's worktree by reading its transcript).
 * Each is a `worktree: "later"` coding session started over the server's API, padded to about `padBytes`, then given
 * a user message and the worktree tool's entry for a fresh `git worktree add`; one read of the project's worktrees
 * adopts them. `api(method, path, body)` calls the server with its token and returns the parsed JSON.
 */
export async function seedAdoptedBuilds({ api, root, projectId, count = 10, padBytes = 1_500_000, seed = 7 }) {
  const rand = rng(seed);
  const { appendFileSync, readFileSync } = await import("node:fs");
  const { basename, dirname } = await import("node:path");
  const made = [];
  for (let n = 0; n < count; n++) {
    const s = await api("POST", `/api/projects/${projectId}/overseer/coding`, { worktree: "later" });
    const branch = `feat/adopted-${n}`;
    const wt = join(dirname(root), ".worktrees", `${basename(root)}-adopted-${n}`);
    git(root, ["worktree", "add", "-q", "-b", branch, "--", wt, "HEAD"]);
    const tree = { path: realpathSync(wt), branch, base: git(root, ["rev-parse", "HEAD"]).trim(), baseBranch: "master", status: "active", session: s.sessionId, how: "created", at: Date.now() };
    let parent = JSON.parse(readFileSync(s.path, "utf8").trim().split("\n").at(-1)).id ?? null;
    const lines = [];
    const at = () => new Date().toISOString();
    const push = (entry, id) => {
      lines.push(JSON.stringify({ ...entry, id, parentId: parent, timestamp: at() }));
      parent = id;
    };
    // A message first (a session nobody wrote in is no row of the list), the padding, then the tool's entry.
    push({ type: "message", message: { role: "user", content: [{ type: "text", text: "Make the change in a worktree." }], timestamp: Date.now() } }, `ask${n}`);
    let size = 0;
    for (let i = 0; size < padBytes; i++) {
      const text = words(rand, 600);
      size += text.length;
      push({ type: "message", message: { role: "assistant", content: [{ type: "text", text }], api: "openai-completions", provider: "mock", model: "m1", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: Date.now() } }, `pad${n}x${i}`);
    }
    push({ type: "custom", customType: "worktrees", data: { version: 1, trees: [tree] } }, `adopt${n}`);
    appendFileSync(s.path, `${lines.join("\n")}\n`);
    made.push({ sessionId: s.sessionId, branch });
  }
  const rows = (await api("GET", `/api/projects/${projectId}/overseer/worktrees`)).sessions ?? [];
  const adopted = made.filter((m) => rows.some((r) => r.sessionId === m.sessionId && r.branch === m.branch)).length;
  return { started: made.length, adopted };
}

/**
 * Chats "open in a terminal": each of `sessions` gets a live record in `<agentDir>/sessions/live/` rewritten every
 * `everyMs` (3 s, as pi's presence heartbeat does: a temp file renamed over it), naming this process's pid so
 * nothing takes it for dead. Returns stop(), which removes the records.
 */
export function startHeartbeats({ agentDir, sessions, everyMs = 3000 }) {
  refuseRealPi(agentDir);
  const dir = join(agentDir, "sessions", "live");
  mkdirSync(dir, { recursive: true });
  const startedAt = Date.now();
  const recs = sessions.map((s, n) => ({ rid: `p${process.pid}-${(0x1d1e0000 + n).toString(16)}`, s }));
  const beat = () => {
    const now = Date.now();
    for (const { rid, s } of recs) {
      const record = { v: 1, schemaVersion: 2, session: { id: rid, name: "Fixture terminal chat", cwd: s.cwd, model: "mock/m1", pid: process.pid, startedAt, lastActivity: now, status: "Idle", sessionId: s.id, sessionFile: s.file, mode: "tui" }, heartbeat: now };
      const tmp = join(dir, `.${rid}.${now}.tmp`);
      writeFileSync(tmp, JSON.stringify(record));
      renameSync(tmp, join(dir, `${rid}.json`));
    }
  };
  beat();
  const timer = setInterval(beat, everyMs);
  timer.unref?.();
  return {
    stop() {
      clearInterval(timer);
      for (const { rid } of recs) rmSync(join(dir, `${rid}.json`), { force: true });
    },
  };
}

// As a program.
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const val = (k) => {
    const i = args.indexOf(k);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const num = (k) => (val(k) === undefined ? undefined : Number(val(k)));
  const opts = { agentDir: val("--agent"), chatHomes: val("--homes"), work: val("--work") };
  for (const [k, key] of [["--sessions", "sessions"], ["--jobs", "jobs"], ["--worktrees", "worktrees"], ["--big", "bigSessions"], ["--big-bytes", "bigBytes"], ["--seed", "seed"]]) if (num(k) !== undefined) opts[key] = num(k);
  const t = Date.now();
  const out = buildIdleFixture(opts);
  console.log(JSON.stringify({ ...out, ms: Date.now() - t }, null, 2));
}
