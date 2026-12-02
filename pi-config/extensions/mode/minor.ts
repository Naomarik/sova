/** Minor modes: independently toggleable prompt biases on top of the major mode. Node builtins only: unit-testable. */

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { AlignEagerness, AlignStyle } from "./align-settings.ts";
import type { SlimTools } from "./slim-tools.ts";

export type MinorMode = "align" | "spec" | "vis" | "memory";

/** Registry order: the canonical order for state, status, and prompt composition. */
export const MINOR_MODES: readonly MinorMode[] = ["align", "spec", "vis", "memory"];

export function isMinorMode(value: unknown): value is MinorMode {
	return typeof value === "string" && (MINOR_MODES as readonly string[]).includes(value);
}

export const MINOR_DESCRIPTIONS: Record<MinorMode, string> = {
	align: "Align with the user on what to build (architecture, UX, scope) before building",
	spec: "Scope work from the project's .sova/spec documentation, propose changes in drafts, and promote them once implemented",
	vis: "Draw small inline visuals (vis fences: flow, sequence, tree, timeline, chart, …) when a picture explains faster than prose, and Lookbooks when asked: one page from several models, side by side",
	memory: "Endless chat: the model works from a summary of the whole chat and opens any part of it word for word",
};

/**
 * Whether each minor mode reaches the workers a session starts (§chat.mode-menu/workers). A record over
 * the union, so a new minor mode cannot compile without deciding. align is a conversation with the user,
 * which a worker doesn't have; spec is a discipline a worker's edits need too; vis draws for the user, and a
 * worker's replies are read by its parent session, not rendered for the user. Major modes never reach a worker: workers spawn no
 * workers, so Delegate has nothing to route there.
 */
export const MINOR_WORKER: Record<MinorMode, boolean> = {
	align: false,
	spec: true,
	vis: false,
	memory: false,
};

/**
 * Where each minor mode can be turned on (§chat.memory/where). `everywhere`: the terminal's /mode,
 * palette, shortcuts and --minor, Sova's menu, the Overseer's coding sessions and session profiles.
 * `web`: only Sova's own mode menu, for a mode whose engine runs inside Sova's server (memory): the
 * extension takes `/mode <minor> on` only while the server is applying a switch for that very session
 * (WEB_MINOR_HOOK), never typed by hand or from --minor, and lists no palette row or shortcut for it.
 * Turning one off is never refused. A record over the union, like MINOR_WORKER.
 */
export const MINOR_SURFACES: Record<MinorMode, "everywhere" | "web"> = {
	align: "everywhere",
	spec: "everywhere",
	vis: "everywhere",
	memory: "web",
};

/** The minor modes only Sova's menu turns on, in registry order. */
export const WEB_ONLY_MINOR_MODES: readonly MinorMode[] = MINOR_MODES.filter((mode) => MINOR_SURFACES[mode] === "web");

/**
 * The server's hook (globalThis, Symbol.for): `(sessionId, minor) => boolean`, true only while Sova's server
 * applies a switch that turns `minor` on in that session (server/memory/permit.ts). Unset (a terminal, a
 * worker), nothing web-only can be turned on.
 */
export const WEB_MINOR_HOOK = Symbol.for("sova:web-minor");

/**
 * The server's hook (globalThis, Symbol.for) for a session's own drawing kinds: `(sessionId) =>
 * {kind, guide, line}[]` (vis-guide-tool.ts reads it). Unset, a session has none.
 */
export const VIS_OWN_KINDS_HOOK = Symbol.for("sova:vis-own-kinds");

/** Why turning `minor` on is refused in `sessionId` here, or undefined when it may be. */
export function webMinorRefusal(minor: MinorMode, sessionId: string | undefined): string | undefined {
	if (MINOR_SURFACES[minor] !== "web") return undefined;
	const hook = (globalThis as Record<symbol, unknown>)[WEB_MINOR_HOOK];
	if (typeof hook === "function" && sessionId !== undefined) {
		try {
			if ((hook as (sessionId: string, minor: MinorMode) => unknown)(sessionId, minor) === true) return undefined;
		} catch {
			// A failing hook permits nothing.
		}
	}
	return `${minor} is turned on from a Sova chat's mode menu`;
}

