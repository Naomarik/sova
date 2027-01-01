/**
 * The agreed hand-out (§tools.spec-agreed/handout): what a spec worker is given of the drafts in its own
 * work tree that hold an agreed list. Its standing instructions carry the whole list, the § and title of
 * every promise the draft changes, how to record what it finished, when to stop and ask, and where its report goes; its brief is followed
 * by the whole text of the changed promises it names (all of them when it names none).
 *
 * Composed in the session that starts the worker, at that moment, from the worker's work tree. Nothing
 * here is part of the worker's assignment (the roster, a handover note and a successor repeat only the
 * brief), and nothing here can stop a worker from starting: a list that can't be read is said, not thrown.
 * No list: nothing, and every text is what it was. Later changes: mode/agreed-watch.ts, in the worker.
 * Node builtins, mode/agreed-watch.ts and the spec core only; no pi imports.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { asOf, draftsIn, listText, promiseText, type AgreedState, type DraftHad } from "../mode/agreed-watch.ts";
import { changedPromises, listedDrafts, type ChangedPromise, type ListedDraft } from "../spec/core/agreed.mjs";
import { REPORTS_DIR } from "../spec/core/layout.mjs";
import { roleSlug } from "./coordination.ts";
import { RECORD_AGAIN, reviewRules, type ReviewDuty } from "./review-brief.ts";

/** The top of the work tree `cwd` is in, where its drafts are; undefined where no spec is above it. */
export function specRootOf(cwd: string): string | undefined {
	for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
		if (fs.existsSync(path.join(dir, ".sova", "spec"))) return dir;
		if (fs.existsSync(path.join(dir, ".git")) || path.dirname(dir) === dir) return undefined;
	}
}

const ID_RE = /§[a-z][a-z-]*(?:\.[a-z][a-z-]*)?\/[a-z][a-z-]*(?![A-Za-z0-9_]|-[A-Za-z0-9])/g;
/** Every § a text names, whole: `§a.b/c` is never read out of `§a.b/cd`. */
export const namedIds = (text: string): Set<string> => new Set([...text.matchAll(ID_RE)].map((m) => m[0].replace(/-+$/, "")));

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whether a text names a draft: its name whole. A name that is one plain word needs "draft", a path or quotes beside it. */
export function namesDraft(text: string, name: string): boolean {
	const n = escaped(name);
	if (new RegExp(`drafts/${n}(?![\\w-])|[\`"'“]${n}[\`"'”]|\\bdraft:?\\s+${n}(?![\\w-])|(?<![\\w-])${n}\\s+draft\\b`, "i").test(text)) return true;
	return /[^A-Za-z]/.test(name) && new RegExp(`(?<![\\w-])${n}(?![\\w-])`).test(text);
}
const named = <D extends { name: string }>(drafts: readonly D[], text: string): readonly D[] => {
	const hits = drafts.filter((d) => namesDraft(text, d.name));
	return hits.length ? hits : drafts;
};

/** What the tool's answer says was handed over, per draft. */
export interface Handed { draft: string; lines?: number; promises: number; bytes: number; unreadable?: string; problems?: string[]; /** Folders of another work tree's copy of the draft, whose differing words were handed over too. */ differing?: string[] }

export interface HandoutWorker {
	/** Its role, or its name when it has none: its report's file name. */
	name: string;
	/** A team's coordinator: every promise. */
	coordinator?: boolean;
	/** The coordinator of a team that builds from an agreed list: it divides the promises before anyone builds. */
	divides?: boolean;
	/** It reviews this draft, or runs its review team: other rules, no report file, and its promises come with the work it takes. */
	review?: { duty: ReviewDuty; draft: string };
	/** Has team_ask. */
	teamAsk?: boolean;
	/** Can write files: keeps a report file. */
	writes: boolean;
	/** Created with its role alone: its promises come with its brief. */
	unbriefed?: boolean;
}

