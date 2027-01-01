// What `land --write` made official with no merge queue: its own receipt, in the draft, counts as the landing of that
// draft's work once what it wrote is what the spec on the default branch says. By the hash of each claim, never by text.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { canonRecord, claimFileOf, claimsRootOf, dirKindsOf, gitBlobs, landsOn, layoutOf, recordFileOf, recordsIn, ROOT_FILE, type SpecRecord, withOpenIds } from "../../pi-config/extensions/spec/core/layout.mjs";
import { claimUnits, receiptClaims } from "../../pi-config/extensions/spec/core/official.mjs";
import type { FindingId, LandedLine, SnapshotRow } from "../../shared/spec-ledger";
import { passages, versionPin } from "../spec-comparison";
import { storedDraftJson } from "../spec-drafts-state";
import { execGit, queueTargetOfTree } from "../worktrees";
import { type Folded, landedAs, lastOf } from "./fold";
import { draftFolder, type HeldDraft, officialRevs } from "./held";
import type { Still } from "./standing";

/** What one `land` left in the draft it landed (`promotions` in its draft.json). */
interface Receipt { at: string; ids: string[]; files: string[]; landing: { commit: string; authority?: unknown }; openFindings?: Record<string, [said: FindingId[], wrote: FindingId[]]> }
const strings = (v: unknown) => Array.isArray(v) && v.every((s) => typeof s === "string");
function isReceipt(v: unknown): v is Receipt {
  const r = v as Receipt | null;
  return typeof r?.at === "string" && /^[0-9a-f]{40,64}$/.test(r.landing?.commit ?? "") && strings(r.ids) && strings(r.files) && Object.keys(receiptClaims(r) ?? {}).length > 0;
}

/**
 * The landings this draft's receipts prove that `had`, the ones on its work's record, lack. One counts while the draft
 * still says each claim as it landed it, and changes nothing more of its promises than it and the receipts before it say,
 * and the default branch's spec has each as it was written. The merge queue's own receipt, known by its
 * spec commit's trailer, is left to the queue, which knows when the user approved it. `gone`: promises the draft doesn't
 * change any more, each in the version it landed as (`refreshedAway`).
 */
