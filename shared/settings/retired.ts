/**
 * Values left behind by removed settings: each is still found in people's files, and none may change
 * anything. A stored key is a declared setting's, a store's own (`internal`, shared/settings/stores.ts),
 * a declared setting's old name it still reads when the new one is missing (`oldKeys` on the setting),
 * or one of these; anything else under a store's known sections is unexplained and a unit check fails
 * (server/settings-stores.test.ts). Whether a retired value stays in its file is its owner's, unchanged
 * (`kept`); either way nothing reads it into a setting or a decision.
 * Pure.
 */
import type { StoreId } from "./stores";

export interface Retired {
  store: StoreId;
  /** The dotted path in that store. */
  key: string;
  /** What it was and why nothing reads it now. */
  why: string;
  /** The commit it stopped counting at. */
  since: string;
  /** The owner leaves it in the file on its next save (true), or drops it then (false). */
  kept: boolean;
}

export const RETIRED: readonly Retired[] = [
  {
    store: "web",
    key: "experimental.slimTools",
    why: "Slim tools: every main chat Sova hosts gets the slim tools now, so the Experimental switch went and a saved value is ignored.",
    since: "60a613b58",
    kept: true,
  },
  {
    store: "web",
    key: "experimental.claudeCodeProvider",
    why: "The Claude Code provider is always on; its Experimental switch went and a saved value is ignored, never written.",
    since: "e8b75b7db",
    kept: true,
  },
  {
    store: "web",
    key: "experimental.sovaModes",
    why: "Sova always runs chat modes; a saved \"Sova runs chat modes\" value, false included, is ignored.",
    since: "3201d9801",
    kept: true,
  },
  {
    store: "web",
    key: "storage.autoCompress",
    why: "Every archived chat is compressed at Archive; the Compress archived chats switch went and a saved value is ignored.",
    since: "8e541f143",
    kept: true,
  },
  {
    store: "project-overseer",
    key: "tokenBudget",
    why: "A project overseer's coding token budget is gone; an old value is ignored and dropped on the next save.",
    since: "320042f02",
    kept: false,
  },
  {
    store: "decisions",
    key: "features.tags",
    why: "Automatic session tags were removed; a value saved while they existed counts for nothing, the Decisions \"nobody can answer\" warning included (decided Dec 18: stop counting it).",
    since: "3ea84c533",
    kept: true,
  },
  {
    store: "overseer",
    key: "extCommands",
    why: "The Overseer's list of switched-on extension commands: every command an extension marks is the Overseer's now, so a saved list is ignored.",
    since: "110113748",
    kept: false,
  },
  {
    store: "push",
    key: "kinds.looping",
    why: "A stuck subagent is a Decisions item now, never a notification: a saved choice for it is dropped.",
    since: "5554b2581",
    kept: false,
  },
  {
    store: "keyboard-sets",
    key: "active",
    why: "The set in force Sova-wide, in a version 1 file never released: each browser picks its own set now, so a version 1 file is read as revision 0 and its active set ignored.",
    since: "f5ff98503",
    kept: false,
  },
];

export const isRetired = (store: StoreId, key: string): boolean => RETIRED.some((r) => r.store === store && r.key === key);
export const retiredIn = (store: StoreId): readonly Retired[] => RETIRED.filter((r) => r.store === store);
