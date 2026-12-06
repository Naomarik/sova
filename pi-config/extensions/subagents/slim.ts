/**
 * The slim-tools flag (../mode/slim-tools.ts), which Sova sets on every main chat it hosts, for this extension's 13
 * agent_* and team_* tools (a worker, a team member and the pi terminal have no flag: the 13 as they are).
 *
 * `fold` is built from today's full definitions, which stay registered at factory time exactly as they are
 * (`off`): it replaces them at session_start, before the chat's first request, and only when the chat's value is
 * `fold`: two tools, agent_ops and team_ops, each taking an `op` (the old tool's name without its prefix) and a
 * `guide` op that returns an op's full rules. The 13 stay registered, hidden, and run each op.
 *
 * Accepted arguments never change: each op runs the full tool's prepareArguments and then validates against the
 * full tool's schema, so the folded schema only declares less; it never accepts more or less.
 */
import { validateToolArguments } from "@earendil-works/pi-ai";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { foldToolNames, type SlimTools } from "../mode/slim-tools.ts";

type Def = ToolDefinition<any, any>;
type Json = Record<string, any>;

export const AGENT_TOOLS = ["agent_spawn", "agent_models", "agent_list", "agent_transcript", "agent_steer", "agent_kill", "agent_wait", "agent_resume"] as const;
export const TEAM_TOOLS = ["team_create", "team_add", "team_eject", "team_succeed", "team_list"] as const;
export const SLIM_FAMILY = new Set<string>([...AGENT_TOOLS, ...TEAM_TOOLS]);
/** `fold`'s two tools (agent_* and team_* names, so a profile without workers drops them: shared/profiles.ts). */
export const FOLD_AGENT_TOOL = "agent_ops";
export const FOLD_TEAM_TOOL = "team_ops";
/** Every name fold adds (shared/profiles.ts KNOWN_REMOVABLE_TOOLS spells them again). */
export const SLIM_ADDED_TOOLS = [FOLD_AGENT_TOOL, FOLD_TEAM_TOOL] as const;

const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** A tool's op under `fold`: its name without the family prefix (agent_spawn → spawn). */
export const opOf = (name: string): string => name.replace(/^(agent|team)_/, "");

// ---------------------------------------------------------------------------------------------------------
// The rules: today's description, every field with its description, and the tool's guidelines, as plain text.

function typeText(s: Json | undefined): string {
	if (!s) return "any";
	if (Array.isArray(s.anyOf)) return s.anyOf.map(typeText).join(", or ");
	if (Array.isArray(s.enum)) return s.enum.join(" | ");
	if (s.type === "array") {
		const item = typeText(s.items);
		return `list of ${item === "object" ? "objects" : item === "string" ? "strings" : item}${s.minItems ? ` (at least ${s.minItems})` : ""}${s.maxItems ? ` (at most ${s.maxItems})` : ""}`;
	}
	if (s.type === "integer" || s.type === "number") {
		const range = s.minimum !== undefined && s.maximum !== undefined ? ` ${s.minimum}–${s.maximum}` : s.minimum !== undefined ? ` ≥ ${s.minimum}` : "";
		return `${s.type}${range}`;
	}
	if (s.type === "string" && s.pattern === "^ag_\\d+$") return "worker ID (ag_NN)";
	if (s.type === "string" && s.maxLength) return `string (at most ${s.maxLength} chars)`;
	return s.type === "object" && !s.properties ? "object" : String(s.type ?? "any");
}

/** The object schema a field holds, when it is (or lists) objects with fields of their own. */
function nestedObject(s: Json | undefined): Json | undefined {
	if (!s) return undefined;
	if (s.type === "object" && isObj(s.properties)) return s;
	if (s.type === "array") return nestedObject(s.items);
	if (Array.isArray(s.anyOf)) for (const branch of s.anyOf) { const found = nestedObject(branch); if (found) return found; }
	return undefined;
}

