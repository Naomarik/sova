// What an extension's check chat runs with (§app.extensions/check-chats), and each helper it starts: only the tools of
// the capabilities it kept, over plain reading, and nothing of the folder it judges: no context file, skill, prompt,
// system prompt, extension or project tool, at its start or as it reads deeper folders. Pure data and filters, so
// chat-manager's build of the chat and of its workers read the same rules. An allowlist: a tool Sova or an extension
// adds later is out until it is named here.
import { join } from "node:path";
import type { PiExtensionAPI } from "./harness/pi/extension-types";
import type { LoadoutEntryData } from "./session-loadout";
import { BUILTIN_TOOLS as WORKER_BUILTIN_TOOLS } from "../pi-config/extensions/subagents/worker-host.ts";
import type { WorkerSpec } from "../shared/chat-runtime";
import { CHECK_NEVER } from "../shared/check-chats";
import { CAPABILITY_TOOLS, REMOVABLE, SEARCH_TOOLS, toolRemoved, type Removable } from "../shared/profiles";

/** pi's reading tools: what a check chat has whatever it does without. */
export const READING_TOOLS: readonly string[] = ["read", ...SEARCH_TOOLS];

/** Its fixed list, in the asking form with nothing allowed: no context file and no skill, now or appearing later. Written
    with its first message, so every later reading, and each helper's (WorkerSpec.loadout), sees it. */
export const NOTHING_LOADS: LoadoutEntryData = { v: 1, offContext: [], offSkills: [], asking: true, onlyContext: [], onlySkills: [] };

/** `remove` as a check's spec or snapshot carries it: an unknown word never gives anything back, nor does one left out
    that no check chat has. */
export const removals = (remove: readonly string[]): Removable[] => REMOVABLE.filter((r) => CHECK_NEVER.includes(r) || remove.includes(r));

/** Whether it runs only with its sandbox On: it can run commands or write files. */
export const checkConfined = (remove: readonly Removable[]): boolean => !remove.includes("shell") || !remove.includes("edit");

/** Of a kept capability's tools, those no check chat has: Sova's server runs a background job, and refuses one asked for here. */
const NEVER_TOOLS: readonly string[] = ["background_job"];

/** Whether a check chat without `remove` may have the tool `name`: a reading one, or one of a capability it kept. */
export function checkToolAllowed(name: string, remove: readonly Removable[]): boolean {
  if (READING_TOOLS.includes(name)) return true;
  if (NEVER_TOOLS.includes(name)) return false;
  return REMOVABLE.some((cap) => !remove.includes(cap) && CAPABILITY_TOOLS[cap].length > 0 && toolRemoved(name, [cap]));
}

/**
 * The last word on a check chat's tools, and its helpers': a tool that registers after its loader's list was read (an
 * installed extension's, at the session's start) is on no exclusion, so it is put off at each run and refused if called.
 */
export const checkToolGate = (remove: readonly Removable[]) => ({
  name: "sova-check-tools",
  factory: (pi: PiExtensionAPI): void => {
    pi.on("before_agent_start", () => {
      const active = pi.getActiveTools();
      const kept = active.filter((t) => checkToolAllowed(t, remove));
      if (kept.length < active.length) pi.setActiveTools(kept);
    });
    pi.on("tool_call", (event) => (checkToolAllowed(event.toolName, remove) ? undefined : { block: true, reason: `A check chat doesn't have ${event.toolName}.` }));
  },
});

/** The loader options that leave every instruction of the folder's, and the user's own, out. */
export const nothingLoaded = () => ({
  noContextFiles: true as const,
  noSkills: true as const,
  noPromptTemplates: true as const,
  agentsFilesOverride: () => ({ agentsFiles: [] }),
  // Also the skill folders an extension adds once it runs.
  skillsOverride: () => ({ skills: [], diagnostics: [] }),
  systemPromptOverride: () => undefined,
  appendSystemPromptOverride: () => [],
});

