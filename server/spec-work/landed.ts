// Whether a draft's work has landed, so that nothing of it is owed a review: a landing on its work's record, or the
// default branch's own committed spec saying what the draft says. The draft's own receipt proves neither.
import { isOpenDraft } from "../../pi-config/extensions/spec/core/agreed.mjs";
import { assemble, claimFileOf, claimsRootOf, DEFAULT_SPEC, dirKindsOf, gitBlobs, landsOn, layoutOf, type Manifest, recordFileOf, recordsIn, ROOT_FILE } from "../../pi-config/extensions/spec/core/layout.mjs";
import { type FindingRound, JOURNEY, type WorkId } from "../../shared/spec-ledger";
import { passages } from "../spec-comparison";
import { execGit, queueTargetOfTree } from "../worktrees";
import { draftLanded, fold, type Folded, lastOf, roundOf } from "./fold";
import { type HeldDraft, holds, linesOf, promiseFull } from "./held";
import { isUnread } from "./store";
import { store } from "./works";

/** `prefix`: where the checkout's folder is in its repository, "" at the top. */
interface Main { commit: string; prefix: string }
/** The branch a checkout lands on, as last fetched where only its host has it. Asked once for all who share it. */
export function mainOf(root: string): () => Promise<Main | null> {
  const ask = async (): Promise<Main | null> => {
    const at = landsOn(root, queueTargetOfTree(root));
    return at && { commit: at.commit, prefix: (await execGit(["rev-parse", "--show-prefix"], { cwd: root })).stdout.trim() };
  };
  let at: Promise<Main | null> | undefined;
  return () => (at ??= ask().catch(() => null));
}

const said = new WeakMap<HeldDraft, { commit: string; says: boolean }>();
/** Whether that branch's committed spec has every promise the draft changes as the draft has it: its words and its whole
 * record, but for the open list and the "accepted" a landing itself gives a record that had no such label. */
function mainSays(held: HeldDraft, { commit, prefix }: Main): boolean {
  const had = said.get(held);
  if (had?.commit === commit) return had.says;
  const says = !held.problems.length && held.promises.some((p) => p.changes.length) && compares(held, commit, prefix);
  said.set(held, { commit, says });
  return says;
}
function compares(held: HeldDraft, commit: string, prefix: string): boolean {
  const at = (rel: string) => `${commit}:${prefix}${DEFAULT_SPEC}/${rel}`;
  const reads = (rels: readonly string[]) => { const got = gitBlobs(held.root, [...new Set(rels)].map(at)); return got instanceof Map ? (rel: string) => got.get(at(rel)) ?? undefined : undefined; };
  try {
    const manifest = JSON.parse(reads([ROOT_FILE])?.(ROOT_FILE) ?? "null") as Manifest | null, claims = claimsRootOf(manifest), kinds = dirKindsOf(manifest);
    if (!manifest || !claims) return false;
    const files = held.promises.map((p) => ({ p, md: claimFileOf(p.id, kinds), json: recordFileOf(p.id, kinds) }));
    const read = reads(files.flatMap((f) => [`${claims}/${f.md}`, `${claims}/${f.json}`]));
    return !!read && files.every(({ p, md, json }) => {
      const words = read(`${claims}/${md}`), rec = read(`${claims}/${json}`);
      const records = layoutOf(manifest) === 1 ? recordsIn(manifest) : assemble(manifest, new Map(rec === undefined ? [] : [[json, rec]]), new Set(words === undefined ? [] : [md])).records;
      const text = passages(words ?? "").get(p.id), record = recordsIn(records)[p.id], { authority, ...bare } = record ?? {};
      return promiseFull(p.id, text, record) === p.full || (authority === "accepted" && promiseFull(p.id, text, bare) === p.full);
    });
  } catch { return false; }
}

/** Whether landed work goes on: since it last landed from here a change for a difference was made, and nobody has looked at
 * the whole again (the journey, which comes last), or one was given out. Accepting what was built ends either. By what is
 * on record alone, never by code having changed. A change made in another work's draft is for that work's reviewers. */
export function goesOn(f: Folded, root: string): boolean {
  const here = (x: { root: string }) => x.root === root, at = lastOf(f.landed, here)?.seq;
  if (at === undefined) return false;
  const since = Math.max(at, lastOf(f.reviews, (r) => r.assigned && here(r.begin) && r.begin.subject === JOURNEY)?.begin.seq ?? 0);
  const accepted = ({ find }: FindingRound, seq: number) => { const x = f.findings.get(find), a = x && roundOf(x).answer; return !!a?.released && a.choice === "accept" && a.seq > seq; };
  return f.resultLines.some((l) => here(l) && l.seq > since && l.items.some((i) => i.said === "met" && !!i.fixes && !accepted(i.fixes, l.seq)))
    || [...f.findings.values()].some((x) => { const r = roundOf(x); return !!r.sent && r.sent.seq > at && !r.ended && (r.fixed?.seq ?? 0) < r.sent.seq && !accepted({ find: x.finding.id, round: r.n }, r.sent.seq); });
}

/** `main`: where no default branch can be told, a draft official in its own work tree counts as landed. */
export async function hasLanded(root: string, draft: string, work: WorkId | undefined, main = mainOf(root)): Promise<boolean> {
  const held = holds(root, draft), got = work ? store.read(work) : null, f = got && !isUnread(got) ? fold(got.lines) : undefined;
  if (!held) return false;
  if (!(f && draftLanded(f.landed, held))) {
    const at = await main();
    if (!(at ? mainSays(held, at) : !isOpenDraft(root, draft))) return false;
  }
  if (f && goesOn(f, root)) return false;
  // A line agreed since the last mark is owed a review of its own, also where it landed in between: only a mark says that the
  // lines were reviewed. Work that landed with no mark goes by the list as it was then, where the record has it.
  const last = (of: readonly { root: string; seq: number }[]) => lastOf(of, (l) => l.root === root)?.seq, then = f && (last(f.marks.filter((m) => m.step === "complete")) ?? last(f.landed));
  const list = then ? lastOf(f.snapshots, (s) => s.root === root && !!s.list && s.seq < then)?.list : undefined, had = list && new Set(linesOf(list.text).map((l) => l.rev));
  return !had || held.lines.every((l) => had.has(l.rev));
}
