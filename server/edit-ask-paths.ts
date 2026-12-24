// Which file an edit would change, and where that file is in its project (§app.extensions/edit-ask, "Which files").
// The tool's own reading of its path, then every name the file goes by: as written, and with links followed, whether
// or not it is there yet. So `..`, a link, a worktree or another case never names a covered file past its glob.
import { lstatSync, readFileSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

/** A path as the edit and write tools read it (held to pi's own tools by server/harness/pi/edit-ask.test.ts). */
export function editPath(cwd: string, given: string, home = homedir()): string {
  let p = given.replace(UNICODE_SPACES, " ");
  if (p.startsWith("@")) p = p.slice(1);
  if (p === "~") p = home;
  else if (p.startsWith("~/")) p = join(home, p.slice(2));
  else if (/^file:\/\//.test(p)) p = fileURLToPath(p);
  return isAbsolute(p) ? resolve(p) : resolve(cwd, p);
}

/** Where a write to `path` lands: links followed, one pointing at nothing included, and what isn't there yet kept. */
export function landsAt(path: string, depth = 0): string {
  try {
    return realpathSync.native(path);
  } catch {
    // not there yet, or a link to nothing
  }
  const up = dirname(path);
  if (up === path || depth > 40) return path;
  try {
    if (lstatSync(path).isSymbolicLink()) return landsAt(resolve(landsAt(up, depth + 1), readlinkSync(path)), depth + 1);
  } catch {
    // nothing there
  }
  return join(landsAt(up, depth + 1), basename(path));
}

const isDir = (p: string): boolean => statSync(p, { throwIfNoEntry: false })?.isDirectory() === true;

/** The checkout `file` is in: the nearest folder above it that holds a `.git`, or null. Reads, never runs git. */
export function checkoutOf(file: string): string | null {
  for (let dir = dirname(file); ; ) {
    try {
      if (statSync(join(dir, ".git"), { throwIfNoEntry: false })) return dir;
    } catch {
      // a file where a folder was named
    }
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** The project a checkout belongs to: a linked worktree's main checkout, else the checkout itself (as server/project-root.ts). */
export function projectOfCheckout(checkout: string): string {
  const git = join(checkout, ".git");
  try {
    if (isDir(git)) return checkout;
    const gitDir = resolve(checkout, /^gitdir:\s*(.+)$/m.exec(readFileSync(git, "utf8"))![1]!.trim());
    const common = resolve(gitDir, readFileSync(join(gitDir, "commondir"), "utf8").trim());
    if (basename(common) === ".git") return realpathSync(dirname(common));
  } catch {
    // no main checkout to name: its own
  }
  return checkout;
}

const below = (root: string, p: string): string | null => {
  const rel = relative(root, p);
  return rel && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel) ? rel.split(sep).join("/") : null;
};

/** One name of the file: in which project and checkout, and its path from that checkout's root. */
export interface EditPlace {
  project: string;
  checkout: string;
  file: string;
}
export interface EditTarget {
  /** Where the edit lands: two names of one file are one key. */
  key: string;
  /** Its places, the one it lands at first; none when it is in no project. */
  places: EditPlace[];
}

/** Whether names differing only in case are one file where `dir` is. */
const foldsCache = new Map<string, boolean>();
export function foldsCase(dir: string): boolean {
  const kept = foldsCache.get(dir);
  if (kept !== undefined) return kept;
  let folds = false;
  const name = basename(dir);
  const other = name === name.toLowerCase() ? name.toUpperCase() : name.toLowerCase();
  if (other !== name) {
    const a = statSync(dir, { throwIfNoEntry: false });
    const b = statSync(join(dirname(dir), other), { throwIfNoEntry: false });
    folds = !!a && !!b && a.ino === b.ino && a.dev === b.dev;
  }
  if (foldsCache.size > 500) foldsCache.clear();
  foldsCache.set(dir, folds);
  return folds;
}

/** The file an edit names. `roots`: folders that are projects though no checkout (the chat's own, those added to Sova). */
export function editTarget(cwd: string, given: string, roots: () => readonly string[] = () => []): EditTarget {
  const written = editPath(cwd, given);
  if (written.length > PATH_LETTERS) return { key: written, places: [] };
  const lands = landsAt(written);
  const names = [...new Set([lands, join(landsAt(dirname(written)), basename(written)), written])];
  const places: EditPlace[] = [];
  for (const name of names) {
    let checkout = checkoutOf(name);
    let project = checkout && projectOfCheckout(checkout);
    if (!checkout) {
      checkout = roots().filter((r) => below(r, name) !== null).sort((a, b) => b.length - a.length)[0] ?? null;
      project = checkout;
    }
    const file = checkout && below(checkout, name);
    if (!checkout || !project || !file) continue;
    // Said by their real folders, so one project reached through a link is still that project.
    const at = { project: landsAt(project), checkout: landsAt(checkout), file };
    if (!places.some((p) => p.checkout === at.checkout && p.file === at.file)) places.push(at);
  }
  return { key: places[0] && foldsCase(places[0].checkout) ? lands.normalize("NFC").toLowerCase() : lands, places };
}

/** One step of a glob: a letter, or what stands for several. */
const LETTER = 0, ONE = 1, IN_FOLDER = 2, ANY = 3, FOLDERS = 4;

/** Two letters that differ only in case, as a regular expression's `i` flag has it. */
const folded = (c: string): string => {
  const up = c.toUpperCase();
  return up.length !== 1 || (c.charCodeAt(0) >= 128 && up.charCodeAt(0) < 128) ? c : up;
};
const foldText = (s: string): string => s.split("").map(folded).join("");

/**
 * A glob as steps, `*`, `**`, `**` with its slash and `?` meaning what they mean in shared/project-contract.ts
 * globRe. Matched by following every step it could be at together, so the time is the glob's length times the path's,
 * whatever the glob: it runs on the server's one thread, and an extension writes it.
 */
function compile(glob: string): (path: string) => boolean {
  const ops: number[] = [];
  const letters: number[] = [];
  const add = (op: number, letter = 0) => {
    const last = ops.at(-1);
    // Said twice, or already covered by the one before it: one step.
    if (last === ANY && op >= IN_FOLDER) return;
    if (last === FOLDERS && op === FOLDERS) return;
    if (last === FOLDERS && op === ANY) return void (ops[ops.length - 1] = ANY);
    ops.push(op);
    letters.push(letter);
  };
  for (let i = 0; i < glob.length; i++) {
    if (glob[i] === "?") add(ONE);
    else if (glob[i] !== "*") add(LETTER, glob.charCodeAt(i));
    else if (glob[i + 1] !== "*") add(IN_FOLDER);
    else {
      i++;
      if (glob[i + 1] !== "/") add(ANY);
      else {
        i++;
        add(FOLDERS);
      }
    }
  }
  // A bit per step, 32 steps at once: where the path so far may have brought the glob.
  const end = ops.length;
  const words = (end >>> 5) + 1;
  const stepsOf = (wanted: (op: number, i: number) => boolean) => {
    const bits = new Int32Array(words);
    ops.forEach((op, i) => wanted(op, i) && (bits[i >>> 5]! |= 1 << (i & 31)));
    return bits;
  };
  const one = stepsOf((op) => op === ONE);
  const inFolder = stepsOf((op) => op === IN_FOLDER);
  const any = stepsOf((op) => op === ANY);
  const folders = stepsOf((op) => op === FOLDERS);
  const none = new Int32Array(words);
  const byLetter = new Map([...new Set(letters)].map((l) => [l, stepsOf((op, i) => op === LETTER && letters[i] === l)]));
  return (path) => {
    const now = new Int32Array(words);
    /** The next letter; before the first (`at` -1), the glob's own beginning. */
    const next = (at: number, c: number) => {
      const slash = c === 47;
      const letter = (at < 0 ? undefined : byLetter.get(c)) ?? none;
      let on = at < 0 ? 1 : 0, past = 0, alive = 0;
      for (let w = 0; w < words; w++) {
        const d = now[w]!;
        const go = d & (letter[w]! | (slash ? folders[w]! : one[w]!));
        let to = (go << 1) | on | (d & (slash ? any[w]! : any[w]! | inFolder[w]!)) | past;
        on = go >>> 31;
        // Past every step that can stand for nothing: never more than two in a row (add).
        const empty = any[w]! | inFolder[w]! | folders[w]!;
        to |= (to & empty) << 1;
        const e = to & empty;
        to |= e << 1;
        past = e >>> 31;
        // Inside a folder's name only its slash leaves the step, so this one isn't passed.
        now[w] = to | (d & folders[w]!);
        alive |= now[w]!;
      }
      return alive !== 0;
    };
    next(-1, 0);
    for (let at = 0; at < path.length; at++) if (!next(at, path.charCodeAt(at))) return false;
    return (now[end >>> 5]! & (1 << (end & 31))) !== 0;
  };
}

/** The longest path the system takes (Linux's; macOS takes less): a longer one names no file, so no edit is made of it. */
export const PATH_LETTERS = 4_096;

/** An extension's globs, ready to match. A leading `./` or `/` is the root; a trailing `/` is everything in it. */
export function editGlobs(globs: readonly string[]): (p: EditPlace, folds?: boolean) => boolean {
  const texts = globs.map((g) => g.trim().normalize("NFC").replace(/^(?:\.?\/)+/, "").replace(/\/$/, "/**"));
  const exact = texts.map(compile);
  let loose: typeof exact | undefined;
  return (p, folds = foldsCase(p.checkout)) => {
    if (p.file.length > PATH_LETTERS) return false;
    const file = p.file.normalize("NFC");
    if (!folds) return exact.some((m) => m(file));
    const text = foldText(file);
    return (loose ??= texts.map((t) => compile(foldText(t)))).some((m) => m(text));
  };
}