/**
 * Why a check chat can't start a helper or team member asked for this way (agent_spawn's and the team tools' own fields,
 * before anything of the request is resolved), or null. What is refused would run the folder's or the user's code, put
 * their words in the helper's prompt, or start it outside the limits its parent has. The rest only narrows it, or is the
 * check chat's own words.
 */
export function checkSpawnRefusal(spec: Readonly<Record<string, unknown>>): string | null {
  const no = (what: string) => `This is a check chat: a helper of it can't ${what}. Leave that out.`;
  const given = (k: string) => spec[k] !== undefined && !(Array.isArray(spec[k]) && !(spec[k] as unknown[]).length);
  if (given("extensions")) return no("load extensions (extensions)");
  if (given("agentType")) return no("follow a saved agent definition (agentType)");
  if (spec.useWorktreeConfig !== undefined && spec.useWorktreeConfig !== false) return no("run on its worktree's own config (useWorktreeConfig)");
  // Any other backend starts its workers itself, past the worker host that holds them to the check's limits.
  if (spec.backend !== undefined && spec.backend !== "pi" && spec.backend !== "claude-code") return no("run on another backend (backend)");
  return null;
}

/** The extensions a check chat itself loads, under `pi-config/extensions/`: the ones that run its model, its sandbox and its
    helpers, and what Sova reads of them. Closed, never what the agent dir holds: an extension the user installed would run
    in the check, and one that reads its folder could steer it. */
const CHAT_EXTENSIONS = ["claude-code", "llm-inflight", "model-levels", "model-policy", "provider-limits", "remote", "sandbox", "sessions", "subagents", "vision-delegate"] as const;

/** Their files in this process's own copy (`extensions`: its `pi-config/extensions`), after Sova's mode engine (`modes`). */
export const checkChatExtensions = (extensions: string, modes: string): string[] => [modes, ...CHAT_EXTENSIONS.map((name) => join(extensions, name, "index.ts"))];

/** The extensions Sova's own spawn path lists for a helper of a check chat, under `pi-config/extensions/`. Closed: the mode
    folder's (spec, a project's tools) and the remote one aren't here, since a check chat has none of them. */
const HELPER_EXTENSIONS: ReadonlySet<string> = new Set([
  "subagents/worker-mark.ts",
  "subagents/member.ts",
  "provider-limits/index.ts",
  "model-levels/index.ts",
  "claude-code/index.ts",
  "sandbox",
  "sandbox/index.ts",
]);

/**
 * `extensions` as a check chat's helper loads them: each from this process's own copy of Sova, found by `own` (own-code.ts
 * ownExtension: its place under Sova's extensions, null for a file of anyone else's). Throws on any other.
 */
export function checkHelperExtensions(extensions: readonly string[], own: (path: string) => { rel: string; path: string } | null): string[] {
  return extensions.map((source) => {
    const hit = own(source);
    if (!hit || !HELPER_EXTENSIONS.has(hit.rel)) throw new Error(`A check chat's helper loads only Sova's own extensions, never ${source}. Nothing was started.`);
    return hit.path;
  });
}

/** A helper's spec cut to a check chat without `remove`, at any depth: its tools, no MCP server, none of the user's own words for its model, its marks, nothing of a
    worktree's own config, and no command or edit without the sandbox. Throws what can't be cut. */
export function checkHelperSpec(given: WorkerSpec, remove: readonly Removable[]): WorkerSpec {
  const { check: _given, mcp: _servers, modelInstructions: _words, ...spec } = given;
  if (spec.agentDir !== null) throw new Error("A check chat's helper never runs on a worktree's own config. Nothing was started.");
  const builtins = (spec.builtins ?? WORKER_BUILTIN_TOOLS).filter((t) => checkToolAllowed(t, remove));
  if (builtins.some((t) => !READING_TOOLS.includes(t)) && spec.flags.sandbox !== "on") throw new Error("A check chat's helper with the shell or the edit tools runs only with its sandbox On. Nothing was started.");
  return { ...spec, builtins, check: { remove: [...remove] } };
}
