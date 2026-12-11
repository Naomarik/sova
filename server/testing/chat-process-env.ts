// Test-only: the environments of a hermetic server's running chat processes, on Linux and macOS alike. Never
// imported by product code.
//
// A hermetic server runs its chats with the detached driver (hermetic-server.ts SOVA_CHAT_DRIVER), which records each
// chat process's pid under `<agent dir>/sova/chats/procs/`; each recorded process still running is read live, from
// the process facts (/proc on Linux, `ps -E` on macOS, which has no /proc), so a process that ended, or a record
// left behind, never counts. Only a process whose environment names this agent dir and a chat (SOVA_CHAT_ID) is one.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { processFacts } from "../../pi-config/extensions/process-facts/process-facts.ts";

/** Each running chat process of the server on `agentDir` (never `serverPid` or this process): its environment. */
export function chatProcessEnvs(agentDir: string, serverPid: number): Map<number, Record<string, string>> {
  const out = new Map<number, Record<string, string>>();
  const procs = join(agentDir, "sova", "chats", "procs");
  let files: string[];
  try {
    files = readdirSync(procs).filter((f) => f.endsWith(".json"));
  } catch {
    return out; // no chat started yet
  }
  const facts = processFacts();
  for (const f of files) {
    let pid: number;
    try {
      pid = Number((JSON.parse(readFileSync(join(procs, f), "utf8")) as { pid?: unknown }).pid);
    } catch {
      continue; // removed or being written meanwhile
    }
    if (!Number.isInteger(pid) || pid <= 0 || pid === serverPid || pid === process.pid || out.has(pid)) continue;
    const env = facts.envOf(pid);
    if (!env || env.PI_CODING_AGENT_DIR !== agentDir || !env.SOVA_CHAT_ID) continue; // ended, or not this server's chat
    out.set(pid, env);
  }
  return out;
}
