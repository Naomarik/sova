/**
 * Whether this code runs on an extension's page, inside the drawing module (src/drawing/drawing.tsx), rather than in
 * Sova's own. The module is a bundle of its own, so the one flag is that page's alone; Sova's page never sets it.
 * Out there a link is never handed to the user's browser and no copy is made reachable (the server refuses both to an
 * extension's page), and nothing is written to the storage Sova's page keeps on the same origin. DOM- and Solid-free.
 */
let outside = false;

export const outsideSova = (): boolean => outside;

/** Called once, by the drawing module. `on: false` is for tests. */
export function setOutsideSova(on = true): void {
  outside = on;
}

/** The tab's storage for what a drawing remembers; null where there is none, or it is Sova's and not this page's. */
export function drawingStorage(): Storage | null {
  if (outside) return null;
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}