const size = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`);
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;
/** One line of a tool's answer; `who` as the caller names the workers. */
export function handedLine(who: string, handed: readonly Handed[]): string | undefined {
	if (!handed.length) return undefined;
	return `Handed to ${who}: ${handed.map((h) => {
		const what = [h.lines === undefined ? undefined : plural(h.lines, "agreed line"), plural(h.promises, "promise")].filter(Boolean).join(" and ");
		return `draft ${h.draft}, ${what} (${size(h.bytes)})`
			+ (h.unreadable ? `; its agreed.md can't be read (${h.unreadable}), so the list itself was not handed over: fix it and tell the worker` : "")
			+ (h.problems?.length ? `; not read: ${h.problems.join(", ")}` : "")
			+ (h.differing?.length ? `; also what differs in its copy in ${h.differing.join(" and ")}` : "");
	}).join("; ")}.`;
}

/** The drafts with an agreed list in the worktrees a chat tracks (`trees`: their folders), each with its work tree's top. */
export const heldIn = (trees: readonly string[]): { draft: string; root: string }[] =>
	[...new Set(trees.filter((t) => fs.existsSync(t)).flatMap((t) => specRootOf(t) ?? []))].flatMap((root) => listedDrafts(root).map((d) => ({ draft: d.name, root })));
/** How workers started, by what one of them needs to start anew: alone, as a whole team with no list, or one member of a team. */
export type StartedAs = "worker" | "team" | "member";
// A team is settled as one that builds from a list when it is created, and its roles and name stay taken.
const ANEW: Record<StartedAs, string> = {
	worker: "Whoever works on such a draft needs it: stop that worker, then start it anew with that folder as its cwd.",
	team: "If this team builds such a draft, its coordinator needs it too: stop all its members, its coordinator and monitor too, then create it anew under another name, with that folder as each member's cwd.",
	member: "One that works on such a draft needs it: stop that member, then add it anew under another role, with that folder as its cwd.",
};
/** The line for workers who were handed nothing while such a worktree has a list: where it is, and how they get it. */
export const notHandedLine = (who: string, held: readonly { draft: string; root: string }[], as: StartedAs): string =>
	`Nothing of an agreed list was handed to ${who}, because none is in the folder they started in: ${held.map((h) => `draft ${h.draft} has one, in ${h.root}`).join("; ")}. If their work is something else, leave them running. ${ANEW[as]} Sova hands one that has to keep running nothing of it: send it the path of that draft's agreed.md and its promises to read, and have it record what it finished with spec_review, naming the draft.`;

/** A draft's reports directory: its own `reports/` folder, beside the draft (it travels with the draft and never lands). */
export const reportsDirOf = (draftDir: string): string => path.join(draftDir, REPORTS_DIR);

/** Names no worker's report takes. */
const KEPT_REPORTS = ["division", "check"];

/**
 * The report file for `name` in the draft's reports directory `dir`: `<slug>.md`, or `-2`, `-3` … when another
 * worker has it. Taken by creating it with its title, so two workers started together never get one file.
 * `division.md` is the coordinator's, and `check.md` the reviewers' summary.
 */
export function takeReport(dir: string, name: string): string {
	const slug = roleSlug(name);
	try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch { /* named all the same */ }
	for (let n = KEPT_REPORTS.includes(slug.toLowerCase()) ? 2 : 1; ; n++) {
		const file = path.join(dir, `${slug}${n === 1 ? "" : `-${n}`}.md`);
		try {
			fs.writeFileSync(file, `# Report: ${name}\n`, { flag: "wx", mode: 0o600 });
			return file;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") return file;
		}
	}
}

const titleLine = (p: ChangedPromise): string => `- ${p.id}${p.title ? ` — ${p.title}` : ""}${p.state === "removed" ? " (removed by the draft)" : ""}`;

/** The list, whole, and the draft's changed promises by § and title. */
function listSection(draft: ListedDraft, promises: readonly ChangedPromise[], at: number, reviews = false): string {
	const list = draft.agreed.state === "ok"
		? `What the user decided, word for word (${asOf(at)}):\n${listText(draft.name, draft.agreed.text)}`
		: `Its agreed.md can't be read (${draft.agreed.why}): ${reviews ? "say so in each result it touches; never guess what they decided" : "ask for the user's decisions before you build on a guess of them"}.`;
	return [
		`## Draft \`${draft.name}\``,
		`Its promises are in ${path.join(draft.dir, "spec", "claims")}.`,
		list,
		promises.length ? `The promises this draft changes (${reviews ? "the words of yours come with the work you take" : "you get the words of those your brief names by §, or of all when it names none"}):\n${promises.map(titleLine).join("\n")}` : "The draft changes no promise yet.",
	].join("\n\n");
}

