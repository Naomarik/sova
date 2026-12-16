import { resolve } from "node:path";
import { LOGIN_CONTEXT_ENV, type ClaudeLoginContext } from "../pi-config/extensions/claude-code/accounts.ts";
import { loginContextForCwd } from "./projects/claude-login";
import { reservationContext } from "./login-reservations";
import { canonicalPath } from "./paths";
import { agentRoot } from "./state-root";

/**
 * The variable a chat process starts with (§app.claude-logins/project-login): its project's Claude login
 * and the logins saved for other work, as accounts.ts loginContextFromEnv reads it. Empty when there is
 * nothing to hand over, or when it can't be worked out (the chat then keeps this computer's order).
 */
/** `env` without the login context: only the server hands it over, never a worker's loadout. */
export function withoutLoginContext(env: Record<string, string> | undefined): Record<string, string> {
  if (!env || !(LOGIN_CONTEXT_ENV in env)) return env ?? {};
  const { [LOGIN_CONTEXT_ENV]: _dropped, ...rest } = env;
  return rest;
}

/**
 * `chatId` (with `parentOf`, a worker's chat → its parent's) adds, once login reservations are set up, who started the
 * chat at the top of its chain and the server's last good reservations record (§app.claude-logins/reserved-chats).
 * `workerDir`: the agent dir its process runs on; another than the server's, it is told where the server's record is.
 * Either part failing never costs the other.
 */
export function loginContextEnv(cwd: string, chatId?: string, parentOf?: (id: string) => string | undefined, workerDir?: string | null): Record<string, string> {
  let project: ClaudeLoginContext | undefined;
  try {
    project = loginContextForCwd(cwd);
  } catch (err) {
    console.warn(`[claude-login] no project login for ${cwd}: ${why(err)}`);
  }
  const ctx = { ...project, ...(chatId ? reservedPart(chatId, parentOf, workerDir) : {}) };
  return Object.keys(ctx).length ? { [LOGIN_CONTEXT_ENV]: JSON.stringify(ctx) } : {};
}

const why = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The login reservations' part; whatever fails in it, the chat is told its starter can't be read, never that it has none. */
function reservedPart(chatId: string, parentOf: ((id: string) => string | undefined) | undefined, workerDir: string | null | undefined): ClaudeLoginContext {
  try {
    const reserved = reservationContext(chatId, parentOf);
    if (!reserved) return {};
    const serverDir = workerDir ? canonicalPath(agentRoot()) : undefined;
    return { ...reserved, ...(serverDir && canonicalPath(workerDir!) !== serverDir ? { serverDir } : {}) };
  } catch (err) {
    console.warn(`[claude-login] ${chatId} starts with no Claude turns: ${why(err)}`);
    return { starterUnreadable: true, ...(workerDir ? { serverDir: resolve(agentRoot()) } : {}) };
  }
}
