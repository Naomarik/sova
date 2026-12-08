import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { SERVED_FILE_NAME, type ServedData } from "../../pi-config/extensions/worktrees/served.ts";
import { servedKey } from "./served-key";
import type { ChecksDeclared, MergeQueueView } from "../../shared/merge-queue";
import type { ProjectDef } from "../../shared/project-contract";
import { isTestCheck } from "./checks";
import type { ChecksOf } from "./contract";
import { type Git, realGit, revParse } from "./guard";
import { buildView } from "./view";
import { gitRefsStamp } from "../worktrees";
import { idlePeriod, noteTimerWork } from "../idle-readout";

/**
 * Which repos the merge queue serves (al_1): a repo whose main checkout is the root of a project on Sova's
 * Projects list (not archived), whose queue is switched on on this computer (switch.ts), AND whose merge setup is
 * done (the target head's .sova/project.json declares checks, or is there and doesn't parse). Every way into the
 * queue asks this one rule; every other repo merges plainly. It reads Git, the definition and the switch only:
 * answering never creates a queue or its records.
 *
 * A repo stands in one of four ways (standing()): not a listed project, listed with its queue not set up, listed
 * with its queue switched off (whatever its setup: an off queue never reads "not set up"), or served.
 *
 * The answer reaches chats through `<state root>/merge-served.json` (pi-config/extensions/worktrees/served.ts reads
 * it), written here only, atomically, whenever its content changes.
 */

export { SERVED_FILE_NAME, type ServedData, servedKey };

/** What an unserved repo's go-ahead or queue request is answered, exactly. */
export const NOT_SERVED = "not a project the merge queue serves: merge it into main from the chat";

/** What a request to the queue of a project whose queue is switched off is answered (every verb but its status). */
export const QUEUE_OFF = "The merge queue is off for this project: turn it on in Settings → Merge Queue first.";

/** How a repo stands with the merge queue: not a listed project, listed and not set up, switched off, or served. */
export type QueueStanding = "unlisted" | "unset" | "off" | "on";

type DefinitionAt = (root: string, ref: string) => Promise<{ def: ProjectDef | null; error: string | null }>;

/** The branch the queue of `root` lands into: the definition's merge.target, else the main checkout's branch, else
 *  master/main (ProjectQueue's target). */
export async function resolveTarget(git: Git, root: string, definitionAt: DefinitionAt): Promise<string> {
  const head = await git(["symbolic-ref", "--quiet", "--short", "HEAD"], root);
  const main = head.code === 0 && head.stdout.trim() ? head.stdout.trim() : null;
  const at = await definitionAt(root, main ?? "HEAD");
  if (at.def?.merge?.target) return at.def.merge.target;
  if (main) return main;
  for (const b of ["master", "main"]) if (await revParse(git, root, `refs/heads/${b}`)) return b;
  return "master";
}

/** A definition that is there but doesn't parse (definitionAt's other errors, "no commit …" and "no
 *  .sova/project.json at …", are a project with nothing declared). */
export function invalidOf(at: { def: ProjectDef | null; error: string | null }): string | undefined {
  return !at.def && at.error && !/^no /.test(at.error) ? at.error : undefined;
}

/** The merge setup is done: checks declared, or a definition that doesn't parse (a broken setup is said, never
 *  bypassed). */
export const setUpOf = (checks: ChecksDeclared, invalid: string | undefined): boolean => checks !== "unset" || !!invalid;

/** The queue's required checks include a test check (al_1 q1), as §app.merge-queue/broken-check reads one (checks.ts
 *  isTestCheck): a required `merge` check whose command holds the project's whole test command, or that test command
 *  itself where the definition declares no `merge` list. `"none"`, a list of builds or typechecks only, or no test
 *  command: none. Only there is the chat's own check reading a caution, since the queue's tests judge after Land. Pure. */
export const checksRunTests = (def: ProjectDef | null): boolean => {
  const checks = def?.merge?.checks;
  if (checks === "none" || !def?.test?.run?.length) return false;
  if (Array.isArray(checks)) return checks.some((c) => !c.optional && isTestCheck(def, c));
  return true;
};

