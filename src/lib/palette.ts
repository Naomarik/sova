// The command palette's model (§app/command-palette): its rows (sessions, projects, views, actions),
// the tabs, the filter and its groups, which row is active and what Enter acts on, and each row's own
// actions menu (Alt+Enter). DOM- and Solid-free, so every rule here runs under `bun test` with no page.
//
// The one rule the active row keeps: nothing acts unless the person chose it. With an empty search no
// row is active until an arrow or the pointer makes one so, and Enter does nothing. Typing makes the
// first row that can act the active one, so Enter after typing acts on the best match the list shows
// at its top, highlighted (`activeAfter`). Every opening and every emptied search start with none.
// The active row is held by its key, never its place: a list that refreshes under it (a session
// moving up in Recent, a new one) leaves the same row active, or none once it's gone (`activeIndexOf`).

import { isQuietChat } from "../../shared/quiet-chats";
import { settingsPath, type SettingsTab } from "../../shared/settings-screen-names";
import { CHAT_REASON } from "../commands/chat-acts";

/** What a row stands for. Each kind has its tab and its group. */
export type PaletteKind = "session" | "project" | "view" | "action";

export const PALETTE_TABS = ["all", "sessions", "projects", "views", "actions"] as const;
export type PaletteTab = (typeof PALETTE_TABS)[number];

export const TAB_LABEL: Record<PaletteTab, string> = { all: "All", sessions: "Sessions", projects: "Projects", views: "Views", actions: "Actions" };

const KIND_OF_TAB: Record<Exclude<PaletteTab, "all">, PaletteKind> = { sessions: "session", projects: "project", views: "view", actions: "action" };
const KIND_ORDER: readonly PaletteKind[] = ["session", "project", "view", "action"];

/** Each kind's group label; the empty All tab adds Recent. */
export const GROUP_LABEL: Record<PaletteKind, string> = { session: "Sessions", project: "Projects", view: "Views", action: "Actions" };
export const RECENT_LABEL = "Recent";

export interface PaletteRow {
  /** Unique within the list: `s:<path>`, `p:<id>`, `v:<id>`, `a:<id>`, `k:<set id>`. */
  key: string;
  kind: PaletteKind;
  /** The session's path, the project's id, the view's or the action's id. */
  id: string;
  label: string;
  /** Second words beside the label: a session's project and branch, "this chat". */
  desc?: string;
  /** More words a search finds it by, never shown ("keyboard shortcuts" for Edit keys). */
  terms?: string;
  /** The key table row (commands/keys) whose key the row shows at its end. */
  keyId?: string;
  /** Why it can't act now, or null. Shown under the label. */
  disabled: string | null;
  /** An action listed under Actions on the All tab with an empty search. */
  common?: boolean;
  /** A session's last activity (ms): Recent is the newest. */
  recency?: number;
  /** A choice that holds now (the active keyboard set): drawn checked. */
  checked?: boolean;
}

// ---- the rows ------------------------------------------------------------------------------

/** A session as the rows read it (shared/protocol's SessionSummary, cut to what the words need). */
export interface PaletteSession {
  path: string;
  title: string;
  cwd: string;
  lastActiveAt: string;
  archived?: boolean;
  project?: { projectName: string };
  branches?: readonly { branch: string; status: "active" | "merged" }[];
  queueChat?: unknown;
  checkChat?: unknown;
}

const lastPart = (p: string) => p.split("/").filter(Boolean).pop() ?? p;

/** A session row's second words: its project (else its folder), its active branch, and "this chat". */
export function sessionDesc(s: PaletteSession, current: string | null): string {
  const where = s.project?.projectName ?? lastPart(s.cwd);
  const branch = s.branches?.find((b) => b.status === "active")?.branch;
  return [where, branch, s.path === current ? "this chat" : null].filter(Boolean).join(" · ");
}

