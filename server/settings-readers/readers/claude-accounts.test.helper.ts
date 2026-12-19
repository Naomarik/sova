// The registry is read through its resolver, which every Claude spawn and every view of which login runs makes anew.
import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "pi-config/extensions/claude-code/accounts", names: ["readAccounts", "ClaudeLogins", "hostLogins", "loginEnabled", "deviceEntry", "deviceOrder"] },
    { module: "pi-config/extensions/subagents/builtin-profiles", names: ["readAccountsAt"] },
  ];