/**
 * What another work tree's draft of the same name says differently, words and all, for the coordinator, who divides
 * both; undefined when the two copies say the same. Handed over at the start only: a later change in it isn't watched.
 */
function doubleSection(draft: ListedDraft, promises: readonly ChangedPromise[], other: ListedDraft): string | undefined {
	const there = changedPromises(other.dir);
	const had = new Map(promises.map((p) => [p.id, p.hash]));
	const differ = there.promises.filter((p) => had.get(p.id) !== p.hash);
	const ids = [...differ.map((p) => p.id), ...promises.filter((p) => !there.promises.some((q) => q.id === p.id)).map((p) => `${p.id} (not changed there)`)];
	const list = JSON.stringify(other.agreed) !== JSON.stringify(draft.agreed);
	if (!ids.length && !list && !there.problems.length) return undefined;
	const what = [list ? "its agreed list" : undefined, ids.length ? ids.join(", ") : undefined, there.problems.length ? `files that can't be read (${there.problems.map((p) => p.file).join(", ")})` : undefined].filter(Boolean).join("; ");
	return [
		`**Another work tree of this team has its own copy of this draft, and it differs**: ${other.dir}. Different there: ${what}. Its words follow: divide them too, and say in a brief which copy you mean. You aren't told when this copy changes, so look there again before you brief on it.`,
		...(list ? [other.agreed.state === "ok" ? listText(draft.name, other.agreed.text) : `Its agreed.md can't be read (${other.agreed.why}).`] : []),
		...differ.map((p) => promiseText(draft.name, p)),
	].join("\n\n");
}

const reportRule = (reports: readonly string[]): string => [
	reports.length
		? `Keep your own report in ${reports.map((r) => `\`${r}\``).join(" and ")}${reports.length > 1 ? " (one per draft)" : ""}, in the draft's \`${REPORTS_DIR}/\` folder, and add to it as each part is finished.`
		: "You can't write files, so give your report in your final answer.",
	"If your brief names another file for your report, use that file. Whatever your brief asks for in it, the report keeps one heading per promise you worked on, `## §id`, and has what the brief asks for as well.",
	"Under each heading: **Built** (what, and the files), **Chose** (each choice the promise left open, why, and what it costs) and **Not checked** (what you didn't verify). Write only about your own work and never edit another worker's report; you needn't label or judge how the result differs from the plan.",
	"Leave the rest of the draft and its notes to the chat or its spec writer unless your brief says otherwise, whatever is said above about recording notes there.",
].join(" ");

/** Its results as facts, promise by promise: nothing reads them from the report. */
const RESULT_RULE = [
	"**Record what you finished**, as each part is done, with `spec_review {\"op\": \"result\", \"results\": [{\"id\": \"§a.b/c\", \"result\": \"met\"}]}`; one call can hold several.",
	"`result` is `met`, `partly`, `not-met` or `stopped`. When only part of a promise was yours, say which in `part`; with no `part` it is for the whole promise. Give all your parts of one promise in one call: a later call replaces what you said of that promise before. A part that is still stopped goes in again as `stopped`, with its question's number in `question`; once you finished it, say what it is now.",
	"When you were sent a difference to fix, add its id: `fixes: \"find_…\"`.",
	"This is your own word on your work, never a review, and nothing reads it from your report.",
	RECORD_AGAIN,
].join(" ");

const askRule = (w: HandoutWorker): string => {
	const how = w.coordinator
		? "Ask the chat with `team_ask`. When a member asks such a question, pass it to the chat with `team_ask` as the member put it: only the user answers it, never you. Hand the answer back to the member; it goes on the agreed list as a line of its own."
		: w.teamAsk
			? "Then ask the same with `team_ask`. Only the user answers it, through your coordinator and the chat; the answer goes on the agreed list as a line of its own, and you continue from that."
			: "Then ask the same by ending your turn with an answer. Only the user answers it, through the chat; the answer goes on the agreed list as a line of its own, and you continue from that.";
	const record = w.coordinator ? "" : " Record it first: a result `stopped` with your `question`, on the promise it is about, or on the agreed line (`\"id\": \"A3\"`) when no promise covers it. It stays open until it is answered. In a later call name it by the number you were given, in `question`, not by its words; one more question on the same promise needs `again: true`. Only when it no longer needs an answer, `withdraw` it by that number.";
	return `**Stop that part and ask** when an agreed line can't be met, when meeting it would break another agreed line, or when you can't tell whether a choice is the user's. Never build a workaround and report the line as met. Say which line, why it can't be done, what you tried, and the options you see. Go on with your other parts.${record} ${how}`;
};

