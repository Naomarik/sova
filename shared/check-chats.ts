/**
 * An extension's check chats on the wire (§app.extensions/check-chats): what a start takes, how one ended, and the
 * limits both name. Pure.
 */
import { REMOVABLE, THINKING_LEVELS, type Removable } from "./profiles";

/** What no check chat ever has, whatever its `remove` says. Worktrees: making one runs the repository's own hooks, which a
    branch may hold, with no sandbox. Timers: it has one reply, so nothing may wake it later for another. MCP servers: one
    is a program of its own, which has many ways to find and run the judged folder's code. */
export const CHECK_NEVER: readonly Removable[] = ["worktrees", "timers", "mcp"];

/** How many one extension may have running at once. */
export const CHECK_CHATS_MAX = 4;
export const CHECK_MINUTES = { min: 1, max: 60, default: 10 } as const;
export const CHECK_TITLE_MAX = 120;
/** The longest instructions, in characters. */
export const CHECK_INSTRUCTIONS_MAX = 200_000;

/**
 * How a check chat stands. Only `answered` is a finished reply: `model-unavailable` (its model ended in an error: signed
 * out, out of quota, down, or refusing the request), `failed` (it was cut off, said nothing or never began), `timed-out`
 * (stopped at its time limit) and `stopped` (its extension, you, or the extension going) are not.
 */
export type CheckChatState = "running" | "answered" | "failed" | "model-unavailable" | "timed-out" | "stopped";
export type CheckChatEnd = Exclude<CheckChatState, "running">;

export interface CheckChatInfo {
  id: string;
  path: string;
  title: string;
  folder: string;
  state: CheckChatState;
  startedAt: string;
  /** When its time limit stops it. */
  deadline: string;
  endedAt?: string;
  /** Why it isn't `answered`, in a sentence. */
  reason?: string;
}

/** Why a start was refused, beside its sentence: `limit` (429), else 400, or 409 for `sandbox` and `start`. */
export type CheckStartRefusal = "invalid" | "folder" | "model" | "sandbox" | "limit" | "start";

export interface CheckStart {
  title: string;
  instructions: string;
  folder: string;
  model?: string;
  effort?: string;
  remove: Removable[];
  minutes: number;
}

const KEYS = ["title", "instructions", "folder", "model", "effort", "remove", "minutes"];

/** A start's body, read strictly: an unknown or misspelt key is said, so a limit never goes unread. */
export function parseCheckStart(v: unknown): { ok: true; start: CheckStart } | { ok: false; error: string } {
  const no = (error: string) => ({ ok: false as const, error });
  if (!v || typeof v !== "object" || Array.isArray(v)) return no("Expected JSON body {title, instructions, folder}.");
  const b = v as Record<string, unknown>;
  const unknown = Object.keys(b).find((k) => !KEYS.includes(k));
  if (unknown !== undefined) return no(`"${unknown.slice(0, 40)}" isn't something a check chat takes: ${KEYS.join(", ")}.`);
  const title = typeof b.title === "string" ? b.title.replace(/\s+/g, " ").trim() : "";
  if (!title || title.length > CHECK_TITLE_MAX) return no(`title is a line of 1 to ${CHECK_TITLE_MAX} characters.`);
  if (typeof b.instructions !== "string" || !b.instructions.trim()) return no("instructions is the text the check chat follows.");
  if (b.instructions.length > CHECK_INSTRUCTIONS_MAX) return no(`instructions is at most ${CHECK_INSTRUCTIONS_MAX} characters.`);
  if (typeof b.folder !== "string" || !b.folder.startsWith("/")) return no("folder is an absolute path.");
  if (b.model !== undefined && (typeof b.model !== "string" || !/^[^/\s]+\/\S+$/.test(b.model) || b.model.length > 200)) return no('model is "provider/model".');
  if (b.effort !== undefined && !(THINKING_LEVELS as readonly unknown[]).includes(b.effort)) return no(`effort is one of ${THINKING_LEVELS.join(", ")}.`);
  if (b.remove !== undefined && (!Array.isArray(b.remove) || b.remove.some((r) => !(REMOVABLE as readonly unknown[]).includes(r)))) return no(`remove is a list of ${REMOVABLE.join(", ")}.`);
  if (b.minutes !== undefined && (typeof b.minutes !== "number" || !Number.isInteger(b.minutes) || b.minutes < CHECK_MINUTES.min || b.minutes > CHECK_MINUTES.max)) return no(`minutes is a whole number from ${CHECK_MINUTES.min} to ${CHECK_MINUTES.max}.`);
  const remove = b.remove === undefined ? [...REMOVABLE] : REMOVABLE.filter((r) => CHECK_NEVER.includes(r) || (b.remove as string[]).includes(r));
  return {
    ok: true,
    start: {
      title,
      instructions: b.instructions,
      folder: b.folder,
      ...(typeof b.model === "string" ? { model: b.model } : {}),
      ...(typeof b.effort === "string" ? { effort: b.effort } : {}),
      remove,
      minutes: (b.minutes as number | undefined) ?? CHECK_MINUTES.default,
    },
  };
}
