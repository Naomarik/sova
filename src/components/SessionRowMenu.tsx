/**
 * The Agents board row's ⋯ menu (§app.insights/team-cards), in a file of its own so a test can draw
 * it (src/lib/session-row-menu.test.ts): everything it needs from the board comes in through its
 * props and the page's extension list. It is the "session" menu place (src/lib/menu-place.ts):
 * Sova's own items first, Copy Path among them as the place's built-in, then what extensions add.
 */
import { createMemo, For, type JSX, Show, useContext } from "solid-js";
import type { SessionSummary } from "../../shared/protocol";
import type { BoardRow } from "../lib/agents-board";
import { REGENERATE_TITLE_DESC, REGENERATING_LABEL, regeneratingTitle } from "../lib/auto-title";
import { type MenuBuiltIn, type MenuEntry, menuGroups, runMenuEntry, sameGroups } from "../lib/menu-place";
import { ExtensionsContext } from "../lib/reply-place";
import { archivedProjectOf, unarchivedProjectOf } from "../lib/drag-archive";
import { peerGroupReason } from "../lib/drag-overlay";
import { hostLabel, hostOf } from "../lib/mesh";
import { archiveSession, deleteScratch, regenerateSessionTitleNow, renameSession } from "../lib/session-actions";
import { SCRATCH_NO_GROUP } from "../../shared/scratch-sessions";
import { groupNameOf, loadSessionGroups, quoted, sessionGroups, setSessionGroup } from "../lib/session-groups";
import { announce, copyText, toast } from "../lib/ui-state";
import { ActionMenu, type ActionMenuApi } from "./ActionMenu";
import { MenuAdded, MenuBuiltIns } from "./MenuPlace";
import { Icon } from "./ui";

/** What the menu needs from the board: the gestures that reach past it. */
export interface RowMenuCtx {
  setRenaming(path: string | null): void;
  /** Read the list again after a change to the session at `path` (another host's: that host's list too). */
  onRefresh(path?: string): void;
  onArchiveChanged(path: string, archived: boolean): void;
  onOpenSubagents(path: string): void;
  /** The session whose Session details pane is open beside the board, if any. */
  detailsPath: string | null;
  onOpenDetails(path: string): void;
}

/** Sova's own contributions to the session menu place, drawn last in the Organize group. */
export const SESSION_MENU_BUILT_INS: readonly MenuBuiltIn<SessionSummary>[] = [
  {
    id: "sova.copy-path",
    rows: (s) => [{ label: "Copy Path", aria: `Copy the path of ${quoted(s.title)}`, icon: "copy", run: () => void copyText(s.path, "Copied path.") }],
  },
];

/** Run an extension's entry for this session, and say how it went. */
const runEntry = async (entry: MenuEntry, session: string) => {
  const said = await runMenuEntry(entry, session);
  toast(said);
  announce(said);
};

/** The ⋯ button's name, the same on the Agents board and a project's Sessions tab. */
export const rowMenuLabel = (title: string) => `Actions for ${quoted(title)}`;

/** The ⋯ menu: every action the row has but opening it (its title link does), the only door to them at folded width.
    `extra`: a page's own items (a project's Merge Branch and Remove Worktree…), a group after everything else. */
