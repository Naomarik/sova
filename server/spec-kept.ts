// Which drafts are a chat's, which draft a time or a copy belongs to, and what a copy of one looks like: what the Spec tab
// and the records share about a draft that may be gone (§app.subagents-pane/spec-tab-kept).
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { canonical, isWithin, type WorktreesActive } from '../pi-config/extensions/worktrees/state.ts';

/** What any record of a draft says was there: a later one takes nothing out. checkAt: the newest, epoch ms. */
export interface KeptWas { promises?: true; firstWording?: true; division?: true; reports?: number; check?: true; checkAt?: number }

/** What is kept of one draft of one spec root: in its work's own record, or in the chat, as chats kept it before there was
 * one (migrations/spec-kept-copies). */
export interface WorkCopy {
  root: string;
  draft: string;
  /** Its work's id. Absent in a chat's own copy. */
  work?: string;
  /** When the draft was made, epoch ms. Undefined in a copy from before this was kept, and of a draft that doesn't say. */
  made?: number;
  /** When the list was saved, epoch ms. */
  at: number;
  list: { hash: string; text: string; /** A chat's own copy stopped at 64 KB. */ cut?: true };
  beside: { firstWording: boolean; division: boolean; reports: number; check: boolean; checkAt?: number };
  was: KeptWas;
  /** The promises it changed; [] when it changed none. Undefined in a copy from before rows were kept, or while none could be read. */
  rows?: { id: string; title: string; change: 'added' | 'rewritten' | 'removed' | 'details' | 'unknown'; /** wordsPin. */ words?: string;
    /** The whole version, as a landing's receipt names it. */ pin?: string; /** wordsOnly of what it said. */ said?: string }[];
  /** How many more there were than a chat's own copy has. */
  moreRows?: number;
  /** When the rows were saved, epoch ms: later than `at`, or earlier. */
  rowsAt?: number;
}

/** Of the copies of one name in one folder, that of the draft made at `made`. One saved before this was kept is of that
 * draft when it was saved after the draft was made. */
export function copyOf<T extends WorkCopy>(copies: readonly T[], made: number | undefined): T | undefined {
  return made === undefined ? undefined : copies.find(k => k.made === made) ?? copies.filter(k => k.made === undefined && k.at >= made).at(-1);
}
/** Whether what was recorded at `at` was in the draft made at `made`, and not in an earlier one of its name. Where the
 * draft doesn't say when it was made, all of it was. */
export const ofDraft = (at: number, made: number | undefined): boolean => made === undefined || at >= made;
/** What tells a draft from every other: its work's id, where it has one, and when it was made, epoch ms, with its folder
 * and its name. Neither where its draft.json doesn't say. */
export function draftIdentity(dir: string): { made?: number; work?: string } {
  try {
    const file = join(dir, 'draft.json'), s = stat(file);
    if (!s?.isFile() || s.size > 8 * 1024 * 1024) return {};
    const { createdAt, work } = JSON.parse(readFileSync(file, 'utf8')) as { createdAt?: unknown; work?: unknown };
    const made = typeof createdAt === 'string' ? Date.parse(createdAt) : NaN;
    return { ...(Number.isFinite(made) ? { made } : {}), ...(typeof work === 'string' && work ? { work } : {}) };
  } catch { return {}; }
}
export const draftMade = (dir: string): number | undefined => draftIdentity(dir).made;

const stat = (path: string) => { try { return lstatSync(path, { throwIfNoEntry: false }); } catch { return undefined; } };

/**
 * Whether a draft is this chat's: a folder, and a worktree two chats track, hold other chats' drafts too, and their
 * users' quoted words never go into this chat's record or its tab. One rule, for saving and for showing: the chat or a
 * worker touched it, or its list names this chat, or it is in a worktree the chat tracks and its list doesn't name only
 * other chats. A chat that takes work over has the list once it touches the draft or adds its own header.
 * A name can be used again: what was recorded before this draft was made touched another one. Where the draft doesn't say
 * when it was made, a touch counts only while its list names nobody.
 */
export function ownDraft(d: {
  /** It is in a worktree the chat tracks. */
  tracked: boolean;
  /** The chats its agreed list's headers name; null, or none, for lines under no header. */
  chats: readonly (string | null)[];
  session: string;
  /** When the draft was made (draftMade). */
  made: number | undefined;
  /** When changes, reasons and reviews in a draft of this name here were recorded, epoch ms: the chat's own and (where the caller can see them) its workers'. */
  touches: readonly number[];
  /** The chat has a kept copy of this very draft (copyOf); of one that doesn't say when it was made, of that name. */
  copy: boolean;
}): boolean {
  const named = d.chats.filter(c => !!c), { made } = d;
  const touched = d.copy || d.touches.some(at => ofDraft(at, made));
  return (touched && (made !== undefined || !named.length)) || (!!d.session && named.includes(d.session)) || (d.tracked && !named.length);
}

/** Whether `root` is in a worktree the chat tracks. One it dropped no longer counts; a merged one does. */
export function trackedRoot(set: WorktreesActive | undefined, root: string): boolean {
  return !!set?.trees.some(t => t.status !== 'dropped' && isWithin(root, canonical(t.path)));
}
