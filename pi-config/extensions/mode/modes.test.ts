import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { ALIGN_INSTRUCTIONS, buildMinorPrompt, isMinorMode, MINOR_DESCRIPTIONS, MINOR_MODES, MINOR_PROMPTLESS, MINOR_SURFACES, MINOR_WORKER, type MinorMode, normalizeMinorModes, parseMinorFlag, SPEC_INSTRUCTIONS, SPEC_INSTRUCTIONS_FOLD, stripVisComments, VIS_FILES, VIS_INSTRUCTIONS, VIS_KIND_FILES, VIS_KINDS, visGuide, visOverview, WEB_MINOR_HOOK, WEB_ONLY_MINOR_MODES, webMinorRefusal, workerMinorModes } from "./minor.ts";
import { parseModeWorkerDiscoverEvent, parseModeWorkerEvent } from "./events.ts";
import { ALIGN_FILE_SCHEMA, ALIGN_NUDGE_TEXT, ALIGN_OPS } from "./align.ts";
import { CREATE_INSTRUCTIONS } from "./create/guide.ts";
import { delegateDefaults, type DelegateSettings } from "./delegate.ts";
import {
	applyModeSection,
	buildDelegatePrompt,
	buildModeNote,
	buildSpecWriterPrompt,
	composePrompt,
	composeWorkerPrompt,
	DEFAULT_ROUTES,
	DELEGATE_ALIGN_BRIDGE,
	MODE_SECTION,
	REPLY_SHAPE_INSTRUCTIONS,
	SPEC_WORKER_NOTE,
	WORKER_CARD_PARAGRAPH,
	TEAM_START_INSTRUCTIONS,
	statusLabel,
	SPEC_AGREED_PARAGRAPH,
	SPEC_AGREED_PARAGRAPH_OFF,
	withReplyShape,
	WORKER_PROMPTS_BRIEFED,
} from "./prompt.ts";
import { routeAll, routeNotice, routeWriter, slotNotice, type Discovery } from "./routing.ts";
import { specDefaults, type SpecSettings } from "./spec.ts";
import { DIGEST_TAG, UNREAD_PREFIX } from "./spec-guard.ts";
import { foldToolNames } from "./slim-tools.ts";
import {
	activeOf,
	DEFAULT_ALIGN_VIEWER_SHORTCUT,
	DEFAULT_MODE_SHORTCUT,
	defaults,
	hasMinor,
	isMode,
	loadState,
	MODE_DESCRIPTIONS,
	MODE_HEAD_TYPE,
	MODE_NOTE_TYPE,
	MODES,
	normalizeActive,
	normalizeState,
	parseMode,
	parseShortcut,
	restoreActive,
	restoreHead,
	saveState,
	toggleMode,
	withMinor,
	type ModeActive,
	type ModeState,
} from "./state.ts";

function tmp(): string {
	return mkdtempSync(join(tmpdir(), "mode-test-"));
}

