/** The delegate system-prompt text, prompt composition, and status labels. Pure functions: unit-testable. */
import { DELEGATE_PROFILE_INFO, DELEGATE_PROFILES, delegateDefaults, type DelegateProfileId, type WorkerChoice } from "./delegate.ts";
import { alignFileSchema } from "./align.ts";
import { ALIGN_EAGERNESS_LABELS, ALIGN_STYLE_LABELS, type AlignEagerness, type AlignStyle } from "./align-settings.ts";
import { ALIGN_STYLE_PARAGRAPHS, ALIGN_TRIGGER_LEAD, ALIGN_TRIGGER_PARAGRAPHS, ALIGN_TRIGGER_SHARED, buildMinorPrompt, MINOR_MODES, promptedMinorModes, VIS_GUIDE_DIR, workerMinorModes, type AlignPromptOptions, type MinorMode } from "./minor.ts";
import { agentSlotReason, routeAll, TURNED_OFF, usable, type ProfileRoute, type SlotRoute } from "./routing.ts";
import { CREATE_INSTRUCTIONS } from "./create/guide.ts";
import { orchestrates, type Mode, type ModeState } from "./state.ts";
import { WORKER_MODES_CAP, type ProjectModeRef, type ProjectModeSnapshot } from "./project-format.ts";
import { foldToolNames } from "./slim-tools.ts";

/** Before any probe: every profile on its primary, unverified. What a fresh Delegate session starts from. */
export const DEFAULT_ROUTES: readonly ProfileRoute[] = routeAll(delegateDefaults(), {}, () => null);

const spawnArgs = (choice: WorkerChoice): string => `backend "${choice.backend}", model "${choice.model}", effort "${choice.effort}"`;

/** A routed slot's words when it has no fallback (the delegate block's profile lines shorten them: profileLine). */
const NO_FALLBACK = "; no fallback — if it fails, ask the user";

/**
 * What follows "→" for one routed slot: the exact worker to spawn and its retry, the disclosed
 * fallback, or that there is none. `work` names what waits on asking ("delegating this kind of work").
 * A slot the model settings refuse is never named: a turned-off fallback reads as no fallback, a turned-off primary
 * as "the primary is turned off in the user's model settings".
 */
function routeTarget(route: SlotRoute, work: string): string {
	const fallbackOff = route.fallback?.availability === "denied";
	if (route.via === "primary") {
		// Only a fallback that can run is offered for the retry; one that can't is named with its
		// reason, so a failed primary leads to asking, never to a retry that is known to fail.
		const fallback = !route.fallback || fallbackOff
			? NO_FALLBACK
			: usable(route.fallback)
				? `; fallback ${spawnArgs(route.fallback.choice)}`
				: `; its configured fallback (${spawnArgs(route.fallback.choice)}) can't run — ${route.fallback.reason} — so if the primary fails, ask the user`;
		return `${spawnArgs(route.use!)}${fallback}.`;
	}
	if (route.via === "fallback") {
		const primary = route.primary.availability === "denied" ? `the primary is ${TURNED_OFF}` : `the primary (${spawnArgs(route.primary.choice)}) is unavailable — ${route.primary.reason}`;
		return `${spawnArgs(route.use!)}. This is the configured FALLBACK: ${primary}. Tell the user the first time you use it; do not retry the primary unless asked.`;
	}
	return `NO AVAILABLE WORKER (${agentSlotReason(route)}). Before ${work}, tell the user and ask which model to use; do not choose one yourself.`;
}

/** One bullet per profile: what it covers, and the exact worker to spawn — or that there is none. A profile with no
    fallback says only that: the retry rule below asks the user. */
function profileLine(route: ProfileRoute): string {
	const info = DELEGATE_PROFILE_INFO[route.profile];
	const target = routeTarget(route, "delegating this kind of work");
	return `- ${info.label} (${info.description.charAt(0).toLowerCase()}${info.description.slice(1)}) → ${target.endsWith(`${NO_FALLBACK}.`) ? `${target.slice(0, -NO_FALLBACK.length - 1)}; no fallback.` : target}`;
}

/** Delegate's sentence on team members' kinds (how Sova runs each kind is team_ops create's rules, its guide op, said
    there), and the Off variant that replaces it (both built from these, so the replace can't miss). */
const TEAM_KINDS = "Name a kind for every team member (planning, investigation, routine or complex), picked by these same rules; name a member model only when the user gave one. ";
const TEAM_KINDS_OFF = "A team member's kind (kind: planning, investigation, routine or complex) is optional here: no profile routes it, and a member with no model runs on yours. ";

