import { execFile } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DocsPreview } from "./ready-to-land";
import { DRAFT_NAME, draftNamesIn, draftsFingerprint } from "./spec-drafts-state";
import { queueTargetOfTree } from "./worktrees";
import { mainBranch } from "../pi-config/extensions/worktrees/git.ts";
import { type GitRun, ownDrafts } from "../pi-config/extensions/worktrees/own-drafts.ts";

/**
 * Sova's try of a head's drafts the way the landing will (§chat.worktrees/ready-to-land): readiness reads it for a
 * finished branch, and the merge queue for a branch sent back for its drafts (Land comes back at the same commit once
 * they read clean). One cache for both, per tree, head and drafts hash.
 */

const DRAFT_TOOL = join(dirname(fileURLToPath(import.meta.url)), "..", "pi-config", "extensions", "spec", "core", "sova-spec-draft.mjs");
const PREVIEW_TIMEOUT_MS = 60_000;
const previews = new Map<string, { result?: DocsPreview; waiters: (() => void)[] }>();

/** The draft tool's `land --commit <head> --draft <each of the branch's own>` without writing (an old draft the target
    carries is never tried: ownDraftsOf), in a process of its own (at most a minute), cached per
    tree, head, drafts hash and the drafts folder's content (notes included); a tool that fails or gives no answer is a problem, so a head never lands untried.
    `again`: a try of its own that starts now, whatever is known or under way: one made while a chat worked may have failed
    by itself, or on the branch's current spec as it stood then, which the key leaves out. Until it answers, the answer
    before it stands for others. */
export function previewDocs(dir: string, head: string, hash: string, done: () => void, again?: true): DocsPreview | "pending" {
  // The drafts' hash leaves draft.json out (its notes and evidence): a fix that only records a note is tried again too.
  const key = `${dir}\n${head}\n${hash}\n${draftsFingerprint(dir) ?? ""}`;
  const hit = previews.get(key);
  if (hit?.result && !again) return hit.result;
  if (hit && !again) {
    hit.waiters.push(done);
    return "pending";
  }
  const entry: { result?: DocsPreview; waiters: (() => void)[] } = { ...(hit?.result ? { result: hit.result } : {}), waiters: [done] };
  previews.set(key, entry);
  if (previews.size > 300) previews.delete(previews.keys().next().value as string);
  const finish = (result: DocsPreview) => {
    entry.result = result;
    for (const w of entry.waiters.splice(0)) {
      try { w(); } catch {}
    }
  };
  // Only the branch's own drafts are tried (al_1 q1): an old draft the target carries, inherited or even edited, is
  // never the branch's to land, so it never holds or answers for it (worktrees/own-drafts.ts).
  void ownDraftsOf(dir, head).then((own) => {
    if (!own.length) return finish({ drafts: [], added: [], changed: [], problems: [] });
    execFile(process.execPath, [DRAFT_TOOL, "land", "--commit", head, ...own.flatMap((n) => ["--draft", n]), "--by", "Sova's try at readiness", "--verification", "readiness preview", "--root", dir, "--json"],
      { timeout: PREVIEW_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, NO_COLOR: "1" } }, (err, stdout) => finish(previewOf(String(stdout ?? ""), err)));
  }, (err: unknown) => finish({ drafts: [], added: [], changed: [], problems: [`Sova couldn't tell the branch's own drafts (${err instanceof Error ? err.message.split("\n")[0] : String(err)})`] }));
  return "pending";
}

/** The git a preview reads with: by argument list, in `cwd`. */
const git: GitRun = (args, cwd) =>
  new Promise((done) => {
    execFile("git", args, { cwd, timeout: 30_000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } }, (err, stdout) =>
      done({ code: err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 1) : 0, stdout: String(stdout ?? "") }));
  });

/** The branch's own drafts in `dir` at `head`, by the one rule (own-drafts.ts), against the branch it lands on (the
 *  main-branch rule, worktrees/git.ts mainBranch). No target branch: every draft (nothing to tell them apart by). */
export async function ownDraftsOf(dir: string, head: string): Promise<string[]> {
  // Only folders named as drafts are (the tool refuses any other name; draftsHash and the approval skip them too).
  const names = (draftNamesIn(dir) ?? []).filter((n) => DRAFT_NAME.test(n));
  if (!names.length) return [];
  // The one main-branch rule (worktrees/git.ts mainBranch): the queue's target, else origin's HEAD, else master, else main.
  const t = await mainBranch(git, dir, queueTargetOfTree(dir) ?? undefined);
  return t ? ownDrafts(git, dir, { target: `refs/heads/${t}`, commit: head, names }) : names;
}

/** land's JSON answer → what would land, or why not. */
export function previewOf(stdout: string, err?: unknown): DocsPreview {
  let j: { exit?: number; drafts?: { name?: string; added?: string[]; changed?: string[]; removed?: string[] }[]; findings?: { draft?: string | null; id?: string | null; code?: string; message?: string }[] } | null = null;
  try { j = JSON.parse(stdout); } catch {}
  if (!j || typeof j.exit !== "number") return { drafts: [], added: [], changed: [], problems: [`Sova couldn't try the drafts (${err instanceof Error ? err.message.split("\n")[0] : "the draft tool gave no answer"})`] };
  const drafts = (j.drafts ?? []).map((d) => String(d.name));
  const added = (j.drafts ?? []).flatMap((d) => d.added ?? []);
  const changed = (j.drafts ?? []).flatMap((d) => [...(d.changed ?? []), ...(d.removed ?? [])]);
  const problems = j.exit === 0 ? [] : (j.findings ?? []).map((f) => `${f.id ?? (f.draft ? `draft ${f.draft}` : f.code ?? "a draft")}${f.draft && f.id ? ` (draft ${f.draft})` : ""}: ${f.message ?? f.code ?? "refused"}`);
  return { drafts, added, changed, problems: j.exit !== 0 && !problems.length ? ["the draft tool refused the landing"] : problems };
}
