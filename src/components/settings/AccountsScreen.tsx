import { AccountsSettings } from "../AccountsSettings";

/** The Accounts screen: its sign-ins and keys on the Settings kit (src/components/AccountsSettings.tsx). Mounted
    only while its tab is open: the parts read their endpoints when first opened, and closing Settings cancels a
    sign-in still waiting for its code. */
export function AccountsScreen() {
  return <AccountsSettings />;
}