/** How a coordinator divides the promises (§tools.spec-agreed/division): `divisions`, one file per draft. */
const divideRule = (divisions: readonly string[]): string => [
	"## Dividing the promises",
	[
		`- **Write the division before you send any brief**, in ${divisions.map((d) => `\`${d}\``).join(" and ")}, whole even when you brief one member at a time: a line per promise the draft changes, with each worker that has it and which part. It is no project file, so writing it is yours.`,
		"- **None is dropped.** Every changed promise names at least one worker. Write one nobody can take as `nobody`, with why, record it too, with `spec_review {\"op\": \"nobody\", \"id\": \"§a.b/c\", \"why\": \"…\"}`, and tell the chat with `team_report` before building starts. The member list in your task and `team_roster` name each member's kind of work: a promise that needs building and has only members who are told not to edit, or have no tool that edits, counts as nobody's.",
		"- **A promise may have several workers.** Say in each one's brief which part is its own and who has the others. It is met only when its parts together meet it, so look for the part each may think another has.",
		"- **Name each promise in a brief by its full §**, never a short form: Sova adds its words after your brief. A brief that names none is followed by every changed promise.",
		"- **Never ask for a report in another form.** A brief may name the report's file and ask for more in it, but every report keeps one `## §id` heading per promise: the Spec tab shows each promise what was written on it by them. What each member finished is what it recorded, never the report.",
		"- **The tasks the chat wrote are yours to divide.** Keep what they ask for. You may move work between members so that every promise has one, and you tell the chat with `team_report` what you moved. What the chat itself sent a member stays that member's work.",
		"- **When a promise is added or changed midway**, update the division before the work on it goes on.",
	].join("\n"),
].join("\n\n");

/** How a worker works to what it was handed. */
const rulesText = (w: HandoutWorker, reports: readonly string[]): string => w.review ? reviewRules(w.review.duty) : [
	"## Working to it",
	[
		"- **An agreed line outranks your brief** and any plan you were handed, whatever either of them says wins. Where they disagree, stop that part and ask.",
		"- **Go on alone** where the promise or the list leaves the choice open: take the simple answer, and report what you chose, why, and what that costs.",
		...(w.coordinator ? [] : [`- ${RESULT_RULE}`]),
		`- ${askRule(w)}`,
		`- **Report.** ${reportRule(reports)}`,
	].join("\n"),
].join("\n\n");

/** The standing instructions: the lists, then how to work with them. */
function standing(w: HandoutWorker, sections: readonly string[], reports: readonly string[], divisions: readonly string[]): string {
	return [
		...(w.review
			? ["# What the user agreed, and the promises under review", "The agreed list below is what the user decided. The promises say how it is carried out."]
			: ["# What the user agreed, and the promises you build against", "You are coding against the agreed list below: what the user decided. The promises say how it is carried out."]),
		...sections,
		rulesText(w, reports),
		...(w.divides ? [divideRule(divisions)] : []),
	].join("\n\n");
}

/** The listed drafts a new worker or team in `root` is for, by the hand-out's rule: those `text` names, else all. */
export const draftsFor = (root: string, text: string): string[] => named(listedDrafts(root), text).map((d) => d.name);

const promiseSection = (blocks: readonly string[], at: number, resumed = false): string =>
	[`[Added by Sova, not part of the brief] ${resumed ? "Your promises" : "The promises of this brief"}, whole, word for word (${asOf(at)}):`, ...blocks].join("\n\n");

/** The text, how much of it is the user's words, and what the worker now has. */
export interface Handout {
	/** Ends the standing instructions. */
	standing: string;
	/** Follows the brief (absent: nothing to add, or the worker starts with no message). */
	brief?: string;
	state: AgreedState;
	handed: Handed[];
}

