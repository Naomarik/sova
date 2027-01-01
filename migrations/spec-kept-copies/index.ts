// spec-kept-copies: before a piece of work had a record of its own, a chat kept a copy of its agreed list, of the promises
// its draft changed and of what sat beside them, in its own history (`sova-spec-kept`). This reads those copies; nothing
// writes them any more. A chat with such a copy, and no record, goes on showing its work from it.
import { createHash } from 'node:crypto';
import type { StateView } from '../../shared/harness';
import { SPEC_KEPT, type SpecKeptData } from '../../server/harness/state-kinds';
import { copyOf, type KeptWas, type WorkCopy } from '../../server/spec-kept';

type Rows = NonNullable<WorkCopy['rows']>;

/** Every draft whose list was saved, on the active branch, oldest first: two of one name in one
 * folder, made at different times, are two. Whether a draft's folder is still there is the caller's to look at. */
export function keptWorks(state: StateView): WorkCopy[] {
  const byName = new Map<string, WorkCopy[]>(), sums = new Map<WorkCopy, string>(), works: WorkCopy[] = [];
  for (const { data: { root, draft, made, at, list, beside, rows, edits, moreRows } } of state.list(SPEC_KEPT)) {
    const key = JSON.stringify([root, draft]), copies = byName.get(key) ?? [];
    byName.set(key, copies);
    // A record that can't say which draft it is of goes on with the last one of that name.
    let work = made === undefined ? copies.at(-1) : copyOf(copies, made);
    if (list) {
      if (!work) { work = { was: {} } as WorkCopy; copies.push(work); works.push(work); }
      Object.assign(work, { root, draft, at, list, beside });
    } else if (!work) continue; // what sat beside a list nobody saved says nothing
    if (made !== undefined) work.made = made;
    work.beside = beside;
    work.was = withRecord(work.was, beside, !!(rows?.length || edits?.rows.length || moreRows));
    if (rows ?? (edits && work.rows)) Object.assign(work, { rows: rows ?? withEdits(work.rows!, edits!), rowsAt: at, moreRows });
    if (rows) sums.delete(work);
    else if (edits && work.rows) sums.set(work, edits.sum);
  }
  // One look at the end of each run of edits: rows that don't add up are not known, rather than wrong.
  for (const [work, sum] of sums) if (sumOf(work) !== sum) { delete work.rows; delete work.rowsAt; delete work.moreRows; }
  return works;
}
const withRecord = (was: KeptWas, { firstWording, division, reports, check, checkAt }: SpecKeptData['beside'], promises: boolean): KeptWas => ({
  ...was, ...(promises ? { promises: true } : {}), ...(firstWording ? { firstWording: true } : {}), ...(division ? { division: true } : {}),
  ...(reports ? { reports: Math.max(reports, was.reports ?? 0) } : {}), ...(check ? { check: true } : {}), ...(checkAt === undefined ? {} : { checkAt: Math.max(checkAt, was.checkAt ?? checkAt) }),
});
const sumOf = ({ rows, moreRows }: Pick<WorkCopy, 'rows' | 'moreRows'>) => createHash('sha256').update(JSON.stringify([rows, moreRows ?? 0])).digest('hex').slice(0, 16);
/** What is taken out goes first; then each row with a place goes there, first place first. */
function withEdits(rows: Rows, { rows: edits, gone }: NonNullable<SpecKeptData['edits']>): Rows {
  const out = new Set([...gone, ...edits.flatMap(r => r.at === undefined ? [] : [r.id])]);
  const changed = new Map(edits.flatMap(({ at, ...row }) => at === undefined ? [[row.id, row] as const] : []));
  const now: Rows = rows.flatMap(r => out.has(r.id) ? [] : [changed.get(r.id) ?? r]);
  for (const { at, ...row } of edits) if (at !== undefined) now.splice(at, 0, row);
  return now;
}
