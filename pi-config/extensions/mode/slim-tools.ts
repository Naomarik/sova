/**
 * The "Slim tools" setting (Settings → Experimental, a toggle): which form a chat's tools take. One value per
 * chat start (a reload reads it again), never changed mid-conversation.
 *
 * - `off` (the default): today's tools, byte-for-byte.
 * - `fold` (the toggle on): the agent and team tools folded into two tools with an `op`; Align's compact form;
 *   vis_guide and vis_check in one line; project_verbs split by role; and each rule said once: the mode section,
 *   worktree, show_changes and pi's docs section in fewer words, what they leave out in a lookup, a refusal or a
 *   started review's result.
 *
 * A value this build doesn't know (the earlier experiment's `bare` and `rules` among them) reads `off`.
 *
 * Sova passes it to a hosted chat as the extension flag `slim-tools` (a string), set only when the value is
 * not `off`, so an `off` chat starts with exactly the flags it had before. The user's TUI never sets it: `off`.
 *
 * Pure: no imports. pi-config extensions import it as a sibling (`../mode/slim-tools.ts`, as `../mode/` is),
 * and the server imports it too (server/web-settings.ts slimToolsSaved, server/harness/pi/open.ts).
 */

/** The extension flag's name. */
export const SLIM_TOOLS_FLAG = "slim-tools";

/** The setting's values, the default first. */
export const SLIM_TOOLS_VALUES = ["off", "fold"] as const;
export type SlimTools = (typeof SLIM_TOOLS_VALUES)[number];

/** Any stored or passed value as the setting: one of SLIM_TOOLS_VALUES, anything else `off`. */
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
 * `op`; pi-config/extensions/subagents/slim.ts folds them). Pure, so the mode section's text (which the server imports)
 * names the tools the chat has: `fold` only, every other form keeps every name.
 */
export function foldToolNames(text: string): string {
	return text.replace(/\b(agent|team)_(spawn|models|list|transcript|steer|kill|wait|resume|create|add|eject|succeed)\b/g, (_m, family: string, op: string) => `${family === "team" ? "team_ops" : "agent_ops"} ${op}`);
}
