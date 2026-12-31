// spec-mode.md's trusted-tools line (the `$core` shell prefix, minor.ts SPEC_CORE_SHELL): the prompt is the file
// byte for byte (a worker's whole block; a main chat's names the spec tool's reads instead of the shell line's), minor.ts reads it from beside itself and refuses a malformed one, the line resolves the tools as
// spec-guard's coreDir does (SOVA_SPEC_CORE first, then the agent dir as pi resolves it), and only the short part
// carries it. Needs only minor.ts and spec-guard.ts, which Sova's engine reads too.
// Run: cd pi-config/extensions/mode && node --test spec-mode.test.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { buildMinorPrompt, SPEC_CORE_SHELL, SPEC_INSTRUCTIONS, SPEC_INSTRUCTIONS_FOLD } from "./minor.ts";
import { ALIGN_FIX_STEPS, ALIGN_OPS, DECISION_BASES } from "./align.ts";
import { SPEC_AGREED_PARAGRAPH, SPEC_AGREED_PARAGRAPH_OFF } from "./prompt.ts";
import { coreDir } from "./spec-guard.ts";

test("spec: the prompt is spec-mode.md, byte for byte", () => {
	const here = dirname(fileURLToPath(import.meta.url));
	const canonical = readFileSync(join(here, "spec-mode.md"), "utf8");
	assert.equal(buildMinorPrompt("spec", undefined, true), canonical.trimEnd(), "a worker's: the only normalization is trimEnd");
	assert.equal(buildMinorPrompt("spec"), SPEC_INSTRUCTIONS_FOLD, "a main chat's: the reads line names the spec tool");
	assert.ok(canonical.endsWith("\n") && !canonical.endsWith("\n\n"), "the file ends in exactly one newline");
	// The shell prefix is the file's one ```sh block, and appears nowhere else.
	assert.equal(canonical.match(/^```sh$/gm)?.length, 1);
	assert.ok(canonical.includes(`\`\`\`sh\n${SPEC_CORE_SHELL}\n\`\`\``));
	assert.equal(canonical.split(SPEC_CORE_SHELL).length, 2, "one occurrence");
});