/** Every session the sidebar lists, in its order; archived ones aren't listed, nor the merge queue's own and check chats. */
export function sessionRows(sessions: readonly PaletteSession[], current: string | null): PaletteRow[] {
  return sessions
    .filter((s) => !s.archived && !isQuietChat(s))
    .map((s) => ({ key: `s:${s.path}`, kind: "session" as const, id: s.path, label: s.title, desc: sessionDesc(s, current), disabled: null, recency: Date.parse(s.lastActiveAt) || 0 }));
}

export interface PaletteProject {
  id: string;
  name: string;
  archived?: unknown;
  space: { kind: string; orgName?: string };
}

/** Sova's projects, archived ones left out. A placed project says its organization. */
export function projectRows(projects: readonly PaletteProject[]): PaletteRow[] {
  return projects
    .filter((p) => !p.archived)
    .map((p) => ({ key: `p:${p.id}`, kind: "project" as const, id: p.id, label: p.name, desc: p.space.kind === "org" && p.space.orgName ? p.space.orgName : undefined, disabled: null }));
}

/** View ids: `overview`, `projects`, `orgs`, `shares`, `mesh`, `usage`, `agents`, `overseer`, `settings`,
    `settings:<tab>`, `ext:<id>`, `details:<tab>`. */
export interface ViewFacts {
  /** Settings' tabs in the rail's order, with their labels. */
  settingsTabs: readonly { id: string; label: string }[];
  /** Session details' tabs (lib/pane-tabs), listed only while a chat is open. */
  detailsTabs: readonly { id: string; label: string }[];
  chatOpen: boolean;
  /** The installed extensions, each a page of its own. */
  extensions?: readonly { id: string; title: string }[];
}

/** The key table's row for each Session details tab, by its place in the strip (Alt+1..Alt+8). */
export const detailsTabKey = (i: number): string | undefined => (i < 8 ? `details.tab${i + 1}` : undefined);

export function viewRows(f: ViewFacts): PaletteRow[] {
  const view = (id: string, label: string, more: Partial<PaletteRow> = {}): PaletteRow => ({ key: `v:${id}`, kind: "view", id, label, disabled: null, ...more });
  return [
    view("overview", "Overview", { keyId: "go.overview", terms: "home" }),
    view("projects", "Projects", { keyId: "go.projects" }),
    view("orgs", "Organizations", { keyId: "go.orgs", terms: "orgs" }),
    view("usage", "Usage", { keyId: "go.usage" }),
    view("agents", "Agents", { keyId: "go.agents" }),
    view("overseer", "Overseer", { keyId: "overseer.open" }),
    view("shares", "Shares", { keyId: "go.shares", terms: "links shared" }),
    view("mesh", "Mesh", { keyId: "go.mesh", terms: "hosts peers" }),
    view("settings", "Settings", { keyId: "settings.open" }),
    ...f.settingsTabs.map((t) =>
      view(`settings:${t.id}`, settingsPath(t.id as SettingsTab), { keyId: `settings-tab.${t.id}`, ...(t.id === "keyboard" ? { terms: "keys shortcuts edit keys" } : {}) }),
    ),
    ...(f.extensions ?? []).map((x) => view(`ext:${x.id}`, x.title, { desc: "extension" })),
    ...(f.chatOpen ? f.detailsTabs.map((t, i) => view(`details:${t.id}`, `Session details → ${t.label}`, { desc: "this chat", keyId: detailsTabKey(i) })) : []),
  ];
}

/** The action ids, in the order the Actions tab lists them. */
export const ACTIONS = [
  "new-session",
  "details",
  "focus",
  "archive",
  "rename",
  "copy-reply",
  "project",
  "model",
  "sidebar",
  "hide-tools",
  "hide-thinking",
  "attach",
  "playbooks",
  "back",
  "forward",
  "shortcuts",
  "edit-keys",
  "keyboard-set",
] as const;
export type ActionId = (typeof ACTIONS)[number];

