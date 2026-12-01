/**
 * The reader of one pi live-session record (`<agent dir>/sessions/live/<id>.json`), in two parts.
 * Contract: pi-config/extensions/sessions/public/SCHEMA.md (§3 shape, §4 versioning); nothing here
 * imports that folder: its examples are this reader's test data.
 *
 * - The owner (`session.pid`, `session.sessionFile`) is read leniently: it alone says a process has
 *   the transcript open, and Sova must never write a file a TUI owns. So a record whose details
 *   can't be trusted (saved by a newer writer, or malformed) still names its owner: the file stays
 *   live (fail closed), with no details.
 * - The details (everything else) are read strictly: `v` is 1, `schemaVersion` absent (a legacy
 *   writer) or one this reader supports. A newer `schemaVersion` may have changed a required field's
 *   meaning, so SCHEMA.md §4 has a reader reject it rather than guess.
 *
 * Pure: it reads no file and touches nothing in the live folder (consumers never create, change or
 * delete anything there, SCHEMA.md §2).
 */

/** The newest `schemaVersion` this reader understands (SCHEMA.md §3). */
export const LIVE_SCHEMA_VERSION = 2;

/** A JSON object from a record, untrusted below its validated top level: read it defensively. */
export type LiveJson = { readonly [key: string]: any };

/** Who has a session open: a process id and, when the record names one, its transcript (as written). */
export interface LiveOwner {
  pid: number;
  sessionFile: string | null;
}

/** A record whose top level holds (SCHEMA.md §3). `presence` is absent when the record has none, or
    when it is not an object (a malformed optional block is dropped by itself, §4). */
export interface LiveDetails extends LiveJson {
  v: 1;
  schemaVersion?: number;
  session: LiveJson;
  presence?: LiveJson;
  /** Required by SCHEMA.md but not checked here: consumers read a missing one as stale. */
  heartbeat?: unknown;
}

export type LiveDetailsParse = { ok: true; value: LiveDetails } | { ok: false; why: string; newer?: true };

const isObject = (v: unknown): v is LiveJson => typeof v === "object" && v !== null && !Array.isArray(v);

/** The owner of a parsed record, or null when it names no usable process (skipped as unreadable). */
export function parseLiveOwner(raw: unknown): LiveOwner | null {
  if (!isObject(raw) || !isObject(raw.session)) return null;
  const { pid, sessionFile } = raw.session;
  // A pid of 0 or below would signal a process group, never one owner.
  if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0) return null;
  return { pid, sessionFile: typeof sessionFile === "string" && sessionFile !== "" ? sessionFile : null };
}

/** The details of a parsed record, or why they can't be trusted (`newer`: a later schemaVersion). */
export function parseLiveDetails(raw: unknown): LiveDetailsParse {
  if (!isObject(raw)) return { ok: false, why: "not an object" };
  if (raw.v !== 1) return { ok: false, why: `v is ${JSON.stringify(raw.v) ?? "missing"}, not 1` };
  const sv = raw.schemaVersion;
  if (sv !== undefined) {
    if (typeof sv !== "number" || !Number.isInteger(sv) || sv < 1) return { ok: false, why: `schemaVersion ${JSON.stringify(sv)} is not a version` };
    if (sv > LIVE_SCHEMA_VERSION) return { ok: false, why: `schemaVersion ${sv} is newer than ${LIVE_SCHEMA_VERSION}`, newer: true };
  }
  if (!isObject(raw.session)) return { ok: false, why: "no session" };
  if (raw.presence === undefined || isObject(raw.presence)) return { ok: true, value: raw as LiveDetails };
  const { presence: _, ...rest } = raw;
  return { ok: true, value: rest as LiveDetails };
}

/**
 * What Sova keeps of one record: its owner, and its details when they hold, else a stand-in holding
 * only the owner (`{ session: { pid, sessionFile? } }`), so the file still reads as owned while
 * every detail reads as absent. Null when the record names no owner.
 */
export function readLiveRecord(raw: unknown): { owner: LiveOwner; rec: LiveJson; dropped?: string } | null {
  const owner = parseLiveOwner(raw);
  if (!owner) return null;
  const details = parseLiveDetails(raw);
  if (details.ok) return { owner, rec: details.value };
  const session = { pid: owner.pid, ...(owner.sessionFile !== null ? { sessionFile: owner.sessionFile } : {}) };
  return { owner, rec: { session }, dropped: details.why };
}
