import { settingsPath } from "../../shared/settings-screen-names";
import { createMemo, createSignal, Index, Match, onCleanup, onMount, Show, Switch, type Accessor } from "solid-js";
import { ensureModels, thinkingLevelsFor } from "../lib/models";
import { modelSummaryLine } from "../lib/effort";
import { useHostScope } from "../lib/host-scope";
import { SANDBOX_ROWS, sandboxStateOf, type SandboxState } from "../lib/sandbox";
import { loginMenu, resendNote } from "../lib/claude-login";
import type { ContextState } from "../lib/context";
import type { ChatClaudeLogin, ClaudeAccountsInfo, SandboxInfo } from "../../shared/protocol";
import { ModelPicker, type ModelControl } from "./ModelMenu";
import { modelPanelRows, type FlyoutRow } from "./ModelPickButton";
import { usePaneId } from "../lib/pane-scope";
import { bindKey } from "../commands/keys";
import { toggleThinking, toggleToolCalls } from "../commands/app-keys";
import { hideThinking, hideTools } from "../lib/ui-state";
import { PLUS_COPY, plusMenu } from "../lib/plus-menu";
import { entryTitle, type MenuEntry, type MenuGroup } from "../lib/menu-place";
import { Icon } from "./ui";
import { openSettings } from "../lib/settings-nav";
import { EffortRing } from "./EffortRing";

/** What the chat view exposes so the flyout can show and change this session's thinking level. */
export interface ThinkingControl {
  /** Active level (one of the model's `thinkingLevels`), or null before hello reports one. */
  level: Accessor<string | null>;
  /** Level asked for, until the server's `{type:"thinking"}` echo — which may clamp it. */
  pending: Accessor<string | null>;
  /** Why changing is blocked right now (agent running, composer disabled), else null. */
  blocked: Accessor<string | null>;
  choose(level: string): void;
}

/** What the chat view exposes so the flyout (and the shield) can set this chat's sandbox state
    (§chat.sandbox/states). */
export interface SandboxControl {
  /** The runtime's last "sandbox" message; null = no sandbox extension, so there is no group. */
  state: Accessor<SandboxInfo | null>;
  /** The state asked for, until the server's answer. */
  pending: Accessor<SandboxState | null>;
  set(state: SandboxState): void;
}

/** What the chat view exposes so the flyout can move this chat to another Claude login
    (§app.claude-logins/switch-login). */
export interface LoginControl {
  /** The chat's login and its waiting pick (WS "claude_login"). */
  login: Accessor<ChatClaudeLogin | null>;
  /** This device's logins (GET /api/claude/accounts), read at each opening; null until it lands. */
  info: Accessor<ClaudeAccountsInfo | null>;
  /** Why that read failed, else null. */
  error: Accessor<string | null>;
  /** Reads them again: the panel does at each opening. */
  refresh(): void;
  /** A reply is running: a pick waits for it to end. */
  running: Accessor<boolean>;
  /** The chat's context fill, for the resend note (§app.claude-logins/switch-cost). */
  context: Accessor<ContextState | undefined>;
  choose(id: string): void;
  /** Drops the waiting pick. */
  cancel(): void;
}

/** The flyout's panels: the "+" button's short menu, the indicator's model panel, the model menu's
    picker the model panel opens, the login label's login panel, and the sandbox shield's panel. */
export type FlyoutPanel = "plus" | "model" | "picker" | "login" | "sandbox";

/** What the composer gets on mount so a second trigger — the model indicator — can open
    this one popover, anchored above itself. */
export interface ComposerMenuApi {
  /** Shows the flyout on `panel`, anchored above `anchor` (the "+" button when it's omitted). */
  show(panel: FlyoutPanel, anchor?: HTMLElement): void;
  close(): void;
  /** The popover is open right now — a caller's `aria-expanded`. */
  open: Accessor<boolean>;
  /** The element it's anchored to while open, so a second trigger knows the flyout is its own. */
  anchor: Accessor<HTMLElement | null>;
}

/** One row of a panel. Rendering order is this array's order, separators included. */
type Row = FlyoutRow;

/**
 * The composer's `plus` button and its flyout: one native popover anchored ABOVE whatever opened
 * it, in the model menu's visual family. The ghost `plus` button opens the **plus** panel, a short menu
 * (Attach images, Playbooks, then the Hide tool calls and Hide thinking toggles); the full list of
 * actions stays on Ctrl/⌘+K's command palette. The composer's model indicator opens the
 * **model** panel (the Model row and this model's Thinking ladder); the Model row opens the model
 * menu's **picker**, which comes back to the model panel. The Claude login label, where shown, opens
 * the **login** panel, and the sandbox shield the **sandbox** panel. Ctrl/⌘+P opens the picker.
 */