/** The chat the actions act on, as the rows read it; null: no chat is open. */
export interface PaletteChat {
  /** Why its composer takes nothing now (its own reason line), or null; null too with no composer. */
  off: string | null;
  /** A composer for it is on screen (Attach images and Playbooks need one). */
  composer: boolean;
  hideTools: boolean;
  hideThinking: boolean;
  /** A Sova chat holds it, so it can send a playbook (a watch view can't). */
  playbooks: boolean;
  /** Why it can't be archived (lib/drag-archive's words), or null. */
  archive: string | null;
  /** Why it can't be renamed (a name Sova fixes), or null. */
  rename: string | null;
  /** Its composer has a model picker. */
  model: boolean;
  /** Why its project page can't open (it isn't in one), or null. */
  project: string | null;
  /** Why its last reply can't be copied (none yet, no transcript on screen), or null. */
  reply: string | null;
}

export interface ActionFacts {
  chat: PaletteChat | null;
  /** Wide enough for the sessions pane to collapse (768px and up). */
  unfolded: boolean;
}

export const REASON = {
  noChat: "Open a chat first.",
  noComposer: CHAT_REASON.noComposer,
  noPlaybooks: CHAT_REASON.noPlaybooks,
  noModel: "This chat has no model to switch.",
  narrow: "On a narrow screen the sessions list is its own page.",
} as const;

/** The actions' own copy (§design.copy-deck/composer-flyout for the four the "+" menu shares, lib/plus-menu). */
export const ACTION_COPY = {
  startSession: "New session",
  details: "Session details",
  focus: "Jump to the message box",
  copyReply: "Copy the last reply",
  project: "Open this chat's project",
  back: "Back",
  forward: "Forward",
  archive: "Archive this session",
  rename: "Rename this session",
  model: "Switch model",
  sidebar: "Toggle sessions pane",
  attach: "Attach images",
  hideTools: (hidden: boolean) => (hidden ? "Show tool calls" : "Hide tool calls"),
  hideThinking: (hidden: boolean) => (hidden ? "Show thinking" : "Hide thinking"),
  playbooks: "Playbooks",
  shortcuts: "Keyboard shortcuts",
  editKeys: "Edit keys",
  keyboardSet: "Switch keyboard set…",
} as const;

/** Why an action can't act now, or null. Hiding is a view preference: it always can, with a chat. */
export function actionBlocked(id: ActionId, f: ActionFacts): string | null {
  const c = f.chat;
  switch (id) {
    case "new-session":
    case "back":
    case "forward":
    case "shortcuts":
    case "edit-keys":
    case "keyboard-set":
      return null;
    case "sidebar":
      return f.unfolded ? null : REASON.narrow;
    case "details":
    case "hide-tools":
    case "hide-thinking":
      return c ? null : REASON.noChat;
    case "archive":
      return c ? c.archive : REASON.noChat;
    case "rename":
      return c ? c.rename : REASON.noChat;
    case "focus":
      return !c ? REASON.noChat : c.composer ? null : REASON.noComposer;
    case "copy-reply":
      return c ? c.reply : REASON.noChat;
    case "project":
      return c ? c.project : REASON.noChat;
    case "model":
      return !c ? REASON.noChat : c.model ? null : REASON.noModel;
    case "attach":
      return !c ? REASON.noChat : !c.composer ? REASON.noComposer : c.off;
    case "playbooks":
      return !c ? REASON.noChat : !c.composer ? REASON.noComposer : (c.off ?? (c.playbooks ? null : REASON.noPlaybooks));
  }
}