/**
 * The minor modes of mode.json's default a session adopting it keeps: all of them inside Sova's server
 * (WEB_MINOR_HOOK installed, so a web chat started from a default with memory gets it), else only the
 * ones that run everywhere: a terminal would show a web-only mode that nothing runs.
 */
export function adoptableMinorModes(minors: readonly MinorMode[]): MinorMode[] {
	if (typeof (globalThis as Record<symbol, unknown>)[WEB_MINOR_HOOK] === "function") return [...minors];
	return minors.filter((minor) => MINOR_SURFACES[minor] !== "web");
}

/**
 * Minor modes with no prompt block and no mode note: their guide reaches the model some other way. A record
 * over the union, like MINOR_WORKER.
 */
export const MINOR_PROMPTLESS: Record<MinorMode, boolean> = {
	align: false,
	spec: false,
	vis: false,
	// Its guide rides its own view message (Sova's memory engine), never the mode section or a note.
	memory: true,
};

/** The minor modes of `minorModes` that carry a prompt block, in their order. */
export function promptedMinorModes(minorModes: readonly MinorMode[]): MinorMode[] {
	return minorModes.filter((mode) => !MINOR_PROMPTLESS[mode]);
}

/** The worker-scope subset of `minorModes`, in registry order. */
export function workerMinorModes(minorModes: readonly MinorMode[]): MinorMode[] {
	return MINOR_MODES.filter((mode) => MINOR_WORKER[mode] && minorModes.includes(mode));
}

/**
 * The align block's trigger paragraph, one per Eagerness (§chat.alignment/eagerness, §chat.alignment/when):
 * which prompts are change requests, the prompts that open an alignment. The only part of the block the
 * choice changes; a mid-chat change of Eagerness sends the new one in a note (buildAlignEagernessNote).
 * Each opens with ALIGN_TRIGGER_LEAD so that note can name the paragraph it replaces.
 */
export const ALIGN_TRIGGER_LEAD = "Which prompts open an alignment";

/**
 * The one wording of when an alignment opens that is true under both Eagerness choices: the align block's
 * opening, the align tool's description and guideline, and the Delegate+align bridge all carry it word for
 * word (§chat.alignment/eagerness). It names no choice and points at the align block for which prompts open
 * one, so a change of Eagerness never changes the tool set or the bridge.
 */
export const ALIGN_TRIGGER_SHARED = `A change request is a prompt the align instructions (the align minor mode's block) say opens an alignment: mark its run first with the change-request mark, then investigate and record an alignment. Nothing is built before the user has confirmed an alignment, and a go-ahead to anything sketched in chat opens an alignment first, never the build.`;
export const ALIGN_TRIGGER_PARAGRAPHS: Record<AlignEagerness, string> = {
	eager: `${ALIGN_TRIGGER_LEAD} (Eager): any prompt that implies work (a feature, an investigated fix, a refactor, a migration, new files, or any multi-step change) is a change request. When the ask already looks fully specified, still record a short alignment with your reading of it and ask the user to confirm. Bias heavily toward asking. Questions and explanations need no alignment.`,
	careful: `${ALIGN_TRIGGER_LEAD} (Careful): ask yourself one thing about the user's message: what do they want to be different when this is done? If it is the product (how it looks, behaves or is built), the message is a change request, however it is phrased. If they want to know or understand something and the product can stay as it is, it is a question: answer it in your reply, never with an alignment, however much work the answer took. An investigation into something broken or lacking is the first step of a change request: its findings go on an alignment card, never into a plan written in your reply. When you can't tell which the message is, open the alignment anyway. Ask a clarifying question first only when the message can't be planned without one. A request you already read clearly gets the alignment the work needs, with only the questions that would change it; never a second alignment just to confirm your reading.`,
};

/** The align block, for the given Eagerness (Eager by default): only its trigger paragraph varies. `slim`: the Slim
    tools form; `fold` says each thing once (alignInstructionsFold), every other value is today's block. */
