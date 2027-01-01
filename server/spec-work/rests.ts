// Landed work at rest, as the page and the review tool's status read it alike: as long as the done mark asks for nothing of it.
import type { Standing, SubjectStanding } from "../../shared/spec-ledger";

/** What it landed with: the result of its newest review that counts, whatever its code has become. */
function resultLanded(st: Standing, s: SubjectStanding): SubjectStanding {
  const review = s.current ? undefined : s.reviews.find((r) => r.counts);
  if (!review) return s;
  const { outdated: _, files: _f, ...rest } = s, said = [...review.found, ...review.still.map((x) => x.find)].map((id) => st.findings.find((f) => f.id === id));
  return { ...rest, state: review.verdict, current: true, ...(review.verdict === "differs" && said.length && said.every((f) => f?.state.startsWith("settled")) ? { settledSince: true as const } : {}) };
}
/** Each thing that is there now with what it landed with, as its own row says it: what other work does to its code afterwards
 * asks for none of its reviews again. One that reads otherwise than it was reviewed says so. So has each that landed and that
 * the draft no longer changes, whatever the draft went on to. */
export function asItLanded(st: Standing): Standing {
  const now = st.landing ? st.subjects.map((s) => (s.state === "words" && s.kind !== "journey" ? s : resultLanded(st, s))) : st.subjects;
  return { ...st, subjects: [...now, ...(st.still ?? []).map((x) => resultLanded(st, x.standing))] };
}
/** What the end check is of: what landed while the work rests, never an old result for a list or a promise as it is now. */
export const endCheckOf = (st: Standing): Standing => (st.landing ? { ...st, ...st.landing, missing: [], ...(st.plan ? { plan: { ...st.plan, covers: true } } : {}) } : st);