export interface ServedDeps {
  /** Sova's Projects list (server/projects/spaces.ts listProjects): every project's main-checkout root. An archived
   *  project isn't served. */
  listed: () => { root: string; id?: string; name?: string; archived?: unknown }[];
  definitionAt: DefinitionAt;
  checksOf: ChecksOf;
  git?: Git;
  /** How long one root's setup answer is kept where its refs can't be stamped (default 2 s). */
  ttlMs?: number;
  /** The root's HEAD (and the ref it names), packed-refs and these refs as stat stamps, read without Git
   *  (worktrees.ts gitRefsStamp, the default); null: nothing pins them, so `ttlMs` bounds the answer instead. */
  stamp?: (root: string, refs: readonly string[]) => string | null;
  now?: () => number;
  /** The queue of a listed root is switched on on this computer (switch.ts QueueSwitch.isOn). Default: on. */
  switchedOn?: (root: string) => boolean;
  /** The queue's own records of a root, read without making a queue (store.ts QueueStore.read): the off view's
   *  Landed history. Absent: none shown. */
  recordsOf?: (root: string, defaults: { project: string; target: string }) => import("./store").QueueFile | null;
  /** The branch the worktree tool merges `root`'s branches into when no queue serves it (wire.ts toolTarget): the off
   *  view names it, so the off line and the chat's plain merge name the same branch. Absent: the queue's target. */
  plainTarget?: (root: string) => Promise<string | undefined>;
}

export interface SetupOf {
  target: string;
  /** The target's head ("" when the branch doesn't exist). */
  head: string;
  checks: ChecksDeclared;
  /** Its required checks run tests (checksRunTests). Absent: read as false. */
  tests?: boolean;
  invalid?: string;
  setUp: boolean;
}

/** What the served rule did, for the idle read-out: `setupReads` counts the setups read from Git (each one spawns Git),
 *  `setupKept` the answers given from refs that hadn't moved, `fileWrites` the writes of merge-served.json. */
export const servedWork = { setupReads: 0, setupKept: 0, passes: 0, fileWrites: 0 };

/** What a setup answer rests on besides commits (which never change): HEAD and the branch it names, the target's ref,
 *  master and main (resolveTarget's fallbacks), packed-refs, and the repository's config and replace refs (which can
 *  change what a ref or a commit reads as). */
export const setupRefs = (target: string | undefined): string[] => [
  "refs/heads/master",
  "refs/heads/main",
  ...(target && target !== "master" && target !== "main" ? [`refs/heads/${target}`] : []),
  "config",
  "refs/replace",
];