/** The chat's team-start instructions (T1's team part): what a team's objective must hold, because its coordinator has
    not seen the conversation and every member carries the objective. It rides Delegate's (and Create's) block and is
    added once to every other main chat's prompt; a worker is never told it. */
export const TEAM_START_INSTRUCTIONS = "When you create a team, name each member with a role and no prompt: the team's coordinator writes each member's brief and starts it. It has not seen this conversation, and every member carries the objective, so keep it short: the goal, what done looks like, how to check it, where to work and what must not be done. Copy the user's decisions and limits word for word under \"The user said:\", and keep anything you add or assume outside it. Add what applies: findings, attempts, what was turned down and why; open questions and who decides. Name files to read by absolute path. Check the objective against the user's limits before you create the team. Before adding a member, tell the coordinator what is new and why with agent_steer.";

/** Delegate's sentence on whose job a worker's prompt is (§app.teams/briefing): team briefing is standard, so a team
    member starts with its role alone and its coordinator writes its brief and starts it, while a standalone worker
    keeps every part of its prompt. */
export const WORKER_PROMPTS_BRIEFED = `Standalone workers' prompts are self-contained: goal, files, conventions, verification, report-back. ${TEAM_START_INSTRUCTIONS}`;

const DELEGATE_INSTRUCTIONS = `# Mode: delegate

You orchestrate and are the only voice to the user. Delegate work to background workers, routed by the profiles below; verify and report their results yourself.

Keep local: questions, conversation, requested command runs, pointed-at one-line fixes, reviewing output. Delegate all else: features, investigated fixes, refactors, tests, migrations, multi-file edits, plans, designs, diagnosis. Mixed ask: answer the question, delegate the change.

Profiles — pass the backend, model and effort exactly as written:
{PROFILES}

Pick by the work, not the cost: investigation that feeds a design or plan is Planning & specs, not Investigation; unsure between Routine and Complex, choose Complex. Planning & specs and Investigation workers must not edit files: say so in their prompt. Workers keep their usual permissions, so that rule is prompt-level — check the worktree is unchanged after them.
If a spawn fails because its model is unavailable, retry once with that profile's fallback only if one is listed above as its fallback, and say so; otherwise, or if the fallback fails too, ask the user which model to use, with the reason — never substitute one of your own. When the user names a backend, model or effort for a task, that choice wins over the profile; the user's model settings still apply at spawn: when they refuse a model the user named, search agent_models again with the user's own words (it lists only allowed models): exactly one allowed match, start on it and tell the user which copy you used; several or none, ask the user, listing only allowed models.

Split first: break builds and multi-part investigations or test runs into parts and start everything that can run now. Landing order, plan steps and separate alignments don't set build order. Hold a part back, with no team for it, only if it needs another part's finished output; stacking on code or an interface still being written isn't that. Asked for a team, always use team_create. ${TEAM_KINDS}Unasked, start a team when parts change the same files or interfaces, stack on each other, feed each other findings, or have a checker sending findings straight to builders. A build of related parts gets that checker from the start. Never fence shared files with don't-touch lists or owned paths: teammates coordinate by message. Otherwise, focused jobs where a wrong guess about overlap costs little are separate workers in one batch; anything else, or any doubt, is a team, and an unrelated concern with parts of its own gets its own team. One focused job, such as a single fix or question, is one worker.

{WORKER_PROMPTS} Before reporting: read the diffs, run the project's tests or type checks — effort shapes how workers think, never how hard you check. Steer wrong work with agent_steer or respawn; never silently redo it; never present a worker report as your own (state what changed, what you verified, what remains).`;

/**
 * Off (no subagent profile routes anything): the same orchestration, the four work kinds named
 * without a worker each, and every worker on the chat's own model (what a spawn naming no backend or model
 * gets), its effort the agent's choice, unless there is a reason to name another model.
 */
const DELEGATE_OFF_KINDS = `Work kinds — no subagent profile routes them, so start each worker on this chat's own backend and model: leave both out, and choose only its effort, fitted to the work. Name another model only when the user asks for one or the work needs what this one lacks, such as reading images (agent_models lists what you may use):
${DELEGATE_PROFILES.map((profile) => `- ${DELEGATE_PROFILE_INFO[profile].label} (${DELEGATE_PROFILE_INFO[profile].description.charAt(0).toLowerCase()}${DELEGATE_PROFILE_INFO[profile].description.slice(1)})`).join("\n")}`;