const ACTION_ROW: Record<ActionId, (f: ActionFacts) => Partial<PaletteRow> & { label: string }> = {
  "new-session": () => ({ label: ACTION_COPY.startSession, keyId: "session.new", common: true }),
  details: () => ({ label: ACTION_COPY.details, desc: "open or close", keyId: "details.toggle", common: true }),
  focus: () => ({ label: ACTION_COPY.focus, terms: "composer message box caret type", keyId: "chat.focus" }),
  archive: () => ({ label: ACTION_COPY.archive, keyId: "session.archive" }),
  rename: () => ({ label: ACTION_COPY.rename, terms: "title", keyId: "session.rename" }),
  "copy-reply": () => ({ label: ACTION_COPY.copyReply, terms: "clipboard answer message", keyId: "chat.copy-reply" }),
  project: () => ({ label: ACTION_COPY.project, terms: "project page", keyId: "chat.project" }),
  model: () => ({ label: ACTION_COPY.model, keyId: "model.picker", common: true }),
  sidebar: () => ({ label: ACTION_COPY.sidebar, terms: "sidebar collapse expand", keyId: "sidebar.toggle" }),
  "hide-tools": (f) => ({ label: ACTION_COPY.hideTools(!!f.chat?.hideTools), keyId: "chat.hide-tools" }),
  "hide-thinking": (f) => ({ label: ACTION_COPY.hideThinking(!!f.chat?.hideThinking), keyId: "chat.hide-thinking" }),
  attach: () => ({ label: ACTION_COPY.attach, terms: "image picture file", keyId: "chat.attach" }),
  playbooks: () => ({ label: ACTION_COPY.playbooks, keyId: "chat.playbooks" }),
  back: () => ({ label: ACTION_COPY.back, terms: "history previous page", keyId: "nav.back" }),
  forward: () => ({ label: ACTION_COPY.forward, terms: "history next page", keyId: "nav.forward" }),
  shortcuts: () => ({ label: ACTION_COPY.shortcuts, terms: "keys help", keyId: "shortcuts.open", common: true }),
  "edit-keys": () => ({ label: ACTION_COPY.editKeys, terms: "keyboard settings shortcuts change keys" }),
  "keyboard-set": () => ({ label: ACTION_COPY.keyboardSet, terms: "keyboard keys" }),
};

/** The actions, in order, each with its reason when it can't act now. */
export function actionRows(f: ActionFacts): PaletteRow[] {
  return ACTIONS.map((id) => ({ key: `a:${id}`, kind: "action" as const, id, disabled: actionBlocked(id, f), ...ACTION_ROW[id](f) }));
}

/** "Switch keyboard set…"'s own list: each set, the active one checked. */
export function keyboardSetRows(sets: readonly { id: string; name: string }[], active: string | null): PaletteRow[] {
  return sets.map((s) => ({ key: `k:${s.id}`, kind: "action" as const, id: s.id, label: s.name, disabled: null, checked: s.id === active, desc: s.id === active ? "in use" : undefined }));
}

// ---- tabs ----------------------------------------------------------------------------------

/** The tab Alt+← / Alt+→ (or ← → at the field's ends) moves to, wrapping. */
export function cycleTab(tab: PaletteTab, dir: 1 | -1): PaletteTab {
  const i = PALETTE_TABS.indexOf(tab);
  return PALETTE_TABS[(i + dir + PALETTE_TABS.length) % PALETTE_TABS.length]!;
}

/** The modifiers held with an arrow. */
export interface ArrowMods {
  alt?: boolean;
  ctrl?: boolean;
  meta?: boolean;
  shift?: boolean;
}

/**
 * Whether ← or → in the search field changes tab. Alt or Ctrl with it changes tab wherever the caret is (⌘ and Shift
 * stay the field's: line ends, selecting). A plain → changes tab only with the caret at the end, ← only with it at the
 * start, and never with text selected, so the arrows still move the caret inside the words.
 */
export function tabArrow(key: string, caret: { start: number; end: number; length: number }, mods: ArrowMods = {}): 1 | -1 | null {
  if (key !== "ArrowRight" && key !== "ArrowLeft") return null;
  if (mods.meta || mods.shift) return null;
  if (mods.alt || mods.ctrl) return key === "ArrowRight" ? 1 : -1;
  if (caret.start !== caret.end) return null;
  if (key === "ArrowRight" && caret.end === caret.length) return 1;
  if (key === "ArrowLeft" && caret.start === 0) return -1;
  return null;
}

