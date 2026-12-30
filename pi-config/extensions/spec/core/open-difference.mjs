// Telling a promise whose prose carries an open difference from an ordinary one (§tools.spec-agreed/differences-card):
// only the fixed sentence `It was agreed that <what was agreed>; this is not settled yet.` word for word, with
// <what was agreed> one sentence, counts. Ordinary words such as unanswered, unsettled, not answered or without an
// answer never do. Prose hard-wrapped at a line break (plus indentation) matches, since a line break between words is
// ordinary whitespace; a blank line (two or more line breaks) stays a paragraph break and never matches across it.
// Node stdlib only.
const OPEN_DIFFERENCE = /(?<![A-Za-z0-9_])It was agreed that [^\s;](?:(?:(?!\.(?=\s|$|;))[^;\r\n])*[^\s;\r\n.])?; this is not settled yet\.(?!\S)/;

/** Collapse a prose run with no line break or one line break (plus indentation) to a single space; keep blank lines. */
function unwrap(text) {
  return text.replace(/\s+/g, (ws) => ((ws.match(/\r\n|\r|\n/g) ?? []).length >= 2 ? "\n\n" : " "));
}

/** Whether `text` (a promise's prose) contains the fixed open-difference sentence, even hard-wrapped at a line break. */
export function hasOpenDifference(text) {
  return typeof text === "string" && OPEN_DIFFERENCE.test(unwrap(text));
}
