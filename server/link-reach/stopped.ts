// The project engine tells the link carrier (server/link-reach/carry.ts) when a copy's service stops, so a port
// carried to another network for a localhost link is let go at once. Kept apart so the engine imports nothing
// of the carrier; nothing is told until the server starts the carrier.

let hook: ((ports: number[]) => void) | null = null;

export function setPortsStoppedHook(fn: ((ports: number[]) => void) | null): void {
  hook = fn;
}

/** A service of a copy (or a shared service) stopped: these were its ports. Never throws. */
export function portsStopped(ports: readonly number[]): void {
  if (!hook || !ports.length) return;
  try {
    hook([...ports]);
  } catch (err) {
    console.warn(`[link-reach] stop note failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}
