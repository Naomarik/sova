// Whether an account here can answer a chat (Settings → Accounts' sign-ins and keys, the environment, models.json):
// what the overview's setup card, a chat's Send and the Claude tab's Add Login all read. The server, the page and tests
// share it.
import { ANTIGRAVITY_PROVIDER } from "./antigravity";

/** GET /api/settings/accounts/setup. */
export interface AccountSetup {
  /** An account works here; none does; or something couldn't be read, which never reads as none. */
  connected: "yes" | "no" | "unknown";
  claude: {
    /** The Claude program is on this computer, looked up at this read. */
    program: boolean;
    /** Claude has a login to run on; null: Claude Code didn't say. False with no program and no login. */
    signedIn: boolean | null;
  };
}

/** The provider Claude Code's models are registered under. They are always listed, with or without an account. */
export const CLAUDE_CODE_PROVIDER = "claude-code-cli";

/** Anthropic's own installer: user folder, no admin rights. */
export const CLAUDE_INSTALL_COMMAND = "curl -fsSL https://claude.ai/install.sh | bash";

/** Why a Claude sign-in can't start, and what to do; the command follows it. */
export const CLAUDE_MISSING = "Signing in to Claude needs Claude Code, which isn't installed here.";

/**
 * Whether a provider being listed means an account: pi lists one only with a credential it holds (a sign-in, a saved or
 * environment key, a models.json provider). Not the two Sova registers with a placeholder for a program that has its own
 * sign-in: Claude Code, listed always, and Antigravity, listed while its switch is on.
 */
export const listedIsConnected = (provider: string): boolean => provider !== CLAUDE_CODE_PROVIDER && provider !== ANTIGRAVITY_PROVIDER;

/**
 * The rule. `providers`: the providers pi offers models of, or null when that list couldn't be read. Claude counts when
 * its program is here and it has a login; `antigravity`: switched on and signed in, or null when it didn't say.
 */
export function setupOf(providers: readonly string[] | null, claude: AccountSetup["claude"], antigravity: boolean | null = false): AccountSetup {
  const parts = [providers?.some(listedIsConnected) ?? null, claude.program ? claude.signedIn : false, antigravity];
  return { connected: parts.includes(true) ? "yes" : parts.includes(null) ? "unknown" : "no", claude };
}

/** Why a chat on `model` can't send: no account at all, or Claude's model with no Claude to run it. Null: it can, or nobody knows. */
export type SendBlock = "no-account" | "claude-missing" | "claude-signed-out";
export function sendBlock(setup: AccountSetup | null, model: string | null | undefined): SendBlock | null {
  if (!setup) return null;
  if (setup.connected === "no") return "no-account";
  if (!model?.startsWith(`${CLAUDE_CODE_PROVIDER}/`)) return null;
  if (!setup.claude.program) return "claude-missing";
  return setup.claude.signedIn === false ? "claude-signed-out" : null;
}