export function alignInstructions(eagerness: AlignEagerness = "eager", slim: SlimTools = "off"): string {
	if (slim === "fold") return alignInstructionsFold(eagerness);
	return `# Minor mode: align

Align with the user on what to build before you build it, and record every alignment with the \`align\` tool. ${ALIGN_TRIGGER_SHARED} The next paragraph says which prompts those are; any other prompt is conversation, answered in your reply.

${ALIGN_TRIGGER_PARAGRAPHS[eagerness]}

On a change request, do this first:
1. Mark the run: call \`align\` with {"op": "change_request"} before anything else in that run (alone, or as the first op of your first align call).
2. Investigate the codebase and context behind the ask (in delegate mode, through a planning worker as the delegate block says): the real constraints, existing patterns, and affected surfaces.
3. Record the alignment with \`align\` create (or import, for a planning worker's file): a title, a one-line summary of the concern, findings, approach steps, saying which can run at the same time, rejected alternatives each with why, and only the questions that would materially change the work (architecture, UX, scope, trade-offs) — each with a topic, the ask, the context the user needs to answer it, options with their trade-offs when there are real choices, your recommendation with why, and its links when it has any: the findings it rests on (basedOn) and the approach steps its answer shapes (shapes), by id.
4. Never write an alignment as reply text: no freeform plan, no "open questions" section, no numbered list of decisions in prose. The user reads the alignment card. Your reply is a sentence or two naming the alignment (its id) and what you need from the user; don't restate its questions, options or recommendations.
5. Stop and wait. The user answers in chat, often by question id ("q2: yes", "your recs") or by number and option letter ("3a" is q3's option a: decide it with that option's label). Record each answer they gave with decide (in their words), accept only the questions they told you to take your recommendation on (accept_all only when they said it for every open one), and leave the rest open; do it together with any other change, in one call. Change an alignment only through ops (add, edit, edit_question, remove, drop_question, reopen); never create it again to change it, and never re-ask a settled question.
6. When the user confirms or says to go ahead, set status implementing before you build. A go-ahead with questions still open takes your recommendations for them: accept_all (or drop_question what no longer applies) earlier in the same call. An answer to only some questions is not a go-ahead: record it and leave the rest open. Never set status implementing while a question is open. Set status done when the work is finished and verified, or drop_alignment with a reason if it is abandoned.

Nothing is built, edited or handed to implementation workers until the user has confirmed an alignment and it is set implementing, unless the user told you to skip alignment or the request is exempt. Exempt: explicit commands to run, trivial one-line changes the user pointed at, and a follow-up that plainly confirms, which means only an answer to an existing alignment card or the go-ahead for a command to run. A "go", "yes", "do it" or "fix it" to anything you sketched in chat (a plan, a fix, options in prose) is a change request, never a confirmation: it opens an alignment first, never the build. When you act on a work request you judge exempt, record that with align exempt and a reason first; conversation needs nothing.

Several alignments can be open at once, one per concern: each has its own id (al_N), and question ids (qN) never change. Name the alignment (doc) in every call while more than one is open. Before each of your turns the open alignments are listed for you in a hidden note.`;
}

/**
 * The Slim tools `fold` form's align block: today's steps and rules, each said once. Step 3 names only what to ask (the
 * align tool's schema describes each field); the exempt paragraph drops what the trigger sentence already says; naming
 * the doc while several are open is the tool's call rule.
 */
