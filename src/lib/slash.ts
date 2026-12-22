// Slash-command autocomplete logic for the composer: find the "/token" at the caret, rank the
// session's commands against it, and splice the chosen command back into the text.

import { fixedNameRefusal } from "../../shared/fixed-names";
import { SESSION_TITLE_MAX, type SessionSummary, type SlashCommand } from "../../shared/protocol";

export interface SlashToken {
  /** Index of the "/" in the text. */
  start: number;
  /** End of the token (the next whitespace, or the end of the text). */
  end: number;
  /** What follows the "/", up to the caret. */
  query: string;
}

/**
 * The slash token the caret sits in: a "/" at the start of the text or right after whitespace,
 * with no whitespace between it and the caret. Paths like "src/app" never qualify.
 */
export function slashTokenAt(text: string, caret: number): SlashToken | null {
  let start = caret;
  while (start > 0 && !/\s/.test(text[start - 1]!)) start--;
  if (text[start] !== "/") return null;
  const query = text.slice(start + 1, caret);
  if (query.includes("/")) return null;
  let end = caret;
  while (end < text.length && !/\s/.test(text[end]!)) end++;
  return { start, end, query };
}

const SOURCE_LABEL: Record<SlashCommand["source"], string> = {
  extension: "ext",
  prompt: "prompt",
  skill: "skill",
  builtin: "built-in",
};

/** A row's source chip in the "/" menu: a playbook's row says "playbook", whatever source it rides on. */
export function sourceChip(c: SlashCommand): string {
  return c.playbook ? "playbook" : SOURCE_LABEL[c.source];
}

/** Name prefix matches first, then name substring, then description matches; each by name. */
export function rankCommands(commands: SlashCommand[], query: string): SlashCommand[] {
  const q = query.toLowerCase();
  const byName = (a: SlashCommand, b: SlashCommand) => a.name.localeCompare(b.name);
  if (!q) return [...commands].sort(byName);
  const prefix: SlashCommand[] = [];
  const inName: SlashCommand[] = [];
  const inDescription: SlashCommand[] = [];
  for (const c of commands) {
    const name = c.name.toLowerCase();
    if (name.startsWith(q)) prefix.push(c);
    else if (name.includes(q)) inName.push(c);
    else if (c.description?.toLowerCase().includes(q)) inDescription.push(c);
  }
  return [...prefix.sort(byName), ...inName.sort(byName), ...inDescription.sort(byName)];
}

/** Commands whose runtime interface is the terminal UI's alone (overlays, pickers, a browser on
    the server machine): Sova can't show them, so the "/" menu leaves them out. */
export const TUI_ONLY_COMMANDS: ReadonlySet<string> = new Set([
  "palette",
  "sessions",
  "sessions-back",
  "codefold",
  "usage",
  "usage-refresh",
  "working-count",
  "websearch",
  "subagents",
  "agents",
]);

/** Whether the "/" menu leaves this command out: TUI-only ones, and "team" in every form. */
export function hiddenFromMenu(name: string): boolean {
  return TUI_ONLY_COMMANDS.has(name) || /^team($|[:-])/.test(name);
}

/** The commands the "/" menu offers. The full list still decides what a typed "/word" is. */
export function menuCommands(commands: SlashCommand[]): SlashCommand[] {
  return commands.filter((c) => !hiddenFromMenu(c.name));
}

/** The TUI-only command a message is, typed in full with no arguments ("/sessions"). */
export function tuiOnlyCommand(text: string): string | null {
  const name = /^\/(\S+)$/.exec(text.trim())?.[1];
  return name && TUI_ONLY_COMMANDS.has(name) ? name : null;
}

/** A command Sova answers itself rather than sending to the runtime. */
export type LocalCommand = "subagents" | "new" | "tree" | "timeline" | "clear" | "mode";

/** Which optional local commands this composer answers. "/clear" and "/mode" are the Overseer's
    alone: anywhere else they are the runtime's (or plain text), exactly as before. */
export interface LocalCommandOptions {
  clear?: boolean;
  /** "/mode", with or without arguments: the Overseer is always in normal mode, so it never
      reaches its runtime. */
  mode?: boolean;
}

/**
 * The local command a message is, if any. A bare "/agents" or
 * "/subagents" opens the subagents pane here: the runtime's monitor is TUI-only, so forwarding it
 * only earns a "requires Pi's interactive TUI" notice. With arguments ("/agents now") it is the
 * runtime's command and goes through untouched. A bare "/new" starts a fresh session in the
 * same folder, like the TUI's own; the runtime doesn't register it. A bare "/tree" opens the
 * session pane's Timeline filtered to your messages, where rows rewind the chat: pi's own "/tree" is a TUI built-in, so
 * sent as a prompt it would reach the model as literal text. A bare "/timeline" opens the pane's
 * Timeline tab, the session's one time axis; pi has no such built-in either, so as a prompt it
 * would reach the model as literal text.
 */
