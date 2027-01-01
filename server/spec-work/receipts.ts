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
 * still says each claim as it landed it, and changes nothing more of its promises than it and the receipts before it say,
 * and the default branch's spec has each as it was written. The merge queue's own receipt, known by its
 * spec commit's trailer, is left to the queue, which knows when the user approved it.
 */
export async function landedByTool(held: HeldDraft, had: readonly LandedLine[]): Promise<Omit<LandedLine, "kind">[]> {
  const { root, draft } = held, dir = draftFolder(root, draft), stored = storedDraftJson(dir)?.promotions, all: unknown[] = Array.isArray(stored) ? stored : [], pins = new Map(held.promises.flatMap((p) => (p.pin ? [[p.id, p.pin] as const] : [])));
  const fresh = all.filter(isReceipt).filter((r) => {
    const mine = r.ids.filter((id) => pins.has(id));
    return mine.length > 0 && !had.some((l) => l.root === root && mine.every((id) => l.pins[id] === pins.get(id)));
  });
  if (!fresh.length) return [];
  const git = async (...args: string[]) => { const r = await execGit(args, { cwd: root }).catch(() => undefined); return r?.code === 0 ? r.stdout : undefined; };
  const target = await mainBranch(gitRunOf(execGit), root, queueTargetOfTree(root) ?? undefined), out: Omit<LandedLine, "kind">[] = [];
  if (!target) return [];
  const own = (file: string) => { try { return readFileSync(join(dir, "spec", file)); } catch { return null; } };
  for (const r of fresh) {
    const upTo = (all.slice(0, all.indexOf(r) + 1) as Receipt[]).filter((x) => receiptClaims(x) && strings(x.files)), wrote = Object.assign({}, ...upTo.map(receiptClaims)) as NonNullable<ReturnType<typeof receiptClaims>>;
    const units = [...Object.keys(receiptClaims(r)!), ...held.promises.flatMap((p) => (r.ids.includes(p.id) ? p.changes : []))], files = [...new Set(upTo.flatMap((x) => x.files))];
    const says = (at: 0 | 1, now: ReadonlyMap<string, string>) => units.every((unit) => wrote[unit]?.[at] === (now.get(unit) ?? null));
    if (!says(0, new Map(files.flatMap((f) => [...claimUnits(f, own(f))])))) continue;
    const saysAt = async (at: string) => says(1, new Map((await Promise.all(files.map(async (f) => { const text = await git("show", `${at}:./.sova/spec/${f}`); return [...claimUnits(f, text === undefined ? null : Buffer.from(text))]; }))).flat()));
    if (!await saysAt(`refs/heads/${target}`)) continue;
    // When that branch came to say it: the first commit on its own line that has all of it and what was landed, a merge where it
    // was merged. Git leaves such a merge out of a line asked for by file, so each is looked at.
    const range = `${r.landing.commit}..refs/heads/${target}`, after = new Set((await git("rev-list", "--ancestry-path", range))?.split("\n"));
    const line = (await git("log", "--first-parent", "--reverse", "--format=%H%x00%cI%x00%(trailers:key=Sova-Spec-Landing,valueonly,separator=%x20)", range))?.split("\n").map((l) => l.split("\0")) ?? [];
    let first: string[] | undefined;
    for (const at of line) if (at[0] && after.has(at[0]) && await saysAt(at[0])) { first = at; break; }
    const [commit, landedAt, by] = first ?? [];
    if (!commit || by?.startsWith("merge-queue")) continue;
    const mine = r.ids.filter((id) => pins.has(id));
    out.push({ root, run: `land ${r.at}`, target, commit, ...(landedAt ? { landedAt } : {}), pins: Object.fromEntries(mine.map((id) => [id, pins.get(id)!])), open: Object.fromEntries(mine.map((id) => [id, r.openFindings?.[id]?.[1] ?? []])) });
  }
  return out;
}