/**
 * The delegate block. No routes (the chat has no helper profile) names the kinds and keeps workers on the chat's own model.
 * Team briefing is standard (§app.teams/briefing): a team member starts with its role alone and its coordinator
 * writes its brief and starts it, so the chat writes no team member a prompt.
 */
export function buildDelegatePrompt(routes: readonly ProfileRoute[]): string {
	if (routes.length === 0)
		return DELEGATE_INSTRUCTIONS.replace("routed by the profiles below", "on this chat's own model unless there is a reason to name another")
			.replace("Profiles — pass the backend, model and effort exactly as written:\n{PROFILES}", DELEGATE_OFF_KINDS)
			.replace(/If a spawn fails because its model is unavailable, retry once[^\n]*? never substitute one of your own\. /, "If a spawn fails because its model is unavailable, say so and pick another, or ask the user. ")
			.replace("that choice wins over the profile;", "that choice wins;")
			.replace(TEAM_KINDS, TEAM_KINDS_OFF)
			.replace("{WORKER_PROMPTS}", WORKER_PROMPTS_BRIEFED);
	const byProfile = new Map(routes.map((route) => [route.profile, route]));
	const lines = DELEGATE_PROFILES.map((profile) => byProfile.get(profile)).filter((route): route is ProfileRoute => route !== undefined).map(profileLine);
	return DELEGATE_INSTRUCTIONS.replace("{PROFILES}", lines.join("\n")).replace("{WORKER_PROMPTS}", WORKER_PROMPTS_BRIEFED);
}

/**
 * The paragraph a planning worker's prompt carries in a Visuals chat (§chat.alignment/visuals), copied word
 * for word: the worker has no vis_guide, so it reads the guide's files.
 */
export const PLANNER_VISUALS_PARAGRAPH = `Drawings: where a picture explains faster than words (a wireframe for a simple screen or a flow across screens; an html prototype for a screen beyond a simple one; a flow, state or steps for a change in behaviour), give that question, or the alignment, a "visual", at most 3 in all. In the Project manager writing style never use the code, tree or layers kinds. Before drawing a kind, read shared.md and <kind>.md in ${VIS_GUIDE_DIR} and use only that syntax.`;

/**
 * The sentence a main chat gets in place of the bridge's "give implementation workers the decided questions" clause
 * (§chat.alignment/worker-handoff): every worker it starts already carries the plan, so the chat says what to do
 * instead of copying the plan into each brief, where a decision can drop out.
 */
export const WORKER_CARD_PARAGRAPH = `Your workers are handed the plan you are implementing. A team's coordinator gets the whole card and passes each member the parts its work needs; a standalone worker gets the decisions, steps, notes and findings, and what was turned down. Say what to do in the objective or the prompt instead of copying the plan into it: a plan retyped by hand can lose a decision, and the worker would then carry it twice.`;

/**
 * Appended to the delegate block while align is also on. Without it the delegate block's "delegate all
 * else" wins: the orchestrator spawns an implementation worker before any alignment is recorded, or
 * relays a planning worker's report as a freeform plan. The planning worker's whole hand-off is said
 * here, once. `visuals` (the chat's, fixed at its start): the file schema carries `visual`, and the
 * worker's prompt gets the drawing paragraph, so the import brings the drawings with it. The plan
 * hand-off supersedes the clause that told the chat to give implementation workers the decided questions.
 */
