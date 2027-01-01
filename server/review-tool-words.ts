// The review tool's words (`spec_review`): what its description and its fields say, one form for each kind of caller, so
// nobody reads about an operation it may not use. What an operation does, answers and refuses is server/spec-work/; who
// a caller is, server/review-callers.ts. The field names are held to the record's own types below.
import type { ReviewOp, ReviewOpName } from "../shared/spec-ledger";
import type { ReviewWho } from "./spec-work/index";

type Fields<K extends ReviewOpName> = Exclude<keyof Extract<ReviewOp, { op: K }>, "op"> | "draft" | "root";
/** Each operation: what it is for, the fields it needs, and those it may take. */
const OPS: { [K in ReviewOpName]: { says: string; needs?: Fields<K>[]; takes?: Fields<K>[] } } = {
  status: { says: "how far the review is: the groups, who has what, what has no result, what is reviewed again and why, what is open, what the done mark waits for", takes: ["draft", "root"] },
  plan: { says: "divide the review into groups, or get the division there is", takes: ["draft", "root"] },
  settle: { says: "settle the groups. Name only what moves (move) and what is too large (tooLarge); alone it accepts the proposal", takes: ["move", "tooLarge"] },
  take: { says: "get your work, or the same again with what already has a result", takes: ["part"] },
  begin: { says: "start on one promise, agreed line or the journey: answers a version, the files and the differences open there", needs: ["id"], takes: ["files", "draft", "root"] },
  report: { says: "record the result, with the version begin gave", needs: ["version", "result", "tried"], takes: ["why", "found", "still", "settled", "mistaken", "links"] },
  again: { says: "the fixes and rewording are in: what they touched is to be reviewed again", takes: ["draft", "root"] },
  second_look: { says: "ask once for another look at a difference you think is none", needs: ["difference"], takes: ["draft", "root"] },
  write_open: { says: "have Sova write each promise's list of open differences, before your notes and the mark", takes: ["draft", "root"] },
  sent: { says: "who a difference went to for its fix (to); one asked about on a card takes align's fix instead", needs: ["differences", "to"], takes: ["draft", "root"] },
  shown: { says: "with alignments off: the differences your reply puts to the user, each with the question as you ask it there", needs: ["questions"], takes: ["draft", "root"] },
  answer: { says: "with alignments off: what the user answered; the same again with released: true once it may be acted on, which gives the command that records each accepted one on its promise: run it as given, never write a decision of your own for it", needs: ["answers"], takes: ["message", "draft", "root"] },
  question_answered: { says: "the user answered a worker's question", needs: ["question"], takes: ["draft", "root"] },
  release: { says: "take back what a reviewer that ended left unfinished", needs: ["reviewer"], takes: ["draft", "root"] },
  result: { says: "what you finished of each promise you built, or the fix of a difference", needs: ["results"], takes: ["again", "draft", "root"] },
  nobody: { says: "a promise nobody can take, with why: a question for the user", needs: ["id", "why"], takes: ["again", "draft", "root"] },
  withdraw: { says: "your question no longer needs an answer", needs: ["question"], takes: ["draft", "root"] },
  intent: { says: "why a promise's words were changed in a draft", needs: ["id", "reason"], takes: ["authored", "again", "draft", "root"] },
};

/** What each caller is offered, in the order it uses them. */
export const OPS_OF: Record<ReviewWho, readonly ReviewOpName[]> = {
  chat: ["plan", "status", "sent", "again", "second_look", "write_open", "shown", "answer", "question_answered", "release", "begin", "report", "result", "nobody", "intent"],
  "review-coordinator": ["status", "settle", "release"],
  reviewer: ["take", "begin", "report"],
  coordinator: ["nobody", "withdraw", "begin", "report", "result", "intent"],
  worker: ["result", "withdraw", "begin", "report", "intent"],
};

const FINISH = "Finish each affected promise before landing: begin per §id (its draft too), compare its words with what was built, then report. An edit to either asks for a new begin and report. Update only approved changes and differences shown on the card. Words already out of date: ask before rewriting. Short of what was agreed: surface it for decision, never silently weaken the promise. Record an intent for each changed version. Landing notes are still recorded apart.";
const OTHERS = "In a draft with an agreed list others review the work: record results there, not reviews, unless your brief asks for one. Otherwise:";
const LEADS: Record<ReviewWho, string> = {
  chat: `Record and follow the review of a piece of work, promise by promise, in the record Sova keeps of it. Needs Spec on. Where AGREED.md's check runs, reviewers you start do the reviewing, and a review of your own never counts for the done mark. ${FINISH}`,
  "review-coordinator": "Run the review of finished work: settle its groups, follow how far it is, and hand on what a reviewer left. You review nothing yourself.",
  reviewer: "Review finished work: take what Sova gives you, then begin and report for each part of it, one at a time. Nothing else counts as your review.",
  coordinator: `Record a promise nobody can take, and your own part of the review record. Needs Spec on. ${OTHERS} ${FINISH}`,
  worker: `Record what you finished, promise by promise, and any question you stopped on. Needs Spec on. ${OTHERS} ${FINISH}`,
};
const SAFE = "A refusal says why, and nothing was saved. If a call's outcome is unknown, make the same call again: nothing is saved twice.";

const text = (description?: string) => ({ type: "string", ...(description ? { description } : {}) });
const list = (items: object, description?: string) => ({ type: "array", items, ...(description ? { description } : {}) });
const one = (values: readonly string[], description?: string) => ({ type: "string", enum: values, ...(description ? { description } : {}) });
const shape = (properties: Record<string, object>, required: string[]) => ({ type: "object", properties, required, additionalProperties: false });