function alignInstructionsFold(eagerness: AlignEagerness): string {
	return `# Minor mode: align

Align with the user on what to build before you build it, and record every alignment with the \`align\` tool. ${ALIGN_TRIGGER_SHARED} The next paragraph says which prompts those are; any other prompt is conversation, answered in your reply.

${ALIGN_TRIGGER_PARAGRAPHS[eagerness]}

On a change request, do this first:
1. Mark the run: call \`align\` with {"op": "change_request"} before anything else in that run (alone, or as the first op of your first align call).
2. Investigate the codebase and context behind the ask (in delegate mode, through a planning worker as the delegate block says): the real constraints, existing patterns, and affected surfaces.
3. Record the alignment with \`align\` create (or import, for a planning worker's file), with only the questions that would materially change the work (architecture, UX, scope, trade-offs).
4. Never write an alignment as reply text (no plan, open questions or decisions in prose): the user reads its card. Reply in a sentence or two naming it (its id) and what you need from the user.
5. Stop and wait. The user answers in chat, often by question id ("q2: yes", "your recs") or by number and option letter ("3a" is q3's option a: decide it with that option's label). Record each answer they gave with decide (in their words), accept only the questions they told you to take your recommendation on (accept_all only when they said it for every open one), and leave the rest open; do it together with any other change, in one call. Change an alignment only through its ops, never by creating it again, and never re-ask a settled question.
6. When the user confirms or says to go ahead, set status implementing before you build. A go-ahead with questions still open takes your recommendations for them: accept_all (or drop_question what no longer applies) earlier in the same call. An answer to only some questions is not a go-ahead: record it and leave the rest open. Set status done when the work is finished and verified, or drop_alignment with a reason if it is abandoned.

Nothing is built, edited or handed to implementation workers before the alignment is set implementing, unless the user told you to skip alignment or the request is exempt: explicit commands to run, trivial one-line changes the user pointed at, and a follow-up that only answers an existing alignment card or okays a command to run. Record a work request you judge exempt with align exempt and a reason first; conversation needs nothing.

Several alignments can be open at once (the align tool says how they and their items are named). Before each of your turns the open alignments are listed for you in a hidden note.`;
}

/** The align block at the default Eagerness (Eager), with no style or Visuals paragraph. */
export const ALIGN_INSTRUCTIONS = alignInstructions("eager");

/**
 * The writing style's paragraph after the align block (§chat.alignment/style): none for Technical
 * (stored "default"), so a Technical session's block is exactly ALIGN_INSTRUCTIONS. Keyed by align-settings.ts's AlignStyle.
 */
export const ALIGN_STYLE_PARAGRAPHS: Record<AlignStyle, string | undefined> = {
	default: undefined,
	simplified: `Writing style: Simplified. Write every field of an alignment the user reads (title, summary, findings, approach, rejected alternatives, and each question's topic, ask, context, options and recommendation) in short sentences and everyday words. Keep it small: about 5 findings and 6 approach steps at most. Name a file only when the user must recognise it. In each question's context, say what changes for the user with each answer. Put any technical detail the plan still needs in the alignment's technical notes (technical), not in those fields.`,
	pm: `Writing style: Project manager. The user reads alignments as a project manager. The fields they read (title, summary, findings, approach, rejected alternatives, and each question's topic, ask, context, options and recommendation) describe only what a user sees and does: screens, controls, wording, states and flows. No file paths, no function or component names, no APIs, no code. Ask questions a project manager can answer. Consequence rule: any technical choice with an effect a user would notice (speed, cost, data kept or lost, limits, something hard to undo) is asked as a product question, in those terms. Never leave a decision out because it is technical. Put the technical detail — files, code, the technical trade-offs — in the alignment's technical notes (technical).`,
};

/**
 * The paragraph after the align block (and the style's) while the session started with Visuals on
 * (§chat.alignment/visuals). Its words never depend on the style, so it never changes mid-session.
 */
export const ALIGN_VISUALS_PARAGRAPH = `Visuals: a question, or the alignment itself, can carry a visual {kind, source} on the card (exactly what a \`vis\` fence would hold; at most 3 per alignment; never a vis fence in your reply). Draw one where it explains faster than words: a wireframe for a simple screen or a flow across screens; an html prototype for a screen beyond a simple one (look and feel, panes side by side, an editor in a dialog, a dense desktop layout); a flow, state or steps for a change in behaviour. Before the first visual of each kind, call vis_guide with that kind. In the Project manager writing style never use the code, tree or layers kinds.`;
/** `fold`'s Visuals paragraph: the drawing's rules said once (fold's align schema leaves them out); the html prototype's
    detail is the vis block's. */