export class ServedRule {
  private readonly cache = new Map<string, { at: number; stamp: string | null; target?: string; v: Promise<SetupOf> }>();
  constructor(private readonly deps: ServedDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  /** Tests: the Projects list read (deps.listed), not reused within a run. */
  listReads = 0;
  /** The Projects list for one synchronous run: a pass asks it for every root (listed, off, standing), so it is read once
      per run, not once per question. Gone at the end of the run (a microtask). */
  private listThisRun: { all: ReturnType<ServedDeps["listed"]>; rows: { root: string; id?: string }[]; roots: string[] } | null = null;
  /** The list a pass (servedRoots) holds while it runs: its questions after each await read the list it started with. */
  private listPinned: ServedRule["listThisRun"] = null;
  private listNow(): NonNullable<ServedRule["listThisRun"]> {
    if (this.listPinned) return this.listPinned;
    if (this.listThisRun) return this.listThisRun;
    this.listReads++;
    let all: ReturnType<ServedDeps["listed"]> = [];
    try {
      all = this.deps.listed();
    } catch {
      // unreadable: none listed this run
    }
    const rows = all.filter((r) => !r.archived && typeof r.root === "string" && r.root);
    const mine = { all, rows, roots: [...new Set(rows.map((r) => servedKey(r.root)))].sort() };
    this.listThisRun = mine;
    queueMicrotask(() => { if (this.listThisRun === mine) this.listThisRun = null; });
    return mine;
  }

  private rows(): { root: string; id?: string }[] {
    return this.listNow().rows;
  }

  /** Every project on the list as it stands, archived ones and all: a branch's place reads names here. */
  everyProject(): { root: string; name?: string; archived?: unknown }[] {
    return this.listNow().all;
  }

  /** The listed roots (archived projects left out), as the file compares them. */
  listedRoots(): string[] {
    return [...this.listNow().roots];
  }

  /** The listed project's id at `root`; null: not listed. */
  projectIdOf(root: string): string | null {
    const key = servedKey(root);
    const row = this.rows().find((r) => servedKey(r.root) === key);
    return row ? (row.id ?? key) : null;
  }

  /** `root` is a project on the Projects list. */
  isListed(root: string): boolean {
    return this.listedRoots().includes(servedKey(root));
  }

  /** `root` is a listed project whose queue is switched off on this computer (its setup whatever it is). */
  isOff(root: string): boolean {
    if (!root || !this.isListed(root)) return false;
    try {
      return this.deps.switchedOn ? !this.deps.switchedOn(servedKey(root)) : false;
    } catch {
      return false;
    }
  }

  /** How `root` stands: "unlisted", "unset" (listed, not set up), "off" (listed, switched off) or "on" (served). A
   *  setup that can't be read reads "unset", as servedTarget then refuses. */
  async standing(root: string): Promise<QueueStanding> {
    if (!root || !this.isListed(root)) return "unlisted";
    if (this.isOff(root)) return "off";
    try {
      return (await this.setupOf(root)).setUp ? "on" : "unset";
    } catch {
      return "unset";
    }
  }

  /** The repo's merge setup, read from Git only when it may have changed: an answer stands while the refs it rests on
   *  (setupRefs, as stat stamps taken before Git is read, so a move during the read is never certified) stay put. Where
   *  they can't be stamped (a reftable repository, a folder with no `.git`), or the answer has no head (a failed read, a
   *  target with no commit), it stands `ttlMs` at most. A target first learned by this read isn't in its stamp: the
   *  next call reads once more with it. Never creates a queue. */
  setupOf(root: string): Promise<SetupOf> {
    const key = servedKey(root);
    const hit = this.cache.get(key);
    const stamp = this.stampOf(key, hit?.target);
    if (hit && (stamp !== null && hit.stamp !== null ? hit.stamp === stamp : this.now() - hit.at < (this.deps.ttlMs ?? 2000))) {
      servedWork.setupKept++;
      return hit.v;
    }
    servedWork.setupReads++;
    const git = this.deps.git ?? realGit;
    const v = (async (): Promise<SetupOf> => {
      const target = await resolveTarget(git, key, this.deps.definitionAt);
      const head = (await revParse(git, key, `refs/heads/${target}`)) ?? "";
      const at = head ? await this.deps.definitionAt(key, head) : { def: null, error: "no target" };
      const checks = this.deps.checksOf(at.def);
      const invalid = invalidOf(at);
      return { target, head, checks, tests: checksRunTests(at.def), ...(invalid ? { invalid } : {}), setUp: setUpOf(checks, invalid) };
    })();
    const entry: { at: number; stamp: string | null; target?: string; v: Promise<SetupOf> } = { at: this.now(), stamp, ...(hit?.target ? { target: hit.target } : {}), v };
    this.cache.set(key, entry);
    v.then(
      (s) => {
        entry.target = s.target;
        // No head: a read that failed or a branch with no commit, never kept past the brief bound.
        if (!s.head) entry.stamp = null;
      },
      () => {
        if (this.cache.get(key) === entry) this.cache.delete(key);
      },
    );
    if (this.cache.size > 200) for (const k of [...this.cache.keys()].slice(0, 100)) this.cache.delete(k);
    return v;
  }

  private stampOf(root: string, target: string | undefined): string | null {
    try {
      return (this.deps.stamp ?? gitRefsStamp)(root, setupRefs(target));
    } catch {
      return null;
    }
  }

  /** The target the queue lands `root` into when it serves `root`; null: not served. */
  async servedTarget(root: string): Promise<string | null> {
    if (!root || !this.isListed(root) || this.isOff(root)) return null;
    try {
      const s = await this.setupOf(root);
      return s.setUp ? s.target : null;
    } catch {
      return null;
    }
  }

  async served(root: string): Promise<boolean> {
    return (await this.servedTarget(root)) !== null;
  }

  /** The queue serves `root` and its required checks run tests (al_1 q1). */
  async servedWithTests(root: string): Promise<boolean> {
    if (!(await this.served(root))) return false;
    try {
      return !!(await this.setupOf(root)).tests;
    } catch {
      return false;
    }
  }

  /** Every served root with its target, sorted (the file's content). */
  async servedRoots(): Promise<{ root: string; target: string }[]> {
    const out: { root: string; target: string }[] = [];
    // One Projects list for the whole pass, however many awaits it takes (each root's setup may read Git): as old as the
    // pass, as its answer is.
    const outer = this.listPinned;
    const list = this.listNow();
    this.listPinned = list;
    try {
      for (const root of list.roots) {
        const target = await this.servedTarget(root);
        if (target) out.push({ root, target });
      }
    } finally {
      if (this.listPinned === list) this.listPinned = outer;
    }
    return out;
  }

  /** The Merge Queue tab's view of a listed project the queue doesn't serve: no entries in line, `served: false`, its
   *  declared checks. A switched-off project's says `off` and keeps its Landed history from the records. Built from
   *  Git and the records alone: answering it makes no queue and writes no record (a4). */
  async bareView(root: string, now: number = this.now()): Promise<MergeQueueView> {
    const key = servedKey(root);
    const s = await this.setupOf(key);
    const off = this.isOff(key);
    const project = this.projectIdOf(key) ?? key;
    const target = (off ? await this.deps.plainTarget?.(key).catch(() => undefined) : undefined) ?? s.target;
    const empty = { v: 1 as const, project, root: key, target, entries: [], landed: [], heads: {}, machineTries: {}, seq: 0 };
    const kept = off ? (() => {
          try {
            return this.deps.recordsOf?.(key, { project, target }) ?? null;
          } catch {
            return null;
          }
        })() : null;
    // Off: only what landed shows (nothing waits in an off queue); its runs aren't read.
    const q = kept ? { ...empty, entries: kept.entries.filter((e) => e.state === "landed") } : empty;
    const v = buildView({ q, root: key, current: null, checks: s.checks, review: false, head: s.head, takesMs: null, now, readRun: () => null, served: false });
    return { ...v, ...(s.invalid ? { invalid: s.invalid } : {}), ...(off ? { off: true as const } : {}) };
  }

  /** Forget cached setups (a setup ran, or the list changed). */
  forget(root?: string): void {
    if (root) this.cache.delete(servedKey(root));
    else this.cache.clear();
    // The Projects list may have moved too (a project added, archived): the next question reads it again.
    this.listThisRun = null;
    this.listPinned = null;
  }
}

// ---- the file chats read ------------------------------------------------------------------------

const sameRoots = (a: ServedData["roots"], b: ServedData["roots"]): boolean =>
  a.length === b.length && a.every((x, i) => x.root === b[i]!.root && x.target === b[i]!.target);

function readRoots(file: string): ServedData["roots"] | null {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<ServedData>;
    return raw?.v === 1 && Array.isArray(raw.roots) ? raw.roots : null;
  } catch {
    return null;
  }
}

