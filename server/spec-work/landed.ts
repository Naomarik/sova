// Whether a draft's work has landed, so that nothing of it is owed a review: a landing on its work's record, or the
// default branch's own committed spec saying what the draft says. The draft's own receipt proves neither.
import { isOpenDraft } from "../../pi-config/extensions/spec/core/agreed.mjs";
import { assemble, claimFileOf, claimsRootOf, DEFAULT_SPEC, dirKindsOf, gitBlobs, layoutOf, type Manifest, recordFileOf, recordsIn, ROOT_FILE } from "../../pi-config/extensions/spec/core/layout.mjs";
import type { WorkId } from "../../shared/spec-ledger";
import { passages } from "../spec-comparison";
import { mainBranch } from "../../pi-config/extensions/worktrees/git.ts";
import { execGit, gitRunOf, queueTargetOfTree } from "../worktrees";
import { draftLanded, fold, lastOf } from "./fold";
import { type HeldDraft, holds, linesOf, promiseFull } from "./held";
import { isUnread } from "./store";
import { store } from "./works";

/** `prefix`: where the checkout's folder is in its repository, "" at the top. */
interface Main { commit: string; prefix: string }
/** The default branch a checkout lands on, as last fetched where only its host has it. Asked once for all who share it. */
export function mainOf(root: string): () => Promise<Main | null> {
  const ask = async (): Promise<Main | null> => {
    const git = gitRunOf(execGit), out = async (...args: string[]) => { const r = await git(args, root); return r.code === 0 ? r.stdout.trim() : undefined; };
    const target = queueTargetOfTree(root), here = await mainBranch(git, root);
    for (const ref of [...(target ? [`heads/${target}`, `remotes/origin/${target}`] : []), ...(here ? [`heads/${here}`] : []), "remotes/origin/HEAD"]) {
      const commit = await out("rev-parse", "--verify", "--quiet", `refs/${ref}^{commit}`);
      if (commit) return { commit, prefix: (await out("rev-parse", "--show-prefix")) ?? "" };
    }
    return null;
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

/** `main`: where no default branch can be told, a draft official in its own work tree counts as landed. */
export async function hasLanded(root: string, draft: string, work: WorkId | undefined, main = mainOf(root)): Promise<boolean> {
  const held = holds(root, draft), got = work ? store.read(work) : null, f = got && !isUnread(got) ? fold(got.lines) : undefined;
  if (!held) return false;
  if (!(f && draftLanded(f.landed, held))) {
    const at = await main();
    if (!(at ? mainSays(held, at) : !isOpenDraft(root, draft))) return false;
  }
  // A line agreed since the last mark is owed a review of its own, also where it landed in between: only a mark says that the
  // lines were reviewed. Work that landed with no mark goes by the list as it was then, where the record has it.
  const last = (of: readonly { root: string; seq: number }[]) => lastOf(of, (l) => l.root === root)?.seq, then = f && (last(f.marks.filter((m) => m.step === "complete")) ?? last(f.landed));
  const list = then ? lastOf(f.snapshots, (s) => s.root === root && !!s.list && s.seq < then)?.list : undefined, had = list && new Set(linesOf(list.text).map((l) => l.rev));
  return !had || held.lines.every((l) => had.has(l.rev));
}
