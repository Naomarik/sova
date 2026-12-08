/**
 * The optional regenerate step (§app.merge-queue/regenerate): a conflict confined to the files the TARGET's definition
 * declares regenerated (`merge.regenerate.paths`) settles itself. The merge takes the target's side of those files and
 * is finished; setup and the install run as in every run (so the command sees the branch's dependencies); then the
 * project's one command rebuilds them. Its result is kept only when it exited 0, nothing is left unmerged, and nothing
 * outside the declared paths changed; it is folded into the merge commit. Anything else: the run ends at the conflict
 * as it always did, with this step's log. A conflict holding any other file is never touched here (q5: no mixed
 * conflicts). The queue knows nothing of any project's files: only the globs the definition names.
 */
import { cpSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { ProjectDef } from "../../shared/project-contract";
import { globMatches, render } from "../../shared/project-contract";
import { NO_BACKGROUND_CLEANUP } from "../git-no-background";
import { type CopyScope, envOf, templateVarsOf } from "./checks";
import { copyGit, type CopyLockOpts, gitOut, gitProc, STOP_GRACE_MS } from "./copy";
import { runInLimit } from "./cpu-limit";
import { conflictsBetween } from "./conflicts";
import { nonDraftConflicts } from "../../pi-config/extensions/worktrees/own-drafts.ts";

export const REGENERATE_STEP_ID = "regenerate";
export const REGENERATE_STEP_LABEL = "Regenerate conflicted files";
/** The environment variable naming the paths the command regenerates, one per line. */
export const REGENERATE_ENV = "SOVA_REGENERATE_PATHS";

/**
 * The conflicted files the regenerate step settles: `files` (spec drafts already left out) when there is at least one
 * and EVERY one matches the definition's `merge.regenerate.paths`; else null (no step, today's path). Pure.
 */
export function regenerable(def: Pick<ProjectDef, "merge"> | null | undefined, files: readonly string[]): string[] | null {
  const r = def?.merge?.regenerate;
  if (!r || !files.length) return null;
  return files.every((f) => globMatches(r.paths, f)) ? [...files] : null;
}

/**
 * Read before a run or at a Land, in the main repository (no work tree touched): the files merging `commit` onto `base`
 * conflicts in, when the conflict is one the regenerate step settles (spec drafts left out, every other file matching
 * the definition's paths); else null (no conflict, another file in it, no regenerate key, or git couldn't say).
 */
export async function regenerableBetween(root: string, def: Pick<ProjectDef, "merge"> | null | undefined, base: string, commit: string): Promise<string[] | null> {
  if (!def?.merge?.regenerate) return null;
  const c = await conflictsBetween(root, base, commit, 60_000);
  return "files" in c ? regenerable(def, nonDraftConflicts(c.files)) : null;
}

/** "a.ts, b.ts", or the first four and a count. */
export const filesWords = (files: readonly string[]): string => `${files.slice(0, 4).join(", ")}${files.length > 4 ? ` and ${files.length - 4} more` : ""}`;

/** The landing note's words (MergeNote kind "regenerated"). */
export const regeneratedWords = (files: readonly string[]): string => `Conflicts in ${files.length} generated file${files.length === 1 ? "" : "s"} settled by regenerating them: ${filesWords(files)}`;

/**
 * In a merge stopped at a conflict, take the target's side (`base`) of each of `files`: its content there, or its
 * removal where the target has none. Each ends resolved in the index. → an error's words, or null.
 */
export async function takeTargetSide(copy: string, base: string, files: readonly string[], log: (s: string) => void, locks: CopyLockOpts): Promise<string | null> {
  for (const f of files) {
    const onTarget = (await gitProc(copy, ["cat-file", "-e", `${base}:${f}`])).code === 0;
    const r = onTarget ? await copyGit(copy, ["checkout", base, "--", f], { log, locks }) : await copyGit(copy, ["rm", "-f", "-q", "--ignore-unmatch", "--", f], { log, locks });
    if (r.code !== 0) return r.locked?.why ?? `taking ${base.slice(0, 7)}'s side of ${f} failed: ${r.out.trim().split("\n")[0] ?? ""}`;
  }
  return null;
}

/** The work tree as a tree object (tracked and untracked files, ignored ones left out), through a scratch index so
 *  the copy's own index is untouched. */
async function workTree(copy: string, index: string): Promise<string> {
  rmSync(index, { force: true });
  const env = { GIT_INDEX_FILE: index };
  // From a copy of the copy's own index (its file times spare git hashing every unchanged file again), else HEAD.
  let seeded = false;
  try {
    cpSync(await gitOut(copy, ["rev-parse", "--path-format=absolute", "--git-path", "index"]), index);
    seeded = true;
  } catch {
    /* no index to copy */
  }
  for (const args of [...(seeded ? [] : [["read-tree", "HEAD"]]), ["add", "-A", "--", "."]]) {
    const r = await gitProc(copy, args, { env });
    if (r.code !== 0) throw new Error(`git ${args[0]} failed: ${r.out.trim().split("\n")[0] ?? ""}`);
  }
  const w = await gitProc(copy, ["write-tree"], { env });
  if (w.code !== 0) throw new Error(`git write-tree failed: ${w.out.trim().split("\n")[0] ?? ""}`);
  return w.out.trim();
}

/** The paths two trees differ in. */
async function treeDiff(copy: string, a: string, b: string): Promise<string[]> {
  return (await gitOut(copy, ["diff-tree", "-r", "--name-only", "--no-renames", a, b])).split("\n").filter(Boolean);
}

export type RegenerateResult =
  /** Kept: `sha` the merge commit with the regenerated files folded in; `changed` the declared files that differed from
   *  the merge commit and went into it (as the checks see them). */
  | { kind: "kept"; sha: string; changed: string[] }
  /** Not kept: the run ends at the conflict as before; `why` says what went wrong (the step's detail). */
  | { kind: "fell-back"; why: string }
  | { kind: "aborted" };

/**
 * Run the command over `files` in the copy (at the concluded merge, after setup and the install), check what it did,
 * and fold the result into HEAD (`git commit --amend`: the merge, or its one commit). `log` is the step's log.
 */
export async function regenerate(o: { def: ProjectDef; scope: CopyScope; files: readonly string[]; runDir: string; ident: Record<string, string>; log: (s: string) => void; signal: AbortSignal; locks: CopyLockOpts; label: string }): Promise<RegenerateResult> {
  const decl = o.def.merge!.regenerate!;
  const { copy } = o.scope;
  const index = join(o.runDir, "regenerate.index");
  try {
    const before = await workTree(copy, index);
    const argv = [...decl.run.map((a) => render(a, templateVarsOf(o.def, o.scope))), ...o.files];
    o.log(`$ ${argv.join(" ")}\n${REGENERATE_ENV}=${o.files.join(" ")}\n`);
    const p = await runInLimit(argv, { cwd: copy, env: { ...envOf(o.def, o.scope, { step: REGENERATE_STEP_ID }), [REGENERATE_ENV]: o.files.join("\n") }, timeoutMs: decl.timeout * 1000, graceMs: STOP_GRACE_MS, signal: o.signal, log: o.log, label: o.label });
    if (p.aborted || o.signal.aborted) return { kind: "aborted" };
    if (p.timedOut) return { kind: "fell-back", why: `the command ran past its time limit (${decl.timeout} s)` };
    if (p.code !== 0) return { kind: "fell-back", why: `the command failed (exit ${p.code})` };
    const unmerged = (await gitProc(copy, ["diff", "--name-only", "--diff-filter=U"])).out.split("\n").filter(Boolean);
    if (unmerged.length) return { kind: "fell-back", why: `unmerged paths remain: ${filesWords(unmerged)}` };
    const after = await workTree(copy, index);
    // The guard is the command's own doing: against the tree after setup and the install, nothing outside the paths.
    const stray = (await treeDiff(copy, before, after)).filter((f) => !globMatches(decl.paths, f));
    if (stray.length) return { kind: "fell-back", why: `it changed files outside the regenerated paths: ${filesWords(stray)}` };
    // What is committed is what the checks will see: every declared file that differs from the merge commit, whether the
    // command rebuilt it or setup and the install already had (a codegen postinstall). Never only the command's own change.
    const changed = (await treeDiff(copy, await gitOut(copy, ["rev-parse", "HEAD^{tree}"]), after)).filter((f) => globMatches(decl.paths, f));
    o.log(changed.length ? `regenerated, as the checks will see them: ${changed.join(", ")}\n` : "the declared files are as the merge commit has them: the target's side stands\n");
    if (changed.length) {
      const add = await copyGit(copy, ["add", "-A", "--", ...changed], { log: o.log, locks: o.locks });
      if (add.code !== 0) return { kind: "fell-back", why: add.locked?.why ?? `staging the regenerated files failed: ${add.out.trim().split("\n")[0] ?? ""}` };
      const c = await copyGit(copy, [...NO_BACKGROUND_CLEANUP, "commit", "--amend", "--no-edit", "--no-verify", "--allow-empty", "--quiet"], { env: o.ident, log: o.log, locks: o.locks });
      if (c.code !== 0) return { kind: "fell-back", why: c.locked?.why ?? `folding the regenerated files into the merge failed: ${c.out.trim().split("\n")[0] ?? ""}` };
    }
    return { kind: "kept", sha: await gitOut(copy, ["rev-parse", "HEAD"]), changed };
  } catch (err) {
    return { kind: "fell-back", why: err instanceof Error ? err.message : String(err) };
  } finally {
    rmSync(index, { force: true });
  }
}

/**
 * A dry run's rehearsal (§app.project-setup/trial): on an up-to-date copy (after setup and the install), the command
 * over every tracked file matching the declared paths must exit 0 and change nothing, and the declared files must be
 * the committed ones. → ok, else the words.
 */
export async function rehearse(o: { def: ProjectDef; scope: CopyScope; runDir: string; log: (s: string) => void; signal: AbortSignal; label: string }): Promise<{ ok: true } | { ok: false; why: string } | { aborted: true }> {
  const decl = o.def.merge!.regenerate!;
  const { copy } = o.scope;
  const tracked = (await gitOut(copy, ["ls-files"])).split("\n").filter((f) => f && globMatches(decl.paths, f));
  o.log(`every tracked file the declared paths match: ${tracked.length ? tracked.join(", ") : "none"}\n`);
  const index = join(o.runDir, "regenerate.index");
  try {
    const before = await workTree(copy, index);
    const argv = [...decl.run.map((a) => render(a, templateVarsOf(o.def, o.scope))), ...tracked];
    o.log(`$ ${argv.join(" ")}\n`);
    const p = await runInLimit(argv, { cwd: copy, env: { ...envOf(o.def, o.scope, { step: REGENERATE_STEP_ID }), [REGENERATE_ENV]: tracked.join("\n") }, timeoutMs: decl.timeout * 1000, graceMs: STOP_GRACE_MS, signal: o.signal, log: o.log, label: o.label });
    if (p.aborted || o.signal.aborted) return { aborted: true };
    if (p.timedOut) return { ok: false, why: `The regenerate command ran past its time limit (${decl.timeout} s)` };
    if (p.code !== 0) return { ok: false, why: `The regenerate command fails (exit ${p.code})` };
    const after = await workTree(copy, index);
    const changed = await treeDiff(copy, before, after);
    if (changed.length) return { ok: false, why: `The regenerate command changes ${filesWords(changed)} on an up-to-date copy` };
    // As a landing commits it: the declared files as built after setup, the install and the command must be the
    // committed ones (setup may rebuild them itself, a codegen postinstall).
    const stale = (await treeDiff(copy, await gitOut(copy, ["rev-parse", "HEAD^{tree}"]), after)).filter((f) => globMatches(decl.paths, f));
    if (stale.length) return { ok: false, why: `${filesWords(stale)} as committed differ${stale.length === 1 ? "s" : ""} from what setup, the install and the regenerate command build` };
    return { ok: true };
  } catch (err) {
    return { ok: false, why: `The regenerate command couldn't be checked: ${err instanceof Error ? err.message : String(err)}` };
  } finally {
    rmSync(index, { force: true });
  }
}