// ---- filtering and groups ------------------------------------------------------------------

/**
 * How well `row` matches a lowercased query: lower is better; null is no match. Every word must be
 * in its label, second words or search words. The label beginning with the query is best, then each
 * word beginning a word of the label, then each word inside the label, then a match that needs the
 * second words.
 */
export function matchScore(row: Pick<PaletteRow, "label" | "desc" | "terms">, q: string): number | null {
  const words = q.split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  const label = row.label.toLowerCase();
  const all = [label, row.desc ?? "", row.terms ?? ""].join(" ").toLowerCase();
  if (!words.every((w) => all.includes(w))) return null;
  if (label.startsWith(words.join(" "))) return 0;
  const parts = label.split(/[\s→·/_-]+/);
  if (words.every((w) => parts.some((part) => part.startsWith(w)))) return 1;
  if (words.every((w) => label.includes(w))) return 2;
  return 3;
}

/** The rows matching `query`, best match first, ties in their own order. */
export function filterRows(rows: readonly PaletteRow[], query: string): PaletteRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...rows];
  return rows
    .map((row, i) => ({ row, i, s: matchScore(row, q) }))
    .filter((x): x is { row: PaletteRow; i: number; s: number } => x.s !== null)
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map((x) => x.row);
}

export interface PaletteGroup {
  /** `recent`, or the kind. */
  id: "recent" | PaletteKind;
  label: string;
  rows: PaletteRow[];
  /** Matches the All tab left out of this group; its own tab shows them. */
  more: number;
}

export interface GroupLimits {
  /** Sessions under Recent, on the empty All tab. */
  recent: number;
  /** Rows per group on the All tab with a search. */
  perGroup: number;
  /** Rows on a kind's own tab: a long list draws its first ones, and a search finds the rest. */
  perTab: number;
}
export const LIMITS: GroupLimits = { recent: 5, perGroup: 6, perTab: 100 };

/**
 * What the list shows. The All tab with an empty search: Recent (the newest sessions), then the
 * common Actions. A search: the matches grouped by kind, sessions first; on All each group shows its
 * best few and counts the rest. A kind's own tab: all its rows, matching ones best first.
 */
export function paletteGroups(rows: readonly PaletteRow[], tab: PaletteTab, query: string, limits: GroupLimits = LIMITS): PaletteGroup[] {
  const q = query.trim();
  if (tab !== "all") {
    const kind = KIND_OF_TAB[tab];
    const shown = filterRows(rows.filter((r) => r.kind === kind), q);
    return shown.length ? [{ id: kind, label: GROUP_LABEL[kind], rows: shown.slice(0, limits.perTab), more: Math.max(0, shown.length - limits.perTab) }] : [];
  }
  if (!q) {
    const recent = rows
      .filter((r) => r.kind === "session")
      .map((r, i) => ({ r, i }))
      .sort((a, b) => (b.r.recency ?? 0) - (a.r.recency ?? 0) || a.i - b.i)
      .slice(0, limits.recent)
      .map((x) => x.r);
    const common = rows.filter((r) => r.kind === "action" && r.common);
    const out: PaletteGroup[] = [];
    if (recent.length) out.push({ id: "recent", label: RECENT_LABEL, rows: recent, more: 0 });
    if (common.length) out.push({ id: "action", label: GROUP_LABEL.action, rows: common, more: 0 });
    return out;
  }
  const out: PaletteGroup[] = [];
  for (const kind of KIND_ORDER) {
    const shown = filterRows(rows.filter((r) => r.kind === kind), q);
    if (shown.length) out.push({ id: kind, label: GROUP_LABEL[kind], rows: shown.slice(0, limits.perGroup), more: Math.max(0, shown.length - limits.perGroup) });
  }
  return out;
}

/** The groups' rows as one list, the order ↑ ↓ walk. */
export const flatRows = (groups: readonly PaletteGroup[]): PaletteRow[] => groups.flatMap((g) => g.rows);

