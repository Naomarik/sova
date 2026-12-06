// This tree's frontend, built once per source state and shared by every test that serves it (the browser files that
// answer a page's requests from a build, the Forms in a browser group's hermetic server). Each file used to run its own
// `vite build` in before(): a dozen builds per run, each ~20 s alone, and on a busy machine one ran past the runner's
// 60 s hook limit and the file failed before any test.
//
// - Where: `.cache/test-dist/<mode>-<hash>/` in this checkout (gitignored, so the test-reuse fingerprint never sees
//   it), each build whole and never written again. A test only reads it: one that changes files copies it first.
// - When it is reused: the build records every file it read (the bundle's modules and watched files, under this
//   checkout and outside node_modules; the config's own imports), and `<hash>` covers those files' contents, all of
//   public/, the installed packages (pnpm's record) and the mode. A build is reused while those files still hash the
//   same, so an edit to anything the bundle holds builds again. No git is run (a test that runs git on its own
//   checkout is never reused). Blind spot: a new file an `import.meta.glob` outside public/ would match.
// - Files in parallel: one builds while the others wait on its lock (`<mode>.lock`, a directory, kept fresh while it
//   builds; one left by a killed builder goes stale in 60 s), watching only the lock and the list of builds meanwhile
//   (the inputs are hashed again once it is released, each file read again only when its size or time moved). Each
//   build goes to a temp folder and is renamed into place, so a reader never sees half a build; two that built the
//   same state keep the first.
// - Time: the build has its own deadline (BUILD_DEADLINE_MS, waiting included). Await it at a file's top level, not
//   in before(): Bun ignores a hook's timeout option and stops every hook at the runner's 60 s, while a module's own
//   load has no limit but the file's.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const STORE = join(ROOT, ".cache", "test-dist");
/** The whole wait for a build, this file's or another's. Alone it takes ~20 s; at a load of 80 on 32 cores, over 60. */
export const BUILD_DEADLINE_MS = 240_000;
/** A lock not touched for this long was left by a builder that is gone. */
const STALE_LOCK_MS = 60_000;
/** Builds kept per mode besides the current one; older ones go once a day old. */
const KEEP = 3;

/** What a build records beside its files. */
interface Inputs {
  mode: string;
  /** The files the build read, relative to the checkout. */
  files: string[];
  hash: string;
}

/** The build's own script: vite's API with one plugin that lists what the bundle read. Run by Node, as vite is. */
const BUILDER = `
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { build, loadConfigFromFile } from "vite";
const { SOVA_BUILD_MODE: mode, SOVA_BUILD_OUT: outDir, SOVA_BUILD_RECORD: record } = process.env;
const read = new Set();
const recorder = {
  name: "sova-test-inputs",
  apply: "build",
  generateBundle() {
    for (const id of this.getModuleIds()) read.add(id);
    for (const id of this.getWatchFiles()) read.add(id);
  },
};
const config = await loadConfigFromFile({ command: "build", mode });
// The config's own imports (relative to the checkout) and the TypeScript settings its plugins read.
for (const dep of [...(config?.dependencies ?? []), "tsconfig.json", "package.json"]) read.add(resolve(dep));
if (config?.path) read.add(config.path);
await build({ mode, logLevel: "error", plugins: [recorder], build: { outDir, emptyOutDir: true } });
writeFileSync(record, JSON.stringify([...read]));
`;

const sha = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

/** What is installed: pnpm's own records of it (an install that changes nothing may still rebuild). */
function packages(): string {
  const h = createHash("sha256");
  for (const f of [".modules.yaml", join(".pnpm", "lock.yaml")]) {
    try {
      h.update(readFileSync(join(ROOT, "node_modules", f)));
    } catch {
      h.update(`no ${f}`);
    }
    h.update("\0");
  }
  return h.digest("hex");
}

/** Every file under `dir`, relative to the checkout, sorted. */
function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile())
    .map((e) => relative(ROOT, join(e.parentPath, e.name)))
    .sort();
}

/** The hash of a source state: the files' contents (a missing file counts as missing), public/, the packages, the mode. */
function stateHash(mode: string, files: string[]): string {
  const h = createHash("sha256").update(`v1\0${mode}\0${packages()}\0`);
  for (const f of [...new Set([...files, ...walk(join(ROOT, "public"))])].sort()) {
    let content: string;
    try {
      content = fileSha(join(ROOT, f));
    } catch {
      content = "missing";
    }
    h.update(f).update("\0").update(content).update("\0");
  }
  return h.digest("hex");
}