/** Write the served roots to `file` (tmp + rename, mode 0600) when they differ from what it holds; true: written. */
export function writeServedFile(file: string, roots: ServedData["roots"], now: () => number = Date.now): boolean {
  const sorted = [...roots].sort((a, b) => a.root.localeCompare(b.root) || a.target.localeCompare(b.target));
  const had = readRoots(file);
  if (had && sameRoots(had, sorted)) return false;
  mkdirSync(dirname(file), { recursive: true });
  const data: ServedData = { v: 1, at: new Date(now()).toISOString(), roots: sorted };
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 1)}\n`, { mode: 0o600 });
  renameSync(tmp, file);
  return true;
}

/** Keep `file` current: once now (awaited by the caller before ingest starts), then every `everyMs` and on refresh().
 *  A pass reads the Projects list (in memory), the switches (kept) and each listed root's ref stamps: it runs Git only
 *  for a root whose refs moved (ServedRule.setupOf), and touches the file only when the answer or the file changed. */
export function startServedWriter(
  rule: ServedRule,
  file: string,
  opts: { everyMs?: number; log?: (line: string) => void; onRoots?: (roots: ServedData["roots"], written: boolean) => void } = {},
): { refresh(): Promise<void>; stop(): void; first: Promise<void> } {
  let running: Promise<void> | null = null;
  let again = false;
  // What the file held after this writer's last look, with its stat: an unchanged answer over an unchanged file is
  // neither read nor written again (a file someone else changed or removed is read, and rewritten when it differs).
  let known: { roots: string; file: string } | null = null;
  const fileStamp = (): string => {
    try {
      const st = statSync(file, { bigint: true });
      return `${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`;
    } catch {
      return "absent";
    }
  };
  const pass = (): Promise<void> => {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        servedWork.passes++;
        const reads = servedWork.setupReads;
        const roots = await rule.servedRoots();
        const key = JSON.stringify([...roots].sort((a, b) => a.root.localeCompare(b.root) || a.target.localeCompare(b.target)));
        // Written whether or not anyone listens (an optional call would skip its arguments).
        const written = known?.roots === key && known.file === fileStamp() ? false : writeServedFile(file, roots);
        if (written) servedWork.fileWrites++;
        known = { roots: key, file: fileStamp() };
        // The idle read-out counts a pass that did work: Git read for a moved root, or the file written.
        if (written || servedWork.setupReads !== reads) noteTimerWork("merge queue served pass");
        opts.onRoots?.(roots, written);
      } catch (err) {
        (opts.log ?? console.warn)(`[merge-queue] served roots: ${err instanceof Error ? err.message : err}`);
      }
    })().finally(() => {
      running = null;
      if (again) {
        again = false;
        void pass();
      }
    });
    return running;
  };
  const first = pass();
  const t = setInterval(() => void pass(), opts.everyMs ?? idlePeriod(5000));
  t.unref?.();
  return {
    first,
    refresh: () => {
      rule.forget();
      return pass();
    },
    stop: () => clearInterval(t),
  };
}

// ---- the server's rule ----------------------------------------------------------------------------

let current: ServedRule | null = null;

/** The server's rule (wire.ts sets it at start; tests may stand one in). */
export function setServedRule(r: ServedRule | null): void {
  current = r;
}

async function defaultRule(): Promise<ServedRule> {
  if (current) return current;
  const [{ listProjects }, { definitionAt }, { checksOf }] = await Promise.all([import("../projects/spaces"), import("../project-services/deploy-recipe"), import("./checks")]);
  const { queueSwitch } = await import("./switch");
  current ??= new ServedRule({ listed: () => listProjects(), definitionAt: (root, ref) => definitionAt(root, ref), checksOf, switchedOn: (root) => queueSwitch().isOn(root) });
  return current;
}

/** The rule: `root` (a main checkout) is on the Projects list, its queue is switched on and its merge setup is done. */
export async function servedByQueue(root: string): Promise<boolean> {
  return (await defaultRule()).served(root);
}

/** The server's rule object (its setup and listing reads). */
export function servedRule(): Promise<ServedRule> {
  return defaultRule();
}

// ---- the chat's landing lines (a6): which repos land through the queue, said per turn ---------------

/** The lead-in of the landing lines in a chat's card note (card-note.ts adds it): never the user's words. */
export { LANDING_LINES_LEAD as LANDING_NOTE_LEAD } from "./card-note";

/** A served repo's landing line. */
export const servedLine = (root: string, target: string): string =>
  `Landing note for ${root}: branches reach ${target} only through Sova's merge queue. Never merge into ${target} yourself. When the user types "land it" or "merge it" here, commit what's left and call worktree land (it queues the branch; the queue checks and lands it). When a branch's work is finished and committed, mark it done with worktree done (naming in unchecked what you didn't verify) before telling them they can type "land it" or press Land; if you find a problem after, take the mark back with worktree undone.`;

/** Any other repo's landing line. */
export const unservedLine = (root: string): string =>
  `Landing note for ${root}: no merge queue here. Never ask the user to land or merge a branch, and never tell them what to type or press for it. When work on a branch is finished and committed, mark it done with worktree done, then end by saying where it is: the branch and its commits; if you find a problem after, take the mark back with worktree undone. When the user asks in their own words to merge a branch ("land it" included), commit what's left and merge it into the main branch yourself (worktree merge, or worktree land on their typed "land it").`;