const hadOf = (list: readonly ChangedPromise[], at: number): DraftHad["promises"] => Object.fromEntries(list.map((p) => [p.id, { hash: p.hash, at }]));
const bytesOf = (texts: readonly string[]): number => texts.reduce((n, t) => n + Buffer.byteLength(t), 0);
const problemsOf = (problems: readonly { file: string; why: string }[]): Pick<Handed, "problems"> => (problems.length ? { problems: problems.map((p) => `${p.file} (${p.why})`) } : {});

/**
 * What a worker starts with. `brief` is its own task (what its § are read from), `context` everything its
 * brief says (what a draft's name is read from). `prior`: what it, or the worker it takes over from, was
 * given before; those promises are its again. `only`: the drafts its team builds from. `resumed`: no message is sent, so its promises stand in its
 * instructions, and it keeps its report.
 */
export function startHandout(o: { roots: readonly string[]; only?: readonly string[]; worker: HandoutWorker; brief: string; context?: string; prior?: AgreedState; resumed?: boolean; now?: number }): Handout {
	const at = o.now ?? Date.now();
	const unbriefed = o.resumed ? o.prior?.unbriefed === true : o.worker.unbriefed === true;
	const state: AgreedState = { v: 1, roots: [...o.roots], ...(unbriefed ? { unbriefed: true as const } : {}),
		worker: { name: o.worker.name, writes: o.worker.writes, ...(o.worker.teamAsk ? { teamAsk: true } : {}), ...(o.worker.coordinator ? { coordinator: true } : {}), ...(o.worker.review ? { review: o.worker.review } : {}) }, drafts: {} };
	const { drafts: listed, doubles } = draftsIn(o.roots);
	const priorDrafts = listed.filter((d) => o.prior?.drafts[d.name]);
	const only = o.worker.review ? [o.worker.review.draft] : o.only;
	const drafts = only ? listed.filter((d) => only.includes(d.name)) : priorDrafts.length ? priorDrafts : o.resumed ? listed : named(listed, o.context ?? o.brief);
	// A reviewer gets its promises' words with the work it takes, never with a brief.
	const reviews = o.worker.review !== undefined && o.worker.review.duty !== "coordinator";
	const ids = namedIds(o.brief);
	const sections: string[] = [];
	const blocks: string[] = [];
	const reports: string[] = [];
	const handed: Handed[] = [];
	const read = drafts.map((draft) => ({ draft, ...changedPromises(draft.dir), prior: o.prior?.drafts[draft.name] }));
	const wanted = (r: (typeof read)[number], p: ChangedPromise) => ids.has(p.id) || r.prior?.promises[p.id] !== undefined;
	// Named in one of two drafts: only that one's named promises, never all of the other's.
	const some = read.some((r) => r.promises.some((p) => wanted(r, p)));
	for (const r of read) {
		const { draft, promises, problems, prior } = r;
		const all = !unbriefed && !reviews && (o.worker.coordinator === true || prior?.all === true || !some);
		const mine = unbriefed || reviews ? [] : all ? promises : promises.filter((p) => wanted(r, p));
		const texts = mine.map((p) => promiseText(draft.name, p));
		const report = o.worker.writes && !o.worker.review ? (o.resumed ? prior?.report : undefined) ?? takeReport(reportsDirOf(draft.dir), o.worker.name) : undefined;
		if (report) reports.push(report);
		const others = doubles.filter((d) => d.name === draft.name).flatMap((d) => { const text = doubleSection(draft, promises, d); return text ? [{ dir: d.dir, text }] : []; });
		sections.push([listSection(draft, promises, at, reviews), ...others.map((o) => o.text)].join("\n\n"));
		blocks.push(...texts);
		state.drafts[draft.name] = {
			...(draft.agreed.state === "ok" ? { list: { hash: draft.agreed.hash, at } } : {}),
			promises: hadOf(mine, at), ...(all ? { all: true as const } : {}), ...(report ? { report } : {}),
		};
		handed.push({
			draft: draft.name, promises: mine.length, bytes: bytesOf([...(draft.agreed.state === "ok" ? [draft.agreed.text] : []), ...mine.map((p) => p.text)]),
			...(draft.agreed.state === "ok" ? { lines: draft.agreed.lines.length } : { unreadable: draft.agreed.why }), ...problemsOf(problems), ...(others.length ? { differing: others.map((o) => o.dir) } : {}),
		});
	}
	if (!drafts.length) return { standing: "", state, handed };
	const promisesText = blocks.length ? promiseSection(blocks, at, o.resumed) : undefined;
	const rules = standing(o.worker, sections, reports, drafts.map((d) => path.join(reportsDirOf(d.dir), "division.md")));
	return o.resumed
		? { standing: [rules, promisesText].filter(Boolean).join("\n\n"), state, handed }
		: { standing: rules, ...(promisesText ? { brief: promisesText } : {}), state, handed };
}

