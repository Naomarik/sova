// Whether something may run in a copy: the extension's program, or a project's landing check. It runs as you, so a full path
// in anything copied leads it to the real place. `mayStart` decides alone, from the one list the copy is made from
// (copies.mjs): what isn't on it isn't copied, and what is on it was looked through or stops it.
import { accessSync, closeSync, constants, openSync, readdirSync, readSync, realpathSync, statSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import { copied, quoted, reachesOut, shimAt } from "./copies.mjs";

/** What is looked through at most. Beyond any of these the rest isn't looked at, so nothing is started. */
export const LOOK = { files: 200_000, bytes: 1024 ** 3, ms: 30_000 };
const CHUNK = 4 * 1024 * 1024;
/** The longest path there is, and the part of one that nearly always tells. */
const PATH_MAX = 4096;
const PATH_USUAL = 512;
/** Readings of one path at most: an escape in an escape in an escape has fewer. */
const READINGS = 64;
/** With fewer characters than this left, a name (255 bytes at most) or what is written for one character may be cut. */
const NAME_MAX = 270;

/** The system's own: programs, settings and devices, the same on every computer. */
const SYSTEM = ["/bin", "/sbin", "/lib", "/lib32", "/lib64", "/libx32", "/usr", "/etc", "/dev", "/sys", "/proc", "/boot", "/efi", "/nix", "/gnu", "/snap", "/lost+found", "/System", "/Library", "/Applications", "/cores", "/private/etc", "/opt/homebrew", "/opt/local"];
/** The system's too, but people keep work there: what you can write counts. */
const SHARED = ["/var", "/opt", "/run", "/private/var"];
/** Where work and disks lie, inside one of those. */
const YOURS = ["/run/media", "/var/www", "/var/home", "/System/Volumes/Data"];
/** Alone, these name nothing of yours, and packages name them often: only what is in them counts. */
const PARENTS = new Set(["/", "/home", "/Users", "/root", "/mnt", "/media", "/srv", "/net", "/Volumes", "/private", ...SHARED, ...YOURS]);

const within = (path, dir) => path === dir || path.startsWith(dir === sep ? sep : dir + sep);
const inAny = (path, dirs) => dirs.some((d) => within(path, d));
const realOr = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path; // a link to nothing yet, or not there
  }
};
const can = (path, how) => {
  try {
    accessSync(path, how);
    return true;
  } catch {
    return false;
  }
};
const program = (path) => {
  try {
    return statSync(path).isFile() && can(path, constants.X_OK);
  } catch {
    return false;
  }
};

/** Your home folder by every name it has, your account's own included: HOME may be another. */
function homes() {
  let account = "";
  try {
    account = userInfo().homedir;
  } catch {
    // no such account here
  }
  const named = [homedir(), process.env.HOME ?? "", account].filter((h) => h.startsWith(sep)).map((h) => resolve(h));
  return [...new Set([...named, ...named.map(realOr)])].filter((h) => h !== sep);
}