/** The tab that shows a group's left-out rows. */
export const tabOfKind = (kind: PaletteKind): PaletteTab => (PALETTE_TABS.find((t) => t !== "all" && KIND_OF_TAB[t] === kind) ?? "all");

/** What a capped group says under its rows: on All, where the rest are; on a kind's own tab, how to
    find them. */
export function moreLine(g: PaletteGroup, tab: PaletteTab): string | null {
  if (g.more <= 0 || g.id === "recent") return null;
  if (tab === "all") return `${g.more} more in ${TAB_LABEL[tabOfKind(g.id)]}`;
  return `${g.more} more. Type to find them.`;
}

// ---- the active row ------------------------------------------------------------------------

/** No row is active. */
export const NO_ROW = -1;

/** The next active index for an arrow, wrapping; from none, ↓ is the first and ↑ the last. */
export function moveActive(active: number, count: number, dir: 1 | -1): number {
  if (count <= 0) return NO_ROW;
  if (active < 0 || active >= count) return dir === 1 ? 0 : count - 1;
  return (active + dir + count) % count;
}

/** The active row after the search or the tab changed: the first that can act once something is
    typed, none for an empty search. */
export function activeAfter(rows: readonly PaletteRow[], query: string): number {
  if (!query.trim()) return NO_ROW;
  return rows.findIndex((r) => !r.disabled);
}

/** The place of the active row, held by its key, in the rows on show now; none when no row is active or it is gone. */
export function activeIndexOf(rows: readonly { key: string }[], key: string | null): number {
  return key === null ? NO_ROW : rows.findIndex((r) => r.key === key);
}

/** The row Enter acts on: the active one, if it can act; otherwise none. */
export function enterTarget<R extends { disabled: string | null }>(rows: readonly R[], active: number): R | null {
  const row = active >= 0 ? rows[active] : undefined;
  return row && !row.disabled ? row : null;
}

// ---- keeping rows across a rebuild ---------------------------------------------------------------

const sameRow = (a: PaletteRow, b: PaletteRow): boolean => {
  const ka = Object.keys(a) as (keyof PaletteRow)[];
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};

/**
 * The rows rebuilt, each one that didn't change given back as the object it was before (`kept`, by key, updated to
 * these rows): the list draws a row once and keeps it across a refresh of the sessions or the chat's state, redrawing
 * only a row that changed.
 */
export function keepRows(kept: Map<string, PaletteRow>, rows: readonly PaletteRow[]): PaletteRow[] {
  const out = rows.map((r) => {
    const was = kept.get(r.key);
    return was && sameRow(was, r) ? was : r;
  });
  kept.clear();
  for (const r of out) kept.set(r.key, r);
  return out;
}

/** Whether two lists hold the same row objects in the same order (nothing to redraw). */
export const sameRows = (a: readonly PaletteRow[], b: readonly PaletteRow[]): boolean => a.length === b.length && a.every((r, i) => r === b[i]);

// ---- Esc and where focus goes back --------------------------------------------------------------

/** Focus on the palette's opening: on a phone the dialog (so no keyboard comes up), else the search field; nothing here
    when there is no field (it opened on a rename, whose title field takes focus itself). CommandPalette's onMount calls
    it with the field it drew, or undefined. */
export function focusOnOpen(phone: boolean, dialog: { focus(): void }, field: { focus(): void } | undefined): void {
  (phone ? dialog : field)?.focus();
}

/**
 * What one Esc does, innermost first: the open row menu closes; a rename or the keyboard sets go back to the list
 * (a rename the rename key opened closes the palette instead); otherwise the palette closes. Only the palette: the
 * palette takes Esc before anything else on the page, so a dialog under it stays open.
 */
export function escapeStep(s: { menu: boolean; mode: "list" | "rename" | "sets"; openedOnRename: boolean }): "close-menu" | "back" | "close" {
  if (s.menu) return "close-menu";
  if (s.mode !== "list" && !(s.mode === "rename" && s.openedOnRename)) return "back";
  return "close";
}

