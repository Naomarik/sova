// The vis tools' (lookbook, record_tour, show_tour) refused calls: each carries the rules for that op, taken from
// the vis guide's own files (pi-config/extensions/mode/vis/), so each rule lives in exactly one place and the tools'
// declarations stay short stubs pointing at vis_guide.
import { stripVisComments, VIS_FILES } from "../pi-config/extensions/mode/minor.ts";

/** One part of a vis guide file: the `## heading` section (up to the next `## `), or with no heading the
    file's lead (its title and everything before its first `## `). Empty when there is no such file or section. */
export function guideSection(file: string, heading?: string): string {
  const text = stripVisComments(VIS_FILES[file] ?? "").trim();
  const lines = text.split("\n");
  const at = heading === undefined ? 0 : lines.findIndex((l) => l === `## ${heading}`);
  if (at < 0) return "";
  const end = lines.findIndex((l, i) => i > at && l.startsWith("## "));
  return lines.slice(at, end < 0 ? undefined : end).join("\n").trim();
}

/** Where a guide's section is found: the file (a vis_guide name) and its heading. */
export type GuideRef = { file: string; heading?: string };

/** A refused call's message: the refusal itself, then the rules for that op, from the guide. */
export function refusalWithRules(message: string, op: string, refs: readonly GuideRef[]): string {
  const rules = refs.map((r) => guideSection(r.file, r.heading)).filter(Boolean);
  if (!rules.length) return message;
  const names = [...new Set(refs.map((r) => r.file))].join(", ");
  return `${message}\n\nThe rules for ${op} (vis_guide ${names}):\n\n${rules.join("\n\n")}`;
}

/** A tool's own refusal of a call's arguments (never a service's failure): it answers with that op's rules. */
export class Refusal extends Error {}

/** Wraps a tool's execute: a Refusal it throws comes back carrying the rules `refsFor` names for that call. */
export function withRules<T extends (...a: never[]) => Promise<unknown>>(execute: T, label: (params: unknown) => string, refsFor: (params: unknown) => readonly GuideRef[]): T {
  return (async (...args: Parameters<T>) => {
    try {
      return await execute(...args);
    } catch (err) {
      if (!(err instanceof Refusal)) throw err;
      const params = args[1] as unknown;
      throw new Error(refusalWithRules(err.message, label(params), refsFor(params)));
    }
  }) as T;
}