export function buildDelegateAlignBridge(visuals = false): string {
	const draw = visuals ? ` Visuals are on: also copy this paragraph word for word into its prompt:\n\n${PLANNER_VISUALS_PARAGRAPH}` : "";
	// The clause the plan hand-off supersedes: the workers are handed the plan themselves, and the chat is told so
	// here, in the clause's place (WORKER_CARD_PARAGRAPH), so it says what to do instead of copying the plan.
	const handout = ` ${WORKER_CARD_PARAGRAPH}`;
	// When an alignment opens is said once, in the align block. The hand-off keeps the words whose cutting made the chat
	// dig before it spawned: the shared folder every worker has, and that the planning worker does the investigating.
	// It also says outright that the chat does no searching of its own before the spawn: the delegate block's
	// self-contained prompts otherwise sent it digging. A remote session's import refusal says to use create with the
	// file's fields.
	return `The align minor mode is on and takes precedence over delegation, for change requests only. The align block says which prompts those are. Any other prompt is answered (or delegated) as the delegate block says, with no planning worker for an alignment. On a change request, mark the run (align {op: "change_request"}) and spawn at most one non-editing Planning & specs worker to investigate (never the Investigation profile: it is design work). The planning worker does the code reading: start it right after marking the run, with no searching of your own, and give it the user's ask and what you already know instead of file paths. When a lighter worker (an Investigation worker you sent on a bug report or a question) already investigated the same matter and the user then asks for the change, put the root cause it found in the planning worker's prompt, so it starts from it rather than investigating again from nothing. Workers have no align tool: tell the planning worker that its one permitted write is the alignment JSON (${alignFileSchema(visuals)}), in this chat's shared folder, outside the repository, at a name you give in its prompt (e.g. $SOVA_SHARED_DIR/align-<topic>-<n>.json: every worker has SOVA_SHARED_DIR set, and agent_ops spawn's result names the folder; never /tmp, which a sandboxed worker can't share), and to report the absolute path it wrote; then import it with align {op: "import", path: that absolute path} — never relay or retype its plan.${handout} When the align instructions, or a later note, carry a "Writing style" paragraph, copy the one in effect word for word into the planning worker's prompt, so the JSON it writes follows it.${draw}`;
}

/** The bridge in a chat without Visuals. */
export const DELEGATE_ALIGN_BRIDGE = buildDelegateAlignBridge();

/**
 * Appended to the spec block while a spec writer is set (spec.ts, mode-spec.json), under either major
 * mode: the writing goes to that one worker, the checking and promoting stay with the session. With
 * no writer there is no paragraph, and the session writes the spec itself.
 */
export function buildSpecWriterPrompt(route: SlotRoute): string {
	// With no fallback the route already says to ask the user if it fails, so the retry rule isn't said again.
	const retry =
		route.via === "primary" && route.fallback
			? " If its spawn fails because its model is unavailable, retry once with the fallback only if one is listed above, and say so; otherwise ask the user which model to use — never substitute one of your own."
			: "";
	return `Spec writer: draft claims and evidence records are written by one worker, spawned with agent_spawn on exactly this backend, model and effort → ${routeTarget(route, "handing off spec writing")} Give it the relevant spec passages quoted literally, the files the task changed, and the verification you did. Pass new tradeoffs from discussion, align or delegation: project-safe choice and reason apart from recommendation and rationale, each with its known source, never chat quotes. It writes only under \`.sova/spec/drafts/\`, never current \`claims/\` or \`manifest.json\`; you check its draft, run the checks and the census, and record a note per promise; the landing makes it official.${retry}`;
}

/**
 * Everything to append to this turn's system prompt: delegate block first, then Create's in that mode, then minor blocks in
 * registry order. Takes just the session-scoped triple, so a `ModeActive` satisfies it too.
 * `writer` is the routed spec writer, or null when none is set. `headMinors` is the set of minor
 * modes the session's prompt was built with (the head), when it differs from the
 * active one: their blocks are the ones written, while the delegate block's align bridge follows the
 * active align (turning align on changes the tool set anyway, so it can't keep the prefix). `align`: the
 * writing style and Visuals the head's align block was built with (absent: Default, Visuals off).
 */
export function composePrompt(
	state: Pick<ModeState, "mode" | "strict" | "minorModes">,
	routes: readonly ProfileRoute[],
	writer: SlotRoute | null = null,
	headMinors: readonly MinorMode[] = state.minorModes,
	align?: AlignPromptOptions,
	/** The head's project mode blocks (their saved copies' text), in turn-on order: after every built-in. */
	projectBlocks: readonly string[] = [],
	/** The spec block's agreed-list paragraph (SPEC_AGREED_PARAGRAPH). False only where the chat's tools run on another
	    machine: Sova can't read its draft there (§tools/spec-agreed). */
	agreedList = true,
	/** End review (§app.settings-dialog/end-review): on the paragraph tells the chat to have the result checked and show
	    differences; off it says not to run the end check or show a differences card and to compare through `spec_review`. */
	endReview = true,
): string | undefined {
	const blocks: string[] = [];
	// The plan hand-off's sentence, said once: the align bridge carries it in a Delegate chat, in place of its own clause.
	const saidByBridge = orchestrates(state.mode) && state.minorModes.includes("align");
	if (orchestrates(state.mode)) {
		const delegate = buildDelegatePrompt(routes);
		blocks.push(state.minorModes.includes("align") ? `${delegate}\n\n${buildDelegateAlignBridge(align?.visuals === true)}` : delegate);
	}
	// Create's own block follows Delegate's, whole, and changes none of it.
	if (state.mode === "create") blocks.push(CREATE_INSTRUCTIONS);
	for (const minor of promptedMinorModes(headMinors)) blocks.push(minorBlock(minor, writer, false, align, agreedList, endReview));
	// Every main chat outside Delegate and Create is told how to start a team too; Delegate's own block already carries it.
	if (!orchestrates(state.mode)) blocks.push(TEAM_START_INSTRUCTIONS);
	if (!saidByBridge) blocks.push(WORKER_CARD_PARAGRAPH);
	blocks.push(...projectBlocks);
	if (blocks.length === 0) return undefined;
	// A main chat has agent_ops / team_ops in place of the agent_* / team_* tools: the section names those.
	return foldToolNames(blocks.join("\n\n"));
}