export async function landedByTool(held: HeldDraft, had: readonly LandedLine[], gone: readonly SnapshotRow[] = []): Promise<Omit<LandedLine, "kind">[]> {
  const { root, draft } = held, dir = draftFolder(root, draft), stored = storedDraftJson(dir)?.promotions, all: unknown[] = Array.isArray(stored) ? stored : [], pins = new Map([...gone, ...held.promises].flatMap((p) => (p.pin ? [[p.id, p.pin] as const] : []))), rests = new Set(gone.map((p) => p.id));
  const fresh = all.filter(isReceipt).filter((r) => {
    const mine = r.ids.filter((id) => pins.has(id));
    return mine.length > 0 && !had.some((l) => l.root === root && mine.every((id) => l.pins[id] === pins.get(id)));
  });
  if (!fresh.length) return [];
  const git = async (...args: string[]) => { const r = await execGit(args, { cwd: root }).catch(() => undefined); return r?.code === 0 ? r.stdout : undefined; };
  const main = landsOn(root, queueTargetOfTree(root)), out: Omit<LandedLine, "kind">[] = [];
  if (!main) return [];
  const own = (file: string) => { try { return readFileSync(join(dir, "spec", file)); } catch { return null; } };
  for (const r of fresh) {
    const upTo = (all.slice(0, all.indexOf(r) + 1) as Receipt[]).filter((x) => receiptClaims(x) && strings(x.files)), wrote = Object.assign({}, ...upTo.map(receiptClaims)) as NonNullable<ReturnType<typeof receiptClaims>>;
    const units = [...Object.keys(receiptClaims(r)!), ...held.promises.flatMap((p) => (r.ids.includes(p.id) ? p.changes : []))], files = [...new Set(upTo.flatMap((x) => x.files))];
    // A refresh gave the draft what was written of one it no longer changes.
    const says = (at: 0 | 1, now: ReadonlyMap<string, string>) => units.every((unit) => wrote[unit]?.[at] === (now.get(unit) ?? null) || (rests.has(unit.slice(2)) && wrote[unit]?.[1] === (now.get(unit) ?? null)));
    if (!says(0, new Map(files.flatMap((f) => [...claimUnits(f, own(f))])))) continue;
    const saysAt = async (at: string) => says(1, new Map((await Promise.all(files.map(async (f) => { const text = await git("show", `${at}:./.sova/spec/${f}`); return [...claimUnits(f, text === undefined ? null : Buffer.from(text))]; }))).flat()));
    if (!await saysAt(main.commit)) continue;
    // When that branch came to say it: the first commit on its own line that has all of it and what was landed, a merge where it
    // was merged. Git leaves such a merge out of a line asked for by file, so each is looked at.
    const range = `${r.landing.commit}..${main.commit}`, after = new Set((await git("rev-list", "--ancestry-path", range))?.split("\n"));
    const line = (await git("log", "--first-parent", "--reverse", "--format=%H%x00%cI%x00%(trailers:key=Sova-Spec-Landing,valueonly,separator=%x20)", range))?.split("\n").map((l) => l.split("\0")) ?? [];
    let first: string[] | undefined;
    for (const at of line) if (at[0] && after.has(at[0]) && await saysAt(at[0])) { first = at; break; }
    const [commit, landedAt, by] = first ?? [];
    if (!commit || by?.startsWith("merge-queue")) continue;
    const mine = r.ids.filter((id) => pins.has(id));
    out.push({ root, run: `land ${r.at}`, target: main.name, commit, ...(landedAt ? { landedAt } : {}), pins: Object.fromEntries(mine.map((id) => [id, pins.get(id)!])), open: Object.fromEntries(mine.map((id) => [id, r.openFindings?.[id]?.[1] ?? []])) });
  }
  return out;
}

/** Promises a refresh took out of the draft's changes before their landing was on record, each in the version last saved from
 * here: only where the folder's own spec says that very version, its decisions and named tests too, all but its open list.
 * Whether it landed is for the receipt and the default branch to say. */
export function refreshedAway(f: Folded, held: HeldDraft): SnapshotRow[] {
  const { root } = held, changed = new Set(held.promises.map((p) => p.id)), rows = held.problems.length ? [] : (lastOf(f.snapshots, (s) => s.root === root && !!s.rows)?.rows ?? []).filter((r) => !changed.has(r.id) && !landedAs(f.landed, root, r.id, r.pin));
  const stored = rows.length ? storedDraftJson(draftFolder(root, held.draft))?.promotions : undefined, receipts = Array.isArray(stored) ? stored.filter(isReceipt) : [];
  if (!receipts.length) return [];
  // A saved row has its version as one hash with what the draft began from, and the refresh replaced that. It is taken again
  // from the commit each receipt landed on: the same hash proves both, and with any other nothing is known.
  const own = (rel: string) => { try { return readFileSync(join(root, ".sova/spec", rel), "utf8"); } catch { return undefined; } };
  try {
    const manifest = JSON.parse(own(ROOT_FILE) ?? "null"), claims = claimsRootOf(manifest), kinds = dirKindsOf(manifest);
    const at = (commit: string, rel: string) => `${commit}:./.sova/spec/${rel}`, files = (id: string) => [`${claims}/${claimFileOf(id, kinds)}`, `${claims}/${recordFileOf(id, kinds)}`] as const;
    const was = gitBlobs(root, [...new Set(receipts.flatMap((r) => [ROOT_FILE, ...rows.flatMap((row) => files(row.id))].map((rel) => at(r.landing.commit, rel))))]);
    if (!(was instanceof Map)) return [];
    const said = (read: (rel: string) => string | null | undefined, id: string) => {
      const [md, json] = files(id), top = JSON.parse(read(ROOT_FILE) ?? "null"), record: SpecRecord | undefined = recordsIn(layoutOf(top) === 1 ? top : JSON.parse(read(json) ?? "null"))[id];
      return { text: passages(read(md) ?? "").get(id), record };
    };
    const whole = ({ text, record }: ReturnType<typeof said>) => ({ text, rest: canonRecord(record && withOpenIds(record, [])) ?? undefined });
    return rows.filter((row) => receipts.some((r) => {
      const now = said(own, row.id), before = said((rel) => was.get(at(r.landing.commit, rel)), row.id), { authority, ...bare } = now.record ?? {};
      // The landing itself gives a record that has none its "accepted".
      const record = Array.isArray(r.landing.authority) && r.landing.authority.includes(row.id) ? bare : now.record;
      return r.ids.includes(row.id) && row.pin === versionPin(row.id, whole(before), whole({ ...now, record }));
    }));
  } catch { return []; }
}

