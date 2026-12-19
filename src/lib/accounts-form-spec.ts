/** Settings → Accounts' static form spec (the page's form is makeAccountsForm; the R2 suite and the proof use this). */
import type { FormSpec, ScreenForm, SettingIdsOf } from "../../shared/settings-kit";
import { readAccounts, createAccountsLive } from "./settings-forms/accounts";

type Ids = SettingIdsOf<"accounts">;

export const ACCOUNTS_FORM: FormSpec<Ids> & { readonly screen: "accounts" } = {
  screen: "accounts",
  label: "Accounts",
  save: "immediate",
  settings: [
    "accounts.claude-logins",
    "accounts.claude-order",
    "accounts.pool-keeper",
    "accounts.pool-order",
    "accounts.pool-logins",
    "accounts.api-keys",
    "accounts.tab",
  ],
  read: async (t) => {
    const { plainCells } = await import("./settings-kit/cells");
    return readAccounts(t, createAccountsLive(plainCells), true);
  },
  write: async (t, next, fresh) => (await import("./accounts-write")).writeAccounts(t, next, fresh, null, null),
};

export const FORMS: readonly ScreenForm<"accounts">[] = [ACCOUNTS_FORM];