interface Seen {
	/** Descriptions and sentences already said: said again, a field shows only its name and type. */
	said: Set<string>;
	/** A nested object already listed in full, by its JSON, with where. */
	objects: Map<string, string>;
	/** Only fields that carry a description (the rules beside a schema that names every field already). */
	describedOnly?: boolean;
	/** Drop each sentence of a description or guideline already said (the joint text). */
	sentences?: boolean;
}
const freshSeen = (): Seen => ({ said: new Set(), objects: new Map() });
/** A text without the sentences already said (when `seen.sentences`); each kept sentence is said from now on. */
function unsaid(text: string, seen: Seen): string {
	if (!seen.sentences) return text;
	const kept = text.split(/(?<=[.;:!?])\s+(?=[A-Z])/).filter((sentence) => {
		const key = sentence.trim();
		if (key.length < 24) return true;
		if (seen.said.has(key)) return false;
		seen.said.add(key);
		return true;
	});
	return kept.join(" ");
}

function fieldLines(obj: Json, indent: string, where: string, seen: Seen, top?: Json): string[] {
	const required = new Set<string>(obj.required ?? []);
	const lines: string[] = [];
	const repeated: string[] = [];
	for (const [key, s] of Object.entries<Json>(obj.properties ?? {})) {
		// An item field that is exactly a top-level one (agent_spawn's agents) is named, not repeated.
		if (top?.properties?.[key] && JSON.stringify(top.properties[key]) === JSON.stringify(s)) { repeated.push(required.has(key) ? `${key} (required)` : key); continue; }
		const desc = typeof s.description === "string" ? s.description : "";
		const showDesc = desc && !seen.said.has(desc);
		if (showDesc) seen.said.add(desc);
		const dflt = s.default !== undefined ? `, default ${JSON.stringify(s.default)}` : "";
		const nested = nestedObject(s);
		const inner: string[] = [];
		if (nested && nested !== obj) {
			const keyJson = JSON.stringify(nested);
			const earlier = seen.objects.get(keyJson);
			if (earlier) inner.push(`${indent}  Each takes the same fields as ${earlier}.`);
			else {
				seen.objects.set(keyJson, `${where}'s ${key}`);
				const fields = fieldLines(nested, `${indent}    `, `${where}'s ${key}`, seen, obj);
				if (fields.length) inner.push(`${indent}  Each ${key === "defaults" ? "default" : "entry"} takes:`, ...fields);
			}
		}
		if (seen.describedOnly && !showDesc && !inner.length) continue;
		lines.push(`${indent}- ${key}${required.has(key) ? " (required)" : ""}: ${typeText(s)}${dflt}${showDesc ? `. ${desc}` : ""}`, ...inner);
	}
	if (repeated.length && !seen.describedOnly) lines.push(`${indent}- also: ${repeated.join(", ")} (as above)`);
	return lines;
}

/** One tool's rules, from its full definition. `seen` shares said text across tools (the joint text). */
export function rulesOf(def: Def, seen: Seen = freshSeen(), name: string = def.name): string {
	const params = def.parameters as Json;
	const description = unsaid(def.description, seen);
	const fields = fieldLines(params, "", name, seen);
	const guidelines = (def.promptGuidelines ?? []).filter((g) => !seen.said.has(g)).map((g) => unsaid(g, seen)).filter(Boolean);
	for (const g of guidelines) seen.said.add(g);
	return [
		`## ${name}`,
		description,
		...(fields.length ? [`Arguments:\n${fields.join("\n")}`] : seen.describedOnly ? [] : ["Arguments: none."]),
		...(guidelines.length ? [`Guidelines:\n${guidelines.map((g) => `- ${g}`).join("\n")}`] : []),
	].join("\n");
}

/**
 * The rules of several tools as one text, each said thing (a description, a sentence, a nested object) said
 * once. `describedOnly`: only the fields that carry a description, beside schemas that name every field.
 */
