/**
 * The user's go-ahead to land, read from their words (§chat.worktrees/tool, `land`; §chat.worktrees/land-own-word). The
 * one place that knows those words: `worktree land` and Sova's merge queue read a message with `typedGoAhead`, and the
 * page refuses text that a card's view offers for the message box when `saysLanding`. The browser
 * bundles this file, so it imports nothing at all.
 */

/** How a landing takes its place in the merge queue's line: "strict" holds everything approved after it while it is
 *  out of the line (a set in order: each holds the next); "any" (or absent) lets others pass, as a plain Land does. */
export type LandOrder = "strict" | "any";
export const LAND_ORDERS: readonly LandOrder[] = ["strict", "any"];

/** The request the user's words asked for. */
export type RequestVia = "github-pr" | "gitlab-mr";
export const REQUEST_VIAS: readonly RequestVia[] = ["github-pr", "gitlab-mr"];

/** Sova's own messages and other sessions' arrive as user messages too: none of them is the user's typed word (the
 *  merge queue's wakes start "[merge-queue]", an Overseer's brief "[overseer-brief]", a chat queue's notes "[topic "
 *  whatever the queue's name or kind, the merge queue's requests among them). By the tag's start, never its sentence. */
const NOT_TYPED = /^\s*(?:sova:|\[from session |\[schedule |\[topic\s|\[merge-queue\b|\[overseer-brief\]|go ahead: land )/i;
/** Before the verb: words that make it a question, a condition or a refusal rather than the word to land now. */
const NOT_NOW = /\b(?:don'?t|dont|do not|never|not|no|should|shall|why|what|how|whether|when|once|after|before|until|if|wait|hold)\b/;

/** "without specs", "without its specs": its drafts stay behind. */
const WITHOUT_SPECS = /\bwithout (?:its |the |any )?specs?\b/i;
/** "skip review", "without review", "no review": no review step. */
const WITHOUT_REVIEW = /\b(?:skip(?:ping)? (?:the |its )?review|without (?:the |its |a |any )?review|no review)\b/i;
/**
 * A line that starts the way Sova starts one it composes for a press on a transcript card or an alignment ("cd_1: a:
 * Parquet.", "al_3: go ahead."): which one, and what follows the colon; null for any other line. The one recogniser of
 * such lines: a message is read for the user's word by it (below), Sova names the button behind a message by it
 * (server/message-input.ts), and text offered for the message box may hold none (src/lib/offered-text.ts). Sova puts "\n"
 * between two such lines and nowhere in one, so a composed message is split there and only there: whatever else a card's
 * words hold (U+2028 …) is still that line.
 */
export function pickLine(line: string): { id: string; says: string } | null {
	const m = /^\s*((?:al|cd)_\d+):([^]*)$/.exec(line);
	return m ? { id: m[1]!, says: m[2]! } : null;
}

/** A line Sova wrote from the answers picked on a card or an alignment: its words are the card's, never the user's. An
 *  alignment's only as the page composes it (src/lib/align-picks.ts picksMessage, held to this by
 *  server/pick-line-landing.test.ts), since the user may type "al_3: land it". */
function picked(line: string): boolean {
	const p = pickLine(line);
	return !!p && (p.id.startsWith("cd_") || /^ (?:take your recommendation on |my answers: )/.test(p.says));
}

/**
 * The user's go-ahead in their own words (§chat.worktrees/tool, `land`): the first line asks to land or merge
 * ("land it", "ok, merge it", "go ahead and land feat/x"), the verb within its first 40 characters and nothing
 * before it that asks, waits or refuses, and "not yet", "don't" or "do not" nowhere in that line. "without
 * specs" anywhere in the message lands it without its specs; "skip review" / "without review" / "no review" lands it
 * without the merge queue's review step. Asking for a request is a go-ahead too ("open a PR", "create an MR", "open a
 * merge request", "land it as a PR"): `via` names it (a pull request on GitHub, a merge request on GitLab), the same
 * rules applying to its verb. A line composed from a card's or an alignment's picks (`picked`) is never the user's word: a
 * message that starts with one is no go-ahead, and no flag is read from one. → {withoutSpecs, withoutReview, via?} | null (not a go-ahead).
 */
export function typedGoAhead(message: string): TypedGoAhead | null {
	if (typeof message !== "string") return null;
	const text = ownPart(message);
	if (NOT_TYPED.test(text) || !text.trim()) return null;
	const lines = text.trim().split("\n");
	if (picked(lines[0]!)) return null;
	const said = lines.filter((l) => !picked(l)).join("\n");
	// The user's own first line ends at any line break, as `saysLanding` reads an offered text.
	const line = linesOf(lines[0]!)[0]!.toLowerCase();
	const open = OPEN_REQUEST.exec(line);
	const verb = /\b(?:land|merge)\b/.exec(line);
	const at = open && (!verb || open.index <= verb.index) ? open.index : verb?.index;
	if (at === undefined || at > 40 || NOT_NOW.test(line.slice(0, at))) return null;
	if (/\bnot yet\b|\bdon'?t\b|\bdo not\b/.test(lines[0]!.toLowerCase())) return null;
	const asked = (open && open.index === at ? open[1] : undefined) ?? (verb ? AS_REQUEST.exec(line.slice(verb.index))?.[1] : undefined);
	const via: RequestVia | undefined = asked ? (/^(?:pr|pull request)$/.test(asked) ? "github-pr" : "gitlab-mr") : undefined;
	const order = orderWords(line);
	const then = thenWords(line.slice(at));
	const several = SEVERAL.test(line.slice(at));
	return { withoutSpecs: WITHOUT_SPECS.test(said), withoutReview: WITHOUT_REVIEW.test(said), ...(via ? { via } : {}), ...(order ? { order } : {}), ...(then ? { then } : {}), ...(several ? { several: true as const } : {}) };
}

/** A text's lines, at every character that may start a new one. */
export const linesOf = (text: string): string[] => text.split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/);

/**
 * Whether any line of a text would be read as the word to land, or as one of its waivers ("without specs", "skip
 * review"), once it stood in the user's message: what no one but the user may put there.
 */
export function saysLanding(text: string): boolean {
	return linesOf(text).some((l) => typedGoAhead(l) !== null || WITHOUT_SPECS.test(l) || WITHOUT_REVIEW.test(l));
}

/** The user's go-ahead (`typedGoAhead`): its flags, and what it says of the order. */
export interface TypedGoAhead {
	withoutSpecs: boolean;
	withoutReview: boolean;
	via?: RequestVia;
	/** "in order", "in strict order", "one after another": strict; "any order", "let others pass": any. */
	order?: LandOrder;
	/** "land a then b (then c)": the names in the order said (raw words; `userOrder` matches them to branches). */
	then?: string[];
	/** "land all", "land both", "land them": the user spoke of several branches (the chat still judges which). */
	several?: true;
}

const ANY_ORDER = /\b(?:in )?any order\b|\bwhatever order\b|\bno particular order\b|\blet (?:the )?others pass\b/;
/** Strict words, said of the landing itself: "strict order" anywhere; "in (that) order", "in sequence", "one after
 *  another" only in the clause of the verb (no comma or stop between), and never "looks / is / all good ... in order". */
const STRICT_ORDER = /\bstrict(?:ly)? (?:in )?order\b|\b(?:land|merge)\b[^,.;:!?]*?(?:\bin (?:the same |that |this |the right |the given )?order\b(?!\s+to\b)|\bin sequence\b|\bone (?:after|by) (?:another|the other|one)\b)/;
const NOT_ORDER = /\b(?:looks?|is|are|seems?|was|were|all good and)\s+in order\b/;
/** What the first line says of the order, "any order" read before "in order". */
function orderWords(line: string): LandOrder | undefined {
	return ANY_ORDER.test(line) ? "any" : STRICT_ORDER.test(line) && !NOT_ORDER.test(line) ? "strict" : undefined;
}

const SEVERAL = /\b(?:all|both|them|these|those|everything|every branch|each)\b/;
const NAME = String.raw`([a-z0-9_][\w./-]*)`;
const THEN_FIRST = new RegExp(`${NAME}(?:\\s+first)?\\s*,?\\s+(?:and\\s+)?then\\s+(?:land\\s+|merge\\s+)?${NAME}`, "g");
const THEN_MORE = new RegExp(`^(?:\\s+last)?\\s*,?\\s+(?:and\\s+)?then\\s+(?:land\\s+|merge\\s+)?${NAME}`);
/** "a then b", "a first, then b, then c": the names in that order (2 or more), else undefined. */
function thenWords(line: string): string[] | undefined {
	THEN_FIRST.lastIndex = 0;
	const m = THEN_FIRST.exec(line);
	if (!m) return undefined;
	const names = [m[1]!.replace(/[.,]+$/, ""), m[2]!.replace(/[.,]+$/, "")];
	let rest = line.slice(m.index + m[0].length);
	for (let n = THEN_MORE.exec(rest); n; n = THEN_MORE.exec(rest)) {
		names.push(n[1]!.replace(/[.,]+$/, ""));
		rest = rest.slice(n[0].length);
	}
	return names;
}

/** A held note's start (Sova's merge queue): a block that begins with this line, after a blank one. */
const HELD_NOTE = /^\[merge-queue held note (?:rq|ak)_/;
/**
 * The user's own words of a message: all of it, except when the user's answer carries a note the merge queue held for
 * it, which rides as the message's last block (a blank line, then its "[merge-queue held note …]" line). Nothing from
 * the first such block on is theirs, whatever it says ("land it", "without specs", "skip review").
 */
function ownPart(message: string): string {
	const lines = message.split(/\r\n|\r|\n/);
	for (let i = 1; i < lines.length; i++) if (lines[i - 1]!.trim() === "" && HELD_NOTE.test(lines[i]!)) return lines.slice(0, i - 1).join("\n");
	return message;
}

/** "open a PR", "create a new merge request", "raise an MR", "put up a pull request": the verb asks for a request. */
const OPEN_REQUEST = /\b(?:open|create|make|raise|submit|file|put up)\s+(?:up\s+)?(?:(?:a|an)\s+)?(?:new\s+)?(pr|pull request|mr|merge request)\b/;
/** "land it as a PR", "merge it as an MR". */
const AS_REQUEST = /\bas\s+(?:a|an)\s+(pr|pull request|mr|merge request)\b/;
