/** The count phrase a checked mark carries: "1 difference not settled", "2 differences not settled". N counts every open difference on the card, an answered one not applied before a bare landing included. */
export function differencesNotSettled(count: number): string {
  const n = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return `${n} difference${n === 1 ? "" : "s"} not settled`;
}

/** The line a chat writes with its done mark for differences left open: "checked; 2 differences not settled". */
export function checkedMarkLine(count: number): string {
  return `checked; ${differencesNotSettled(count)}`;
}

/**
 * The line a chat gave with its done mark, when it says the work was checked ("checked; 2 differences not settled",
 * §chat.worktrees/ready-to-land): shown as a sentence of its own, never as something not checked. Undefined for every
 * other line. The rows (src/lib/ready-mark.ts) and the mark's answer (server/ready-to-land.ts) read this one rule; the
 * count phrase is built in one place (differencesNotSettled / checkedMarkLine).
 */
export function checkedLine(said: string): string | undefined {
  const line = said.trim();
  return line.startsWith("checked;") ? `C${line.slice(1)}` : undefined;
}
