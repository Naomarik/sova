// The shared world of the worktree retirement safety tests: worktree-retire-safety.integration.test.ts and its
// -2 and -3 siblings, one file split in three by describe blocks so each runs within the runner's per-file limit on
// macOS (each test is real git on a temp repository, and the retirement pass's own git work costs most on APFS).
// Real processes where a process is the point. Each test file calls `after(disposeAll)`.
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess, type StdioOptions } from "node:child_process";
import { cpSync, utimesSync, chmodSync, closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { canonical, isWithin } from "../pi-config/extensions/worktrees/state.ts";
import type { Git } from "../pi-config/extensions/worktrees/git.ts";
import { Fixture, git } from "./merge-queue/testing/repo";
import { chatUses, classifyRepo, configureCleanup, pidAlive, scanProcesses, type ChatFacts, type ChatUse, type ProcFacts, type TreeRecord } from "./worktree-cleanup";
import { leftoverCandidates, removeFinished, retireFiles, retirePass, retireTree, retirementAllowed, restoreRetired, bringBack, retireNow, setRealRetireDeps, startWorktreeRetirer, type RetireDeps, type CopyFacts, type PassResult } from "./worktree-retire";
import { archiveWorktrees } from "./archive-worktrees";
import { DEFAULT_CAPS } from "./overseer-store";
import { overseerTools, TurnLimits, type OverseerToolHost } from "./overseer-tools";
import { removeWorktree } from "./project-worktrees";
import { retirementViewOf } from "./worktree-retire-view";
import type { SessionSummary } from "../shared/protocol";
import { branchLeft } from "./nothing-left";
import { leftovers, leftoversReason } from "./worktree-leftovers";
import { leftoverRefusal, type LeftoverChat, type LeftoverInput } from "./worktree-remove";
import { bringBackForChat, needsBringBack, takeRetireLines } from "./worktree-retire-notes";
import { inHeldPartialFolder, retiredFallbackFacts } from "./session-cwd";
import { appendLedger, markLedger, readLedger, type RemovedWorktree } from "./removed-worktrees";
import { execGit, type GitRunner } from "./worktrees";
import { startHermeticServer } from "./testing/hermetic-server";
import { until } from "./test-wait";

export const MIN = 60_000;
export const DAY = 24 * 60 * MIN;

export const fixtures: Fixture[] = [];
export const children: ChildProcess[] = [];
/** Each test file's after(): let go of the repositories and kill the processes it made. */
export function disposeAll(): void {
  for (const c of children) c.kill("SIGKILL");
  for (const f of fixtures) f.dispose();
}

/** What a test acts on around each write the retirer sends. */
export type WriteHook = (args: readonly string[], cwd: string, phase: "before" | "after") => void | Promise<void>;
export const realGit: Git = async (args, cwd) => {
  const r = spawnSync("git", [...args], { cwd, encoding: "utf8" });
  return { code: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
};
/** The command under any leading `-c k=v`. */
export const verbOf = (args: readonly string[]): string[] => {
  const a = [...args];
  while (a[0] === "-c") a.splice(0, 2);
  return a;
};
export const isRemove = (args: readonly string[]) => verbOf(args)[0] === "worktree" && verbOf(args)[1] === "remove";
export const isPin = (args: readonly string[]) => verbOf(args)[0] === "update-ref" && !!verbOf(args)[1]?.startsWith("refs/sova/retired/");
/** The branch a write deletes, if it does. */
export const deletesBranch = (args: readonly string[]): string | null => {
  const a = verbOf(args).filter((x) => x !== "--");
  if (a[0] === "branch" && (a[1] === "-d" || a[1] === "-D")) return a[2] ?? null;
  if (a[0] === "update-ref" && a[1] === "-d" && a[2]?.startsWith("refs/heads/")) return a[2].slice(11);
  return null;
};

/** A chat as a world holds it: what it would be asked about is worked out as the real reader does (chatUses). */
export type Chat = Omit<ChatUse, "inside" | "tracks"> & { tracking: string[] };

export interface World {
  fx: Fixture;
  deps: RetireDeps;
  chats: Chat[];
  procs: () => Promise<ProcFacts[]>;
  entries: Map<string, { id: string; state: string }>;
  records: TreeRecord[];
  writes: { args: readonly string[]; cwd: string }[];
  hooks: WriteHook[];
  copies: Map<string, CopyFacts>;
  ledgerFile: string;
  pendingPath: string;
  firstPassPath: string;
  /** `<state root>/retired-test-chats`. */
  asideDir: string;
  /** The user's own chats, which a test chat is compared against. */
  realChats: string;
  /** Worktrees the queue's chats made. */
  queueMade: Set<string>;
  now: { t: number };
  /** The platform the sandbox rule reads (§chat.worktrees/retirement): Linux unless the test says macOS. */
  platform: NodeJS.Platform;
  ledger(): RemovedWorktree[];
  pass(): Promise<PassResult>;
  record(path: string, branch: string): void;
}

/** The repository's own ledger names this folder, so it's proved this repository's: what a chat's record alone can't do for its branch. */
export const provedOurs = (w: World, path: string, branch: string, tip = "") =>
  w.deps.appendLedger([{ v: 1, path, branch, commonDir: canonical(join(w.fx.project, ".git")), tip, merged: "ancestor", branchDeleted: !tip, at: 1, retired: true, ...(tip ? { pinned: true as const } : {}) }]);

/** A chat that holds nothing, overridden per case: idle an hour, with no workers and no TUI. */
export const quietChat = (w: World, cwd: string | null, over: Partial<Chat> = {}): Chat => ({
  path: join(w.fx.state, `chat-${w.chats.length}.jsonl`),
  id: `chat-${w.chats.length}`,
  name: "a chat",
  cwd,
  tracking: [],
  archived: false,
  running: false,
  tui: false,
  workers: 0,
  sandbox: false,
  lastActiveAt: w.now.t - 60 * MIN,
  ...over,
});

export function world(fo: ConstructorParameters<typeof Fixture>[0] = {}): World {
  const fx = new Fixture({ remote: false, ...fo });
  fixtures.push(fx);
  // An hour ahead: every folder a test makes is past the brand-new grace unless the test says otherwise.
  const now = { t: Date.now() + 60 * MIN };
  const ledgerFile = join(fx.state, "removed-worktrees.json");
  const pendingPath = join(fx.state, "retire-pending.json");
  const firstPassPath = join(fx.state, "retire-first-pass.json");
  const asideDir = join(fx.state, "retired-test-chats");
  const realChats = join(fx.state, "real-sessions");
  mkdirSync(realChats, { recursive: true });
  const queueMade = new Set<string>();
  const writes: World["writes"] = [];
  const hooks: WriteHook[] = [];
  const chats: Chat[] = [];
  const records: TreeRecord[] = [];
  const copies = new Map<string, CopyFacts>();
  const entries = new Map<string, { id: string; state: string }>();
  const through: Git = async (args, cwd) => {
    writes.push({ args, cwd });
    for (const h of hooks) await h(args, cwd, "before");
    const r = await realGit(args, cwd);
    for (const h of hooks) await h(args, cwd, "after");
    return r;
  };
  const targetOf = async (main: string) => ({ name: fx.target, oid: git(main, ["rev-parse", fx.target]) });
  const w = {
    fx, chats, records, entries, writes, hooks, copies, ledgerFile, pendingPath, firstPassPath, asideDir, realChats, queueMade, now, platform: "linux",
    // The real process scan while a process this file started (startIn) runs, where a process is the point; otherwise
    // none can hold a tree in this test's own temp folder, so none is read: a whole-host scan, twice a pass, was most
    // of a test's time on macOS (lsof), and the file outran the runner's 300 s there.
    procs: () => (children.some((c) => c.exitCode === null && c.signalCode === null) ? scanProcesses() : Promise.resolve([])),
    ledger: () => readLedger(ledgerFile),
    pass: () => retirePass(w.deps),
    record: (path: string, branch: string) => void records.push({ path, branch, base: git(fx.project, ["rev-list", "--max-parents=0", fx.target]), session: "s" }),
  } as unknown as World;
  w.deps = {
    allowed: () => ({ on: true }),
    repos: () => [fx.project],
    git: execGit,
    gitWrite: through,
    gitRemove: through,
    classify: (root, only) => classifyRepo(root, { git: execGit, withQueueMade: true, queueMade: async () => (p) => queueMade.has(p), ...(only ? { only } : {}) }),
    chats: async (paths, exclude): Promise<ChatFacts> => {
      const wanted = paths.map((p) => ({ path: p, canon: canonical(p) }));
      const uses = chats
        .filter((c) => c.path !== exclude)
        .map(({ tracking, ...c }): ChatUse => {
          const cwd = c.cwd ? canonical(c.cwd) : null;
          return { ...c, cwd, inside: cwd ? wanted.filter((x) => isWithin(cwd, x.canon)).map((x) => x.path) : [], tracks: wanted.filter((x) => tracking.map(canonical).includes(x.canon)).map((x) => x.path) };
        })
        .filter((u) => u.inside.length || u.tracks.length);
      return { uses, unreadable: [] };
    },
    records: async () => ({ records, unreadable: [] }),
    processes: () => w.procs(),
    alive: pidAlive,
    openEntry: (_root, branch) => entries.get(branch) ?? null,
    draftsUnproved: async (main, folder, branch) => {
      const tip = branch ? await execGit(["rev-parse", "--verify", "-q", `refs/heads/${branch}^{commit}`], { cwd: main }) : null;
      const target = await targetOf(main);
      return (await branchLeft({ root: main, folder, ...(branch ? { branch } : {}), head: tip?.code === 0 ? tip.stdout.trim() : target.oid, target })).drafts;
    },
    branchFinished: async (main, branch) => {
      const tip = await execGit(["rev-parse", "--verify", "-q", `refs/heads/${branch}^{commit}`], { cwd: main });
      if (tip.code !== 0) return false;
      const left = await branchLeft({ root: main, branch, head: tip.stdout.trim(), target: await targetOf(main) });
      return !left.code.left && left.code.kind !== "unknown";
    },
    copies: { of: (p) => copies.get(p) ?? null, teardown: async (p) => void copies.delete(p) },
    ledger: () => readLedger(ledgerFile),
    appendLedger: (add) => appendLedger(add, ledgerFile),
    markLedger: (m, patch) => markLedger(m, patch, ledgerFile),
    removed: async () => {},
    now: () => now.t,
    // This suite is about what a removal may touch: every project in it deletes branches, except where a test says otherwise.
    deleteBranches: () => true,
    pendingFile: () => pendingPath,
    firstPassFile: () => firstPassPath,
    testChatsAside: () => asideDir,
    realChatsDir: () => realChats,
    platform: () => w.platform,
  };
  return w;
}

/** A finished branch: one commit, on the target by a real merge. Its folder holds what a finished folder holds. */
export function finished(w: World, name: string): { branch: string; checkout: string; commit: string } {
  const b = w.fx.branch(name, { [`${name}.txt`]: `${name}\n` });
  git(w.fx.project, ["merge", "-q", "--no-ff", "--no-edit", b.branch]);
  mkdirSync(join(b.checkout, "node_modules/dep"), { recursive: true });
  writeFileSync(join(b.checkout, "node_modules/dep/index.js"), "// a dependency\n");
  return b;
}

/** Every file and link in a folder (contents and link targets), for comparing before and after. */
export function filesOf(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const rel = relative(dir, p);
      if (e.isSymbolicLink()) out[rel] = `-> ${readlinkSync(p)}`;
      else if (e.isDirectory()) walk(p);
      else out[rel] = readFileSync(p, "latin1");
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

/** All a retirer could change: the folder, every ref, git's list of worktrees, the ledger. */
export function snapshot(w: World, dir: string, o: { pins?: "ignore" } = {}) {
  const refs = git(w.fx.project, ["for-each-ref", "--format=%(refname) %(objectname)"]).split("\n");
  return {
    files: filesOf(dir),
    refs: o.pins === "ignore" ? refs.filter((r) => !r.startsWith("refs/sova/")) : refs,
    worktrees: git(w.fx.project, ["worktree", "list", "--porcelain"]),
    ledger: w.ledger().length,
  };
}

export const retiredPaths = (r: PassResult): string[] => r.repos.flatMap((x) => x.retired.map((t) => t.path));
export const heldOf = (r: PassResult, path: string) => r.repos.flatMap((x) => x.held).find((h) => h.path === path);
export const waitingOf = (r: PassResult, path: string) => r.repos.flatMap((x) => x.waiting).find((h) => h.path === path);
export const reasonOf = (r: PassResult, path: string): string => heldOf(r, path)?.reason ?? waitingOf(r, path)?.why ?? "";

export const startIn = (cwd: string, stdio: StdioOptions = "ignore"): ChildProcess => {
  const c = spawn("sleep", ["300"], { cwd, stdio });
  children.push(c);
  return c;
};
export const stop = async (c: ChildProcess): Promise<void> => {
  if (c.exitCode !== null || c.signalCode !== null) return;
  const gone = new Promise((done) => c.once("exit", done));
  c.kill("SIGKILL");
  await gone;
};
export const scanSees = (pid: number) => until(async () => (await scanProcesses()).find((p) => p.pid === pid), `pid ${pid} in the scan`);

// ---------------------------------------------------------------- a control

// ---------------------------------------------------------------- what must hold

export interface Hold {
  name: string;
  /** Make the condition true; returns the step that clears it. */
  make: (w: World, b: { branch: string; checkout: string; commit: string }) => Promise<() => void | Promise<void>> | (() => void | Promise<void>);
  /** What the reason must say. */
  says: RegExp;
  /** Which list: held, for what needs someone; waiting, for what clears by itself. */
  list: "held" | "waiting";
}

/** Ignored by the repository's own exclude file, so no commit changes for it. */
export function ignoredFile(rel: string, name: string): Hold {
  return {
    name,
    says: /ignored file/,
    list: "held",
    make: (_w, b) => {
      const f = join(b.checkout, rel);
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, "only here\n");
      const abs = join(git(b.checkout, ["rev-parse", "--path-format=absolute", "--git-common-dir"]), "info/exclude");
      mkdirSync(dirname(abs), { recursive: true });
      const was = existsSync(abs) ? readFileSync(abs, "utf8") : "";
      writeFileSync(abs, `${was}${rel.split("/")[0]}\n`);
      return () => {
        rmSync(join(b.checkout, rel.split("/")[0]!), { recursive: true });
        writeFileSync(abs, was);
      };
    },
  };
}

export const HOLDS: Hold[] = [
  {
    name: "an uncommitted edit",
    says: /README\.md|uncommitted/i,
    list: "held",
    make: (_w, b) => {
      const f = join(b.checkout, "README.md");
      const was = readFileSync(f, "utf8");
      writeFileSync(f, `${was}an edit that exists only here\n`);
      return () => writeFileSync(f, was);
    },
  },
  {
    name: "a staged new file",
    says: /staged\.txt|uncommitted/i,
    list: "held",
    make: (_w, b) => {
      writeFileSync(join(b.checkout, "staged.txt"), "only here\n");
      git(b.checkout, ["add", "staged.txt"]);
      return () => {
        git(b.checkout, ["rm", "-q", "--cached", "staged.txt"]);
        rmSync(join(b.checkout, "staged.txt"));
      };
    },
  },
  {
    name: "an untracked file",
    says: /notes\.md|untracked|uncommitted/i,
    list: "held",
    make: (_w, b) => {
      writeFileSync(join(b.checkout, "notes.md"), "only here\n");
      return () => rmSync(join(b.checkout, "notes.md"));
    },
  },
  ignoredFile("secrets.local", "an ignored file of no known kind"),
  ignoredFile(".env", "an ignored .env"),
  ignoredFile("dist.bak/old.js", "a folder named close to build output"),
  ignoredFile("node_modules.bak/x.js", "a folder named close to dependencies"),
  ignoredFile(".cachenotes", "a file named close to a cache"),
  {
    name: "a running process whose working directory is inside",
    says: /sleep/,
    list: "held",
    make: async (_w, b) => {
      const c = startIn(join(b.checkout, "node_modules"));
      await scanSees(c.pid!);
      return () => stop(c);
    },
  },
  {
    name: "a process elsewhere with a file open inside",
    says: /sleep/,
    list: "held",
    make: async (w, b) => {
      const fd = openSync(join(b.checkout, "README.md"), "r");
      const c = startIn(w.fx.state, [fd, "ignore", "ignore"]);
      closeSync(fd);
      await scanSees(c.pid!);
      return () => stop(c);
    },
  },
  {
    name: "a chat running in it",
    says: /running/,
    list: "waiting",
    make: (w, b) => {
      const c = quietChat(w, b.checkout, { running: true });
      w.chats.push(c);
      return () => void (c.running = false);
    },
  },
  {
    name: "a chat in it idle 9 minutes",
    says: /10 minutes/,
    list: "waiting",
    make: (w, b) => {
      const c = quietChat(w, b.checkout, { lastActiveAt: w.now.t - 9 * MIN });
      w.chats.push(c);
      return () => void (w.now.t += 2 * MIN);
    },
  },
  {
    name: "a chat elsewhere tracking it, running",
    says: /running/,
    list: "waiting",
    make: (w, b) => {
      const c = quietChat(w, w.fx.project, { tracking: [b.checkout], running: true });
      w.chats.push(c);
      return () => void (c.running = false);
    },
  },
  {
    name: "a chat with workers",
    says: /worker/,
    list: "waiting",
    make: (w, b) => {
      const c = quietChat(w, join(b.checkout, "node_modules"), { workers: 1 });
      w.chats.push(c);
      return () => void (c.workers = 0);
    },
  },
  {
    name: "a chat open in a TUI",
    says: /TUI/,
    list: "waiting",
    make: (w, b) => {
      const c = quietChat(w, b.checkout, { tui: true });
      w.chats.push(c);
      return () => void (c.tui = false);
    },
  },
  {
    name: "on macOS, a chat with its sandbox on",
    says: /sandbox/,
    list: "held",
    make: (w, b) => {
      w.platform = "darwin";
      const c = quietChat(w, b.checkout, { sandbox: true });
      w.chats.push(c);
      return () => void (c.sandbox = false);
    },
  },
  ...(["queued", "checking", "conflict", "needs-fix", "request-review", "requested"] as const).map((state): Hold => ({
    name: `a queue entry ${state}`,
    says: new RegExp(state),
    list: "waiting",
    make: (w, b) => {
      w.entries.set(b.branch, { id: "mq_x", state });
      return () => void w.entries.delete(b.branch);
    },
  })),
  {
    name: "a locked worktree",
    says: /Locked/,
    list: "held",
    make: (_w, b) => {
      git(b.checkout, ["worktree", "lock", "--reason", "a person said so", b.checkout]);
      return () => void git(b.checkout, ["worktree", "unlock", b.checkout]);
    },
  },
  {
    name: "a live record under its own .agent naming a process still alive",
    says: /live session/,
    list: "held",
    make: async (w, b) => {
      const c = startIn(w.fx.state);
      const dir = join(b.checkout, ".agent/sessions/live");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "s.json"), JSON.stringify({ pid: c.pid, sessionFile: "x" }));
      return () => stop(c);
    },
  },
  {
    name: "a test copy with an active share link",
    says: /share link/,
    list: "held",
    make: (w, b) => {
      w.copies.set(b.checkout, { id: "copy", shareLink: true, ownRun: false });
      return () => void w.copies.delete(b.checkout);
    },
  },
];

