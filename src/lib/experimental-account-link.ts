import { openSettings } from "./settings-nav";

/** Opens Settings → Accounts at the Antigravity provider part (the link Experimental shows once the switch is saved on). */
export function openAntigravityAccount(): void {
  openSettings("accounts", null, { account: "antigravity" });
}
