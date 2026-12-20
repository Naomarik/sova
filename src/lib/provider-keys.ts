/**
 * Settings → Accounts' provider tabs and API keys (§app/provider-keys): the words each key row shows, each tab's
 * mark, the tab Accounts opens on, and the reveal's 30-second hide. DOM- and Solid-free, so the unit tests read
 * the same sentences and run the same timer.
 */
import type { ProviderKeyRow } from "../../shared/protocol";
import { FIREWORKS_PROVIDER } from "../../shared/fireworks";
import type { InForceOf } from "../../shared/settings-kit/read-point";
import { ofName } from "./model-names";
import { ACCOUNT_TAB_STORAGE } from "./provider-keys-view";
import { ACCOUNT_TABS } from "./settings-nav";
/**
 * The browser store's one read point (rule R3, `browser-accounts-tab`): the provider part this browser opens on,
 * read afresh from localStorage (a missing or refused stored value is the default, Claude).
 */
export function accountsTabInForce(): InForceOf<"accounts.tab"> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(ACCOUNT_TAB_STORAGE);
  } catch {
    raw = null;
  }
  const stored = ACCOUNT_TABS.find((t) => t === raw);
  return { "accounts.tab": { value: stored ?? "claude", why: stored ? "stored" : "default", stored } };
}

/** The inline question before Remove (§app.provider-keys/remove). */
export function removeQuestion(row: Pick<ProviderKeyRow, "name">, meshSharesLogins: boolean): string {
  return meshSharesLogins ? `Remove the ${row.name} key here and on your mesh computers?` : `Remove the ${row.name} key from this computer?`;
}

/** Remove Key's confirmation, as the row shows it above Cancel and Remove Key: the question, then what else Remove does. */
export function removeConfirmText(row: Pick<ProviderKeyRow, "provider" | "name" | "envSet" | "envName">, meshSharesLogins: boolean): string {
  return `${removeQuestion(row, meshSharesLogins)} ${removeDetail(row)}`;
}

/** What else Remove does: the models leave the menu, unless the environment's key still serves the provider.
    Fireworks' leave either way: the environment's is another key, and its own models are checked first. */
export function removeDetail(row: Pick<ProviderKeyRow, "provider" | "name" | "envSet" | "envName">): string {
  if (row.provider === FIREWORKS_PROVIDER && row.envSet)
    return `${ofName(row.name)} models leave the model menu. ${row.envName ?? "The environment's key"} takes over, and the models it can use join once they are checked.`;
  return row.envSet
    ? `${row.envName ?? "The environment's key"} still serves ${row.name}, so its models stay in the model menu.`
    : `${ofName(row.name)} models leave the model menu until a key is saved again.`;
}

export { ACCOUNT_TAB_LABELS, ACCOUNT_TAB_STORAGE, initialAccountTab, chipOf, tabMark, type ChipTone } from "./provider-keys-view";