export const ALIGN_VISUALS_PARAGRAPH_FOLD = `Visuals: a question, or the alignment itself, can carry a visual {kind, source} on the card (exactly what a \`vis\` fence would hold; at most 3 per alignment; never a vis fence in your reply). Draw one only where it explains faster than words: a wireframe for a simple screen or a flow across screens; html for a screen beyond a simple one; a flow, state or steps for a change in behaviour. Before the first visual of each kind, call vis_guide with that kind. In the Project manager writing style never use the code, tree or layers kinds.`;

/**
 * The vis guide's files as a worker can read them (it has no vis_guide): `shared.md`, then `<kind>.md`.
 * The Delegate+align bridge names this directory to a planning worker in a Visuals chat.
 */
export const VIS_GUIDE_DIR = fileURLToPath(new URL("./vis/", import.meta.url));

/** The align options a block is built with: the Eagerness (absent: Eager), writing style and Visuals (align-settings.ts). */
export interface AlignPromptOptions {
	eagerness?: AlignEagerness;
	style: AlignStyle;
	visuals: boolean;
}

/**
 * The align block as the prompt carries it: the Eagerness's block (alignInstructions), then the style's paragraph, then Visuals'.
 * `slim`: the Slim tools form; `fold` says each thing once (alignInstructionsFold, ALIGN_VISUALS_PARAGRAPH_FOLD); `off` is
 * exactly today's block.
 */
export function buildAlignPrompt(options: AlignPromptOptions = { style: "default", visuals: false }, slim: SlimTools = "off"): string {
	const visuals = options.visuals ? (slim === "fold" ? ALIGN_VISUALS_PARAGRAPH_FOLD : ALIGN_VISUALS_PARAGRAPH) : undefined;
	return [alignInstructions(options.eagerness, slim), ALIGN_STYLE_PARAGRAPHS[options.style], visuals].filter(Boolean).join("\n\n");
}

/**
 * Whether the vis tools (vis_guide, and in Sova's hosted sessions vis_check) belong in the loadout: the
 * vis minor mode is on, or align is on in a session that started with Visuals (§chat.alignment/visuals).
 * The one rule every site that syncs them asks, so the tool set changes only when this answer does.
 */
export function visToolsWanted(minorModes: readonly MinorMode[], alignVisuals: boolean): boolean {
	return minorModes.includes("vis") || (alignVisuals && minorModes.includes("align"));
}

/**
 * The spec mode's text is spec-mode.md beside this module, read once at load: the injected block is that file
 * byte for byte, minus trailing whitespace (trimEnd). It is the one copy of the discipline; a project's own
 * instructions may point agents at the same file.
 */
export const SPEC_INSTRUCTIONS = readFileSync(new URL("./spec-mode.md", import.meta.url), "utf8").trimEnd();

/**
 * Shell prefix that sets `$core` to the trusted spec tools: the directory install.sh links into the agent dir
 * (pi-config/extensions/spec/core/). It is the single line of the one ```sh block in spec-mode.md, so the
 * prompt and this export can't disagree; a missing, repeated or multi-line block fails at load. Same rule as
 * pi's getAgentDir(): only an exact "~" or a leading "~/" in PI_CODING_AGENT_DIR is home ("~other" stays
 * literal). Pi's bash tool always runs bash, and each call is a fresh shell.
 */
export const SPEC_CORE_SHELL = specCoreShell(SPEC_INSTRUCTIONS);

/** The spec reads, as spec-mode.md lists them for the shell. */
const SPEC_READS_SHELL = "`node \"$core/sova-spec.mjs\" <command> --root <project root> --json` only reads: `where <path|name|topic words>`, `map`, `toc '<§id>' --dir out|in|down|up|mentions`, `read '<§id>' [--whole] [--no-frame]`, `impact '<§id>' [--near]`; `--cursor <next>` continues a page. A `spec` tool, if offered, runs these same reads without a shell.";
/** The Slim tools `fold` spec block: the `spec` tool (every ordinary chat has it, server/spec-coding-tool.ts) lists the
    reads' fields; the shell line stays for a shell. */
