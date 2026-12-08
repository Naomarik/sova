/**
 * Which process listens on a TCP port of this host, and the folder it runs from
 * (§app.project-overseer/previews): the overseer may preview only a port a process of one of the
 * project's coding sessions' worktrees serves, and a preview with no recorded session is matched to
 * one by it. Linux only, from /proc (this user's own processes: another user's fds can't be read,
 * so such a listener reads as unknown). Elsewhere every answer is `unknown`. The reading lives in
 * pi-config/extensions/process-facts/process-facts.ts, with Sova's other process facts.
 */
export {
  listeningInodes,
  listeningPortTable,
  procPortOwner as portOwner,
  type PortOwner,
  type ProcFs,
} from "../pi-config/extensions/process-facts/process-facts.ts";
