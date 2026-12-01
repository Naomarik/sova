import { basename } from "node:path";
import type { LinkCopyPort } from "../../shared/link-reach";
import { sensitivePortRefusal } from "../project-services/sensitive";
import { readRegistry, type Registry } from "../project-services/store";

// The ports a localhost link may be carried for: each port of a copy or shared service Sova started, running
// while its registry says the service is wanted running. Never any other port, never the main Sova's own. A
// stopped copy's ports are listed as stopped, and a copy whose data is derived from production with its
// refusal, so the menu can say why.

export const PRODUCTION_REFUSAL = "Derived from production: this copy is never opened from other devices.";

/** Every copy port, from the registry. `ownPorts`: the main Sova's ports, left out. Sorted by port. */
export function copyPorts(reg: Registry, ownPorts: ReadonlySet<number>, refusalOf: (port: number) => string | null = sensitivePortRefusal): LinkCopyPort[] {
  const out = new Map<number, LinkCopyPort>();
  const add = (port: number, running: boolean, name: string): void => {
    if (!Number.isInteger(port) || port <= 0 || ownPorts.has(port)) return;
    // A port two records name (a stopped copy's slot taken again): the running one speaks for it.
    if (out.get(port)?.state === "running" || (out.has(port) && !running)) return;
    out.set(port, { port, state: running ? "running" : "stopped", name, ...(refusalOf(port) ? { refused: PRODUCTION_REFUSAL } : {}) });
  };
  for (const rec of reg.instances)
    for (const [svc, ports] of Object.entries(rec.ports ?? {}))
      for (const port of Object.values(ports ?? {})) add(port, rec.desired?.[svc] === "running", `${rec.branch ?? basename(rec.project)} · ${svc}`);
  for (const sh of reg.shared)
    for (const [svc, ports] of Object.entries(sh.ports ?? {}))
      for (const port of Object.values(ports ?? {})) add(port, sh.desired?.[svc] === "running", `${basename(sh.project)} · ${svc}`);
  return [...out.values()].sort((a, b) => a.port - b.port);
}

/** The same, read now. */
export const currentCopyPorts = (ownPorts: ReadonlySet<number>): LinkCopyPort[] => copyPorts(readRegistry(), ownPorts);