/**
 * How every reply a person reads is shaped (§chat.mode-menu/reply-shape): a short scannable summary first,
 * then the full report sized to the question, nothing folded. Every chat a person talks to carries it,
 * whatever its modes, never a worker or team member: Sova's mode engine appends it to a main chat's mode
 * section (withReplyShape), and the project overseer, which runs no modes, to its own prompt. It defers to
 * any instruction that sets a reply's own shape (align's sentence or two naming a new alignment, the
 * Overseer's answer groups).
 */
export const REPLY_SHAPE_INSTRUCTIONS = `# Replies

Open every reply with a short, scannable summary: the answer, what changed, what needs the user, and any warnings or things you did not check. A quick question gets its answer in a line or two and nothing more: no details list, no where-you-looked line. For anything bigger, follow the summary with the full report: the findings with their evidence, as a list or table when there are several, and one closing line on where you looked. When another instruction sets a reply's shape, such as the sentence or two that names a new alignment, follow it instead.`;

/** A main chat's mode section: its mode blocks (composePrompt), if any, then the reply shape, last. */
export function withReplyShape(blocks: string | undefined): string {
	return blocks === undefined ? REPLY_SHAPE_INSTRUCTIONS : `${blocks}\n\n${REPLY_SHAPE_INSTRUCTIONS}`;
}

/**
 * The hidden note's part for project modes switched since the model was last told (§chat.mode-menu/project-modes),
 * from `told` to `now` (refs: id and saved copy). A mode turned on gets its copy's whole block unless that very
 * copy is already in context (in the head, or carried by a note since the last compaction: `known.guides`, by
 * sha), when a pointer is enough. Turned on again with a different copy, the earlier block is said to be
 * replaced. Turned off: its block no longer applies. `snapshots` by sha; a ref without one is skipped.
 */
export function buildProjectModeNote(
	told: readonly ProjectModeRef[],
	now: readonly ProjectModeRef[],
	known: { head: readonly ProjectModeRef[]; guides: readonly string[] },
	snapshots: ReadonlyMap<string, ProjectModeSnapshot>,
	/** The title of the extension that brings a mode, by its id (default: the id itself). */
	ownerTitle: (ext: string) => string = (ext) => ext,
): { text: string; guides: string[] } | undefined {
	// A mode an extension brings changes with it, not only by the user's switch: its sentences say what is so now.
	const owned = (ref: ProjectModeRef) => {
		const ext = snapshots.get(ref.sha)?.owner?.ext;
		return ext === undefined ? undefined : `the minor mode ${ref.id}, which the extension ${ownerTitle(ext)} brings,`;
	};
	const inHead = (ref: ProjectModeRef) => known.head.some((h) => h.sha === ref.sha && h.id === ref.id);
	const where = (ref: ProjectModeRef) => (inHead(ref) ? "in your system prompt" : "given earlier in this conversation");
	const parts: string[] = [];
	const guides: string[] = [];
	for (const was of told) {
		if (now.some((ref) => ref.id === was.id)) continue;
		const whose = owned(was);
		parts.push(`Mode change: ${whose ? `${whose} is off now` : `the user turned the project minor mode ${was.id} off`}. Its instructions (the "# Project minor mode: ${was.id}" block ${where(was)}) no longer apply, and its tools are gone; do not follow them unless a later note turns it back on.`);
	}
	for (const ref of now) {
		const was = told.find((t) => t.id === ref.id);
		if (was?.sha === ref.sha) continue;
		const snapshot = snapshots.get(ref.sha);
		if (!snapshot) continue;
		const whose = owned(ref);
		const replaced = was ? ` It replaces the earlier "# Project minor mode: ${ref.id}" block ${where(was)}, which no longer applies.` : "";
		if (inHead(ref) || known.guides.includes(ref.sha)) {
			parts.push(`Mode change: ${whose ? `${whose} is on again` : `the user turned the project minor mode ${ref.id} back on`}. Its instructions (the "# Project minor mode: ${ref.id}" block ${where(ref)}) apply again from now on.${replaced}`);
		} else {
			guides.push(ref.sha);
			parts.push(`Mode change: ${whose ? `${whose} ${was ? "was updated, and its tools with it" : "is on now"}` : `the user turned the project minor mode ${ref.id} on`}. Its instructions follow and apply from now on, as if they were part of your system prompt.${replaced}\n\n${snapshot.text}`);
		}
	}
	return parts.length > 0 ? { text: parts.join("\n\n"), guides } : undefined;
}

