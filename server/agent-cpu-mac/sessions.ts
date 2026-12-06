/**
 * The sessions of a chat's commands, for the agents' CPU throttler on macOS (throttler.ts). pi starts every bash
 * command in a session of its own (a detached spawn), so what a command leaves running once its shell exits (`cmd &`,
 * `( a & b & )`) is adopted by launchd and keeps only that session. Nothing else marks it: macOS hides the
 * environment of its own programs (sh, zsh, yes, git…) from other processes, so the chat's id in it can't be read.
 *
 * So every command's shell first notes its own pid, which is its session's id, in a folder of the chat's, while that
 * folder is there (sessionLine: builtins only, no process started). The folder is in the chat's sandbox tmp, which a
 * confined command may write too, and it is there only while the limit is on. So a note proves nothing by itself: the
 * throttler reads them at each scan and holds a noted session as the chat's only once it finds it so (its shell
 * descends from the chat, or it is gone and left only fresh orphans: throttler.ts), and forgets a note once nothing of
 * its session is left or it names another's.
 */
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { sessionTmpDir } from "../../pi-config/extensions/sandbox/session-policy.ts";

/** The folder in a chat's sandbox tmp. */
export const SESSIONS_SUBDIR = "sova-cpu-sessions";

/** One command's note: its shell's pid, and when the note was written (ms). */
export interface SessionNote {
  pid: number;
  at: number;
}

/** Where a chat's commands note their sessions. */
export const sessionsDirOf = (chatId: string): string => join(sessionTmpDir(chatId), SESSIONS_SUBDIR);

/** A single-quoted shell word (pure). */
const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * The line a command's shell runs first (pure): its pid as an empty file in `dir`, while `dir` is there. Never in the
 * command's way: builtins only, status 0 always (a user's `set -e` never ends the shell on it), and a refused write is
 * silent (POSIX sh exits on a redirection error of `:`, and zsh reports one that the same command's later `2>` should
 * hide), over a user's noclobber (`>|`).
 */
export const sessionLine = (dir: string): string => `if [ -d ${quote(dir)} ]; then { true >| ${quote(dir)}/$$; } 2>/dev/null || true; fi`;

/** Set in a chat's environment by the server when it launches the chat with the limit on (server/chat-host.ts). */
export const CPU_NOTES_ENV = "SOVA_CPU_NOTES";

/** Whether this chat process was launched with the limit on: read once, the first time a session asks. */
let launchedOn: boolean | undefined;

/**
 * In a chat's process: the line for its commands on macOS when the chat was launched with the limit on, else
 * undefined (off: its commands run exactly as they always did). pi builds a bash tool's prefix once, when the session
 * opens; from then the folder decides: the server makes it while the limit is on (openNotes) and removes it when the
 * limit goes off (closeNotes). A chat launched with it off never gets the line, even once it comes on; a chat open
 * when it goes off keeps it until it restarts, its `[ -d ]` finding no folder.
 */
export function chatSessionLine(o: { platform?: NodeJS.Platform; chatId?: string; env?: NodeJS.ProcessEnv } = {}): string | undefined {
  const env = o.env ?? process.env;
  const chatId = o.chatId ?? env.SOVA_CHAT_ID;
  if ((o.platform ?? process.platform) !== "darwin" || !chatId) return undefined;
  const on = o.env ? env[CPU_NOTES_ENV] === "1" : (launchedOn ??= env[CPU_NOTES_ENV] === "1");
  return on ? sessionLine(sessionsDirOf(chatId)) : undefined;
}

/** The limit came on for a chat: its commands note their sessions from now. */
export function openNotes(dir: string): void {
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  } catch {
    /* its commands go unnoted */
  }
}

/** The limit went off, or the chat is gone: no more notes, and none kept. */
export function closeNotes(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

/** The notes in a folder (none when it isn't there). */
export function readSessions(dir: string): SessionNote[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const out: SessionNote[] = [];
  for (const n of names) {
    if (!/^\d+$/.test(n)) continue;
    try {
      out.push({ pid: Number(n), at: statSync(join(dir, n)).mtimeMs });
    } catch {
      /* gone */
    }
  }
  return out;
}

/** A note whose session is over. */
export function forgetSession(dir: string, pid: number): void {
  rmSync(join(dir, String(pid)), { force: true });
}
