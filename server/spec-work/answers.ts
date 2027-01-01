// What the review tool answers, in the agent's words. Data in, text out.
import type { FindingState, FindingStanding, Standing, Subject, Verdict } from "../../shared/spec-ledger";
import { JOURNEY } from "../../shared/spec-ledger";
import type { Known } from "./desk";
import { roundOf } from "./fold";

export const SAID: Record<Verdict, string> = { matches: "matches", differs: "differs", unchecked: "couldn't check" };
const STATE: Record<FindingState, string> = {
  found: "found, not put to the user yet", asked: "put to the user, not answered", still: "still there after a fix", waiting: "answered, not released yet", "to-change": "to be changed, nobody has it",
  changing: "being changed", changed: "changed, not reviewed again yet", accepted: "accepted, not on the promise's record yet", dropped: "its question was dropped: it asks the user",
  "settled-accepted": "accepted", "settled-changed": "changed and reviewed again", "settled-before": "fixed before the user was asked", "settled-mistake": "found by mistake",
};
export const stateWords = (s: FindingState): string => STATE[s];
export const nameOf = (s: Subject): string => (s === JOURNEY ? "the journey as a whole" : s);

/** One difference as a reviewer or its chat is shown it, every round with how it ended. */
export function difference({ x }: Pick<Known, "x">, state: FindingState): string {
  const { finding: d } = x, r = roundOf(x);
  const rounds = x.rounds.slice(0, -1).map((o) => `  Round ${o.n}: ${o.answer ? `the user said "${o.answer.text ?? o.answer.choice}", ` : ""}${o.fixed ? `fixed by ${o.fixed.by.name ?? "a worker"}, ` : ""}${o.ended?.settled ? "settled" : "it still differed"}${o.ended?.why ? `: ${o.ended.why}` : ""}.`);
  return [
    `${d.id} (${d.kind === "stale" ? "the words are out of date" : d.kind === "choice" ? "a choice left to the chat" : "what was built differs"}${d.line ? `, from ${d.line}` : ""}${d.about ? `, about ${d.about}` : ""}${d.with ? `, with ${d.with}` : ""}${x.rounds.length > 1 ? `, round ${r.n}` : ""}): ${stateWords(state)}.`,
    `  Agreed: ${d.agreed}`, `  Built: ${d.built}`, `  Why: ${d.why}`, ...(d.cost ? [`  Cost: ${d.cost}`] : []), ...rounds,
    ...(r.fixed ? [`  Fixed by ${r.fixed.by.name ?? "a worker"}: say whether it is settled or still there.`] : []),
  ].join("\n");
}

/** As many characters as one answer holds; the rest comes with `part`. */
const PART = 40_000;
/** The head goes on every part; the body is cut between lines. */
export function inParts(head: string, body: string, part = 1): string {
  const cuts: string[] = [];
  let now = "";
  for (const line of body.split("\n")) for (let at = 0; at === 0 || at < line.length; at += PART) {
    const piece = line.slice(at, at + PART);
    if (now && now.length + piece.length + 1 > PART) { cuts.push(now); now = piece; } else now = now ? `${now}\n${piece}` : piece;
  }
  if (now) cuts.push(now);
  const n = Math.min(Math.max(1, Math.trunc(part) || 1), Math.max(1, cuts.length));
  return `${head}\n\n${cuts[n - 1] ?? ""}${cuts.length > 1 ? `\n\n[part ${n} of ${cuts.length}${n < cuts.length ? `: call take with part ${n + 1} for the rest` : ""}]` : ""}`;
}

const some = (list: readonly string[], n = 10) => `${list.slice(0, n).join(", ")}${list.length > n ? `, and ${list.length - n} more` : ""}`;
export { some };

/** The whole division: what a coordinator settles, and what a chat starts reviewers for. */
export function division(s: Standing): string {
  const { plan } = s;
  if (!plan) return "The review isn't divided yet.";
  const flags = (g: (typeof plan.groups)[number]) => `${g.area && g.area !== g.g ? `, part of the area of ${g.area}` : ""}${g.tooLarge ? `, too large for one reviewer: ${g.tooLarge}` : ""}`;
  return [
    `${plan.settled ? "Settled" : "Proposed, not settled"}: ${plan.groups.length} ${plan.groups.length === 1 ? "group" : "groups"}.${plan.covers ? "" : " It no longer covers what the draft holds: call plan again."}`,
    ...plan.groups.map((g) => `${g.g} (weight ${g.weight}${flags(g)}): ${[...g.promises, ...g.lines].join(", ")}`),
    `With the last reviewer: ${[...plan.last.lines, "the journey as a whole"].join(", ")}`,
    ...(s.links.of.length ? [`Links that cross groups: ${plan.links.flatMap((l, i) => (s.links.of.some(([a, b]) => a === l[0] && b === l[1]) ? [`L${i + 1} ${l[0]} depends on ${l[1]}`] : [])).join("; ")}`] : []),
  ].join("\n");
}

