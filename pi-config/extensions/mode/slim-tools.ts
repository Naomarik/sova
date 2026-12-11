/**
 * Which form a chat's tools take, one value per chat start (a reload reads it again), never changed mid-conversation.
 *
 * - `fold`: every main chat Sova hosts (the merge thread, its reviewers and the release chat among them): the agent and
 *   team tools folded into agent_ops and team_ops, each taking an `op`; vis_guide and vis_check in one line; and each
 *   rule said once: worktree, show_changes and pi's docs section in fewer words, what they leave out in a lookup, a
 *   refusal or a started review's result. Sova passes it as the extension flag `slim-tools` at every start and reload
 *   (server/chat-manager.ts sessionFlags, server/harness/pi/open.ts); there is no setting.
 * - `off` (no flag): the long forms, which a worker, a team member and the user's pi terminal get.
 *
 * A main chat's mode section, its align tool and its project_verbs never read the flag: Sova's mode engine and
 * project tools give a main chat their one form and a worker its own.
 *
 * Pure: no imports. pi-config extensions import it as a sibling (`../mode/slim-tools.ts`, as `../mode/` is),
 * and the server imports it too.
 */

/** The extension flag's name. */
export const SLIM_TOOLS_FLAG = "slim-tools";

/** The flag's values, the default (no flag) first. */
export const SLIM_TOOLS_VALUES = ["off", "fold"] as const;
export type SlimTools = (typeof SLIM_TOOLS_VALUES)[number];

/** Any passed value as the form: one of SLIM_TOOLS_VALUES, anything else `off`. */
export function parseSlimTools(value: unknown): SlimTools {
	return typeof value === "string" && (SLIM_TOOLS_VALUES as readonly string[]).includes(value) ? (value as SlimTools) : "off";
}

/**
 * Declare the flag for the calling extension. pi answers `getFlag` only for a flag the calling extension
 * registered itself, so every extension that reads the value calls this in its factory (several may: they share
 * the one value). No default: unset reads `off`.
 */
export function registerSlimToolsFlag(pi: { registerFlag(name: string, options: { description?: string; type: "string" }): void }): void {
	pi.registerFlag(SLIM_TOOLS_FLAG, { description: `Slim tools: ${SLIM_TOOLS_VALUES.join(" | ")} (default off)`, type: "string" });
}

/**
 * The chat's value. pi applies flag values only after every extension's factory ran, so this reads `off` in a
 * factory: read it from `session_start` on (and re-register a tool's slim form there; with `off`, register
 * nothing new, so the chat's tools stay as they were).
 */
export function slimToolsOf(pi: { getFlag(name: string): boolean | string | undefined }): SlimTools {
	return parseSlimTools(pi.getFlag(SLIM_TOOLS_FLAG));
}

/**
 * The `fold` form's tool names in text: agent_X is `agent_ops X`, team_X is `team_ops X` (the folded tools take an
 * `op`; pi-config/extensions/subagents/slim.ts folds them). Pure, so a main chat's mode section (which the server
 * imports) names the tools the chat has; a worker's keeps every name.
 */
export function foldToolNames(text: string): string {
	return text.replace(/\b(agent|team)_(spawn|models|list|transcript|steer|kill|wait|resume|create|add|eject|succeed)\b/g, (_m, family: string, op: string) => `${family === "team" ? "team_ops" : "agent_ops"} ${op}`);
}