// ---------------------------------------------------------------- the one keep rule

/** Ignore `pattern` by the repository's own exclude file, so no commit changes for it. */
export function excluded(b: { checkout: string }, pattern: string): void {
  const abs = join(git(b.checkout, ["rev-parse", "--path-format=absolute", "--git-common-dir"]), "info/exclude");
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, `${existsSync(abs) ? readFileSync(abs, "utf8") : ""}${pattern}\n`);
}

export function put(dir: string, rel: string, bytes: string | Buffer): void {
  const f = join(dir, rel);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, bytes);
}

// ---------------------------------------------------------------- the first pass's report

export type ReportRow = { path: string; branch?: string; reason?: string; [k: string]: unknown };
export type Groups = Record<string, ReportRow[]>;
export const reportOf = (w: World) => JSON.parse(readFileSync(w.firstPassPath, "utf8")) as { done?: boolean; list: { path: string; branch: string }[]; groups: Groups; repos: Record<string, Groups> };
/** Everywhere a path is placed, in every repository of the report: a count over one repository can't see it placed twice. */
export const placedIn = (w: World, path: string) => {
  const r = reportOf(w);
  const inRepos = Object.entries(r.repos ?? {}).flatMap(([repo, groups]) => Object.entries(groups).flatMap(([group, rows]) => rows.filter((x) => x.path === path).map((x) => ({ repo, group, reason: x.reason }))));
  const inGroups = Object.entries(r.groups).flatMap(([group, rows]) => rows.filter((x) => x.path === path).map(() => group));
  assert.deepEqual([...inGroups].sort(), inRepos.map((x) => x.group).sort(), "the report's two views of it agree");
  return inRepos;
};
