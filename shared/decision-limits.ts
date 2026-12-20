/**
 * Settings → Decisions' limits, read by the form (src/lib/decision-form.ts, the kit's decisions.jev-key row) and
 * the save (server/decide-settings.ts, server/decide-secret.ts), refused in the same words (shared/form-rules.ts).
 */
import type { CustomRule } from "./form-rules";

/** The most folders the server keeps. */
export const MAX_EXCLUSIONS = 100;

/** The exclusion lines as saved: trimmed, blanks dropped, duplicates once, in typed order. */
export const parseExclusions = (text: string): string[] => [...new Set(text.split("\n").map((l) => l.trim()).filter(Boolean))];

/** The Folders box, one per line: at most MAX_EXCLUSIONS, each absolute or under `~/`. */
export const EXCLUSIONS_RULE: CustomRule = {
  kind: "custom",
  label: "Folders",
  issue(text) {
    const list = parseExclusions(text);
    if (list.length > MAX_EXCLUSIONS) return `That's ${list.length} folders. Use at most ${MAX_EXCLUSIONS}.`;
    const bad = list.find((p) => !(p.startsWith("/") || p === "~" || p.startsWith("~/")));
    return bad === undefined ? null : `"${bad}" isn't a full path. Start it with / or ~/.`;
  },
};

/** One stored exclusion as Decisions reads it: absolute or `~/`-relative, at most 1024 characters, no trailing slash; null when unusable. */
export function cleanExclusion(v: unknown): string | null {
  if (typeof v !== "string") return null;
  let p = v.trim();
  if (!p || p.length > 1024 || !(p.startsWith("/") || p === "~" || p.startsWith("~/"))) return null;
  while (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
  return p;
}

/** A stored exclusion list as Decisions reads it: the usable ones, each once, at most MAX_EXCLUSIONS; anything but a list reads as none. */
export const storedExclusions = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.map(cleanExclusion).filter((p): p is string => !!p))].slice(0, MAX_EXCLUSIONS) : [];

/** A Jev key's length, as pasted and trimmed. */
export const JEV_KEY_MIN = 20;
export const JEV_KEY_MAX = 512;

/**
 * The Jev key box, and PUT /api/settings/decisions/key: trimmed, `min` to `max` characters, no spaces inside. The box
 * says the first sentence that applies; the route refuses the same keys with JEV_KEY_REFUSAL.
 */
export const JEV_KEY_RULE: CustomRule & { min: number; max: number } = {
  kind: "custom",
  label: "Jev key",
  min: JEV_KEY_MIN,
  max: JEV_KEY_MAX,
  issue(text) {
    if (!text) return "Paste a key.";
    if (/\s/.test(text)) return "A key has no spaces.";
    if (text.length < JEV_KEY_RULE.min || text.length > JEV_KEY_RULE.max) return "That doesn't look like a Jev key.";
    return null;
  },
};

/** What the route says to an agent or API caller for any key the rule refuses: the rule itself, in its own numbers. */
export const JEV_KEY_REFUSAL = `Paste the whole key: ${JEV_KEY_RULE.min} to ${JEV_KEY_RULE.max} characters, no spaces.`;
