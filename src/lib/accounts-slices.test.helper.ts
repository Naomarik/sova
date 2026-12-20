/** Test-side: the provider slices handed to createAccountsScreen directly (the app loads them with the parts). */
import type { AccountPart, PartSlice } from "./accounts-runtime";
import * as claudeSlice from "./accounts-slice-claude";
import * as openaiSlice from "./accounts-slice-openai";
import * as antiSlice from "./accounts-slice-antigravity";
import * as keysSlice from "./accounts-slice-keys";
import * as fwSlice from "./accounts-slice-fireworks";

const keys = { keyActionFor: keysSlice.keyActionFor, maybeFirstOpenKey: keysSlice.maybeFirstOpenKey, keyTestRun: keysSlice.keyTestRun, keyRemoveRun: keysSlice.keyRemoveRun, keyShowRun: keysSlice.keyShowRun, keyCopyRun: keysSlice.keyCopyRun };
export const TEST_SLICES: Record<AccountPart, PartSlice> = {
  claude: { ...claudeSlice, ...keys },
  openai: { ...openaiSlice, ...keys },
  antigravity: { ...antiSlice },
  "ollama-cloud": { ...keys },
  deepseek: { ...keys },
  zai: { ...keys },
  fireworks: { ...fwSlice, ...keys },
  other: { ...keys },
};
