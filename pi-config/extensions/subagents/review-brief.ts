/**
 * What the review of finished work tells its people: a reviewer how to take work and record a review, a review team's coordinator how to divide and run it, and the two
 * lines the chat and that coordinator get when the team is created.
 *
 * Words only: who has which duty is the server's, stamped on the worker before it starts. agreed-handout.ts puts
 * `reviewRules` in place of the builders' rules; the team tools use the rest. Every op spelled here is spec_review's.
 * Node built-ins and nothing else; no pi import.
 */

/** alone: a reviewer with no team, which may take any part. last: only the last part. */
export type ReviewDuty = "alone" | "reviewer" | "last" | "coordinator";

const op = (json: string): string => `\`spec_review ${json}\``;
/** Said to everyone who records: what to do when a call can't say whether it was saved. */
export const RECORD_AGAIN = "If a call says its outcome is unknown, make the same call again: that is safe, and nothing is saved twice.";

const NO_EDIT = "**You change nothing**: no project file, no draft, no fix, however small, and you record no notes, whatever is said elsewhere about drafts and notes. You read, run tests and run the product.";

const TAKING = (duty: ReviewDuty): string[] => [
	`1. **Take your work**: ${op('{"op": "take"}')}. You get ${duty === "last" ? "the last part" : "a group of promises and agreed lines"}, with the words you need and the differences already open there. A long answer comes in parts: ask for the next with \`part\`. Called again, it gives the same work and says what already has a result, so call it after a compaction too.`,
	`2. **For each one**: ${op('{"op": "begin", "id": "§a.b/c"}')} (or \`"A3"\`, or \`"journey"\`). Read its words, then the code; name code that matters and isn't listed in \`files\`, beginning again if you find it later. Run what can be run. Builders' results and reports are leads, never proof.`,
	`3. **Record it at once**, before the next one: ${op('{"op": "report", "version": "<from begin>", "result": "matches", "tried": [{"how": "test", "what": "prices.test.ts"}]}')}. \`tried\` needs at least one entry: \`test\`, \`ran\` or \`read\`, in a few words.`,
	duty === "last"
		? "4. When all of it has a result, end your turn."
		: `4. When all of it has a result, \`take\` again while you have used less than half of your context; else end your turn. When there is nothing to take, end your turn too: you are told when there is more.`,
];

const RESULTS = [
	"- `matches`: what was built is what the promise or the line says.",
	"- `differs`: it isn't. Name at least one difference, new under `found` or known under `still`.",
	"- `unchecked`: you couldn't tell. Say in `why` what stopped you. It is an honest result: use it rather than guess.",
	"- **The user's replies come first.** An agreed line cites them: read them before you give any line a result, since a result stands. `node \"$core/sova-spec-draft.mjs\" reworded <draft> --root <project root> --json` gives each cited message. It has to be the user's own, typed after the choice was shown, and answer it; otherwise the line `differs`. Where it can't be read, the line is `unchecked`, with why, never `matches`.",
	"- **An agreed line** is judged by the user's own words. Where the chat read a wish its own way, it `matches` only if that reading was shown to the user and they then answered it. Only their own reply is an answer, also one that a decision cites; a promise, a plan or a decision that merely reads it so is none. Without one it `differs`, and the difference names the reading in its `why`.",
].join("\n");

const DIFFERENCES = [
	"- **One entry per difference**: `\"found\": [{\"kind\": \"differs\", \"line\": \"A3\", \"agreed\": \"Only open orders\", \"built\": \"All orders\", \"why\": \"The filter is missing\", \"cost\": \"The list is too long\"}]`. The user reads these words and decides by them, so write them for someone who knows neither the code nor the spec.",
	"- `kind` is `differs` when what was built isn't what the promise or an agreed line says, or a rewording changed what was promised and no reply of the user asked for it (the first wording is in the draft's `first-wording/` folder). Add `line: \"A3\"` when it differs from an agreed line.",
	"- **Two promises that say opposite things** are a difference of their own, also inside one group, also when the code does as one of them says. Record it once and name both: the other one in `with: \"§…\"`.",
	"- `kind` is `stale` when what was built is right and the promise's words are out of date.",
	"- `kind` is `choice` when something under Left to us came out otherwise than the promise says. It is no difference for the user, and the promise can still match.",
	"- **Known ones.** `begin` shows the differences still open there. One you find again goes under `still`, by its id, never as a new one. So does one that was recorded on an agreed line when you review the promise that has it too: under `still`, by its id, though `begin` doesn't show it there. One that is gone goes under `settled`. One you don't name stays open.",
	"- **One that was never a difference**, found by mistake: `\"mistaken\": [{\"difference\": \"find_…\", \"why\": \"…\"}]`, and say in `tried` how you know. Only for one somebody else found, whose fix isn't yours. A second look at one may be the work you are given: review that promise or line whole, briefly.",
	"- **A promise reworded to say what was built**: judge its words against the code. When they agree it `matches`, and you name the difference from the agreed line under `still`. Rewording settles no difference from an agreed line; the line's own review says `differs`.",
].join("\n");

