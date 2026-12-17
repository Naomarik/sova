// Is whoever starts Sova here new to it? Decided once, at the top of the first server start on this computer, before
// anything writes the state root, and remembered in mode-first.json beside mode.json either way. A new user's chats
// start in Delegate with align and visuals on until they choose otherwise; someone who used Sova before keeps the modes
// they start in today, including one who never chose any.
import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createFileExclusive } from "./state-file";
import { FIRST_MODES_FILE_NAME, firstModesRecord } from "../pi-config/extensions/mode/state.ts";
import { agentRoot } from "./state-root";

/** `SOVA_NEW_USER_MODES=off`: nothing is decided or written (tests and throwaway servers). A mode-first.json already there still counts. */
export const NEW_USER_MODES_ENV = "SOVA_NEW_USER_MODES";

/** What only Sova, or someone using it, writes: in the agent dir, then in its state root. */
const AGENT_FILES = ["mode.json", "subagent-profiles.json", "subagent-profiles-default.json"];
const STATE_FILES = [
  "default-profile.json", "session-profiles.json", "defaults.json",
  "server-running.json", // a server ran here
  "chats", "web-sessions.json", "owned-writes.json", // records of chats it ran, started or wrote to
];

/** There, or there but unreadable: a doubt counts as there, so nobody's starting modes change by mistake. */
function present(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return code !== "ENOENT" && code !== "ENOTDIR";
  }
}

/** Another subagent profile file (a copy set aside, a backup). */
function otherProfileFile(dir: string): string | undefined {
  try {
    return readdirSync(dir).find((name) => /^subagent-profiles.*\.json/.test(name));
  } catch {
    return undefined;
  }
}

/**
 * What shows someone used Sova here before, or null for a new user. Not proof by themselves, so never counted: the state
 * folder, its auth-token missing (signing browsers out deletes it) or there, app-server.log (`sova app` makes it before the
 * first start) and pi's own sessions (a pi terminal has no modes).
 */
export function usedBefore(agentDir: string): string | null {
  const file = [...AGENT_FILES.map((f) => join(agentDir, f)), ...STATE_FILES.map((f) => join(agentDir, "sova", f))].find(present);
  if (file) return file;
  const other = otherProfileFile(agentDir);
  return other ? join(agentDir, other) : null;
}

/** Decide, unless it was decided already or is switched off. Never throws: a failure leaves the modes as they are today. */
export function decideNewUser(agentDir = agentRoot(), env: NodeJS.ProcessEnv = process.env): "new" | "existing" | "decided" | "off" {
  if (env[NEW_USER_MODES_ENV] === "off") return "off";
  const file = join(agentDir, FIRST_MODES_FILE_NAME);
  if (present(file)) return "decided";
  const isNew = usedBefore(agentDir) === null;
  try {
    createFileExclusive(file, `${JSON.stringify(firstModesRecord(isNew), null, 2)}\n`);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return "decided";
    console.warn(`[server] ${FIRST_MODES_FILE_NAME} not written: ${err instanceof Error ? err.message : String(err)}`);
  }
  return isNew ? "new" : "existing";
}