/**
 * The project modes a worker this session starts carries (§chat.mode-menu/workers): those with `workers: yes`,
 * in turn-on order, as many as fit beside `builtIn` worker modes under WORKER_MODES_CAP.
 */
export function workerProjectModes(builtIn: number, snapshots: readonly ProjectModeSnapshot[]): ProjectModeSnapshot[] {
	return snapshots.filter((snapshot) => snapshot.workers).slice(0, Math.max(0, WORKER_MODES_CAP - builtIn));
}

/**
 * A main chat's paragraph after its spec block (§tools.spec-agreed/every-spec-chat), never a worker's: what the user
 * decided is listed and shown before any code, and reviewed by others before the work is called done. The whole procedure is
 * `spec/AGREED.md`, handed over after the writing procedure (spec-guard.ts). modes.test.ts caps both.
 */
export const SPEC_AGREED_PARAGRAPH = `Before code for a behavior change, or before checking or finishing work that has an agreed list, read \`$core/../AGREED.md\`. List what the user decided in the draft's \`agreed.md\`, each line citing its message, and show it in a message before any code. "You accepted" needs a message the user typed, after you showed that exact choice, that answers it; your own choice, recommendation or guess is never one, even if they saw it and didn't object; "up to you" accepts nothing. When an agreed line can't be met, stop and ask: never build a workaround and call it met. A small change is one line. With End review on, before calling the work done have it checked by reviewers who built none of it, one for a small change too, never yourself, and show the user each difference. After the check, fix simple differences, have those reviewed again, and say what changed back. A draft begun without a list finishes as it began: no list or check; behavior-unchanging work needs neither.`;

/** The same paragraph when End review is off: no end check and no differences card; the affected promises are compared through `spec_review` as spec mode does today. */
export const SPEC_AGREED_PARAGRAPH_OFF = `Before code for a behavior change, or before checking or finishing work that has an agreed list, read \`$core/../AGREED.md\`. List what the user decided in the draft's \`agreed.md\`, each line citing its message, and show it in a message before any code. "You accepted" needs a message the user typed, after you showed that exact choice, that answers it; your own choice, recommendation or guess is never one, even if they saw it and didn't object; "up to you" accepts nothing. When an agreed line can't be met, stop and ask: never build a workaround and call it met. A small change is one line. End review is off: do not run an end check or show a differences card; compare affected promises with the code through \`spec_review\` instead. A draft begun without a list finishes as it began: no list or check; behavior-unchanging work needs neither.`;

/**
 * The hidden note for an End review changed after the model was told one: the whole paragraph that applies now, in
 * place of the one its spec instructions carry and of anything a hand-over said about it.
 */
export function buildEndReviewNote(on: boolean): string {
	return `End review is now ${on ? "on" : "off"}. From now on this paragraph applies instead of the "Before code for a behavior change" paragraph of your spec instructions and of anything said earlier about End review being ${on ? "off" : "on"}:\n\n${on ? SPEC_AGREED_PARAGRAPH : SPEC_AGREED_PARAGRAPH_OFF}`;
}

/** One minor mode's block exactly as the prompt carries it: spec gains the agreed-list paragraph (unless `agreedList` is off) and the writer paragraph while a writer is set, align its style and Visuals. */
function minorBlock(minor: MinorMode, writer: SlotRoute | null, worker = false, align?: AlignPromptOptions, agreedList = true, endReview = true): string {
	if (worker) return buildWorkerMinorPrompt(minor);
	const block = buildMinorPrompt(minor, align);
	if (minor !== "spec") return block;
	return [block, agreedList ? (endReview ? SPEC_AGREED_PARAGRAPH : SPEC_AGREED_PARAGRAPH_OFF) : undefined, writer ? buildSpecWriterPrompt(writer) : undefined].filter(Boolean).join("\n\n");
}

