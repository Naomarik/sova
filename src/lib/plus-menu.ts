// The composer's "+" menu: its rows, their order and why one can't act. Attach images first, then Playbooks, a
// separator, and the two view toggles (Hide tool calls, Hide thinking), which tick in place. The four acts are the
// command palette's own rows of the same names (lib/palette ACTION_COPY), which keeps all of them on Ctrl/⌘+K.
//
// After them come the rows extensions add (§app.extensions/plus-menu), each extension's under its title: plusMenu is
// the menu's one list, so the keyboard walks it in the order it is drawn.
//
// Pure and DOM-free: ComposerMenu draws these rows and gives each its act; this file only says what they are.

import type { SessionSummary } from "../../shared/protocol";
import { isQuietChat } from "../../shared/quiet-chats";
import type { IconName } from "./icon-names";
import { CHAT_REASON } from "../commands/chat-acts";
import type { MenuEntry, MenuGroup } from "./menu-place";

/** The menu's words: the palette's labels for the same four acts (a test keeps the two equal). */
export const PLUS_COPY = {
  trigger: "More Actions",
  menu: "More actions",
  attach: "Attach images",
  playbooks: "Playbooks",
  hideTools: "Hide tool calls",
  hideThinking: "Hide thinking",
} as const;

export type PlusRowId = "attach" | "playbooks" | "hide-tools" | "hide-thinking";

/** What the rows read from the composer they sit in. */
export interface PlusFacts {
  /** Why the composer takes nothing now (its own reason line's words), or null. */
  off: string | null;
  /** A Sova chat holds it, so it can send a playbook (a watch view can't). */
  playbooks: boolean;
  hideTools: boolean;
  hideThinking: boolean;
  /** A box that isn't a chat's own (the Lookbook's): images are all it can add, so extensions add no row either. */
  attachOnly?: boolean;
}

export interface PlusRow {
  id: PlusRowId;
  role: "menuitem" | "menuitemcheckbox";
  icon?: IconName;
  label: string;
  /** A toggle's state: checked while that part of the transcript is hidden. */
  checked?: boolean;
  /** Why it can't act now, shown under its label; null when it can. */
  reason: string | null;
  /** A separator goes before this row. */
  sepBefore?: boolean;
}

/** The rows in their order. Hiding is a view preference, never a write to the chat: the toggles act in a chat that
    takes no input too. */
export function plusRows(f: PlusFacts): PlusRow[] {
  const attach: PlusRow = { id: "attach", role: "menuitem", icon: "attach", label: PLUS_COPY.attach, reason: f.off };
  if (f.attachOnly) return [attach];
  return [
    attach,
    { id: "playbooks", role: "menuitem", icon: "file", label: PLUS_COPY.playbooks, reason: f.off ?? (f.playbooks ? null : CHAT_REASON.noPlaybooks) },
    { id: "hide-tools", role: "menuitemcheckbox", label: PLUS_COPY.hideTools, checked: f.hideTools, reason: null, sepBefore: true },
    { id: "hide-thinking", role: "menuitemcheckbox", label: PLUS_COPY.hideThinking, checked: f.hideThinking, reason: null },
  ];
}

/** A row an extension adds: its command's label, with its summary under it. */
export interface PlusAddedRow {
  id: string;
  label: string;
  summary?: string;
  /** Whose: the group it stands in, headed by the extension's title. */
  from: { extension: string; title: string };
  entry: MenuEntry;
}

/** The whole menu: Sova's rows, then the extensions' (none in an attachOnly box). */
export const plusMenu = (f: PlusFacts, added: readonly MenuGroup[] = []): (PlusRow | PlusAddedRow)[] => [
  ...plusRows(f),
  ...(f.attachOnly ? [] : added).flatMap((g) =>
    g.entries.map((entry): PlusAddedRow => ({
      id: `ext:${g.extension}:${entry.name}`,
      label: entry.label,
      ...(entry.summary ? { summary: entry.summary } : {}),
      from: { extension: g.extension, title: g.title },
      entry,
    })),
  ),
];

/**
 * The session whose + menu extensions add rows to, or undefined where they add none: an archived or read-only chat, a
 * linked computer's, an overseer's, and a quiet chat (the merge queue's own, an extension's check chat), where no
 * extension writes.
 */
export function composerSession(
  s: Pick<SessionSummary, "id" | "overseer" | "projectOverseer" | "queueChat" | "checkChat"> | undefined,
  at: { linked: boolean; archived: boolean; readOnly: boolean },
): string | undefined {
  if (!s || s.overseer || s.projectOverseer || isQuietChat(s) || at.linked || at.archived || at.readOnly) return undefined;
  return s.id;
}
