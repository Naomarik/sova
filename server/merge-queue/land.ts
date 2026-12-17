import { readFileSync } from "node:fs";
import { NO_BACKGROUND_CLEANUP, noBackgroundCleanupEnv } from "../git-no-background";
import { type Git, isAncestor, revParse, statusArgs, worktreesOf } from "./guard";
import type { ScanFacts } from "../../shared/merge-queue";

/**
 * Moving the target, the only place the queue writes the project's repository outside its merge copy.
 *
 * Land: the target fast-forwards to exactly the tested tip, never anything else. Where the target is checked out (the
 * project's main folder, normally), preflight the two-tree checkout before the same compare-and-swap as a bare ref.
 * Never let `merge --ff-only` pick a different old target after the last check.
 */

export type LandResult =
  | { kind: "landed" }
  /** Our ref update succeeded. Never report this as a refusal to move or retry the move. */
  | { kind: "checkout-failed"; why: string }
  /** The checkout holding the target has uncommitted edits (or the ff was refused there): nothing moved. */
  | { kind: "dirty"; why: string; checkout: string }
  /** The target isn't where the run started: nothing moved by us. */
  | { kind: "moved"; head: string | null };

/** Whether `dir` has tracked uncommitted changes or an operation in progress; the reason, or null when clean. */
export async function dirtyWhy(git: Git, dir: string): Promise<string | null> {
  const st = await git(statusArgs("--porcelain", "--untracked-files=no"), dir);
  if (st.code !== 0) return `git status failed in ${dir}: ${st.stderr.trim().split("\n")[0] ?? ""}`;
  const files = st.stdout.split("\n").filter(Boolean);
  if (files.length) return `${dir} has uncommitted changes (${files.length} file${files.length === 1 ? "" : "s"}: ${files.slice(0, 3).map((l) => l.slice(3)).join(", ")}${files.length > 3 ? ", …" : ""})`;
  for (const ref of ["MERGE_HEAD", "REBASE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"]) {
    if (await revParse(git, dir, ref)) return `${dir} has a ${ref === "MERGE_HEAD" ? "merge" : ref === "REBASE_HEAD" ? "rebase" : ref === "CHERRY_PICK_HEAD" ? "cherry-pick" : "revert"} in progress`;
  }
  return null;
}

/** Where the target is checked out, if anywhere. */
export async function checkoutOf(git: Git, root: string, target: string): Promise<string | null> {
  return (await worktreesOf(git, root)).find((w) => w.branch === target)?.path ?? null;
}

/** The preconditions alone (nothing moves): the target is at `from`, and its checkout (if any) is clean. */
export async function canLand(git: Git, root: string, target: string, from: string): Promise<LandResult | null> {
  const head = await revParse(git, root, `refs/heads/${target}`);
  if (head !== from) return { kind: "moved", head };
  const co = await checkoutOf(git, root, target);
  if (co) {
    const why = await dirtyWhy(git, co);
    if (why) return { kind: "dirty", why, checkout: co };
  }
  return null;
}

