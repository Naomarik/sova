// The agent_* and team_* tools' two forms (slim.ts): without the slim-tools flag (a worker, a team member, the pi
// terminal) the 13 definitions, byte for byte as pinned (tests/agent-team-tools.json); fold, every main chat Sova hosts,
// declares less, accepts exactly what the 13 accept, and carries their full rules in its guide op (the 13 stay
// registered, hidden, and run each op).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { validateToolArguments } from "@earendil-works/pi-ai";
import { registerSubagents } from "./index.ts";
import { AGENT_TOOLS, FOLD_AGENT_TOOL, FOLD_TEAM_TOOL, SLIM_ADDED_TOOLS, TEAM_TOOLS, foldNames, isSpawnResult, rulesOf, slimForms } from "./slim.ts";
import { SLIM_TOOLS_FLAG } from "../mode/slim-tools.ts";
import { KNOWN_REMOVABLE_TOOLS } from "../../../shared/profiles.ts";

const FIXTURE = fileURLToPath(new URL("./tests/agent-team-tools.json", import.meta.url));
const FAMILY = [...AGENT_TOOLS, ...TEAM_TOOLS] as string[];
/** What a tool declares, as the fixture records it (the 13 definitions, first captured before Slim tools). */
const declared = (t: any) => JSON.parse(JSON.stringify({ name: t.name, label: t.label, description: t.description, promptSnippet: t.promptSnippet, promptGuidelines: t.promptGuidelines, parameters: t.parameters, exposure: t.exposure, prepareArguments: typeof t.prepareArguments === "function" }));

/** The extension on a fake pi whose `slim-tools` flag reads `flag`; `start` runs the slim session_start step. */
function load(flag?: string) {
	const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "slim-tools-agent-"));
	const tools = new Map<string, any>();
	const registered: string[] = [];
	const starts: ((event: unknown, ctx: unknown) => unknown)[] = [];
	const flags: string[] = [];
	registerSubagents({
		events: { on: () => () => {}, emit() {} },
		registerTool: (t: any) => { tools.set(t.name, t); registered.push(t.name); },
		on: (event: string, handler: any) => { if (event === "session_start") starts.push(handler); },
		registerCommand() {}, registerShortcut() {},
		registerFlag: (name: string) => flags.push(name),
		getFlag: (name: string) => (name === SLIM_TOOLS_FLAG ? flag : undefined),
		appendEntry() {}, getActiveTools: () => [], sendMessage() {}, sendUserMessage() {},
	} as any, undefined, { agentDir, policyFile: path.join(agentDir, "absent-policy.json") });
	const factory = [...registered];
	return {
		tools, registered, factory, flags,
		// The slim step is the extension's first session_start handler (registered beside the flag, before the tools).
		start: () => starts[0]!({}, {}),
		done: () => fs.rmSync(agentDir, { recursive: true, force: true }),
	};
}

/** The full tool's own path: prepareArguments, then its schema. */
const fullPath = (def: any, raw: unknown) => validateToolArguments(def, { type: "toolCall", id: "t", name: def.name, arguments: def.prepareArguments ? def.prepareArguments(raw) : raw } as any);
/** A parent context as a tool call gets it (index.test.ts's harness, trimmed). */
const CTX: any = {
	cwd: fileURLToPath(new URL("../../", import.meta.url)), mode: "json", hasUI: false, isIdle: () => true,
	model: { provider: "test", id: "model" }, thinkingLevel: "high",
	sessionManager: { getEntries: () => [], getSessionFile: () => undefined },
	modelRegistry: { find: () => undefined }, ui: { setStatus() {}, notify() {} },
};
const outcome = (f: () => unknown) => { try { return { ok: f() }; } catch (error) { return { error: (error as Error).message }; } };
/** Calls today's tools accept and refuse, as models send them. */
const CASES: Record<string, unknown[]> = {
	agent_spawn: [
		{ prompt: "do it" },
		{ prompt: "do it", count: "2", effort: "high", wake: false },
		{ agents: [{ prompt: "a", name: "one" }, { prompt: "b" }], model: "test/model" },
		{ agents: JSON.stringify([{ prompt: "a" }]) },
		{ prompt: "x", bogus: 1 },
		{ agents: [{ prompt: "a", count: 2 }], count: 2 },
		{ prompt: "x", effort: "huge" },
		{ agents: [{ name: "no prompt" }] },
	],
	agent_steer: [{ id: "ag_1", message: "go", mode: "followUp" }, { id: "ag_1" }, { id: "ag_1", message: "go", mode: "later" }],
	agent_wait: [{ ids: ["ag_1"], timeoutSeconds: "30" }, { timeoutSeconds: 9999 }, { ids: "ag_1" }],
	agent_transcript: [{ id: "ag_1", offset: 10, limit: 100 }, { id: "ag_1", limit: 0 }],
	agent_resume: [{ id: "ag_3" }, { id: "worker" }],
	agent_kill: [{ all: true }, { group: "run_1", reason: "done" }, { ids: ["ag_1", "ag_2"], reason: "done" }, { id: "ag_1", ids: ["ag_2"] }, { ids: [] }, { ids: "ag_1" }],
	agent_models: [{ query: "deepseek", limit: 5 }, { limit: 500 }],
	team_create: [
		{ name: "t", objective: "o", members: [{ role: "builder", prompt: "build", kind: "Routine" }] },
		{ name: "t", objective: "o", members: JSON.stringify([{ role: "a", prompt: "p" }]), defaults: { model: "test/model" } },
		{ name: "t", objective: "o", members: [{ role: "a", prompt: "p", count: 2 }] },
		{ name: "t", objective: "o", members: [{ role: "a", prompt: "p", effort: "huge" }] },
		{ name: "t", members: [{ role: "a", prompt: "p" }] },
	],
	team_add: [{ team: "team_1", members: [{ role: "b", prompt: "p", kind: "complex", ownedPaths: ["src/"] }] }, { team: "team_1", members: [{ role: "b", prompt: "p", fork: true }] }, { team: "team_1", members: [{ role: "b", prompt: "p", wake: "yes" }] }],
	team_eject: [{ team: "t", member: "ag_2" }, { team: "t" }],
	team_succeed: [{ team: "t", role: "coordinator" }],
	team_list: [{}, { team: "t" }, { team: "t", extra: 1 }],
};

