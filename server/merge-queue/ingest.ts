import { existsSync, type FSWatcher, mkdirSync, readFileSync, renameSync, watch, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { type GoAhead, readLanding } from "../../pi-config/extensions/worktrees/landing.ts";
import { readStore, writeJsonStore } from "../state-file";
import { type Git, realGit, revParse } from "./guard";
import { MergeFailure, type ProjectQueue } from "./queue";
import { NOT_SERVED } from "./served";
import type { StepKind, TypedLanding, TypedWord, UsedStep } from "./typed-word";

/**
 * The user's "land it" typed in a branch's own chat reaches the queue here. The `worktree` tool's `land` writes a
 * go-ahead (`by: "owner-chat"`) to `<state>/landing.json`, but a record is only a claim: anything that can write the
 * file can write one. The queue checks the named chat's saved conversation (`verify`, typed-word.ts): the tool's own
 * result for that branch and commit is there and the user's own newest message before it typed the go-ahead, in a
 * chat working on that branch (not a worker or a queue chat). Only then is it queued as `merge.add` with
 * `by: "typed"` at exactly that commit, with the flags the message says (the record's are ignored), and each such
 * step (kind, branch, commit, the user message) is taken once, ever: a used step is kept in its own uncapped store.
 * The tool writes its record before its result reaches the file, so a record without its step waits, re-checked each
 * pass, until PENDING_MS after its own `at` (a restart resumes from there), then is refused once. Go-aheads older
 * than the first read are never taken (the file holds months of records from before the queue). A refusal is told to
 * that chat's agent, and logged with the session and the reason.
 *
 * A go-ahead covering several branches is one record and one step: the chat works on each, each is in the same
 * project, and the set and its order are the tool result's (the user's words over it), never the record's. It is queued
 * whole or not at all (`addSet`): one branch the queue can't take and none is, the chat told which and why.
 *
 * A chat's reorder (`by: "chat-reorder"`) comes in the same way: its own `worktree reorder` result in its saved
 * conversation (`verifyReorder`), taken once, and the queue moves only that chat's waiting branches among the places
 * they already hold (`reorder`).
 */

/** Why the conversation doesn't show the user's typed word (the verifier's answers; ingest adds "used already" and
 *  "timed out"). */
export type TypedRefusal = "no session" | "worker" | "queue chat" | "check chat" | "not this branch's chat" | "no result" | "not typed" | "sent" | "not done";

/** `steps`: one per branch of a set; `landing`: the set in landing order and its order (absent: one branch, as said
 *  before sets). `branches`: the ones a refusal names (not marked done). */
export type TypedCheck = { ok: true; step: UsedStep; word: TypedWord; steps?: UsedStep[]; landing?: TypedLanding } | { ok: false; why: TypedRefusal; sentBy?: string; branches?: string[] };

/** A reorder's check: the new order and its order, from the chat's own result. */
export type ReorderCheck = { ok: true; step: UsedStep; reorder: TypedLanding } | { ok: false; why: "no session" | "worker" | "queue chat" | "check chat" | "not this branch's chat" | "no result" | "one branch" };

/** How long after its own `at` a record waits for its step to reach the chat's file. */
export const PENDING_MS = 30_000;

export interface IngestDeps {
  /** landing.json. */
  file: string;
  /** Where the seen keys are kept. */
  seenFile: string;
  /** The main checkouts a go-ahead's branch is looked for in (Projects list and recorded roots alike): the one
   *  holding it decides, and `served` says whether the queue takes it there. */
  roots: () => string[] | Promise<string[]>;
  /** The served rule (served.ts): a go-ahead in a root it doesn't serve is refused (NOT_SERVED) and never queued. */
  served: (root: string) => Promise<boolean>;
  /** The main checkout of the repo a chat works in (its cwd's); null: unknown. When no root holds a go-ahead's
   *  commit, this tells a served repo's moved branch (amended, rebased) from a repo the queue doesn't serve. */
  repoOf: (session: string) => Promise<string | null>;
  queue: (root: string) => Promise<ProjectQueue>;
  git?: Git;
  /** Whether the record's chat shows the user typed it (typed-check.ts `liveTypedCheck`): required, nothing passes
   *  without it. `root` is the main checkout holding the branch. */
  verify: (g: GoAhead, root: string) => Promise<TypedCheck>;
  /** Whether the record's chat shows its own reorder (typed-check.ts `liveReorderCheck`). Absent: every reorder is
   *  refused. */
  verifyReorder?: (g: GoAhead, root: string) => Promise<ReorderCheck>;
  /** Where the steps already taken are kept (default `typed-steps.json` beside `seenFile`). */
  usedFile?: string;
  /** Tell the chat a typed go-ahead couldn't be queued. */
  refused?: (session: string, text: string) => void;
  log?: (line: string) => void;
  now?: () => number;
}

/** A served repo's go-ahead whose commit is no longer on its branch. */
export const movedWords = (branch: string): string => `that commit is no longer the head of ${branch}. Type "land it" again to land its new head.`;

/** What a chat hears when its record's step isn't in its conversation (or was taken already). */
export const notTypedWords = (branch: string, commit: string): string =>
  `${branch} at ${commit.slice(0, 7)} couldn't be queued to land: Sova found no "land it" typed by the user in this chat for that commit. They can type it here again, or press Land.`;

const keyOf = (g: GoAhead) => (g.by === "chat-reorder" ? `reorder@${g.id}` : `${g.branch}@${g.commit}@${g.at}`);

/** "feat/a, feat/b and feat/c". */
const listed = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** What a chat hears when its set's branches aren't all marked done (q5). */
export const notDoneWords = (all: readonly string[], notDone: readonly string[]): string =>
  `None of ${listed(all)} was queued to land: ${listed(notDone)} ${notDone.length === 1 ? "isn't" : "aren't"} marked done. A go-ahead for several branches covers only the ones this chat marked done: call worktree done on ${notDone.length === 1 ? "it" : "each"} once its work is finished, then worktree land again (or leave ${notDone.length === 1 ? "it" : "them"} out and say why).`;

/** What a chat hears when its reorder can't be done. */
export const reorderRefusedWords = (why: string): string => `Sova's merge queue didn't reorder your branches: ${why.replace(/\.+$/, "")}. The line is as it was.`;

/** The steps taken, uncapped, any kind. Never reset by the seen file going missing. */
interface UsedSteps {
  v: 1;
  steps: UsedStep[];
}
const KINDS: readonly StepKind[] = ["land", "reorder"];
const isUsedStep = (v: unknown): v is UsedStep => {
  const s = v as Partial<UsedStep> | null;
  return !!s && typeof s === "object" && KINDS.includes(s.kind as StepKind) && typeof s.branch === "string" && typeof s.commit === "string" && typeof s.message === "string";
};
/** The steps taken; null when the store can't be read (damaged, newer, unreadable: left in place, every step refused). */
function readUsed(file: string): UsedStep[] | null {
  const r = readStore<UsedSteps>(
    file,
    (raw) => {
      const o = raw as Partial<UsedSteps> | null;
      if (!o || typeof o !== "object" || !Array.isArray(o.steps)) return { ok: false, why: "not a steps list" };
      if (o.v !== 1) return typeof o.v === "number" && o.v > 1 ? { ok: false, why: `version ${o.v}`, newer: true } : { ok: false, why: "no version" };
      const steps = o.steps.filter(isUsedStep);
      return { ok: true, value: { v: 1, steps }, dropped: o.steps.length - steps.length };
    },
    { quarantine: false, label: "merge-queue typed steps" },
  );
  return r.state === "missing" ? [] : r.state === "ok" ? r.value.steps : null;
}
const sameStep = (a: UsedStep, b: UsedStep) => a.kind === b.kind && a.branch === b.branch && a.commit === b.commit && a.message === b.message;

interface Seen {
  v: 1;
  keys: string[];
}

function readSeen(file: string): Seen | null {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Seen;
    return raw?.v === 1 && Array.isArray(raw.keys) ? raw : null;
  } catch {
    return null;
  }
}
function writeSeen(file: string, s: Seen): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ v: 1, keys: s.keys.slice(-1000) })}\n`);
  renameSync(tmp, file);
}

/** Which project holds `branch` at `commit` (the branch exists there and contains the commit). */
async function projectOfGoAhead(git: Git, roots: string[], g: GoAhead): Promise<string | null> {
  for (const root of roots) {
    if (!existsSync(root)) continue;
    const tip = await revParse(git, root, `refs/heads/${g.branch}`);
    if (!tip) continue;
    if (tip === g.commit || (await git(["merge-base", "--is-ancestor", g.commit, tip], root)).code === 0) return root;
  }
  return null;
}

/** One pass: queue every new typed go-ahead the chat's conversation bears out. Answers what it did, one line each. */
export async function ingestOnce(deps: IngestDeps, report: { waiting: number } = { waiting: 0 }): Promise<string[]> {
  report.waiting = 0;
  const git = deps.git ?? realGit;
  const now = deps.now ?? Date.now;
  const usedFile = deps.usedFile ?? join(dirname(deps.seenFile), "typed-steps.json");
  const data = readLanding(deps.file);
  const typed = data.goAheads.filter((g) => g.by === "owner-chat" || g.by === "chat-reorder");
  const seen = readSeen(deps.seenFile);
  if (!seen) {
    // The first read: everything already there is from before the queue.
    writeSeen(deps.seenFile, { v: 1, keys: typed.map(keyOf) });
    return [];
  }
  const known = new Set(seen.keys);
  const fresh = typed.filter((g) => !known.has(keyOf(g)));
  if (!fresh.length) return [];
  const did: string[] = [];
  const roots = await deps.roots();
  // A record is marked seen only once it is queued or finally refused; one waiting for its step stays unmarked. The
  // marks are on disk before anything is told or queued, so a restart never does either twice.
  let dirty = false;
  const done = (g: GoAhead) => {
    seen.keys.push(keyOf(g));
    dirty = true;
  };
  const flush = () => {
    if (dirty) writeSeen(deps.seenFile, seen);
    dirty = false;
  };
  const tell = (session: string | undefined, text: string) => {
    flush();
    if (session) deps.refused?.(session, text);
  };
  try {
    for (const g of fresh) await one(g);
  } finally {
    flush();
  }
  // What is still unmarked waits for something outside landing.json (its chat's tool result, its step).
  const marked = new Set(seen.keys);
  report.waiting = fresh.filter((g) => !marked.has(keyOf(g))).length;
  return did;

  async function one(g: GoAhead): Promise<void> {
    if (g.by === "chat-reorder") return reorder(g);
    if (g.set && g.set.length > 1) return several(g, g.set);
    const sha = g.commit.slice(0, 7);
    const refuse = (why: string) => {
      done(g);
      did.push(`typed go-ahead for ${g.branch} at ${sha} from session ${g.session ?? "(none)"} refused: ${why}`);
      tell(g.session, notTypedWords(g.branch, g.commit));
    };
    // No chat named: no conversation could show it (and nobody to tell).
    if (!g.session) return refuse("no session");
    const root = await projectOfGoAhead(git, roots, g);
    if (!root) {
      done(g);
      // The chat's own repo decides what it hears: a served one's branch moved past the commit; any other merges plainly.
      const repo = await deps.repoOf(g.session!).catch(() => null);
      const moved = !!repo && (await deps.served(repo).catch(() => false));
      did.push(`typed go-ahead for ${g.branch} at ${sha}: no project holds it${moved ? ` (${repo}: the branch moved)` : ""}`);
      return tell(g.session, `${g.branch} at ${sha} couldn't be queued to land: ${moved ? movedWords(g.branch) : `${NOT_SERVED}.`}`);
    }
    if (!(await deps.served(root).catch(() => false))) {
      done(g);
      did.push(`typed go-ahead for ${g.branch} at ${sha} refused: ${NOT_SERVED} (${root})`);
      return tell(g.session, `${g.branch} at ${sha} couldn't be queued to land: ${NOT_SERVED}.`);
    }
    const check: TypedCheck = await deps.verify(g, root).catch((err) => {
      (deps.log ?? console.warn)(`[merge-queue] typed go-ahead for ${g.branch} at ${sha}: the check failed: ${err instanceof Error ? err.message : err}`);
      return { ok: false, why: "no result" } as const;
    });
    if (!check.ok) {
      if (check.why === "no result") {
        // The tool writes its record first and its result after: wait for it, until PENDING_MS past the record's `at`.
        const at = Date.parse(g.at);
        if (Number.isFinite(at) && now() < at + PENDING_MS) return;
        return refuse("timed out (no worktree land result for that commit in its conversation)");
      }
      return refuse(check.why === "sent" ? `sent by ${check.sentBy ?? "another sender"}` : check.why);
    }
    if (!take(g, [check.step], refuse)) return;
    const w = check.word;
    try {
      const q = await deps.queue(root);
      const { entry, changed } = await q.add({
        branch: g.branch,
        commit: g.commit,
        by: "typed",
        at: g.at,
        ...(g.session ? { session: g.session, chat: g.session } : {}),
        ...(w.withoutSpecs ? { withoutSpecs: true } : {}),
        ...(w.withoutReview ? { withoutReview: true } : {}),
        ...(w.via ? { via: w.via } : {}),
        // "land it in strict order": the user's own word, never the chat's alone (typed-word.ts).
        ...(check.landing?.order === "strict" ? { order: "strict" as const } : {}),
      });
      did.push(`${changed ? "queued" : "already queued"} ${g.branch} at ${sha} (${entry.id})${check.landing?.order === "strict" ? " in strict order" : ""} on the user's typed word`);
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      did.push(`typed go-ahead for ${g.branch} refused: ${why}`);
      if (err instanceof MergeFailure) tell(g.session, `${g.branch} at ${sha} couldn't be queued to land: ${why.replace(/\.+$/, "")}.`);
    }
  }

  /** The steps a verdict takes (one per branch of a set), once: null when one was taken already or the store fails. */
  function take(g: GoAhead, steps: UsedStep[], refuse: (why: string) => void): boolean {
    const used = readUsed(usedFile);
    if (!used) return (refuse("the store of steps taken can't be read"), false);
    if (steps.some((st) => used.some((u) => sameStep(u, st)))) return (refuse("used already"), false);
    try {
      // Taken before it is queued: a step counts once, whatever the queue answers.
      writeJsonStore(usedFile, { v: 1, steps: [...used, ...steps] });
    } catch (err) {
      return (refuse(`the store of steps taken can't be written (${err instanceof Error ? err.message : err})`), false);
    }
    done(g);
    flush();
    return true;
  }

  /** The project holding every branch of a set: one root for all, else null (or "split": in different ones). */
  async function rootOfSet(set: readonly { branch: string; commit: string }[], g: GoAhead): Promise<string | null | "split"> {
    let root: string | null = null;
    for (const b of set) {
      const r = await projectOfGoAhead(git, roots, { ...g, branch: b.branch, commit: b.commit });
      if (!r) return null;
      if (root && r !== root) return "split";
      root = r;
    }
    return root;
  }

  /** A go-ahead naming several branches: verified as one step, queued as one set, whole or not at all. */
  async function several(g: GoAhead, set: readonly { branch: string; commit: string }[]): Promise<void> {
    const names = set.map((b) => b.branch);
    const what = `typed go-ahead for ${names.join(", ")} from session ${g.session ?? "(none)"}`;
    const none = `None of ${listed(names)} was queued to land`;
    const refuse = (why: string, text = notTypedSetWords(names)) => {
      done(g);
      did.push(`${what} refused: ${why}`);
      tell(g.session, text);
    };
    if (!g.session) return refuse("no session");
    const root = await rootOfSet(set, g);
    if (root === "split") return refuse("its branches are in different projects", `${none}: they are in different projects, and one go-ahead lands into one. Land each project's branches on their own.`);
    if (!root) {
      const repo = await deps.repoOf(g.session).catch(() => null);
      const moved = !!repo && (await deps.served(repo).catch(() => false));
      return refuse(`no project holds all of it${moved ? ` (${repo}: a branch moved)` : ""}`, `${none}: ${moved ? "a commit of the go-ahead is no longer the head of its branch. Land them again to land their new heads." : `${NOT_SERVED}.`}`);
    }
    if (!(await deps.served(root).catch(() => false))) return refuse(`${NOT_SERVED} (${root})`, `${none}: ${NOT_SERVED}.`);
    const check: TypedCheck = await deps.verify(g, root).catch((err) => {
      (deps.log ?? console.warn)(`[merge-queue] ${what}: the check failed: ${err instanceof Error ? err.message : err}`);
      return { ok: false, why: "no result" } as const;
    });
    if (!check.ok) {
      if (check.why === "no result") {
        const at = Date.parse(g.at);
        if (Number.isFinite(at) && now() < at + PENDING_MS) return;
        return refuse("timed out (no worktree land result for that set in its conversation)");
      }
      if (check.why === "not done") return refuse(`not marked done: ${(check.branches ?? []).join(", ")}`, notDoneWords(names, check.branches ?? []));
      return refuse(check.why === "sent" ? `sent by ${check.sentBy ?? "another sender"}` : check.why);
    }
    // The set and its order: the result's, the user's words over it (typed-word.ts), never the record's.
    // A check that names no landing order, or another set, is no step for this record: the order is never landing.json's.
    const landing = check.landing;
    if (!landing || landing.set.length !== set.length || !set.every((b) => landing.set.some((x) => x.branch === b.branch && x.commit === b.commit))) return refuse("no result (the check named no landing order for that set)");
    if (!take(g, check.steps ?? [check.step], (why) => refuse(why))) return;
    const w = check.word;
    try {
      const q = await deps.queue(root);
      const items = landing.set.map((b) => ({
        branch: b.branch,
        commit: b.commit,
        by: "typed" as const,
        at: g.at,
        session: g.session!,
        chat: g.session!,
        ...(w.withoutSpecs ? { withoutSpecs: true } : {}),
        ...(w.withoutReview ? { withoutReview: true } : {}),
        ...(w.via ? { via: w.via } : {}),
      }));
      const { entries, changed } = await q.addSet(items, { order: landing.order === "strict" ? "in-order" : "any" });
      did.push(`${changed ? "queued" : "already queued"} ${landing.set.map((b, i) => `${i + 1}. ${b.branch} at ${b.commit.slice(0, 7)}`).join(", ")} (${entries.map((e) => e.id).join(", ")}) ${landing.order === "strict" ? "in order" : "in any order"} on the user's typed word`);
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      did.push(`${what} refused: ${why}`);
      if (err instanceof MergeFailure) tell(g.session, /None of /.test(why) ? why : `${none}: ${why.replace(/\.+$/, "")}.`);
    }
  }

  /** A chat's reorder of its own waiting branches. */
  async function reorder(g: GoAhead): Promise<void> {
    const set = g.set ?? [{ branch: g.branch, commit: g.commit }];
    const what = `reorder ${g.id} of ${set.map((b) => b.branch).join(", ")} from session ${g.session ?? "(none)"}`;
    const refuse = (why: string, text?: string) => {
      done(g);
      did.push(`${what} refused: ${why}`);
      if (text) tell(g.session, text);
    };
    if (!g.session) return refuse("no session");
    if (!deps.verifyReorder) return refuse("no reorder check");
    // The branches are matched by name in the queue (its own waiting entries): any project holding them by name.
    let root: string | null = null;
    for (const r of roots) {
      if (!existsSync(r)) continue;
      const all = await Promise.all(set.map((b) => revParse(git, r, `refs/heads/${b.branch}`)));
      if (all.every(Boolean)) {
        root = r;
        break;
      }
    }
    if (!root || !(await deps.served(root).catch(() => false))) return refuse(NOT_SERVED, reorderRefusedWords(`${NOT_SERVED}`));
    const check: ReorderCheck = await deps.verifyReorder(g, root).catch(() => ({ ok: false, why: "no result" }) as const);
    if (!check.ok) {
      if (check.why === "no result") {
        const at = Date.parse(g.at);
        if (Number.isFinite(at) && now() < at + PENDING_MS) return;
        return refuse("timed out (no worktree reorder result with that id in its conversation)", reorderRefusedWords("Sova found no worktree reorder of yours for it in this chat"));
      }
      if (check.why === "one branch") return refuse("one branch", reorderRefusedWords("a reorder names two of your waiting branches or more; only the user's own word makes one branch hold the line"));
      return refuse(check.why, reorderRefusedWords("only the chat working on those branches reorders them"));
    }
    if (!take(g, [check.step], (why) => refuse(why))) return;
    try {
      const q = await deps.queue(root);
      const { moved } = await q.reorder(g.session, { branches: check.reorder.set.map((b) => b.branch), ...(check.reorder.order ? { order: check.reorder.order === "strict" ? ("in-order" as const) : ("any" as const) } : {}) });
      did.push(`${moved ? "reordered" : "nothing to move for"} ${check.reorder.set.map((b) => b.branch).join(", ")}${check.reorder.order ? ` (${check.reorder.order === "strict" ? "in order" : "any order"})` : ""} for session ${g.session}`);
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      did.push(`${what} refused: ${why}`);
      if (err instanceof MergeFailure) tell(g.session, reorderRefusedWords(why));
    }
  }
}