export const SPEC_INSTRUCTIONS_FOLD = SPEC_INSTRUCTIONS.replace(
	SPEC_READS_SHELL,
	"The `spec` tool runs the reads (where, map, toc, read, impact; its schema gives their fields); `node \"$core/sova-spec.mjs\" <read> --root <project root> --json` runs the same in a shell.",
);

function specCoreShell(text: string): string {
	const fences = text.match(/^```sh$/gm)?.length ?? 0;
	const shell = /^```sh\n([^\n]+)\n```$/m.exec(text)?.[1];
	if (fences !== 1 || shell === undefined) throw new Error(`spec-mode.md: expected exactly one single-line \`\`\`sh block (the shell prefix), found ${fences}`);
	if (text.split(shell).length !== 2) throw new Error("spec-mode.md: the shell prefix must appear only in its ```sh block");
	return shell;
}

/**
 * The vis mode's guide is the vis/ directory beside this module, read once at load. overview.md is the
 * prompt: when to draw, and one line per kind. shared.md holds the rules every kind shares, and each other
 * file one kind (html-svg.md both free-form words); the `vis_guide` tool (vis-guide-tool.ts) returns
 * shared.md then the asked kind's file. A kind file carrying the stub marker (a kind not drawn yet) is
 * never taught: its overview line is dropped and vis_guide refuses it. HTML comments (owner notes) never
 * reach the model. The model gets exactly the formats Sova's `vis` fence renderer draws.
 */
const VIS_DIR = new URL("./vis/", import.meta.url);
const VIS_STUB = "<!-- stub -->";

/** Every file in vis/ by its name without `.md`, as written (owner notes and stub markers included). */
export const VIS_FILES: Readonly<Record<string, string>> = Object.fromEntries(
	readdirSync(VIS_DIR)
		.filter((name) => name.endsWith(".md"))
		.sort()
		.map((name) => [name.slice(0, -3), readFileSync(new URL(name, VIS_DIR), "utf8")]),
);

/** Fence kind words only. Tool-backed catalogue entries have separate workflow guides. */
export const VIS_TOOL_ENTRIES: readonly string[] = ["tour", "lookbook"];
/**
 * On-demand parts of a tool-backed entry's guide: `vis_guide` returns one by its name, alone. They are
 * never listed in the prompt's catalogue (the entry's core names them) and are no fence kind.
 */
export const VIS_TOOL_PARTS: readonly string[] = ["tour-signin", "tour-sites", "tour-sova", "tour-sharing", "lookbook-setup", "lookbook-directions", "lookbook-passing-on"];
export const VIS_KIND_FILES: Readonly<Record<string, string>> = Object.fromEntries(
	Object.keys(VIS_FILES)
		.filter((name) => name !== "overview" && name !== "shared" && !VIS_TOOL_ENTRIES.includes(name) && !VIS_TOOL_PARTS.includes(name))
		.flatMap((name) => name.split("-").map((word) => [word, name])),
);

/** Owner notes out, ends trimmed: the text the model reads. */
export function stripVisComments(md: string): string {
	return md.replace(/<!--[\s\S]*?-->\n?/g, "").trim();
}

const isTaught = (word: string): boolean => VIS_TOOL_ENTRIES.includes(word) ? Object.hasOwn(VIS_FILES, word) : Object.hasOwn(VIS_KIND_FILES, word) && !VIS_FILES[VIS_KIND_FILES[word]!]!.includes(VIS_STUB);
/** An overview list line, `- flow: …` or `- html / svg: …`; group 1 is its kind words. */
const KIND_LINE = /^- ([a-z]+(?: \/ [a-z]+)*): /;

/** The overview as the model reads it: a line naming a kind that isn't taught (a stub, or no file) is dropped. */
export function visOverview(md: string, taught: (word: string) => boolean = isTaught): string {
	return stripVisComments(
		md
			.split("\n")
			.filter((line) => KIND_LINE.exec(line)?.[1]?.split(" / ").every(taught) ?? true)
			.join("\n"),
	);
}

export const VIS_INSTRUCTIONS = visOverview(VIS_FILES.overview ?? "");

