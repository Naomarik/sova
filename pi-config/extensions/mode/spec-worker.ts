/**
 * The spec census for a pi WORKER (and team member). Workers start with `--no-extensions`, so the mode
 * extension (and its hooks) never loads in them; the subagents spawn path loads this file instead, with
 * `-e`, into every code-writing pi worker a spec-on session spawns (beside the worker spec brief in its
 * prompt).
 *
 * After any tool call, bash included, a Git delta (the first changed file in the boundary, each new file,
 * a new file outside the boundary no claim maps) appends the same `[spec census]` digest as the parent's
 * (spec-guard.ts CensusHook), plus the write guard (the current spec written by hand, commits a draft's
 * evidence names rewritten) and promote's drift warnings. A failed call (an error result) is closed the
 * same way; one that never ran (blocked or aborted before it started) is closed at its execution end. A
 * turn ends when the model stops: nothing is checked at its end.
 *
 * After each census step the census state goes to the file SOVA_SPEC_LANDED_FILE names (set by the
 * spawning session): the parent reads from it the one line naming the § this worker's changes landed in.
 *
 * The worker's first note of any kind hands over the writing procedure (`$core/../WRITING.md`), once, its
 * Workers section first, unless the worker read it itself; a compaction re-arms it.
 *
 * A worker that was handed an agreed list and promises (subagents/agreed-handout.ts) is told here, once per
 * change, when either changed, and is given them again after a compaction (agreed-watch.ts).
 *
 * No prompt, command or tool of its own; the trusted tools are found as spec-mode.md's `$core` line finds
 * them. PI_SPEC_CENSUS_HOOK=0 turns the census off.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { homedir } from "node:os";
import { AGREED_STATE_ENV, AgreedWatch, roomBeside } from "./agreed-watch.ts";
import { bashCommands, CensusHook, coreDir, driftNote, LANDED_FILE_ENV, procedureToldIn, SpecWriteGuard, toolText, writeLanded } from "./spec-guard.ts";

export default function specWorker(pi: ExtensionAPI): void {
	const census = new CensusHook({ core: () => coreDir(process.env, homedir()), worker: true });
	const writes = new SpecWriteGuard();
	const agreed = new AgreedWatch(() => process.env[AGREED_STATE_ENV]);
	const off = () => process.env.PI_SPEC_CENSUS_HOOK === "0";
	let running = false;

	// A resumed worker was told the writing procedure if its history since the last compaction shows it.
	pi.on("session_start", async (_event, ctx) => {
		census.reset(procedureToldIn(ctx.sessionManager.getBranch()));
		agreed.reset();
		running = false;
	});

	// The procedure went with the history: it is handed over again with the next note.
	pi.on("session_compact", async () => {
		census.rearmProcedure();
		agreed.rearm();
	});

	// The tree as the run finds it is the baseline, so the run's first edit is already a delta.
	pi.on("agent_start", async (_event, ctx) => {
		if (running) return;
		running = true;
		if (!off()) await census.prime(ctx.cwd);
	});

	pi.on("tool_call", async (event, ctx) => {
		if (off()) return;
		await writes.before(event.toolCallId, { cwd: ctx.cwd, toolName: event.toolName, input: event.input, signal: ctx.signal });
		await census.before({ id: event.toolCallId, cwd: ctx.cwd, toolName: event.toolName, input: event.input, signal: ctx.signal });
	});

	// A call blocked or aborted before it ran gets no tool_result: it stops counting as running.
	pi.on("tool_execution_end", async (event) => {
		census.close(event.toolCallId);
	});

	pi.on("tool_result", async (event, ctx) => {
		if (off()) return;
		const { text: forbidden, lost } = await writes.after(event.toolCallId, { cwd: ctx.cwd, toolName: event.toolName, input: event.input, signal: ctx.signal });
		const { text: digest, failure, procedure } = await census.after({
			id: event.toolCallId,
			cwd: ctx.cwd,
			orphansSaid: lost,
			toolName: event.toolName,
			input: event.input,
			signal: ctx.signal,
			commands: bashCommands(ctx.sessionManager.getBranch()),
			sessionStart: ctx.sessionManager.getHeader()?.timestamp,
			resultText: toolText(event.content),
		});
		writeLanded(process.env[LANDED_FILE_ENV], census.snapshot());
		// Workers are headless: a failure is said to the model (F12).
		const said = [forbidden, driftNote(event.toolName, event.input, event.content), digest, failure, procedure ? `\n${procedure}` : ""].filter(Boolean).join("\n");
		const text = [said, agreed.note(event.toolName, event.input, ctx.cwd, roomBeside(toolText(event.content), said))].filter(Boolean).join("\n");
		if (text) return { content: [...event.content, { type: "text" as const, text }] };
	});

	pi.on("agent_settled", async () => {
		running = false;
	});
}