const FIELDS = {
  id: text("begin: \"§a.b/c\", an agreed line (\"A3\") or \"journey\". nobody, intent: the promise."),
  draft: text("The spec draft. Left out: the only one there with an agreed list, or of several this chat's own. begin and intent without it are about the official promise."),
  root: text("The project folder, when several you work in hold that draft."),
  version: text("As begin gave it."),
  files: list(text(), "Code that matters and the promise doesn't list, from the project's top."),
  tried: list(shape({ how: one(["test", "ran", "read"]), what: text("A few words: the test, what you ran, what you read.") }, ["how", "what"]), "At least one."),
  why: text("report: a short summary; for unchecked, what stopped you. nobody: why."),
  found: list(
    shape(
      {
        kind: one(["differs", "stale", "choice"], "differs: what was built isn't what was agreed or promised. stale: the promise's words are out of date. choice: something left to the chat came out otherwise."),
        line: text("The agreed line it differs from."),
        about: text("On a line or the journey: the promise it is about."),
        with: text("The other promise, when two contradict each other."),
        agreed: text(), built: text(), why: text(), cost: text(),
      },
      ["kind", "agreed", "built", "why"],
    ),
    "New differences, one entry each, in words the user understands without the code or the spec.",
  ),
  still: list(text(), "Ids of differences you were shown and found again, and of an open one from an agreed line, found in this work and not fixed since, when this one differs by it too."),
  settled: list(text(), "Ids of differences you were shown that are gone."),
  mistaken: list(shape({ difference: text(), why: text() }, ["difference", "why"]), "Differences you were shown that never were one, with why. Not one you found or fixed yourself."),
  difference: text("Its id: find_…"),
  links: list(text(), "The journey: the links you checked, such as \"L1\"."),
  part: { type: "number", description: "The next part of a long answer." },
  move: list(shape({ ids: list(text()), to: text("A group, \"last\" (agreed lines only) or a new name.") }, ["ids", "to"]), "Promises and agreed lines to put elsewhere. The rest stays as proposed."),
  tooLarge: list(shape({ group: text(), why: text() }, ["group", "why"]), "Areas too large for one reviewer."),
  reviewer: text("Its ag_NN, or a name only one has."),
  differences: list(text(), "Ids: find_…"),
  to: text("Its ag_NN, or \"me\"."),
  questions: list(shape({ difference: text(), ask: text("The question as you put it to the user, on one line. An accept publishes it in the spec: no quotation marks, backticks, ids or home paths. Left out, the spec gets a plain question.") }, ["difference"])),
  answers: list(shape({ difference: text(), choice: one(["accept", "change"]), text: text("The answer, as they said it."), released: { type: "boolean", description: "It may be acted on." } }, ["difference", "choice", "text"])),
  message: text("The user's message, when it isn't their newest."),
  question: text("The question's number, as it was given: \"4.0\", or with its work, \"wk_…:4.0\"."),
  results: list(
    shape(
      {
        id: text("The promise; for stopped also an agreed line (\"A3\")."),
        result: one(["met", "partly", "not-met", "stopped"]),
        part: text("Which part, when the whole promise wasn't yours."),
        question: text("stopped: what you ask. For a question you asked before: its number instead, as you were given it (\"4.0\")."),
        line: text("stopped: the agreed line it is about."),
        fixes: text("The difference this fixes: find_…"),
      },
      ["id", "result"],
    ),
    "One entry each. All your parts of one promise go in one call.",
  ),
  again: { type: "boolean", description: "True only to record once more what you said before, after something newer, or to ask one more question on the same promise." },
  reason: text("In a sentence, with no paths, private text or ids."),
  authored: { type: "boolean", description: "True only when you made this exact change yourself." },
} satisfies Record<string, object>;

/** `report`'s and `result`'s field share a name and never meet in one form's words: a report's values, as `result` on the call itself. */
const RESULT = one(["matches", "differs", "unchecked"], "report: matches, differs (name at least one difference) or unchecked (you couldn't tell; say why).");

/** The description and the schema for one kind of caller. */
export function reviewToolWords(who: ReviewWho): { description: string; parameters: Record<string, unknown> } {
  const ops = OPS_OF[who];
  const used = new Set<string>(ops.flatMap((op) => [...(OPS[op].needs ?? []), ...(OPS[op].takes ?? [])]));
  const lines = ops.map((op) => {
    const { says, needs = [], takes = [] } = OPS[op] as { says: string; needs?: string[]; takes?: string[] };
    const more = takes.filter((f) => f !== "draft" && f !== "root").map((f) => `${f}?`);
    return `${op} {${[...needs, ...more].join(", ")}}: ${says}.`;
  });
  const all: Record<string, object> = { ...FIELDS, result: RESULT };
  return {
    description: [LEADS[who], ...lines, SAFE].join("\n"),
    parameters: { type: "object", properties: { op: one(ops), ...Object.fromEntries(Object.entries(all).filter(([name]) => used.has(name))) }, required: ["op"], additionalProperties: false },
  };
}

/** What one operation takes, for the tests that hold every text naming one to it. */
export const fieldsOf = (op: ReviewOpName): { needs: readonly string[]; takes: readonly string[] } => ({ needs: OPS[op].needs ?? [], takes: OPS[op].takes ?? [] });