test("spec: minor.ts reads its own spec-mode.md, from any cwd, and refuses a malformed one", () => {
	const here = dirname(fileURLToPath(import.meta.url));
	const canonical = readFileSync(join(here, "spec-mode.md"), "utf8");
	// A standalone copy of just these files (minor.ts and the prompt texts it reads), imported from an unrelated cwd.
	const load = (md: string) => {
		const dir = mkdtempSync(join(tmpdir(), "spec-mode-"));
		try {
			writeFileSync(join(dir, "minor.ts"), readFileSync(join(here, "minor.ts")));
			writeFileSync(join(dir, "spec-mode.md"), md);
			cpSync(join(here, "vis"), join(dir, "vis"), { recursive: true });
			const src = `import(${JSON.stringify(pathToFileURL(join(dir, "minor.ts")).href)}).then((m) => process.stdout.write(JSON.stringify([m.buildMinorPrompt("spec", undefined, true), m.SPEC_CORE_SHELL])))`;
			return spawnSync(process.execPath, ["--input-type=module", "-e", src], { cwd: tmpdir(), encoding: "utf8" });
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	};
	const ok = load(canonical);
	assert.equal(ok.status, 0, ok.stderr);
	assert.deepEqual(JSON.parse(ok.stdout), [canonical.trimEnd(), SPEC_CORE_SHELL]);
	const edited = load(canonical.replace("Trusted tools:", "Edited tools:"));
	assert.equal(edited.status, 0, edited.stderr);
	assert.match(JSON.parse(edited.stdout)[0], /^Edited tools:/m, "the text comes from the file, not a copy");
	const fence = `\`\`\`sh\n${SPEC_CORE_SHELL}\n\`\`\``;
	for (const [what, md] of [
		["no block", canonical.replace(fence, SPEC_CORE_SHELL)],
		["two blocks", canonical.replace(fence, `${fence}\n\n${fence}`)],
		["prefix repeated in prose", `${canonical}\n${SPEC_CORE_SHELL}\n`],
	] satisfies [string, string][]) {
		const bad = load(md);
		assert.notEqual(bad.status, 0, `${what}: loading fails`);
		assert.match(bad.stderr, /spec-mode\.md: /, `${what}: says why`);
	}
});

test("spec: the shell prefix resolves the agent dir the way pi does, after SOVA_SPEC_CORE", () => {
	const resolve = (env: Record<string, string>) =>
		spawnSync("bash", ["-c", `${SPEC_CORE_SHELL}; printf %s "$core"`], { encoding: "utf8", env: { PATH: process.env.PATH ?? "", HOME: "/h", ...env } }).stdout;
	assert.equal(resolve({}), "/h/.pi/agent/extensions/spec/core");
	assert.equal(resolve({ PI_CODING_AGENT_DIR: "" }), "/h/.pi/agent/extensions/spec/core", "empty is unset, as in getAgentDir");
	assert.equal(resolve({ PI_CODING_AGENT_DIR: "/abs/agent" }), "/abs/agent/extensions/spec/core");
	assert.equal(resolve({ PI_CODING_AGENT_DIR: "~/agent" }), "/h/agent/extensions/spec/core", "a leading ~ is home, as pi expands it");
	assert.equal(resolve({ PI_CODING_AGENT_DIR: "~" }), "/h/extensions/spec/core");
	assert.equal(resolve({ PI_CODING_AGENT_DIR: "/a/~b" }), "/a/~b/extensions/spec/core", "only a leading ~ expands");
	assert.equal(resolve({ PI_CODING_AGENT_DIR: "~other/agent" }), "~other/agent/extensions/spec/core", "~user is not home: pi expands only ~ and ~/");
	assert.equal(resolve({ PI_CODING_AGENT_DIR: "~other" }), "~other/extensions/spec/core");
	// Sova names each local chat's own copy of the tools; it wins over the agent dir's, and empty is unset.
	assert.equal(resolve({ SOVA_SPEC_CORE: "/gen/abc/pi-config/extensions/spec/core", PI_CODING_AGENT_DIR: "/abs/agent" }), "/gen/abc/pi-config/extensions/spec/core");
	assert.equal(resolve({ SOVA_SPEC_CORE: "", PI_CODING_AGENT_DIR: "/abs/agent" }), "/abs/agent/extensions/spec/core");
	// spec-guard's coreDir (the census, the pi worker's hook) agrees with the line in every case.
	for (const env of [{}, { PI_CODING_AGENT_DIR: "" }, { PI_CODING_AGENT_DIR: "/abs/agent" }, { PI_CODING_AGENT_DIR: "~/agent" }, { PI_CODING_AGENT_DIR: "~" }, { SOVA_SPEC_CORE: "/own/core" }, { SOVA_SPEC_CORE: "/own/core", PI_CODING_AGENT_DIR: "~/a" }, { SOVA_SPEC_CORE: "", PI_CODING_AGENT_DIR: "/x" }] as Record<string, string>[])
		assert.equal(coreDir(env, "/h"), resolve(env), JSON.stringify(env));
});

test("spec: the writer records a tradeoff once, without turning a recommendation or delegated choice into user testimony", () => {
	const writing = readFileSync(new URL("../spec/WRITING.md", import.meta.url), "utf8");
	assert.match(writing, /once on the owning promise, without extra questions or approval/);
	assert.match(writing, /ordinary discussion or delegated choices use `decision .* --decision JSON --write`.*For align answers substitute `--from-align JSON` at the question's exact §/);
	assert.match(writing, /`reason` and `reasonBy`, separately `recommendation`, `recommendedBy` and `rationale` even if declined\. Acceptance never makes the model's rationale the user's reason\./);
	assert.match(writing, /basis `delegated`, `decidedByModel`, no `by` or `agree`\. Keep `recordedBy`\/`recordedByModel` separate/);
	assert.match(writing, /Only use model ids from the action's runtime metadata; writers supply only their own recorder id/);
	assert.match(writing, /Omit unknown identities and reasons; no guesses from settings, Git or silence, quotes, private pointers, history scans or backfill/);
});

test("spec: AGREED.md is the whole procedure, short: its example parses, its commands are the draft tool's, and the writing procedure names it", async () => {
	const agreed = readFileSync(new URL("../spec/AGREED.md", import.meta.url), "utf8");
	const words = agreed.trim().split(/\s+/).length;
	assert.ok(words <= 1500, `handed over whole: raise a cap before dropping a word that carries a rule (${words} words)`);
	assert.match(readFileSync(new URL("../spec/WRITING.md", import.meta.url), "utf8"), /`\$core\/\.\.\/AGREED\.md`/);
	// The example is a second statement of the format, so the tool that reads lists reads it: both kinds, every line sourced, one replaced.
	const { parseAgreed } = await import("../spec/core/agreed.mjs");
	const example = parseAgreed(agreed.match(/^```\n([\s\S]*?)^```$/m)![1]!);
	assert.ok(example.chat, "it names the chat its ids are in");
	assert.deepEqual(example.lines.map((l) => [l.id, l.kind, l.replaced]), [["A1", "said", false], ["A2", "said", true], ["A3", "accepted", false], ["A4", "said", false]]);
	for (const line of example.lines) assert.equal(line.sources.length, 1, `${line.id} cites its message`);
	// The commands it tells a chat to run.
	const usage = spawnSync(process.execPath, [fileURLToPath(new URL("../spec/core/sova-spec-draft.mjs", import.meta.url)), "--no-such-flag"], { encoding: "utf8" });
	for (const cmd of ["first-wording", "reworded"]) {
		assert.match(agreed, new RegExp(`\`${cmd}\\b`), `${cmd} is named`);
		assert.match(`${usage.stdout}${usage.stderr}`, new RegExp(`[<|] ?${cmd}[ >|]`), `${cmd} is a draft command`);
	}
	// A refused done or Land says "commit or remove" an uncommitted file, here the list's only copy, without naming it: the right answer is the command that takes it out of Git's sight.
	assert.match(agreed, /Never commit or delete the list, first wording or reports: what is kept beside a draft never counts as uncommitted files; `first-wording <name> --write` only helps Git ignore them\./);
	// A worker that ended with its question isn't running, so nothing but the chat takes the answer back to it; and a chat that built alone has no division to check.
	assert.match(agreed, /Pass the answer to whoever stopped; restart an ended worker\./);
	assert.match(agreed, /^2\. If divided: has every changed promise a worker and a report/m);
	// The closing lists never lengthen a reply that names a card (align's rule: a sentence or two): the card's findings carry them, a reply only where there is no card.
	assert.match(agreed, /Findings: \*\*Choices made\*\*, \*\*Reworded\*\*, unchecked; reply names only it\./);
	assert.match(agreed, /No card: reply carries those and \*\*Still open\*\* \(unanswered, unchecked\), no empty lists;/);
	// What the first real run got wrong (spec/tests/fixtures/handed-back.md is its right list, for the chat agreed-list.test.mjs holds):
	// a card of nine questions was answered "q4: yes. The rest is up to you. Go ahead.", and six more were written down as accepted,
	// with no line for the opening request and the list never shown. Only the text and the format are checked here, never what a model does with them.
	const real = readFileSync(new URL("../spec/tests/fixtures/handed-back.md", import.meta.url), "utf8");
	assert.deepEqual(parseAgreed(real).lines.map((l) => [l.id, l.kind, l.sources]), [["A1", "said", ["aaaaaa01"]], ["A2", "accepted", ["aaaaaa02"]]]);
	assert.deepEqual(real.slice(real.indexOf("Left to us")).match(/^- q\d/gm), ["- q1", "- q2", "- q3", "- q5", "- q6", "- q7", "- q8", "- q9"]);
	assert.match(agreed, /\*\*"Up to you" or "whatever you think" accepts nothing\*\*: those go under Left to us as `delegated`; with align on, `decide` them never `accept`\/`accept_all`\. "Your recs" accepts the recommendations you showed\./);
	assert.match(agreed, /write `agreed\.md` in its folder \(the only copy\), each line unwrapped:$/m, "a wrapped quote can open a line that reads as the list's own structure");
	assert.match(agreed, /Start with their opening request, then points they said mattered, then answers\./);
	assert.match(agreed, /Taking over from another chat: add your own `Replies are message ids in chat \.\.\.` line before your first new line\./);
	assert.match(agreed, /Taking over work that is already built: run the check \(§3\) before changing any code, whatever the reports say\./);
	assert.match(agreed, /run `first-wording <name> --write` and \*\*show the user the list it prints, in a message before any code\*\*/);
	assert.match(SPEC_AGREED_PARAGRAPH, /show it in a message before any code\./, "every turn: shown first, not in a reply that comes after the build");
	for (const [what, text] of [["on", SPEC_AGREED_PARAGRAPH], ["off", SPEC_AGREED_PARAGRAPH_OFF]] as const)
		assert.match(text, /Before code for a behavior change, or before checking or finishing work that has an agreed list, read `\$core\/\.\.\/AGREED\.md`/, `${what}: reads AGREED.md before checking or finishing work with an agreed list too`);
	assert.match(SPEC_AGREED_PARAGRAPH, /"up to you" accepts nothing\./);
	assert.match(SPEC_AGREED_PARAGRAPH, /A small change is one line\./);
	assert.match(SPEC_AGREED_PARAGRAPH_OFF, /A small change is one line\./);
	assert.match(agreed, /^Left to us \(ef56ab78, "the rest is up to you"\): file name, time zone\.$/m, "the example names what was handed back, so the user can correct it");
	// The names it gives a chat for the card are the align tool's own.
	for (const op of ["decide", "accept", "accept_all", "fix"] as const) assert.ok(ALIGN_OPS.includes(op), `${op} is an align op`);
	assert.match(agreed, /Record each change on the card as it happens: `\{op: "fix", q, step: "sent", worker\}`, `fixed` \(who fixed\), then in a later call `matches` or `differs` \(who checked\)\. Align off: the same rules, no record\./);
	assert.deepEqual([...ALIGN_FIX_STEPS], ["sent", "fixed", "matches", "differs"]);
	assert.ok(DECISION_BASES.includes("delegated"));
	// The card of differences is optional: marked done with it open, acted on once it is finished, before or after a landing.
	assert.match(agreed, /\*\*Mark done in the reply that shows the differences\.\*\* Before the mark, each differing promise says what was built, then this sentence, word for word, never paraphrased \(`<what was agreed>` one sentence\): `It was agreed that <what was agreed>; this is not settled yet\.` An agreed stamp reads older than the text only then\./);
	assert.match(agreed, /Mark done `unchecked`: "checked; N differences not settled" \(1: "checked; 1 difference not settled"; N = every difference not settled, answered-but-not-applied included\)\./);
	assert.match(agreed, /The card stays open and optional: the user may answer it, leave it, or land\. Sova never holds the mark, readiness or Land for card answers\./);
	assert.match(agreed, /\*\*Act on answers only once the card is finished\*\*: all are answered, or the user says go ahead with what they answered\. Until then change no promise and send no fix, before or after a landing\./);
	assert.match(agreed, /On this card a bare go-ahead accepts nothing: it means go ahead with what was answered\. Never accept_all here unless the user says to accept them all\. Land answers nothing and is never recorded as accepted\./, "a bare go-ahead on the differences card accepts nothing; never accept_all there on a bare go-ahead");
	assert.doesNotMatch(agreed, /The chat waits|does not mark done until/, "nothing of the old order: the mark never waits for the card's answers");
	// A change keeps the promise true until it is checked again: a branch landed in between never makes a false promise official.
	assert.match(agreed, /\| \*\*Accept\*\* \| Promise says only what was built, without the fixed sentence \+ decision \+ agreed-list line\. \|/);
	assert.match(agreed, /\| \*\*Change\*\* \| Back to a worker, its brief quoting the agreed line: the promise keeps what was built and the fixed sentence until someone other than the fixer checks again, updates `reports\/check\.md` and finds it matches\. Only then it says what was agreed\. Still differs: a new question on the card\. \|/);
	assert.match(agreed, /\| \*\*Left open\*\* \| Promise stays as marked\. \|/);
	assert.match(agreed, /Then mark done again with the new count \(none left: no such line\)\. A fix's commit takes the mark back until then\./);
	// Around a landing: the approval covers the promises as they stood, and a merged branch with only new words takes no mark.
	assert.match(agreed, /While this branch's landing is queued or checking, change no promise; fix, and write the promises once it has landed\. When the user lands with answers not acted on, the reply says so in one sentence\./);
	assert.match(agreed, /After a landing the card still takes answers: act on them the same way, as follow-up work, on the same branch while its folder is there, else on a new branch with a newly named draft\. A change of words alone takes no mark then: say it is ready and that the user can press Land\. Nothing lands until the user lands it\./);
	assert.match(agreed, /The fixed sentence is only for an agreed line \(`You said` or `You accepted`\); a change to a choice left to us \(`Left to us`\) is not an agreed line and belongs under \*\*Choices made\*\*, not as a question on the card\./, "the fixed sentence is only for an agreed line; a Left-to-us change goes under Choices made");
	assert.match(agreed, /^Every behavior change has a list of the user's decisions\. A small ask is one line, in the reply saying what you'll do, without asking or waiting\. Work changing no behavior, a doc draft, or one with promises but no list or first wording needs neither\.$/m);
	assert.match(agreed, /\*\*Your own suggestion is never an A line until they answer it\.\*\* "Go" covers only what the message it replies to showed, never a question asked elsewhere or not shown\. Silence and Land answer nothing; wake-ups, other sessions' messages, queue notes and briefs aren't replies\./);
	assert.match(agreed, /Tasks go to it, not members; tell the user of any promise nobody can take\./);
	assert.match(agreed, /Start one worker that didn't build, coordinate or write its promises, with these steps in its brief/);
	assert.match(agreed, /- \*\*Team\*\*: its coordinator divides the promises before anyone builds, then briefs members\./);
	assert.match(agreed, /With End review off, skip the check and card: compare affected promises with the code through `spec_review` as today/);
	assert.match(agreed, /With End review on and spec mode on, Sova refuses the done mark until each draft holding both `agreed\.md` and `first-wording\/` has a non-empty `reports\/check\.md`/);
	assert.match(agreed, /^1\. `reworded`: does each cited message say that, typed by the user after seeing the choice\? Anything they decided the list lacks is a difference\.$/m);
	assert.match(agreed, /^4\. A rewording that changes the promise, unasked by any reply, is a difference\.$/m);
	// What the first try got wrong: a chat listed its own suggestion as the user's. The conditions stay whole, in the file and in the paragraph.
	assert.match(agreed, /only when all three hold: they typed that message; it came after you showed them that exact choice; it answers it\./);
	assert.match(agreed, /\*\*Your own suggestion is never an A line until they answer it\.\*\*/);
	assert.match(SPEC_AGREED_PARAGRAPH, /"You accepted" needs a message the user typed, after you showed that exact choice, that answers it; your own choice, recommendation or guess is never one/);
	// Simple differences are fixed back before the card and named in the reply; the user's request to see them first wins; fixes are independently rechecked; only the rest goes on the card.
	assert.match(agreed, /Only after the check has reported: before showing differences, when it makes sense, the chat fixes a difference that only misses an agreed line and is simple to fix \(restores agreed behaviour, no trade-off, lost feature or cost; if unsure it is simple, card\)\./);
	assert.match(agreed, /Not simple, so on the card: it changes how saved data is kept, rebuilds a page or flow, or removes something that was built\./);
	assert.match(agreed, /If the user asked to see differences first \(e\.g\. "don't change any code yet, show me first"\), everything goes on the card; fix nothing automatically\./);
	assert.match(agreed, /Someone other than the fixer rechecks what each fix touched \(the check's worker where one ran updates `reports\/check\.md` before done\)\./);
	assert.match(agreed, /The card carries only differences that cannot be met, would cost, or need the user's choice between agreed and built\./);
	assert.match(agreed, /The reply says plainly what was built and changed back under \*\*Fixed back to what you agreed\*\*, naming in a few words any worker report's reason for building it differently, so the user can still prefer the built way\./);
	assert.match(agreed, /each difference \(simple or not; agreed, built, why, cost\)/);
	assert.match(SPEC_AGREED_PARAGRAPH, /After the check, fix simple differences, recheck, and say what changed back\./);
	assert.doesNotMatch(SPEC_AGREED_PARAGRAPH, /Fix simple differences before the card/);
	assert.match(SPEC_AGREED_PARAGRAPH, /never build a workaround and call it met\./);
	assert.match(SPEC_AGREED_PARAGRAPH, /A draft begun without a list finishes as it began: no list or check; behavior-unchanging work needs neither\./);
	assert.match(SPEC_AGREED_PARAGRAPH_OFF, /never build a workaround and call it met\./);
});

test("spec: the trusted-tools line rides the short part only, in its exact words", () => {
	const short = buildMinorPrompt("spec", undefined, true);
	const here = dirname(fileURLToPath(import.meta.url));
	const writing = readFileSync(join(here, "../spec/WRITING.md"), "utf8").trimEnd();
	assert.ok(short.includes(`start each bash command with exactly this, never a guessed path:\n\n\`\`\`sh\n${SPEC_CORE_SHELL}\n\`\`\``));
	assert.ok(!writing.includes(SPEC_CORE_SHELL), "the shell line is the short part's alone (minor.ts reads it there)");
	assert.equal(SPEC_INSTRUCTIONS, short, "the prompt is the loaded text");
	assert.ok(buildMinorPrompt("spec").includes(`\`\`\`sh\n${SPEC_CORE_SHELL}\n\`\`\``), "a main chat's block keeps the line too");
});