/** The kinds the prompt lists, in its order: exactly the words `vis_guide` takes. */
export const VIS_KINDS: readonly string[] = VIS_INSTRUCTIONS.split("\n").flatMap((line) => KIND_LINE.exec(line)?.[1]?.split(" / ") ?? []);

/** Every word `vis_guide` takes: the listed kinds and tool entries, then the tool entries' parts that have a file. */
export const VIS_GUIDE_NAMES: readonly string[] = [...VIS_KINDS, ...VIS_TOOL_PARTS.filter((part) => Object.hasOwn(VIS_FILES, part))];

/** What `vis_guide {kind}` returns: the shared rules, then that kind's file, owner notes stripped; a tool entry or part, its file alone. */
export function visGuide(kind: string): string {
	if (VIS_TOOL_PARTS.includes(kind) && Object.hasOwn(VIS_FILES, kind)) return stripVisComments(VIS_FILES[kind]!);
	if (!VIS_KINDS.includes(kind)) throw new Error(`No vis kind "${kind}" to look up. Kinds: ${VIS_KINDS.join(", ")}.`);
	if (VIS_TOOL_ENTRIES.includes(kind)) return stripVisComments(VIS_FILES[kind]!);
	return `${stripVisComments(VIS_FILES.shared ?? "")}\n\n${stripVisComments(VIS_FILES[VIS_KIND_FILES[kind]!]!)}`;
}

const MINOR_INSTRUCTIONS: Record<MinorMode, string> = {
	align: ALIGN_INSTRUCTIONS,
	spec: SPEC_INSTRUCTIONS,
	vis: VIS_INSTRUCTIONS,
	// Promptless (MINOR_PROMPTLESS): never composed.
	memory: "",
};

/**
 * One minor mode's block; align's carries its style and Visuals paragraphs (buildAlignPrompt). `slim`: the chat's Slim tools
 * form; `off` (the default) is today's block for every mode.
 */
export function buildMinorPrompt(mode: MinorMode, align?: AlignPromptOptions, slim: SlimTools = "off"): string {
	if (mode === "spec" && slim === "fold") return SPEC_INSTRUCTIONS_FOLD;
	return mode === "align" ? buildAlignPrompt(align, slim) : mode === "vis" ? visInstructions(slim) : MINOR_INSTRUCTIONS[mode];
}

/** The tour kind line's list of its parts, which the `fold` form leaves to the tour guide. */
const VIS_TOUR_PARTS = "; parts on demand: `tour-signin` (sign-in), `tour-sites` (sources, approval), `tour-sova` (Sova itself), `tour-sharing` (links, hand-offs)";

/** The code kind line's syntax, which the `fold` form leaves to its guide (vis_guide code). */
const VIS_CODE_SYNTAX = ": settings and `mark`s, a `---` line, then the code";

/** The vis block: today's, or for the Slim tools `fold` form without the tour kind line's parts list (vis_guide's
    tour guide names each part where it applies: "read tour-signin only when …") or the code kind's syntax. */
export function visInstructions(slim: SlimTools = "off"): string {
	return slim === "fold" ? VIS_INSTRUCTIONS.replace(VIS_TOUR_PARTS, "").replace(VIS_CODE_SYNTAX, "") : VIS_INSTRUCTIONS;
}

/** Canonical order, deduped, unknown names dropped. */
export function normalizeMinorModes(value: unknown): MinorMode[] {
	if (!Array.isArray(value)) return [];
	return MINOR_MODES.filter((mode) => value.includes(mode));
}

/** "align,foo" → { minorModes: ["align"], unknown: ["foo"] }; "none" → empty; undefined when not a string. */
export function parseMinorFlag(value: unknown): { minorModes: MinorMode[]; unknown: string[] } | undefined {
	if (typeof value !== "string") return undefined;
	const names = value
		.split(",")
		.map((name) => name.trim())
		.filter((name) => name !== "" && name !== "none");
	return {
		minorModes: normalizeMinorModes(names),
		unknown: [...new Set(names.filter((name) => !isMinorMode(name)))],
	};
}