export function localCommand(text: string, opts: LocalCommandOptions = {}): LocalCommand | null {
  const t = text.trim();
  if (opts.clear && t === "/clear") return "clear";
  if (opts.mode && /^\/mode(\s|$)/.test(t)) return "mode";
  if (/^\/(agents|subagents)$/.test(t)) return "subagents";
  if (t === "/new") return "new";
  if (t === "/tree") return "tree";
  if (t === "/timeline") return "timeline";
  return null;
}

/**
 * Enter on a bare local command runs it, even with the "/" menu open: "/new" also matches
 * "btw:new" by substring, and inserting that would hijack it. Shift+Enter and Tab stay the menu's.
 */
export function enterRunsLocal(text: string, key: string, shiftKey: boolean, opts: LocalCommandOptions = {}): boolean {
  return key === "Enter" && !shiftKey && localCommand(text, opts) !== null;
}

/** No "/" menu once the whole text is a bare local command ("/ne" still gets one). */
export function slashMenuSuppressed(text: string, opts: LocalCommandOptions = {}): boolean {
  return localCommand(text, opts) !== null;
}

/**
 * The `/rename` a message is: the whole message, so "/renamed" and "please /rename x" are ordinary
 * messages. `name` is everything after the command with each run of whitespace (a line break too)
 * made one space, as the title store keeps it; null for a bare "/rename".
 */
export function renameCommand(text: string): { name: string | null } | null {
  const m = /^\/rename(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!m) return null;
  const name = (m[1] ?? "").replace(/\s+/g, " ").trim();
  return { name: name || null };
}

/** Sova's own "/rename" row: the page adds it, so it is there before the chat lists its commands. */
export const RENAME_COMMAND: SlashCommand = { name: "rename", description: "Rename this chat", source: "builtin" };

/**
 * The "/" menu's commands where the page answers "/rename" (`answers`: the chat has a sessions-list row):
 * any command or playbook row of the same name is dropped, since Sova's always runs, and Sova's row is
 * added unless the chat's name is fixed (`listed` false), where typing it only gets the refusal.
 */
export function withRenameRow(commands: readonly SlashCommand[], answers: boolean, listed: boolean): SlashCommand[] {
  if (!answers) return [...commands];
  const rest = commands.filter((c) => c.name !== RENAME_COMMAND.name);
  return listed ? [...rest, RENAME_COMMAND] : rest;
}

/**
 * The `/rename` a Send runs in the page, or null: the chat answers it (`answers`), the box can be typed in
 * (not `readOnly`), and no alignment picks wait in it (with picks it is part of that message, as every local
 * command is). Whatever holds Send (`blocked`: connecting, a compaction, a model switch, the model turned off,
 * a turn being saved) doesn't hold it: it needs nothing of the chat.
 */
export function typedRename(text: string, box: { answers: boolean; readOnly: boolean; picks: boolean; blocked: boolean }): { name: string | null } | null {
  if (!box.answers || box.readOnly || box.picks) return null;
  return renameCommand(text);
}

export const RENAME_TOO_LONG = `A title is at most ${SESSION_TITLE_MAX} characters.`;
export const RENAME_CONTROL = "A title can't hold control characters.";

/**
 * What a sent "/rename" does in a chat: refuse (its toast; `keep` leaves the text in the box), open the
 * title field (bare), or rename to `title`. Nothing here is sent to the chat.
 */
export type RenameStep = { kind: "refuse"; text: string; keep: boolean } | { kind: "field" } | { kind: "rename"; title: string };

export function renameStep(name: string | null, chat: Pick<SessionSummary, "title" | "fixedName">): RenameStep {
  if (chat.fixedName) return { kind: "refuse", text: fixedNameRefusal(chat.fixedName), keep: false };
  if (name === null) return { kind: "field" };
  if (name.length > SESSION_TITLE_MAX) return { kind: "refuse", text: RENAME_TOO_LONG, keep: true };
  // Whitespace is already one space (renameCommand); what is left is the title store's refusal (cleanSessionTitle).
  if (/[\u0000-\u001f\u007f]/.test(name)) return { kind: "refuse", text: RENAME_CONTROL, keep: true };
  if (name === chat.title) return { kind: "refuse", text: `Already named \u201c${name}\u201d.`, keep: false };
  return { kind: "rename", title: name };
}

/** Replaces the token with "/name " and returns the new text with the caret after the space. */
export function insertCommand(text: string, token: SlashToken, name: string): { text: string; caret: number } {
  const before = text.slice(0, token.start);
  const after = text.slice(token.end).replace(/^\s+/, "");
  const inserted = `/${name} `;
  return { text: before + inserted + after, caret: before.length + inserted.length };
}
