import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { MergeApproval, MergeRun } from "../../shared/merge-queue";
import { reviewRootAllowed } from "../../pi-config/extensions/spec/core/capture.mjs";
import { checkSpec, completeSpec, ensureSpec, finishSpec, type SpecWork, type SpecStatus } from "../spec-readiness";
import { locate, readIndex } from "../spec-proof";
import { writeJsonStore } from "../state-file";
import { type Git, revParse } from "./guard";
import { LANDED_DRAFTS_FILE, type LandedDraftsRecord } from "./landed-drafts";

type Source = { branch: string; commit: string; approval: MergeApproval; worktree?: string; session?: string };
export type QueueSpecGate = (work: SpecWork, start: boolean) => Promise<Pick<SpecStatus, "ready" | "required" | "reason" | "snapshot" | "generation" | "rows">>;
export const queueSpecGate: QueueSpecGate = async (work, start) => {
  // Never keep the queue's approval lock across a paid review. An existing proof is reconciled immediately;
  // otherwise the standing approval waits, and its ordinary fix timer checks again without buying another round.
  if (work.candidate?.final && start) return ensureSpec(work);
  const checked = await checkSpec(work);
  if (!start || !checked.required || checked.ready) return checked;
  const requested = await finishSpec(work);
  // Starting or joining a job is not a receipt, even if a prior generation was ready.
  return { ...requested, ready: false };
};
// The approved commit is immutable. Draft pins cover their spec files but not writer
// notes, locks or malformed entries. Notice those repairs without reading any files.
function draftHint(root: string) {
  const stamp = (path: string) => lstatSync(path, { throwIfNoEntry: false, bigint: true });
  const dir = join(root, ".sova/spec/drafts");
  for (const path of [join(root, ".sova"), join(root, ".sova/spec"), dir]) {
    if (!stamp(path)?.isDirectory()) return;
  }
  return readdirSync(dir, { withFileTypes: true }).map(entry => {
    const path = join(dir, entry.name);
    const note = entry.isDirectory() && reviewRootAllowed(path) && stamp(join(path, "draft.json"));
    return [entry.name, String(stamp(path)?.ctimeNs), note && String(note.ctimeNs)];
  });
}

// Only a reason to keep waiting, never a pass. A delivery can finish in the background,
// or a separate session may supply the missing checks via the project's proof book.
export function specWaitKey(work: SpecWork): string | undefined {
  try {
    const { marker, project } = locate(work);
    if (!marker || marker.status.ready) return;
    const { active, books } = readIndex();
    const receipts = active.filter(m => m.root === marker.root && m.receipt).map(m => m.receipt);
    const c = work.candidate;
    return digest(JSON.stringify([c?.source, c?.base, c?.approval, marker.epoch, marker.status.state, books[project], receipts, draftHint(marker.root)]));
  } catch { return; } // a missing or restored checkout must be checked again
}

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const binding = (e: Source) => digest(JSON.stringify([e.branch, e.commit, e.approval.at, e.approval.drafts?.hash, e.approval.drafts?.names, !!e.approval.withoutSpecs, !!e.approval.withoutReview]));

export function deliveryWork(project: string, target: string, e: Source, base: string, tip?: string): SpecWork {
  const withoutSpecs = !!e.approval.withoutSpecs;
  return {
    project, root: e.worktree ?? project, branch: e.branch, sessionId: e.session, target,
    required: !!e.approval.drafts, objectsOnly: !e.worktree,
    candidate: { root: project, head: tip ?? e.commit, source: e.commit, base, final: tip !== undefined,
      drafts: withoutSpecs ? [] : e.approval.drafts?.names ?? [], withoutSpecs, approval: binding(e) },
  };
}

export async function treeAt(git: Git, root: string, sha: string): Promise<string | null> {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)) return null;
  const r = await git(["rev-parse", "--verify", `${sha}^{tree}`], root);
  return r.code === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}

