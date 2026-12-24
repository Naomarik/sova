// The edits of each chat that an extension refused, or that went unchecked, and the one-time allowances you gave
// (§app.extensions/edit-refused): one small file per chat, in its home where it has one. The server is its only writer.
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { EditMark } from "../shared/edit-asks";
import { homeDirOf, homeRecordDirs } from "./chat-homes/records";
import { readStore, writeJsonStore } from "./state-file";
import { stateRoot } from "./state-root";

/** An Allow Once not used yet. */
export interface Permit {
  ext: string;
  key: string;
  /** The refusals it was pressed on. */
  marks: string[];
  at: string;
  /** The edit it is lent to until that one ends: its question, its chat, and the process that chat ran in (`on`). */
  lent?: { ask: string; session: string; on?: string | null };
}
export interface MarkRecord {
  v: 1;
  sessionId: string;
  n: number;
  /** `ask`: the edit's own question; `key`: the file; `after`: where a helper's refusal stands in the chat that started it, `by`: the helper's name there. */
  marks: (EditMark & { ask: string; key: string; after?: string | null; by?: string })[];
  /** On the top chat's record: for it and every helper under it. */
  permits: Permit[];
  /** What this chat's agent is still to be told, oldest first; `ext`: whose refusal it is of, `text` "" once that was removed. */
  notes: { id: string; text: string; ext?: string }[];
}

const SESSION_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
/** Marks kept per chat: past this the oldest that only say "not checked" go first. */
export const MARKS_MAX = 500;

const fileOf = (id: string): string => {
  const home = homeDirOf(id);
  return join(home ? join(home, "chat", "edits") : join(stateRoot(), "session-edits"), `${id}.json`);
};

const kept = new Map<string, { file: string; rec: MarkRecord }>();

export function readMarks(id: string): MarkRecord {
  const none: MarkRecord = { v: 1, sessionId: id, n: 0, marks: [], permits: [], notes: [] };
  if (!SESSION_ID_RE.test(id)) return none;
  const file = fileOf(id);
  const hit = kept.get(id);
  if (hit?.file === file) return hit.rec;
  const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as T[]) : []);
  const r = readStore<MarkRecord>(
    file,
    (raw) => {
      const o = raw as Partial<MarkRecord> | null;
      if (!o || typeof o !== "object" || o.v !== 1) return { ok: false, why: "it isn't a chat's edit marks" };
      return { ok: true, value: { v: 1, sessionId: id, n: Number(o.n) || 0, marks: list(o.marks), permits: list(o.permits), notes: list(o.notes) } };
    },
    { label: `chat ${id}'s edit marks` },
  );
  const rec = r.state === "ok" ? r.value : none;
  if (kept.size > 500) kept.clear();
  kept.set(id, { file, rec });
  return rec;
}

export function saveMarks(rec: MarkRecord): void {
  while (rec.marks.length > MARKS_MAX) {
    const old = rec.marks.findIndex((m) => m.state === "unchecked");
    rec.marks.splice(old >= 0 ? old : 0, 1);
  }
  const file = fileOf(rec.sessionId);
  writeJsonStore(file, rec);
  kept.set(rec.sessionId, { file, rec });
}

/** The chat a mark is in. */
export const sessionOfMark = (mark: string): string => mark.slice(0, Math.max(0, mark.lastIndexOf(".")));

/** The chat is archived: an allowance nobody used ends, and the refusals it was pressed on, a helper's too, are only
    refusals again. The chats whose marks changed. */
export function endPermits(id: string): string[] {
  if (!SESSION_ID_RE.test(id) || !existsSync(fileOf(id))) return [];
  const rec = readMarks(id);
  if (!rec.permits.length) return [];
  const open = new Set(rec.permits.flatMap((p) => p.marks));
  rec.permits = [];
  saveMarks(rec);
  return refusedAgain(open);
}

/** Refusals an ended allowance was pressed on. The chats they are in. */
function refusedAgain(open: ReadonlySet<string>, save = saveMarks): string[] {
  const sessions = [...new Set([...open].map(sessionOfMark))];
  for (const s of sessions) {
    const r = readMarks(s);
    for (const m of r.marks) if (open.has(m.id)) m.state = "refused";
    if (r.marks.length) save(r);
  }
  return sessions;
}

/** The extension was removed: every allowance of its refusals that nobody used ends, in every chat, and no agent is told
    of one any more. One chat's record that can't be written keeps none of the others. The chats whose marks changed. */
export function endPermitsOf(ext: string): string[] {
  const save = (rec: MarkRecord): void => {
    try {
      saveMarks(rec);
    } catch (err) {
      console.warn(`[edit-ask] chat ${rec.sessionId}'s edit marks weren't saved: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  const open = new Set<string>();
  for (const dir of [join(stateRoot(), "session-edits"), ...homeRecordDirs("edits")]) {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      continue; // no edit of that chat was ever marked
    }
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      const rec = readMarks(name.slice(0, -".json".length));
      const ended = rec.permits.filter((p) => p.ext === ext);
      const notes = rec.notes.filter((n) => n.ext === ext && n.text);
      if (!ended.length && !notes.length) continue;
      for (const p of ended) for (const m of p.marks) open.add(m);
      rec.permits = rec.permits.filter((p) => p.ext !== ext);
      // Its place stays: what a transcript already holds is known by it.
      for (const n of notes) n.text = "";
      save(rec);
    }
  }
  return refusedAgain(open, save);
}

/** Tests: as a fresh process. */
export function forgetMarksForTest(id?: string): void {
  if (id) rmSync(fileOf(id), { force: true });
  kept.clear();
}
