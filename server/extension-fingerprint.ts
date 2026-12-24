// An extension's code folders: the description file, its page folder and its
// program folder, read two ways. `sig` is their files' sizes and times, cheap enough for the background
// pass; `hash` is their bytes, only when the sig moved or at Review, Approve and a program start. Both are
// generators that yield every few files, so the same walk runs whole at a server's start and in steps
// after, never holding a page's request. Nothing on a request's path calls these.
import { createHash, randomUUID } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync, type Stats } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileShaSteps } from "../pi-config/extensions/mode/project-discovery.ts";
import { saidName } from "../pi-config/extensions/mode/project-format.ts";

export const EXTENSION_DESCRIPTION = "sova-extension.json";

/** Never counted, wherever they are: libraries and git history never ask again. */
const SKIP_ANYWHERE = new Set([".git", "node_modules", ".worktrees", ".agent"]);
/** Never counted directly in the extension's folder, its place for data and logs. A library's own `data` is code. */
const SKIP_AT_TOP = new Set(["data", "logs"]);

/** The folder approval skips on a path inside an extension's folder, given that path's parts from its top; null when none. */
export const skippedPart = (parts: string[]): string | null => parts.find((part, i) => SKIP_ANYWHERE.has(part) || (i === 0 && SKIP_AT_TOP.has(part))) ?? null;
const SKIP_FILE = /\.log$/;
const FILE_BYTES = 4 * 1024 * 1024;
const FILES_MAX = 20_000;
const YIELD_EVERY = 64;
/** Most bytes hashed before a step ends. */
const YIELD_BYTES = 2 * 1024 * 1024;
/** A file changed this recently could change again under the same time: a sig with one never matches another. */
export const FRESH_MS = 50;

const sha = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

export interface CodeFolders {
  /** Single files that count (the description). */
  files: string[];
  folders: string[];
  /** Another folder that never counts: this Sova's data folder for it, when it lies inside. */
  skip?: string;
  /** The extension's folder, where `data` and `logs` don't count. An entry with none has no such place. */
  top?: string;
  /**
   * It brings a mode, so its files run at any call and not only at a program's start. The sig counts each file's change
   * time too, which an edit can't put back as it can the modified time, a file of any size counts by its bytes, and what
   * can't be covered whole makes the hash a refusal (cantApprove): a link that leads to what isn't read here, which could
   * change with nothing here changing, or more files than are read.
   */
  brings?: true;
  /** The folders of the modes it brings, each read whole by its mode (extension-modes.ts), what is skipped here included. */
  modes?: string[];
  /** Files and folders inside a counted folder that don't count, by path. */
  without?: string[];
}

/** What an entry's approval covers. An entry with no `folder` covers its `dist`. */
export function codeFoldersOf(raw: Record<string, unknown>, skip?: string): CodeFolders {
  const str = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string) : undefined);
  const folder = str("folder");
  const dist = str("dist");
  if (!folder) return { files: [], folders: dist ? [dist] : [], ...(skip ? { skip } : {}) };
  const program = raw.run === undefined ? undefined : (str("programFolder") ?? folder);
  // One that brings modes (§chat.mode-menu/extension-modes): its whole folder, as for a program with none of its own named,
  // since a mode's script may use any file of the extension's.
  const modes = Array.isArray(raw.modes) ? raw.modes.filter((m): m is string => typeof m === "string" && m !== "").map((m) => resolve(folder, m)) : [];
  const brings = modes.length > 0;
  const within = (p: string) => resolve(p) === resolve(folder) || resolve(p).startsWith(resolve(folder) + sep);
  const own = [dist, program].filter((p): p is string => !!p);
  const folders = [...new Set(brings ? [folder, ...own.filter((p) => !within(p))] : own)].sort();
  return { files: [join(folder, EXTENSION_DESCRIPTION)], folders, top: folder, ...(skip ? { skip } : {}), ...(brings ? { brings, modes } : {}) };
}

const OUTSIDE = "outside:";
const TOO_MANY = "too-many:";
/**
 * Why this code can't be approved, for a hash of an extension that brings a mode; null for one that can. No approval may
 * hold a hash this answers for.
 */
export function cantApprove(hash: string): string | null {
  if (hash.startsWith(OUTSIDE))
    return `Its ${saidName(hash.slice(OUTSIDE.length))} is a link that leads out of what approval checks, so this can't be used. Put the files themselves there, or, if that isn't its own code (a Python .venv, say), keep it in the data folder Sova gives it (SOVA_EXTENSION_DATA_DIR).`;
  if (hash.startsWith(TOO_MANY)) return `It has more than ${FILES_MAX.toLocaleString("en-US")} files, too many for approval to check them all, so this can't be used. Keep files that aren't its own code in the data folder Sova gives it (SOVA_EXTENSION_DATA_DIR), or take them out.`;
  return null;
}

