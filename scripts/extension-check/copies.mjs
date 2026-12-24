// The throwaway folder a check works in, and everything it starts: programs get a home, an agent folder, a temporary
// folder and nothing of yours, and are stopped and gone at the end, an interrupted one included.
import { execFileSync, spawn } from "node:child_process";
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { inheritedEnv } from "../../server/project-services/env-allow.ts";

const OUTPUT_MAX = 64 * 1024;
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
/** What `promise` gives, or null once `ms` have passed. No timer is left waiting. */
export async function within(promise, ms) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((done) => (timer = setTimeout(done, ms, null)))]);
  } finally {
    clearTimeout(timer);
  }
}

let root = null;
/** The programs running now, each the leader of a process group of its own. */
const running = new Set();
/** Those groups, until what is left in them was looked for. */
const groups = new Set();

/** The check's own folder, made on first use. It is in every started process's environment, which is how one is known. */
export function workFolder() {
  if (root) return root;
  root = realpathSync(mkdtempSync(join(tmpdir(), "sova-extension-check-")));
  for (const d of ["home/.pi/agent", "tmp", "run", "copies"]) mkdirSync(join(root, d), { recursive: true, mode: 0o700 });
  return root;
}

/** PATH without mise's shims, which refuse to run in a throwaway home: the tools they point at instead. */
function pathOf() {
  const dirs = (process.env.PATH ?? "").split(delimiter);
  const at = dirs.findIndex((d) => /[/\\]mise[/\\]shims\/?$/.test(d));
  if (at < 0) return dirs.join(delimiter);
  let real = [];
  try {
    real = execFileSync("mise", ["bin-paths"], { cwd: homedir(), encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter(Boolean);
  } catch {
    // no mise here: the shims go all the same
  }
  return [...dirs.slice(0, at), ...real, ...dirs.slice(at).filter((d) => !/[/\\]mise[/\\]shims\/?$/.test(d))].join(delimiter);
}

/** The small environment Sova gives a program, every folder in it a throwaway one. */
export function throwawayEnv(more = {}) {
  const r = workFolder();
  const home = join(r, "home");
  return {
    ...inheritedEnv(process.env),
    PATH: pathOf(),
    HOME: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_DATA_HOME: join(home, ".local/share"),
    XDG_STATE_HOME: join(home, ".local/state"),
    XDG_CACHE_HOME: join(home, ".cache"),
    XDG_RUNTIME_DIR: join(r, "run"),
    TMPDIR: join(r, "tmp"),
    PI_CODING_AGENT_DIR: join(home, ".pi/agent"),
    GIT_CEILING_DIRECTORIES: r,
    ...more,
  };
}

/** Never copied: history and other checkouts are no part of an extension. Of a project's, only its own are left out. */
const NOT_COPIED = new Set([".git", ".worktrees", ".agent"]);
/** A package manager's notes to itself and caches: nothing at work reads them, and they name where they were made. */
const PACKAGE_NOTES = /(^|\/)node_modules\/(\.modules\.yaml|\.pnpm-workspace-state[^/]*|\.cache|\.vite|\.vite-temp)$/;
export const quoted = (s) => s.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
/** What changes when a file does. */
const sigOf = (st) => `${st.size}:${st.mtimeMs}:${st.ctimeMs}`;

/**
 * All that a copy of the extension, or of a `project`, holds, by its path from `folder`: `{rel, kind, size?, sig?, to?}`. A
 * copy is made from this list and from nothing else, but for a project's history (`copyProject`). A socket or a pipe can't
 * be copied and is no one's work. `closed`: a folder that can't be listed. `whole` is false past `most` of them.
 */
export function copied(folder, most = Infinity, project = false) {
  const entries = [];
  const stays = project ? (_, child) => child === ".git" || child === ".worktrees" : (name) => NOT_COPIED.has(name);
  const walk = (rel) => {
    for (const name of readdirSync(join(folder, rel)).sort()) {
      const child = rel ? `${rel}/${name}` : name;
      if (stays(name, child) || PACKAGE_NOTES.test(child)) continue;
      if (entries.length >= most) return false;
      const st = lstatSync(join(folder, child));
      if (st.isSymbolicLink()) entries.push({ rel: child, kind: "link", to: readlinkSync(join(folder, child)) });
      else if (st.isFile()) entries.push({ rel: child, kind: "file", size: st.size, sig: sigOf(st) });
      else if (st.isDirectory()) {
        const at = entries.push({ rel: child, kind: "folder" }) - 1;
        try {
          if (!walk(child)) return false;
        } catch (err) {
          if (err.code !== "EACCES" && err.code !== "EPERM") throw err;
          entries[at].kind = "closed";
        }
      }
    }
    return true;
  };
  return { whole: walk(""), entries };
}

/**
 * The text of a package manager's starter in `node_modules/.bin` as its copy at `to` has it; null for any other file. Some
 * write the full path they were installed at in it, and the folders above: installed in the copy, it would name the copy.
 */
export function shimAt(folder, { rel, size }, names, to) {
  if (!/(^|\/)node_modules\/(.*\/)?\.bin\/[^/]+$/.test(rel) || size > 64 * 1024) return null;
  const text = readFileSync(join(folder, rel), "latin1");
  if (!text.startsWith("#!/bin/sh")) return null;
  const bytes = (p) => Buffer.from(p).toString("latin1");
  const moved = names.reduce((t, n) => t.replace(new RegExp(`${quoted(bytes(n))}(?=[/:"'\\s]|$)`, "g"), () => bytes(to)), text);
  return moved.replace(/(NODE_PATH=")([^"\n]*)"/g, (_, key, list) => `${key}${list.split(":").filter((p) => !p.startsWith("/") || p.startsWith(`${bytes(to)}/`)).join(":")}"`);
}

/** The folder at `name` in the work folder: what `mayStart` looked through, as it was then, and nothing else. */
export function copyExtension({ folder, names, entries }, name) {
  const to = join(workFolder(), "copies", name);
  mkdirSync(to, { recursive: true });
  for (const e of entries) {
    const [from, at] = [join(folder, e.rel), join(to, e.rel)];
    if (e.kind === "folder") mkdirSync(at);
    else if (e.kind === "link") symlinkSync(e.to, at);
    else {
      const st = lstatSync(from, { throwIfNoEntry: false });
      const shim = st && shimAt(folder, e, names, to);
      if (shim) writeFileSync(at, shim, { encoding: "latin1", mode: st.mode });
      else if (st) copyFileSync(from, at, constants.COPYFILE_FICLONE);
      const now = lstatSync(from, { throwIfNoEntry: false });
      if (!now?.isFile() || sigOf(now) !== e.sig) throw new Error(`${e.rel} changed while it was checked. Stop what writes there, or check a copy of the folder.`);
      utimesSync(at, now.atime, now.mtime);
    }
  }
  return to;
}

/** Whether a link leads out of `folder`, or names it by its full path: from a copy, both reach the real files. */
export function reachesOut(folder, rel) {
  const path = join(folder, rel);
  const to = readlinkSync(path);
  const inside = (p) => p === folder || p.startsWith(folder + sep);
  if (isAbsolute(to) || !inside(resolve(dirname(path), to))) return true;
  try {
    return !inside(realpathSync(path));
  } catch {
    return false; // to nothing yet, inside
  }
}

/**
 * A project's folder at `name`: its files as they stand, and its history without what a running program may have left in
 * it. A worktree's history is elsewhere, so its commits are copied from there. The copy knows no way back to the project:
 * none of its settings and hooks come along, and its history is whole there, shared with no other repository.
 */
export function copyProject(looked, name) {
  const from = looked.folder;
  const to = copyExtension(looked, name);
  if (!existsSync(join(from, ".git"))) return to;
  const env = throwawayEnv();
  const git = (...args) => execFileSync("git", args, { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 16 * 1024 * 1024 }).trim();
  const head = git("-C", from, "rev-parse", "HEAD");
  let branch = "";
  try {
    branch = git("-C", from, "symbolic-ref", "-q", "HEAD");
  } catch {
    // no branch checked out
  }
  git("clone", "--quiet", "--mirror", "--no-hardlinks", "--dissociate", from, join(to, ".git"));
  git("-C", to, "config", "--bool", "core.bare", "false");
  git("-C", to, "config", "--remove-section", "remote.origin");
  if (branch) git("-C", to, "symbolic-ref", "HEAD", branch);
  else git("-C", to, "update-ref", "--no-deref", "HEAD", head);
  git("-C", to, "read-tree", "HEAD");
  return to;
}

/** Every file, link and folder in `folder` with its size and times, to tell what a program wrote there. */
export function filesIn(folder) {
  const out = new Map();
  const walk = (rel) => {
    for (const name of readdirSync(join(folder, rel))) {
      const child = rel ? `${rel}/${name}` : name;
      const st = lstatSync(join(folder, child));
      if (!st.isDirectory()) out.set(child, `${st.size}:${st.mtimeMs}:${st.ctimeMs}`);
      else {
        out.set(`${child}/`, "folder");
        walk(child);
      }
    }
  };
  walk("");
  return out;
}

/** What differs from `before` in `folder` now. One written again with the same bytes as in `original` isn't a change. */
export function writtenIn(folder, before, original) {
  const now = filesIn(folder);
  const same = (rel) => {
    try {
      return readFileSync(join(folder, rel)).equals(readFileSync(join(original, rel)));
    } catch {
      return false;
    }
  };
  const written = [];
  for (const [rel, sig] of now) {
    // A folder made with something in it is told by what is in it.
    if (!before.has(rel) && !(rel.endsWith("/") && [...now.keys()].some((k) => k !== rel && k.startsWith(rel)))) written.push({ rel, how: "made" });
    else if (before.has(rel) && before.get(rel) !== sig && !same(rel)) written.push({ rel, how: "changed" });
  }
  for (const rel of before.keys()) if (!now.has(rel)) written.push({ rel, how: "removed" });
  return written.sort((a, b) => (a.rel < b.rel ? -1 : 1));
}

/** The processes there are: `ours` when its environment or its folder names the work folder. `from`: when it started. */
function processes() {
  if (process.platform === "linux") {
    const read = (path, how = (p) => readFileSync(p, "latin1")) => {
      try {
        return how(path);
      } catch {
        return ""; // another user's, or gone
      }
    };
    return readdirSync("/proc").filter((p) => /^\d+$/.test(p)).flatMap((p) => {
      const stat = read(`/proc/${p}/stat`);
      const [state, parent, group, ...rest] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      // A dead one nobody has collected yet runs nothing.
      if (!group || state === "Z" || state === "X") return [];
      return [{ pid: Number(p), parent: Number(parent), group: Number(group), from: rest[16], ours: read(`/proc/${p}/environ`).includes(root) || read(`/proc/${p}/cwd`, readlinkSync).startsWith(root) }];
    });
  }
  try {
    const out = execFileSync("ps", ["-axEww", "-o", "pid=,ppid=,pgid=,stat=,command="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
    return out.split("\n").map((l) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s/.exec(l)).filter((m) => m && !m[4].startsWith("Z")).map((m) => ({ pid: Number(m[1]), parent: Number(m[2]), group: Number(m[3]), from: "", ours: m.input.includes(root) }));
  } catch {
    return [];
  }
}

/** Those `left` found last, with when each started: one whose parent ended since can't be told by it any more. */
let known = new Map();
/** Every process a program started, itself included: by the work folder, by its group, or by who started it. */
export function left() {
  if (!root) return [];
  const now = processes().filter((p) => p.pid !== process.pid);
  const found = new Set(now.filter((p) => p.ours || groups.has(p.group) || known.get(p.pid) === p.from).map((p) => p.pid));
  for (let before = -1; before !== found.size; ) {
    before = found.size;
    for (const p of now) if (found.has(p.parent)) found.add(p.pid);
  }
  known = new Map(now.filter((p) => found.has(p.pid)).map((p) => [p.pid, p.from]));
  return [...found];
}

const signal = (pid, name) => {
  try {
    process.kill(pid, name);
  } catch {
    // gone already
  }
};
const signalAll = (name) => {
  for (const p of running) signal(-p.pid, name);
  for (const pid of left()) signal(pid, name);
};

/** Starts a command in a group of its own. `exited` settles when it ends or can't start; `output()` is what it printed. */
export function start(command, args, { cwd, env }) {
  const child = spawn(command, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  let text = "";
  const add = (chunk) => (text = (text + chunk).slice(-OUTPUT_MAX));
  child.stdout.setEncoding("utf8").on("data", add);
  child.stderr.setEncoding("utf8").on("data", add);
  const program = { pid: child.pid, ended: null, output: () => text };
  program.exited = new Promise((done) => {
    child.once("error", (err) => done((program.ended = { error: err.message })));
    child.once("exit", (code, sig) => done((program.ended = { code, signal: sig })));
  }).finally(() => running.delete(program));
  if (child.pid) {
    running.add(program);
    groups.add(child.pid);
  }
  return program;
}

/**
 * Asks a program to stop, then makes it: whether it did by itself, and how many it left running. Only the program is asked,
 * as a service manager does: what it started is its own to stop.
 */
export async function stop(program, ms) {
  left(); // while who started them can still be told
  if (!program.ended) signal(program.pid, "SIGTERM");
  const inTime = (await within(program.exited, ms)) !== null;
  const others = () => left().filter((pid) => pid !== program.pid);
  let more = others();
  for (let i = 0; i < 10 && more.length > 0 && inTime; i++) {
    await sleep(100);
    more = others();
  }
  signal(-program.pid, "SIGKILL");
  for (const pid of more) signal(pid, "SIGKILL");
  await program.exited;
  groups.delete(program.pid);
  return { inTime, others: inTime ? more.length : 0 };
}

/** Removes one copy, so that nothing after it can lean on it. */
export const removeCopy = (folder) => rmSync(folder, { recursive: true, force: true, maxRetries: 5 });

/** Ends everything at once. Whole in one go, for an exit handler. */
export function cleanUp() {
  if (!root) return;
  signalAll("SIGKILL");
  // One caught while starting another: until a look finds none.
  for (let i = 0; i < 20 && left().length > 0; i++) {
    signalAll("SIGKILL");
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  }
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  root = null;
}

/** Interrupted: asks what runs to stop, gives it a moment, and ends the rest. */
export async function interrupted() {
  if (!root) return;
  const all = [...running];
  signalAll("SIGTERM");
  await within(Promise.all(all.map((p) => p.exited)), 2_000);
  cleanUp();
}
