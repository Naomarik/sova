// Telling a promise whose prose carries an open difference from an ordinary one (§tools.spec-agreed/differences-card):
// only the fixed sentence `It was agreed that <what was agreed>; this is not settled yet.` word for word, with
// <what was agreed> one sentence, counts. Ordinary words such as unanswered, unsettled, not answered or without an
// answer never do. Node stdlib only.
const OPEN_DIFFERENCE = /(?<![A-Za-z0-9_])It was agreed that [^\s;](?:(?:(?!\.(?=\s|$|;))[^;\r\n])*[^\s;\r\n.])?; this is not settled yet\.(?!\S)/;

/** Whether `text` (a promise's prose) contains the fixed open-difference sentence. */
export function hasOpenDifference(text) {
  return typeof text === "string" && OPEN_DIFFERENCE.test(text);
}