/** What is read of an extension, by real paths, so a link can be told to lead there or elsewhere. */
export interface LinkScope {
  top: string | undefined;
  skip?: string;
  /** Folders read whole: a link inside one may lead anywhere in the same one. */
  whole?: readonly string[];
}

/** Where a link leads: `in` what approval reads, `out` of it (another folder, or one it skips), or nowhere now (`gone`). */
export function linkLeads(path: string, { top, skip, whole = [] }: LinkScope): "in" | "out" | "gone" {
  const within = (p: string, dir: string) => p === dir || p.startsWith(dir + sep);
  try {
    const real = realpathSync(path);
    const from = realpathSync(dirname(path));
    if (whole.some((dir) => within(real, dir) && within(from, dir))) return "in";
    if (top === undefined || !within(real, top) || (skip !== undefined && within(real, skip))) return "out";
    if (real !== top && skippedPart(real.slice(top.length + 1).split(sep)) !== null) return "out";
    return SKIP_FILE.test(basename(real)) && lstatSync(real).isFile() ? "out" : "in";
  } catch {
    return "gone";
  }
}

/** The bytes of a large file of an extension that brings a mode, by its size and times: one read once isn't again while others change. */
const largeShas = new Map<string, { sig: string; sha: string }>();

/** Each file read, by its path from the extension's folder, and what it was: what tells which file a change was in. */
export type CodeFiles = Record<string, string>;

/**
 * What an entry's program is made of: its program folder, and the files its command names. Its page's folder and the
 * description aren't, wherever they lie apart from the program, so an edit to the page alone is none of the program's.
 * With no program folder of its own the whole extension folder counts.
 */
export function programFoldersOf(raw: Record<string, unknown>, skip?: string): CodeFolders {
  const all = codeFoldersOf(raw, skip);
  const folder = all.top;
  if (folder === undefined || !Array.isArray(raw.run)) return { files: [], folders: [] };
  const program = typeof raw.programFolder === "string" ? raw.programFolder : folder;
  const files = [...new Set((raw.run as unknown[]).flatMap((w) => (typeof w === "string" ? [resolve(folder, w)] : [])))].filter((p) => within(p, folder) && isFile(p));
  const dist = typeof raw.dist === "string" ? raw.dist : undefined;
  const apart = dist !== undefined && dist !== program && within(dist, program) && !files.some((f) => within(f, dist));
  return { files, folders: [program], top: folder, ...(skip ? { skip } : {}), without: [...all.files, ...(apart ? [dist] : [])] };
}
const within = (p: string, folder: string): boolean => p === folder || p.startsWith(folder.endsWith(sep) ? folder : folder + sep);
const isFile = (p: string): boolean => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

type Mode = "sig" | "hash";

