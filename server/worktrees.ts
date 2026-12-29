// The git worktrees a session touches (GET /api/insights/worktrees?paths=…, shared/protocol.ts
// WorktreesInsight): for each requested session, the linked worktree it runs in and the worktrees
// its workers ran in, each compared with its repository's base branch — merged or not, ahead and
// behind, lines added and removed, dirty.
//
// Tree source (a stopgap until sessions record their trees): the session header's cwd when it is a
// LINKED worktree (git-dir differs from git-common-dir), then every distinct worker cwd in the
// session's worker manifests, resolved to its top level, when that is a linked worktree too (a
// main checkout is never a feature tree, whoever ran in it). Deduped by
// top level. A path that no longer exists comes back exists:false; an existing folder that is not
// a git worktree, a remote placeholder or a relative path is not listed.
//
// Read-only, like server/git-summary.ts: `--no-optional-locks` (and GIT_OPTIONAL_LOCKS=0) so
// status never takes index.lock; line counts from plumbing `diff-tree` against the merge-base,
// never porcelain `git diff`; `--no-textconv --no-ext-diff`; `core.fsmonitor=false`. The one git
// that writes objects, `merge-tree --write-tree`, writes them into a throwaway object directory
// (the repository's objects as its alternate), removed afterwards.
//
// Bounds: every git is execFile (no shell) under a 5 s timeout, at most MAX_CONCURRENT at once.
// Cost: validated discovery/HEAD/refs are shared between readers; comparisons and logs use
// immutable OIDs. A comparison also rests on the merge setup (attributes, merge drivers and the
// drivers' code), checked by stat stamps; a setup that can't be pinned down is read every time. Dirty stays independent and is read at most every DIRTY_TTL_MS, or the lifetime
// merge readiness sets for a tree (`dirtyLifetime`); an index or HEAD change ends it at once.
// Git failures become the tree's `error`, never a throw.

import { execFile } from "node:child_process";
import { existsSync, statSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { builtinModules } from "node:module";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, normalize, resolve, sep } from "node:path";
import { NO_ANSWER } from "../pi-config/extensions/worktrees/own-drafts.ts";
import { readWorkerManifests, WORKER_MANIFEST_ENTRY_TYPE } from "../pi-config/extensions/subagents/worker-transcript.ts";
import type { SessionWorktrees, WorktreeStatus, WorktreesInsight } from "../shared/protocol";
import { headerOf } from "./harness/pi/reader";
import { resolveSessionPath } from "./paths";
import { parseTargetCwd } from "./targets";
import { codeLeft, conflictsOf, type LandingRecords, landingRecordsAt, queueTargetAt, trialNoOp } from "./nothing-left";

const GIT_TIMEOUT_MS = 5_000;
const MAX_CONCURRENT = 4;
/** How long a dirty reading stands. */
export const DIRTY_TTL_MS = 10_000;
/** A comparison not asked for in this long is dropped. */
const UNSEEN_MS = 60 * 60 * 1000;
/** Most comparisons (and session readings) kept, oldest-seen dropped first. A tree holds about 8, and
 * a machine with more trees than fit reads them all round and round, so that none is ever reused: past
 * this bound every read of every tree runs its Git again. */
export const MAX_CACHED = 8192;
/** numstat of a very large branch; past this the counts are an error, not a guess. */
const MAX_BUFFER = 16 * 1024 * 1024;

export interface GitResult {
  /** Exit code; null when killed (timeout) or not started. */
  code: number | null;
  stdout: string;
  stderr: string;
}
/** Run git with `args` in `cwd`. Never throws. */
export type GitRunner = (args: readonly string[], opts: { cwd: string; env?: Record<string, string> }) => Promise<GitResult>;

/** Every git starts with these: no optional locks, no fsmonitor daemon. */
const GIT_PREFIX = ["-c", "core.fsmonitor=false", "--no-optional-locks"];

function gitEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" };
  // A server started from inside a git hook would otherwise read that repository instead.
  for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_COMMON_DIR"]) delete env[k];
  return { ...env, ...extra };
}

export const execGit: GitRunner = (args, opts) =>
  new Promise((done) => {
    execFile(
      "git",
      [...GIT_PREFIX, ...args],
      { cwd: opts.cwd, env: gitEnv(opts.env), timeout: GIT_TIMEOUT_MS, killSignal: "SIGKILL", maxBuffer: MAX_BUFFER, encoding: "utf8" },
      (err, stdout, stderr) => {
        if (!err) return done({ code: 0, stdout, stderr });
        const e = err as NodeJS.ErrnoException & { code?: unknown; killed?: boolean };
        const code = typeof e.code === "number" && !e.killed ? e.code : null;
        const why = e.killed ? "git timed out" : typeof e.code === "string" ? `${e.code}: ${e.message}` : "";
        done({ code, stdout: stdout ?? "", stderr: stderr || why });
      },
    );
  });

/** A runner in the shape the worktrees extension's own modules take. */
export const gitRunOf = (git: GitRunner) => (args: string[], cwd: string): Promise<{ code: number; stdout: string }> => git(args, { cwd }).then((r) => ({ code: r.code ?? NO_ANSWER, stdout: r.stdout }));

/** The first line of git's complaint, for `error`. */
/** How many paths `git status --porcelain` lists, and the first three (a rename's new name). */
export function porcelainFiles(stdout: string): { count: number; first: string[] } {
  const paths = stdout
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => {
      const p = l.slice(3);
      const arrow = p.indexOf(" -> ");
      const name = arrow >= 0 ? p.slice(arrow + 4) : p;
      return name.startsWith('"') && name.endsWith('"') ? name.slice(1, -1) : name;
    });
  return { count: paths.length, first: paths.slice(0, 3) };
}

/** Distinct files in `merge-tree --write-tree`'s conflicted-file lines (after the tree's oid). */
export const conflictedFiles = conflictsOf;

function gitError(what: string, r: GitResult): string {
  const line = r.stderr.split("\n").map((s) => s.trim()).find(Boolean);
  return `${what}: ${line ?? (r.code === null ? "git did not finish" : `exit ${r.code}`)}`;
}

/** Candidate folders one session names, from its file (cached by mtime and size). */
interface SessionCandidates { cwd: string | null; workerCwds: string[] }

interface Comparison {
  base: string;
  merged: "ancestor" | "content" | "catch-up" | "no";
  /** merged "no": files the trial merge conflicts on. */
  conflicts?: number;
  ahead?: number;
  behind?: number;
  added?: number;
  removed?: number;
  error?: string;
}

export interface Layout { top: string; linked: boolean; commonDir: string; gitDir: string }

/** A trial merge's inputs besides its OIDs: the configured merge drivers' commands, and the
 * folders (repo-relative, "" the top) whose `.gitattributes` Git may read for it. */
interface MergePin { commands: string[]; dirs: string[] }

/** Tokens one read asks for many times over: while a read runs (`shareTokens`), each is worked out
 * once. Gone at the next Git start or finish and after one turn of the event loop, so a token is
 * never older than that, and the answer of a read that shares them is the one it would give with
 * every token read at that turn's start; a token is only ever compared, so an older one can miss
 * a move for one turn, never certify it. */
let shared: Map<string, unknown> | null = null;
function shareTokens(): void {
  const mine = new Map<string, unknown>();
  shared = mine;
  setImmediate(() => { if (shared === mine) shared = null; });
}
function sharedToken<T>(key: string, read: () => T): T {
  if (!shared) return read();
  if (shared.has(key)) return shared.get(key) as T;
  const value = read();
  shared.set(key, value);
  return value;
}

/** Run `read` with `together` as the pass's shared tokens: every token it makes is kept there, so what the trees of one
 * synchronous pass have in common is read once (§app/idle-git-cache). Its stamps are as old as the pass, and a token is
 * only ever compared, so an older one can miss a move for the rest of the pass, never certify one. */
