// Telling a promise whose prose carries an unanswered difference (§tools.spec-agreed/differences-card) from an ordinary
// one: the sentence says what was built and, in one sentence, what was agreed and that it is not settled yet. The
// phrase is free prose, so the common ways a chat writes it are matched ("not settled yet", "unanswered", "hasn't
// answered", ...). Node stdlib only.
const OPEN_DIFFERENCE = /\b(?:not\s+settled\s+yet|unsettled|unanswered|not\s+answered|hasn['’]?t\s+answered|has\s+not\s+answered|haven['’]?t\s+answered|have\s+not\s+answered|no\s+answer\s+yet|without\s+an?\s+answer|awaiting\s+(?:an?\s+|the\s+user['’]?s?\s+)?answer)\b/i;

/** Whether `text` (a promise's prose) carries an unanswered difference. */
export function hasOpenDifference(text) {
  return typeof text === "string" && OPEN_DIFFERENCE.test(text);
}