export function jointRules(defs: readonly Def[], rename: (s: string) => string = (s) => s, describedOnly = false, seen: Seen = { ...freshSeen(), sentences: true, describedOnly }): string {
	return defs.map((d) => rename(rulesOf(d, seen))).join("\n\n");
}

// ---------------------------------------------------------------------------------------------------------
// Plain schemas.

/** A schema with every description gone, except at the given top-level keys (their own text). */
export function plainSchema(schema: Json, keep: Readonly<Record<string, string>> = {}): Json {
	const strip = (v: unknown): unknown => {
		if (Array.isArray(v)) return v.map(strip);
		if (!isObj(v)) return v;
		const out: Json = {};
		for (const [k, x] of Object.entries(v)) if (k !== "description") out[k] = k === "properties" && isObj(x) ? Object.fromEntries(Object.entries(x).map(([p, s]) => [p, strip(s)])) : strip(x);
		return out;
	};
	const out = strip(clone(schema)) as Json;
	for (const [key, text] of Object.entries(keep)) if (out.properties?.[key]) out.properties[key].description = text;
	return out;
}

/** A list of objects (or a JSON string of one) whose fields a refusal or the rules name: declared loose. */
const looseList = (description: string): Json => ({ anyOf: [{ type: "array", items: { type: "object" }, minItems: 1 }, { type: "string" }], description });

/** A folded op's parameters: plain, with the nested lists stated once. */
function plainParameters(def: Def): Json {
	const params = def.parameters as Json;
	switch (def.name) {
		case "agent_spawn": {
			const out = plainSchema(params, { prompt: "Self-contained task: the worker never sees this conversation." });
			out.properties.agents = looseList("Several workers: a list of {prompt, …} objects, each taking the fields above; name, count, fork and agentType go inside each.");
			return out;
		}
		case "team_create": {
			const out = plainSchema(params);
			const member = nestedObject(params.properties.members)!;
			// The kinds are named in team_ops's description: the member's field carries none.
			const item = plainSchema(member);
			out.properties.members = { anyOf: [{ type: "array", items: item, minItems: 1 }, { type: "string" }] };
			return out;
		}
		case "team_add": {
			const out = plainSchema(params);
			out.properties.members = looseList("Member objects, as team_create's.");
			return out;
		}
		default:
			return plainSchema(params);
	}
}

// ---------------------------------------------------------------------------------------------------------
// Refusals and argument checks.

const isAbort = (error: unknown, signal?: AbortSignal): boolean => signal?.aborted === true || (error instanceof Error && error.name === "AbortError");
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The full tool's own argument path: its prepareArguments, then its full schema (pi's coercion included). */
function fullArguments(def: Def, raw: unknown): unknown {
	const prepared = def.prepareArguments ? def.prepareArguments(raw) : raw;
	return validateToolArguments({ name: def.name, description: "", parameters: def.parameters } as never, { type: "toolCall", id: "slim", name: def.name, arguments: prepared } as never);
}

/** A refusal with the rules it broke attached (`rules` empty: the message alone). */
const refusal = (error: unknown, rules: string): Error => (rules ? new Error(`${messageOf(error)}\n\nThe rules:\n${rules}`) : error instanceof Error ? error : new Error(messageOf(error)));

// ---------------------------------------------------------------------------------------------------------
// fold

/** Under fold, an old tool name in a text reads as the folded tool and its op (agent_steer → agent_ops steer): the
    mode section's own rewrite (../mode/slim-tools.ts, pure, so the server's prompt code shares the one regex). */
export const foldNames = foldToolNames;

/** Ops whose fields are a choice, said as one (the rest come from the schema). */
const OP_LINES: Record<string, string> = {
	agent_spawn: "spawn {prompt | agents, model?, effort?, backend?, cwd?, …}",
	agent_kill: "kill {id | ids | group | all: true, reason?}",
	agent_wait: "wait {ids? | group?, timeoutSeconds?}",
};

