// App's owners of the keyboard-driven keys (commands/keys rows), in one place so App binds them with
// one call: Settings and its tabs, the pages (the Alt+G sequences' and the ones with no default key), back
// and forward, a new session, Session details and its tabs, and this chat's acts: its Changes viewer,
// archive (with Undo), rename, the message box, hiding tool calls or thinking, copying the last reply,
// its project page, attaching images and Playbooks. The session steps (Alt+↑/↓) are the
// Sidebar's, the palette's Ctrl/⌘+K is App's own (commands/palette-open), the worktrees the
// WorktreesControl's. Each owner returns false when there's nothing for it to act on (no chat open, no
// message box), leaving the key to the browser; with a chat open but the act refused, it says why.
//
// The command palette runs the same acts through the functions exported here, so a row and its key
// never do two different things.
//
// DOM-free at import, and no screen of its own: the Changes viewer it asks for is drawn by App
// (`changesAsk`, ChangesKeyDialog).

import { createSignal } from "solid-js";
import type { SessionSummary } from "../../shared/protocol";
import { fixedNameRefusal } from "../../shared/fixed-names";
import { archiveDragOf, archivedProjectOf, archiveTileReason, unarchivedProjectOf } from "../lib/drag-archive";
import { archiveWithUndo, type ArchiveStart } from "../lib/session-actions";
import { announce, copyText, hideThinking, hideTools, localRunning, setHideThinking, setHideTools, toast } from "../lib/ui-state";
import { bindKey, type KeyId } from "./keys";
import { CHAT_REASON, lastReplyOf, projectIdOf } from "./chat-acts";
import { composerOf } from "./composers";
import { openPalette, type ShellHost } from "./palette-open";
import { OVERSEER_HASH } from "../lib/overseer";
import { agentsHref, usageHref } from "../lib/insights";
import { hostOf, MESH_HREF } from "../lib/mesh";
import { ORGS_HREF } from "../lib/orgs-route";
import { OVERVIEW_HREF } from "../lib/overview-route";
import { TABS } from "../lib/pane-tabs";
import { PROJECTS_HREF, projectHref } from "../lib/projects-route";
import { SHARES_HREF } from "../lib/session-shares";
import { openSettings, SETTINGS_TABS } from "../lib/settings-nav";

/** What App gives its keys: the shell's acts the palette shares (ShellHost), and the chat they act on. */
export interface AppKeysHost extends ShellHost {
  /** The chat the keys act on (the open one, or the workspace's focused pane), or null. */
  chatPath(): string | null;
  /** Its folder, for the Changes viewer. */
  cwdOf(path: string): string | undefined;
  /** The session's row in the list, for archiving, renaming and its project. */
  session(path: string): SessionSummary | undefined;
}

/** The chat whose Changes viewer a key asked for (with its folder), or null. */
const [changes, setChanges] = createSignal<{ path: string; cwd: string } | null>(null);
export const changesAsk = changes;
export const closeChatChanges = (): void => {
  setChanges(null);
};
/** Opens this chat's Changes viewer (its folder's uncommitted changes, as the Session tab's Review Changes does). */
export function openChatChanges(path: string, cwd: string | undefined): boolean {
  if (!cwd) return false;
  setChanges({ path, cwd });
  return true;
}

// ---- this chat's acts, shared with the palette ----

/** Why the session can't be archived (lib/drag-archive's words, busy as this tab knows it), or null. A scratch session
    never is, whatever its state: the drop overlay draws no Archive tile for one, so only the keys and the palette say it. */
export const archiveReasonOf = (s: SessionSummary): string | null =>
  s.scratch ? "A scratch session is never archived. Delete it instead." : archiveTileReason(archiveDragOf({ ...s, busy: localRunning()[s.path] ?? s.busy }), s.archived);

/** Why the session can't be renamed (a name Sova fixes), or null. */
export const renameReasonOf = (s: SessionSummary): string | null => (s.fixedName ? fixedNameRefusal(s.fixedName) : null);

/** Archives the chat with Undo, as the sidebar's drop on Archive does; a chat that can't be archived says why. */
export function archiveChat(s: SessionSummary, start: ArchiveStart): void {
  const why = archiveReasonOf(s);
  if (why) return say(why);
  void archiveWithUndo({ path: s.path, archivedProject: archivedProjectOf(s), orgProject: unarchivedProjectOf(s, hostOf(s.path) === null) }, start);
}

/** Puts the caret in the chat's message box; false when it has none on screen (or it takes no typing). */
export const focusMessageBox = (path: string): boolean => composerOf(path)?.take() ?? false;

/** Hides the chat's tool calls, or shows them again (the setting says so itself). */
export const toggleToolCalls = (path: string): void => setHideTools(path, !hideTools(path));
/** Hides the chat's thinking, or shows it again. */
export const toggleThinking = (path: string): void => setHideThinking(path, !hideThinking(path));