/**
 * The hidden note that tells the model about minor modes switched after its prompt was built,
 * from `told` (what it was last told) to `now`. A mode turned on gets its whole block, the same text
 * the prompt would have carried, unless that block is already in context: in the prompt (`head`) or
 * in an earlier note since the last compaction (`guides`), when a pointer to it is enough. A mode
 * turned off gets a line saying its instructions no longer apply. Undefined when nothing changed.
 * `guides` in the result: the modes whose whole block this note carries. `worker`: a block goes in
 * its worker form (composeWorkerPrompt), and the caller passes only worker-scope modes. A promptless mode
 * (MINOR_PROMPTLESS) is never told. `align`: the style and Visuals
 * an align block this note carries is built with (the ones in effect now). `agreedList`: as composePrompt's.
 */
export function buildModeNote(
	told: readonly MinorMode[],
	now: readonly MinorMode[],
	known: { head: readonly MinorMode[]; guides: readonly MinorMode[] },
	writer: SlotRoute | null = null,
	worker = false,
	align?: AlignPromptOptions,
	agreedList = true,
	endReview = true,
): { text: string; guides: MinorMode[] } | undefined {
	const where = (minor: MinorMode) => (known.head.includes(minor) ? "in your system prompt" : "given earlier in this conversation");
	const parts: string[] = [];
	const guides: MinorMode[] = [];
	const minors = promptedMinorModes(MINOR_MODES);
	for (const minor of minors) {
		if (told.includes(minor) && !now.includes(minor)) {
			parts.push(`Mode change: the user turned the ${minor} minor mode off. Its instructions (the "# Minor mode: ${minor}" block ${where(minor)}) no longer apply; do not follow them unless a later note turns it back on.`);
		}
	}
	for (const minor of minors) {
		if (now.includes(minor) && !told.includes(minor)) {
			if (known.head.includes(minor) || known.guides.includes(minor)) {
				parts.push(`Mode change: the user turned the ${minor} minor mode back on. Its instructions (the "# Minor mode: ${minor}" block ${where(minor)}) apply again from now on.`);
			} else {
				guides.push(minor);
				parts.push(`Mode change: the user turned the ${minor} minor mode on. Its instructions follow and apply from now on, as if they were part of your system prompt.\n\n${minorBlock(minor, writer, worker, align, agreedList, endReview)}`);
			}
		}
	}
	if (parts.length === 0) return undefined;
	// A main chat's note names its agent_ops / team_ops, as its head does; a worker has neither and keeps every name.
	return { text: worker ? parts.join("\n\n") : foldToolNames(parts.join("\n\n")), guides };
}

/**
 * The hidden note for a writing style changed after the model was told one (§chat.alignment/style):
 * the new style's paragraph, superseding the earlier one, or, switching to Technical (no paragraph), that
 * the earlier one no longer applies.
 */
export function buildAlignStyleNote(from: AlignStyle, to: AlignStyle): string {
	const paragraph = ALIGN_STYLE_PARAGRAPHS[to];
	if (paragraph === undefined) {
		return `Writing style change: the user set the align writing style to ${ALIGN_STYLE_LABELS[to]}. The earlier "Writing style: ${ALIGN_STYLE_LABELS[from]}" paragraph no longer applies; write alignments with the files, code and technical trade-offs they need from now on.`;
	}
	return `Writing style change: the user set the align writing style to ${ALIGN_STYLE_LABELS[to]}. It applies to every alignment you write or change from now on, instead of any earlier writing style:\n\n${paragraph}`;
}

/**
 * The hidden note for an Eagerness changed after the model was told one (§chat.alignment/eagerness): the
 * new choice's trigger paragraph, replacing the one the align block (or an earlier note) carries. Nothing
 * else in the block depends on the choice, so nothing else is said.
 */
export function buildAlignEagernessNote(to: AlignEagerness): string {
	return `Eagerness change: the user set the align eagerness to ${ALIGN_EAGERNESS_LABELS[to]}. This paragraph replaces the "${ALIGN_TRIGGER_LEAD}" paragraph your align instructions carry (or an earlier note gave), from now on:\n\n${ALIGN_TRIGGER_PARAGRAPHS[to]}`;
}