/** The parts of an element `focusAfterClose` reads. */
export interface FocusTarget<T> {
  isConnected: boolean;
  contains(other: T): boolean;
}

/**
 * Where focus goes once the palette closes: what had it when it opened, while that is still on the page and inside
 * the topmost dialog still open under the palette (when one is); otherwise that dialog itself, so focus never leaves
 * a dialog for the page behind it. Null: nowhere to go (focus stays where closing left it).
 */
export function focusAfterClose<T extends FocusTarget<T>>(trigger: T | null, topDialog: T | null): T | null {
  const live = trigger && trigger.isConnected ? trigger : null;
  if (!topDialog) return live;
  return live && topDialog.contains(live) ? live : topDialog;
}

// ---- a row's own actions (Alt+Enter) -------------------------------------------------------

export type RowActId = "open" | "beside" | "details" | "rename" | "archive" | "new-session-in" | "run" | "change-key";

export interface RowAct {
  id: RowActId;
  label: string;
  disabled: string | null;
}

/** "Open beside this chat": chats stand side by side only in their group's workspace. */
export type Beside = { href: string } | { refused: string };

export const BESIDE_REASON = {
  noChat: "Open a chat first: it opens beside that one.",
  self: "This is the chat that's open.",
  notInGroup: "Chats stand side by side in a group's workspace. This chat isn't in one.",
  otherGroup: (group: string) => `It isn't in ${group}, this chat's group. Move it there first (right-click it in the list, then Move to Group).`,
  scratch: (group: string) => `It can't go in ${group}, this chat's group: scratch sessions stay in Scratch.`,
} as const;

/**
 * Where "Open beside this chat" goes: the workspace of the group both chats are in, on the picked
 * one. Nothing moves into a group from here: a chat outside this one's group says how to move it, and a
 * scratch session, which no group takes, says that.
 */
export function besideOf(
  current: { path: string; groupId?: string | null } | null,
  picked: { path: string; groupId?: string | null; scratch?: boolean },
  group: { name(id: string): string | null; href(id: string, path: string): string },
): Beside {
  if (!current) return { refused: BESIDE_REASON.noChat };
  if (current.path === picked.path) return { refused: BESIDE_REASON.self };
  const g = current.groupId;
  if (!g) return { refused: BESIDE_REASON.notInGroup };
  if (picked.groupId !== g) return { refused: BESIDE_REASON[picked.scratch ? "scratch" : "otherGroup"](group.name(g) ?? "that group") };
  return { href: group.href(g, picked.path) };
}

export interface SessionActFacts {
  beside: Beside;
  /** Why it can't be renamed, or null. */
  rename: string | null;
  /** Why it can't be archived, or null. */
  archive: string | null;
}

/** A session row's menu. */
export function sessionActs(f: SessionActFacts): RowAct[] {
  return [
    { id: "open", label: "Open", disabled: null },
    { id: "beside", label: "Open beside this chat", disabled: "refused" in f.beside ? f.beside.refused : null },
    { id: "details", label: "Session details", disabled: null },
    { id: "rename", label: "Rename…", disabled: f.rename },
    { id: "archive", label: "Archive", disabled: f.archive },
  ];
}

/** A project row's menu. */
export const projectActs = (name: string): RowAct[] => [
  { id: "open", label: "Open", disabled: null },
  { id: "new-session-in", label: `New session in ${name}`, disabled: null },
];

/** A view's or an action's menu: Run, and Change key… for a row the key table has. */
export function commandActs(row: Pick<PaletteRow, "disabled" | "keyId">, rebindable: (keyId: string) => boolean): RowAct[] {
  const out: RowAct[] = [{ id: "run", label: "Run", disabled: row.disabled }];
  if (row.keyId && rebindable(row.keyId)) out.push({ id: "change-key", label: "Change key…", disabled: null });
  return out;
}