/** What a chat hears when its set's step isn't in its conversation (or was taken already). */
export const notTypedSetWords = (names: readonly string[]): string =>
  `None of ${listed(names)} was queued to land: Sova found no "land it" typed by the user in this chat for exactly those commits. They can type it here again, or press Land on each.`;

/**
 * The queue's door for typed go-aheads: landing.json is read when it is written (its folder is watched for its name)
 * and when asked; every `everyMs` only while a go-ahead it read still waits (for its chat's tool result or its step).
 * Where the folder can't be watched, every `everyMs` as before.
 */
export function startIngest(deps: IngestDeps, everyMs = 2000): { poke(): void; stop(): void; polling(): boolean } {
  let busy = false;
  let again = false;
  let stopped = false;
  let t: ReturnType<typeof setInterval> | null = null;
  let watcher: FSWatcher | null = null;
  const report = { waiting: 0 };
  const arm = (wanted: boolean) => {
    if (wanted && !t && !stopped) {
      t = setInterval(pass, everyMs);
      t.unref?.();
    } else if (!wanted && t) {
      clearInterval(t);
      t = null;
    }
  };
  const pass = () => {
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    void ingestOnce(deps, report)
      .then((did) => {
        for (const d of did) (deps.log ?? console.log)(`[merge-queue] ${d}`);
      })
      .catch((err) => (deps.log ?? console.warn)(`[merge-queue] ingest failed: ${err instanceof Error ? err.message : err}`))
      .finally(() => {
        busy = false;
        arm(!watcher || report.waiting > 0);
        if (again) {
          again = false;
          pass();
        }
      });
  };
  try {
    const name = basename(deps.file);
    mkdirSync(dirname(deps.file), { recursive: true });
    watcher = watch(dirname(deps.file), { persistent: false }, (_e, n) => {
      if (n === null || String(n) === name) pass();
    });
    watcher.on("error", () => {
      watcher?.close();
      watcher = null;
      arm(true);
    });
  } catch {
    watcher = null;
  }
  pass();
  return {
    poke: pass,
    stop: () => {
      stopped = true;
      watcher?.close();
      watcher = null;
      arm(false);
    },
    polling: () => t !== null,
  };
}
