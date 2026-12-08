// The session list's saved copy (§app.session-list/saved-listing): what the list read from each session file,
// kept on disk so a start doesn't read every chat again. A derived cache, never a record: losing it costs one full
// read. So, unlike every other state file (§app.server-runtime/state-files), a damaged copy, or one of a format this
// code doesn't know, is never kept aside nor blocks a save: it reads as no copy, and the next save overwrites it.
// Written whole through writeStoreAtomic (temp + rename), private (0600).
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeStoreAtomic } from "./state-file";
import { stateRoot } from "./state-root";
import { noteRead } from "./idle-readout";

/**
 * What a file's saved record reads like for the same bytes. Raise it with ANY change to what a session file's read
 * produces (the summary's fields, the tail excerpts, the outline, align or worker scan): a copy saved under another
 * number still shows its rows at a start, but every file is read again. session-summaries-store.test.ts fails with
 * "raise the summary version" when the fixtures' records change while it stays the same.
 */
export const SUMMARY_VERSION = 3;

/** The file's own layout. A file with another `v` reads as no copy. */
export const SAVED_FORMAT = 1;

export const SUMMARIES_FILE = "session-summaries.json";

export const summariesPath = (): string => join(stateRoot(), SUMMARIES_FILE);

/** One session file's saved record: its summary-cache entry (`e`), its worker scan (`w`) and, for a file holding the
    worktrees marker, merge readiness's reading of it (`r`), each as the caller encoded it. */
export interface SavedRecord {
  e: unknown;
  w?: unknown;
  r?: unknown;
}

export interface SavedCopy {
  summaryVersion: number;
  savedAt: number;
  files: Record<string, SavedRecord>;
}

/** Saves and loads (tests, measurement). */
export const savedStats = { saves: 0, loads: 0, bytes: 0, lastSaveMs: 0 };

/** The saved copy, or null when there is none, it can't be read, or it isn't one this code reads. Never throws. */
export async function readSavedCopy(file = summariesPath()): Promise<SavedCopy | null> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return null;
  }
  savedStats.loads++;
  try {
    const raw = JSON.parse(text) as unknown;
    if (!raw || typeof raw !== "object") return null;
    const o = raw as Record<string, unknown>;
    if (o.v !== SAVED_FORMAT || typeof o.summaryVersion !== "number" || !o.files || typeof o.files !== "object" || Array.isArray(o.files)) return null;
    return { summaryVersion: o.summaryVersion, savedAt: typeof o.savedAt === "number" ? o.savedAt : 0, files: o.files as Record<string, SavedRecord> };
  } catch {
    return null;
  }
}

/** Writes the copy whole, private. Throws on a write failure (the caller logs it and tries again later). */
export function writeSavedCopy(files: Record<string, SavedRecord>, summaryVersion = SUMMARY_VERSION, file = summariesPath()): void {
  const started = performance.now();
  const text = JSON.stringify({ v: SAVED_FORMAT, summaryVersion, savedAt: Date.now(), files });
  writeStoreAtomic(file, text, { mode: 0o600 });
  noteRead("session summaries save", text.length);
  savedStats.saves++;
  savedStats.bytes = text.length;
  savedStats.lastSaveMs = performance.now() - started;
}
