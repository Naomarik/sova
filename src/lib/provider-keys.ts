/**
 * Settings → Accounts' provider tabs and API keys (§app/provider-keys): the words each key row shows, each tab's
 * mark, the tab Accounts opens on, and the reveal's 30-second hide. DOM- and Solid-free, so the unit tests read
 * the same sentences and run the same timer.
 */
import type { ProviderKeyCheck, ProviderKeyRow, ProviderKeysInfo } from "../../shared/protocol";
import { FIREWORKS_NAME, FIREWORKS_PROVIDER } from "../../shared/fireworks";
import { ofName } from "./model-names";
import { ACCOUNT_TABS, type AccountTab } from "./settings-nav";
import type { InForceOf } from "../../shared/settings-kit/read-point";

export type { ProviderKeyRow, ProviderKeysInfo };
export type ChipTone = "success" | "warn" | "error" | undefined;

/** The tabs' labels, in tab order. */
export const ACCOUNT_TAB_LABELS: Record<AccountTab, string> = {
  claude: "Claude",
  openai: "OpenAI",
  antigravity: "Antigravity",
  "ollama-cloud": "Ollama Cloud",
  deepseek: "DeepSeek",
  zai: "Z.ai",
  fireworks: FIREWORKS_NAME,
  other: "Other provider",
};

/** Where the provider tab last open is kept, in this browser. */
export const ACCOUNT_TAB_STORAGE = "sova.settings.accountsTab";

/** The tab Accounts opens on: the one a link asked for, else the one last open here, else Claude. */
export function initialAccountTab(requested: AccountTab | null | undefined, stored: string | null | undefined): AccountTab {
  if (requested) return requested;
  return ACCOUNT_TABS.find((t) => t === stored) ?? "claude";
}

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

/** A key row's chip (§app.provider-keys/key-tab). A refused paste overrides it until the field is cleared. */
export function chipOf(row: Pick<ProviderKeyRow, "status">, pasteRefused = false): { text: string; tone: ChipTone } {
  if (pasteRefused) return { text: "Key refused", tone: "error" };
  switch (row.status) {
    case "connected":
      return { text: "Connected", tone: "success" };
    case "refused":
      return { text: "Key refused", tone: "error" };
    case "unchecked":
      return { text: "Not checked yet", tone: "warn" };
    case "saved":
      return { text: "Saved, not checked", tone: undefined };
    default:
      return { text: "No key", tone: undefined };
  }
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

/** What a tab's mark says, for its dot's tone and its accessible name ("DeepSeek: Connected"). */
export function tabMark(tab: AccountTab, info: ProviderKeysInfo | undefined): { tone: ChipTone; words: string } {
  if (!info) return { tone: undefined, words: "" };
  const rowOf = (provider: string) => info.rows.find((r) => r.provider === provider);
  const signed = (on: boolean, provider: string): { tone: ChipTone; words: string } => {
    if (on) return { tone: "success", words: "Signed in" };
    const r = rowOf(provider);
    return r && r.status !== "nokey" ? { tone: chipOf(r).tone, words: `API key: ${chipOf(r).text}` } : { tone: undefined, words: "Not signed in" };
  };
  if (tab === "claude") return signed(info.signIns.claude, "anthropic");
  if (tab === "openai") return signed(info.signIns.openai, "openai");
  if (tab === "other") {
    const n = info.rows.filter((r) => r.tab === "other" && r.saved).length;
    return n ? { tone: undefined, words: `${n} ${n === 1 ? "key" : "keys"} saved` } : { tone: undefined, words: "No key" };
  }
  const r = rowOf(tab);
  if (!r) return { tone: undefined, words: "" };
  const c = chipOf(r);
  return { tone: c.tone, words: c.text };
}