/** Each file's content hash, by its size and time of change: read again only once either moves. */
const seen = new Map<string, { size: number; mtimeMs: number; sha: string }>();
function fileSha(file: string): string {
  const st = statSync(file);
  const known = seen.get(file);
  if (known && known.size === st.size && known.mtimeMs === st.mtimeMs) return known.sha;
  const fresh = { size: st.size, mtimeMs: st.mtimeMs, sha: sha(readFileSync(file)) };
  seen.set(file, fresh);
  return fresh.sha;
}

/** The checkout's files among what vite read: no virtual module, no query, nothing in node_modules or outside. */
function ownFiles(ids: string[]): string[] {
  const out = new Set<string>();
  for (const raw of ids) {
    if (raw.startsWith("\0")) continue;
    const id = raw.split("?")[0]!;
    if (!isAbsolute(id)) continue;
    const rel = relative(ROOT, id);
    if (rel.startsWith("..") || isAbsolute(rel) || rel.split(sep).includes("node_modules")) continue;
    try {
      if (statSync(id).isFile()) out.add(rel);
    } catch {
      /* gone, or not a file */
    }
  }
  return [...out].sort();
}

/** This mode's builds, newest first. */
function builds(mode: string): { dir: string; inputs: Inputs; at: number }[] {
  if (!existsSync(STORE)) return [];
  const out: { dir: string; inputs: Inputs; at: number }[] = [];
  for (const name of readdirSync(STORE)) {
    if (!name.startsWith(`${mode}-`)) continue;
    const dir = join(STORE, name);
    try {
      const file = join(dir, ".sova-inputs.json");
      const inputs = JSON.parse(readFileSync(file, "utf8")) as Inputs;
      if (inputs.mode === mode) out.push({ dir, inputs, at: statSync(file).mtimeMs });
    } catch {
      /* not a whole build */
    }
  }
  return out.sort((a, b) => b.at - a.at);
}

/** The build of this mode whose files still hash as they did, or undefined. */
function current(mode: string): string | undefined {
  for (const b of builds(mode)) if (stateHash(mode, b.inputs.files) === b.inputs.hash) return b.dir;
  return undefined;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs the build into `out`, killed at the deadline; resolves with what it read. */
function runBuild(mode: string, out: string, deadline: number): Promise<string[]> {
  const record = `${out}.read.json`;
  return new Promise((done, fail) => {
    const child = spawn("node", ["--input-type=module", "-e", BUILDER], {
      cwd: ROOT,
      env: { ...process.env, SOVA_BUILD_MODE: mode, SOVA_BUILD_OUT: out, SOVA_BUILD_RECORD: record },
      stdio: ["ignore", "ignore", "pipe"],
      detached: true,
    });
    let err = "";
    child.stderr!.on("data", (d: Buffer) => (err = (err + d.toString()).slice(-4000)));
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }, Math.max(0, deadline - Date.now()));
    child.on("error", (e) => {
      clearTimeout(timer);
      fail(e);
    });
    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      if (code !== 0) {
        fail(new Error(signal === "SIGKILL" && Date.now() >= deadline ? `the app's build (${mode}) didn't finish in ${BUILD_DEADLINE_MS / 1000} s` : `the app's build (${mode}) failed (${signal ?? code}):\n${err}`));
        return;
      }
      try {
        const read = JSON.parse(readFileSync(record, "utf8")) as string[];
        rmSync(record, { force: true });
        done(read);
      } catch (e) {
        fail(e as Error);
      }
    });
  });
}