/** The promises that landed from this folder and that the draft no longer changes, each as it landed: a refresh has made the
 * spec that has them what it changes from. Only while the draft and the folder's own spec say the same of it, and that is what
 * landed, but for its open list, its decisions and its labels, or what the default branch has by now: later work's rewording
 * came in with it. One that was put back here isn't among them. */
export async function landedStill(f: Folded, held: HeldDraft): Promise<Still[]> {
  const { root } = held, changed = new Set(held.promises.map((p) => p.id)), rows = new Map<string, SnapshotRow>();
  for (const s of held.problems.length ? [] : f.snapshots) if (s.root === root) for (const r of s.rows ?? []) if (!changed.has(r.id) && landedAs(f.landed, root, r.id, r.pin)) rows.set(r.id, r);
  if (!rows.size) return [];
  const memo = new Map(), official = officialRevs(root, [...rows.keys()], memo), same = [...rows.values()].flatMap((row) => { const as = held.as(row.id, memo); return as.rev === official.get(row.id) ? [{ id: row.id, rev: row.rev, requires: as.requires, row }] : []; });
  const moved = same.filter((s) => official.get(s.id) !== s.rev).map((s) => s.id), came = moved.length ? await onDefault(root, moved) : new Set<string>();
  return same.filter((s) => official.get(s.id) === s.rev || came.has(s.id));
}
/** Those of these promises of which the folder's own spec says just what the default branch's committed one does, here or as last fetched. */
async function onDefault(root: string, ids: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>(), spec = join(root, ".sova/spec"), own = (file: string) => { try { return readFileSync(join(spec, file)); } catch { return null; } };
  const main = landsOn(root, queueTargetOfTree(root)), prefix = (await execGit(["rev-parse", "--show-prefix"], { cwd: root }).catch(() => undefined))?.stdout.trim() ?? "";
  if (!main) return out;
  const manifest = JSON.parse(own(ROOT_FILE)?.toString("utf8") ?? "null"), claims = claimsRootOf(manifest), kinds = dirKindsOf(manifest), of = ids.map((id) => ({ id, files: [`${claims}/${claimFileOf(id, kinds)}`, `${claims}/${recordFileOf(id, kinds)}`, ROOT_FILE] }));
  for (const ref of [main.commit, `refs/remotes/origin/${main.name}`]) {
    const at = (file: string) => `${ref}:${prefix}.sova/spec/${file}`, got = gitBlobs(root, [...new Set(of.flatMap((x) => x.files))].map(at));
    if (!(got instanceof Map) || got.get(at(ROOT_FILE)) == null) continue;
    for (const { id, files } of of) {
      const units = (read: (file: string) => Buffer | null) => { const all = new Map(files.flatMap((file) => [...claimUnits(file, read(file))])); return [all.get(`t:${id}`), all.get(`r:${id}`)].join(); };
      if (units(own) === units((file) => { const text = got.get(at(file)); return text == null ? null : Buffer.from(text); })) out.add(id);
    }
  }
  return out;
}
