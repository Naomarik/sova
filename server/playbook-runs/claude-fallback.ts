/**
 * A playbook's listed Claude model the installed Claude Code doesn't have (its table read dropped it):
 * the card says so and moves to that family's newest one it has (§chat.playbooks/model-order: nothing
 * is swapped silently). Pure over the catalog's view; no table read, nothing missing.
 */
import { shippedClaudeId } from "../../pi-config/extensions/claude-code/catalog.ts";
import type { WorkerChoice } from "../../shared/protocol";

/** The rest of the card's sentence after the model's name: "Opus 5.6 · Claude Code needs a newer Claude Code, so Opus 5.5 · Claude Code". */
export const NOT_IN_CLAUDE_CODE = "needs a newer Claude Code";

const standIn = (c: WorkerChoice): WorkerChoice | null => {
  if (c.backend !== "claude-code") return null;
  const model = shippedClaudeId(c.model);
  return model === c.model ? null : { ...c, model };
};

/** Why a listed model can't run here because Claude Code lacks it; null otherwise. */
export function claudeMissing(c: WorkerChoice): string | null {
  return standIn(c) ? NOT_IN_CLAUDE_CODE : null;
}

/** The list with each missing Claude model followed by its stand-in (unless the list already has it). */
export function withClaudeStandIns(list: readonly WorkerChoice[]): WorkerChoice[] {
  const out: WorkerChoice[] = [];
  for (const c of list) {
    out.push(c);
    const s = standIn(c);
    if (s && !list.some((x) => x.backend === s.backend && x.model === s.model) && !out.some((x) => x.backend === s.backend && x.model === s.model)) out.push(s);
  }
  return out;
}