export function RowMenu(props: {
  row: BoardRow;
  ctx: RowMenuCtx;
  archive: { label: string; blocked: string | null } | null;
  extra?: (menu: ActionMenuApi) => JSX.Element;
}) {
  const s = () => props.row.session;
  /** What extensions add, for a session on this host only: an extension is this host's. */
  const extensions = useContext(ExtensionsContext);
  const added = createMemo(() => (hostOf(s().path) === null ? menuGroups(extensions(), "session") : []), [], { equals: sameGroups });
  const setTitle = async (title: string | null) => {
    if (await renameSession(s(), title)) props.ctx.onRefresh(s().path);
  };
  /** Groups are this host's: another host's row says so before the press, in the session list's drop overlay's words. */
  const groupBlocked = () => {
    const host = hostOf(s().path);
    // A scratch session stays in Scratch (the server refuses too).
    return host ? peerGroupReason(hostLabel(host)) : s().scratch ? SCRATCH_NO_GROUP : "";
  };
  const move = async (id: string | null) => {
    const before = groupNameOf(sessionGroups(), s().groupId);
    if (id === (s().groupId ?? null)) return;
    if (!(await setSessionGroup(s().path, id))) return;
    const after = groupNameOf(sessionGroups(), id ?? undefined);
    const done = id === null ? `Removed from ${before ? quoted(before) : "the group"}.` : `${before ? "Moved" : "Added"} to ${quoted(after ?? "the group")}.`;
    toast(done);
    announce(done);
    props.ctx.onRefresh(s().path);
  };
  return (
    <ActionMenu label={rowMenuLabel(s().title)} title="Session actions" class="board-more">
      {(menu) => (
        <Show
          when={menu.screen() === "groups"}
          fallback={
            <div class="model-menu-list" role="menu" aria-label={rowMenuLabel(s().title)}>
              <div class="model-menu-group" role="group" aria-label="Open">
                <menu.Item
                  label={props.ctx.detailsPath === s().path ? "Close Session Details" : "Session Details"}
                  aria={`${props.ctx.detailsPath === s().path ? "Close the session details" : "Session details"} of ${quoted(s().title)}`}
                  icon={<Icon name="info" small />}
                  onRun={() => props.ctx.onOpenDetails(s().path)}
                />
                <menu.Item
                  label="Open Subagents"
                  aria={`Open the subagents pane of ${quoted(s().title)}`}
                  icon={<Icon name="worker" small />}
                  keepFocus
                  onRun={() => props.ctx.onOpenSubagents(s().path)}
                />
              </div>
              {/* A chat Sova names itself keeps that name: no title actions at all. */}
              <Show when={!s().fixedName}>
                <div class="model-menu-group" role="group" aria-label="Title">
                  <menu.Item label="Rename…" aria={`Rename ${quoted(s().title)}`} icon={<Icon name="pencil" small />} keepFocus onRun={() => props.ctx.setRenaming(s().path)} />
                  <menu.Item
                    label="Regenerate Title"
                    aria={`Regenerate the title of ${quoted(s().title)}`}
                    icon={<Icon name="refresh" small />}
                    description={REGENERATE_TITLE_DESC}
                    disabled={regeneratingTitle(s().path) ? REGENERATING_LABEL : ""}
                    onRun={() => void regenerateSessionTitleNow(s(), () => props.ctx.onRefresh(s().path))}
                  />
                  <menu.Item
                    label="Reset to Original Title"
                    aria={`Reset ${quoted(s().title)} to its original title`}
                    icon={<Icon name="undo" small />}
                    description={s().originalTitle}
                    disabled={s().originalTitle === undefined ? "Not renamed." : ""}
                    onRun={() => void setTitle(null)}
                  />
                </div>
              </Show>
              <div class="model-menu-group" role="group" aria-label="Organize">
                <menu.Item
                  label="Move to Group…"
                  aria={`Move ${quoted(s().title)} into a group`}
                  icon={<Icon name="folder" small />}
                  description={groupNameOf(sessionGroups(), s().groupId) ?? undefined}
                  disabled={groupBlocked()}
                  stayOpen
                  onRun={() => {
                    void loadSessionGroups();
                    menu.show("groups");
                  }}
                />
                <Show when={props.archive}>
                  {(a) => (
                    <menu.Item
                      label={a().label}
                      aria={`${a().label} ${quoted(s().title)}`}
                      icon={<Icon name={s().scratch ? "trash" : "archive"} small />}
                      disabled={a().blocked ?? ""}
                      onRun={() => {
                        // A scratch session's Delete (§app.session-list/scratch): at once, the toast once the server says so.
                        if (s().scratch) return void deleteScratch(s());
                        const path = s().path;
                        const next = !s().archived;
                        void archiveSession(path, next, next ? archivedProjectOf(s()) : unarchivedProjectOf(s(), hostOf(path) === null)).then((ok) => ok && props.ctx.onArchiveChanged(path, next));
                      }}
                    />
                  )}
                </Show>
                <MenuBuiltIns menu={menu} builtIns={SESSION_MENU_BUILT_INS} subject={s()} />
              </div>
              <MenuAdded menu={menu} groups={added()} subject={quoted(s().title)} run={(e) => void runEntry(e, s().id)} />
              <Show when={props.extra}>
                {(extra) => (
                  <div class="model-menu-group" role="group" aria-label="Project">
                    {extra()(menu)}
                  </div>
                )}
              </Show>
            </div>
          }
        >
          <div class="model-menu-list" role="menu" aria-label="Move to group">
            <div class="model-menu-group" role="group" aria-label="Groups">
              <div class="list-group-label">Groups</div>
              <For each={[{ id: null as string | null, name: "No group" }, ...sessionGroups().map((g) => ({ id: g.id as string | null, name: g.name }))]}>
                {(g) => (
                  <menu.Item
                    label={g.name}
                    aria={g.id ? `Move ${quoted(s().title)} to ${quoted(g.name)}` : `Take ${quoted(s().title)} out of its group`}
                    icon={<Icon name={g.id === (s().groupId ?? null) ? "check" : "folder"} small />}
                    onRun={() => void move(g.id)}
                  />
                )}
              </For>
            </div>
          </div>
        </Show>
      )}
    </ActionMenu>
  );
}
