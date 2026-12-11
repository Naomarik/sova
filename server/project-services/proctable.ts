import { lsofPortOwner, processFacts, procfsTable, procPortOwner, psTable, realSyncExec, type PortOwner, type ProcEntry, type ProcTable, type SyncExec } from "../../pi-config/extensions/process-facts/process-facts.ts";

/**
 * The host's process table, as the detached driver needs it (§app.project-services/supervisor):
 * from /proc on Linux, else from `ps`, so the driver runs on macOS and the other Unixes too. Both
 * answer the same questions; /proc answers them more precisely (a clock-tick start time, and the
 * session of every process), and `ps` falls back where a platform's `ps` lacks a column. The reads
 * themselves live in pi-config/extensions/process-facts/process-facts.ts (one module, shared with the
 * Claude Code extension); this file adds what the driver builds on them.
 */
export { lsofPortOwner, parseLsofListen, parsePs, procfsTable, procReadEnv, psTable, realSyncExec, type ProcEntry, type ProcTable, type SyncExec } from "../../pi-config/extensions/process-facts/process-facts.ts";

/** This host's table: /proc where it is readable, else `ps` (the unit tier's in-process stand-in where
    it can't run, see process-facts.ts). With a platform or `exec` given (tests), that one's. */
export function hostProcTable(platform?: NodeJS.Platform, exec?: SyncExec): ProcTable {
  if (platform === undefined && exec === undefined) return processFacts().table;
  return (platform ?? process.platform) === "linux" && procfsTable.get(process.pid) ? procfsTable : psTable(exec ?? realSyncExec);
}

/**
 * The live processes of the unit whose leader (a session leader, so also its group's) is `leader`
 * (pure). With real session ids, every process of its session, process groups inside it included.
 * Without them, the leader's process tree, and every process in a group a member created (so a
 * grandchild whose parent died still counts). A process that starts a session of its own escapes
 * both; without session ids, so does an orphan in a group of its own.
 */
export function unitMembers(entries: ProcEntry[], leader: number, sessions: boolean): number[] {
  if (sessions) return entries.filter((e) => e.sid === leader && !e.zombie).map((e) => e.pid);
  const set = new Set<number>(entries.filter((e) => e.pid === leader || e.pgid === leader).map((e) => e.pid));
  for (let grew = true; grew; ) {
    grew = false;
    for (const e of entries)
      if (!set.has(e.pid) && (set.has(e.ppid) || set.has(e.pgid))) {
        set.add(e.pid);
        grew = true;
      }
  }
  return entries.filter((e) => set.has(e.pid) && !e.zombie).map((e) => e.pid);
}

/** Who listens on `port` on this host: from /proc on Linux, else from `lsof`. With a platform or `exec` given
    (tests), that one's. */
export function hostPortOwner(port: number, platform?: NodeJS.Platform, exec?: SyncExec): PortOwner {
  if (platform === undefined && exec === undefined) return processFacts().portOwner(port);
  return (platform ?? process.platform) === "linux" ? procPortOwner(port) : lsofPortOwner(port, exec ?? realSyncExec);
}
