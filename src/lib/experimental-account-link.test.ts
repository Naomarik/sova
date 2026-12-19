// Run: pnpm test -- src/lib/experimental-account-link.test.ts
// Experimental's "Antigravity Account" link (J-153): it opens Settings → Accounts at the Antigravity provider part.
import assert from "node:assert/strict";
import { test } from "node:test";
import { openAntigravityAccount } from "./experimental-account-link";
import { accountTabRequest, closeSettings, settingsOpenAt } from "./settings-nav";

test("Antigravity Account opens Accounts at the Antigravity provider part", () => {
  closeSettings();
  openAntigravityAccount();
  assert.equal(settingsOpenAt(), "accounts");
  assert.equal(accountTabRequest(), "antigravity");
  closeSettings();
  assert.equal(settingsOpenAt(), null);
  assert.equal(accountTabRequest(), null);
});