/** The ops line of a folded tool's description, from the full schemas: `steer {id, message, mode?}`. */
function opLine(def: Def): string {
	const fixed = OP_LINES[def.name];
	if (fixed) return fixed;
	const params = def.parameters as Json;
	const required = new Set<string>(params.required ?? []);
	const keys = Object.keys(params.properties ?? {}).map((k) => (required.has(k) ? k : `${k}?`));
	return `${opOf(def.name)} {${keys.join(", ")}}`;
}

/**
 * Each op's fields as one flat object. A field two ops declare differently is declared by its type alone (id,
 * limit), except a list both declare (members): team_create's full member object, which team_add's members
 * meet too, so it is stated once.
 */
function flatFields(defs: readonly Def[]): Json {
	const out: Json = {};
	for (const def of defs) {
		const plain = plainParameters(def).properties ?? {};
		for (const [key, s] of Object.entries<Json>(plain)) {
			if (!(key in out)) out[key] = s;
			else if (JSON.stringify(out[key]) === JSON.stringify(s)) continue;
			else if (s.anyOf && out[key].anyOf) out[key] = JSON.stringify(s).length > JSON.stringify(out[key]).length ? s : out[key];
			else out[key] = s.type === out[key].type ? { type: s.type } : {};
		}
	}
	return out;
}

/** Bounds a folded schema leaves out (the op's full schema checks them in prepareArguments, and its refusal names them). */
const FOLD_UNSAID = new Set(["minLength", "maxLength", "minItems", "maxItems", "minimum", "maximum", "patternProperties"]);
/** A schema without FOLD_UNSAID's keys, deep. */
function unbounded(schema: unknown): unknown {
	if (Array.isArray(schema)) return schema.map(unbounded);
	if (!isObj(schema)) return schema;
	return Object.fromEntries(Object.entries(schema).filter(([k]) => !FOLD_UNSAID.has(k)).map(([k, v]) => [k, unbounded(v)]));
}

/** The snippets the folded tools keep, so the system prompt still lists that workers and teams exist. */
const FOLD_SNIPPET = {
	agent: "Spawn background subagents (non-blocking) and manage them by id",
	team: "Create a team of role-based background workers who message each other",
};

const FOLD_TEXT = {
	agent: "Background workers (subagents) that share this filesystem; the op picks the action. Spawn returns at once and a settled worker wakes you, so wait only when you need a result now.",
	team: "Teams of background workers, one unique role and a kind (planning, investigation, routine or complex) each, with a shared objective; Sova adds a coordinator (the only member that reaches you) and a monitor. Steer or stop members with agent_ops steer or kill by worker ID.",
};

