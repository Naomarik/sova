import { LOGIN_CONTEXT_ENV } from "../pi-config/extensions/claude-code/accounts.ts";
import { loginContextForCwd } from "./projects/claude-login";
import { reservationContext } from "./login-reservations";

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
 * `chatId` (with `parentOf`, a worker's chat → its parent's) adds, while login reservations are on, who started the
 * chat at the top of its chain and the server's last good reservations record (§app.claude-logins/reserved-chats).
 */
export function loginContextEnv(cwd: string, chatId?: string, parentOf?: (id: string) => string | undefined): Record<string, string> {
  try {
    const base = loginContextForCwd(cwd);
    const reserved = chatId ? reservationContext(chatId, parentOf) : undefined;
    const ctx = reserved ? { ...base, ...reserved } : base;
    return ctx ? { [LOGIN_CONTEXT_ENV]: JSON.stringify(ctx) } : {};
  } catch (err) {
    console.warn(`[claude-login] no project login for ${cwd}: ${err instanceof Error ? err.message : String(err)}`);
    return {};
  }
}