/** A push carries the branch, not the tested merge. Prove their equivalence against the exact remote target. */
export async function verifyPublishedTree(git: Git, root: string, remote: string, target: string, run: MergeRun, head: string, pushed: boolean): Promise<string | null> {
  const refs = await git(["ls-remote", remote, `refs/heads/${target}`, `refs/heads/${run.branch}`], root, { timeoutMs: 60_000 });
  const has = (name: string, sha: string) => refs.stdout.split("\n").includes(`${sha}\trefs/heads/${name}`);
  if (refs.code !== 0 || !has(target, run.base)) return `The host's ${target} moved or is unreadable. Check the branch again before publishing.`;
  if (pushed && !has(run.branch, head)) return `The published branch changed. Check it again before opening the request.`;
  const tree = run.tip && await treeAt(git, root, run.tip);
  const merged = await git(["merge-tree", "--write-tree", run.base, head], root);
  return tree && merged.code === 0 && merged.stdout.trim() === tree ? null : "The published branch would not produce the tested tree. Check the branch again.";
}

// Journal a binding to the actual tested tree, approvals, reviewed generation and promotion file before any move.
// This is bookkeeping evidence, never authority for a later move (which always goes back through the verifier).
const PREPARED = "spec-delivery.json";
function promotion(dir: string) {
  const file = join(dir, LANDED_DRAFTS_FILE);
  if (!existsSync(file)) return null;
  const bytes = readFileSync(file, "utf8");
  return { digest: digest(bytes), record: JSON.parse(bytes) as LandedDraftsRecord };
}
export async function prepareDelivery(git: Git, project: string, dir: string, e: Source, run: MergeRun, proof: Awaited<ReturnType<QueueSpecGate>>) {
  const tree = run.tip && await treeAt(git, project, run.tip);
  if (!tree || !run.tip || await revParse(git, project, run.tip) !== run.tip) throw new Error("The tested tip is missing.");
  const docs = promotion(dir);
  if (docs && (docs.record.commit !== run.tip || e.approval.withoutSpecs)) throw new Error("The tested docs do not match the approval.");
  const verified = proof.rows.filter(row => row.passed).map(row => [row.id, row.key]);
  writeJsonStore(join(dir, PREPARED), { version: 1, binding: binding(e), base: run.base, tip: run.tip, tree, docs: docs?.digest ?? null,
    required: proof.required, snapshot: proof.snapshot, generation: proof.generation, verified }, { durable: true, mode: 0o600 });
}

/** Confirm the actual target, including a host squash. The entire tree comparison binds deletions and generated
 * checks too. Neither publishing a branch nor finding matching draft text is a delivery. */
export async function confirmDelivery(git: Git, project: string, target: string, dir: string, e: Source, run: MergeRun, actual: string): Promise<boolean> {
  const path = join(dir, PREPARED);
  if (!existsSync(path)) return false;
  const p = JSON.parse(readFileSync(path, "utf8"));
  if (p.version !== 1 || p.binding !== binding(e) || p.base !== run.base || p.tip !== run.tip || !p.tree || p.tree !== await treeAt(git, project, actual)) return false;
  const docs = promotion(dir);
  if ((docs?.digest ?? null) !== p.docs) return false;
  if (docs && !e.approval.withoutSpecs) {
    const pins: Record<string, Record<string, string>> = Object.create(null);
    const keys = new Map<string, string>(p.verified);
    for (const [name, draft] of Object.entries(docs.record.drafts)) {
      if (!e.approval.drafts?.names.includes(name)) return false;
      pins[name] = Object.fromEntries(Object.entries(draft.pins ?? {}).filter(([id]) => !p.required || keys.has(id)));
    }
    writeJsonStore(join(dir, "spec-official.json"), { version: 1, actual, tree: p.tree, docs: p.docs, pins, verified: p.verified }, { durable: true, mode: 0o600 });
  }
  if (p.required && !e.approval.withoutSpecs && await revParse(git, project, `refs/heads/${e.branch}`) === e.commit) {
    const landed = new Map(Object.entries(docs?.record.drafts ?? {}).map(([name, draft]) => [name, draft.hash]));
    await completeSpec(deliveryWork(project, target, e, run.base, run.tip), p.generation, landed);
  }
  return true;
}
