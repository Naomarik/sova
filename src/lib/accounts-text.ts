/** Small shared words: a sentence with its full stop, a reason as a sentence, a login's display name. */
import type { ClaudeLoginRow } from "../../shared/protocol";

export const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);
export const message = (err: unknown): string => sentence(err instanceof Error ? err.message : String(err));
export const nameOf = (l: ClaudeLoginRow): string => l.label ?? l.identity?.email ?? (l.id === "default" ? "Claude Code's own login" : l.id);
