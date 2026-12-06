/**
 * What this extension tells its own chat (a wake, a team question, report or notice, a returned item, /team's
 * planning message) names the tools that chat has: under the fold form (../mode/slim-tools.ts, every main chat) agent_X
 * reads `agent_ops X` and team_X `team_ops X`; every other form passes the message through untouched, the same
 * object, so `off` sends exactly what it sent before. index.ts sends every such message through this.
 */
import { foldToolNames, type SlimTools } from "../mode/slim-tools.ts";

/** A text part's text folded; any other part (an image) as it is. */
const foldPart = (part: unknown): unknown => {
	const p = part as { type?: unknown; text?: unknown };
	return p && p.type === "text" && typeof p.text === "string" ? { ...p, text: foldToolNames(p.text) } : part;
};

export function mainChatMessage<M extends { content: unknown }>(slim: SlimTools, message: M): M {
	if (slim !== "fold") return message;
	const { content } = message;
	const folded = typeof content === "string" ? foldToolNames(content) : Array.isArray(content) ? content.map(foldPart) : content;
	return { ...message, content: folded };
}
