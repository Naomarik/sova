import type { DelegateOptions } from "../../shared/protocol";

/**
 * Delegate's offer without its subagent marks: a title model obeys only the global policy switch,
 * which the server's `unusable` reasons already carry, so "off for subagents" would be wrong here.
 * (Settings → Summaries on the kit: the title pickers' offer; the old Session titles screen reads it too.)
 */
export function withoutSubagentMarks(options: DelegateOptions | undefined): DelegateOptions | undefined {
  if (!options) return options;
  return { ...options, backends: options.backends.map((b) => ({ ...b, models: b.models?.map(({ denied: _denied, ...m }) => m) ?? null })) };
}