/**
 * What an instruction adds: for a worker waiting for its brief, the brief's promises (all when it names
 * none); for any other, the changed promises it names that the worker wasn't given. A draft whose list
 * the worker doesn't have comes with its list and its report file, and the first one with the rules, which a
 * worker that started with no list has nowhere else. `text` absent: nothing to add, the message goes as it is.
 * `reports`: the files this took, to give back when the message is refused.
 */
export function steerHandout(state: AgreedState, message: string, now: number = Date.now()): { text?: string; state: AgreedState; handed: Handed[]; reports: string[] } {
	const brief = state.unbriefed === true;
	const { unbriefed: _briefed, ...kept } = state;
	const next: AgreedState = { ...kept, drafts: { ...state.drafts } };
	const reports: string[] = [];
	const ids = namedIds(message);
	const handed: Handed[] = [];
	const review = state.worker?.review;
	if ((!brief && !ids.size) || (review && review.duty !== "coordinator")) return { state: next, handed, reports };
	const listed = draftsIn(state.roots).drafts;
	const known = listed.filter((d) => state.drafts[d.name]);
	const byName = listed.filter((d) => namesDraft(message, d.name));
	// A brief is for the drafts it names, else those the worker has; any other instruction may name a § of any draft, its own first.
	const pool = brief ? (byName.length ? byName : known.length ? known : listed) : [...known, ...listed.filter((d) => !known.includes(d))];
	const read = pool.map((draft) => ({ draft, ...changedPromises(draft.dir) }));
	const all = brief && !read.some((r) => r.promises.some((p) => ids.has(p.id)));
	const blocks: string[] = [];
	const covered = new Set<string>();
	for (const { draft, promises, problems } of read) {
		const had = state.drafts[draft.name];
		const mine = promises.filter((p) => (all || (ids.has(p.id) && (brief || !covered.has(p.id)))) && !had?.promises[p.id]);
		for (const p of promises) if (ids.has(p.id)) covered.add(p.id);
		if (!mine.length && !(brief && (!had || all))) continue;
		const list = !had && draft.agreed.state === "ok" ? draft.agreed : undefined;
		if (!had) blocks.push(listSection(draft, promises, now));
		blocks.push(...mine.map((p) => promiseText(draft.name, p)));
		const report = !had && state.worker?.writes ? takeReport(reportsDirOf(draft.dir), state.worker.name) : undefined;
		if (report) reports.push(report);
		next.drafts[draft.name] = {
			...had, ...(report ? { report } : {}), ...(list ? { list: { hash: list.hash, at: now } } : {}),
			promises: { ...had?.promises, ...hadOf(mine, now) }, ...(all ? { all: true as const } : {}),
		};
		if (!had || mine.length) handed.push({
			draft: draft.name, promises: mine.length, bytes: bytesOf([...(list ? [list.text] : []), ...mine.map((p) => p.text)]),
			...(list ? { lines: list.lines.length } : {}), ...(!had && draft.agreed.state === "unreadable" ? { unreadable: draft.agreed.why } : {}), ...problemsOf(problems),
		});
	}
	if (state.worker && Object.keys(next.drafts).length > Object.keys(state.drafts).length) {
		if (!Object.keys(state.drafts).length) blocks.push(next.rules = rulesText(state.worker, reports));
		else if (reports.length) blocks.push(`Your report for ${reports.length > 1 ? "these drafts goes" : "this draft goes"} in ${reports.map((r) => `\`${r}\``).join(" and ")}, by the same rules.`);
	}
	return { ...(blocks.length ? { text: promiseSection(blocks, now) } : {}), state: next, handed, reports };
}