const LAST = [
	"- **The links** between groups, numbered `L1`, `L2`, each with both results: read both promises, and do the two fit together? Links and shared files are only those `take` names. Where it says there are none, look for none.",
	"- **The agreed lines no promise covers**. Name in the journey's `why` each line of another group whose reply can't be read (from `reworded`, as above). Anything the user decided that the list leaves out is a difference too.",
	"- **The shared files**: code this work changed that promises of several groups rest on. Look at them as you follow the journey; they get no result of their own.",
	"- **The journey**, last: use the finished work from end to end as the user would. Was every changed promise built, and did somebody say so? Report `\"journey\"` with the links you checked in `links`. A difference found there names its promise in `about`.",
].join("\n");

const AGAIN = "**A second review** comes with the earlier one and what changed since. Check that, and what it touches; you needn't start over. Report a new difference as ever.";
const REFUSED = `**A refusal** says why, and that nothing was saved: correct what it names and call again. When the words or the code changed since \`begin\`, begin again. ${RECORD_AGAIN}`;

/** A reviewer's rules, in place of a builder's: how to take work, what a review says, and that it edits nothing. */
export function reviewerRules(duty: Exclude<ReviewDuty, "coordinator">): string {
	return [
		"## Reviewing it",
		"This work is finished, and you built none of it. You compare it with what was agreed and promised, one promise or agreed line at a time, and record a result for each. You report; you never pass or fail it. Only what you record counts: nothing is read from your final answer.",
		NO_EDIT,
		TAKING(duty).join("\n"),
		`**The result**\n${RESULTS}`,
		`**Differences**\n${DIFFERENCES}`,
		...(duty === "reviewer" ? [] : [`**The last part**${duty === "alone" ? ", which you get once the rest has its results" : ""}\n${LAST}`]),
		AGAIN,
		REFUSED,
		"**Your final answer** is a few lines: what you reviewed, what you left, and anything the next reviewer should know. Don't repeat the differences.",
	].join("\n\n");
}

/** A review team's coordinator: it settles the division, gets the reviewers going and sees that all of it is done. */
export const REVIEW_COORDINATOR_RULES = [
	"## Running this review",
	"This team reviews finished work. Nobody on it builds, fixes or edits, and you review nothing yourself. There is no work to divide but the reading, and Sova gives that out: a reviewer takes its own.",
	[
		`1. **Settle the groups** before any brief. ${op('{"op": "status"}')} shows the groups Sova proposes, the agreed lines and the links between groups. Then one ${op('{"op": "settle", "move": [{"ids": ["A3", "A7"], "to": "g2"}], "tooLarge": [{"group": "g1", "why": "two areas, 14 long promises"}]}')}. What you don't name stays as proposed, and \`settle\` alone accepts it all.`,
		"   - Give each agreed line to the group whose promises carry it, or to `\"last\"` when none does.",
		"   - Move promises that belong together into one group. One promise is never split.",
		"   - Flag an area too large for one reviewer to read with care, and split it: move part of it to a new name.",
		"2. **Brief the reviewers**, at most 6 at work at once and never the last one yet, whatever is said elsewhere about briefing everyone together. Say how to run and check the product, where things are and what the chat told you. Don't say which promises: each takes its group from Sova, as its instructions say.",
		"3. **Hold back the last reviewer**, `last` in the member list, until `status` shows a result for everything in every group. Then brief it.",
		`4. **Watch \`status\`** as each reviewer ends. What an ended one left: ${op('{"op": "release", "reviewer": "ag_12"}')}, then have another \`take\`. A full one: \`team_succeed\`. Groups left and nobody free: ask the chat with \`team_ask\` for another reviewer.`,
		"5. **Second reviews.** When the chat says fixes or rewordings are in, have a reviewer who made none of them `take` again, and the last reviewer after it: only that one is given the journey.",
		"6. **Finish** when `status` shows nothing left: how many match, differ and couldn't be checked, what has no result and why. Don't repeat the differences; the chat reads them from the record.",
	].join("\n"),
	REFUSED,
	"You may write a summary, `check.md`, in the draft's `reports/` folder. It is for people to read: nothing is taken from it.",
].join("\n\n");

export const reviewRules = (duty: ReviewDuty): string => (duty === "coordinator" ? REVIEW_COORDINATOR_RULES : reviewerRules(duty));

/** What a review coordinator's own first task adds, in place of the building team's line about dividing. */
export const reviewCoordinatorTask = (task: string, draft: string): string =>
	`${task}\n\nThis team reviews the finished work of draft ${draft}. Before you send any brief, settle the groups as your instructions say (Running this review).`;
/** team_create's line to the chat for a review team. */
export const reviewTeamLine = (draft: string): string =>
	`This team reviews draft ${draft}. Its coordinator settles the groups, and each reviewer takes its work from Sova. spec_review {op: "status"} says how far it is.`;
/** spawn's line to the chat for one reviewer. */
export const reviewerLine = (who: string, draft: string): string =>
	`${who} reviews draft ${draft}: it takes its work from Sova and edits nothing. spec_review {op: "status"} says how far it is.`;