/**
 * Appended to the spec block in a worker's prompt (never the parent's): spec-mode.md is written to the
 * session that plans, promotes and briefs, and stays byte-identical, so what differs for a worker is said
 * here. The branch's landing makes drafts official; the worker's brief says what it commits. The writing procedure's Workers paragraph
 * (`spec/WRITING.md`, which the census hands a worker, that section first) says the same words; modes.test.ts
 * holds them equal.
 */
export const SPEC_WORKER_NOTE = `You are a worker: a parent session started you, and its branch's landing makes the drafts official. Your brief is your go-ahead. Work in the draft your brief names, or say which one you started, and record your notes there. Commit only when your brief says to, and then only on its branch, never by landing on the default branch. List each foreign § you updated in your final report.`;

/** One minor mode's block as a worker receives it: spec gets the worker note, never the writer paragraph. */
function buildWorkerMinorPrompt(mode: MinorMode): string {
	const block = buildMinorPrompt(mode, undefined, true);
	return mode === "spec" ? `${block}\n\n${SPEC_WORKER_NOTE}` : block;
}

/**
 * What a worker this session starts gets of its modes (§chat.mode-menu/workers): the worker-scope minor
 * modes only (MINOR_WORKER), in registry order. No major-mode block, no Delegate+align bridge, no spec
 * writer. undefined when none applies.
 */
export function composeWorkerPrompt(state: Pick<ModeState, "minorModes">, projects: readonly ProjectModeSnapshot[] = []): string | undefined {
	const minors = workerMinorModes(state.minorModes);
	const blocks = [...promptedMinorModes(minors).map(buildWorkerMinorPrompt), ...workerProjectModes(minors.length, projects).map((snapshot) => snapshot.text)];
	return blocks.length > 0 ? blocks.join("\n\n") : undefined;
}

/**
 * The system-prompt section the mode blocks are delivered in on pi >= 0.86. Pi wraps the
 * content as `<mode>...</mode>` and diffs it against the section the model already has. A
 * minor-mode toggle leaves it alone (its minor blocks are the head's, see buildModeNote): any
 * change here rewrites the head on providers without mid-conversation system messages and
 * restarts a Claude Code CLI. It moves on a major-mode switch, a Delegate or spec-writer routing
 * change, align in delegate (the bridge), and at the first prompt after a compaction.
 */
export const MODE_SECTION = "mode";

/**
 * Write this turn's blocks into a host's mutable prompt sections. No block means no mode is
 * on, and the section must go: leaving it would keep the instruction live in the replayed
 * prompt state after switching back to normal.
 */
export function applyModeSection(sections: Record<string, string>, block: string | undefined): void {
	if (block === undefined) delete sections[MODE_SECTION];
	else sections[MODE_SECTION] = block;
}

export type StatusTone = "dim" | "accent" | "warning";

const shortNames = (routes: readonly ProfileRoute[], via: ProfileRoute["via"]): DelegateProfileId[] =>
	routes.filter((route) => route.via === via).map((route) => route.profile);

export function statusLabel(
	mode: Mode,
	routes: readonly ProfileRoute[],
	strict: boolean,
	minorModes: readonly MinorMode[],
	/** The routed spec writer while spec is on; off its primary it reads `writer:fallback` / `writer:ask`. */
	writer: SlotRoute | null = null,
	/** The project modes on, by id, after the built-ins. */
	projectIds: readonly string[] = [],
): { text: string; tone: StatusTone } {
	const extras: string[] = [];
	let degraded = false;
	if (orchestrates(mode)) {
		const fallback = shortNames(routes, "fallback");
		const none = shortNames(routes, "none");
		if (fallback.length > 0) extras.push(`fallback:${fallback.map((p) => DELEGATE_PROFILE_INFO[p].short).join(",")}`);
		if (none.length > 0) extras.push(`ask:${none.map((p) => DELEGATE_PROFILE_INFO[p].short).join(",")}`);
		degraded = fallback.length + none.length > 0;
		if (strict) extras.push("strict");
	}
	extras.push(...minorModes, ...projectIds);
	if (writer && writer.via !== "primary" && minorModes.includes("spec")) {
		extras.push(writer.via === "fallback" ? "writer:fallback" : "writer:ask");
		degraded = true;
	}
	return {
		text: [mode, ...extras].join(" · "),
		tone: degraded ? "warning" : orchestrates(mode) || minorModes.length + projectIds.length > 0 ? "accent" : "dim",
	};
}
