/**
 * Settings → Models' pure view rules: a provider's display word, which provider groups are listed, what a provider's
 * count says, the search match, and the account words beside a group (addition #16, in Accounts' own words). No DOM,
 * no Solid: the editor, its views and the tests read the same rules.
 */
import type { ClaudeAccountsInfo, FireworksCheckStatus, FireworksModelState, ModelInfo, ProviderKeysInfo } from "../../shared/protocol";
import { CLAUDE_CODE_PROVIDER, enabledCount, modelEnabled, providerEnabled, type ModelPolicy } from "./model-policy";
import { FIREWORKS_PROVIDER, providerWord } from "../../shared/fireworks";
import { matchesWords } from "./model-names";
import { refusedModels, unansweredModels } from "./fireworks-check";
import { chipOf } from "./provider-keys";
import { clockTime } from "./format";
import type { ProviderGroup } from "./provider-groups";

/** A provider as this screen names it: Claude Code's own backend reads "Claude Code"; Fireworks its name; else its id. */
export const providerName = (provider: string): string =>
  provider === CLAUDE_CODE_PROVIDER ? "Claude Code" : providerWord(provider);

/** What a provider group says about itself: "<n> of <m> on", "Off · <m> models", its note, or "No models to offer". */
export function providerCountText(group: ProviderGroup, policy: ModelPolicy, listed: readonly ModelInfo[], fireworksHasKey: boolean): string {
  if (group.note) return group.provider === FIREWORKS_PROVIDER && fireworksHasKey ? "No models to offer" : group.note;
  if (!providerEnabled(policy, group.provider)) return `Off · ${listed.length} ${listed.length === 1 ? "model" : "models"}`;
  return `${enabledCount(policy, [...listed])} of ${listed.length} on`;
}

/** "lowered to 4 until 3:12 PM" while a 429 lowered the provider's limit (the saved number is unchanged). */
export const loweredNote = (lowered: { limit: number; until: number } | undefined): string | undefined =>
  lowered ? `lowered to ${lowered.limit} until ${clockTime(lowered.until)}` : undefined;

/** The provider's count and, while a rate limit lowered its limit, that note after it. */
export function providerMetaText(group: ProviderGroup, policy: ModelPolicy, listed: readonly ModelInfo[], fireworksHasKey: boolean, lowered: string | undefined): string {
  const count = providerCountText(group, policy, listed, fireworksHasKey);
  return lowered ? `${count} · ${lowered}` : count;
}

/** The models without switches that `words` finds; `all` when the search named the provider itself. */
export function fireworksUnoffered(check: FireworksCheckStatus | null, words: readonly string[], all: boolean): { refused: FireworksModelState[]; unanswered: FireworksModelState[] } {
  const keep = (m: FireworksModelState) => all || matchesWords(m, words);
  return { refused: refusedModels(check ?? undefined).filter(keep), unanswered: unansweredModels(check ?? undefined).filter(keep) };
}

/** Whether a group and its models answer the search words: the provider's id, or a model's ref or name. */
export function groupMatches(group: ProviderGroup, words: readonly string[]): { hit: boolean; provider: boolean; models: ModelInfo[] } {
  const hitProvider = words.every((t) => group.provider.includes(t));
  const hits = group.models.filter((m) => matchesWords(m, words));
  return { hit: hitProvider || hits.length > 0, provider: hitProvider, models: hitProvider ? group.models : hits };
}

/**
 * The provider's account state in today's Accounts words (additions #16): a key row's own chip ("Connected", "Key
 * refused", "Not checked yet", "Saved, not checked", "No key"), or Claude Code's login standing ("Ready", "Off",
 * "Sign in again", "Limited until …", "Not signed in"). Undefined when Accounts knows nothing of the provider.
 */
export function accountWords(provider: string, keys: ProviderKeysInfo | null, claude: ClaudeAccountsInfo | null): string | undefined {
  if (provider === CLAUDE_CODE_PROVIDER || provider === "claude") {
    if (!claude) return undefined;
    const login = claude.logins.find((l) => l.id === "default") ?? claude.logins[0];
    if (!login) return undefined;
    if (!login.signedIn) return "Not signed in";
    if (login.standing.state === "auth") return "Sign in again";
    if (login.standing.state === "limited") return `Limited until ${clockTime(login.standing.until)}`;
    return login.enabled ? "Ready" : "Off";
  }
  const row = keys?.rows.find((r) => r.provider === provider);
  if (row) return chipOf(row).text;
  if (provider === "openai" && keys?.signIns.openai) return "Signed in";
  return undefined;
}

/** Every provider's account words on the group header: nothing when Accounts' answer hasn't landed. */
export const accountFor = (provider: string, keys: ProviderKeysInfo | null, claude: ClaudeAccountsInfo | null): string | undefined =>
  keys === null && claude === null ? undefined : accountWords(provider, keys, claude);