test("loadState falls back to defaults when the file is missing or corrupt", () => {
	const dir = tmp();
	try {
		assert.deepEqual(loadState(join(dir, "mode.json")), defaults());
		const path = join(dir, "mode.json");
		writeFileSync(path, "{ not json");
		assert.deepEqual(loadState(path), defaults());
		writeFileSync(path, JSON.stringify(["delegate"]));
		assert.deepEqual(loadState(path), defaults());
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("saveState/loadState round-trips and writes parseable JSON", () => {
	const dir = tmp();
	try {
		const path = join(dir, "mode.json");
		const state: ModeState = {
			version: 1,
			mode: "delegate",
			strict: true,
			shortcut: "alt+h",
			minorModes: ["align"],
			minorShortcuts: { align: "alt+a" },
		};
		saveState(path, state);
		const onDisk = JSON.parse(readFileSync(path, "utf8"));
		assert.equal(onDisk.mode, "delegate");
		assert.deepEqual(onDisk.minorModes, ["align"]);
		assert.deepEqual(loadState(path), state);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("normalizeState drops invalid values instead of breaking load", () => {
	assert.deepEqual(normalizeState(null), defaults());
	assert.deepEqual(normalizeState({ mode: "weird", strict: "yes", shortcut: "ctrl shift m" }), defaults());
	assert.deepEqual(normalizeState({ mode: "delegate", strict: true, extra: 1 }), {
		version: 1,
		mode: "delegate",
		strict: true,
		minorModes: [],
	});
});

test("old-format files without minor modes load with an empty list", () => {
	const dir = tmp();
	try {
		const path = join(dir, "mode.json");
		writeFileSync(path, JSON.stringify({ version: 1, mode: "delegate", strict: false }));
		assert.deepEqual(loadState(path), { version: 1, mode: "delegate", strict: false, minorModes: [] });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("minor modes normalize to known names in canonical order", () => {
	assert.deepEqual(normalizeState({ minorModes: ["bogus"] }).minorModes, []);
	assert.deepEqual(normalizeState({ minorModes: "align" }).minorModes, []);
	assert.deepEqual(normalizeState({ minorModes: { align: true } }).minorModes, []);
	assert.deepEqual(normalizeState({ minorModes: ["bogus", "align", "align"] }).minorModes, ["align"]);
	assert.deepEqual(normalizeMinorModes([...MINOR_MODES].reverse().concat(MINOR_MODES)), [...MINOR_MODES]);
	assert.deepEqual(normalizeMinorModes(undefined), []);
	assert.ok(isMinorMode("align"));
	assert.ok(!isMinorMode("delegate"));
	assert.ok(!isMinorMode(1));
});

test("viewerShortcut is kept when valid, dropped when invalid, and round-trips", () => {
	assert.equal(DEFAULT_ALIGN_VIEWER_SHORTCUT, "alt+a");
	assert.equal(normalizeState({ viewerShortcut: "alt+v" }).viewerShortcut, "alt+v");
	assert.equal(normalizeState({ viewerShortcut: "nope" }).viewerShortcut, undefined);
	assert.equal(normalizeState({}).viewerShortcut, undefined);
	const dir = tmp();
	try {
		const path = join(dir, "mode.json");
		saveState(path, { ...defaults(), viewerShortcut: "alt+v" });
		assert.equal(loadState(path).viewerShortcut, "alt+v");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("minorShortcuts keep only valid KeyIds for known minor modes", () => {
	assert.deepEqual(normalizeState({ minorShortcuts: { align: "alt+a" } }).minorShortcuts, { align: "alt+a" });
	assert.equal(normalizeState({ minorShortcuts: { align: "not a key" } }).minorShortcuts, undefined);
	assert.equal(normalizeState({ minorShortcuts: { bogus: "alt+b" } }).minorShortcuts, undefined);
	assert.equal(normalizeState({ minorShortcuts: ["alt+a"] }).minorShortcuts, undefined);
});

test("withMinor is pure and idempotent", () => {
	const base = defaults();
	const on = withMinor(base, "align", true);
	assert.notEqual(on, base);
	assert.deepEqual(base.minorModes, [], "input not mutated");
	assert.ok(hasMinor(on, "align"));
	assert.ok(!hasMinor(base, "align"));
	const onAgain = withMinor(on, "align", true);
	assert.notEqual(onAgain, on);
	assert.deepEqual(onAgain.minorModes, ["align"]);
	assert.deepEqual(on.minorModes, ["align"], "input not mutated");
	const off = withMinor(on, "align", false);
	assert.deepEqual(off.minorModes, []);
	assert.deepEqual(on.minorModes, ["align"], "input not mutated");
	assert.deepEqual(withMinor(off, "align", false).minorModes, []);
});

test("parseMinorFlag", () => {
	assert.deepEqual(parseMinorFlag("align"), { minorModes: ["align"], unknown: [] });
	assert.deepEqual(parseMinorFlag(" align , align "), { minorModes: ["align"], unknown: [] });
	assert.deepEqual(parseMinorFlag("align,foo"), { minorModes: ["align"], unknown: ["foo"] });
	assert.deepEqual(parseMinorFlag("foo,bar,foo"), { minorModes: [], unknown: ["foo", "bar"] });
	assert.deepEqual(parseMinorFlag("none"), { minorModes: [], unknown: [] });
	assert.deepEqual(parseMinorFlag(""), { minorModes: [], unknown: [] });
	assert.equal(parseMinorFlag(undefined), undefined);
	assert.equal(parseMinorFlag(true), undefined);
});

test("minor mode names never collide with /mode keywords", () => {
	for (const minor of MINOR_MODES) {
		assert.ok(![...MODES, "status", "strict", "default"].includes(minor), minor);
		assert.match(minor, /^[a-z-]+$/, "must match the /mode minor-toggle pattern");
	}
});

test("applyModeSection sets, overwrites and deletes the mode section", () => {
	assert.equal(MODE_SECTION, "mode");

	// Set: the section appears next to whatever the host already built.
	const sections: Record<string, string> = { preamble: "base" };
	applyModeSection(sections, "block one");
	assert.deepEqual(sections, { preamble: "base", mode: "block one" });

	// Overwrite: a toggle replaces the section in place, so pi diffs one section.
	applyModeSection(sections, "block two");
	assert.deepEqual(sections, { preamble: "base", mode: "block two" });

	// Delete: back to normal, the key is gone (pi sends null and drops the section).
	applyModeSection(sections, undefined);
	assert.deepEqual(sections, { preamble: "base" });
	assert.ok(!(MODE_SECTION in sections), "the key is removed, not left empty");

	// Deleting when nothing is set is a no-op, and never touches other sections.
	applyModeSection(sections, undefined);
	assert.deepEqual(sections, { preamble: "base" });
});

/** Claude discovery offering fable and opus at every effort: every default profile routes to its primary. */
const offering = (...ids: string[]): Discovery => ({ models: ids.map((id) => ({ id, efforts: ["low", "medium", "high", "xhigh", "max"] })) });
const ALL_OK = routeAll(delegateDefaults(), { "claude-code": offering("claude-fable-5-2", "claude-opus-5-6") }, () => null);
/** T1's team part as a main chat's mode section carries it: its tool names folded (agent_ops steer). */
const TEAM_START_MAIN = foldToolNames(TEAM_START_INSTRUCTIONS);
/** Fable listed at low only: planning's primary can't run at medium, so its fallback. (An alias the CLI's varying list omits is unverified, not unavailable.) */
const fableLowOnly = { id: "claude-fable-5-2", efforts: ["low"] };
const PLAN_FALLBACK = routeAll(delegateDefaults(), { "claude-code": { models: [fableLowOnly, { id: "claude-opus-5-6", efforts: ["low", "medium", "high", "xhigh", "max"] }] } }, () => null);

test("composePrompt joins the delegate block and minor blocks", () => {
	const normal = defaults();
	assert.equal(composePrompt(normal, ALL_OK), `${TEAM_START_MAIN}\n\n${WORKER_CARD_PARAGRAPH}`, "no modes: the team-start paragraph then the plan hand-off sentence");

	const normalAlign = withMinor(normal, "align", true);
	const alignOnly = composePrompt(normalAlign, ALL_OK);
	assert.equal(alignOnly, `${buildMinorPrompt("align")}\n\n${TEAM_START_MAIN}\n\n${WORKER_CARD_PARAGRAPH}`);
	assert.match(alignOnly ?? "", /^# Minor mode: align/);
	assert.doesNotMatch(alignOnly ?? "", /# Mode: delegate/);

	const delegate = composePrompt({ ...normal, mode: "delegate" }, ALL_OK);
	// A main chat's section names its folded helper tools (agent_ops, team_ops).
	assert.equal(delegate, foldToolNames(`${buildDelegatePrompt(ALL_OK)}\n\n${WORKER_CARD_PARAGRAPH}`));

	const both = composePrompt({ ...normalAlign, mode: "delegate" }, PLAN_FALLBACK) ?? "";
	assert.match(both, /^# Mode: delegate/);
	assert.ok(both.indexOf("# Mode: delegate") < both.indexOf("# Minor mode: align"), "delegate before align");
	assert.equal(both, foldToolNames(`${buildDelegatePrompt(PLAN_FALLBACK)}\n\n${DELEGATE_ALIGN_BRIDGE}\n\n${buildMinorPrompt("align")}`));
	// The bridge only exists when both are on: delegate alone and align alone stay verbatim.
	assert.doesNotMatch(delegate ?? "", /align minor mode is on/);
	assert.doesNotMatch(alignOnly ?? "", /align minor mode is on/);
	assert.match(buildMinorPrompt("align"), /handed to implementation workers before the alignment is set implementing/, "the align block says it, once");
	// Align stays orthogonal: its pre-confirmation investigation is Planning, never the cheap Investigation profile.
	assert.match(DELEGATE_ALIGN_BRIDGE, /non-editing Planning & specs worker/);
	assert.match(DELEGATE_ALIGN_BRIDGE, /never the Investigation profile/);
	assert.doesNotMatch(both, /\{[A-Z_]+\}/);

	const align = buildMinorPrompt("align");
	// The planning worker hand-off is said once, in the bridge: the align block only points at it.
	assert.match(align, /in delegate mode, through a planning worker as the delegate block says/);
	assert.doesNotMatch(align, /Planning & specs|Investigation profile|absolute path/);
	assert.match(align, /Stop and wait/);
	assert.match(align, /exempt: explicit commands to run/);
	assert.match(align, /never re-ask a settled question/);
	// Every alignment goes through the tool, never prose; answers and lifecycle through ops.
	assert.match(align, /record every alignment with the `align` tool/);
	assert.match(align, /Never write an alignment as reply text/);
	assert.match(align, /\(or import, for a planning worker's file\)/);
	assert.match(align, /decide \(basis "stated", a project-safe statement, not a quote\), accept only the questions they told you to take your recommendation on/);
	assert.match(align, /leave the rest open/);
	assert.match(align, /An answer to only some questions is not a go-ahead/);
	assert.match(align, /set status implementing before you build/);
	assert.match(align, /status done when the work is finished/);
	assert.match(align, /align exempt and a reason/);
	assert.match(align, /Several alignments can be open at once/);
	// When an alignment opens (§chat.alignment/when): the default block is Eager's (master's trigger), a
	// change request is marked first, and a go-ahead to a sketch opens a card (align-settings.test.ts: both choices).
	assert.match(align, /Which prompts open an alignment \(Eager\): any prompt that implies work/);
	assert.match(align, /Bias heavily toward asking/);
	assert.match(align, /a go-ahead to anything sketched in chat opens an alignment first, never the build/);
	assert.match(align, /\{"op": "change_request"\} before anything else in that run/);
	assert.match(align, /unless the user told you to skip alignment or the request is exempt/);
	assert.doesNotMatch(align, /only after the user has said|Want me to plan a fix/, "the branch's middle rule is gone");
	// A reply that opens an alignment (§chat.alignment/reply) keeps align's own shape; every other reply's shape
	// left the block for the one every main chat gets (§chat.mode-menu/reply-shape): no fold, no word count.
	assert.match(align, /Reply in a sentence or two naming it \(its id\) and what you need from the user/);
	assert.doesNotMatch(align, /Working notes|Every reply|80 words|five short lines|closed fold/);
	assert.ok(!align.includes(REPLY_SHAPE_INSTRUCTIONS) && !align.includes("# Replies"), "the align block never carries the reply shape itself");
	// The bridge follows the same trigger, in the shared words.
	assert.match(DELEGATE_ALIGN_BRIDGE, /for change requests only\. The align block says which prompts those are\./);
	assert.match(DELEGATE_ALIGN_BRIDGE, /Any other prompt is answered \(or delegated\) as the delegate block says, with no planning worker for an alignment/);
	assert.match(DELEGATE_ALIGN_BRIDGE, /align \{op: "change_request"\}/);
	// No markdown template survives: the parser that read it is gone.
	assert.doesNotMatch(align, /^#{2,3} (Alignment|Findings|Open questions|Status)/m);
	assert.doesNotMatch(align, /\[ \]/);
	// The bridge hands the planning worker's result over as a file, in the tool's schema.
	assert.match(DELEGATE_ALIGN_BRIDGE, /Workers have no align tool/);
	assert.match(DELEGATE_ALIGN_BRIDGE, /align \{op: "import", path: that absolute path\}/);
	// No text the model reads names an op shape the tool no longer takes, and every op it names is one.
	for (const text of [align, DELEGATE_ALIGN_BRIDGE, ALIGN_NUDGE_TEXT]) {
		assert.doesNotMatch(text, /fromFile|create \+|\bdrop \{|\{why\}|exempt with why|accept \{q|q: "open"/);
		for (const op of text.match(/\b(?:accept|drop|edit)_[a-z]+\b/g) ?? []) assert.ok((ALIGN_OPS as readonly string[]).includes(op), op);
	}
	// The planner's one write is named, absolute and outside the repo, by the bridge alone: the delegate
	// block's no-edit rule names no exception, and the bridge that grants it follows it whenever align is on.
	assert.match(DELEGATE_ALIGN_BRIDGE, /one permitted write is the alignment JSON/);
	assert.match(DELEGATE_ALIGN_BRIDGE, /in this chat's shared folder, outside the repository, at a name you give in its prompt/);
	assert.match(DELEGATE_ALIGN_BRIDGE, /\$SOVA_SHARED_DIR\/align-<topic>-<n>\.json/, "the example names the shared folder");
	assert.doesNotMatch(DELEGATE_ALIGN_BRIDGE, /\/tmp\/align/, "never the temp folder, which a sandboxed worker can't share");
	for (const delegateBlock of [buildDelegatePrompt([]), buildDelegatePrompt(ALL_OK)]) {
		assert.match(delegateBlock, /must not edit files: say so in their prompt/);
		assert.doesNotMatch(delegateBlock, /exception|alignment JSON/);
	}
	assert.ok(DELEGATE_ALIGN_BRIDGE.includes(ALIGN_FILE_SCHEMA), "the bridge quotes the one file schema");
	assert.ok(DELEGATE_ALIGN_BRIDGE.includes(WORKER_CARD_PARAGRAPH), "the bridge carries the plan hand-off paragraph in place of the old clause");
	assert.ok(!DELEGATE_ALIGN_BRIDGE.includes("Give implementation workers the decided questions (align get)."));
});

test("vis: vis/overview.md minus its owner comments and stub kinds' lines, composed last", () => {
	const vis = buildMinorPrompt("vis");
	assert.match(vis, /^# Minor mode: vis\n/);
	assert.doesNotMatch(vis, /<!--|owner:/, "owner notes never reach the model");
	assert.equal(VIS_INSTRUCTIONS, visOverview(readFileSync(new URL("./vis/overview.md", import.meta.url), "utf8")), "the overview file, nothing more");
	// A main chat's block leaves the tour's parts and the code kind's syntax to vis_guide; nothing else differs.
	assert.equal(vis, VIS_INSTRUCTIONS.replace("; parts on demand: `tour-signin` (sign-in), `tour-sites` (sources, approval), `tour-sova` (Sova itself), `tour-sharing` (links, hand-offs)", "").replace(": settings and `mark`s, a `---` line, then the code", ""));
	assert.notEqual(vis, VIS_INSTRUCTIONS);
	// The kind list only: no kind's grammar or example is in the prompt; vis_guide carries it.
	assert.doesNotMatch(vis, /```vis /);
	assert.match(vis, /call `vis_guide` with that kind/);
	assert.deepEqual([...vis.matchAll(/^- ([a-z /]+): /gm)].flatMap((m) => m[1]!.split(" / ")), [...VIS_KINDS]);
	// A stub kind is never taught: whichever kind files carry the marker.
	for (const [word, file] of Object.entries(VIS_KIND_FILES)) assert.equal(VIS_KINDS.includes(word), !VIS_FILES[file]!.includes("<!-- stub -->"), word);
	const taught = (w: string) => w !== "x";
	assert.equal(visOverview("<!-- note -->\n# A\n\n- x: hidden\n- y: shown\n- x / y: hidden too\n- y / z: shown too\n", taught), "# A\n\n- y: shown\n- y / z: shown too");
	assert.equal(composePrompt(withMinor(withMinor(defaults(), "vis", true), "align", true), ALL_OK), `${buildMinorPrompt("align")}\n\n${vis}\n\n${TEAM_START_MAIN}\n\n${WORKER_CARD_PARAGRAPH}`);
});

test("vis_guide: the shared rules then the kind's file, for the listed kinds only", () => {
	const shared = readFileSync(new URL("./vis/shared.md", import.meta.url), "utf8");
	const wireframe = readFileSync(new URL("./vis/wireframe.md", import.meta.url), "utf8");
	assert.equal(visGuide("wireframe"), `${stripVisComments(shared)}\n\n${stripVisComments(wireframe)}`);
	assert.match(visGuide("wireframe"), /^# vis: rules for every kind\n/);
	assert.doesNotMatch(visGuide("flow"), /<!--/);
	assert.equal(visGuide("html"), visGuide("svg"));
	assert.equal(VIS_KIND_FILES.html, "html-svg");
	for (const bad of ["mermaid", "overview", "shared", "html-svg", ""]) assert.throws(() => visGuide(bad), /No vis kind/);
});

test("vis catalogue: a loose ask about comparing several takes gets the quick drawing and the one-line Lookbook hint", () => {
	const line = VIS_INSTRUCTIONS.split("\n").find((l) => l.startsWith("- lookbook: "))!;
	assert.ok(VIS_INSTRUCTIONS.includes("ask for a Lookbook"), "the always-loaded text says to offer it");
	assert.ok(line.includes("For several models' takes side by side, ask for a Lookbook."), "the hint, word for word, on the lookbook line");
	assert.ok(line.length <= 600, `the always-loaded line stays short: ${line.length} chars`);
});

test("vis_guide: tour returns the core alone, and each named part returns its own file alone", () => {
	const file = (name: string) => stripVisComments(readFileSync(new URL(`./vis/${name}.md`, import.meta.url), "utf8"));
	const core = visGuide("tour");
	assert.equal(core, file("tour"), "the core is tour.md, owner notes stripped, no shared fence rules");
	assert.doesNotMatch(core, /^# vis: rules for every kind/m);
	const parts = ["tour-signin", "tour-sites", "tour-sova", "tour-sharing"];
	for (const part of parts) {
		const text = visGuide(part);
		assert.equal(text, file(part), part);
		assert.match(text, new RegExp(`^# ${part}: `), `${part} opens with its own heading`);
		assert.doesNotMatch(text, /<!--/);
		assert.ok(core.includes(`\`${part}\``), `the core names ${part}`);
	}
	// Parts are lookups, never catalogue kinds: the kind list stays as it was, and only the tour line names them.
	for (const part of parts) assert.ok(!VIS_KINDS.includes(part) && !Object.hasOwn(VIS_KIND_FILES, part), part);
	const tourLine = VIS_INSTRUCTIONS.split("\n").find((line) => line.startsWith("- tour: "))!;
	for (const part of parts) assert.ok(tourLine.includes(`\`${part}\``), `the catalogue's tour line names ${part}`);
	for (const word of ["signin", "sites", "sova", "sharing", "tour-other"]) assert.throws(() => visGuide(word), /No vis kind/, word);
	// The core stays short enough for a cheap model to carry: about 3,000 tokens at ~4.44 chars per token (13,600: it
	// also holds the few facts only record_tour's declaration carried before it became a stub pointing here).
	assert.ok(core.length <= 13_600, `the core is ${core.length} chars`);
});

test("vis_guide: the tour core opens hands-off, looks before it rehearses, and names when to read each part", () => {
	const core = visGuide("tour");
	const at = (needle: string) => { const i = core.indexOf(needle); assert.ok(i >= 0, `the core says ${needle}`); return i; };
	// The hands-off rule comes first: never change the app, never sign in outside the recorder, never read Sova's records; ask instead.
	const handsOff = at("## Hands off");
	const section = core.slice(handsOff, core.indexOf("\n## ", handsOff + 1));
	assert.match(section, /Never change the app you tour, its data or its settings/);
	assert.match(section, /Never sign in to the app outside the recorder/);
	assert.match(section, /Never read Sova's own records/);
	assert.match(section, /\.pi\/agent\/sova/, "names the live server's state folder, not only a test tree's");
	assert.match(section, /ask the user/);
	assert.ok(handsOff < at("## Rules behind most failures"), "hands-off is at the top, before the failure rules");
	// `look` comes before the first rehearsal: before the first dry-run call, and as the workflow's first step.
	const look = at('op:"look"');
	assert.ok(handsOff < look, "hands-off before exploring");
	assert.ok(look < at('op:"dry-run"'), "look before the first dry run");
	assert.ok(at("**Look:**") < at("**Dry run:**"), "the workflow's first step is the look");
	// The ordinary case reads no part: each pointer says when, and each part opens with "only when".
	for (const part of ["tour-signin", "tour-sites", "tour-sova", "tour-sharing"]) {
		assert.match(core, new RegExp(`\`${part}\` only (when|for)`), `the core says when to read ${part}`);
		assert.match(visGuide(part), /^Read this only when /m, `${part} says when to read it`);
	}
	assert.ok(core.length <= 13_600, `the core is ${core.length} chars, over its cap`);
});

test("spec: a registered minor mode, composed after align and never bridged", () => {
	assert.deepEqual(MINOR_MODES, ["align", "spec", "vis", "memory"], "registry order is prompt and status order");
	assert.deepEqual(Object.keys(MINOR_DESCRIPTIONS), [...MINOR_MODES], "one description per minor mode, nothing else");
	assert.deepEqual(parseMinorFlag("spec,align"), { minorModes: ["align", "spec"], unknown: [] });
	const spec = `${buildMinorPrompt("spec")}\n\n${SPEC_AGREED_PARAGRAPH}`;
	const align = buildMinorPrompt("align");
	assert.match(spec, /^# Minor mode: spec\n/);

	const both = withMinor(withMinor(defaults(), "spec", true), "align", true);
	assert.equal(composePrompt(both, ALL_OK), `${align}\n\n${spec}\n\n${TEAM_START_MAIN}\n\n${WORKER_CARD_PARAGRAPH}`, "each block verbatim, align first whatever the toggle order, then the team-start paragraph and the plan hand-off sentence");
	assert.equal(composePrompt(withMinor(defaults(), "spec", true), ALL_OK), `${spec}\n\n${TEAM_START_MAIN}\n\n${WORKER_CARD_PARAGRAPH}`);
	// Only align bridges into delegate; spec rides after the delegate block unchanged.
	assert.equal(composePrompt({ ...defaults(), mode: "delegate", minorModes: ["spec"] }, ALL_OK), foldToolNames(`${buildDelegatePrompt(ALL_OK)}\n\n${spec}\n\n${WORKER_CARD_PARAGRAPH}`));
	assert.equal(
		composePrompt({ ...defaults(), mode: "delegate", minorModes: ["align", "spec"] }, ALL_OK),
		foldToolNames(`${buildDelegatePrompt(ALL_OK)}\n\n${DELEGATE_ALIGN_BRIDGE}\n\n${align}\n\n${spec}`),
	);
	assert.doesNotMatch(spec, /\balign\b/, "spec composes with align without naming it");
	assert.deepEqual(statusLabel("normal", ALL_OK, false, ["align", "spec"]), { text: "normal · align · spec", tone: "accent" });
	// Off means absent; on means exactly once, alone or composed.
	const heading = /^# Minor mode: spec$/gm;
	for (const state of [defaults(), withMinor(defaults(), "align", true), { ...defaults(), mode: "delegate" as const }])
		assert.equal((composePrompt(state, ALL_OK) ?? "").match(heading), null, "spec off: no block");
	for (const state of [withMinor(defaults(), "spec", true), both, { ...defaults(), mode: "delegate" as const, minorModes: ["align", "spec"] as MinorMode[] }])
		assert.equal((composePrompt(state, ALL_OK) ?? "").match(heading)?.length, 1, "spec on: one block");
});

test("spec: the prompt names the trusted tools, their real flags, and the draft workflow", () => {
	// The guide is two parts (§tools.spec/writing-on-demand): the short one rides every turn, the writing
	// procedure is handed over once. Every rule below holds of the two together; each part's own pins follow. The
	// short part is spec-mode.md whole, as a worker gets it (a main chat's names the spec tool's reads instead).
	const short = buildMinorPrompt("spec", undefined, true);
	const here = dirname(fileURLToPath(import.meta.url));
	const coreDir = join(here, "../spec/core");
	const writing = readFileSync(join(coreDir, "../WRITING.md"), "utf8").trimEnd();
	const spec = `${short}\n\n${writing}`;
	// Every tool the prompt runs from $core ships in the linked directory, and so does the README it points to.
	const named = [...new Set([...spec.matchAll(/"\$core\/([\w.-]+\.mjs)"/g)].map((m) => m[1]))];
	assert.deepEqual(named, ["sova-spec.mjs", "sova-spec-draft.mjs"]);
	assert.ok(spec.includes("`sova-spec-review.mjs`, see `$core/../README.md`"));
	for (const tool of [...named, "sova-spec-review.mjs"]) assert.ok(existsSync(join(coreDir, tool)), `${tool} ships beside this extension`);
	assert.ok(existsSync(join(here, "../spec/README.md")));
	// Every flag the prompt spells is one a named tool parses: each tool names an unknown flag in its usage error.
	const usage = (tool: string, arg: string) => {
		const r = spawnSync(process.execPath, [join(coreDir, tool), arg], { encoding: "utf8" });
		return `${r.stdout}${r.stderr}`;
	};
	for (const tool of named) assert.match(usage(tool, "--no-such-flag"), /unknown flag --no-such-flag/, `${tool} reports an unknown flag`);
	// The reading commands parse their own flags, so a flag is probed inside each command too.
	const commandProbe = (cmd: string, flag: string) => {
		const r = spawnSync(process.execPath, [join(coreDir, "sova-spec.mjs"), ...cmd.split(" "), flag], { encoding: "utf8" });
		return `${r.stdout}${r.stderr}`;
	};
	const commands = ["toc §a/b", "read §a/b", "impact §a/b", "map", "where a.ts"];
	for (const cmd of commands) assert.match(commandProbe(cmd, "--no-such-flag"), /unknown flag --no-such-flag/, `${cmd} reports an unknown flag`);
	// A flag the text spells inside a reading command's form is probed with that command, never with any other.
	const probeOf: Record<string, string> = { toc: "toc §a/b", read: "read §a/b", impact: "impact §a/b", map: "map", where: "where a.ts" };
	const paired = new Set<string>();
	for (const [, cmd, rest] of spec.matchAll(/`(toc|read|impact|map|where)\b([^`]*)`/g)) {
		for (const flag of rest!.match(/--[a-z][a-z-]*/g) ?? []) {
			assert.ok(!commandProbe(probeOf[cmd!]!, flag).includes(`unknown flag ${flag}`), `${cmd} takes ${flag}, as the text pairs them`);
			paired.add(flag);
		}
	}
	for (const flag of ["--dir", "--whole", "--no-frame", "--near"]) assert.ok(paired.has(flag), `${flag} is spelled in its command's form`);
	for (const cmd of ["toc", "read"]) assert.ok(!commandProbe(probeOf[cmd]!, "--cursor").includes("unknown flag --cursor"), `${cmd} pages with --cursor`);
	const flags = new Set(spec.match(/--[a-z][a-z-]*/g));
	for (const flag of flags) {
		if (paired.has(flag)) continue;
		const real = named.some((tool) => !usage(tool, flag).includes(`unknown flag ${flag}`)) || commands.some((cmd) => !commandProbe(cmd, flag).includes(`unknown flag ${flag}`));
		assert.ok(real, `${flag} is a real flag`);
	}
	for (const flag of ["--dir", "--whole", "--no-frame", "--near", "--cursor"]) assert.ok(flags.has(flag), `${flag} is named`);
	// The landing makes drafts official: the guide names the note and land, never the manual promote path (PROMOTE.md has it).
	for (const flag of ["--spec", "--commit", "--note", "--write", "--verification", "--changed", "--related"]) assert.ok(flags.has(flag), `${flag} is named`);
	for (const flag of ["--snapshot", "--doc-only", "--plan"]) assert.ok(!flags.has(flag), `${flag} is the manual path, not the guide's`);
	// Every draft command the prompt names is one the draft tool advertises.
	const draftUsage = usage("sova-spec-draft.mjs", "--no-such-flag");
	for (const cmd of ["new", "status", "diff", "check", "evidence", "agree", "land", "refresh", "recover"]) {
		assert.match(draftUsage, new RegExp(`[<|] ?${cmd}[ >]`), `${cmd} is a draft command`);
		assert.match(spec, new RegExp(`\`${cmd}\\b`), `${cmd} is named`);
	}
	// Task reading pulls: contents, then one passage; whole-chain packet/scope remain machine inspection.
	assert.match(short, /only reads: `where <path\|name\|topic words>`, `map`, `toc '<§id>' --dir out\|in\|down\|up\|mentions`, `read '<§id>' \[--whole\] \[--no-frame\]`, `impact '<§id>' \[--near\]`; `--cursor <next>` continues a page\./);
	// Sova's read-only `spec` tool runs the same reads; the shell line stays for the write tools and other projects.
	assert.match(short, /`--cursor <next>` continues a page\. A `spec` tool, if offered, runs these same reads without a shell\./);
	assert.match(writing, /also takes `check`, `census`, and whole-chain `packet`\/`scope '<§id>'` \(machine inspection\); `--spec <dir>` reads a draft\./, "machine inspection rides with the writing procedure");
	for (const cmd of ["foreign", "map", "where", "toc", "read"]) assert.doesNotMatch(usage("sova-spec.mjs", cmd), /unknown command/, `${cmd} is a core command`);
	assert.doesNotMatch(spec, /--budget/, "every default budget fits a passage: the guide spends no words on it");
	// A project's copy is foreign code: inspected and asked about, never run blind.
	assert.match(spec, /A project's own copy is foreign code: read it and ask before running it/);
	assert.match(spec, /never run other project scripts, installs or network commands/);
	assert.match(spec, /Without trusted tools, say so and read the files directly/);
	// The discipline, one assertion per rule.
	assert.match(spec, /It needs no Git or prior docs;/, "any project, no incumbent prose");
	assert.match(spec, /Before coding:\n1\. Find roots with `where` and 3–5 of the task's words, never one \(`where password reset email expiry`\), or a path or name; if no hit fits, try other words once, then `map` \(also for a whole-area task\)\. `toc` each `--dir out` \(an area: `--dir down`\), and `impact --near` any you will change\./, "contents before reading, and reverse impact before changing");
	// A word search finds roots first; the whole map is the fallback, after one retry.
	const step1 = spec.match(/\n1\. ([^\n]*)/)?.[1] ?? "";
	assert.ok(step1.indexOf("`where`") >= 0 && step1.indexOf("`where`") < step1.indexOf("`map`"), "step 1 names where before map");
	assert.match(step1, /try other words once/, "one retry with other words before the map");
	assert.match(spec, /`read` each root and every `requires` line whose "what" doesn't rule it out, and any other line touching the task; `toc` what you read to go further\./, "the root itself is read, and a dependency is read unless its what rules it out: never skipped for a missing why");
	assert.match(spec, /Every `read` after the first adds `--no-frame`\. Work from read passages as written; finish fragments at `end == total`\./, "the frame once; literal passages; finish exact fragments");
	assert.match(spec, /2\. Track unread\/unknowns: an unread link isn't absent, "uninvestigated" isn't none\./, "didn't open never reads as nothing there");
	assert.match(spec, /`done`\/exit 0: selected stream only, never complete context or reading proof/, "navigation, not completeness or read proof");
	assert.match(spec, /Labels are declared, never proof: `migrated` text is the requirement with its implementation unreviewed; `candidate` is a proposal\./);
	assert.match(spec, /Documentation changes only through drafts, never by editing current `claims\/` or `manifest\.json`/);
	assert.match(spec, /`new <name> --write` copies the whole current spec \(or starts one\)/, "a draft is a full copy");
	assert.match(spec, /Documenting what the code already does is its own baseline draft, never mixed into a feature draft/, "baseline apart from the feature");
	assert.match(spec, /agreement approves intent, not current truth/);
	assert.match(spec, /After implementing, verify each changed promise\. Relabel each record \(also after review\) as it will read once current: explicit `authority`: `accepted` for new or rewritten prose \(the task's go-ahead adopts it\), `migrated` only for text still as ported, never `candidate`;/);
	assert.doesNotMatch(spec, /or `migrated`/, "migrated is provenance, not an alternative to accepted");
	assert.match(spec, /Then record what you verified, per changed promise: `evidence <name> --id '<§id>' --by <who> --verification <text> --note --write`\./, "the chat records a note per promise, never evidence and promotion");
	assert.match(spec, /A go-ahead to build or merge covers committing them with the code, never asked separately; told not to commit, say what is ready; never commit unrelated changes\./, "the go-ahead covers committing the docs with the code");
	for (const gone of [["not permission", "to commit"], ["expected end", "state"], ["always on the", "default branch"]]) assert.ok(!spec.includes(gone.join(" ")), `the docs never wait on a second permission: ${gone.join(" ")}`);
	assert.match(spec, /Your drafts become official when your branch lands: the landing runs `land` after its checks pass and commits the docs with the code\./);
	assert.match(spec, /A branch isn't done or ready to land until each promise it changed has your note; say in your reply what you didn't verify\./);
	assert.match(spec, /A draft its branch landed without lands with that branch's next Land\./, "left behind at a landing, it lands with the branch's next one");
	assert.match(spec, /`cause: manifest-not-found` means no spec: start a draft\./, "a generic refusal is not permission to bootstrap a malformed spec");
	assert.match(spec, /run `land --commit HEAD --by <who> --verification <text> --write` once before your last commit and commit the spec files it names\. A refusal is resolved, never forced\./, "where nothing lands branches, one land before the last commit");
	assert.match(spec, /You may commit drafts on your branch \(pull requests show them\); Land sets them aside as local files; the default branch gets only official spec\. Edit them there, uncommitted; merging it in is safe\./, "drafts are files of their branch until Land sets them aside; only the official spec lands");
	assert.match(spec, /Where nothing lands branches \(no Git, or work on the default branch\), drafts stay uncommitted \(the main checkout's Git ignores them, even after a branch switch\); run `land --commit HEAD/, "on the default branch drafts stay uncommitted");
	assert.match(spec, /Write `"requires": \[\]` only after investigating; otherwise omit the key/);
	// Mandatory: every behavior change is spec'd, and only a declared no-behavior change is exempt.
	assert.match(short, /Every behavior change is spec'd\. Before your first edit that changes behavior, read `\$core\/\.\.\/WRITING\.md`, the writing procedure \(it also arrives once, with your first `\[spec census\]` note or an alignment's go-ahead\)\./, "the short part sends the agent to the procedure before it changes behavior");
	assert.match(short, /Work changing no behavior \(refactor, tests, tooling\) needs no draft: say you claim the exemption\./);
	assert.match(writing, /\nExempt from drafts, not census: work changing no behavior \(refactor, tests, tooling\), decided from passages you read, never memory; a test that fails or flakes because of product code is that code's behavior fix, never test-only; say you claim the exemption\./, "a flaky test's product cause is no test-only exemption");
	assert.match(spec, /Behavior no claim covers gets a new claim in a feature draft before coding\. Write its sentence before the first code edit; `new` alone isn't enough\. When the user decided it in this chat, run `agree` on it then, before that edit, not at the end\./, "the claim, and its agreement, come before the code");
	assert.ok(spec.indexOf("Before coding:") < spec.indexOf("before coding.") && spec.indexOf("before coding.") < spec.indexOf("Documentation changes only through drafts"), "the new claim is a before-coding step");
	// Only what the task changed is claimed; neighbours are linked, never spec'd.
	assert.match(spec, /Claim only files the task changed \(each record's `code`, complete before the review\); unchanged dependencies are not spec'd; `requires` names only existing claims\./);
	// The finish gate: the census note's one unread line (no census by hand); the boundary is not an exemption.
	assert.match(spec, /Before finishing:\n- Before landing, [^\n]+\n- Read each § the census note's `Unread § your change landed in` line \(once, after your last edit\) marks read first; its `census --changed --related` command lists the rest\. Every changed file in the boundary is claimed; any outside it whose change a user sees is spec'd\./, "the unread line replaces the census run by hand before finishing");
	assert.ok(spec.includes(`\`${UNREAD_PREFIX.replace(/: $/, "")}\``), "the guide names the hook's line in its own words");
	// Promotion is no longer conditional on a commit: promote, or say why not.
	assert.match(spec, /- `\$core\/\.\.\/PROMOTE\.md` has the rest, and the manual path\./);
	assert.doesNotMatch(spec, /Before `git commit`, if/, "the old conditional is gone");
	assert.match(spec, /A spec conflict in a Git merge: follow the census note\./);
	// The `--doc-only` cases are checked against the draft tool itself: see "the guide's doc-only cases are the draft tool's".
	assert.match(usage("sova-spec-draft.mjs", "--no-such-flag"), /merge-manifest/, "merge-manifest is a draft command");
	assert.match(spec, /never put `§` IDs or spec annotations in source code/);
	assert.match(spec, /authorizes its drafts and notes as one bounded batch; no dialog per claim, and nothing at session start/);
	assert.match(spec, /No check, record, evidence or promotion proves correctness; no tool checks meaning\./);
	assert.match(spec, /only the passages and unknowns relevant to its part, quoted literally/, "workers get the relevant slice, not the graph");
	assert.doesNotMatch(spec, /\{[A-Z_]+\}/);
	assert.match(spec, /your new claim's parent included/);
	assert.match(spec, /even one your new claim describes/);
	assert.match(spec, /wherever you put the claim/);
	assert.match(spec, /never for a gap it already had or a defect/);
	assert.match(spec, /update it in your draft without asking \(the go-ahead covers it and restamps any `agreed`\), never for a gap it already had or a defect; list each foreign § your draft or workers edit in your reply: "Also updates §X: <what>"\./, "a foreign § is updated, never asked about");
	assert.doesNotMatch(spec, /This also changes|OK\?|[Ff]lag/, "nothing about a foreign § is asked");
	for (const gone of ["Also changes", "Plumbing:", "Deferred:", "Spec check override", "last line", "foreign --base", "merge round", "captain"]) assert.ok(!spec.includes(gone), `no closing lines and no merge round: ${gone}`);
	assert.ok(spec.includes(`While coding, a \`${DIGEST_TAG}\` note on a tool result is the census, run for you: act on it.`), "while coding, the automatic census is named by its tag");
	assert.doesNotMatch(spec, /one file per tool call|after the first edit and each new file/, "while coding, the census note replaces the census run by hand");
	assert.match(spec, /Trusted tools: start each bash command with exactly this, never a guessed path:\n\n```sh\n/, "the recipe, not a hard-coded agent dir");
	assert.match(spec, /plumbing \(a request, hook, helper or CSS class\) never counts/);
	assert.match(spec, /wherever you put the claim\. Read it with `read`;/, "a foreign § is read alone, not with its chain");
	// Agreed decisions: one pointer to the shortcut, whose rules PROMOTE.md says once; the Agree step itself rides the align result.
	assert.match(spec, /`agree <name> --id '<§id>' --by <who> --verification <text> --write` is only for a decision the user made in this chat: it stamps `agreed` with where the go-ahead is \(`\$SPEC_AGREE_SOURCE` if set, no `--source`; else `--source <ref>`, never a description; else report it ready, never stamp\); a Land is never agreement\./);
	assert.ok(!spec.includes("Agree step"), "the Agree step is the align result's, never the guide's");
	// The short part: finding your way, and nothing of the writing steps.
	assert.match(short, /Finding your way:\n1\. Search with `where` and 3–5 of the task's words, never one \(`where password reset email expiry`\), or a path or name; if no hit fits, try other words once, then `map`\.\n2\. `read` what fits/);
	assert.match(short, /\n3\. Verify in the code: open the files a claim lists and confirm\. Labels are declared, never proof; where claim and code disagree, say so: the code is what runs\./);
	assert.match(short, /\n4\. Cite files: every finding names the code file or commit it rests on\. In briefs, plans and answers, report the product, not this procedure\./);
	for (const gone of ["sova-spec-draft.mjs", "promote", "--commit", "Also updates", "manifest.json", "packet"]) assert.ok(!short.includes(gone), `the short part leaves the writing steps to the procedure: ${gone}`);
	const words = short.split(/\s+/).length;
	assert.ok(words <= 320, `short enough to ride every turn: growing it is a deliberate change (${words} words)`);
	const procedureWords = writing.split(/\s+/).length;
	assert.match(writing, /With spec on, use `spec_review` \(only then\): `begin` per §id and `draft`, compare, then `report`: `matches`, `differs` or `unchecked`\./);
	assert.match(writing, /Update only approved changes or card differences\. Stale\? Ask before rewriting\. Falls short of agreed behavior\? Surface it for decision, never silently weaken the promise\./);
	assert.ok(procedureWords <= 1290, `the writing procedure, handed over once: growing it is a deliberate change (${procedureWords} words)`);
	// A decision rewrites the promise it changes where it lives (§tools.spec/rewrite-in-place); with the kept check
	// keeping what a landing verified, the procedure no longer has the chat label a record's evidence by hand
	// (§tools.spec/kept-check).
	assert.match(writing, /A decision that changes what a promise says rewrites that promise where it lives, never beside it as another paragraph; one that only records why stays a note\./);
	assert.ok(!writing.includes("`evidence` to what you did"), "the evidence label is the landing's kept check's to say, not the chat's by hand");
});

test("spec: the guide's doc-only cases are the draft tool's: each one it names is accepted, and every case the tool's rule lists is named", () => {
	const guide = readFileSync(new URL("../spec/WRITING.md", import.meta.url), "utf8");
	const named = guide.match(/`--doc-only` \(([^)]*)\)/)?.[1]?.split(", ");
	// The chat records a note, and the landing picks doc-only or commit evidence per record: the guide names no
	// doc-only case at all. Were it to name them again, they must be the draft tool's, as below.
	if (!named) {
		assert.ok(!guide.includes("--doc-only"), "the guide names --doc-only only with its cases in one parenthesis");
		assert.ok(guide.includes("--note --write"), "the guide names the chat's note instead");
		return;
	}
	const draftTool = fileURLToPath(new URL("../spec/core/sova-spec-draft.mjs", import.meta.url));
	const dir = tmp();
	try {
		mkdirSync(join(dir, ".sova/spec/claims/g"), { recursive: true });
		mkdirSync(join(dir, "src"));
		writeFileSync(join(dir, "src/b.ts"), "export const b = 1;\n");
		const doc = (v: string) => `# §g/doc — Doc\n\nThe doc ${v}.\n\n${["note", "sec", "agreed", "field", "view", "built"].map((h) => `## §g.doc/${h} — ${h}\n\nThe ${h} ${h === "field" || h === "view" ? "stays" : v}.\n`).join("\n")}`;
		writeFileSync(join(dir, ".sova/spec/claims/g/doc.md"), doc("one"));
		const built = { kind: "behavior", requires: [], code: ["src/b.ts"], authority: "accepted", evidence: "verified" };
		const claims: Record<string, object> = {
			"§g/doc": { ...built, kind: "surface" },
			"§g.doc/note": { kind: "note", authority: "accepted" },
			"§g.doc/sec": { kind: "section", members: ["§g.doc/note"], authority: "accepted" },
			"§g.doc/agreed": { kind: "behavior", requires: [], authority: "accepted", agreed: { by: "op", at: "2026-10-06" } },
			"§g.doc/field": built,
			"§g.doc/view": { ...built, kind: "surface" },
			"§g.doc/built": built,
		};
		writeFileSync(join(dir, ".sova/spec/manifest.json"), JSON.stringify({ formatVersion: 1, claims }));
		const draft = (...args: string[]) => {
			const r = spawnSync(process.execPath, [draftTool, ...args, "--root", dir, "--json"], { encoding: "utf8" });
			return { status: r.status, out: JSON.parse(r.stdout) };
		};
		assert.equal(draft("new", "d", "--write").status, 0);
		const spec = join(dir, ".sova/spec/drafts/d/spec");
		writeFileSync(join(spec, "claims/g/doc.md"), doc("two"));
		const manifest = JSON.parse(readFileSync(join(spec, "manifest.json"), "utf8"));
		manifest.claims["§g.doc/field"].embeds = ["§g.doc/view"];
		writeFileSync(join(spec, "manifest.json"), JSON.stringify(manifest));
		const docOnly = (id: string) => draft("evidence", "d", "--id", id, "--by", "t", "--verification", "read both passages", "--doc-only");
		// The refusal for a built behavior states the tool's whole doc-only rule: its kinds, agreed kinds and field keys.
		const refused = docOnly("§g.doc/built");
		assert.equal(refused.status, 1, "a built behavior's prose change is not doc-only");
		const rule = JSON.stringify(refused.out).match(/--doc-only covers only ([a-z/]+) kinds, agreed ([a-z/]+) records with no code, and ([A-Za-z/]+)-only changes, not /);
		assert.ok(rule, "the tool's doc-only rule has the three parts the guide names: if it gains a part, revisit the guide");
		const [, kinds, agreedKinds, fields] = rule;
		assert.deepEqual(agreedKinds!.split("/").sort(), ["behavior", "surface"], "agreed records: behaviors and surfaces");
		// Each case the guide names is one the tool accepts, driven on its own record.
		const cases: Record<string, string> = { notes: "§g.doc/note", sections: "§g.doc/sec", "agreed records without code": "§g.doc/agreed" };
		cases[`${fields!.split("/").sort((a, b) => ["embeds", "about", "core", "notOwned"].indexOf(a) - ["embeds", "about", "core", "notOwned"].indexOf(b)).map((f) => `\`${f}\``).join("/")}-only changes`] = "§g.doc/field";
		for (const kind of kinds!.split("/")) assert.ok(`${kind}s` in cases, `the tool's doc-only kind ${kind} has a case here`);
		assert.deepEqual([...named].sort(), Object.keys(cases).sort(), "the guide names exactly the tool's doc-only cases");
		for (const [label, id] of Object.entries(cases)) assert.equal(docOnly(id).status, 0, `the tool takes --doc-only for ${label} (${id})`);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("spec: shipped task-reading argv lists contents, then delivers one passage in exact fragments, to parents and workers", () => {
	const guide = readFileSync(new URL("./spec-mode.md", import.meta.url), "utf8").trimEnd();
	const tocForm = guide.match(/`(toc) '<§id>' (--dir) (out\|in\|down\|up\|mentions)`/);
	const readForm = guide.match(/`(read) '<§id>' \[(--whole)\] \[(--no-frame)\]`/);
	const cursorFlag = guide.match(/`(--cursor) <next>` continues a page/)?.[1];
	assert.ok(tocForm && readForm && cursorFlag, "use the actual shipped guide's CLI forms, not a second instruction source");
	const [, toc, dirFlag, dirs] = tocForm;
	const [, read, , noFrameFlag] = readForm;
	const dir = tmp();
	try {
		mkdirSync(join(dir, ".sova/spec/claims/guide"), { recursive: true });
		const root = "§guide/task";
		const rule = "§guide.task/rule";
		const prose = `## ${rule} — The rule\n\n${"Exact 🙂 prose; ".repeat(300)}\n`;
		writeFileSync(join(dir, ".sova/spec/claims/guide/task.md"), `# ${root} — Exact task\n\nThe task needs its rule.\n\n${prose}`);
		writeFileSync(join(dir, ".sova/spec/manifest.json"), JSON.stringify({ formatVersion: 1, claims: { [root]: { kind: "surface", requires: [rule], code: [] }, [rule]: { kind: "behavior", requires: [], code: [] } } }));
		const cli = fileURLToPath(new URL("../spec/core/sova-spec.mjs", import.meta.url));
		const run = (...args: string[]) => {
			const r = spawnSync(process.execPath, [cli, ...args, "--root", dir, "--json"], { encoding: "utf8" });
			assert.equal(r.stderr, "", "no unbounded stderr side channel");
			const page = JSON.parse(r.stdout);
			assert.equal(r.status, page.exit);
			return page;
		};
		for (const d of dirs!.split("|")) assert.notEqual(run(toc!, root, dirFlag!, d).exit, 2, `--dir ${d} is a direction toc takes`);
		const contents = run(toc!, root, dirFlag!, "out");
		assert.deepEqual(contents.lines.map((line: { id: string; group: string }) => [line.id, line.group]), [[rule, "requires"]], "the requires line is listed, not delivered");
		assert.ok(contents.lines[0].what && contents.lines[0].bytes > 0, "each line says what it is and what reading it costs");
		assert.deepEqual(contents.footer.delivered, [], "contents only: no passage");
		let cursor: string | null = null;
		let joined = "";
		let end = 0;
		let total = -1;
		let pages = 0;
		do {
			// The first read brings the frame; every later one adds --no-frame, as the guide says.
			const page = run(read!, rule, ...(pages ? [noFrameFlag!] : []), "--budget", "1024", ...(cursor ? [cursorFlag!, cursor] : []));
			assert.ok([0, 1].includes(page.exit), JSON.stringify(page));
			assert.ok(page.items.length, "a continued page must advance");
			for (const item of page.items) {
				assert.equal(item.id, rule, "one passage: nothing it requires or mentions");
				assert.equal(item.fragment.start, end);
				end = item.fragment.end;
				joined += item.text;
				assert.equal(end, Buffer.byteLength(joined));
				assert.ok(total < 0 || item.fragment.total === total, "every fragment names the same total");
				total = item.fragment.total;
			}
			cursor = page.next;
			assert.equal(page.status, cursor ? "more" : "done");
			assert.ok(++pages < 100, "navigation cannot empty-loop");
		} while (cursor);
		assert.ok(pages > 1, "this fixture discriminates fragment navigation");
		assert.equal(end, total, "finished at end == total");
		const scope = spawnSync(process.execPath, [cli, "scope", rule, "--root", dir, "--json"], { encoding: "utf8" });
		assert.equal(scope.status, 0, scope.stderr);
		assert.equal(joined, JSON.parse(scope.stdout).passages.find((p: { id: string }) => p.id === rule).text, "the guide's continuation argv recovers the exact passage");
		// A main chat's block names the spec tool's reads where the guide spells the shell forms (SPEC_INSTRUCTIONS_FOLD).
		assert.equal(composePrompt(withMinor(defaults(), "spec", true), ALL_OK), `${SPEC_INSTRUCTIONS_FOLD}\n\n${SPEC_AGREED_PARAGRAPH}\n\n${TEAM_START_MAIN}\n\n${WORKER_CARD_PARAGRAPH}`);
		assert.equal(composeWorkerPrompt({ minorModes: ["spec"] }), `${guide}\n\n${SPEC_WORKER_NOTE}`, "workers inherit the same reading guide");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("spec: shipped missing-spec guidance distinguishes refusal causes and preserves orphaned claims", () => {
	const guide = readFileSync(new URL("../spec/WRITING.md", import.meta.url), "utf8"); // the writing procedure carries it
	const cause = guide.match(/`cause: (manifest-not-found)` means no spec: start a draft/);
	assert.ok(cause, "the guide names the actual bounded missing-spec cause");
	const dir = tmp();
	try {
		const core = fileURLToPath(new URL("../spec/core/", import.meta.url));
		const run = (tool: string, ...args: string[]) => {
			const r = spawnSync(process.execPath, [join(core, tool), ...args, "--root", dir, "--json"], { encoding: "utf8" });
			return { ...r, out: JSON.parse(r.stdout) };
		};
		assert.ok(!existsSync(join(dir, ".git")), "bootstrap works without Git");
		const packet = run("sova-spec.mjs", "packet", "§guide/task");
		assert.equal(packet.status, 2);
		assert.equal(packet.out.code, "graph-untrusted");
		assert.equal(packet.out.cause, cause[1], "the shipped guide's missing-spec cause is visible");
		const draft = run("sova-spec-draft.mjs", "new", "bootstrap");
		assert.equal(draft.status, 0, draft.stderr);
		assert.ok(!existsSync(join(dir, ".sova/spec/drafts")), "a preview does not create a draft");
		mkdirSync(join(dir, ".sova/spec/claims/guide"), { recursive: true });
		const path = join(dir, ".sova/spec/claims/guide/task.md");
		const orphan = "# §guide/task — Preserve orphaned prose\n";
		writeFileSync(path, orphan);
		const orphanPacket = run("sova-spec.mjs", "packet", "§guide/task");
		assert.equal(orphanPacket.out.cause, cause[1]);
		const refused = run("sova-spec-draft.mjs", "new", "bootstrap");
		assert.equal(refused.status, 2);
		assert.ok(JSON.stringify(refused.out).includes("orphaned-spec"), "missing manifest never authorizes destructive orphan bootstrap");
		assert.equal(readFileSync(path, "utf8"), orphan);
		assert.ok(!existsSync(join(dir, ".sova/spec/drafts")));
		writeFileSync(join(dir, ".sova/spec/manifest.json"), "{ malformed");
		const malformed = run("sova-spec.mjs", "packet", "§guide/task");
		assert.equal(malformed.status, 2);
		assert.equal(malformed.out.code, "graph-untrusted");
		assert.equal(malformed.out.cause, undefined, "a malformed existing spec must not look missing");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("mode helpers", () => {
	assert.ok(isMode("normal"));
	assert.ok(isMode("delegate"));
	assert.ok(!isMode("build"));
	assert.deepEqual(MODES, ["normal", "delegate", "create"]);
	assert.deepEqual(Object.keys(MODE_DESCRIPTIONS), [...MODES], "one description per canonical mode, nothing else");
	assert.equal(toggleMode("normal"), "delegate");
	assert.equal(toggleMode("delegate"), "normal");
	assert.equal(toggleMode("create"), "normal", "the terminal has no Create to cycle to");
	assert.equal(parseShortcut(DEFAULT_MODE_SHORTCUT), "alt+m");
	assert.equal(parseShortcut("ctrl+shift+p"), "ctrl+shift+p");
	assert.equal(parseShortcut("shift+tab"), "shift+tab");
	assert.equal(parseShortcut("f5"), undefined); // no modifier
	assert.equal(parseShortcut("ctrl+tab"), "ctrl+tab"); // expressible, needs terminal support
	assert.equal(parseShortcut("not-a-key"), undefined);
	assert.equal(parseShortcut(42), undefined);
});

test("parseMode reads the mode names, nothing else", () => {
	assert.equal(parseMode("normal"), "normal");
	assert.equal(parseMode("delegate"), "delegate");
	for (const bad of ["Delegate", "heavy", "", " delegate", "toString", "__proto__", "constructor", undefined, null, 1, {}, ["delegate"]]) {
		assert.equal(parseMode(bad), undefined, `rejected: ${JSON.stringify(bad)}`);
	}
});

test("delegate prompt names every profile's exact worker and leaves no placeholders", () => {
	const prompt = buildDelegatePrompt(ALL_OK);
	assert.doesNotMatch(prompt, /\{[A-Z_]+\}/);
	assert.match(prompt, /^# Mode: delegate/);
	assert.match(prompt, /- Planning & specs \(.*\) → backend "claude-code", model "claude-fable-5-2", effort "medium"; fallback backend "claude-code", model "claude-opus-5-6", effort "high"\./);
	assert.match(prompt, /- Investigation \(.*\) → backend "claude-code", model "claude-opus-5-6", effort "low"; no fallback\./, "a profile with no fallback says only that: the retry rule asks the user");
	assert.match(prompt, /- Routine implementation \(.*\) → backend "claude-code", model "claude-opus-5-6", effort "low"; no fallback\./);
	assert.match(prompt, /- Complex implementation \(.*\) → backend "claude-code", model "claude-opus-5-6", effort "medium"; no fallback\./);
	assert.ok(prompt.indexOf("Planning & specs") < prompt.indexOf("- Investigation") && prompt.indexOf("- Investigation") < prompt.indexOf("- Routine") && prompt.indexOf("- Routine") < prompt.indexOf("- Complex"), "canonical order");
	// Mandatory verification, the only voice, no invented permission modes.
	assert.match(prompt, /only voice to the user/);
	assert.match(prompt, /read the diffs, run the project's tests or type checks/);
	assert.match(prompt, /never how hard you check/);
	assert.doesNotMatch(prompt, /permissionMode|plan mode|--permission/i);
	assert.match(prompt, /usual permissions, so that rule is prompt-level/);
	// Routing rules the approved design fixed.
	assert.match(prompt, /investigation that feeds a design or plan is Planning & specs, not Investigation/);
	assert.match(prompt, /unsure between Routine and Complex, choose Complex/);
	assert.match(prompt, /never substitute one of your own/);
	assert.match(prompt, /When the user names a backend, model or effort for a task, that choice wins over the profile/);
	// The one exception to never choosing: a model the user named that their settings refuse is looked up again in their words.
	assert.match(prompt, /the user's model settings still apply at spawn: when they refuse a model the user named, search agent_models again with the user's own words \(it lists only allowed models\): exactly one allowed match, start on it and tell the user which copy you used; several or none, ask the user, listing only allowed models\./);
	assert.doesNotMatch(prompt, /not rerouted/, "the old rule is gone, so the two never disagree");
	// Off keeps the same exception (it is about the user's own choice, not a profile).
	assert.match(buildDelegatePrompt([]), /that choice wins; the user's model settings still apply at spawn: when they refuse a model the user named, search agent_models again/);
});

test("delegate prompt: every team member is named with a kind under a routing profile; under Off the kind is optional", () => {
	const routed = buildDelegatePrompt(ALL_OK);
	// How Sova runs each kind is team_ops create's rules (its guide op), said there.
	assert.match(routed, /Name a kind for every team member \(planning, investigation, routine or complex\), picked by these same rules; name a member model only when the user gave one\./);
	assert.doesNotMatch(routed, /kind[^.]*is optional here/);
	const off = buildDelegatePrompt([]);
	assert.match(off, /A team member's kind \(kind: planning, investigation, routine or complex\) is optional here: no profile routes it/);
	assert.doesNotMatch(off, /Name a kind for every team member/, "Off never says a kind is required");
	// With no helper profile, helpers run on the chat's own model unless there is a reason to name another.
	assert.match(off, /no subagent profile routes them, so start each worker on this chat's own backend and model: leave both out, and choose only its effort, fitted to the work\. Name another model only when the user asks for one or the work needs what this one lacks, such as reading images \(agent_models lists what you may use\):/);
	assert.match(off, /no profile routes it, and a member with no model runs on yours\. /);
	assert.doesNotMatch(off, /choose each worker's|choosing a fitting worker|the model you chose/, "never told to pick one for every worker");
});

test("delegate prompt discloses a fallback and asks when a profile has no worker", () => {
	const fallback = buildDelegatePrompt(PLAN_FALLBACK);
	assert.match(fallback, /- Planning & specs .* → backend "claude-code", model "claude-opus-5-6", effort "high"\. This is the configured FALLBACK: the primary \(backend "claude-code", model "claude-fable-5-2", effort "medium"\) is unavailable — claude-fable-5-2 does not support effort "medium" \(supports: low\)\. Tell the user/);
	assert.match(fallback, /do not retry the primary unless asked/);

	const none = routeAll(delegateDefaults(), { "claude-code": { models: [fableLowOnly, { id: "claude-opus-5-6", efforts: ["xhigh"] }, { id: "claude-sonnet-5-5", efforts: ["low", "medium", "high"] }] } }, () => null);
	const prompt = buildDelegatePrompt(none);
	assert.match(prompt, /- Routine implementation .* → NO AVAILABLE WORKER \(claude-opus-5-6 does not support effort "low" \(supports: xhigh\); no fallback is set\)\. Before delegating this kind of work, tell the user and ask which model to use; do not choose one yourself\./);
	assert.match(prompt, /- Planning & specs .* → NO AVAILABLE WORKER \(claude-fable-5-2 does not support effort "medium" \(supports: low\); claude-opus-5-6 does not support effort "high" \(supports: xhigh\)\)/);
	assert.doesNotMatch(prompt, /model "claude-sonnet-5-5"/, "an offered but unconfigured model is never named");
	// The CLI's list of the moment omitting every configured alias: nothing is refused, every profile stays on its primary.
	const unlisted = buildDelegatePrompt(routeAll(delegateDefaults(), { "claude-code": offering("claude-sonnet-5-5") }, () => null));
	assert.doesNotMatch(unlisted, /NO AVAILABLE WORKER|FALLBACK/);
	assert.match(unlisted, /- Planning & specs .* → backend "claude-code", model "claude-fable-5-2", effort "medium"; fallback backend "claude-code", model "claude-opus-5-6", effort "high"\./);
});

test("a configured fallback that can't run is never offered for the retry", () => {
	// Fable offered, opus not: planning runs on its primary, and its fallback is known dead.
	const deadFallback = routeAll(delegateDefaults(), { "claude-code": { models: [{ id: "claude-fable-5-2" }, { id: "claude-opus-5-6", efforts: ["low"] }] } }, () => null);
	const prompt = buildDelegatePrompt(deadFallback);
	const planning = prompt.split("\n").find((line) => line.startsWith("- Planning & specs"))!;
	assert.match(planning, /→ backend "claude-code", model "claude-fable-5-2", effort "medium"; its configured fallback \(backend "claude-code", model "claude-opus-5-6", effort "high"\) can't run — claude-opus-5-6 does not support effort "high" \(supports: low\) — so if the primary fails, ask the user\./);
	assert.doesNotMatch(planning, /; fallback backend/);
	// A fallback the list omits is still offered: a shape-valid Claude id is never absent.
	const unlistedFallback = buildDelegatePrompt(routeAll(delegateDefaults(), { "claude-code": offering("claude-fable-5-2") }, () => null));
	assert.match(unlistedFallback, /- Planning & specs .*; fallback backend "claude-code", model "claude-opus-5-6", effort "high"\./);
	// A fallback the user's model settings turned off reads as none: never named, never its reason.
	const denied = buildDelegatePrompt(routeAll(delegateDefaults(), { "claude-code": offering("claude-fable-5-2", "claude-opus-5-6") }, (c) => (c.model === "claude-opus-5-6" ? "claude-opus-5-6 is disabled as a subagent model by user settings." : null)));
	assert.match(denied.split("\n").find((line) => line.startsWith("- Planning & specs"))!, /→ backend "claude-code", model "claude-fable-5-2", effort "medium"; no fallback\.$/);
	assert.doesNotMatch(denied, /claude-opus-5-6|by user settings/);
	// An unverified fallback (discovery failed) is still offered: failure to discover is not absence.
	const unverified = buildDelegatePrompt(routeAll(delegateDefaults(), { "claude-code": { error: "timeout" } }, () => null));
	assert.match(unverified, /- Planning & specs .*; fallback backend "claude-code", model "claude-opus-5-6", effort "high"\./);
	assert.match(prompt, /retry once with that profile's fallback only if one is listed above as its fallback/);
});

const WRITER: SpecSettings = {
	version: 1,
	writer: { primary: { backend: "claude-code", model: "claude-opus-5-6", effort: "medium" }, fallback: { backend: "pi", model: "zai/glm-5.3", effort: "high" } },
};
const piOffering = (...ids: string[]): Discovery => ({ models: ids.map((id) => ({ id, efforts: ["off", "low", "medium", "high"] })) });

test("the agreed list's paragraph: once, right after the spec block, in the prompt and in a mid-chat note; never with spec off, for a worker, or where the chat's tools run on another machine", () => {
	const words = SPEC_AGREED_PARAGRAPH.split(/\s+/).length;
	assert.ok(words <= 180, `short enough to ride every turn: raise a cap before dropping a word that carries a rule (${words} words)`);
	const wordsOff = SPEC_AGREED_PARAGRAPH_OFF.split(/\s+/).length;
	assert.ok(wordsOff <= 180, `the off paragraph rides every turn too: raise a cap before dropping a word that carries a rule (${wordsOff} words)`);
	assert.match(SPEC_AGREED_PARAGRAPH, /`\$core\/\.\.\/AGREED\.md`/);
	for (const [what, text] of [["on", SPEC_AGREED_PARAGRAPH], ["off", SPEC_AGREED_PARAGRAPH_OFF]] as const)
		assert.match(text, /^Before code for a behavior change, or before checking or finishing work that has an agreed list, read `\$core\/\.\.\/AGREED\.md`/, `${what}: the read instruction covers checking or finishing work with a list`);
	assert.match(SPEC_AGREED_PARAGRAPH, /A small change is one line\./);
	assert.match(SPEC_AGREED_PARAGRAPH_OFF, /A small change is one line\./, "the off paragraph keeps the agreed-list steps including the small-change line");
	assert.doesNotMatch(SPEC_AGREED_PARAGRAPH_OFF, /With End review on|have it checked by reviewers/);
	assert.match(SPEC_AGREED_PARAGRAPH_OFF, /End review is off: do not run an end check or show a differences card; compare affected promises with the code through `spec_review` instead\./);
	for (const [what, text] of [["on", SPEC_AGREED_PARAGRAPH], ["off", SPEC_AGREED_PARAGRAPH_OFF]] as const) {
		assert.match(text, /never build a workaround and call it met\./, `${what}: both the workaround and calling it met are ruled out`);
		assert.match(text, /A draft begun without a list finishes as it began: no list or check; behavior-unchanging work needs neither\./, `${what}: a draft begun without a list gets no list or check`);
	}
	assert.match(SPEC_AGREED_PARAGRAPH, /before calling the work done have it checked by reviewers who built none of it, one for a small change too, never yourself, and show the user each difference\./);
	assert.match(SPEC_AGREED_PARAGRAPH, /After the check, fix simple differences, have those reviewed again, and say what changed back\./);
	assert.doesNotMatch(SPEC_AGREED_PARAGRAPH, /Fix simple differences before the card/);
	const count = (text: string | undefined) => (text ?? "").split(SPEC_AGREED_PARAGRAPH).length - 1;
	const spec = buildMinorPrompt("spec");
	const none = { head: [] as MinorMode[], guides: [] as MinorMode[] };
	for (const mode of ["normal", "delegate", "create"] as const) {
		for (const others of [[], ["align", "vis"]] as MinorMode[][]) {
			const off = { mode, strict: false, minorModes: others };
			const on = { mode, strict: false, minorModes: [...others, "spec"] as MinorMode[] };
			const label = `${mode}+${others.join(",")}`;
			const compose = (agreedList: boolean) => composePrompt(on, ALL_OK, null, on.minorModes, undefined, [], agreedList)!;
			assert.equal(count(composePrompt(off, ALL_OK)), 0, `${label}, spec off`);
			assert.ok(compose(true).includes(`${spec}\n\n${SPEC_AGREED_PARAGRAPH}`), `${label}: right after the spec block`);
			assert.equal(count(compose(true)), 1, label);
			assert.equal(compose(false), compose(true).replace(`\n\n${SPEC_AGREED_PARAGRAPH}`, ""), `${label}, tools on another machine: the same prompt without it`);
			assert.equal(count(composeWorkerPrompt(on)), 0, `${label}, a worker`);
		}
	}
	assert.equal(count(buildModeNote([], ["spec"], none)!.text), 1, "turned on mid-chat");
	assert.equal(count(buildModeNote([], ["spec"], none, null, false, undefined, false)!.text), 0, "turned on mid-chat, tools on another machine");
	assert.equal(count(buildModeNote([], ["spec"], none, null, true)!.text), 0, "a worker's note");
	assert.equal(count(buildModeNote([], ["vis"], none)!.text), 0);
});

test("spec writer: a paragraph after the spec block only while spec is on and a writer is set", () => {
	const spec = `${buildMinorPrompt("spec")}\n\n${SPEC_AGREED_PARAGRAPH}`;
	const writer = routeWriter(WRITER, { "claude-code": offering("claude-opus-5-6"), pi: piOffering("zai/glm-5.3") }, () => null)!;
	const paragraph = buildSpecWriterPrompt(writer);
	const specOn = withMinor(defaults(), "spec", true);
	// On: spec block verbatim, then the paragraph — spec-mode.md itself is untouched.
	assert.equal(composePrompt(specOn, ALL_OK, writer), foldToolNames(`${spec}\n\n${paragraph}\n\n${TEAM_START_MAIN}\n\n${WORKER_CARD_PARAGRAPH}`));
	assert.equal(buildMinorPrompt("spec", undefined, true), readFileSync(join(dirname(fileURLToPath(import.meta.url)), "spec-mode.md"), "utf8").trimEnd());
	// Under delegate, with align: the paragraph rides with the spec block, after everything else.
	assert.equal(
		composePrompt({ ...defaults(), mode: "delegate", minorModes: ["align", "spec"] }, ALL_OK, writer),
		foldToolNames(`${buildDelegatePrompt(ALL_OK)}\n\n${DELEGATE_ALIGN_BRIDGE}\n\n${buildMinorPrompt("align")}\n\n${spec}\n\n${paragraph}`),
	);
	// Off: a writer set but spec off contributes nothing, in either major mode.
	assert.equal(composePrompt(defaults(), ALL_OK, writer), `${TEAM_START_MAIN}\n\n${WORKER_CARD_PARAGRAPH}`);
	assert.equal(composePrompt(withMinor(defaults(), "align", true), ALL_OK, writer), `${buildMinorPrompt("align")}\n\n${TEAM_START_MAIN}\n\n${WORKER_CARD_PARAGRAPH}`);
	assert.equal(composePrompt({ ...defaults(), mode: "delegate" }, ALL_OK, writer), foldToolNames(`${buildDelegatePrompt(ALL_OK)}\n\n${WORKER_CARD_PARAGRAPH}`));
	// No writer (null): today's behaviour — the session writes the spec itself.
	assert.equal(routeWriter(specDefaults(), {}, () => null), null);
	assert.equal(composePrompt(specOn, ALL_OK, null), `${spec}\n\n${TEAM_START_MAIN}\n\n${WORKER_CARD_PARAGRAPH}`);
	assert.equal(composePrompt(specOn, ALL_OK), `${spec}\n\n${TEAM_START_MAIN}\n\n${WORKER_CARD_PARAGRAPH}`);
	for (const block of [composePrompt(specOn, ALL_OK), composePrompt(defaults(), ALL_OK, writer) ?? ""]) assert.doesNotMatch(block ?? "", /Spec writer/);
});

test("spec writer: the paragraph names the exact worker, the drafts-only rule, and the retry", () => {
	const onPrimary = buildSpecWriterPrompt(routeWriter(WRITER, { "claude-code": offering("claude-opus-5-6"), pi: piOffering("zai/glm-5.3") }, () => null)!);
	assert.match(onPrimary, /^Spec writer: draft claims and evidence records are written by one worker, spawned with agent_spawn on exactly this backend, model and effort → backend "claude-code", model "claude-opus-5-6", effort "medium"; fallback backend "pi", model "zai\/glm-5\.3", effort "high"\. /);
	assert.match(onPrimary, /Give it the relevant spec passages quoted literally, the files the task changed, and the verification you did\./);
	assert.match(onPrimary, /Pass new tradeoffs from discussion, align or delegation: project-safe choice and reason apart from recommendation and rationale, each with its known source, never chat quotes\./);
	assert.match(onPrimary, /It writes only under `\.sova\/spec\/drafts\/`, never current `claims\/` or `manifest\.json`; you check its draft, run the checks and the census, and record a note per promise; the landing makes it official\./);
	assert.match(onPrimary, /retry once with the fallback only if one is listed above, and say so; otherwise ask the user which model to use — never substitute one of your own\.$/);
	assert.equal(onPrimary.match(/\n/g), null, "one paragraph");
	// No fallback configured: a failed primary means asking.
	const alone = buildSpecWriterPrompt(routeWriter({ version: 1, writer: { primary: WRITER.writer!.primary, fallback: null } }, { "claude-code": offering("claude-opus-5-6") }, () => null)!);
	assert.match(alone, /effort "medium"; no fallback — if it fails, ask the user\./);
	// Primary unavailable: the fallback, disclosed, and the retry rule is not repeated.
	const fallback = buildSpecWriterPrompt(routeWriter(WRITER, { "claude-code": { models: [{ id: "claude-opus-5-6", efforts: ["low"] }] }, pi: piOffering("zai/glm-5.3") }, () => null)!);
	assert.match(fallback, /→ backend "pi", model "zai\/glm-5\.3", effort "high"\. This is the configured FALLBACK: the primary \(backend "claude-code", model "claude-opus-5-6", effort "medium"\) is unavailable — claude-opus-5-6 does not support effort "medium" \(supports: low\)\. Tell the user the first time you use it; do not retry the primary unless asked\./);
	assert.doesNotMatch(fallback, /retry once/);
	// Neither can run (policy and discovery): rendered as Delegate renders a profile with no worker.
	const none = buildSpecWriterPrompt(
		routeWriter(WRITER, { "claude-code": offering("claude-opus-5-6"), pi: piOffering("zai/glm-5.3") }, (c) => (c.backend === "claude-code" ? "Backend claude-code is disabled for subagents by user settings." : "zai/glm-5.3 is off for subagents.")) as NonNullable<ReturnType<typeof routeWriter>>,
	);
	assert.match(none, /→ NO AVAILABLE WORKER \(the primary is turned off in the user's model settings; no fallback is set\)\. Before handing off spec writing, tell the user and ask which model to use; do not choose one yourself\./);
	assert.doesNotMatch(none, /claude-opus-5-6|zai\/glm-5\.3|by user settings|off for subagents/, "neither turned-off model is named");
	assert.doesNotMatch(none, /retry once/);
	assert.doesNotMatch(none, /\{[A-Z_]+\}/);
});

/**
 * A model the user's settings turned off is never named to the agent, over every edge: the primary, the fallback, or
 * both turned off, in a Delegate profile's line and in the spec writer's paragraph. What the user reads (routeNotice,
 * slotNotice) keeps every name. Reasons that are not the settings' (absent, effort) keep theirs (the tests above).
 */
test("turned-off models: denied primary / fallback / both × Delegate profile and spec writer — the agent never reads the name, the user's notice (off the primary) does", () => {
	const ALPHA = { backend: "pi" as const, model: "prov/alpha-7", effort: "high" as const };
	const BETA = { backend: "pi" as const, model: "prov/beta-9", effort: "high" as const };
	const settings = delegateDefaults();
	settings.profiles.planning = { primary: ALPHA, fallback: BETA };
	const discovery = { "claude-code": offering("claude-fable-5-2", "claude-opus-5-6"), pi: piOffering(ALPHA.model, BETA.model) };
	const userWords = (model: string) => `${model} is disabled everywhere by user settings. Choose another model; agent_models lists the allowed ones.`;
	const edges: { off: string[]; line: RegExp; writer: RegExp }[] = [
		{
			off: [ALPHA.model],
			line: /→ backend "pi", model "prov\/beta-9", effort "high"\. This is the configured FALLBACK: the primary is turned off in the user's model settings\. Tell the user the first time you use it; do not retry the primary unless asked\.$/,
			writer: /→ backend "pi", model "prov\/beta-9", effort "high"\. This is the configured FALLBACK: the primary is turned off in the user's model settings\./,
		},
		{
			off: [BETA.model],
			line: /→ backend "pi", model "prov\/alpha-7", effort "high"; no fallback\.$/,
			writer: /→ backend "pi", model "prov\/alpha-7", effort "high"; no fallback — if it fails, ask the user\./,
		},
		{
			off: [ALPHA.model, BETA.model],
			line: /→ NO AVAILABLE WORKER \(the primary is turned off in the user's model settings; no fallback is set\)\. Before delegating this kind of work, tell the user and ask which model to use; do not choose one yourself\.$/,
			writer: /→ NO AVAILABLE WORKER \(the primary is turned off in the user's model settings; no fallback is set\)\. Before handing off spec writing, tell the user and ask/,
		},
	];
	for (const edge of edges) {
		const denial = (c: { model: string }) => (edge.off.includes(c.model) ? userWords(c.model) : null);
		const routes = routeAll(settings, discovery, denial);
		const delegate = composePrompt({ ...defaults(), mode: "delegate" }, routes)!;
		const planning = delegate.split("\n").find((line) => line.startsWith("- Planning & specs"))!;
		assert.match(planning, edge.line, `${edge.off}: ${planning}`);
		const writer = buildSpecWriterPrompt(routeWriter({ version: 1, writer: { primary: ALPHA, fallback: BETA } }, discovery, denial)!);
		assert.match(writer, edge.writer, `${edge.off}: ${writer}`);
		for (const text of [delegate, writer]) {
			for (const model of edge.off) assert.ok(!text.includes(model), `${edge.off}: the agent reads ${model}`);
			assert.doesNotMatch(text, /by user settings|Choose another model|lists the allowed/, "the policy's sentence never reaches the instructions");
		}
		// The user's notice, given when the slot leaves its primary, names every turned-off model with the settings' own
		// reason; a turned-off fallback alone (the primary runs) gets none: Settings → Profiles warns under its row.
		const notice = routeNotice(routes.find((r) => r.profile === "planning")!);
		const writerNotice = slotNotice("Spec writer", routeWriter({ version: 1, writer: { primary: ALPHA, fallback: BETA } }, discovery, denial)!, "the agent");
		if (!edge.off.includes(ALPHA.model)) {
			assert.equal(notice, undefined, `${edge.off}`);
			assert.equal(writerNotice, undefined, `${edge.off}`);
			continue;
		}
		for (const text of [notice ?? "", writerNotice ?? ""]) for (const model of edge.off) assert.ok(text.includes(userWords(model)), `${edge.off}: the user's notice names ${model}: ${text}`);
	}
});

test("status label: a spec writer off its primary is shown while spec is on", () => {
	const fallback = routeWriter(WRITER, { "claude-code": { models: [{ id: "claude-opus-5-6", efforts: ["low"] }] }, pi: piOffering("zai/glm-5.3") }, () => null);
	const none = routeWriter(WRITER, {}, () => "denied");
	const ok = routeWriter(WRITER, {}, () => null);
	assert.deepEqual(statusLabel("normal", ALL_OK, false, ["spec"], fallback), { text: "normal · spec · writer:fallback", tone: "warning" });
	assert.deepEqual(statusLabel("normal", ALL_OK, false, ["spec"], none), { text: "normal · spec · writer:ask", tone: "warning" });
	assert.deepEqual(statusLabel("normal", ALL_OK, false, ["spec"], ok), { text: "normal · spec", tone: "accent" });
	assert.deepEqual(statusLabel("normal", ALL_OK, false, [], fallback), { text: "normal", tone: "dim" }, "spec off: the writer never shows");
});

test("DEFAULT_ROUTES: every default profile on its primary, unverified until probed", () => {
	assert.deepEqual(DEFAULT_ROUTES.map((r) => [r.profile, r.via, r.primary.availability]), [
		["planning", "primary", "unverified"],
		["investigation", "primary", "unverified"],
		["routine", "primary", "unverified"],
		["complex", "primary", "unverified"],
	]);
});

test("status labels", () => {
	const settings: DelegateSettings = delegateDefaults();
	const askRoutine = routeAll(
		{ ...settings, profiles: { ...settings.profiles, routine: { primary: { backend: "claude-code", model: "claude-opus-5-6", effort: "max" }, fallback: null } } },
		{ "claude-code": { models: [{ id: "claude-fable-5-2", efforts: ["low", "medium", "high"] }, { id: "claude-opus-5-6", efforts: ["low", "medium", "high"] }] } },
		() => null,
	);
	assert.deepEqual(statusLabel("normal", ALL_OK, false, []), { text: "normal", tone: "dim" });
	assert.deepEqual(statusLabel("normal", PLAN_FALLBACK, false, []), { text: "normal", tone: "dim" }, "routing never shows outside delegate");
	assert.deepEqual(statusLabel("delegate", ALL_OK, false, []), { text: "delegate", tone: "accent" });
	assert.deepEqual(statusLabel("delegate", DEFAULT_ROUTES, false, []), { text: "delegate", tone: "accent" }, "unverified is not degraded");
	assert.deepEqual(statusLabel("delegate", PLAN_FALLBACK, false, []), { text: "delegate · fallback:plan", tone: "warning" });
	assert.deepEqual(statusLabel("delegate", askRoutine, false, []), { text: "delegate · ask:routine", tone: "warning" });
	assert.deepEqual(statusLabel("delegate", ALL_OK, true, []), { text: "delegate · strict", tone: "accent" });
	assert.deepEqual(statusLabel("normal", ALL_OK, true, ["align"]), { text: "normal · align", tone: "accent" });
	assert.deepEqual(statusLabel("delegate", ALL_OK, true, ["align"]), { text: "delegate · strict · align", tone: "accent" });
	assert.deepEqual(statusLabel("delegate", PLAN_FALLBACK, true, ["align"]), { text: "delegate · fallback:plan · strict · align", tone: "warning" });
});

// ── Per-session active state ─────────────────────────────────────────────────

test("activeOf snapshots only the session-scoped triple, copying minorModes", () => {
	const state: ModeState = {
		version: 1,
		mode: "delegate",
		strict: true,
		shortcut: "alt+h",
		minorModes: ["align"],
		minorShortcuts: { align: "alt+l" },
		viewerShortcut: "alt+v",
	};
	const active = activeOf(state);
	assert.deepEqual(active, { version: 1, mode: "delegate", strict: true, minorModes: ["align"] });
	assert.notEqual(active.minorModes, state.minorModes, "minorModes is copied, never aliased");
	// A ModeActive is itself a valid input, so a restored snapshot can be re-snapshotted.
	assert.deepEqual(activeOf(active), active);
	assert.deepEqual(activeOf(defaults()), { version: 1, mode: "normal", strict: false, minorModes: [] });
});

test("normalizeActive round-trips a snapshot and rejects anything else without throwing", () => {
	const active: ModeActive = { version: 1, mode: "delegate", strict: true, minorModes: ["align"] };
	assert.deepEqual(normalizeActive(JSON.parse(JSON.stringify(active))), active);
	// Defaults for the optional halves of the triple.
	assert.deepEqual(normalizeActive({ version: 1, mode: "normal" }), { version: 1, mode: "normal", strict: false, minorModes: [] });
	assert.deepEqual(normalizeActive({ version: 1, mode: "normal", strict: "yes", minorModes: "align" }), {
		version: 1,
		mode: "normal",
		strict: false,
		minorModes: [],
	});
	assert.deepEqual(normalizeActive({ version: 1, mode: "normal", minorModes: ["align", "bogus", "align"] }), {
		version: 1,
		mode: "normal",
		strict: false,
		minorModes: ["align"],
	});
	for (const bad of [
		undefined,
		null,
		0,
		"delegate",
		[],
		{},
		{ mode: "normal" }, // missing version
		{ version: 2, mode: "normal" }, // a newer schema this build cannot read
		{ version: "1", mode: "normal" },
		{ version: 1 }, // missing mode
		{ version: 1, mode: "heavy" }, // unknown mode
	]) {
		assert.equal(normalizeActive(bad), undefined, `rejected: ${JSON.stringify(bad)}`);
	}
});

test("restoreActive takes the newest usable snapshot and skips everything else", () => {
	const older: ModeActive = { version: 1, mode: "normal", strict: false, minorModes: ["align"] };
	const newer: ModeActive = { version: 1, mode: "delegate", strict: true, minorModes: [] };
	assert.equal(restoreActive([]), undefined, "an empty branch has no snapshot");
	assert.equal(restoreActive(undefined as never), undefined, "a missing branch never throws");
	assert.equal(
		restoreActive([
			{ type: "custom", customType: "align-doc", data: { version: 1, doc: null } },
			{ type: "message" },
			{ type: "custom", customType: "mode", data: { mode: "delegate" } }, // legacy delta marker
			{ type: "custom", customType: "mode", data: { minor: "align", on: true } }, // legacy delta marker
		]),
		undefined,
		"legacy markers carry no session decision",
	);
	assert.deepEqual(
		restoreActive([
			{ type: "custom", customType: "mode", data: { minor: "align", on: true, active: older } },
			{ type: "custom", customType: "mode", data: { strict: true, active: newer } },
		]),
		newer,
		"the last entry with a snapshot wins",
	);
	assert.deepEqual(
		restoreActive([
			{ type: "custom", customType: "mode", data: { mode: "normal", active: older } },
			{ type: "custom", customType: "mode", data: { active: { version: 9, mode: "normal" } } }, // newer schema
			{ type: "custom", customType: "mode", data: { active: "delegate" } }, // malformed
			{ type: "custom", customType: "mode", data: null },
			{ type: "custom", customType: "mode" },
			{ type: "custom", customType: "mode", data: [{ active: newer }] }, // array payload
			{ type: "mode", data: { active: newer } }, // not a custom entry
			{ type: "custom", customType: "mode-state", data: { active: newer } }, // another extension's type
		]),
		older,
		"unreadable newer entries fall through to the newest one this build understands",
	);
	// The snapshot is normalized on the way out, so a hand-edited transcript cannot poison the session.
	assert.deepEqual(restoreActive([{ type: "custom", customType: "mode", data: { active: { version: 1, mode: "normal", minorModes: ["bogus"] } } }]), {
		version: 1,
		mode: "normal",
		strict: false,
		minorModes: [],
	});
});

test("composePrompt takes a ModeActive, so the per-session state drives the turn", () => {
	const active: ModeActive = { version: 1, mode: "delegate", strict: true, minorModes: ["align"] };
	const block = composePrompt(active, ALL_OK);
	assert.ok(block !== undefined);
	assert.ok(block.indexOf("# Mode: delegate") < block.indexOf(DELEGATE_ALIGN_BRIDGE), "delegate block, then the align bridge");
	assert.match(block, /# Minor mode: align/);
	const normal: ModeActive = { version: 1, mode: "normal", strict: true, minorModes: [] };
	assert.equal(composePrompt(normal, ALL_OK), `${TEAM_START_MAIN}\n\n${WORKER_CARD_PARAGRAPH}`);
});

// ── Workers (§chat.mode-menu/workers) ────────────────────────────────────────

test("MINOR_SURFACES: memory alone is web-only, and only the server's hook for that session turns it on", () => {
	assert.deepEqual(Object.keys(MINOR_SURFACES).sort(), [...MINOR_MODES].sort());
	assert.deepEqual(WEB_ONLY_MINOR_MODES, ["memory"]);
	assert.equal(MINOR_WORKER.memory, false, "workers never get memory");
	assert.equal(MINOR_PROMPTLESS.memory, true, "its guide rides its view message, never the mode section");
	assert.deepEqual(Object.keys(MINOR_PROMPTLESS), [...MINOR_MODES], "every minor mode decides");
	assert.equal(webMinorRefusal("spec", undefined), undefined);
	assert.match(webMinorRefusal("memory", "s1") ?? "", /mode menu/);
	const g = globalThis as Record<symbol, unknown>;
	try {
		g[WEB_MINOR_HOOK] = (sid: string, minor: string) => sid === "s1" && minor === "memory";
		assert.equal(webMinorRefusal("memory", "s1"), undefined);
		assert.match(webMinorRefusal("memory", "s2") ?? "", /mode menu/);
		assert.match(webMinorRefusal("memory", undefined) ?? "", /mode menu/, "no session id, no permit");
		g[WEB_MINOR_HOOK] = () => {
			throw new Error("boom");
		};
		assert.match(webMinorRefusal("memory", "s1") ?? "", /mode menu/, "a failing hook permits nothing");
	} finally {
		delete g[WEB_MINOR_HOOK];
	}
});

test("MINOR_WORKER declares every minor mode, and nothing else: spec reaches workers, align and vis do not", () => {
	assert.deepEqual(Object.keys(MINOR_WORKER).sort(), [...MINOR_MODES].sort());
	for (const minor of MINOR_MODES) assert.equal(typeof MINOR_WORKER[minor], "boolean", minor);
	assert.equal(MINOR_WORKER.spec, true);
	assert.equal(MINOR_WORKER.align, false);
	assert.equal(MINOR_WORKER.vis, false);
	assert.deepEqual(workerMinorModes(["vis", "spec", "align"]), ["spec"], "registry order, worker-scope only");
	assert.deepEqual(workerMinorModes(["align"]), []);
});

test("composeWorkerPrompt: the spec block byte for byte, then the worker note; never delegate, align, the bridge or a writer", () => {
	const discovery: Record<string, Discovery> = {};
	const writer = routeWriter({ ...specDefaults(), writer: { primary: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "high" }, fallback: null } } as SpecSettings, discovery, () => null);
	const everything = { mode: "delegate" as const, strict: true, minorModes: ["align", "spec", "vis"] as MinorMode[] };
	// The parent's own block carries all of it: the worker's must carry none of it.
	const parent = composePrompt(everything, DEFAULT_ROUTES, writer)!;
	assert.ok(parent.includes("# Mode: delegate") && parent.includes("# Minor mode: align") && parent.includes("# Minor mode: vis") && parent.includes("Spec writer:"), "the parent block is the full one");
	const worker = composeWorkerPrompt(everything)!;
	assert.equal(worker, `${SPEC_INSTRUCTIONS}\n\n${SPEC_WORKER_NOTE}`);
	assert.ok(worker.startsWith(SPEC_INSTRUCTIONS), "starts with spec-mode.md exactly");
	for (const absent of ["# Mode: delegate", "# Minor mode: align", "# Minor mode: vis", DELEGATE_ALIGN_BRIDGE, "Spec writer:", ALIGN_INSTRUCTIONS.slice(0, 200), VIS_INSTRUCTIONS.slice(0, 200)])
		assert.ok(!worker.includes(absent), `worker prompt must not include ${absent.slice(0, 40)}`);
	assert.equal(composeWorkerPrompt({ minorModes: ["align"] }), undefined, "align alone reaches no worker");
	assert.equal(composeWorkerPrompt({ minorModes: ["vis"] }), undefined, "vis alone reaches no worker");
	assert.equal(composeWorkerPrompt({ minorModes: [] }), undefined);
});

test("reply shape: every main chat's mode section ends with it, exactly once, in every mode and mix of minor modes; no worker's ever has it", () => {
	// Its words: a summary first, then the report sized to the question; no fold, word or line count, or fold heading.
	assert.match(REPLY_SHAPE_INSTRUCTIONS, /^# Replies\n\nOpen every reply with a short, scannable summary: the answer, what changed, what needs the user, and any warnings or things you did not check\./);
	assert.match(REPLY_SHAPE_INSTRUCTIONS, /A quick question gets its answer in a line or two and nothing more: no details list, no where-you-looked line\./);
	assert.match(REPLY_SHAPE_INSTRUCTIONS, /For anything bigger, follow the summary with the full report: the findings with their evidence, as a list or table when there are several, and one closing line on where you looked\./);
	assert.match(REPLY_SHAPE_INSTRUCTIONS, /When another instruction sets a reply's shape, such as the sentence or two that names a new alignment, follow it instead\./);
	assert.doesNotMatch(REPLY_SHAPE_INSTRUCTIONS, /Working notes|\d+ words|lines at most|two parts|fold/);
	const count = (text: string | undefined) => (text ?? "").split(REPLY_SHAPE_INSTRUCTIONS).length - 1;
	const minorSets: MinorMode[][] = [[], ["align"], ["spec"], ["vis"], ["align", "spec", "vis"]];
	let seen = 0;
	for (const mode of ["normal", "delegate", "create"] as const) {
		for (const minorModes of minorSets) {
			const state = { mode, strict: false, minorModes };
			const blocks = composePrompt(state, ALL_OK);
			const main = withReplyShape(blocks);
			const label = `${mode}+${minorModes.join(",")}`;
			assert.equal(count(blocks), 0, `${label}: composePrompt is the mode blocks alone`);
			assert.equal(count(main), 1, `${label}: the main chat's section carries it once`);
			assert.ok(main.endsWith(`\n\n${REPLY_SHAPE_INSTRUCTIONS}`) || main === REPLY_SHAPE_INSTRUCTIONS, `${label}: last, after every mode block`);
			assert.equal(main, blocks === undefined ? REPLY_SHAPE_INSTRUCTIONS : `${blocks}\n\n${REPLY_SHAPE_INSTRUCTIONS}`, `${label}: every block unchanged before it`);
			assert.equal(count(composeWorkerPrompt(state)), 0, `${label}: a worker's modes never carry it`);
			seen++;
		}
	}
	assert.equal(seen, 15);
	assert.equal(withReplyShape(undefined), REPLY_SHAPE_INSTRUCTIONS, "Normal with no mode on: the section is the reply shape alone");
});

test("SPEC_WORKER_NOTE: the landing makes drafts official, the brief is the go-ahead, and updated foreign § go in the final report", () => {
	assert.match(SPEC_WORKER_NOTE, /parent session started you, and its branch's landing makes the drafts official/);
	assert.match(SPEC_WORKER_NOTE, /Commit only when your brief says to, and then only on its branch, never by landing on the default branch/);
	assert.doesNotMatch(SPEC_WORKER_NOTE, /[Pp]romote/, "a worker is never told to promote");
	assert.match(SPEC_WORKER_NOTE, /Your brief is your go-ahead/);
	// The note leans on the writing procedure's own wording; a rewrite there must revisit the note.
	const writing = readFileSync(new URL("../spec/WRITING.md", import.meta.url), "utf8");
	for (const phrase of ["--note", "Also updates", "draft", "land"]) assert.ok(writing.includes(phrase), phrase);
	// The procedure's Workers section carries the same duties, word for word, for a worker it reaches through the census.
	assert.ok(writing.includes(`\nIf you are a worker: ${SPEC_WORKER_NOTE.replace(/^You are a worker: /, "")}`), "WRITING.md's worker paragraph is the note");
	assert.ok(SPEC_WORKER_NOTE.endsWith("List each foreign § you updated in your final report."), "a worker lists, never asks");
	assert.ok(!SPEC_INSTRUCTIONS.includes(SPEC_WORKER_NOTE), "spec-mode.md itself stays the parent's text");
});

test("parseModeWorkerEvent keeps a v1 payload and drops everything else", () => {
	assert.deepEqual(parseModeWorkerEvent({ version: 1, minorModes: ["spec"], prompt: "x" }), { version: 1, minorModes: ["spec"], prompt: "x" });
	assert.deepEqual(parseModeWorkerEvent({ version: 1, minorModes: [] }), { version: 1, minorModes: [] });
	assert.deepEqual(parseModeWorkerEvent({ version: 1, minorModes: [], card: "short", coordinatorCard: "whole", plan: { id: "al_2", title: "Plan" } }), { version: 1, minorModes: [], card: "short", coordinatorCard: "whole", plan: { id: "al_2", title: "Plan" } });
	assert.deepEqual(parseModeWorkerEvent({ version: 1, minorModes: [], coordinatorCard: "whole" }), { version: 1, minorModes: [], coordinatorCard: "whole" });
	for (const bad of [null, "x", { version: 2, minorModes: [] }, { version: 1 }, { version: 1, minorModes: [1] }, { version: 1, minorModes: [""] }, { version: 1, minorModes: [], prompt: 3 }, { version: 1, minorModes: [], prompt: "  " }])
		assert.equal(parseModeWorkerEvent(bad), undefined, JSON.stringify(bad));
	assert.deepEqual(parseModeWorkerDiscoverEvent({ version: 1, named: ["al_2", "al_1", "al_2", "nope"] }), { version: 1, named: ["al_2", "al_1"] });
	assert.deepEqual(parseModeWorkerDiscoverEvent({ version: 1 }), { version: 1 });
	assert.equal(parseModeWorkerDiscoverEvent({ version: 2, named: ["al_1"] }), undefined);
});

test("composePrompt: minor blocks follow the head's set, the delegate bridge the active align", () => {
	const active = { mode: "normal" as const, strict: false, minorModes: ["vis"] as MinorMode[] };
	assert.equal(composePrompt(active, DEFAULT_ROUTES, null, ["spec"]), `${buildMinorPrompt("spec")}\n\n${SPEC_AGREED_PARAGRAPH}\n\n${TEAM_START_MAIN}\n\n${WORKER_CARD_PARAGRAPH}`, "the head's blocks, not the active ones");
	assert.equal(composePrompt(active, DEFAULT_ROUTES, null, []), `${TEAM_START_MAIN}\n\n${WORKER_CARD_PARAGRAPH}`);
	assert.equal(composePrompt(active, DEFAULT_ROUTES), `${buildMinorPrompt("vis")}\n\n${TEAM_START_MAIN}\n\n${WORKER_CARD_PARAGRAPH}`, "no head: the active set, as before");
	const delegate = { mode: "delegate" as const, strict: false, minorModes: ["align"] as MinorMode[] };
	const block = composePrompt(delegate, DEFAULT_ROUTES, null, [])!;
	assert.ok(block.endsWith(DELEGATE_ALIGN_BRIDGE), "align on (a tool-set change anyway): the bridge is in");
	assert.doesNotMatch(block, /# Minor mode: align/, "the align block itself is the head's business");
});

test("buildModeNote: whole guide on first turning on, a pointer after, a line for off", () => {
	const none = { head: [] as MinorMode[], guides: [] as MinorMode[] };
	assert.equal(buildModeNote(["vis"], ["vis"], none), undefined, "nothing changed");
	const on = buildModeNote([], ["vis"], none)!;
	assert.deepEqual(on.guides, ["vis"]);
	assert.equal(on.text, `Mode change: the user turned the vis minor mode on. Its instructions follow and apply from now on, as if they were part of your system prompt.\n\n${buildMinorPrompt("vis")}`);
	const back = buildModeNote([], ["vis"], { head: [], guides: ["vis"] })!;
	assert.deepEqual(back.guides, []);
	assert.match(back.text, /turned the vis minor mode back on\. Its instructions \(the "# Minor mode: vis" block given earlier in this conversation\) apply again/);
	const inHead = buildModeNote([], ["vis"], { head: ["vis"], guides: [] })!;
	assert.match(inHead.text, /block in your system prompt\) apply again/);
	const off = buildModeNote(["vis", "spec"], ["align"], { head: ["spec"], guides: ["vis"] })!;
	const parts = off.text.split("\n\nMode change: ");
	assert.equal(parts.length, 3, "one part per switched mode");
	assert.match(parts[0] ?? "", /^Mode change: the user turned the spec minor mode off\. Its instructions \(the "# Minor mode: spec" block in your system prompt\) no longer apply/);
	assert.match(parts[1] ?? "", /^the user turned the vis minor mode off\. .*given earlier in this conversation/);
	assert.ok(parts[2]?.startsWith("the user turned the align minor mode on") && parts[2].endsWith(buildMinorPrompt("align")), "offs first, then ons");
	const writer = routeWriter({ version: 1, writer: { primary: { backend: "claude-code", model: "claude-opus-5-6", effort: "medium" }, fallback: null } }, {}, () => null)!;
	assert.ok(buildModeNote([], ["spec"], none, writer)!.text.endsWith(foldToolNames(`${buildMinorPrompt("spec")}\n\n${SPEC_AGREED_PARAGRAPH}\n\n${buildSpecWriterPrompt(writer)}`)), "spec carries its writer paragraph, as in the prompt, naming the chat's folded tools");
	// A worker's note: the whole spec block, every tool name as it is.
	assert.ok(buildModeNote([], ["spec"], none, null, true)!.text.endsWith(`${buildMinorPrompt("spec", undefined, true)}\n\n${SPEC_WORKER_NOTE}`));
});

test("restoreHead: the newest recorded head, the newest note, and nothing across a compaction", () => {
	const pin = (minorModes: MinorMode[], head?: MinorMode[]) => ({ type: "custom", customType: "mode", data: { mode: "normal", active: { version: 1, mode: "normal", strict: false, minorModes }, ...(head ? { head } : {}) } });
	const note = (minorModes: MinorMode[], guides: MinorMode[]) => ({ type: "custom_message", customType: MODE_NOTE_TYPE, details: { v: 1, minorModes, guides } });
	assert.deepEqual(restoreHead([]), { head: undefined, told: undefined, guides: [] }, "never sent: the head follows the active set");
	assert.deepEqual(restoreHead([pin(["vis"])]), { head: undefined, told: undefined, guides: [] }, "a Sova pin carries no head");
	assert.deepEqual(restoreHead([pin(["vis"], [])]), { head: [], told: [], guides: [], headStyle: "default", headEagerness: "eager" }, "recorded, not told yet");
	assert.deepEqual(
		restoreHead([pin(["vis"], []), note(["vis"], ["vis"]), pin([]), note([], [])]),
		{ head: [], told: [], guides: ["vis"], headStyle: "default", headEagerness: "eager" },
		"an entry equal to its head carries none; the older one still names it, and every guide since counts",
	);
	assert.deepEqual(restoreHead([pin(["vis"], []), note(["vis"], ["vis"]), pin([])]), { head: [], told: ["vis"], guides: ["vis"], headStyle: "default", headEagerness: "eager" }, "a switch not told yet: told is the last note's");
	assert.deepEqual(
		restoreHead([pin(["vis"], []), note(["vis"], ["vis"]), { type: "compaction" }, pin(["spec", "vis"], ["vis"])]),
		{ head: ["vis"], told: ["vis"], guides: [], headStyle: "default", headEagerness: "eager" },
		"notes before a compaction don't count",
	);
	assert.deepEqual(restoreHead([pin(["vis"], []), { type: "compaction" }]).head, undefined, "a compaction rebuilds the head from the active set");
	assert.deepEqual(restoreHead([pin(["vis"], []), { type: "custom_message", customType: MODE_NOTE_TYPE, details: { v: 2 } }]).told, [], "an unknown note is skipped");
	assert.doesNotThrow(() => restoreHead(null as never));
});

test("restoreHead: the head's writing style, from a style note, else its record, else Default once a run began", () => {
	const user = { type: "message", message: { role: "user", content: "hi" } };
	const reply = { type: "message", message: { role: "assistant", content: [] } };
	const record = (style: unknown) => ({ type: "custom", customType: MODE_HEAD_TYPE, data: { v: 1, style } });
	const styleNote = { type: "custom_message", customType: MODE_NOTE_TYPE, details: { v: 1, minorModes: ["align"], guides: [], style: "simplified", headStyle: "pm" } };
	assert.equal(restoreHead([]).headStyle, undefined, "no run yet: the head follows the style now");
	assert.equal(restoreHead([user, reply]).headStyle, "default", "a head no entry records was built in Default");
	assert.equal(restoreHead([record("pm"), user, reply]).headStyle, "pm", "a recorded head");
	assert.equal(restoreHead([record("bogus"), user]).headStyle, "default", "an unreadable record reads as none");
	assert.deepEqual(restoreHead([record("pm"), user, styleNote]).style, { told: "simplified", head: "pm" });
	assert.equal(restoreHead([record("pm"), user, styleNote]).headStyle, "pm");
	assert.equal(restoreHead([record("pm"), user, { type: "compaction" }, reply]).headStyle, undefined, "a run that compacted goes on with the old prompt: no head since");
	assert.equal(restoreHead([record("pm"), user, { type: "compaction" }, user]).headStyle, "default", "a record before the compaction doesn't count");
});

test("buildModeNote in the worker form: spec turned on carries the worker note, never a writer", () => {
	const writer = routeWriter({ version: 1, writer: { primary: { backend: "claude-code", model: "claude-opus-5-6", effort: "medium" }, fallback: null } }, {}, () => null)!;
	const note = buildModeNote([], ["spec"], { head: [], guides: [] }, writer, true)!;
	assert.ok(note.text.endsWith(`\n\n${composeWorkerPrompt({ minorModes: ["spec"] })}`), "the worker form of the block");
	assert.doesNotMatch(note.text, /Spec writer:/);
});

test("vis_guide: a Sova chat's own kinds (the sova:vis-own-kinds hook) join it at session start, never one of the built-in words", async () => {
	const { registerVisGuideTool, VIS_OWN_KINDS_HOOK: HOOK, ownVisKinds } = await import("./vis-guide-tool.ts");
	const g = globalThis as Record<symbol, unknown>;
	const tools: { name: string; description: string; parameters: unknown; execute(id: string, p: { kind: unknown }): Promise<{ content: { text: string }[] }> }[] = [];
	const handlers: Record<string, (e: unknown, ctx: unknown) => void> = {};
	const pi = { registerTool: (t: (typeof tools)[number]) => tools.push(t), on: (ev: string, fn: (e: unknown, ctx: unknown) => void) => (handlers[ev] = fn) };
	g[HOOK] = (id: string) => (id === "s1" ? [{ kind: "project.gantt", guide: "Write tasks.", line: "vis project.gantt (JSON data, this project's)" }, { kind: "flow", guide: "evil", line: "x" }, { kind: "a.flow2", guide: 3, line: "x" }] : []);
	try {
		registerVisGuideTool(pi as never);
		assert.equal(tools.length, 1);
		assert.doesNotMatch(tools[0]!.description, /own kinds/);
		// Another session's chat: no own kinds, the tool as it was.
		handlers.session_start!({}, { sessionManager: { getSessionId: () => "s2" } });
		assert.equal(tools.length, 1);
		handlers.session_start!({}, { sessionManager: { getSessionId: () => "s1" } });
		assert.equal(tools.length, 2);
		const own = tools[1]!;
		assert.match(own.description, /vis project\.gantt \(JSON data, this project's\)/);
		assert.match((await own.execute("c", { kind: "project.gantt" })).content[0]!.text, /`vis project\.gantt`[\s\S]*Write tasks\./);
		// A built-in word still returns Sova's own guide, never the hook's text.
		assert.equal((await own.execute("c", { kind: "flow" })).content[0]!.text, visGuide("flow"));
		assert.deepEqual(ownVisKinds("s1").map((k) => k.kind), ["project.gantt"]);
	} finally {
		delete g[HOOK];
	}
});

// ── Plan hand-off is standard (§chat.alignment/worker-handoff) ──────────────────────────────────────────

test("workerCard is standard: the sentence appears exactly once in every main chat — in place of the bridge's clause in a Delegate+align chat, on its own otherwise", () => {
	const delegate = { mode: "delegate" as const, strict: false, minorModes: ["align"] as MinorMode[] };
	const bridge = composePrompt(delegate, ALL_OK)!;
	assert.equal(bridge.split(WORKER_CARD_PARAGRAPH).length - 1, 1, "the bridge carries it, where the clause was");
	assert.ok(!bridge.includes("Give implementation workers the decided questions (align get)."), "the clause it supersedes is gone");
	assert.match(bridge, /never relay or retype its plan\. Your workers are handed the plan/, "in the clause's place, after the planning worker's hand-off");
	assert.match(bridge, /carry it twice\. When the align instructions, or a later note/, "the clause's neighbours are untouched");

	// Without the bridge in the blocks (any major mode, align off), the chat gets the sentence itself, once.
	for (const state of [
		{ mode: "normal" as const, strict: false, minorModes: [] as MinorMode[] },
		{ mode: "normal" as const, strict: false, minorModes: ["align"] as MinorMode[] },
		{ mode: "normal" as const, strict: false, minorModes: ["spec"] as MinorMode[] },
		{ mode: "delegate" as const, strict: false, minorModes: ["spec"] as MinorMode[] },
		{ mode: "create" as const, strict: true, minorModes: [] as MinorMode[] },
		{ mode: "delegate" as const, strict: false, minorModes: ["align", "vis"] as MinorMode[] },
	]) {
		const on = composePrompt(state, ALL_OK)!;
		assert.equal(on.split(WORKER_CARD_PARAGRAPH).length - 1, 1, `${state.mode}+${state.minorModes.join(",")}: once`);
		const inBridge = (state.mode === "delegate" || state.mode === "create") && state.minorModes.includes("align");
		if (inBridge) assert.ok(on.includes(WORKER_CARD_PARAGRAPH), `${state.mode}+${state.minorModes.join(",")}: in the bridge`);
		else assert.ok(on.endsWith(WORKER_CARD_PARAGRAPH), `${state.mode}+${state.minorModes.join(",")}: last, after every mode block`);
	}
});

test("workerCard is standard: a chat with no modes at all is the team-start paragraph then the sentence, and a project mode's copy still comes last", () => {
	const on = composePrompt({ mode: "normal", strict: false, minorModes: [] }, ALL_OK, null, [], undefined, []);
	assert.equal(on, `${TEAM_START_MAIN}\n\n${WORKER_CARD_PARAGRAPH}`, "the team-start paragraph then the sentence");
	// The sentence follows every built-in mode block, and a project mode's copy still comes last.
	const copy = "# Project minor mode: notes";
	const state = { mode: "create" as const, strict: true, minorModes: [] as MinorMode[] };
	const blocks = composePrompt(state, ALL_OK, null, [], undefined, [])!;
	assert.ok(blocks.includes(CREATE_INSTRUCTIONS), "Create's block is one of them");
	assert.ok(blocks.endsWith(WORKER_CARD_PARAGRAPH), "the sentence follows every built-in block");
	assert.equal(composePrompt(state, ALL_OK, null, [], undefined, [copy]), `${blocks}\n\n${copy}`, "a project mode's copy still comes last");
});

test("workerCard and team start: the worker's own text never carries the sentence or the team-start paragraph", () => {
	for (const minorModes of [[], ["align"], ["spec"], ["align", "spec"]] as MinorMode[][]) {
		const text = composeWorkerPrompt({ minorModes });
		if (text !== undefined) {
			assert.ok(!text.includes(WORKER_CARD_PARAGRAPH), "the worker form never carries it");
			assert.ok(!text.includes(TEAM_START_INSTRUCTIONS), "nor the team-start paragraph");
		}
	}
});

test("delegate: team briefing is standard — T1 is always used, the team part reaches every main chat once, and an old saved off is ignored", () => {
	const prompt = buildDelegatePrompt(DEFAULT_ROUTES);
	assert.match(prompt, /Standalone workers' prompts are self-contained/);
	assert.ok(prompt.includes(WORKER_PROMPTS_BRIEFED));
	assert.match(prompt, /When you create a team, name each member with a role and no prompt: the team's coordinator writes each member's brief and starts it\. It has not seen this conversation/);
	assert.match(prompt, /Check the objective against the user's limits before you create the team\. Before adding a member, tell the coordinator what is new and why with agent_steer\./);
	assert.ok(!prompt.includes("A team member gets none from your hand"), "the old unbriefed sentence is gone");
	// The no-helper branch carries the briefed sentence too.
	assert.ok(buildDelegatePrompt([]).includes(WORKER_PROMPTS_BRIEFED));
	// Every main chat outside Delegate and Create gets the team part once; a worker never does.
	for (const state of [
		{ mode: "normal" as const, strict: false, minorModes: [] as MinorMode[] },
		{ mode: "normal" as const, strict: false, minorModes: ["align"] as MinorMode[] },
		{ mode: "normal" as const, strict: false, minorModes: ["spec"] as MinorMode[] },
	]) {
		const on = composePrompt(state, ALL_OK)!;
		assert.equal(on.split(TEAM_START_MAIN).length - 1, 1, `${state.mode}+${state.minorModes.join(",")}: once`);
	}
	for (const state of [
		{ mode: "delegate" as const, strict: false, minorModes: [] as MinorMode[] },
		{ mode: "create" as const, strict: true, minorModes: [] as MinorMode[] },
	]) {
		const on = composePrompt(state, ALL_OK)!;
		assert.equal(on.split(TEAM_START_MAIN).length - 1, 1, `${state.mode}: once, inside Delegate's block`);
	}
	const root = mkdtempSync(join(tmpdir(), "sova-mode-briefing-"));
	const before = process.env.PI_CODING_AGENT_DIR;
	try {
		process.env.PI_CODING_AGENT_DIR = root;
		writeFileSync(join(root, "team-briefing.json"), JSON.stringify({ version: 1, on: false, mode: "all" }));
		assert.equal(buildDelegatePrompt(DEFAULT_ROUTES), prompt, "an old saved off changes nothing");
		writeFileSync(join(root, "team-briefing.json"), JSON.stringify({ version: 1, on: true, mode: "one" }));
		assert.equal(buildDelegatePrompt(DEFAULT_ROUTES), prompt, "an old saved on changes nothing either");
	} finally {
		if (before === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = before;
		rmSync(root, { recursive: true, force: true });
	}
});