export function withSharedTokens<T>(together: Map<string, unknown>, read: () => T): T {
  const outer = shared;
  shared = together;
  try {
    return read();
  } finally {
    shared = outer;
  }
}

/** A token kept in the pass's shared map: the one already there, else read and kept. Outside a pass it is read every
 * time, so a read that keeps none behaves as it did. */
export function passToken<T>(key: string, read: () => T): T {
  return sharedToken(key, read);
}

/** Tests: dependency files read from disk, not reused. */
export const dependencyWork = { reads: 0, walks: 0, /** One repository's branch list read (a walk of its refs folders). */ refWalks: 0, /** A file written this recently may be written again within one clock tick, unseen by its stat. */ settledMs: 2_000 };

const CONTENT_KEPT_BYTES = 64 * 1024;
const MAX_CONTENTS = 4096;
/** A small dependency file's bytes while its stat stands: it is hashed into a token often and changes rarely. */
const contents = new Map<string, { stamp: string; content: string }>();
function contentOf(path: string, st: { dev: bigint; ino: bigint; size: bigint; mtimeNs: bigint; ctimeNs: bigint }): string {
  const stamp = `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`;
  const hit = contents.get(path);
  if (hit?.stamp === stamp) return hit.content;
  dependencyWork.reads++;
  const content = readFileSync(path, "latin1"); // a byte per character: any two files that differ still do
  const now = Date.now();
  if (content.length <= CONTENT_KEPT_BYTES && now - Number(st.mtimeNs / 1_000_000n) > dependencyWork.settledMs && now - Number(st.ctimeNs / 1_000_000n) > dependencyWork.settledMs) {
    if (contents.size >= MAX_CONTENTS) contents.clear();
    contents.set(path, { stamp, content });
  } else contents.delete(path);
  return content;
}

/** These are dependency checks, not ref resolution: only Git supplies answers. A full loose-ref
 * inventory also covers symbolic chains and previously absent higher-priority bases. Large or
 * unreadable inventories are deliberately unsupported, and are read by Git instead. */
function dependencies(paths: readonly string[], recursive: readonly string[] = []): string | null {
  return sharedToken(`dependencies:${paths.join("\0")}\n${recursive.join("\0")}`, () => readDependencies(paths, recursive));
}

function readDependencies(paths: readonly string[], recursive: readonly string[]): string | null {
  dependencyWork.walks++;
  // One hash over one string: most of a walk's cost was thousands of small hash updates.
  const parts: string[] = [];
  let files = 0;
  let bytes = 0;
  // A folder's entry that isn't a link is its real path plus its name: no need to resolve it again.
  const visit = (path: string, descend: boolean, real?: string): void => {
    parts.push(path);
    let st;
    try { st = statSync(path, { bigint: true }); } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") { parts.push("absent"); return; }
      throw err;
    }
    const at = real ?? realpathSync(path);
    parts.push(`${at}:${st.dev}:${st.ino}:${st.birthtimeNs}`);
    if (st.isDirectory()) {
      if (descend) for (const e of readdirSync(path, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) visit(join(path, e.name), true, e.isSymbolicLink() ? undefined : join(at, e.name));
    } else {
      parts.push(`${st.mtimeNs}:${st.ctimeNs}`);
      if (++files > 2048 || (bytes += Number(st.size)) > 2 * 1024 * 1024) throw new Error("large Git dependencies");
      const content = contentOf(path, st);
      // Git permits unusual symbolic targets outside the ref inventory. Such chains are not
      // proven by this snapshot, so leave them to Git on every requested read.
      if (descend && content.startsWith("ref: ") && !/^ref: refs\/[^\r\n]+\r?\n?$/.test(content)) throw new Error("unknown symbolic ref dependency");
      parts.push(content);
    }
  };
  try {
    for (const path of paths) visit(path, false);
    for (const path of recursive) visit(path, true);
    return createHash("sha256").update(parts.join("\0"), "latin1").digest("hex");
  } catch { return null; }
}

function globalConfigs(): string[] {
  return [process.env.GIT_CONFIG_GLOBAL ?? join(homedir(), ".gitconfig"),
    join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "git/config"),
    process.env.GIT_CONFIG_SYSTEM ?? "/etc/gitconfig"];
}