export interface LandingNoteDeps {
  /** The main-checkout roots of the git repos a chat works in (its cwd's, its tracked worktrees'); null: a chat
   *  that gets no landing lines (the merge queue's own chats, an unknown session). */
  repos: (session: string) => Promise<string[] | null>;
  /** The served target of a root; null: not served (ServedRule.servedTarget). */
  targetOf: (root: string) => Promise<string | null>;
}

/**
 * Each chat's landing lines: one per repo it works in, said at its first note and again only when that repo's
 * answer changes (served ↔ not, or a new target). What was said is kept per chat in memory: after a server
 * restart each chat hears its lines once more.
 */
export class LandingNotes {
  private readonly said = new Map<string, Map<string, string>>();
  constructor(private readonly deps: LandingNoteDeps) {}

  async noteFor(session: string): Promise<string | null> {
    if (!session) return null;
    const repos = await this.deps.repos(session).catch(() => null);
    if (!repos?.length) return null;
    const had = this.said.get(session) ?? new Map<string, string>();
    const lines: string[] = [];
    for (const root of [...new Set(repos)].sort()) {
      const target = await this.deps.targetOf(root).catch(() => null);
      const key = target ? `served:${target}` : "plain";
      if (had.get(root) === key) continue;
      had.set(root, key);
      lines.push(target ? servedLine(root, target) : unservedLine(root));
    }
    this.said.delete(session);
    this.said.set(session, had);
    if (this.said.size > 2000) for (const k of [...this.said.keys()].slice(0, 500)) this.said.delete(k);
    return lines.length ? lines.join("\n") : null;
  }
}