/** Copies the chat's last reply, the text its own Copy takes; false when no view of the chat is on screen. */
export function copyLastReply(path: string): boolean {
  const text = lastReplyOf(path);
  if (text === null) return false;
  if (!text) {
    say(CHAT_REASON.noReply);
    return true;
  }
  void copyText(text, "Copied the last reply.").then((ok) => ok && announce("Copied the last reply."));
  return true;
}

/** The chat's project page; false when it isn't in a project. */
export function openChatProject(s: SessionSummary | undefined): boolean {
  const id = projectIdOf(s);
  return id ? go(projectHref(id)) : false;
}

/** Why the chat's composer can't take an attachment or a playbook now, or null. */
function composerRefusal(path: string, playbooks: boolean): string | null {
  const c = composerOf(path);
  if (!c) return CHAT_REASON.noComposer;
  return c.off() ?? (playbooks && !c.canPlaybooks() ? CHAT_REASON.noPlaybooks : null);
}

const say = (text: string) => {
  toast(text);
  announce(text);
};

/** Where each page row goes (the palette's views use the same). */
export const pageHref = (id: "overview" | "projects" | "orgs" | "shares" | "mesh" | "usage" | "agents" | "overseer", unfolded: boolean): string => {
  switch (id) {
    case "overview":
      // At 768px and up the Overview is the main column beside the list, at `#/`.
      return unfolded ? "#/" : OVERVIEW_HREF;
    case "projects":
      return PROJECTS_HREF;
    case "orgs":
      return ORGS_HREF;
    case "shares":
      return SHARES_HREF;
    case "mesh":
      return MESH_HREF;
    case "usage":
      return usageHref();
    case "agents":
      return agentsHref();
    case "overseer":
      return OVERSEER_HASH;
  }
};

let host: AppKeysHost | null = null;
/** The chat the keys act on: an owner elsewhere (the worktrees control) checks it is that chat's. */
export const keyChatPath = (): string | null => host?.chatPath() ?? null;

function go(hash: string): true {
  if (location.hash !== hash) location.hash = hash;
  return true;
}

/** Binds App's keys; returns the unbind. */
export function bindAppKeys(h: AppKeysHost): () => void {
  host = h;
  const withChat = (fn: (path: string) => boolean | void) => () => {
    const path = h.chatPath();
    if (!path) return false;
    return fn(path) !== false;
  };
  /** A chat act that needs the chat's row in the list. */
  const withSession = (fn: (s: SessionSummary) => boolean | void) => withChat((p) => {
    const s = h.session(p);
    return s ? fn(s) : false;
  });
  const page = (id: Parameters<typeof pageHref>[0]) => () => go(pageHref(id, h.unfolded()));
  const rows: [KeyId, () => boolean][] = [
    ["settings.open", () => (openSettings(), true)],
    ["go.settings", () => (openSettings(), true)],
    ["go.projects", page("projects")],
    ["go.overseer", page("overseer")],
    ["go.usage", page("usage")],
    ["go.agents", page("agents")],
    ["go.overview", page("overview")],
    ["go.orgs", page("orgs")],
    ["go.shares", page("shares")],
    ["go.mesh", page("mesh")],
    ...SETTINGS_TABS.map((t): [KeyId, () => boolean] => [`settings-tab.${t}`, () => (openSettings(t), true)]),
    ["nav.back", () => (history.back(), true)],
    ["nav.forward", () => (history.forward(), true)],
    ["session.new", () => (h.startNewSession(), true)],
    ["details.toggle", withChat((p) => h.toggleDetails(p))],
    ...TABS.map((t, i): [KeyId, () => boolean] => [`details.tab${(i + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`, withChat((p) => h.detailsAt(p, t.id))]),
    ["chat.changes", withChat((p) => openChatChanges(p, h.cwdOf(p)))],
    ["session.archive", withSession((s) => archiveChat(s, h.archiveStart))],
    [
      "session.rename",
      withSession((s) => {
        const why = renameReasonOf(s);
        if (why) return say(why);
        // The palette's own title field, opened on this chat; focus goes back where it was.
        openPalette({ rename: s.path, trigger: document.activeElement instanceof HTMLElement ? document.activeElement : null });
      }),
    ],
    ["chat.focus", withChat(focusMessageBox)],
    ["chat.hide-tools", withChat(toggleToolCalls)],
    ["chat.hide-thinking", withChat(toggleThinking)],
    ["chat.copy-reply", withChat(copyLastReply)],
    ["chat.project", withSession((s) => openChatProject(s) || say(CHAT_REASON.noProject))],
    [
      "chat.attach",
      withChat((p) => {
        const why = composerRefusal(p, false);
        if (why) return say(why);
        composerOf(p)!.attach(); // inside the keydown: the picker needs the gesture
      }),
    ],
    [
      "chat.playbooks",
      withChat((p) => {
        const why = composerRefusal(p, true);
        if (why) return say(why);
        composerOf(p)!.playbooks();
      }),
    ],
  ];
  const offs = rows.map(([id, run]) => bindKey(id, run));
  return () => {
    for (const off of offs) off();
    if (host === h) host = null;
  };
}