/** Fast-forward `target` from `from` to `to`. Only a tested branch has a landing intent. */
export async function landTip(git: Git, root: string, target: string, from: string, to: string): Promise<LandResult> {
  const pre = await canLand(git, root, target, from);
  if (pre) return pre;
  if (!(await isAncestor(git, root, from, to))) return { kind: "moved", head: from };
  const co = await checkoutOf(git, root, target);
  const checkout = ["read-tree", "-u", "-m", from, to];
  if (co) {
    const dry = await git(["read-tree", "--dry-run", "-u", "-m", from, to], co);
    if (dry.code !== 0) return { kind: "dirty", why: `the fast-forward of ${co} was refused: ${(dry.stderr || dry.stdout).trim().split("\n")[0]}`, checkout: co };
  }
  const r = await git(["update-ref", "-m", "merge queue: land", `refs/heads/${target}`, to, from], root);
  if (r.code !== 0) return { kind: "moved", head: await revParse(git, root, `refs/heads/${target}`) };
  if (co) {
    // If the checkout changed after preflight, never reset it. Report the move even without a journal.
    if ((await git(["symbolic-ref", "--quiet", "HEAD"], co)).stdout.trim() !== `refs/heads/${target}` ||
        (await git(checkout, co)).code !== 0) {
      return { kind: "checkout-failed", why: `${target} moved to ${to.slice(0, 7)}, but its checkout at ${co} could not follow. Check the folder and reconcile it with ${target}.` };
    }
    // Its submodules follow (§app.merge-queue/project-shapes): the checkout was clean, so each stood at the commit `from`
    // records; left behind, the next landing would find the folder changed. Never forced: one the update can't move
    // stays as it is, and the next landing says so.
    if ((await git(["cat-file", "-e", `${to}:.gitmodules`], co)).code === 0) {
      await git([...NO_BACKGROUND_CLEANUP, "submodule", "update", "--init", "--recursive"], co, { timeoutMs: 600_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
    }
  }
  const head = await revParse(git, root, `refs/heads/${target}`);
  return head === to ? { kind: "landed" } : { kind: "moved", head };
}

/** A crash between the ref CAS and the checkout update leaves the old index behind. Only complete a provably
 * untouched old checkout; an edit or partial update is a recovery hold, never a reset. */
export async function recoverCheckout(git: Git, root: string, target: string, from: string, to: string): Promise<boolean> {
  const co = await checkoutOf(git, root, target);
  if (!co || !await dirtyWhy(git, co)) return true;
  for (const args of [["diff-index", "--cached", "--quiet", from, "--"], ["diff-files", "--quiet", "--"]]) {
    if ((await git(args, co)).code !== 0) return false;
  }
  if (await revParse(git, co, "HEAD") !== to || (await git(["symbolic-ref", "--quiet", "HEAD"], co)).stdout.trim() !== `refs/heads/${target}`) return false;
  return (await git(["read-tree", "-u", "-m", from, to], co)).code === 0 && !await dirtyWhy(git, co);
}

/** The first-parent commits `from..to` (what one landing adds to the target's line). */
export async function firstParents(git: Git, root: string, from: string, to: string): Promise<string[]> {
  const r = await git(["rev-list", "--first-parent", `${from}..${to}`], root);
  return r.code === 0 ? r.stdout.split("\n").filter(Boolean) : [];
}

// ---- push ---------------------------------------------------------------------------------------

export type PushResult = { state: "pushed"; sha: string } | { state: "not-pushed"; why: string; remote?: string; scan?: ScanFacts } | { state: "no-remote"; why: string };

/** The scan right before a push (§app.merge-queue/names-step): what the remote lacks, `<remote>..<tip>` (null: the remote has
 *  no such branch yet). Null: nothing found; otherwise the push is refused with its words and facts. */
export type PushScan = (remote: string | null, tip: string) => Promise<null | { why: string; facts?: ScanFacts }>;

/**
 * Push the target to the project's remote (origin, or merge.remote): fast-forward only (never forced), only when origin's target is an ancestor of the tip
 * and every first-parent commit between them is one the queue landed (an unpublished release commit on master is
 * never pushed by the queue), never while a push hold is on (a release in progress), never when the project says not
 * to push. The leak scan is a check of the run (the project's merge section), so a tip reaching here passed it.
 */
export async function pushTip(
  git: Git,
  root: string,
  target: string,
  tip: string,
  opts: { landed: ReadonlySet<string>; push?: boolean; holdFile?: string; remote?: string; scan?: PushScan },
): Promise<PushResult> {
  if (opts.push === false) return { state: "not-pushed", why: "the project doesn't push from the queue" };
  const to = opts.remote ?? "origin";
  const remotes = await git(["remote"], root);
  if (!remotes.stdout.split("\n").includes(to)) return { state: "no-remote", why: `no remote named ${to}` };
  if (opts.holdFile) {
    let hold: string | null = null;
    try {
      hold = readFileSync(opts.holdFile, "utf8").trim() || "a push hold is on";
    } catch {}
    if (hold) return { state: "not-pushed", why: `held: ${hold.split("\n")[0]}` };
  }
  const ls = await git(["ls-remote", to, `refs/heads/${target}`], root, { timeoutMs: 60_000 });
  if (ls.code !== 0) return { state: "not-pushed", why: `${to} can't be read: ${ls.stderr.trim().split("\n")[0] ?? ""}` };
  const remote = ls.stdout.split(/\s/)[0] || null;
  if (remote === tip) return { state: "pushed", sha: tip };
  if (remote) {
    if (!(await revParse(git, root, remote))) return { state: "not-pushed", why: `${to}'s ${target} (${remote.slice(0, 7)}) has commits this repository doesn't`, remote };
    if (!(await isAncestor(git, root, remote, tip))) return { state: "not-pushed", why: `${to}'s ${target} (${remote.slice(0, 7)}) isn't in ${target}'s history: never forced`, remote };
    const between = await firstParents(git, root, remote, tip);
    const foreign = between.filter((c) => !opts.landed.has(c));
    if (foreign.length) return { state: "not-pushed", why: `${target} has ${foreign.length} commit${foreign.length === 1 ? "" : "s"} the queue didn't land (${foreign[0]!.slice(0, 7)}${foreign.length > 1 ? ", …" : ""}): a release or a hand commit is pushed by its own owner`, remote };
  }
  const scanned = opts.scan ? await opts.scan(remote, tip) : null;
  if (scanned) return { state: "not-pushed", why: scanned.why, ...(remote ? { remote } : {}), ...(scanned.facts ? { scan: scanned.facts } : {}) };
  const r = await git(["push", "--porcelain", to, `${tip}:refs/heads/${target}`], root, { timeoutMs: 180_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...noBackgroundCleanupEnv() } });
  if (r.code !== 0) return { state: "not-pushed", why: `${to} refused the push: ${(r.stderr || r.stdout).trim().split("\n").filter((l) => !l.startsWith("To ")).slice(0, 2).join(" ")}`, ...(remote ? { remote } : {}) };
  return { state: "pushed", sha: tip };
}
