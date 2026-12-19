/**
 * Settings → Accounts' R1 named states (src/lib/settings-kit-r1-accounts.test.ts). Test-only: the app imports nothing
 * from here. It re-exports the rebuilt screen's words, editor, actions and facts and adds the states the kit's own
 * states do not reach: the loaded parts (Claude logins and pool, moved logins, the add-login steps, each key row's
 * statuses and confirm, the OpenAI sign-in steps, Antigravity's standings and usage).
 */
export { ACCOUNTS_ACTIONS, ACCOUNTS_EDITORS, ACCOUNTS_FACTS, ACCOUNTS_WORDS, accountsLive, accountsScreenState } from "../components/AccountsSettings";