function foldTool(family: "agent" | "team", defs: readonly Def[]): Def {
	const name = family === "team" ? FOLD_TEAM_TOOL : FOLD_AGENT_TOOL;
	const byOp = new Map(defs.map((d) => [opOf(d.name), d]));
	const ops = [...byOp.keys()];
	const guideOf = (op: string): string => foldNames(rulesOf(byOp.get(op)!, freshSeen(), byOp.get(op)!.name));
	const guideAll = (): string => jointRules(defs, foldNames);
	const index = `${name} ops: ${defs.map(opLine).join(" · ")} · guide {about?}.`;
	const opsText = `Ops (fields; ? optional): ${defs.map(opLine).join(" · ")} · guide {about?: an op}. Before an op's first use, read {op: "guide", about: "<op>"}: its full rules.`;
	const first = defs[0]!.name;
	const aliases = `Names like ${first} in messages mean this tool's op (${opOf(first)}).`;
	const check = (raw: unknown): Json => {
		if (!isObj(raw)) throw new Error(`${name} takes an object with an op. ${index}`);
		const { op, ...rest } = raw;
		if (op === "guide") {
			const extra = Object.keys(rest).find((k) => k !== "about");
			if (extra) throw new Error(`guide takes only about (an op). ${index}`);
			if (rest.about !== undefined && !byOp.has(String(rest.about))) throw new Error(`about must be one of ${ops.join(", ")} (got ${JSON.stringify(rest.about)}).`);
			return raw;
		}
		if (typeof op !== "string" || !byOp.has(op)) throw new Error(`${op === undefined ? "op is missing" : `Unknown op ${JSON.stringify(op)}`}: op is one of ${ops.join(", ")}, guide.\n${index}`);
		const def = byOp.get(op)!;
		const allowed = Object.keys((def.parameters as Json).properties ?? {});
		const extra = Object.keys(rest).find((k) => !allowed.includes(k));
		try {
			if (extra) throw new Error(`${op} has no field ${JSON.stringify(extra)}; it takes ${allowed.join(", ") || "no fields"}.`);
			return { op, ...(fullArguments(def, rest) as Json) };
		} catch (error) {
			throw refusal(foldNames(messageOf(error)), guideOf(op));
		}
	};
	const exposures = defs.map((d) => d.exposure);
	return {
		name,
		label: family === "team" ? "Teams" : "Subagents",
		// Spawns and team creations are read back from this tool's recorded calls and results, as from agent_spawn's.
		...(exposures.includes("model-only") ? { exposure: "model-only" as const } : {}),
		description: `${FOLD_TEXT[family]} ${opsText} ${aliases}`,
		promptSnippet: FOLD_SNIPPET[family],
		parameters: {
			type: "object",
			required: ["op"],
			properties: { op: { type: "string", enum: [...ops, "guide"] }, about: { type: "string", enum: ops }, ...(unbounded(flatFields(defs)) as Json) },
			additionalProperties: false,
		} as never,
		prepareArguments: check as never,
		async execute(id, params, signal, update, ctx) {
			const { op, ...args } = check(params) as Json;
			if (op === "guide") {
				const about = typeof args.about === "string" ? args.about : undefined;
				return { content: [{ type: "text" as const, text: about ? guideOf(about) : guideAll() }], details: { op, ...(about ? { about } : {}) } };
			}
			const def = byOp.get(op)!;
			try {
				const result = await def.execute(id, args, signal, update, ctx);
				return {
					...result,
					content: result.content.map((c) => (c.type === "text" ? { ...c, text: foldNames(c.text) } : c)),
					details: isObj(result.details) ? { op, ...result.details } : result.details,
				};
			} catch (error) {
				throw isAbort(error, signal) ? error : refusal(foldNames(messageOf(error)), guideOf(op));
			}
		},
	};
}

/** A full tool kept registered under fold but never declared: its op runs it. */
const hidden = (def: Def): Def => ({ ...def, exposure: "hidden", promptSnippet: undefined, promptGuidelines: undefined });

// ---------------------------------------------------------------------------------------------------------

/**
 * What a chat on `mode` registers at session_start, given the full definitions as registered at factory time
 * (in that order): the replacements, in order. `off`: nothing.
 */
export function slimForms(mode: SlimTools, full: readonly Def[]): Def[] {
	if (mode === "off") return [];
	const defs = full.filter((d) => SLIM_FAMILY.has(d.name));
	const agentDefs = AGENT_TOOLS.map((n) => defs.find((d) => d.name === n)).filter((d): d is Def => !!d);
	const teamDefs = TEAM_TOOLS.map((n) => defs.find((d) => d.name === n)).filter((d): d is Def => !!d);
	return [...defs.map(hidden), ...(agentDefs.length ? [foldTool("agent", agentDefs)] : []), ...(teamDefs.length ? [foldTool("team", teamDefs)] : [])];
}

/** Whether a recorded tool result is a spawn's (agent_spawn, or agent_ops spawn), for the ID counters. */
export function isSpawnResult(toolName: unknown, details: unknown): boolean {
	return toolName === "agent_spawn" || (toolName === FOLD_AGENT_TOOL && isObj(details) && details.op === "spawn");
}