test("no flag: the 13 agent and team tools, byte for byte as pinned; session_start registers nothing new", () => {
	for (const flag of [undefined, "off", "bogus", "bare", "rules"]) {
		const h = load(flag);
		try {
			assert.deepEqual(h.factory, FAMILY.slice().sort((a, b) => h.factory.indexOf(a) - h.factory.indexOf(b)), "the 13, registered at factory time");
			assert.deepEqual(h.factory.map((n) => declared(h.tools.get(n))), JSON.parse(fs.readFileSync(FIXTURE, "utf8")), "every name, description, schema, snippet and guideline as before");
			h.start();
			assert.deepEqual(h.registered, h.factory, `${flag}: nothing re-registered`);
			assert.ok(h.flags.includes(SLIM_TOOLS_FLAG), "the flag is declared, so getFlag answers");
		} finally {
			h.done();
		}
	}
});

test("every name fold adds is one a profile without workers drops", () => {
	for (const name of SLIM_ADDED_TOOLS) {
		assert.ok((KNOWN_REMOVABLE_TOOLS as readonly string[]).includes(name), name);
		assert.ok(name.startsWith("agent_") || name.startsWith("team_"), `${name} is in the agent_*/team_* namespace`);
	}
});

test("fold's guide says everything today's definitions say, in the folded names", async () => {
	const h = load("fold");
	try {
		const full = new Map(FAMILY.map((n) => [n, h.tools.get(n)]));
		h.start();
		const agentAll = (await h.tools.get(FOLD_AGENT_TOOL).execute("g", { op: "guide" })).content[0].text as string;
		const teamAll = (await h.tools.get(FOLD_TEAM_TOOL).execute("g", { op: "guide" })).content[0].text as string;
		for (const [name, f] of full) {
			const own = rulesOf(f);
			assert.ok(own.includes(f.description), `${name}: its description`);
			for (const g of f.promptGuidelines ?? []) assert.ok(own.includes(g), `${name}: ${g.slice(0, 40)}`);
			const descs = JSON.stringify(f.parameters).match(/"description":"((?:[^"\\]|\\.)*)"/g) ?? [];
			for (const d of descs) assert.ok(own.includes(JSON.parse(`{${d}}`).description), `${name}: ${d.slice(0, 60)}`);
			const one = (await h.tools.get(name.startsWith("team_") ? FOLD_TEAM_TOOL : FOLD_AGENT_TOOL).execute("g", { op: "guide", about: name.replace(/^(agent|team)_/, "") })).content[0].text as string;
			assert.equal(one, foldNames(own), `${name}: its guide op is its full rules, in the folded names`);
			assert.ok((name.startsWith("team_") ? teamAll : agentAll).includes(`## ${foldNames(name)}`), `${name} in the whole guide`);
		}
	} finally {
		h.done();
	}
});

test("fold accepts exactly what today's tools accept, coerced alike", () => {
	for (const mode of ["fold"] as const) {
		const h = load(mode);
		try {
			const full = new Map(FAMILY.map((n) => [n, h.tools.get(n)]));
			h.start();
			for (const [name, cases] of Object.entries(CASES)) {
				const f = full.get(name);
				for (const raw of cases) {
					const want = outcome(() => fullPath(f, raw));
					const got = outcome(() => { const { op: _op, ...rest } = h.tools.get(name.startsWith("team_") ? FOLD_TEAM_TOOL : FOLD_AGENT_TOOL).prepareArguments({ op: name.replace(/^(agent|team)_/, ""), ...(raw as object) }); return rest; });
					assert.equal("ok" in got, "ok" in want, `${mode} ${name} ${JSON.stringify(raw)}: ${JSON.stringify(got)} vs ${JSON.stringify(want)}`);
					if ("ok" in want) assert.deepEqual(got.ok, want.ok, `${mode} ${name} ${JSON.stringify(raw)}`);
				}
			}
		} finally {
			h.done();
		}
	}
});