const mac = process.platform === "darwin";
/** A Mac's folders don't tell capitals apart, nor the two ways to write an é. */
const fold = mac ? (s) => s.normalize("NFC").toLowerCase() : (s) => s;
const latin1 = (s) => Buffer.from(s).toString("latin1");
/** What stands before a path one folder deep, such as "/work": there it could as well be the end of a longer one. */
const ALONE = /(?:^|[\0-\x20"'`=(,[{;|>\\])\/*$|:$|file:\/*$/i;
/** What a text file never holds: there, a name may be followed at once by whatever is stored next. */
const PACKED = /[\0-\x08\x0e-\x1a\x1c-\x1f]/;
const RANK = ["own", "home", "other"];

/** Finds the real places a text names, for one extension's folder. The text is bytes, one character each (latin1). */
export function placesFor(folderIn) {
  const folder = resolve(folderIn);
  const own = [...new Set([folder, realOr(folder)])];
  const home = homes();
  const temporary = [...new Set(["/tmp", "/var/tmp", "/private/tmp", "/private/var/tmp", "/dev/shm", tmpdir(), realOr(tmpdir())])];
  const lists = new Map();
  const judged = new Map();

  /** The names in a folder, the longest first; null for one that can't be listed. */
  const listed = (dir) => {
    if (!lists.has(dir)) {
      let list = null;
      try {
        const names = new Map(readdirSync(dir).map((n) => [fold(n), n]));
        list = { names, lengths: [...new Set([...names.keys()].map((n) => n.length))].sort((a, b) => b - a) };
      } catch {
        // tried by name below
      }
      lists.set(dir, list);
    }
    return lists.get(dir);
  };
  /** The entry of `dir` that `s` begins with, as [its name, how long it stands in `s`]. */
  const entryAt = (dir, s, loose) => {
    const list = listed(dir);
    if (list) {
      // No name has a / in it, so none is longer than what stands before the next.
      const end = s.indexOf("/");
      for (const n of end > 0 && list.names.has(s.slice(0, end)) ? [end] : list.lengths) {
        if (end >= 0 && n > end) continue;
        const name = list.names.get(s.slice(0, n));
        if (name !== undefined && (loose || !/^(?:[\p{L}\p{N}_-]|\.[\p{L}\p{N}_-])/u.test(s.slice(n, n + 3)))) return [name, n];
      }
      return null;
    }
    const name = /^[^/\\\0"'`<>|:;,()\s]+/.exec(s)?.[0];
    return name && can(join(dir, name), constants.F_OK) ? [name, name.length] : null;
  };
  /** The deepest thing on this computer that `s`, which starts with a /, spells out, and how much of `s` is left. */
  const deepest = (s, loose) => {
    let path = "";
    for (let left = fold(s); ; ) {
      const slashes = /^(?:\/(?:\.(?=\/))?)+/.exec(left);
      const entry = slashes && entryAt(path || sep, left.slice(slashes[0].length), loose && path !== "");
      if (!entry) return { path, left: left.length };
      path += sep + entry[0];
      left = left.slice(slashes[0].length + entry[1]);
    }
  };
  /** Whose a path on this computer is: "own", "home", "other", or null for the system's. */
  const judge = (path) => {
    // A device may lead to wherever this check's own output goes.
    if (within(path, "/dev") && !within(path, "/dev/shm")) return null;
    const real = realOr(path);
    if (inAny(real, own)) return "own";
    if (inAny(path, home) || inAny(real, home)) return "home";
    // A temporary folder's own name is in every program. What is in one now belongs to something else that runs.
    if (temporary.includes(path) || temporary.includes(real)) return null;
    if (PARENTS.has(path) || PARENTS.has(real)) return null;
    if (inAny(real, YOURS)) return "other";
    if (inAny(real, temporary)) return real.endsWith("/.X11-unix") ? null : "other";
    if (inAny(real, SYSTEM)) return null;
    if (inAny(real, SHARED)) return can(real, constants.W_OK) ? "other" : null;
    // A link in a system folder to a program you installed is run, not written.
    return inAny(path, SYSTEM) && program(real) ? null : "other";
  };
  const kindOf = (path) => {
    if (!judged.has(path)) judged.set(path, judge(path));
    return judged.get(path);
  };

  // Only what this computer has at its top can start a path to it, so only that is looked for.
  const names = readdirSync(sep).filter((n) => n !== "proc" && n !== "sys");
  const ways = names.flatMap((n) => [latin1(n), encodeURIComponent(n), n.replace(/[^\0-~]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)]);
  const START = new RegExp(`(?:/|%(?:25)*2[fF]|\\\\u002[fF]|\\\\x2[fF])(?:${[...new Set(ways)].map(quoted).join("|")})`, mac ? "gi" : "g");

  const undone = [
    (s) => s.replace(/(?:%[0-9a-f]{2})+/gi, (m) => Buffer.from(m.replaceAll("%", ""), "hex").toString("utf8")),
    (s) => s.replace(/\\(?:u([0-9a-f]{4})|x([0-9a-f]{2})|([^\w]))/gi, (_, u, x, c) => c ?? String.fromCharCode(parseInt(u ?? x, 16))),
    (s) => s.replace(/\/(?!\.\.\/)[^/]+\/\.\.(?=\/)/g, ""),
  ];
  /** `bytes` as it reads, and with what an address, a string or a shell writes otherwise undone, until nothing is left of it. */
  const spellings = (bytes) => {
    // What is added while it is gone through is gone through too.
    const out = new Set([Buffer.from(bytes, "latin1").toString("utf8")]);
    for (const s of out) for (const undo of undone) if (out.size < READINGS) out.add(undo(s));
    return [...out];
  };

  /** Each real place `text` names: where it stands, its path as far as it is there, and whose it is. */
  return function* (text, loose = PACKED.test(text)) {
    START.lastIndex = 0;
    for (let m; (m = START.exec(text)); START.lastIndex = m.index + 1) {
      let best = null;
      const read = (n) => spellings(text.slice(m.index, m.index + n)).map((s) => deepest(s, loose));
      let found = read(PATH_USUAL);
      if (found.some((f) => f.left < NAME_MAX)) found = read(PATH_MAX);
      for (const { path } of found) {
        const kind = path === "" ? null : kindOf(path);
        if (!kind || (path.lastIndexOf(sep) === 0 && kind === "other" && !ALONE.test(text.slice(Math.max(0, m.index - 12), m.index)))) continue;
        const nearer = best ? RANK.indexOf(best.kind) - RANK.indexOf(kind) : 1;
        if (nearer > 0 || (nearer === 0 && path.length > best.path.length)) best = { at: m.index, path, kind };
      }
      if (best) yield best;
    }
  };
}

/** A place in words: whose it is, and its path. */
export const placeSaid = ({ kind, path }) => (kind === "own" ? "this folder by its full path" : kind === "home" ? `your home folder, ${path}` : `${path}, which is on this computer`);

class TooLong extends Error {}

/** The first real place the file names, as words that say where; null when it names none. */
function firstIn(path, rel, size, places, late) {
  const fd = openSync(path, "r");
  try {
    const buffer = Buffer.allocUnsafe(Math.min(CHUNK, size + 1) + PATH_MAX);
    let [kept, start, line] = [0, 0, 1];
    for (;;) {
      if (late()) throw new TooLong();
      const read = readSync(fd, buffer, kept, buffer.length - kept, null);
      const text = buffer.latin1Slice(0, kept + read);
      const ended = read === 0;
      // One that starts in the last part is met whole the next time round.
      const upTo = ended ? text.length : Math.max(0, text.length - PATH_MAX);
      const packed = PACKED.test(text);
      for (const hit of places(text, packed)) {
        if (hit.at >= upTo) break;
        return `${rel}${packed ? `, at byte ${start + hit.at},` : `:${line + text.slice(0, hit.at).split("\n").length - 1}`} names ${placeSaid(hit)}`;
      }
      // Two bytes a character, as some databases and Windows programs write.
      if (packed && /\/\0[^\0]\0[^\0]\0|\0\/\0[^\0]\0[^\0]/.test(text)) for (const hit of places(text.replaceAll("\0", ""), true)) return `${rel} names ${placeSaid(hit)}`;
      if (ended) return null;
      for (let i = text.indexOf("\n"); i >= 0 && i < upTo; i = text.indexOf("\n", i + 1)) line++;
      buffer.copy(buffer, 0, upTo, text.length);
      kept = text.length - upTo;
      start += upTo;
    }
  } finally {
    closeSync(fd);
  }
}

/** Files named when something isn't run; the rest are counted. */
const REASONS_MAX = 6;
export const reasonsSaid = (reasons) => `${reasons.slice(0, REASONS_MAX).join("; ")}${reasons.length > REASONS_MAX ? `; and ${reasons.length - REASONS_MAX} more` : ""}`;

/**
 * Whether something may run in a copy of the folder, the extension's or a `project`'s: only when each thing that would be
 * copied was looked at, its name too, and names nothing real. Then `copy` is what `copyExtension` and `copyProject` copy,
 * and nothing else is. Otherwise it is null, and `reasons` say what, and where: the first in each file.
 */
export async function mayStart(folderIn, limits = LOOK, project = false) {
  const until = Date.now() + limits.ms;
  const late = () => Date.now() > until;
  const folder = realpathSync(folderIn);
  const names = [...new Set([resolve(folderIn), folder])];
  const { entries, whole } = copied(folder, limits.files, project);
  const bytes = entries.reduce((n, e) => n + (e.size ?? 0), 0);
  const no = (reasons) => ({ copy: null, reasons });
  if (!whole) return no([`it holds more than ${limits.files.toLocaleString("en-US")} files, too many to look through`]);
  if (bytes > limits.bytes) {
    const [largest] = entries.filter((e) => e.size).sort((a, b) => b.size - a.size);
    return no([`it holds ${(bytes / 1024 ** 2).toFixed(0)} MB, more than the ${(limits.bytes / 1024 ** 2).toFixed(0)} MB that are looked through; the largest file is ${largest.rel}`]);
  }
  const places = placesFor(folderIn);
  const reasons = [];
  let paused = Date.now();
  for (const e of entries) {
    try {
      if (late()) throw new TooLong();
      // So that a Ctrl-C is heard between two files.
      if (Date.now() - paused > 50) {
        await new Promise((done) => setImmediate(done));
        paused = Date.now();
      }
      const [named] = places(Buffer.from(basename(e.rel)).toString("latin1"), false);
      if (named) reasons.push(`${e.rel} has a name that names ${placeSaid(named)}`);
      else if (e.kind === "closed") reasons.push(`${e.rel} can't be read`);
      else if (e.kind === "link" && reachesOut(folder, e.rel)) reasons.push(`${e.rel} is a link to ${e.to}`);
      else if (e.kind === "file") {
        const shim = shimAt(folder, e, names, ".");
        const [hit] = shim === null ? [] : places(shim, false);
        const found = shim === null ? firstIn(join(folder, e.rel), e.rel, e.size, places, late) : hit ? `${e.rel} names ${placeSaid(hit)}` : null;
        if (found) reasons.push(found);
      }
    } catch (err) {
      if (err instanceof TooLong) return no([...reasons, `it takes more than ${limits.ms / 1000} s to look through: ${e.rel} and what comes after it wasn't`]);
      reasons.push(`${e.rel} can't be read (${err.code ?? err.message})`);
    }
  }
  return reasons.length ? no(reasons) : { copy: { folder, names, entries }, reasons };
}