function discoveryToken(dir: string): string | null {
  if (process.env.GIT_CONFIG_COUNT || process.env.GIT_CONFIG_PARAMETERS) return null;
  const paths: string[] = globalConfigs();
  try {
    // Every ancestor boundary matters, even when a formerly non-Git folder gains a nested repo.
    for (const start of new Set([resolve(dir), realpathSync(dir)])) {
    for (let p = start;; p = dirname(p)) {
      paths.push(p, join(p, ".git"));
      const marker = join(p, ".git");
      if (existsSync(marker) && statSync(marker).isFile()) {
        const text = readFileSync(marker, "utf8");
        const match = /^gitdir: (.+)\s*$/.exec(text);
        if (!match) return null;
        const gd = resolve(p, match[1]!);
        paths.push(gd, join(gd, "commondir"), join(gd, "config"), join(gd, "config.worktree"));
        if (existsSync(join(gd, "commondir"))) {
          const common = resolve(gd, readFileSync(join(gd, "commondir"), "utf8").trim());
          paths.push(common, join(common, "config"));
        }
      } else if (existsSync(marker)) paths.push(join(marker, "config"));
      if (dirname(p) === p) break;
    }
    }
    for (const path of paths) if ((/config(?:\.worktree)?$/.test(path) || globalConfigs().includes(path)) && existsSync(path) && /\[include(?:if)?\b|\bworktree\s*=/i.test(readFileSync(path, "utf8"))) return null;
    const token = dependencies(paths);
    return token && `${token}:${JSON.stringify(Object.entries(process.env).filter(([k]) => k.startsWith("GIT_")))}`;
  } catch { return null; }
}

function configsOf(layout: Layout): string[] | null {
  try {
    const path = join(layout.gitDir, "config.worktree");
    // Empty files have no effective settings. Their individual change stamps are checked by
    // the context reader, not mixed into the equivalent repository-level reuse token.
    return [join(layout.commonDir, "config"), ...(existsSync(path) && readFileSync(path).length > 0 ? [path] : []), ...globalConfigs()];
  } catch { return null; }
}

/** What commit history means: replacements, grafts, shallow boundaries and the configuration.
 * Reuse of HEAD, refs, logs and ancestry. Merge drivers and attributes don't change history, so
 * they are the merge token's business (§app/idle-git-cache). */
export function historyToken(layout: Layout): string | null {
  return sharedToken(`history:${layout.commonDir}\0${layout.gitDir}`, () => readHistoryToken(layout));
}

function readHistoryToken(layout: Layout): string | null {
  // Custom namespaces/files and injected configuration may name dependencies outside this
  // inventory. Unsupported inputs are delegated to Git, never assigned an indefinite token.
  if (process.env.GIT_REPLACE_REF_BASE || process.env.GIT_SHALLOW_FILE || process.env.GIT_CONFIG_COUNT || process.env.GIT_CONFIG_PARAMETERS) return null;
  const configs = configsOf(layout);
  if (!configs) return null;
  try {
    for (const config of configs) if (existsSync(config) && /\[include(?:if)?\b/i.test(readFileSync(config, "utf8"))) return null;
  } catch { return null; }
  const token = dependencies([layout.commonDir, ...configs, join(layout.commonDir, "shallow"), join(layout.commonDir, "info/grafts"), join(layout.commonDir, "packed-refs")], [join(layout.commonDir, "refs/replace")]);
  return token && `${token}:${JSON.stringify(Object.entries(process.env).filter(([k]) => k.startsWith("GIT_")))}`;
}

const xdgAttributes = () => join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "git/attributes");

/** A file's change stamp, read without its content: inode, size, mtime and ctime (any write moves
 * ctime). "absent" for nothing there, "dir" for a folder. */
function statStamp(path: string): string {
  return sharedToken(`stat:${path}`, () => {
    try {
      const st = statSync(path, { bigint: true });
      return st.isDirectory() ? "dir" : `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}:${st.mode}`;
    } catch { return "absent"; }
  });
}

/** A merge driver's command as the shell would split it: words, single and double quotes. null
 * for anything the shell would expand or treat specially (variables, globs, pipes, escapes...):
 * then what runs can't be named, and nothing is reused. */
export function shellWords(command: string): string[] | null {
  const words: string[] = [];
  let word: string | null = null;
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!;
    if (c === " " || c === "\t") {
      if (word !== null) words.push(word);
      word = null;
    } else if (c === "'" || c === '"') {
      const end = command.indexOf(c, i + 1);
      if (end < 0) return null;
      const inner = command.slice(i + 1, end);
      if (c === '"' && /[$`\\!]/.test(inner)) return null;
      word = (word ?? "") + inner;
      i = end;
    } else if (/[\\$`;|&<>(){}*?[\]~#!\n\r=]/.test(c)) {
      // `=` only matters in a first word (an environment assignment); refusing it everywhere is simpler.
      if (c !== "=" || words.length === 0) return null;
      word = (word ?? "") + c;
    } else word = (word ?? "") + c;
  }
  if (word !== null) words.push(word);
  return words;
}

/** A driver script's static relative imports, re-read only when its stamp moves; null when one
 * can't be pinned to a file (a package, a dynamic import, require). */
const importMemo = new Map<string, { stamp: string; deps: string[] | null }>();
function importsOf(path: string, stamp: string): string[] | null {
  const hit = importMemo.get(path);
  if (hit?.stamp === stamp) return hit.deps;
  let deps: string[] | null = [];
  try {
    const text = readFileSync(path, "utf8");
    const specs: string[] = [];
    for (const m of text.matchAll(/(?:^|[^\w$.])(?:import\s*(?:[\w$*{}\s,]+?\s*from\s*)?|export\s*(?:\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s*from\s*)(["'])([^"'\n]+)\1/g)) specs.push(m[2]!);
    if (/(?:^|[^\w$.])import\s*\(|\brequire\s*\(|\bcreateRequire\b/.test(text)) deps = null;
    for (const spec of specs) {
      if (!deps) break;
      if (spec.startsWith("node:") || builtinModules.includes(spec)) continue;
      if (!/^\.{1,2}\//.test(spec)) { deps = null; break; }
      deps.push(resolve(dirname(path), spec));
    }
  } catch { deps = null; }
  importMemo.set(path, { stamp, deps });
  if (importMemo.size > 4096) importMemo.delete(importMemo.keys().next().value!);
  return deps;
}

/** Stamp a driver's file and, for a script, everything it imports. false: an import can't be pinned. */
function stampFile(path: string, out: Map<string, string>): boolean {
  if (out.has(path)) return true;
  const stamp = statStamp(path);
  out.set(path, stamp);
  if (stamp === "absent" || stamp === "dir" || !/\.[cm]?js$/.test(path)) return true;
  const deps = importsOf(path, stamp);
  if (!deps) return false;
  for (const dep of deps) if (!stampFile(dep, out)) return false;
  return true;
}

/**
 * What the merge drivers a trial merge may run are made of (§app/idle-git-cache): each driver's
 * program as the shell finds it on PATH (Git's exec path first), and every file its words name,
 * resolved from the worktree's top (where Git runs drivers, so a relative path is each worktree's
 * own copy), scripts with their imports. null when a command can't be read that way: no reuse.
 */
export function driverStamp(commands: readonly string[], top: string, execPath: string | null): string | null {
  if (commands.length === 0) return "";
  const out = new Map<string, string>();
  const searched: string[] = [];
  for (const command of commands) {
    const words = shellWords(command);
    if (!words || words.length === 0) return null;
    const [program, ...args] = words as [string, ...string[]];
    if (program.includes("/")) { if (!stampFile(resolve(top, program), out)) return null; }
    else {
      for (const dir of [...(execPath ? [execPath] : []), ...(process.env.PATH ?? "").split(":")]) {
        const candidate = resolve(top, dir || ".", program);
        const stamp = statStamp(candidate);
        searched.push(`${candidate}=${stamp}`);
        if (stamp !== "absent" && stamp !== "dir" && (Number(/:(\d+)$/.exec(stamp)?.[1] ?? 0) & 0o111)) break;
      }
    }
    for (const word of args) if (!word.startsWith("-") && !word.includes("%") && !stampFile(resolve(top, word), out)) return null;
  }
  return JSON.stringify([searched, [...out]]);
}

/** What a trial merge's answer rests on besides its two OIDs: history, attributes (configured and
 * every working-tree `.gitattributes` on the changed paths' folders, which Git reads from the
 * worktree it runs in) and the merge drivers' code. null: unsupported, no reuse. */
function mergeToken(layout: Layout, pin: MergePin, execPath: string | null): { token: string; perTree: boolean } | null {
  return sharedToken(`merge:${layout.top}\0${execPath}\0${JSON.stringify(pin)}`, () => readMergeToken(layout, pin, execPath));
}

function readMergeToken(layout: Layout, pin: MergePin, execPath: string | null): { token: string; perTree: boolean } | null {
  if (process.env.GIT_ATTR_SOURCE || process.env.GIT_ATTR_SYSTEM || process.env.GIT_ATTR_GLOBAL) return null;
  const history = historyToken(layout);
  const configs = configsOf(layout);
  if (!history || !configs) return null;
  try {
    for (const config of configs) if (existsSync(config) && /attributesfile\s*=|\[attr\]/i.test(readFileSync(config, "utf8"))) return null;
  } catch { return null; }
  const attributes = dependencies([join(layout.commonDir, "info/attributes"), xdgAttributes(), "/etc/gitattributes"]);
  const drivers = driverStamp(pin.commands, layout.top, execPath);
  if (!attributes || drivers === null) return null;
  const local = pin.dirs.map((d) => statStamp(join(layout.top, d, ".gitattributes")));
  // A worktree's own files (its attributes, a driver it runs from its own copy) make the answer
  // that worktree's; without them, worktrees of one repository share it.
  const perTree = pin.commands.length > 0 || local.some((s) => s !== "absent");
  return { token: `${history}:${attributes}:${drivers}:${local.join(",")}`, perTree };
}

function refsToken(layout: Layout, head: boolean): string | null {
  return sharedToken(`refs:${layout.commonDir}\0${layout.gitDir}\0${head}`, () => readRefsToken(layout, head));
}

function readRefsToken(layout: Layout, head: boolean): string | null {
  // reftable and included configuration have dependencies we cannot prove complete here.
  try {
    const config = readFileSync(join(layout.commonDir, "config"), "utf8");
    if (/refstorage\s*=\s*reftable|\[include(?:if)?\b/i.test(config)) return null;
    if (head) {
      const value = readFileSync(join(layout.gitDir, "HEAD"), "utf8");
      if (value.startsWith("ref: ") && !/^ref: refs\/[^\r\n]+\r?\n?$/.test(value)) return null;
    }
  } catch { return null; }
  const history = historyToken(layout);
  const localRefs = join(layout.gitDir, "refs");
  let privateRefs: string[] = [];
  try {
    if (layout.gitDir !== layout.commonDir && existsSync(localRefs) && readdirSync(localRefs).length > 0) privateRefs = [localRefs];
  } catch { return null; }
  const named = dependencies([join(layout.commonDir, "packed-refs"), ...(head ? [layout.gitDir, join(layout.gitDir, "HEAD")] : [])]);
  const loose = branchList(layout.commonDir, privateRefs);
  return history && named && loose ? `${history}:${named}:${loose}` : null;
}

/** A repository's branch list, as one walk of its refs folders (and a linked worktree's own): a pass over many trees
 * reads it once, however many of them are that repository's. dependencyWork.refWalks counts the walks taken. */
function branchList(commonDir: string, privateRefs: readonly string[]): string | null {
  return sharedToken(`refs-inventory:${commonDir}\0${privateRefs.join("\0")}`, () => {
    dependencyWork.refWalks++;
    return readDependencies([], [join(commonDir, "refs"), ...privateRefs]);
  });
}

/** What a dirty reading depends on besides its folders: the index, HEAD and the branch HEAD names,
 * so a commit, add, checkout or branch switch ends the reading at once (§chat.worktrees/dirty-freshness). */
function dirtyStamp(layout: Layout): string {
  const stamp = (path: string): string => {
    try {
      const st = statSync(path, { bigint: true });
      return `${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`;
    } catch { return "absent"; }
  };
  let head = "";
  try { head = readFileSync(join(layout.gitDir, "HEAD"), "utf8"); } catch {}
  const ref = /^ref: (refs\/[^\r\n]+)/.exec(head)?.[1];
  const packed = join(layout.commonDir, "packed-refs");
  return [stamp(join(layout.gitDir, "index")), head, ref ? stamp(join(layout.commonDir, ref)) : "", ref ? sharedToken(`dirty-stat:${packed}`, () => stamp(packed)) : ""].join("\0");
}

/** Tests: `.git` files and `commondir` files read from disk (plainLayout), not reused. */
export const layoutWork = { reads: 0 };
const MAX_LAYOUTS = 4096;
/** A linked worktree's layout while its `.git` file's stat stands: Git writes that file (and the `commondir` beside the
    folder it names) when it adds or repairs the worktree, never otherwise. A file written within settledMs isn't kept
    (a second write in one clock tick would keep its stat). */
const layouts = new Map<string, { stamp: string; layout: Layout }>();

/** A worktree folder's Git layout read from its `.git`, without Git. "gone" for a missing folder;
 * null when it can't be named. A linked worktree's costs one stat while its `.git` file stands (§app/idle-git-cache). */
function plainLayout(dir: string): Layout | "gone" | null {
  try {
    const dotGit = join(dir, ".git");
    let st;
    try {
      st = statSync(dotGit, { bigint: true });
    } catch {
      layouts.delete(dir);
      return existsSync(dir) ? null : "gone";
    }
    if (st.isDirectory()) return { top: dir, linked: false, gitDir: dotGit, commonDir: dotGit };
    const stamp = `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`;
    const hit = layouts.get(dir);
    if (hit?.stamp === stamp) return hit.layout;
    layoutWork.reads++;
    const m = /^gitdir: (.+?)\s*$/m.exec(readFileSync(dotGit, "utf8"));
    if (!m) return null;
    const gitDir = resolve(dir, m[1]!);
    const commonDir = existsSync(join(gitDir, "commondir")) ? resolve(gitDir, readFileSync(join(gitDir, "commondir"), "utf8").trim()) : gitDir;
    const layout = { top: dir, linked: gitDir !== commonDir, gitDir, commonDir };
    const now = Date.now();
    if (now - Number(st.mtimeNs / 1_000_000n) > dependencyWork.settledMs && now - Number(st.ctimeNs / 1_000_000n) > dependencyWork.settledMs && layout.linked) {
      if (layouts.size >= MAX_LAYOUTS) layouts.clear();
      layouts.set(dir, { stamp, layout });
    } else layouts.delete(dir);
    return layout;
  } catch {
    return null;
  }
}

/** The branch this repository's merge queue lands on, when one is loaded and it can be a ref. */
function landTarget(commonDir: string): string | null {
  const t = sharedToken(`lands-on:${commonDir}`, () => queueTargetAt(commonDir));
  return t && /^[\w./-]+$/.test(t) && !t.includes("..") ? t : null;
}

/** The queue's target for a linked worktree's top folder, read without Git; null: no queue, or not a linked worktree. */
export function queueTargetOfTree(dir: string): string | null {
  const root = linkedCheckoutOf(dir);
  return root ? queueTargetAt(root) : null;
}

/** The main checkout of a linked worktree's top folder, read from its `.git` without Git (the
 * answer `project-root.ts` gets from `rev-parse`); null for anything else, which that reads. */
export function linkedCheckoutOf(dir: string): string | null {
  const layout = plainLayout(dir);
  if (!layout || layout === "gone" || !layout.linked || basename(layout.commonDir) !== ".git") return null;
  try {
    return statSync(join(layout.commonDir, "HEAD")) && statSync(layout.gitDir) && realpathSync(dirname(layout.commonDir));
  } catch {
    return null;
  }
}

/** A checkout's common git dir (where its branches' reflogs are), read without Git; undefined when it can't be named. */
export function commonDirOfTree(dir: string): string | undefined {
  const layout = plainLayout(dir);
  return layout && layout !== "gone" ? layout.commonDir : undefined;
}

/** A checkout's own git dir (a linked worktree's HEAD and its log are there), read without Git. */
export function gitDirOfTree(dir: string): string | undefined {
  const layout = plainLayout(dir);
  return layout && layout !== "gone" ? layout.gitDir : undefined;
}

/** A worktree's index, HEAD and branch ref as stat stamps, read without Git: any commit, add,
 * checkout or branch switch there changes it (§app/idle-git-cache). "gone" for a missing folder;
 * null when its Git layout can't be named. */
export function worktreeStamp(dir: string, layout = plainLayout(dir)): string | null {
  if (layout === null || layout === "gone") return layout;
  try {
    return `${dir}\0${dirtyStamp(layout)}`;
  } catch {
    return null;
  }
}

/** What a worktree's readiness reads from Git that a commit, checkout, add, branch switch or base
 * move changes, as stat stamps read without Git (no spawn): worktreeStamp (its index, HEAD, branch
 * ref and packed-refs, under the main repo's .git/worktrees/<name>/ for a linked one) plus the
 * base branch's ref (`baseBranch`, and master, main and origin's HEAD target). "gone" for a missing
 * folder; null when its layout can't be named. The session feed's readiness watch compares it
 * every few seconds (§app.decisions/push). `together`: a map the caller keeps for one synchronous pass over many
 * trees, as quietStamp's: the repository's refs they share are read once in it, and are as old as the pass. */
export function gitInputsStamp(dir: string, baseBranch?: string, together?: Map<string, unknown>): string | null {
  if (!together) return readGitInputsStamp(dir, baseBranch);
  return withSharedTokens(together, () => readGitInputsStamp(dir, baseBranch));
}

function readGitInputsStamp(dir: string, baseBranch?: string): string | null {
  const layout = plainLayout(dir);
  const tree = worktreeStamp(dir, layout);
  if (tree === null || tree === "gone" || !layout || layout === "gone") return tree;
  const stat = (path: string): string => sharedToken(`input-stat:${path}`, () => {
    try {
      const st = statSync(path, { bigint: true });
      return `${st.ino}:${st.size}:${st.mtimeNs}`;
    } catch {
      return "absent";
    }
  });
  const refs = new Set(["refs/heads/master", "refs/heads/main", "refs/remotes/origin/HEAD", "packed-refs"]);
  if (baseBranch && /^[\w./-]+$/.test(baseBranch) && !baseBranch.includes("..")) refs.add(`refs/heads/${baseBranch}`);
  const landsOn = landTarget(layout.commonDir);
  if (landsOn) refs.add(`refs/heads/${landsOn}`);
  const origin = sharedToken(`origin-head:${layout.commonDir}`, () => {
    try {
      return /^ref: (refs\/[^\r\n]+)/.exec(readFileSync(join(layout.commonDir, "refs/remotes/origin/HEAD"), "utf8"))?.[1];
    } catch {
      return undefined; // no origin HEAD
    }
  });
  if (origin) refs.add(origin);
  return [tree, ...[...refs].map((r) => `${r}=${stat(join(layout.commonDir, r))}`)].join("\0");
}

/** Every ref of the repository at `dir` (HEAD, its loose refs, packed-refs) as one token read without Git: a branch
 * created, moved or deleted changes it. null when refs can't be proven that way (a reftable, included configuration,
 * an inventory too large, a folder gone or not a checkout): ask Git. `together`: as gitInputsStamp's. */
export function repoRefsToken(dir: string, together?: Map<string, unknown>): string | null {
  if (together) return withSharedTokens(together, () => repoRefsToken(dir));
  const layout = plainLayout(dir);
  if (!layout || layout === "gone") return null;
  return refsToken(layout, true);
}

/** Whether a branch of the repository at `dir` is proven gone, read without Git: no loose ref and no line in a readable
 * packed-refs. Any doubt (a reftable, a folder that isn't a checkout, a name that isn't a plain path, a read that
 * fails) is false: not proven gone. */
export function branchRefGone(dir: string, branch: string): boolean {
  if (!/^[\w./-]+$/.test(branch) || branch.includes("..") || branch.startsWith("/")) return false;
  const layout = plainLayout(dir);
  if (!layout || layout === "gone") return false;
  const ref = `refs/heads/${branch}`;
  try {
    if (existsSync(join(layout.commonDir, "reftable")) || existsSync(join(layout.commonDir, ref))) return false;
    let packed = "";
    try {
      packed = readFileSync(join(layout.commonDir, "packed-refs"), "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") return false;
    }
    return !packed.split("\n").some((l) => l.trimEnd().endsWith(` ${ref}`));
  } catch {
    return false;
  }
}

/** A ref file's change stamp ("absent" for none). */
function refStat(path: string): string {
  try {
    const st = statSync(path, { bigint: true });
    return `${st.ino}:${st.size}:${st.mtimeNs}`;
  } catch {
    return "absent";
  }
}

/** What an answer about refs alone rests on, as stat stamps read without Git: `refs` (paths under the common dir,
 * such as refs/heads/master), packed-refs, and HEAD with the ref it names. Unlike gitInputsStamp it holds no index,
 * which `git status` rewrites with nothing committed. null when the answer can't be pinned that way: a folder gone or
 * unnamed, a reftable repository (no ref file moves), a ref name that isn't a plain path. */
export function gitRefsStamp(dir: string, refs: readonly string[]): string | null {
  const layout = plainLayout(dir);
  if (layout === null || layout === "gone") return null;
  try {
    if (existsSync(join(layout.commonDir, "reftable"))) return null;
    const head = readFileSync(join(layout.gitDir, "HEAD"), "utf8");
    const named = /^ref: (refs\/[^\r\n]+)/.exec(head)?.[1];
    const all = new Set(["packed-refs", ...(named ? [named] : []), ...refs]);
    for (const r of all) if (r.startsWith("/") || r.includes("..")) return null;
    return [head, ...[...all].sort().map((r) => `${r}=${refStat(join(layout.commonDir, r))}`)].join("\0");
  } catch {
    return null;
  }
}

const CONTEXT_MOVED = Symbol("Git configuration context moved");

function contextScope(layout: Layout): string {
  try {
    const config = join(layout.gitDir, "config.worktree");
    const localRefs = join(layout.gitDir, "refs");
    if (existsSync(config) && readFileSync(config).length > 0 || layout.gitDir !== layout.commonDir && existsSync(localRefs) && readdirSync(localRefs).length > 0) return layout.gitDir;
    return layout.commonDir;
  } catch { return layout.gitDir; }
}

interface Observation { token: string; value: unknown; at: number; seenAt: number }

export interface WorktreeDeps {
  run?: GitRunner;
  now?: () => number;
  /** Where merge-tree's scratch object directories go (default: the OS temp dir). */
  scratchDir?: string;
}

export class WorktreeInsights {
  /** Full comparisons computed (cache misses); tests read it. */
  computeCount = 0;
  private readonly run: GitRunner;
  private readonly now: () => number;
  private readonly scratchDir: string | undefined;
  private readonly observations = new Map<string, Observation>();
  private readonly flights = new Map<string, Promise<unknown>>();
  private unverifiedRead = 0;
  private readonly sessions = new Map<string, { mtimeMs: number; size: number; value: SessionCandidates; seenAt: number }>();
  private readonly dirtyLifetimes = new Map<string, { ms: number; seenAt: number }>();
  private mergeTreeOk: Promise<boolean> | null = null;
  /** Git's exec path, which Git puts first on a driver's PATH; read once. */
  private execPath: string | null = null;
  private execPathRead: Promise<void> | null = null;
  /** Per worktree (its real git dir): the merge driver commands its last check found. */
  private readonly driverCommands = new Map<string, { commands: string[]; seenAt: number }>();
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  private sweptAt = 0;
  /** Reads under way that share tokens (`sharingTokens`). */
  private readers = 0;

  constructor(deps: WorktreeDeps = {}) {
    this.run = deps.run ?? execGit;
    this.now = deps.now ?? Date.now;
    this.scratchDir = deps.scratchDir;
  }

  /** A flight is published before work starts, and is separate from bounded settled entries.
   * Changed inputs get a different flight; a read that crossed generations is never installed. */
  private observe<T>(key: string, tokenOf: () => string | null, load: () => Promise<T>, good: (value: T) => boolean, ttl = Infinity, witnessOf?: () => string | null): Promise<T> {
    const token = tokenOf();
    const witness = witnessOf?.();
    const hit = this.observations.get(key);
    if (token !== null && hit?.token === token && this.now() - hit.at < ttl) {
      hit.seenAt = this.now();
      return Promise.resolve(hit.value as T);
    }
    // Unknown dependencies cannot identify a generation; do not blindly join an older read.
    const flightKey = `${key}\n${token ?? `unverified:${++this.unverifiedRead}`}`;
    const active = this.flights.get(flightKey);
    if (active) return (active as Promise<T>).then((value) => {
      if (witnessOf && witnessOf() !== witness) throw CONTEXT_MOVED;
      return value;
    });
    const flight = Promise.resolve().then(load).then((value) => {
      if (witnessOf && witnessOf() !== witness) throw CONTEXT_MOVED;
      if (token !== null && tokenOf() === token && good(value)) {
        this.observations.delete(key);
        this.observations.set(key, { token, value, at: this.now(), seenAt: this.now() });
        this.prune();
      }
      return value;
    }).finally(() => { this.flights.delete(flightKey); });
    this.flights.set(flightKey, flight);
    return flight;
  }

  private async contextRead<T>(layout: Layout, key: string, tokenOf: () => string | null, load: () => Promise<T>, good: (value: T) => boolean, attempt = 0): Promise<T> {
    try {
      return await this.observe(`${key}:context:${contextScope(layout)}`, tokenOf, load, good, Infinity, () => dependencies([join(layout.gitDir, "config.worktree")]));
    } catch (err) {
      if (err !== CONTEXT_MOVED) throw err;
      // All joined readers retry in their own current context. Constant configuration churn
      // gets a requested, uncached Git answer rather than an unbounded retry or stale install.
      return attempt < 2 ? this.contextRead(layout, key, tokenOf, load, good, attempt + 1) : load();
    }
  }

  private observedGit(layout: Layout, args: readonly string[], tokenOf: () => string | null): Promise<GitResult> {
    return this.contextRead(layout, `git:${layout.commonDir}:${JSON.stringify(args)}`, tokenOf, () => this.git(layout.top, args), (r) => r.code === 0);
  }

  /** Whether a merge is on origin/target, sharing validated refs and immutable ancestry. */
  async pushed(cwd: string, target: string, sha: string): Promise<boolean | undefined> {
    const layout = await this.layout(cwd);
    if (!layout || layout === "gone") return undefined;
    const ref = await this.observedGit(layout, ["rev-parse", "--verify", "-q", `refs/remotes/origin/${target}`], () => refsToken(layout, false));
    if (ref.code !== 0) return undefined;
    const r = await this.contextRead(layout, `pushed:${layout.commonDir}:${sha}:${ref.stdout.trim()}`,  () => historyToken(layout), () => this.git(layout.top, ["merge-base", "--is-ancestor", sha, ref.stdout.trim()]), (r) => r.code === 0 || r.code === 1);
    return r.code === 0 ? true : r.code === 1 ? false : undefined;
  }

  /** git, at most MAX_CONCURRENT at once. */
  private async git(cwd: string, args: readonly string[], env?: Record<string, string>): Promise<GitResult> {
    if (this.running >= MAX_CONCURRENT) await new Promise<void>((go) => this.waiting.push(go));
    else this.running++;
    shared = null;
    try {
      return await this.run(args, { cwd, env });
    } catch (err) {
      return { code: null, stdout: "", stderr: (err as Error).message || "git failed" };
    } finally {
      if (this.readers > 0) shareTokens();
      else shared = null;
      const next = this.waiting.shift();
      if (next) next(); // transfer this occupied slot, rather than allowing another caller to steal it
      else this.running--;
    }
  }

  /** One read that asks for the same tokens many times: see `shared`. */
  private async sharingTokens<T>(read: () => Promise<T>): Promise<T> {
    this.readers++;
    shareTokens();
    try {
      return await read();
    } finally {
      if (--this.readers === 0) shared = null;
    }
  }

  /** `merge-tree --write-tree` arrived in git 2.38; older gits skip content detection. */
  private supportsMergeTree(): Promise<boolean> {
    this.mergeTreeOk ??= this.git(tmpdir(), ["version"]).then((r) => {
      const m = /(\d+)\.(\d+)/.exec(r.stdout);
      return !!m && (Number(m[1]) > 2 || (Number(m[1]) === 2 && Number(m[2]) >= 38));
    });
    return this.mergeTreeOk;
  }

  async get(sessionPaths: readonly string[]): Promise<WorktreesInsight> {
    const unique = [...new Set(sessionPaths)];
    const sessions = await Promise.all(unique.map((p) => this.forSession(p)));
    this.prune();
    return { sessions, generatedAt: this.now() };
  }

  /**
   * One linked worktree's reading by folder, for merge readiness (server/merge-readiness.ts): the
   * same comparison and caches as `get`, plus its HEAD and, while it is unmerged and ahead, the
   * subjects of its commits past the base (newest first, at most 50). null when the folder is gone
   * or is not a linked worktree.
   */
  treeStatus(dir: string): Promise<(WorktreeStatus & { head?: string; headAt?: number; subjects?: string[] }) | null> {
    return this.sharingTokens(() => this.readTreeStatus(dir));
  }

  private async readTreeStatus(dir: string): Promise<(WorktreeStatus & { head?: string; headAt?: number; subjects?: string[] }) | null> {
    const layout = await this.layout(dir);
    if (!layout || layout === "gone" || !layout.linked) return null;
    const metadata = await this.metadata(layout);
    const st = await this.status({ path: layout.top, source: "session", exists: true }, layout, metadata, this.dirtyLifetimes.get(resolve(dir))?.ms);
    this.prune();
    // HEAD and its committer time (ms) in one call: the time says whether a check ran after the newest commit.
    const head = metadata.head ? await this.observedGit(layout, ["log", "-1", "--format=%H %ct", metadata.head.oid], () => historyToken(layout)) : { code: 1, stdout: "", stderr: "" };
    const [sha, ct] = head.code === 0 ? head.stdout.trim().split(" ") : [];
    const at = Number(ct) * 1000;
    const out: WorktreeStatus & { head?: string; headAt?: number; subjects?: string[] } = { ...st, ...(sha ? { head: sha } : {}), ...(sha && at > 0 ? { headAt: at } : {}) };
    if (st.base && st.merged === "no" && (st.ahead ?? 0) > 0) {
      const base = metadata.refs.code === 0 ? pickBase(metadata.refs.stdout, landTarget(layout.commonDir)) : null;
      if (!base || !metadata.head) return out;
      const log = await this.observedGit(layout, ["log", "--format=%s", "-n", "50", `${base.oid}..${metadata.head.oid}`], () => historyToken(layout));
      if (log.code === 0) out.subjects = log.stdout.split("\n").filter(Boolean);
    }
    return out;
  }

  private async forSession(raw: string): Promise<SessionWorktrees> {
    const path = resolveSessionPath(raw);
    if (!path) return { sessionPath: raw, trees: [] };
    const found = await this.candidates(path);
    if (!found) return { sessionPath: raw, trees: [] };
    return { sessionPath: raw, trees: await this.treesOf(found) };
  }

  /** The session's header cwd and its workers' cwds, re-read only when the file changed. */
  private async candidates(path: string): Promise<SessionCandidates | null> {
    let st;
    try {
      st = await stat(path);
    } catch {
      return null;
    }
    const hit = this.sessions.get(path);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) {
      hit.seenAt = this.now();
      return hit.value;
    }
    let text: string;
    try {
      text = await readFile(path, "utf8");
    } catch {
      return null;
    }
    const value = candidatesOf(text);
    this.sessions.delete(path);
    this.sessions.set(path, { mtimeMs: st.mtimeMs, size: st.size, value, seenAt: this.now() });
    return value;
  }

  private async treesOf(found: SessionCandidates): Promise<WorktreeStatus[]> {
    const wanted: { dir: string; source: "session" | "worker" }[] = [];
    const seenDirs = new Set<string>();
    for (const [dir, source] of [[found.cwd, "session"] as const, ...found.workerCwds.map((d) => [d, "worker"] as const)]) {
      if (!dir || !isAbsolute(dir) || parseTargetCwd(dir)) continue;
      const n = normalize(dir).replace(/\/+$/, "") || "/";
      if (seenDirs.has(`${source}\n${n}`)) continue;
      seenDirs.add(`${source}\n${n}`);
      wanted.push({ dir: n, source });
    }
    // Resolve every folder to its worktree first (in parallel), then keep order and dedupe.
    const resolved = await Promise.all(wanted.map(async (w) => ({ ...w, layout: await this.layout(w.dir) })));
    const out: { status: WorktreeStatus; layout?: Layout }[] = [];
    const listed = new Set<string>();
    const gone: string[] = [];
    for (const r of resolved) {
      if (r.layout === "gone") {
        // A deleted folder can't be resolved to a top level: list it once, and not its subfolders.
        if (listed.has(r.dir) || gone.some((g) => r.dir.startsWith(g + sep))) continue;
        listed.add(r.dir);
        gone.push(r.dir);
        out.push({ status: { path: r.dir, source: r.source, exists: false } });
        continue;
      }
      if (!r.layout) continue; // exists, not a git worktree
      if (!r.layout.linked) continue; // the main checkout isn't a feature tree, whoever ran in it
      if (listed.has(r.layout.top)) continue;
      listed.add(r.layout.top);
      out.push({ status: { path: r.layout.top, source: r.source, exists: true }, layout: r.layout });
    }
    return Promise.all(out.map(async (t) => (t.layout ? this.status(t.status, t.layout) : t.status)));
  }

  /** The worktree a folder is in, "gone" when the folder doesn't exist, null when it isn't in one. */
  private async layout(dir: string): Promise<Layout | "gone" | null> {
    try {
      if (!statSync(dir).isDirectory()) return null;
    } catch {
      return existsSync(dir) ? null : "gone";
    }
    return this.observe(`layout:${resolve(dir)}`, () => discoveryToken(dir), () => this.readLayout(dir), (v) => v !== null);
  }

  private async readLayout(dir: string): Promise<Layout | null> {
    const r = await this.git(dir, ["rev-parse", "--show-toplevel", "--git-dir", "--git-common-dir"]);
    if (r.code !== 0) return null;
    const [top, gitDir, commonDir] = r.stdout.split("\n");
    if (!top || !gitDir || !commonDir) return null; // a bare repository or a .git dir: no work tree
    try {
      const absGit = realpathSync(resolve(dir, gitDir));
      const absCommon = realpathSync(resolve(dir, commonDir));
      return { top, linked: absGit !== absCommon, commonDir: absCommon, gitDir: absGit };
    } catch { return null; }
  }

  private async metadata(layout: Layout) {
    const landsOn = landTarget(layout.commonDir);
    const [head, refs] = await Promise.all([
      this.contextRead(layout, `head:${layout.gitDir}`,  () => refsToken(layout, true), async () => {
        const oid = await this.git(layout.top, ["rev-parse", "--verify", "-q", "HEAD"]);
        if (oid.code !== 0) return null;
        const ref = await this.git(layout.top, ["symbolic-ref", "-q", "HEAD"]);
        return { oid: oid.stdout.trim(), ref: ref.stdout.trim(), valid: ref.code === 0 || ref.code === 1 };
      }, (v) => v !== null && v.valid),
      this.observedGit(layout, ["for-each-ref", "--format=%(refname)%00%(objectname)%00%(symref)", "refs/heads/master", "refs/heads/main", "refs/remotes/origin/HEAD", ...(landsOn ? [`refs/heads/${landsOn}`] : [])], () => refsToken(layout, false)),
    ]);
    return { head, refs };
  }

  private async status(tree: WorktreeStatus, layout: Layout, metadata?: Awaited<ReturnType<WorktreeInsights["metadata"]>>, dirtyTtl?: number): Promise<WorktreeStatus> {
    const cwd = layout.top;
    const [{ head, refs }, dirty] = await Promise.all([metadata ?? this.metadata(layout), this.dirtyOf(cwd, layout, dirtyTtl)]);
    const out: WorktreeStatus = { ...tree };
    const errors: string[] = [];
    if (dirty.dirty !== null) out.dirty = dirty.dirty;
    if (dirty.dirty && dirty.files) Object.assign(out, { dirtyCount: dirty.files.count, dirtyFiles: dirty.files.first });
    if (dirty.error) errors.push(dirty.error);
    if (head?.ref.startsWith("refs/heads/")) out.branch = head.ref.slice("refs/heads/".length);
    const base = refs.code === 0 ? pickBase(refs.stdout, landTarget(layout.commonDir)) : null;
    if (refs.code !== 0) errors.push(gitError("reading the base branch", refs));
    if (!head) errors.push("no commits on HEAD");
    else if (base) {
      const pin = await this.mergePin(layout, base.oid, head.oid);
      const tokenOf = () => (pin ? mergeToken(layout, pin, this.execPath)?.token ?? null : null);
      const scope = pin && mergeToken(layout, pin, this.execPath)?.perTree ? `tree:${layout.top}` : layout.commonDir;
      // Which landings the answer rests on (§chat.worktrees/nothing-left): a new one reads the branch again.
      const landings = landingRecordsAt(layout.commonDir, out.branch);
      const landed = landings.pins.length || landings.landed.includes(head.oid) ? `:${landings.pins.join(",")}:${landings.landed.includes(head.oid) ? 1 : 0}` : "";
      const value = await this.contextRead(layout, `compare:${scope}:${head.oid}:${base.oid}:${base.name}${landed}`, tokenOf, () => this.compare(cwd, layout, base, head.oid, landings), (v) => !v.error);
      const { error, ...fields } = value;
      Object.assign(out, fields);
      if (error) errors.push(error);
    }
    if (errors.length > 0) out.error = errors.join("; ");
    return out;
  }

  /** The merge drivers configured for this worktree and the folders whose attributes a trial merge
   * of `base` and `head` may read (§app/idle-git-cache). Both are reused like any Git fact: the
   * configuration while its files stay put, the folders for good per pair of OIDs. null: the
   * comparison is read by Git every time, as before. */
  private async mergePin(layout: Layout, base: string, head: string): Promise<MergePin | null> {
    const key = (() => { try { return realpathSync(layout.gitDir); } catch { return layout.gitDir; } })();
    if (historyToken(layout) === null) {
      this.driverCommands.delete(key);
      return null;
    }
    this.execPathRead ??= this.git(tmpdir(), ["--exec-path"]).then((r) => { this.execPath = r.code === 0 ? r.stdout.trim() || null : null; });
    await this.execPathRead;
    const config = await this.contextRead(layout, `drivers:${layout.commonDir}`, () => historyToken(layout),
      () => this.git(layout.top, ["config", "-z", "--get-regexp", "^merge\\..*\\.driver$"]), (r) => r.code === 0 || (r.code === 1 && r.stdout === ""));
    if (config.code !== 0 && config.code !== 1) return null;
    const commands = config.code === 0 ? config.stdout.split("\0").filter(Boolean).map((e) => (e.includes("\n") ? e.slice(e.indexOf("\n") + 1) : "")) : [];
    this.driverCommands.set(key, { commands, seenAt: this.now() });
    const dirs = await this.contextRead(layout, `attrdirs:${layout.commonDir}:${base}:${head}`, () => historyToken(layout), async () => {
      // Every path the head changed since each merge base (with several, the paths the bases
      // differ on are among them), and every path the two tips differ on (a rename's both names):
      // what a merge, its renames and numstat look attributes up for.
      const bases = await this.git(layout.top, ["merge-base", "--all", base, head]);
      if (bases.code !== 0 && !(bases.code === 1 && bases.stdout.trim() === "")) return null;
      const ranges = [...bases.stdout.split("\n").filter(Boolean).map((mb) => [mb, head]), [base, head]];
      const names = await Promise.all(ranges.map((range) => this.git(layout.top, ["diff-tree", "-r", "-z", "--name-only", "--no-renames", ...range])));
      if (names.some((r) => r.code !== 0)) return null;
      const out = new Set<string>([""]);
      for (const r of names) for (const path of r.stdout.split("\0")) {
        if (!path) continue;
        const parts = path.split("/");
        for (let i = 1; i < parts.length; i++) out.add(parts.slice(0, i).join("/"));
      }
      return [...out].sort();
    }, (v) => v !== null);
    return dirs ? { commands, dirs } : null;
  }

  /**
   * Everything a readiness check of this worktree rests on that can move without a session moving,
   * as stat stamps read without Git (§app/idle-git-cache, idle sessions): its index, HEAD and branch
   * ref; its branch's reflog (which expires with no ref moving); the base branch's refs; the configuration and attribute files; and the code of the merge
   * drivers its last check found. "gone" for a missing folder. null when it can't be named: the
   * folder isn't a worktree, its refs are in a reftable, or no check has read its drivers yet.
   * An uncommitted edit leaves it as it is (the dirty reading's business). `together` is a map a
   * caller keeps for one synchronous pass over many trees: what they have in common (the repository's
   * refs and setup, the driver's program) is stat'ed once in it. Its stamps are as old as the pass.
   */
  quietStamp(dir: string, together?: Map<string, unknown>): string | null {
    if (!together) return this.readQuietStamp(dir);
    return withSharedTokens(together, () => this.readQuietStamp(dir));
  }

  private readQuietStamp(dir: string): string | null {
    const layout = plainLayout(dir);
    const tree = worktreeStamp(dir, layout);
    if (tree === null || tree === "gone" || !layout || layout === "gone") return tree === "gone" ? "gone" : null;
    try {
      const known = this.driverCommands.get(realpathSync(layout.gitDir));
      if (!known || sharedToken(`reftable:${layout.commonDir}`, () => existsSync(join(layout.commonDir, "reftable")))) return null;
      const landsOn = landTarget(layout.commonDir);
      const refs = ["refs/heads/master", "refs/heads/main", "refs/remotes/origin/HEAD", "packed-refs", ...(landsOn ? [`refs/heads/${landsOn}`] : [])].map((p) => join(layout.commonDir, p));
      const origin = sharedToken(`origin-head-quiet:${layout.commonDir}`, () => /^ref: (refs\/[^\r\n]+)/.exec(existsSync(refs[2]!) ? readFileSync(refs[2]!, "utf8") : "")?.[1]);
      if (origin) refs.push(join(layout.commonDir, origin));
      const setup = [join(layout.commonDir, "config"), join(layout.gitDir, "config.worktree"), ...globalConfigs(), join(layout.commonDir, "info/attributes"), join(layout.commonDir, "info/grafts"), join(layout.commonDir, "shallow"), join(layout.commonDir, "refs/replace"), xdgAttributes(), "/etc/gitattributes"];
      const drivers = driverStamp(known.commands, layout.top, this.execPath);
      if (drivers === null) return null;
      const branch = /^ref: (refs\/heads\/[^\r\n]+)/.exec(readFileSync(join(layout.gitDir, "HEAD"), "utf8"))?.[1];
      const reflog = branch ? refStat(join(layout.commonDir, "logs", branch)) : "";
      return [tree, reflog, origin ?? "", ...refs.map(statStamp), ...setup.map(statStamp), drivers].join("\0");
    } catch { return null; }
  }

  private dirtyOf(cwd: string, layout: Layout, ttl = DIRTY_TTL_MS): Promise<{ dirty: boolean | null; files?: { count: number; first: string[] }; error?: string }> {
    return this.observe(`dirty:${layout.gitDir}`, () => {
      const folders = dependencies([cwd, layout.gitDir, layout.commonDir]);
      return folders && `${folders}:${dirtyStamp(layout)}`;
    }, async () => {
      const r = await this.git(cwd, ["status", "--porcelain"]);
      return r.code === 0 ? { dirty: r.stdout.trim() !== "", files: porcelainFiles(r.stdout) } : { dirty: null, error: gitError("git status", r) };
    }, (v) => v.dirty !== null, ttl);
  }

  /** Merge readiness's lifetime for a tree's next dirty readings (§chat.worktrees/dirty-freshness):
      `treeStatus` reuses a reading this young; 0 reads now. Unset, DIRTY_TTL_MS. */
  dirtyLifetime(dir: string, ms: number): void {
    this.dirtyLifetimes.set(resolve(dir), { ms, seenAt: this.now() });
  }

  /** A worktree Sova's cleanup removed (§chat.worktrees/cleanup): its folder's layout, HEAD and
      dirty readings and its dirty lifetime go now, like an index or HEAD change. */
  forget(dir: string): void {
    const key = `layout:${resolve(dir)}`;
    const layout = this.observations.get(key)?.value as Layout | null | undefined;
    this.observations.delete(key);
    this.dirtyLifetimes.delete(resolve(dir));
    if (!layout) return;
    try { this.driverCommands.delete(realpathSync(layout.gitDir)); } catch { this.driverCommands.delete(layout.gitDir); }
    for (const k of [...this.observations.keys()]) if (k === `dirty:${layout.gitDir}` || k.startsWith(`head:${layout.gitDir}:`)) this.observations.delete(k);
  }

  private async compare(cwd: string, layout: Layout, base: { name: string; oid: string }, head: string, landings: LandingRecords): Promise<Comparison> {
    this.computeCount++;
    const out: Comparison = { base: base.name, merged: "no" };
    const errors: string[] = [];
    // The one answer (nothing-left.ts); the agents' board reads a landed pin or merges past one as "catch-up" too.
    const git: GitRunner = (args, opts) => this.git(opts.cwd, args, opts.env);
    const trial = (await this.supportsMergeTree()) ? () => trialNoOp(git, { top: layout.top, gitDir: layout.gitDir, commonDir: layout.commonDir, target: base.oid, head, ...(this.scratchDir ? { scratchParent: this.scratchDir } : {}) }) : undefined;
    const code = await codeLeft({ git, cwd, head, target: base, landings, trial });
    if (code.kind === "ancestor" || code.kind === "content") out.merged = code.kind;
    else if (!code.left) out.merged = "catch-up";
    else if (code.error) errors.push(code.error);
    else if (code.conflicts !== undefined) out.conflicts = code.conflicts;
    const [counts, mb] = await Promise.all([
      this.git(cwd, ["rev-list", "--left-right", "--count", `${base.oid}...${head}`]),
      this.git(cwd, ["merge-base", base.oid, head]),
    ]);
    if (counts.code === 0) {
      const [behind, ahead] = counts.stdout.trim().split(/\s+/).map(Number);
      if (Number.isFinite(behind) && Number.isFinite(ahead)) Object.assign(out, { ahead, behind });
    } else errors.push(gitError("rev-list --count", counts));
    if (mb.code === 0) {
      const d = await this.git(cwd, ["diff-tree", "-r", "-M", "--numstat", "--no-textconv", "--no-ext-diff", mb.stdout.trim(), head]);
      if (d.code === 0) Object.assign(out, sumNumstat(d.stdout));
      else errors.push(gitError("diff-tree --numstat", d));
    } else errors.push(mb.code === 1 ? "no common history with the base" : gitError("merge-base", mb));
    if (errors.length > 0) out.error = errors.join("; ");
    return out;
  }

  /** Drop what hasn't been asked for in an hour, then the oldest past MAX_CACHED. */
  private prune(): void {
    const now = this.now();
    const cutoff = now - UNSEEN_MS;
    // The hour's edge needs no finer than a minute, and a look through every entry runs after every read.
    const sweep = now - this.sweptAt >= 60_000;
    if (sweep) this.sweptAt = now;
    for (const m of [this.sessions, this.observations, this.dirtyLifetimes, this.driverCommands] as Map<string, { seenAt: number }>[]) {
      if (sweep) for (const [k, v] of m) if (v.seenAt < cutoff) m.delete(k);
      while (m.size > MAX_CACHED) {
        const oldest = [...m].reduce<[string, { seenAt: number }] | undefined>((a, b) => !a || b[1].seenAt < a[1].seenAt ? b : a, undefined)?.[0];
        if (oldest === undefined) break;
        m.delete(oldest);
      }
    }

  }
}

/** The branch the project's queue lands on (`landsOn`), else master, else main, else origin/HEAD's target, from
    for-each-ref's `refname\0oid\0symref` lines. */
export function pickBase(stdout: string, landsOn?: string | null): { name: string; oid: string } | null {
  const refs = new Map<string, { oid: string; symref: string }>();
  for (const line of stdout.split("\n")) {
    const [ref, oid, symref] = line.split("\0");
    if (ref && oid) refs.set(ref, { oid, symref: symref ?? "" });
  }
  for (const name of [...(landsOn ? [landsOn] : []), "master", "main"]) {
    const r = refs.get(`refs/heads/${name}`);
    if (r) return { name, oid: r.oid };
  }
  const origin = refs.get("refs/remotes/origin/HEAD");
  if (origin?.symref.startsWith("refs/remotes/")) return { name: origin.symref.slice("refs/remotes/".length), oid: origin.oid };
  return null;
}

/** Sum numstat's first two columns; a binary file ("-") counts 0. */
export function sumNumstat(stdout: string): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const line of stdout.split("\n")) {
    const [a, r] = line.split("\t");
    if (a === undefined || r === undefined) continue;
    if (/^\d+$/.test(a)) added += Number(a);
    if (/^\d+$/.test(r)) removed += Number(r);
  }
  return { added, removed };
}

/** The header's cwd and the worker cwds, in manifest order. Only the header and worker-record
    lines are parsed: a long session is mostly messages this never needs. */
export function candidatesOf(text: string): SessionCandidates {
  let cwd: string | null = null;
  const records: unknown[] = [];
  let first = true;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const isHeader = first;
    first = false;
    if (!isHeader && !line.includes(WORKER_MANIFEST_ENTRY_TYPE)) continue;
    let v: unknown;
    try {
      v = JSON.parse(line);
    } catch {
      continue;
    }
    const header = isHeader ? headerOf(v) : null;
    if (header) {
      if (typeof header.cwd === "string" && header.cwd !== "") cwd = header.cwd;
      continue;
    }
    records.push(v);
  }
  const workerCwds: string[] = [];
  try {
    for (const m of readWorkerManifests(records).manifests.values()) {
      const c = m.spec?.cwd;
      if (c && !workerCwds.includes(c)) workerCwds.push(c);
    }
  } catch {
    // an unreadable record set: the session's own cwd still stands
  }
  return { cwd, workerCwds };
}

/** The server's one instance. */
export const worktreeInsights = new WorktreeInsights();
