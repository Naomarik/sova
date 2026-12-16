import { batch, createEffect, createMemo, createResource, createSignal, createUniqueId, For, Match, on, onCleanup, onMount, Show, Switch } from "solid-js";
import { Portal } from "solid-js/web";
import type { SessionSummary } from "../../shared/protocol";
import { isKeyId, keyAria, keyHint, keyRow } from "../commands/keys";
import { archiveChat, archiveReasonOf, copyLastReply, focusMessageBox, openChatProject, pageHref, renameReasonOf, toggleThinking, toggleToolCalls } from "../commands/app-keys";
import { CHAT_REASON, hasReplyOf, projectIdOf } from "../commands/chat-acts";
import { composerOf } from "../commands/composers";
import { isPhone, onPaletteDismiss, type PaletteHost, type PaletteRequest } from "../commands/palette-open";
import { listProjects } from "../lib/api";
import { extHref } from "../lib/ext-route";
import { formatChord, SUBMIT_CHORD, submitsDialog } from "../lib/key-bindings";
import { groupHref } from "../lib/group-route";
import { activeSetId, chooseKeyboardSet, editKey, keyboardSets } from "../lib/keyboard-sets";
import { hostOf, sessionHrefOn } from "../lib/mesh";
import { activeRowOf } from "../lib/palette-active";
import {
  actionRows,
  activeAfter,
  besideOf,
  commandActs,
  cycleTab,
  escapeStep,
  filterRows,
  focusAfterClose,
  flatRows,
  keepRows,
  keyboardSetRows,
  moreLine,
  focusOnOpen,
  PALETTE_TABS,
  paletteGroups,
  projectActs,
  projectRows,
  sameRows,
  sessionActs,
  sessionRows,
  TAB_LABEL,
  tabArrow,
  viewRows,
  type Beside,
  type PaletteChat,
  type PaletteKind,
  type PaletteRow,
  type PaletteTab,
  type RowAct,
} from "../lib/palette";
import { TABS as DETAILS_TABS, type TabId } from "../lib/pane-tabs";
import { projectHref } from "../lib/projects-route";
import { renameSession } from "../lib/session-actions";
import { groupNameOf, sessionGroups } from "../lib/session-groups";
import { openSettings, SETTINGS_TAB_LABEL, SETTINGS_TABS, type SettingsTab } from "../lib/settings-nav";
import { setSpine, spine } from "../lib/spine";
import { isOpenOverlay, keyPlatform, OVERLAY_CANDIDATES, type ElementLike } from "../lib/type-anywhere";
import { announce, hideThinking, hideTools } from "../lib/ui-state";
import { TitleField } from "./TitleField";
import { Icon, trapFocus, type IconName } from "./ui";
import "../command-palette.css";

const KIND_ICON: Record<PaletteKind, IconName> = { session: "chat", project: "folder", view: "arrow-right", action: "command" };

/** A row's own menu, open over the list (Alt+Enter). */
interface RowMenu {
  row: PaletteRow;
  acts: RowAct[];
  active: number;
  /** Its top, in the dialog's own pixels: under the row it's for. */
  top: number;
}

/** What the dialog shows: the list, a row's menu over it, a session's title field, or the keyboard sets. */
type Mode = { kind: "list" } | { kind: "rename"; path: string } | { kind: "sets" };

/**
 * The command palette (§app/command-palette): every session, project, view and action, searched from
 * one field; opened by Ctrl/⌘+K anywhere, by a composer's "+" (at Actions, on that chat) and by the rename key
 * (straight on that chat's title field). Loaded
 * on its first opening (App's `lazy`), so nothing here runs before.
 */