/** Those there is something to say of: one whose promises all landed, and that waits for nothing, is over. */
export const groupsLeft = (s: Standing): Standing["groups"] => s.groups.filter((g) => g.promises || g.waits || g.reviewers.some((r) => r.holds));
/** What was reviewed before is given out only once the chat asks. `who`: how the one who reads it is told that the chat does. */
export const againFirst = (them: readonly Subject[], who: "Call" | "The chat has to call"): string =>
  them.length ? `${who} spec_review with op "again" first: until then no reviewer is given ${some(them.map(nameOf), 40)}, which ${them.length > 1 ? "have" : "has"} to be reviewed again.` : "";
/** How far it all is. `number`: how a question is named to who asks. `first`: what has to be called before a reviewer gets what is
 * to be reviewed again. */
export function progress(s: Standing, whole: boolean, number: (id: string) => string, first = ""): string {
  const { counts: c } = s, out: string[] = [];
  // Landed, with nothing on record of what its review had come to: what came after doesn't stand in for it.
  const counted = !s.rests || !!s.landing;
  if (!s.plan || !s.plan.settled || whole) out.push(division(s));
  if (!counted) out.push("What its review had come to when it landed isn't on record, so there is no count.");
  const lines = s.subjects.filter((x) => x.kind === "line"), came = (v: Verdict) => lines.filter((x) => x.current && x.state === v), cant = came("unchecked"), journey = s.subjects.find((x) => x.kind === "journey" && x.current);
  if (counted) out.push([`Reviewed: ${c.done} of ${c.of} (promises, agreed lines and the journey).`, `Promises: ${c.matches} match the code, ${c.differs} differ, ${c.unchecked} couldn't be checked.`,
    ...(lines.length ? [`Agreed lines: ${came("matches").length} match, ${came("differs").length} differ, ${c.lines ?? 0} couldn't be checked${cant.length ? ` (${some(cant.map((x) => x.subject), 40)})` : ""}.`] : []),
    ...(journey ? [`The whole journey ${journey.state === "unchecked" ? "couldn't be checked" : SAID[journey.state as Verdict]}.`] : [])].join(" "));
  if (counted) for (const g of groupsLeft(s)) out.push(`${g.g}: ${g.reviewed} of ${g.promises} promises. ${g.reviewers.length ? g.reviewers.map((r) => `${r.name}${r.holds ? (r.working ? ", at work on it" : ", has it but isn't running") : ", had it"}`).join("; ") : "Nobody has taken it"}.`);
  const again = s.subjects.filter((x) => x.outdated || (x.current && s.missing.some((m) => m.subject === x.subject))), never = s.subjects.filter((x) => !x.current && !x.outdated);
  if (counted && never.length && s.plan) out.push(`No result yet: ${some(never.map((x) => nameOf(x.subject)), 40)}.`);
  if (counted && again.length) out.push(`To review again: ${again.map((x) => `${nameOf(x.subject)} (${s.missing.find((m) => m.subject === x.subject)?.why ?? "it changed"}${x.files?.length ? `: ${some(x.files, 5)}` : ""})`).join("; ")}.${first && ` ${first}`}`);
  const open = s.findings.filter((f) => f.open);
  if (open.length) out.push(`Open differences:\n${open.map(listed).join("\n")}`);
  const choices = s.findings.filter((f) => f.kind === "choice" && !f.state.startsWith("settled"));
  if (choices.length) out.push(`Choices left to the chat that came out otherwise. Before the mark, mend the code or reword the promise, unless only a second review found it. List them under Choices made in the reply, never on the card:\n${choices.map(listed).join("\n")}`);
  const mistaken = s.findings.filter((f) => f.state === "settled-mistake");
  if (mistaken.length) out.push(`Found by mistake (name each in your reply; one with an open question on a card: drop that question with this reason):\n${mistaken.map((f) => `- ${f.id}${f.line ? ` from ${f.line}` : ""} on ${f.home ?? nameOf(f.subject)}: ${f.rounds.at(-1)!.ended!.why}`).join("\n")}`);
  if (s.questions.length) out.push(`Questions waiting for an answer:\n${s.questions.map((q) => `- ${number(q.id)} from ${q.by.name ?? "a worker"}, ${q.promise ?? q.line ?? ""}: ${q.text}`).join("\n")}`);
  out.push(!s.needed ? "The done mark waits for no review of this work now." : s.missing.length ? `The done mark waits for: ${some(s.missing.map((m) => `${m.subject ? `${nameOf(m.subject)}: ` : ""}${m.why}`))}.` : "Every review the done mark needs is there.");
  return out.join("\n\n");
}
const listed = (f: FindingStanding) => `- ${f.id}${f.line ? ` from ${f.line}` : ""} on ${f.home ?? nameOf(f.subject)}: ${stateWords(f.state)}${f.round > 1 ? `, round ${f.round}` : ""}${f.rounds.at(-1)!.sent ? ` (${f.rounds.at(-1)!.sent!.name})` : ""}. Agreed: ${f.agreed} Built: ${f.built}`;