test("fold: agent_ops and team_ops with an op; a guide op; bad calls answer with the op's guide; the 13 hidden", async () => {
	const h = load("fold");
	try {
		h.start();
		for (const name of FAMILY) {
			const t = h.tools.get(name);
			assert.equal(t.exposure, "hidden", `${name} hidden`);
			assert.equal(t.promptGuidelines, undefined);
			assert.equal(t.promptSnippet, undefined);
		}
		const agent = h.tools.get(FOLD_AGENT_TOOL), team = h.tools.get(FOLD_TEAM_TOOL);
		assert.deepEqual(agent.parameters.properties.op.enum, ["spawn", "models", "list", "transcript", "steer", "kill", "wait", "resume", "guide"]);
		assert.deepEqual(team.parameters.properties.op.enum, ["create", "add", "eject", "succeed", "list", "guide"]);
		assert.equal(agent.exposure, "model-only", "spawns are read back from its recorded calls");
		assert.equal(agent.promptGuidelines, undefined);
		const guide = (await agent.execute("g", { op: "guide", about: "steer" })).content[0].text as string;
		assert.ok(guide.startsWith("## agent_ops steer") && guide.includes("mode=followUp queues work"));
		assert.ok(!/\bagent_(spawn|steer|list)\b/.test(guide), "the guide says the folded names");
		const teamAll = (await team.execute("g", { op: "guide" })).content[0].text as string;
		for (const op of ["create", "add", "eject", "succeed", "list"]) assert.ok(teamAll.includes(`## team_ops ${op}`), op);
		assert.throws(() => agent.prepareArguments({ op: "explode" }), /Unknown op "explode": op is one of spawn, models/);
		assert.throws(() => agent.prepareArguments({ prompt: "x" }), /op is missing/);
		assert.throws(() => agent.prepareArguments({ op: "steer", id: "ag_1", message: "go", about: "x" }), (e: Error) => /steer has no field "about"/.test(e.message) && e.message.includes("The rules:\n## agent_ops steer"));
		assert.throws(() => team.prepareArguments({ op: "create", name: "t", objective: "o", members: [{ role: "a", prompt: "p", fork: true }] }), (e: Error) => /fork is for agent_ops spawn only/.test(e.message) && e.message.includes("## team_ops create"));
		assert.throws(() => agent.prepareArguments({ op: "guide", about: "nothing" }), /about must be one of/);
		// An op runs the full tool, its result in the folded names, its details naming the op.
		const listed = await agent.execute("l", { op: "list" }, undefined, undefined, CTX);
		assert.equal(listed.content[0].text, "No subagents have been spawned.");
		assert.equal(listed.details.op, "list");
		await assert.rejects(agent.execute("k", { op: "kill" }, undefined, undefined, CTX), (e: Error) => /Provide exactly one of id \(or ids\), group, or all:true/.test(e.message) && e.message.includes("## agent_ops kill"));
		// kill takes wait's ids: the folded call validates, and runs the full tool (here no such workers exist).
		assert.deepEqual(agent.prepareArguments({ op: "kill", ids: ["ag_1", "ag_2"] }), { op: "kill", ids: ["ag_1", "ag_2"] });
		await assert.rejects(agent.execute("k", { op: "kill", ids: ["ag_1", "ag_2"] }, undefined, undefined, CTX), (e: Error) => /ag_1 — unknown: No such subagent: ag_1/.test(e.message) && /ag_2 — unknown: No such subagent: ag_2/.test(e.message) && !/has no field/.test(e.message));
		// Smaller than today's 13 by far.
		const size = JSON.stringify([declared(agent), declared(team)]).length;
		assert.ok(size < 6000, `fold declares ${size} chars`);
	} finally {
		h.done();
	}
});

test("fold's names in texts, and a spawn's recorded result under either name", () => {
	assert.equal(foldNames("Use agent_list/agent_transcript, then agent_steer; team_create or team_list."), "Use agent_ops list/agent_ops transcript, then agent_ops steer; team_ops create or team_ops list.");
	assert.equal(foldNames("team_msg and team_inbox stay"), "team_msg and team_inbox stay");
	assert.ok(isSpawnResult("agent_spawn", undefined));
	assert.ok(isSpawnResult("agent_ops", { op: "spawn", groupId: "run_1" }));
	assert.ok(!isSpawnResult("agent_ops", { op: "list" }));
	assert.ok(!isSpawnResult("team_create", {}));
	assert.deepEqual(slimForms("off", []), []);
});
