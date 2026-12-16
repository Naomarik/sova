// The rules for a chat's labels that both sides check: the labels store (server/session-labels.ts) and the list
// place's declaration (src/lib/list-place.ts). DOM-free, and imports nothing.

/** A label key: the manual tags' rule. */
export const LABEL_KEY_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;

/** Pairs one request may name (`labels=<extId>:<key>,…`): one over, and the server answers it with no labels at all. */
export const LABEL_PAIRS_MAX = 16;

/** A value's length, after trimming. */
export const LABEL_VALUE_MAX = 64;
// Plain text: no control characters, no line breaks.
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/** A value as stored, or null when it is not one (trimmed). */
export function cleanLabelValue(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t && t.length <= LABEL_VALUE_MAX && !CONTROL_RE.test(t) ? t : null;
}
/** Whether `v` is a label's value exactly as one is stored. */
export const isLabelValue = (v: unknown): v is string => typeof v === "string" && cleanLabelValue(v) === v;

/** An extension id as the loader takes it (server/extensions.ts EXTENSION_ID_RE), bounded. */
const EXT_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;

/** Whether `id` is an extension id labels may be kept under: the loader's rule, bounded, never `.` or `..`. */
export const validExtId = (id: string): boolean => EXT_ID_RE.test(id) && id !== "." && id !== "..";