/** Builds this source state and puts it in place; returns its folder. Holds the lock. */
async function buildNow(mode: string, deadline: number): Promise<string> {
  const tmp = join(STORE, `tmp-${mode}-${process.pid}-${randomBytes(4).toString("hex")}`);
  const started = Date.now();
  try {
    const files = ownFiles(await runBuild(mode, tmp, deadline));
    if (!files.some((f) => f.startsWith(`src${sep}`))) throw new Error(`the app's build (${mode}) read no file under src/: ${JSON.stringify(files.slice(0, 5))}`);
    const hash = stateHash(mode, files);
    // A file edited while the build ran may be in the bundle as it was before: use this build, but never keep it.
    const edited = files.filter((f) => statSync(join(ROOT, f)).mtimeMs >= started);
    writeFileSync(join(tmp, ".sova-inputs.json"), JSON.stringify({ mode, files, hash } satisfies Inputs));
    const dir = join(STORE, `${mode}-${hash.slice(0, 16)}`);
    let kept: "kept" | "edited while built" | "another's kept" = "kept";
    if (edited.length) kept = "edited while built";
    else {
      try {
        renameSync(tmp, dir);
      } catch {
        // Another builder put the same state in place first: theirs is used, this one goes.
        if (!existsSync(join(dir, ".sova-inputs.json"))) throw new Error(`couldn't put the app's build in place at ${dir}`);
        rmSync(tmp, { recursive: true, force: true });
        kept = "another's kept";
      }
    }
    // One line per build, for whoever asks how often the tests built the app.
    appendFileSync(join(STORE, "builds.log"), `${JSON.stringify({ at: new Date(started).toISOString(), mode, pid: process.pid, ms: Date.now() - started, build: dir.slice(STORE.length + 1), kept })}\n`);
    if (edited.length) return tmp;
    prune(mode, dir);
    return dir;
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}

/** Drops this mode's builds beyond the newest KEEP that are over a day old, and temp folders over an hour old. */
function prune(mode: string, keep: string) {
  const day = Date.now() - 86_400_000;
  for (const b of builds(mode).slice(KEEP)) if (b.dir !== keep && b.at < day) rmSync(b.dir, { recursive: true, force: true });
  for (const name of readdirSync(STORE)) {
    if (!name.startsWith(`tmp-${mode}-`)) continue;
    const dir = join(STORE, name);
    try {
      if (statSync(dir).mtimeMs < Date.now() - 3_600_000) rmSync(dir, { recursive: true, force: true });
    } catch {
      /* gone */
    }
  }
}

/** Takes the lock, or answers false while a live builder holds it (a stale one is cleared). */
function tryLock(lock: string): boolean {
  try {
    mkdirSync(lock);
    return true;
  } catch {
    try {
      if (Date.now() - statSync(lock).mtimeMs > STALE_LOCK_MS) rmSync(lock, { recursive: true, force: true });
    } catch {
      /* released meanwhile */
    }
    return false;
  }
}

const pending = new Map<string, Promise<string>>();

/**
 * The folder of this tree's frontend built in `mode` ("production": the app; "share": the share page, dist-share/'s
 * build): reused while its sources are unchanged, else built once while every other file waits for it. Read only.
 */
export function builtApp(mode: "production" | "share" = "production"): Promise<string> {
  let p = pending.get(mode);
  if (!p) {
    p = find(mode);
    pending.set(mode, p);
  }
  return p;
}

async function find(mode: string): Promise<string> {
  const deadline = Date.now() + BUILD_DEADLINE_MS;
  mkdirSync(STORE, { recursive: true });
  const lock = join(STORE, `${mode}.lock`);
  for (;;) {
    const ready = current(mode);
    if (ready) return ready;
    if (tryLock(lock)) {
      const beat = setInterval(() => {
        try {
          utimesSync(lock, new Date(), new Date());
        } catch {
          /* taken as stale by another: its build and ours put the same state in place */
        }
      }, 5_000);
      try {
        // Built by the holder this one waited for, between the check above and the lock.
        return current(mode) ?? (await buildNow(mode, deadline));
      } finally {
        clearInterval(beat);
        rmSync(lock, { recursive: true, force: true });
      }
    }
    // Another file is building: watch only its lock and the list of builds (cheap), and look for a build that fits
    // again once the lock is gone or stale, or a new build has been put in place.
    const before = buildNames(mode);
    for (;;) {
      if (Date.now() >= deadline) throw new Error(`the app's build (${mode}) didn't finish in ${BUILD_DEADLINE_MS / 1000} s (another file was building it)`);
      await sleep(500);
      if (!lockHeld(lock) || buildNames(mode) !== before) break;
    }
  }
}

/** This mode's build folders by name: a new one appears when a build is put in place. */
const buildNames = (mode: string) =>
  readdirSync(STORE)
    .filter((n) => n.startsWith(`${mode}-`))
    .sort()
    .join("\n");

/** Whether a live builder holds the lock: it is there and was touched within STALE_LOCK_MS. */
function lockHeld(lock: string): boolean {
  try {
    return Date.now() - statSync(lock).mtimeMs <= STALE_LOCK_MS;
  } catch {
    return false;
  }
}