export function ComposerMenu(props: {
  /** The composer is disabled (TUI-live, connecting, reconnecting): nothing here acts. */
  disabled: boolean;
  /** The chat this composer writes to: the Hide toggles are its view preferences. */
  path: string;
  /** Why the composer takes nothing now (its reason line's words), or null: Attach images and Playbooks say it. */
  reason: string | null;
  /** The Lookbook's boxes: the "+" menu holds Attach images alone, and no key opens the flyout. */
  attachOnly?: boolean;
  /** Opens the composer's file picker, synchronously: a phone opens a picker only from the gesture itself. */
  onAttach(): void;
  /** A Sova chat's Playbooks dialog; absent in a watch view, which can't send one. */
  onPlaybooks?: () => void;
  /** The rows extensions add after Sova's (§app.extensions/plus-menu), and running one. */
  added?: readonly MenuGroup[];
  onAdded?: (entry: MenuEntry) => void;
  /** Chat sessions only: the model picker's controls. */
  model?: ModelControl | null;
  /** Chat sessions only: this session's thinking ladder. */
  thinking?: ThinkingControl | null;
  /** Chat sessions whose runtime has the sandbox extension: the Sandbox group (and the shield's panel). */
  sandbox?: SandboxControl | null;
  /** Chat sessions on a Claude Code model with several logins: the login panel. */
  login?: LoginControl | null;
  /** Puts focus back in the textarea after a choice. */
  onRefocus(): void;
  /** Called once on mount with the handle the composer's model indicator opens this menu by. */
  onApi?: (api: ComposerMenuApi) => void;
}) {
  const paneId = usePaneId();
  let trigger!: HTMLButtonElement;
  let menu!: HTMLDivElement;
  let closedByChoice = false; // focus handling is the choice's, not the trigger's
  let tabbedAway = false;

  const [open, setOpen] = createSignal(false);
  /** The element the popover is measured from: the "+" trigger, or whatever opened it. */
  const [anchor, setAnchor] = createSignal<HTMLElement | null>(null);
  const [panel, setPanel] = createSignal<FlyoutPanel>("plus");
  const [active, setActive] = createSignal(0);

  const host = useHostScope();
  const levels = createMemo(() => (props.thinking ? thinkingLevelsFor(props.model?.model(), host()) : []));
  /** One level is no choice, and an unknown model has no ladder to show yet. */
  const showThinking = () => levels().length > 1;

  /** The Sandbox group (§chat.composer/composer-flyout): three radios, checked on the state the
      session reports, never on the click. Only the shield's panel holds it. */
  const sandboxRows = createMemo<Row[]>(() => {
    // Only when the runtime has the sandbox extension; without it the group doesn't exist.
    const sandbox = props.sandbox;
    const sbx = sandbox?.state();
    if (!sandbox || !sbx) return [];
    const now = sandboxStateOf(sbx);
    const pending = sandbox.pending();
    return SANDBOX_ROWS.map(({ state, label, title }) => ({
      id: `sandbox-${state}`,
      role: "menuitemradio" as const,
      label,
      checked: state === now,
      busy: state === pending,
      disabled: props.disabled || pending !== null,
      describe: props.disabled,
      title: props.disabled ? undefined : title, // disabled: the composer's reason line says why
      run: () => {
        if (pending !== null || state === now) return;
        sandbox.set(state); // stays open: the check (and the shield) follow the server's answer
      },
    }));
  });

  /** The "+" button's panel (lib/plus-menu): Attach images first, extensions' rows last. A toggle ticks in place and the menu stays open;
      the other two close it before they act. */
  const plusMenuRows = createMemo<Row[]>(() =>
    plusMenu(
      {
        off: props.reason,
        playbooks: !!props.onPlaybooks,
        hideTools: hideTools(props.path),
        hideThinking: hideThinking(props.path),
        attachOnly: props.attachOnly,
      },
      props.added,
    ).map((r): Row => "entry" in r ? {
      id: r.id,
      role: "menuitem",
      icon: "command",
      label: r.label,
      disabled: false,
      desc: r.summary,
      title: entryTitle(r.entry),
      group: r.from.extension,
      run: () => {
        close(true);
        trigger.focus();
        props.onAdded?.(r.entry);
      },
    } : {
      id: r.id,
      role: r.role,
      icon: r.icon,
      label: r.label,
      checked: r.checked,
      disabled: r.reason !== null,
      desc: r.reason ?? undefined,
      sepBefore: r.sepBefore,
      run: () => {
        if (r.reason !== null) return;
        switch (r.id) {
          case "attach":
            props.onAttach(); // first, before anything else runs: the picker needs this gesture
            close(true);
            trigger.focus(); // not the textarea: on a phone that raises the keyboard over the picker
            return;
          case "playbooks":
            close(true); // the Playbooks dialog gives focus back to this button when it closes
            return props.onPlaybooks?.();
          case "hide-tools":
            return toggleToolCalls(props.path); // stays open: the check is the feedback
          case "hide-thinking":
            return toggleThinking(props.path);
        }
      },
    }),
  );

  /** The indicator's panel: what the composer's model indicator says, and how to change it (the
      rows are shared with the Project Assistant's model control, ModelPickButton.tsx). */
  const modelRows = createMemo<Row[]>(() => {
    const model = props.model;
    if (!model) return [];
    return modelPanelRows({ model, thinking: props.thinking, levels: showThinking() ? levels() : [], openPicker: () => openPanel("picker") });
  });

  /** The model panel's first line (§chat.composer/composer-flyout): "{model} · {backend} · {effort}",
      the target while a switch is pending; the effort left out when the model has no choice of it. */
  const summary = () => {
    const model = props.model;
    if (!model) return null;
    const level = showThinking() ? (props.thinking?.pending() ?? props.thinking?.level() ?? null) : null;
    return modelSummaryLine(model.pending() ?? model.model(), level);
  };

  /** The login panel's first line: a pull under way, or a pick waiting for the reply to end. */
  const waitingLine = () => {
    const l = props.login?.login();
    if (l?.pulling) return `Pulling ${l.pulling.name} from ${l.pulling.from}`;
    if (l?.pending && props.login?.running()) return `Switching to ${l.pending.name} after this reply`;
    return null;
  };

  /** The login label's panel: every login by account, the waiting pick and its Cancel. */
  const loginGroups = createMemo(() => {
    const control = props.login;
    const info = control?.info();
    return control && info ? loginMenu(info, control.login(), control.running()) : [];
  });
  const loginRows = createMemo<Row[]>(() => {
    const control = props.login;
    const out: Row[] = [];
    if (!control) return out;
    const pulling = !!control.login()?.pulling;
    if (pulling || (control.login()?.pending && control.running()))
      out.push({
        id: "login-cancel",
        role: "menuitem",
        icon: "close",
        label: pulling ? "Cancel Pull" : "Cancel switch",
        disabled: props.disabled,
        describe: props.disabled,
        run: () => {
          control.cancel(); // stays open: the pending row and the label go back as the server says
        },
      });
    for (const group of loginGroups())
      for (const r of group.rows)
        out.push({
          id: `login-${r.id}`,
          role: "menuitemradio",
          label: r.name,
          meta: r.meta ?? undefined,
          checked: r.checked,
          busy: r.pending,
          disabled: props.disabled || (r.reason !== null && !r.checked),
          describe: props.disabled,
          title: props.disabled ? undefined : (r.reason ?? r.hint ?? undefined),
          group: group.key,
          run: () => {
            if (r.checked) {
              if (control.login()?.pending || control.login()?.pulling) control.cancel();
              close(true);
              props.onRefocus();
              return;
            }
            if (r.pending) return;
            control.choose(r.id);
            close(true);
            props.onRefocus();
          },
        });
    // Pin and Return live in Settings → Accounts, one row away (§app.claude-logins/switch-login).
    out.push({
      id: "login-manage",
      role: "menuitem",
      icon: "settings",
      label: "Manage Logins",
      disabled: false,
      title: `Opens ${settingsPath("accounts")}, where you pin a login to a device or return it.`,
      run: () => {
        close(true);
        openSettings("accounts", null, { account: "claude" });
      },
    });
    return out;
  });

  /** The panel in front, which is the only list rendered — and so the keyboard's whole order. */
  const rows = createMemo<Row[]>(() =>
    panel() === "plus" ? plusMenuRows() : panel() === "model" ? modelRows() : panel() === "login" ? loginRows() : sandboxRows(),
  );

  /** Rows of one section, each with its index in `rows()` — the keyboard's order. */
  const pick = (keep: (r: Row) => boolean) => rows().map((r, index) => ({ r, index })).filter((x) => keep(x.r));

  const focusItem = (i: number) => {
    setActive(i);
    queueMicrotask(() => menu.querySelectorAll<HTMLElement>(".composer-flyout-list [role^=menuitem]")[i]?.focus());
  };

  /** Anchors the popover ABOVE its trigger: the composer sits at the bottom of the pane. */
  const place = () => {
    const from = anchor() ?? trigger;
    const r = from.getBoundingClientRect();
    if (from.offsetParent === null || (r.width === 0 && r.height === 0)) return false;
    menu.style.setProperty("--menu-bottom", `${Math.round(innerHeight - r.top + 4)}px`);
    // Kept on screen: a trigger at the right end (the sandbox shield) would push it past the edge.
    // Hidden, it has no width yet; openMenu places it again once shown.
    const w = menu.offsetWidth;
    menu.style.setProperty("--menu-left", `${Math.round(w ? Math.max(4, Math.min(r.left, innerWidth - w - 4)) : r.left)}px`);
    return true;
  };

  /** Opening focuses the first row that can act; the picker takes its own focus. */
  const focusFirst = () => focusItem(Math.max(0, rows().findIndex((r) => !r.disabled)));

  const openMenu = (to: FlyoutPanel, from?: HTMLElement) => {
    setAnchor(from ?? trigger);
    place();
    closedByChoice = false;
    tabbedAway = false;
    // Show first: a panel that mounts into a hidden popover can't take focus.
    if (!menu.matches(":popover-open")) menu.showPopover();
    setPanel(to);
    place(); // now that the panel has a width
    if (to === "login") props.login?.refresh(); // standings change: read them at each opening
    if (!props.attachOnly) void ensureModels(host()).catch(() => {}); // the Thinking ladder needs the list; the picker reports its own failure
    if (to !== "picker") focusFirst();
  };
  const close = (byChoice = false) => {
    closedByChoice = byChoice;
    if (menu.matches(":popover-open")) menu.hidePopover();
  };
  const openPanel = (to: FlyoutPanel) => {
    place();
    setPanel(to);
    if (to !== "picker") focusFirst();
  };

  onMount(() =>
    props.onApi?.({
      show: (to, from) => openMenu(to, from),
      close: () => close(),
      open,
      anchor,
    }),
  );

  // Ctrl/⌘+P opens the flyout straight on the picker while a chat session is open, not print.
  const offPickerKey = bindKey("model.picker", () => {
    if (!props.model) return false;
    if (open() && panel() === "picker") close();
    else openMenu("picker");
    return true;
  });
  // A resize (a phone's keyboard opening included) only re-anchors it; it closes only when the
  // trigger itself is gone from the layout.
  const onResize = () => {
    if (open() && !place()) close();
  };
  window.addEventListener("resize", onResize);
  window.visualViewport?.addEventListener("resize", onResize);
  onCleanup(() => {
    offPickerKey();
    window.removeEventListener("resize", onResize);
    window.visualViewport?.removeEventListener("resize", onResize);
  });

  /** Open by the "+", closed by it again. A popover's light dismiss beats the click to it, so a pointer press reads
      the state it had at press time; a keyboard activation (`detail` 0) never saw that dismiss. Only its own panel
      counts: Ctrl/⌘+P's picker anchors to the "+" too, and a press there opens the menu. */
  const plusOpen = () => open() && anchor() === trigger && panel() === "plus";
  let plusOpenAtPress = false;

  const onListKeyDown = (e: KeyboardEvent) => {
    const n = rows().length;
    if (n === 0) return;
    const keys: Record<string, () => void> = {
      ArrowDown: () => focusItem((active() + 1) % n),
      ArrowUp: () => focusItem((active() - 1 + n) % n),
      Home: () => focusItem(0),
      End: () => focusItem(n - 1),
      Enter: () => rows()[active()]?.run(),
      " ": () => rows()[active()]?.run(),
    };
    const act = keys[e.key];
    if (!act) return;
    e.preventDefault();
    act();
  };

  const Item = (p: { r: Row; index: number }) => (
    <div
      class="popover-item composer-flyout-item"
      classList={{ "popover-item-detail": !!p.r.desc }}
      role={p.r.role}
      id={paneId(`composer-flyout-${p.r.id}`)}
      tabindex={active() === p.index ? 0 : -1}
      aria-checked={p.r.role !== "menuitem" ? (p.r.checked ? "true" : "false") : undefined}
      aria-haspopup={p.r.popup ? "true" : undefined}
      aria-disabled={p.r.disabled ? "true" : undefined}
      aria-busy={p.r.busy ? "true" : undefined}
      aria-describedby={
        [
          p.r.describe ? paneId("composer-reason") : "",
          p.r.reason ? paneId(`composer-flyout-${p.r.id}-reason`) : "",
          p.r.desc ? paneId(`composer-flyout-${p.r.id}-desc`) : "",
        ]
          .filter(Boolean)
          .join(" ") || undefined
      }
      title={p.r.title}
      onClick={() => {
        setActive(p.index);
        if (!p.r.disabled) p.r.run();
      }}
      onFocus={() => setActive(p.index)}
    >
      <Show when={p.r.role !== "menuitem"} fallback={<Icon name={p.r.icon ?? "more"} small />}>
        <Icon name="check" small class="popover-item-check" />
      </Show>
      <Show when={p.r.ring}>{(level) => <EffortRing level={level()} />}</Show>
      <Show when={p.r.desc} fallback={<span class="composer-flyout-label">{p.r.label}</span>}>
        {(desc) => (
          <span class="popover-item-text">
            <span class="popover-item-label">{p.r.label}</span>
            <span class="popover-item-desc" id={paneId(`composer-flyout-${p.r.id}-desc`)}>
              {desc()}
            </span>
          </span>
        )}
      </Show>
      <Show when={p.r.busy}>
        <span class="live-dot" />
      </Show>
      <Show when={p.r.value}>
        <span class="composer-flyout-value">{p.r.value}</span>
      </Show>
      <Show when={p.r.meta}>
        <span class="composer-flyout-meta">{p.r.meta}</span>
      </Show>
      <Show when={p.r.chevron}>
        <Icon name="chevron-right" small />
      </Show>
      <Show when={p.r.reason}>
        {(why) => (
          <span class="visually-hidden" id={paneId(`composer-flyout-${p.r.id}-reason`)}>
            {why()}
          </span>
        )}
      </Show>
    </div>
  );

  /** The labelled Sandbox group, in whichever panel is in front. */
  const SandboxGroup = () => (
    <div class="model-menu-group composer-flyout-sandbox" role="group" aria-labelledby={paneId("composer-flyout-sandbox")}>
      <div class="list-group-label" id={paneId("composer-flyout-sandbox")}>
        Sandbox
      </div>
      <Index each={pick((r) => r.id.startsWith("sandbox-"))}>{(x) => <Item r={x().r} index={x().index} />}</Index>
    </div>
  );

  return (
    <>
      <button
        ref={trigger}
        type="button"
        class="button button-icon button-ghost composer-menu-trigger"
        id={paneId("composer-menu-trigger")}
        aria-label={PLUS_COPY.trigger}
        title={PLUS_COPY.trigger}
        aria-haspopup="menu"
        aria-controls={paneId("composer-flyout")}
        aria-expanded={plusOpen() ? "true" : "false"}
        onPointerDown={() => (plusOpenAtPress = plusOpen())}
        onClick={(e) => {
          if (e.detail > 0 ? plusOpenAtPress : plusOpen()) close();
          else openMenu("plus");
        }}
      >
        <Icon name="plus" />
      </button>

      <div
        ref={menu}
        class="model-menu composer-flyout"
        id={paneId("composer-flyout")}
        popover="auto"
        onToggle={(e) => {
          const isOpen = (e as ToggleEvent).newState === "open";
          setOpen(isOpen);
          if (isOpen) return;
          const from = anchor() ?? trigger;
          setAnchor(null);
          if (!closedByChoice && !tabbedAway) from.focus();
        }}
        onFocusOut={(e) => {
          const to = e.relatedTarget as Node | null;
          if (to && !menu.contains(to) && to !== trigger && to !== anchor()) {
            tabbedAway = true;
            close();
          }
        }}
      >
        <Switch>
          {/* The "+" button's short menu: Attach images and Playbooks, then the two view toggles. */}
          <Match when={panel() === "plus"}>
            <div class="model-menu-list composer-flyout-list composer-flyout-plus" role="menu" aria-label={PLUS_COPY.menu} onKeyDown={onListKeyDown}>
              <Index each={pick((r) => !r.group)}>
                {(x) => (
                  <>
                    <Show when={x().r.sepBefore}>
                      <div class="popover-sep" role="separator" />
                    </Show>
                    <Item r={x().r} index={x().index} />
                  </>
                )}
              </Index>
              {/* What extensions add, after every row of Sova's: a group each, headed by its title. */}
              <Show when={props.added?.length}>
                <div class="popover-sep" role="separator" />
              </Show>
              <Index each={props.added ?? []}>
                {(g) => (
                  <div class="model-menu-group" role="group" aria-labelledby={paneId(`composer-flyout-ext-${g().extension}`)}>
                    <div class="list-group-label" id={paneId(`composer-flyout-ext-${g().extension}`)}>
                      {g().title}
                    </div>
                    <Index each={pick((r) => r.group === g().extension)}>{(x) => <Item r={x().r} index={x().index} />}</Index>
                  </div>
                )}
              </Index>
            </div>
          </Match>
          <Match when={panel() === "picker"}>
            <Show when={props.model}>
              {(control) => (
                <ModelPicker
                  control={control()}
                  autoFocus
                  onChosen={() => {
                    close(true);
                    props.onRefocus();
                  }}
                  onBack={() => openPanel("model")}
                />
              )}
            </Show>
          </Match>
          {/* The indicator's panel: this session's model, and the ladder that model allows. */}
          <Match when={panel() === "model"}>
            {/* The choice spelled out in full, over the two controls that change it. */}
            <Show when={summary()}>
              {(line) => (
                <p class="composer-flyout-summary" id={paneId("composer-flyout-summary")}>
                  {line()}
                </p>
              )}
            </Show>
            <div
              class="model-menu-list composer-flyout-list"
              role="menu"
              aria-label="Model and thinking"
              aria-describedby={summary() ? paneId("composer-flyout-summary") : undefined}
              onKeyDown={onListKeyDown}
            >
              <Index each={pick((r) => r.id === "model")}>{(x) => <Item r={x().r} index={x().index} />}</Index>
              <Show when={pick((r) => r.role === "menuitemradio").length > 0}>
                <div class="popover-sep" role="separator" />
                <div class="model-menu-group" role="group" aria-labelledby={paneId("composer-flyout-thinking")}>
                  <div class="list-group-label" id={paneId("composer-flyout-thinking")}>
                    Thinking
                  </div>
                  <Index each={pick((r) => r.role === "menuitemradio")}>{(x) => <Item r={x().r} index={x().index} />}</Index>
                </div>
              </Show>
            </div>
          </Match>
          {/* The login label's panel (§app.claude-logins/switch-login): logins by account, the
              device's own last; the waiting pick first, and what a switch resends last. */}
          <Match when={panel() === "login" && props.login}>
            {(control) => (
              <div class="model-menu-list composer-flyout-list composer-flyout-logins" role="menu" aria-label="Claude login" onKeyDown={onListKeyDown}>
                <Show when={waitingLine()}>
                  {(line) => (
                    <>
                      <p class="composer-flyout-status">
                        <span class="live-dot" />
                        {line()}
                      </p>
                      <Index each={pick((r) => r.id === "login-cancel")}>{(x) => <Item r={x().r} index={x().index} />}</Index>
                      <div class="popover-sep" role="separator" />
                    </>
                  )}
                </Show>
                <Show when={control().info()} fallback={<p class="composer-flyout-note">{control().error() ?? "Loading logins…"}</p>}>
                  <Index each={loginGroups()}>
                    {(group) => (
                      <div class="model-menu-group" role="group" aria-labelledby={paneId(`composer-flyout-login-${group().key}`)}>
                        <div class="list-group-label" id={paneId(`composer-flyout-login-${group().key}`)}>
                          {group().label}
                        </div>
                        <Index each={pick((r) => r.group === group().key)}>{(x) => <Item r={x().r} index={x().index} />}</Index>
                      </div>
                    )}
                  </Index>
                </Show>
                <Show when={resendNote(control().context())}>
                  {(note) => (
                    <>
                      <div class="popover-sep" role="separator" />
                      <p class="composer-flyout-note" title={note().title}>
                        {note().text}
                      </p>
                    </>
                  )}
                </Show>
                <div class="popover-sep" role="separator" />
                <Index each={pick((r) => r.id === "login-manage")}>{(x) => <Item r={x().r} index={x().index} />}</Index>
              </div>
            )}
          </Match>
          {/* The shield's panel (§chat.composer/sandbox-shield): the Sandbox group alone. */}
          <Match when={panel() === "sandbox"}>
            <div class="model-menu-list composer-flyout-list" role="menu" aria-label="Sandbox" onKeyDown={onListKeyDown}>
              <SandboxGroup />
            </div>
          </Match>
        </Switch>
      </div>
    </>
  );
}
