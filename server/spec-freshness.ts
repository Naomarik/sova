// The two numbers Land's confirm says where a branch's changed files carry promises (§chat.composer/land-confirm):
// how many of them were checked before this branch — their kept check (§tools.spec/kept-check) names a file state the
// branch replaced — and, as a number of its own, how many have no kept check at all. A caution, never a hold: nothing
// here reads or moves a landing's readiness, order or outcome.
//
// Read-only. The promises and their checks are read from the project's own spec (the main checkout's, since a check
// lands on the target branch); the branch's files at its head come from git, by object id, so no file's bytes are read.
// Once per (folder, head, base), kept for CACHE_MS so a readiness pass does not re-read a spec per tree on every tick.
import { readSpecFs } from "../pi-config/extensions/spec/core/layout.mjs";
import { readChecks, type KeptCheck } from "../pi-config/extensions/spec/core/checks.mjs";
import { execGit, linkedCheckoutOf, type GitRunner } from "./worktrees";

export interface SpecFreshness {
  /** Promises whose kept check names a file state this branch replaced. */
  checkedBefore: number;
  /** Promises its files carry with no kept check at all. */
  unchecked: number;
}

const SPEC = ".sova/spec";
const CACHE_MS = 60_000;
const CACHE_MAX = 200;
const kept = new Map<string, { at: number; value: Promise<SpecFreshness | undefined> }>();

/** The two numbers for a branch at `head`, or undefined when the project has no spec or the branch maps no promise. */
export function specFreshnessOf(dir: string, head: string, base?: string, git: GitRunner = execGit): Promise<SpecFreshness | undefined> {
  const key = `${dir}\0${head}\0${base ?? ""}`;
  const now = Date.now();
  const hit = kept.get(key);
  if (hit && now - hit.at < CACHE_MS) return hit.value;
  const value = read(dir, head, base, git).catch(() => undefined);
  if (kept.size >= CACHE_MAX) kept.delete(kept.keys().next().value!);
  kept.set(key, { at: now, value });
  return value;
}

/** The kept answers dropped (tests, and a spec written under a running server). */
export const forgetSpecFreshness = (): void => kept.clear();

async function read(dir: string, head: string, base: string | undefined, git: GitRunner): Promise<SpecFreshness | undefined> {
  // The spec as the target has it: the main checkout's, never the branch's own copy cut at its base.
  const checkout = linkedCheckoutOf(dir) ?? dir;
  const records = safeRecords(checkout);
  if (!records) return undefined;
  // The branch's own change: its head against the merge base with the branch it lands on (its parent without one).
  let from = `${head}^`;
  if (base) {
    const mb = await git(["merge-base", base, head], { cwd: dir });
    if (mb.code === 0 && mb.stdout.trim()) from = mb.stdout.trim();
  }
  const diff = await git(["diff", "--name-only", "-z", from, head], { cwd: dir });
  if (diff.code !== 0) return undefined;
  const changed = new Set(diff.stdout.split("\0").filter(Boolean));
  if (!changed.size) return undefined;
  const carried: { id: string; check: KeptCheck; files: string[] }[] = [];
  let unchecked = 0;
  const checks = readChecks(checkout, SPEC);
  for (const [id, rec] of records) {
    const own = (Array.isArray(rec?.code) ? rec.code : []).filter((p: unknown): p is string => typeof p === "string").map((p: string) => p.split("\\").join("/"));
    const files = own.filter((p: string) => changed.has(p));
    if (!files.length) continue;
    const check = checks.get(id);
    if (!check) { unchecked++; continue; }
    carried.push({ id, check, files });
  }
  if (!carried.length) return unchecked ? { checkedBefore: 0, unchecked } : undefined;
  // Each file as the branch has it, by object id: one ls-tree for all of them, and no bytes read.
  const paths = [...new Set(carried.flatMap((c) => c.files))];
  const oidAtHead = await objectIds(dir, head, paths, git);
  let checkedBefore = 0;
  for (const c of carried) if (c.files.some((p) => !covers(c.check, p, oidAtHead.get(p)))) checkedBefore++;
  // Neither number says anything: the branch maps promises, and every one of them is checked as it stands.
  return checkedBefore || unchecked ? { checkedBefore, unchecked } : undefined;
}

/** Whether a check still covers a file the branch changed: it kept the file's state at its commit, so the same bytes
    (the same object id) are still what it checked. Anything it can't show — no entry, no id, another state — is not
    covered. */
function covers(check: KeptCheck, path: string, now: string | null | undefined): boolean {
  const then = (Array.isArray(check.files) ? check.files : []).find((f) => f?.path === path);
  if (!then || then.state !== "present") return false;
  // An older check kept the digest but no object id: the bytes can't be compared without reading them again, so it
  // does not count as covering the branch's change.
  return typeof then.oid === "string" && now === then.oid;
}

/** Each path's blob object id at `head`: Map(path → oid); a path that isn't there is absent from the map. */
async function objectIds(dir: string, head: string, paths: readonly string[], git: GitRunner): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!paths.length) return out;
  const r = await git(["ls-tree", "-z", head, "--", ...paths], { cwd: dir });
  if (r.code !== 0) return out;
  for (const entry of r.stdout.split("\0").filter(Boolean)) {
    const [meta, path] = entry.split("\t");
    const [, type, oid] = (meta ?? "").split(" ");
    if (type === "blob" && path) out.set(path, oid!);
  }
  return out;
}

/** The spec's records, or null when there is none to read them from (no spec, an unreadable, refused or mixed one). */
function safeRecords(root: string): [string, Record<string, unknown>][] | null {
  try {
    const s = readSpecFs(root, SPEC);
    if (s.state !== "present" || s.problems?.length || !s.records) return null;
    return Object.entries(s.records as Record<string, Record<string, unknown>>);
  } catch {
    return null;
  }
}
