/**
 * The line a chat gave with its done mark, when it says the work was checked ("checked; 2 differences not answered",
 * §chat.worktrees/ready-to-land): shown as a sentence of its own, never as something not checked. Undefined for every
 * other line. The rows (src/lib/ready-mark.ts) and the mark's answer (server/ready-to-land.ts) read this one rule.
 */
export function checkedLine(said: string): string | undefined {
  const line = said.trim();
  return line.startsWith("checked;") ? `C${line.slice(1)}` : undefined;
}
