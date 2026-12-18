import { readAccountsAt, accountPaths } from "../pi-config/extensions/subagents/builtin-profiles.ts";
import { ClaudeLogins } from "../pi-config/extensions/claude-code/accounts.ts";
import { claudeExecutable } from "../pi-config/extensions/claude-code/claude-executable.ts";
import { setupOf, type AccountSetup } from "../shared/account-setup";
import { antigravityInfo, checkAntigravity } from "./antigravity/status";
import { claudeLoggedIn } from "./claude-status";
import { poolAgent } from "./claude-pool";
import { offeredProviders } from "./models";
import { agentRoot } from "./state-root";

/** What the answer is made of; a test gives its own. */
export interface AccountSetupSources {
  /** The providers pi offers models of; throws or null when the list couldn't be read. */
  providers(): Promise<readonly string[] | null>;
  /** The Claude program's path, or null. */
  program(): string | null;
  /** A Claude login's files hold a token, and a chat started on this page runs on it (claudeLoginHere). */
  login(): boolean | null;
  /** A login of the mesh pool this device can borrow. */
  borrowable(): boolean;
  /** Claude Code's own answer (an environment token, a cloud provider); null when it gave none. */
  asked(program: string): Promise<boolean | null>;
  /** Antigravity is switched on and signed in; null while it hasn't said. */
  antigravity(): boolean | null;
}

/** How old Antigravity's last answer may be before it is asked again, while it isn't signed in. */
const ANTIGRAVITY_ASK_MS = 60_000;

/** What Antigravity last said of its sign-in. One that isn't signed in is asked again behind this answer, so a sign-in in its own program shows. */
export function antigravitySignedIn(info = antigravityInfo(), ask: () => unknown = checkAntigravity, now = Date.now()): boolean | null {
  if (!info.enabled) return false;
  if (info.status?.state === "signed-in") return true;
  if (!info.checking && now - (info.status?.checkedAt ?? 0) >= ANTIGRAVITY_ASK_MS) void ask();
  return !info.status || info.status.state === "error" ? null : false;
}

/** Who started a chat of this Sova's own page, as reservations name it (login-reservations.ts). */
const THIS_PAGE = "operator";

/**
 * Whether a Claude login here is signed in that a chat started on this page runs on: a login reserved for a group of
 * computers counts only where that group lists this page. Null: signing in would not help, so nothing is claimed: this
 * page's chats run only on logins reserved for them and none is signed in, or the reservations can't be read and every
 * chat is refused. The chat says which.
 */
export function claudeLoginHere(agentDir = agentRoot(), env: NodeJS.ProcessEnv = process.env): boolean | null {
  const logins = new ClaudeLogins({ agentDir, env });
  const ctx = { starter: THIS_PAGE };
  const rules = logins.rules(ctx);
  if (rules.kind === "closed") return null;
  const mine = rules.kind === "off" ? null : new Set(logins.walk(logins.accounts(), ctx, rules));
  // The built-in Claude profile's reading, unmemoized: a sign-in shows at once.
  if (readAccountsAt(accountPaths(agentDir, env), process.platform, (id) => !mine || mine.has(id)).claude) return true;
  return logins.bound(ctx, rules) ? null : false;
}

const attempt = <T>(fn: () => T, otherwise: T): T => {
  try {
    return fn();
  } catch {
    return otherwise;
  }
};

/** The sources the server answers from; exported for the settings proof, which stands in for the outer ones. */
export const accountSetupSources: AccountSetupSources = {
  providers: offeredProviders,
  program: () => attempt<string | null>(() => claudeExecutable(), null),
  login: () => claudeLoginHere(),
  borrowable: () => {
    const pool = poolAgent()?.view();
    return !!pool && !pool.apiKeysOnly && pool.logins.some((l) => !l.holder.access);
  },
  asked: claudeLoggedIn,
  antigravity: () => antigravitySignedIn(),
};

/**
 * Whether an account here can answer (shared/account-setup.ts has the rule). Read afresh each time: the Claude program
 * is looked up now, so one installed meanwhile counts with no restart. Claude Code is asked only when no login's files
 * say it is signed in.
 */
export async function accountSetup(from: AccountSetupSources = accountSetupSources): Promise<AccountSetup> {
  const program = from.program();
  const signedIn = async (): Promise<boolean | null> => {
    const here = attempt(() => from.login(), false);
    if (here !== false) return here;
    if (attempt(() => from.borrowable(), false)) return true;
    return program ? from.asked(program).catch(() => null) : false;
  };
  const [providers, claude] = await Promise.all([from.providers().catch(() => null), signedIn()]);
  return setupOf(providers, { program: program !== null, signedIn: claude }, attempt(() => from.antigravity(), null));
}
