// Landed work at rest, as the page and the review tool's status read it alike.
import type { Standing, SubjectStanding } from "../../shared/spec-ledger";
import { lastOf } from "./fold";

/** What it landed with: the result of its newest review that counts, whatever its code has become. */
function resultLanded(st: Standing, s: SubjectStanding): SubjectStanding {
  const review = s.current ? undefined : s.reviews.find(r => r.counts);
  if (!review) return s;
  const { outdated: _, files: _f, ...rest } = s, said = [...review.found, ...review.still.map(x => x.find)].map(id => st.findings.find(f => f.id === id));
  return { ...rest, state: review.verdict, current: true, ...(review.verdict === "differs" && said.length && said.every(f => f?.state.startsWith("settled")) ? { settledSince: true as const } : {}) };
}
/** The record as the page reads it. Once it landed from this folder, with the very promises and lines its review was divided
 * over, as they were reviewed, and nobody going on with it since (no review, no division, no change given out or made), each has
 * the result it landed with, and the mark or the whole check says the counts: what other work does to its code afterwards asks
 * for none of its reviews again. So has each that landed and that the draft no longer changes, whatever the draft went on to. */
export function asItLanded(st: Standing): Standing {
  const still = (st.still ?? []).map(x => resultLanded(st, x.standing)), as = (to: Standing): Standing => still.length ? { ...to, subjects: [...to.subjects, ...still] } : to;
  const at = lastOf(st.landed, l => l.root === st.root)?.seq, kept = st.mark?.counts ?? st.completed?.counts;
  if (at === undefined || !kept || st.plan?.covers === false || (st.plan?.seq ?? 0) > at) return as(st);
  const rests = st.subjects.every(s => s.reviews.some(r => r.counts) && (s.kind === "journey" || (s.state !== "words" && (s.state !== "never" || !!s.outdated))) && s.reviews.every(r => !r.counts || !!r.work || r.seq < at))
    && st.findings.every(f => f.work !== st.work || f.rounds.every(r => (r.sent?.seq ?? 0) < at && (r.fixed?.seq ?? 0) < at));
  if (!rests) return as(st);
  const { of } = st.links, seen = new Set(st.subjects.find(s => s.kind === "journey")?.reviews.find(r => r.counts)?.links?.map(l => l.join())), links = { of, checked: of.filter(l => seen.has(l.join())).length };
  return as({ ...st, subjects: st.subjects.map(s => resultLanded(st, s)), links, groups: st.groups.map(({ waits: _, ...g }) => { const n = st.plan?.groups.find(x => x.g === g.g)?.promises.length ?? g.promises; return { ...g, promises: n, reviewed: n }; }), counts: { ...st.counts, ...kept, done: st.counts.of, again: 0 }, missing: [] });
}