export default function CommandPalette(props: { request: PaletteRequest; host: PaletteHost; onClose(): void }) {
  const uid = createUniqueId();
  const listId = `palette-list-${uid}`;
  const optionId = (key: string) => `palette-${uid}-${key.replace(/[^A-Za-z0-9_-]/g, "_")}`;

  const [query, setQuery] = createSignal("");
  const [tab, setTab] = createSignal<PaletteTab>(props.request.tab);
  const [menu, setMenu] = createSignal<RowMenu | null>(null);
  // The rename key opens it straight on that chat's title field; Esc there closes it.
  const openedOnRename = !!props.request.rename;
  const [mode, setMode] = createSignal<Mode>(props.request.rename ? { kind: "rename", path: props.request.rename } : { kind: "list" });
  /** The search field; not drawn while the palette shows a title field. */
  let input: HTMLInputElement | undefined;
  let dialog!: HTMLDivElement;
  let menuEl: HTMLDivElement | undefined;

  // ---- what the rows read --------------------------------------------------------------------

  /** The chat the chat actions act on: a "+"'s own, else the one on screen. */
  const chatPath = () => props.request.path ?? props.host.current();
  const sessionOf = (path: string | null): SessionSummary | undefined => (path ? props.host.sessions()?.find((s) => s.path === path) : undefined);

  /** Why the last reply can't be copied, or null: a string, so a transcript that grows while a reply streams changes
      nothing downstream until the reason itself does. It asks only whether a reply is there (from the newest row
      back), never builds the reply's text, so a streamed word costs it next to nothing. */
  const replyReason = createMemo((): string | null => {
    const has = hasReplyOf(chatPath());
    return has === null ? CHAT_REASON.noTranscript : has ? null : CHAT_REASON.noReply;
  });

  const chat = createMemo(
    (): PaletteChat | null => {
      const path = chatPath();
      if (!path) return null;
      const c = composerOf(path);
      const s = sessionOf(path);
      return {
        off: c ? c.off() : null,
        composer: !!c,
        hideTools: hideTools(path),
        hideThinking: hideThinking(path),
        playbooks: !!c?.canPlaybooks(),
        archive: s ? archiveReasonOf(s) : CHAT_REASON.notListed,
        rename: s ? renameReasonOf(s) : CHAT_REASON.notListed,
        model: !!c?.canPickModel(),
        project: projectIdOf(s) ? null : CHAT_REASON.noProject,
        reply: replyReason(),
      };
    },
    null,
    // The same facts: the action rows needn't be rebuilt.
    { equals: (a, b) => a === b || (!!a && !!b && (Object.keys(a) as (keyof PaletteChat)[]).every((k) => a[k] === b[k])) },
  );

  // Projects are the one list the page doesn't hold: read once per opening.
  const [projects] = createResource(() => listProjects().then((l) => l.projects));

  // Each kind of row in its own memo, so a change to one (the sessions list refreshing, the chat's state) rebuilds only
  // its own rows.
  const sessionList = createMemo(() => sessionRows(props.host.sessions() ?? [], props.host.current()));
  const projectList = createMemo(() => projectRows(projects.latest ?? []));
  const viewList = createMemo(() =>
    viewRows({
      settingsTabs: SETTINGS_TABS.map((id) => ({ id, label: SETTINGS_TAB_LABEL[id] })),
      detailsTabs: DETAILS_TABS,
      chatOpen: !!chatPath(),
      extensions: props.host.extensions(),
    }),
  );
  const actionList = createMemo(() => actionRows({ chat: chat(), unfolded: props.host.unfolded() }));

  // A row that didn't change stays the object it was (keepRows), and a rebuild that changed nothing stops here, so the
  // list redraws only the rows that changed.
  const kept = new Map<string, PaletteRow>();
  const rows = createMemo((): PaletteRow[] => keepRows(kept, [...sessionList(), ...projectList(), ...viewList(), ...actionList()]), [], { equals: sameRows });

  const setRows = createMemo(() => {
    const sets = keyboardSets();
    return filterRows(keyboardSetRows(sets?.sets ?? [], activeSetId()), query());
  });

  const groups = createMemo(() =>
    mode().kind === "sets" ? (setRows().length ? [{ id: "action" as const, label: "Keyboard sets", rows: setRows(), more: 0 }] : []) : paletteGroups(rows(), tab(), query()),
  );
  const shown = createMemo(() => flatRows(groups()));
  /** The active row, held by its key (lib/palette-active): a refresh that moves rows keeps it on the row the person
      chose, or none once it's gone. */
  const active = activeRowOf(shown);

  // The search or the tab changed: the first row that can act once something is typed, none otherwise.
  createEffect(on([query, tab, mode], () => active.setIndex(activeAfter(shown(), query())), { defer: true }));

  const hint = (id: string | undefined): string => (id && isKeyId(id) ? keyHint(id) : "");
  /** The row's key for a screen reader, in aria-keyshortcuts' own form; none for a sequence (commands/keys keyAria). */
  const aria = (id: string | undefined): string | undefined => (id && isKeyId(id) ? keyAria(id) : undefined);
  /** The key that starts a new session with what was typed: Ctrl+Enter, ⌘Enter on a Mac (a form dialog's "do it"). */
  const submitKey = formatChord(SUBMIT_CHORD, keyPlatform.mac);

  // ---- closing ---------------------------------------------------------------------------------

  /**
   * Closed: focus back to what had it when it opened (the "+", or the page at Ctrl/⌘+K). Opened over another dialog
   * (Settings, Worktrees), focus goes back into that dialog: to what had it there, else the dialog itself.
   */
  const dismiss = () => {
    const to = props.request.trigger;
    props.onClose();
    queueMicrotask(() => {
      const open = [...document.querySelectorAll<HTMLElement>(OVERLAY_CANDIDATES)].filter((el) => isOpenOverlay(el as unknown as ElementLike));
      // The last one drawn is on top: dialogs are portalled to the end of the page as they open.
      focusAfterClose<HTMLElement>(to, open.at(-1) ?? null)?.focus();
    });
  };
  // Ctrl/⌘+K pressed again closes it the same way (commands/palette-open togglePalette).
  onCleanup(onPaletteDismiss(dismiss));
  /** Closed by a row that moves focus itself (a route, a dialog): nothing given back. */
  const leave = () => props.onClose();
  const go = (href: string) => {
    leave();
    location.hash = href;
  };

  // ---- acting ----------------------------------------------------------------------------------

  /** A session's route, on its host (Sidebar's sessionHref, which this file can't import). */
  const openSession = (path: string) => go(sessionHrefOn(hostOf(path), path));

  /** Archive, with Undo: the archive key's own (commands/app-keys). */
  const archive = (path: string) => {
    const s = sessionOf(path);
    if (!s || archiveReasonOf(s)) return;
    dismiss();
    archiveChat(s, props.host.archiveStart);
  };

  const PAGES = ["overview", "projects", "orgs", "shares", "mesh", "usage", "agents", "overseer"] as const;
  const runView = (id: string) => {
    if (id === "settings") return leave(), openSettings();
    if (id.startsWith("settings:")) return leave(), openSettings(id.slice("settings:".length) as SettingsTab);
    const page = PAGES.find((p) => p === id);
    if (page) return go(pageHref(page, props.host.unfolded()));
    if (id.startsWith("ext:")) return go(extHref(id.slice("ext:".length)));
    if (id.startsWith("details:")) {
      const path = chatPath();
      if (!path) return;
      leave();
      props.host.detailsAt(path, id.slice("details:".length) as TabId);
    }
  };

  /** An action picked. Synchronous to the end: Attach images must open the picker inside the
      click or key press that picked it. */
  const runAction = (id: string) => {
    const path = chatPath();
    const composer = composerOf(path);
    switch (id) {
      case "new-session":
        leave();
        return props.host.startNewSession();
      case "details":
        if (!path) return;
        leave();
        return props.host.toggleDetails(path);
      case "archive":
        return path && archive(path);
      case "rename":
        return path && startRename(path);
      case "focus":
        leave();
        // After the palette is gone, so its focus trap doesn't take the caret back.
        return path && queueMicrotask(() => focusMessageBox(path));
      case "copy-reply":
        // Copied inside this key press or click: the clipboard asks for the gesture.
        if (path) copyLastReply(path);
        return dismiss();
      case "project":
        leave();
        return openChatProject(sessionOf(path));
      case "back":
        leave();
        return history.back();
      case "forward":
        leave();
        return history.forward();
      case "model":
        dismiss();
        // After focus went back: the flyout anchors to the "+" and takes focus itself.
        return queueMicrotask(() => composer?.pickModel());
      case "sidebar": {
        const on = !spine();
        setSpine(on);
        announce(on ? "Sessions pane collapsed." : "Sessions pane expanded.");
        return dismiss();
      }
      case "hide-tools":
        if (path) toggleToolCalls(path); // says so itself, through the status region
        return dismiss();
      case "hide-thinking":
        if (path) toggleThinking(path);
        return dismiss();
      case "attach":
        composer?.attach(); // first, before anything else runs: the picker needs this gesture
        return leave();
      case "playbooks":
        leave();
        return composer?.playbooks();
      case "shortcuts":
        leave();
        return props.host.showShortcuts();
      case "edit-keys":
        leave();
        return editKey();
      case "keyboard-set":
        return batch(() => {
          setMode({ kind: "sets" });
          setQuery("");
        });
    }
  };

  const run = (row: PaletteRow) => {
    if (row.disabled) return;
    if (mode().kind === "sets") {
      dismiss();
      return void chooseKeyboardSet(row.id);
    }
    if (row.kind === "session") return openSession(row.id);
    if (row.kind === "project") return go(projectHref(row.id));
    if (row.kind === "view") return runView(row.id);
    runAction(row.id);
  };

  // ---- rename ----------------------------------------------------------------------------------

  const startRename = (path: string) => {
    batch(() => {
      setMenu(null);
      setMode({ kind: "rename", path });
    });
  };
  const renaming = createMemo(() => {
    const m = mode();
    return m.kind === "rename" ? (sessionOf(m.path) ?? null) : null;
  });
  const backToList = () => {
    batch(() => {
      setMode({ kind: "list" });
      setMenu(null);
    });
    queueMicrotask(() => input?.focus());
  };

  // ---- a row's own menu (Alt+Enter) -------------------------------------------------------------

  const besideFor = (path: string): Beside => {
    const cur = sessionOf(props.host.current());
    const picked = sessionOf(path);
    return besideOf(cur ? { path: cur.path, groupId: cur.groupId } : null, { path, groupId: picked?.groupId, scratch: picked?.scratch }, {
      name: (id) => groupNameOf(sessionGroups(), id),
      href: (id, p) => groupHref(id, p),
    });
  };

  const actsOf = (row: PaletteRow): RowAct[] => {
    if (row.kind === "session") {
      const s = sessionOf(row.id);
      return sessionActs({ beside: besideFor(row.id), rename: s ? renameReasonOf(s) : null, archive: s ? archiveReasonOf(s) : null });
    }
    if (row.kind === "project") return projectActs(row.label);
    return commandActs(row, (id) => isKeyId(id) && keyRow(id).rebindable);
  };

  const openMenu = (row: PaletteRow) => {
    if (mode().kind !== "list") return;
    const box = dialog.getBoundingClientRect();
    const at = document.getElementById(optionId(row.key))?.getBoundingClientRect();
    const below = at ? at.bottom - box.top : 0;
    setMenu({ row, acts: actsOf(row), active: 0, top: below });
    queueMicrotask(() => {
      // The dialog clips what overflows it: with no room under the row, the menu goes above it.
      const h = menuEl?.offsetHeight ?? 0;
      if (at && below + h > box.height - 8) setMenu((m) => (m ? { ...m, top: Math.max(8, at.top - box.top - h) } : m));
      focusMenuItem(0);
    });
  };
  const closeMenu = () => {
    setMenu(null);
    queueMicrotask(() => input?.focus());
  };
  const focusMenuItem = (i: number) => {
    setMenu((m) => (m ? { ...m, active: i } : m));
    menuEl?.querySelectorAll<HTMLElement>("[role=menuitem]")[i]?.focus();
  };

  const runAct = (row: PaletteRow, act: RowAct) => {
    if (act.disabled) return;
    setMenu(null);
    switch (act.id) {
      case "open":
        return run(row);
      case "run":
        return run(row);
      case "beside": {
        const b = besideFor(row.id);
        return "href" in b && go(b.href);
      }
      case "details":
        leave();
        return props.host.detailsAt(row.id, "session");
      case "rename":
        return startRename(row.id);
      case "archive":
        return archive(row.id);
      case "new-session-in": {
        const root = projects.latest?.find((p) => p.id === row.id)?.root;
        leave();
        return props.host.startNewSession(root ? { cwd: root } : {});
      }
      case "change-key":
        leave();
        return row.keyId && isKeyId(row.keyId) ? editKey(row.keyId) : openSettings("keyboard");
    }
  };

  const onMenuKey = (e: KeyboardEvent) => {
    const m = menu();
    if (!m || e.isComposing) return;
    const n = m.acts.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      focusMenuItem((m.active + (e.key === "ArrowDown" ? 1 : -1) + n) % n);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      focusMenuItem(e.key === "Home" ? 0 : n - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      runAct(m.row, m.acts[m.active]!);
    } else if (e.key === "Escape" || e.key === "ArrowLeft") {
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
    } else if (e.key === "Tab") {
      e.preventDefault();
      closeMenu();
    }
  };

  // ---- the field's keys ------------------------------------------------------------------------

  /** Brings the row at this place into view (the arrows' move). */
  const scrollToRow = (i: number) => {
    const row = shown()[i];
    if (row) document.getElementById(optionId(row.key))?.scrollIntoView({ block: "nearest" });
  };

  const switchTab = (to: PaletteTab) => {
    if (mode().kind !== "list") return;
    setTab(to);
  };

  const onFieldKey = (e: KeyboardEvent) => {
    if (e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      scrollToRow(active.move(e.key === "ArrowDown" ? 1 : -1));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (submitsDialog(e) && mode().kind === "list") {
        // Ctrl/⌘+Enter: a new session that starts with what was typed (§app.command-palette/picking). Tab moves focus.
        const text = query().trim();
        leave();
        props.host.startNewSession(text ? { text } : {});
        return;
      }
      if (e.altKey) {
        const row = active.row();
        if (row) openMenu(row);
        return;
      }
      const row = active.enterRow();
      if (row) run(row);
      return;
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      // Alt or Ctrl with an arrow changes tab wherever the caret is; a plain arrow only at the field's ends.
      const field = e.currentTarget as HTMLInputElement;
      const dir = tabArrow(
        e.key,
        { start: field.selectionStart ?? 0, end: field.selectionEnd ?? 0, length: field.value.length },
        { alt: e.altKey, ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey },
      );
      if (dir === null) return;
      if (mode().kind === "sets") {
        if (dir === -1) {
          e.preventDefault();
          backToList();
        }
        return;
      }
      e.preventDefault();
      switchTab(cycleTab(tab(), dir));
    }
  };

  // Esc is the palette's alone while it is open, wherever focus is: taken on the window's capture, before any other
  // listener (a dialog under the palette listens on the document), and stopped there, so one Esc closes only the
  // palette, or only its menu, rename or keyboard sets (escapeStep).
  const onEscape = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.isComposing) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const m = mode().kind;
    const step = escapeStep({ menu: !!menu(), mode: m, openedOnRename });
    if (step === "close-menu") return closeMenu();
    if (step === "back") return backToList();
    dismiss();
  };
  window.addEventListener("keydown", onEscape, true);
  onCleanup(() => window.removeEventListener("keydown", onEscape, true));

  // On a phone the dialog takes focus instead of the field, so no keyboard comes up; tapping the
  // field still types. trapFocus leaves focus where it is once it's inside.
  // Opened on a rename there is no field: the title field takes focus itself.
  onMount(() => focusOnOpen(isPhone(), dialog, input));

  // ---- drawing ---------------------------------------------------------------------------------

  const Option = (p: { row: PaletteRow }) => {
    const row = p.row;
    const key = () => hint(row.keyId);
    return (
      <div
        class="palette-option"
        id={optionId(row.key)}
        role="option"
        aria-selected={active.key() === row.key ? "true" : "false"}
        data-active={active.key() === row.key ? "" : undefined}
        aria-disabled={row.disabled ? "true" : undefined}
        aria-checked={row.checked === undefined ? undefined : row.checked ? "true" : "false"}
        aria-keyshortcuts={aria(row.keyId)}
        onPointerMove={() => {
          if (active.key() !== row.key) active.setKey(row.key);
        }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => run(row)}
      >
        <span class="palette-option-icon" aria-hidden="true">
          <Show when={row.checked !== undefined} fallback={<Icon name={KIND_ICON[row.kind]} small />}>
            <Show when={row.checked}>
              <Icon name="check" small />
            </Show>
          </Show>
        </span>
        <span class="palette-option-text">
          <span class="palette-option-line">
            <span class="palette-option-label">{row.label}</span>
            <Show when={row.desc}>
              <span class="palette-option-meta"> · {row.desc}</span>
            </Show>
          </span>
          <Show when={row.disabled}>
            <span class="palette-option-desc">{row.disabled}</span>
          </Show>
        </span>
        <Show when={key()}>
          <kbd class="palette-option-keys">{key()}</kbd>
        </Show>
      </div>
    );
  };

  const emptyLine = (): string => {
    const q = query().trim();
    if (mode().kind === "sets") return q ? `No keyboard set matches “${q}”.` : "No keyboard sets yet.";
    if (q) return `Nothing matches “${q}”. ${submitKey} starts a new session with it.`;
    if (tab() === "projects") return projects.error ? `Couldn't read the projects. ${(projects.error as Error).message}` : projects.loading ? "Reading the projects…" : "Sova has no projects yet.";
    if (tab() === "sessions") return `No sessions yet. ${submitKey} starts one.`;
    return "Nothing here yet.";
  };

  const placeholder = () => (mode().kind === "sets" ? "Choose a keyboard set" : "Search sessions, projects, views and actions");

  return (
    <Portal>
      <div class="scrim" onClick={dismiss} />
      <div
        class="modal palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        ref={(el) => {
          dialog = el;
          trapFocus(el);
        }}
      >
        <div class="sheet-grip" aria-hidden="true" />
        <Switch>
          <Match when={mode().kind === "rename"}>
            <div class="palette-rename">
              <Show when={renaming()} fallback={<p class="palette-note">That session isn't in the list anymore.</p>}>
                {(s) => (
                  <>
                    <p class="palette-rename-label" id={`palette-rename-${uid}`}>
                      Rename “{s().title}”. Enter saves; an empty title goes back to its first message.
                    </p>
                    <TitleField
                      initial={s().title}
                      label={`Rename ${s().title}`}
                      describedBy={`palette-rename-${uid}`}
                      onDone={(title) => {
                        const target = s();
                        dismiss();
                        void renameSession(target, title).then((ok) => ok && props.host.refresh());
                      }}
                      onCancel={openedOnRename ? dismiss : backToList}
                    />
                  </>
                )}
              </Show>
            </div>
          </Match>
          <Match when={mode().kind !== "rename"}>
            <div class="palette-search">
              <Show when={mode().kind === "sets"}>
                <button type="button" class="button button-ghost button-sm palette-back" onClick={backToList} title="Back to everything (←)">
                  <Icon name="chevron-left" small />
                  Keyboard sets
                </button>
              </Show>
              <input
                ref={input}
                class="input palette-input"
                type="text"
                role="combobox"
                aria-label={placeholder()}
                aria-expanded="true"
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={active.row() ? optionId(active.row()!.key) : undefined}
                placeholder={placeholder()}
                autocomplete="off"
                spellcheck={false}
                value={query()}
                onInput={(e) => setQuery(e.currentTarget.value)}
                onKeyDown={onFieldKey}
              />
            </div>
            <Show when={mode().kind === "list"}>
              <div class="tabs palette-tabs" role="tablist" aria-label="Show">
                <For each={PALETTE_TABS}>
                  {(t) => (
                    <button
                      type="button"
                      class="tab"
                      classList={{ "tab-active": tab() === t }}
                      role="tab"
                      aria-selected={tab() === t ? "true" : "false"}
                      aria-controls={listId}
                      tabindex="-1"
                      title={`Show ${t === "all" ? "everything" : TAB_LABEL[t].toLowerCase()} (Alt+← Alt+→)`}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        switchTab(t);
                        input?.focus();
                      }}
                    >
                      {TAB_LABEL[t]}
                    </button>
                  )}
                </For>
              </div>
            </Show>
            <div class="palette-list" id={listId} role="listbox" aria-label={mode().kind === "sets" ? "Keyboard sets" : `${TAB_LABEL[tab()]} results`}>
              {/* Groups by id and rows by object (kept across a rebuild): a refresh redraws only what changed. */}
              <For each={groups().map((g) => g.id)}>
                {(id) => {
                  const g = () => groups().find((x) => x.id === id);
                  return (
                    <Show when={g()}>
                      {(group) => (
                        <div role="group" aria-labelledby={`palette-${uid}-g-${id}`}>
                          <p class="popover-label" id={`palette-${uid}-g-${id}`} role="presentation">
                            {group().label}
                          </p>
                          <For each={group().rows}>{(row) => <Option row={row} />}</For>
                          <Show when={moreLine(group(), tab())}>{(line) => <p class="palette-more">{line()}</p>}</Show>
                        </div>
                      )}
                    </Show>
                  );
                }}
              </For>
              <Show when={shown().length === 0}>
                <p class="palette-note" role="status">
                  {emptyLine()}
                </p>
              </Show>
            </div>
          </Match>
        </Switch>
        <Show when={menu()}>
          {(m) => (
            <div
              ref={menuEl}
              class="popover palette-menu"
              role="menu"
              aria-label={`${m().row.label}: actions`}
              style={{ top: `${m().top}px` }}
              onKeyDown={onMenuKey}
            >
              <For each={m().acts}>
                {(act, i) => (
                  <div
                    class="popover-item"
                    classList={{ "popover-item-detail": !!act.disabled }}
                    role="menuitem"
                    tabindex="-1"
                    aria-disabled={act.disabled ? "true" : undefined}
                    onClick={() => runAct(m().row, act)}
                    onPointerMove={() => m().active !== i() && focusMenuItem(i())}
                  >
                    <Show when={act.disabled} fallback={act.label}>
                      <span class="popover-item-text">
                        <span class="popover-item-label">{act.label}</span>
                        <span class="popover-item-desc">{act.disabled}</span>
                      </span>
                    </Show>
                  </div>
                )}
              </For>
            </div>
          )}
        </Show>
        <p class="palette-foot">
          {/* Esc closes the list; from the sets or a rename it goes back to the list first (a rename the key opened
              has no list behind it: Esc closes). */}
          <span>
            {mode().kind === "list" || openedOnRename ? "Close" : "Back"} <kbd>Esc</kbd>
          </span>
          <Show when={mode().kind === "list"}>
            {/* Alt (or Ctrl) with an arrow changes tab anywhere in the field; a plain arrow still does at its ends. */}
            <span>
              Change tab <kbd>Alt+←</kbd> <kbd>Alt+→</kbd>
            </span>
            <span>
              Row actions <kbd>Alt+Enter</kbd>
            </span>
            <span>
              New session with this text <kbd>{submitKey}</kbd>
            </span>
          </Show>
        </p>
      </div>
    </Portal>
  );
}