function* lines(code: CodeFolders, mode: Mode): Generator<void, { out: string[]; files: CodeFiles; refusal?: string; fresh: boolean }> {
  const out: string[] = [];
  let outside: string | undefined;
  let tooMany: string | undefined;
  let fresh = false;
  let bytes = 0;
  let skip: string | undefined;
  try {
    if (code.skip) skip = realpathSync(code.skip);
  } catch {
    skip = undefined;
  }
  const real = (p: string): string | undefined => {
    try {
      return realpathSync(p);
    } catch {
      return undefined;
    }
  };
  const top = code.top === undefined ? undefined : real(code.top);
  // By the path as named, and by where it leads once links are followed.
  const without = new Set([...(code.without ?? []), ...(code.without ?? []).flatMap((p) => real(p) ?? [])]);
  const scope: LinkScope = { top, ...(skip !== undefined ? { skip } : {}), whole: (code.modes ?? []).map(real).filter((p) => p !== undefined) };
  const files: CodeFiles = {};
  /** A line of the reading, and the same by the file's own place, for naming what changed. */
  const put = (path: string, label: string, value: string): void => {
    out.push(`${label}\0${value}`);
    if (mode === "hash") files[code.top !== undefined && path.startsWith(code.top + sep) ? path.slice(code.top.length + 1) : path] = sha(value).slice(0, 16);
  };
  const one = function* (label: string, path: string, st: Stats): Generator<void, void> {
    const isFresh = !!code.brings && Math.abs(Date.now() - st.ctimeMs) < FRESH_MS;
    if (isFresh) fresh = true;
    if (st.isSymbolicLink()) {
      const leads = code.brings ? linkLeads(path, scope) : "in";
      if (leads === "out") outside ??= label;
      put(path, label, `link${leads === "in" ? "" : `-${leads}`}:${readlinkSync(path)}`);
    } else if (!st.isFile()) put(path, label, "other");
    else if (mode === "sig" && code.brings) put(path, label, `${st.size}:${st.mtimeMs}:${st.ctimeMs}`);
    else if (mode === "sig") put(path, label, `${st.size}:${st.mtimeMs}`);
    else if (st.size > FILE_BYTES && code.brings) {
      const sig = `${st.size}:${st.mtimeMs}:${st.ctimeMs}`;
      const had = largeShas.get(path);
      const now = had?.sig === sig ? had.sha : yield* fileShaSteps(path, YIELD_BYTES);
      if (isFresh) largeShas.delete(path);
      else largeShas.set(path, { sig, sha: now });
      put(path, label, now);
    } else if (st.size > FILE_BYTES) put(path, label, `big:${st.size}:${st.mtimeMs}`);
    else {
      bytes += st.size;
      put(path, label, sha(readFileSync(path)));
    }
  };
  for (const file of [...code.files].sort()) {
    try {
      yield* one(file, file, lstatSync(file));
    } catch {
      put(file, file, "unreadable");
    }
  }
  for (const root of [...code.folders].sort()) {
    out.push(`# ${root}`);
    const realRoot = real(root);
    let count = 0;
    const stack: string[] = [""];
    while (stack.length) {
      const rel = stack.pop()!;
      let names: string[];
      try {
        names = readdirSync(join(root, rel)).sort();
      } catch {
        out.push(`${root}/${rel}\0unreadable`);
        continue;
      }
      for (const name of names) {
        const child = rel ? `${rel}/${name}` : name;
        const path = join(root, child);
        if (without.size && (without.has(path) || (realRoot !== undefined && without.has(join(realRoot, child))))) continue;
        try {
          const st = lstatSync(path);
          if (st.isDirectory()) {
            if (SKIP_ANYWHERE.has(name)) continue;
            if (SKIP_AT_TOP.has(name) && top !== undefined && realRoot !== undefined && join(realRoot, rel) === top) continue;
            if (skip && (path === skip || path.startsWith(skip + sep) || resolve(path) === skip)) continue;
            stack.push(child);
            continue;
          }
          if (SKIP_FILE.test(name) && !(code.brings && st.isSymbolicLink())) continue;
          if (++count > FILES_MAX) {
            out.push(`${root}\0too-many`);
            if (code.brings) tooMany = root;
            stack.length = 0;
            break;
          }
          yield* one(child, path, st);
        } catch {
          put(path, child, "unreadable");
        }
        if (count % YIELD_EVERY === 0 || bytes >= YIELD_BYTES) {
          bytes = 0;
          yield;
        }
      }
    }
  }
  const refusal = outside !== undefined ? `${OUTSIDE}${outside}` : tooMany !== undefined ? `${TOO_MANY}${tooMany}` : undefined;
  return { out: out.sort(), files, ...(refusal !== undefined ? { refusal } : {}), fresh };
}

function* hashing(code: CodeFolders): Generator<void, { code: string; files: CodeFiles }> {
  const { out, files, refusal } = yield* lines(code, "hash");
  return { code: refusal ?? sha(out.join("\n")).slice(0, 32), files };
}

function* signing(code: CodeFolders): Generator<void, string> {
  const { out, fresh } = yield* lines(code, "sig");
  const sig = sha(out.join("\n")).slice(0, 32);
  // A file changed just now could change again under the same time, so this sig is equal to no other.
  return fresh ? `${sig}+${randomUUID()}` : sig;
}
/** Whether two sigs, taken moments apart, saw the same sizes and times. */
export const sameSizesAndTimes = (a: string, b: string): boolean => sizesAndTimes(a) === sizesAndTimes(b);
/** A sig without its mark that a file changed just then. */
export const sizesAndTimes = (sig: string): string => sig.split("+")[0]!;

/** Run a reading whole, holding this process until it is done. */
export function whole<T>(g: Generator<void, T>): T {
  for (;;) {
    const n = g.next();
    if (n.done) return n.value;
  }
}

/** Run a reading in steps, other work of this process between them. */
export async function steps<T>(g: Generator<void, T>): Promise<T> {
  for (;;) {
    const n = g.next();
    if (n.done) return n.value;
    await new Promise<void>((done) => setImmediate(done));
  }
}

/** At a server's start, before it answers anything. */
export const codeSigNow = (code: CodeFolders): string => whole(signing(code));
export const codeReadNow = (code: CodeFolders): { code: string; files: CodeFiles } => whole(hashing(code));
export const codeHashNow = (code: CodeFolders): string => codeReadNow(code).code;
/** Everywhere else: never holds a request up for long. */
export const codeSig = (code: CodeFolders): Promise<string> => steps(signing(code));
export const codeRead = (code: CodeFolders): Promise<{ code: string; files: CodeFiles }> => steps(hashing(code));
export const codeHash = async (code: CodeFolders): Promise<string> => (await codeRead(code)).code;
