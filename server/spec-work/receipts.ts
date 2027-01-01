// What `land --write` made official with no merge queue: its own receipt, in the draft, counts as the landing of that
// draft's work once what it wrote is what the spec on the default branch says. By the hash of each claim, never by text.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { claimUnits, receiptClaims } from "../../pi-config/extensions/spec/core/official.mjs";
import { mainBranch } from "../../pi-config/extensions/worktrees/git.ts";
import type { FindingId, LandedLine } from "../../shared/spec-ledger";
import { storedDraftJson } from "../spec-drafts-state";
import { execGit, gitRunOf, queueTargetOfTree } from "../worktrees";
import { draftFolder, type HeldDraft } from "./held";

/** What one `land` left in the draft it landed (`promotions` in its draft.json). */
interface Receipt { at: string; ids: string[]; files: string[]; landing: { commit: string }; openFindings?: Record<string, [said: FindingId[], wrote: FindingId[]]> }
const strings = (v: unknown) => Array.isArray(v) && v.every((s) => typeof s === "string");
function isReceipt(v: unknown): v is Receipt {
  const r = v as Receipt | null;
  return typeof r?.at === "string" && /^[0-9a-f]{40,64}$/.test(r.landing?.commit ?? "") && strings(r.ids) && strings(r.files) && Object.keys(receiptClaims(r) ?? {}).length > 0;
}

/**
 * The landings this draft's receipts prove that `had`, the ones on its work's record, lack. One counts while the draft
 * still says each claim as it landed it, and the default branch's spec has each as it was written. The merge queue's own
 * receipt, known by its spec commit's trailer, is left to the queue, which knows when the user approved it.
 */
export async function landedByTool(held: HeldDraft, had: readonly LandedLine[]): Promise<Omit<LandedLine, "kind">[]> {
  const { root, draft } = held, dir = draftFolder(root, draft), all = storedDraftJson(dir)?.promotions, pins = new Map(held.promises.flatMap((p) => (p.pin ? [[p.id, p.pin] as const] : [])));
  const fresh = (Array.isArray(all) ? all : []).filter(isReceipt).filter((r) => {
    const mine = r.ids.filter((id) => pins.has(id));
    return mine.length > 0 && !had.some((l) => l.root === root && mine.every((id) => l.pins[id] === pins.get(id)));
  });
  if (!fresh.length) return [];
  const git = async (...args: string[]) => { const r = await execGit(args, { cwd: root }).catch(() => undefined); return r?.code === 0 ? r.stdout : undefined; };
  const target = await mainBranch(gitRunOf(execGit), root, queueTargetOfTree(root) ?? undefined), out: Omit<LandedLine, "kind">[] = [];
  if (!target) return [];
  const own = (file: string) => { try { return readFileSync(join(dir, "spec", file)); } catch { return null; } };
  for (const r of fresh) {
    const says = (at: 0 | 1, units: ReadonlyMap<string, string>) => Object.entries(receiptClaims(r)!).every(([unit, hashes]) => (units.get(unit) ?? null) === hashes[at]);
    if (!says(0, new Map(r.files.flatMap((f) => [...claimUnits(f, own(f))])))) continue;
    const there = await Promise.all(r.files.map(async (f) => { const text = await git("show", `refs/heads/${target}:./.sova/spec/${f}`); return [...claimUnits(f, text === undefined ? null : Buffer.from(text))]; }));
    if (!says(1, new Map(there.flat()))) continue;
    const [commit, landedAt, by] = (await git("log", "--reverse", "--ancestry-path", "--format=%H%x00%cI%x00%(trailers:key=Sova-Spec-Landing,valueonly,separator=%x20)", `${r.landing.commit}..refs/heads/${target}`, "--", ...r.files.map((f) => `.sova/spec/${f}`)))?.split("\n")[0]?.split("\0") ?? [];
    if (!commit || by?.startsWith("merge-queue")) continue;
    const mine = r.ids.filter((id) => pins.has(id));
    out.push({ root, run: `land ${r.at}`, target, commit, ...(landedAt ? { landedAt } : {}), pins: Object.fromEntries(mine.map((id) => [id, pins.get(id)!])), open: Object.fromEntries(mine.map((id) => [id, r.openFindings?.[id]?.[1] ?? []])) });
  }
  return out;
}
