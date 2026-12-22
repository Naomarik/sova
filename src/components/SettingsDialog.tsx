import { createEffect, createMemo, createSignal, For, Match, on, onCleanup, onMount, Show, Switch } from "solid-js";
import { settingsAttention } from "../lib/updates";
import { clearSettingsNotice, clearSettingsSection, openSettings, settingsNotice, settingsSectionAsk, settingsTabRequest, showSettingsSection, tabName, type SettingsTab } from "../lib/settings-nav";
import { PAGE_GROUPS, PAGES, PAGES_BY_ID, type SettingsPage } from "../lib/settings/pages";
import { screenScope } from "../lib/settings/screen-scope";
import { saveIcon } from "../lib/settings/where-when";
import { chunkState, type ChunkState } from "../lib/settings/chunk-state";
import { frameMark } from "../lib/settings/frame-draws";
import type { ScreenScope } from "../lib/settings/screen-scope";
import {
  dirtyForms,
  failedForms,
  footerStatus,
  formNames,
  heldEdits,
  invalidForms,
  resetAllDrafts,
  saveAllDrafts,
  savingAny,
  type GatedForm,
} from "../lib/settings-draft";
import { announce } from "../lib/ui-state";
import { Banner, Icon, trapFocus } from "./ui";
import { SettingsFind } from "./SettingsFind";
import { screenChunks, type ScreenContext } from "./settings/screens";
import "./SettingsDialog.css";

/** The rail's order, top to bottom: design J's five groups (lib/settings/pages), which arrow keys step through. */
const RAIL: readonly SettingsTab[] = PAGES.map((p) => p.id);

/** Two spellings of one name, case and spacing aside: a screen's own heading that repeats its title. */
const sameName = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

/** A find-box item hit focuses the row itself; one that can't take focus as drawn (a reset's cluster, a fact) is made
    focusable for the moment, so the row is what reads and the next Tab reaches its control; it stops being a tab stop
    again once focus leaves. */
const NATURALLY_FOCUSABLE = "button, [href], input, select, textarea";
function focusRow(row: HTMLElement): void {
  if (!row.hasAttribute("tabindex") && !row.matches(NATURALLY_FOCUSABLE)) {
    row.setAttribute("tabindex", "-1");
    row.addEventListener("blur", () => row.removeAttribute("tabindex"), { once: true });
  }
  row.focus({ preventScroll: true });
}

const laidOut = (el: Element): boolean => el.getClientRects().length > 0;
/** Whether a control of `el` (or `el` itself, one) is on the page: something a person can go to, never a chip or a hint. */
const holdsControl = (el: HTMLElement): boolean => [el, ...el.querySelectorAll(NATURALLY_FOCUSABLE)].some((x) => x.matches(NATURALLY_FOCUSABLE) && laidOut(x));

/** Where a pick of `row` lands. A row that leaves its layout to its parent (display: contents, a button in a line of
    buttons) has no box to scroll to or focus: its first control that can take focus stands for it, or while that one is
    off the nearest box around it. */
function landingOf(row: HTMLElement): HTMLElement {
  if (laidOut(row)) return row;
  const control = [...row.querySelectorAll<HTMLElement>(NATURALLY_FOCUSABLE)].find((x) => laidOut(x) && !x.matches(":disabled"));
  if (control) return control;
  let around = row.parentElement;
  while (around && !laidOut(around)) around = around.parentElement;
  return around ?? row;
}

/** A picked item whose own section draws nothing now, found elsewhere in the panel (a list's Add button in its heading):
    the item itself, else, once the screen has read, the first control among its parts (`<item>#…`). */
function drawnElsewhere(panel: HTMLElement, item: string): HTMLElement | undefined {
  const marked = (selector: string) => [...panel.querySelectorAll<HTMLElement>(selector)];
  const own = marked(`[data-item="${CSS.escape(item)}"]`).find((x) => laidOut(x) || holdsControl(x));
  if (own || panel.querySelector('[aria-busy="true"]')) return own;
  return marked(`[data-item^="${CSS.escape(`${item}#`)}"]`).find(holdsControl);
}

/** How long a section ask waits for a requested row to be drawn before giving up and landing on its section (or the
    screen's top and title when there is no section). */
const SECTION_GIVE_UP_MS = 1000;

/** A headingless section's first row: the first item its `.form-body` draws (the kit's item row, a card or a cluster),
    else its first marked row, else the section itself (a hand-drawn screen's block). */
function firstRowOf(section: HTMLElement): HTMLElement {
  const body = section.querySelector<HTMLElement>(".form-body");
  const first = body?.firstElementChild ?? section.querySelector<HTMLElement>("[data-item]");
  return first instanceof HTMLElement ? first : section;
}

/**
 * The Settings dialog: a modal with a rail of 22 screens in five groups and one panel. Models edits the
 * policy file every session reads — this browser, the TUI, and every subagent — so a switch here
 * is a rule, not a filter. Themes picks what this browser wears; that one is localStorage only.
 */
export function SettingsDialog(props: {
  onClose(): void;
  initialTab?: SettingsTab;
  /** The open session's folder: Profiles lists its project's. */
  cwd?: string | null;
  /** The open session on this computer: Profiles marks its profile This chat. */
  chatPath?: string | null;
}) {
  // The tab it opens at (General unless a caller — the mode menu's "Configure Delegate" — asks for
  // another) is also the one `onMount` focuses: the two have to agree, or the dialog opens with
  // focus on a tab that isn't the selected one.
  const [tab, setTab] = createSignal<SettingsTab>(props.initialTab ?? "general");
  // An openSettings while the dialog is open (a link inside a screen) moves it to that tab. When focus was in the
  // old screen's panel, the new screen's heading takes it; a rail click keeps the rail's focus, and a section ask
  // leaves focus to the panel's scroller. ScreenHead's title is focusable for this.
  createEffect(
    on(
      settingsTabRequest,
      (ask) => {
        if (!ask) return;
        const switched = ask.tab !== tab();
        const fromPanel = !!document.activeElement?.closest(".settings-panel");
        setTab(ask.tab);
        const section = settingsSectionAsk();
        if (!switched || !fromPanel || (section && section.tab === ask.tab)) return;
        requestAnimationFrame(() => {
          const heading = document.getElementById(`settings-page-title-${ask.tab}`) ?? tabButtons.get(ask.tab);
          if (heading && document.contains(heading)) heading.focus({ preventScroll: true });
        });
      },
      { defer: true },
    ),
  );
  // A link's reason for stopping at its screen is said on that screen only, and goes once another tab opens.
  createEffect(on(tab, (t) => settingsNotice() && settingsNotice()!.tab !== t && clearSettingsNotice(), { defer: true }));

  /** Close was asked for over unsaved edits on a Save-gated form: the foot asks what to do with them. */
  const [closeHeld, setCloseHeld] = createSignal(false);
  /** Every gated form holding unsaved edits — the registry the drafts join (settings-draft.ts). */
  const dirty = createMemo(() => dirtyForms());
  /** Every way out (Close, Esc, the scrim) comes through here, so none of them drops a draft silently. */
  /** What a close asks about: the gated forms' drafts and the edits a tab saves on its own. */
  const unsaved = createMemo(() => [...dirty(), ...heldEdits()]);
  /** The screens holding any of them: each carries a dot in the rail. */
  const unsavedTabs = createMemo(() => new Set<SettingsTab>(unsaved().map((f) => f.tab)));
  const requestClose = () => {
    const held = unsaved();
    if (held.length > 0) {
      // To the first screen that holds an edit, unless the one showing already does.
      if (!held.some((f) => f.tab === tab())) setTab(held[0]!.tab);
      setCloseHeld(true);
      return;
    }
    resetAllDrafts();
    props.onClose();
  };
  const discardAndClose = () => {
    resetAllDrafts();
    props.onClose();
  };

  // ---- The footer: one Save for every form; Cancel discards on every tab (settings-draft.ts) ----
  /** The forms the last Save Changes wrote, for the status line ("Saved Models; Delegate failed."). */
  const [lastSaved, setLastSaved] = createSignal<GatedForm[]>([]);
  const invalid = createMemo(() => invalidForms());
  /** The screen whose field problem the footer's line names, while it names one (not while saving). */
  const problemTab = (): SettingsTab | null => (invalid().length > 0 && !savingAny() ? invalid()[0]!.tab : null);
  const status = () =>
    footerStatus({ saving: savingAny(), dirty: dirty(), problem: invalid()[0]?.problem() ?? null, failed: failedForms(), lastSaved: lastSaved() });
  /** The footer's line: the forms' status, else an edit a screen saves on its own, else that nothing is unsaved. */
  const footLine = () => {
    const said = status();
    if (said) return said;
    const own = heldEdits();
    if (own.length > 0) return `Unsaved: ${formNames(own)}. Save ${own.length === 1 ? "it on its" : "them on their"} own screen.`;
    return "No unsaved changes.";
  };
  let closeButton!: HTMLButtonElement;
  /** Save Changes had the focus and just went away (nothing is dirty now): hand it to Close. Anywhere else it stays. */
  const keepFocus = () => {
    if (dirty().length === 0 && (document.activeElement === null || document.activeElement === document.body)) closeButton.focus();
  };
  const saveAll = async () => {
    setLastSaved([]);
    const { saved, failed } = await saveAllDrafts();
    setLastSaved(saved);
    announce(status());
    if (failed.length > 0) {
      // A failure on a screen not showing stays through the read that opens it, so that screen still says why.
      for (const f of failed) if (f.tab !== tab()) f.keepFailure?.();
      // To the first form that failed, unless the one showing already did; its banner says why.
      if (!failed.some((f) => f.tab === tab())) setTab(failed[0]!.tab);
      requestAnimationFrame(() => {
        const banners = document.querySelectorAll<HTMLElement>(`#settings-panel-${tab()} .banner-error`);
        [...banners].find((b) => b.textContent?.startsWith("Couldn't save"))?.scrollIntoView({ block: "nearest" });
      });
    }
    keepFocus();
  };

  // ---- The rail ----
  const tabButtons = new Map<SettingsTab, HTMLButtonElement>();
  onMount(() => tabButtons.get(tab())?.focus());
  /** A tab's accessible name when its text isn't enough: an update waiting, or unsaved changes beside it. */
  const tabLabel = (p: SettingsPage) => {
    const named = tabName(p.title, settingsAttention()[p.id]);
    // Spelled whole when unsaved: a name taken from the text would read "Mesh , unsaved changes" (the hidden span's gap).
    return unsavedTabs().has(p.id) ? `${named ?? p.title}, unsaved changes` : named;
  };
  const step = (from: SettingsTab, delta: number) => {
    const next = RAIL[(RAIL.indexOf(from) + delta + RAIL.length) % RAIL.length] ?? from;
    setTab(next);
    tabButtons.get(next)?.focus();
  };
  /** "N more below": the tabs under the rail's visible edge and the group the first of them opens, or
      nothing when every tab shows (a tall window, the end of the list, or the folded strip). */
  let railList!: HTMLDivElement;
  const [below, setBelow] = createSignal<{ count: number; group: string; first: SettingsTab } | null>(null);
  const measureRail = () => {
    if (!railList || railList.scrollHeight <= railList.clientHeight + 1 || getComputedStyle(railList).flexDirection === "row") return setBelow(null);
    const edge = railList.scrollTop + railList.clientHeight;
    const hidden = RAIL.filter((id) => {
      const b = tabButtons.get(id);
      return b && b.offsetTop + b.offsetHeight / 2 > edge;
    });
    const first = hidden[0];
    setBelow(first ? { count: hidden.length, group: PAGE_GROUPS.find((g) => g.id === PAGES_BY_ID[first].group)!.label, first } : null);
  };
  onMount(() => {
    const ro = new ResizeObserver(measureRail);
    ro.observe(railList);
    onCleanup(() => ro.disconnect());
    measureRail();
  });
  /** The cue's press: the group it names comes to the rail's top. */
  const showBelow = () => {
    const b = below();
    const group = b && tabButtons.get(b.first)?.closest<HTMLElement>(".settings-rail-group");
    if (group) railList.scrollTo({ top: group.offsetTop });
  };

  /** What a screen's panel may need from the dialog (each screen's chunk, ./settings/screens.tsx, says what its
      panel starts when it mounts). */
  const ctx: ScreenContext = {
    get cwd() {
      return props.cwd ?? null;
    },
    get chatPath() {
      return props.chatPath ?? null;
    },
    openGeneralServer: () => {
      openSettings("general", "server");
      setTab("general");
    },
  };
  // The open tab's neighbours in the rail load while it shows, so stepping to one never waits.
  createEffect(() => {
    const i = RAIL.indexOf(tab());
    for (const d of [-1, 1]) {
      const near = RAIL[i + d];
      if (near) screenChunks.preload(near);
    }
  });

  return (
    <>
      <div class="scrim" onClick={requestClose} />
      <div
        class="modal modal-wide settings-modal"
        classList={{ "settings-modal-dirty": dirty().length > 0 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        ref={(el) => trapFocus(el)}
        onKeyDown={(e) => {
          if (e.key === "Escape") requestClose();
        }}
      >
        <div class="sheet-grip" aria-hidden="true" />
        <div class="modal-head settings-head" data-item="frame:shell#heading">
          <h2 class="modal-title" id="settings-title">
            Settings
          </h2>
          <SettingsFind
            current={tab()}
            unsaved={unsavedTabs()}
            onPick={(screen, section, item) => {
              setTab(screen);
              if (section || item) showSettingsSection(screen, section ?? "", item);
              tabButtons.get(screen)?.focus();
            }}
          />
        </div>
        <div class="settings-body" data-item="frame:shell#layout">
          <nav class="settings-rail-wrap" aria-label="Settings sections" data-item="frame:shell#rail">
            <div class="settings-tabs settings-rail" role="tablist" aria-orientation="vertical" aria-label="Settings sections" ref={railList} onScroll={measureRail}>
              <For each={PAGE_GROUPS}>
                {(g) => (
                  <div class="settings-rail-group" role="presentation">
                    <div class="settings-rail-label" aria-hidden="true">
                      <span class="settings-rail-label-full">{g.label}</span>
                      <span class="settings-rail-label-short">{g.short}</span>
                    </div>
                    <For each={PAGES.filter((p) => p.group === g.id)}>
                      {(p) => (
                        <button
                          type="button"
                          role="tab"
                          class="settings-tab"
                          aria-selected={tab() === p.id}
                          aria-label={tabLabel(p)}
                          aria-controls={`settings-panel-${p.id}`}
                          id={`settings-tab-${p.id}`}
                          tabindex={tab() === p.id ? 0 : -1}
                          ref={(el) => tabButtons.set(p.id, el)}
                          // The one tab the mesh adds: the parity check with the mesh off removes it.
                          data-mesh-ui={p.id === "mesh" ? "" : undefined}
                          data-item={frameMark(p.id, "way-in")}
                          onClick={() => setTab(p.id)}
                          // A screen's chunk starts loading as the pointer or focus reaches its row.
                          onPointerEnter={() => screenChunks.preload(p.id)}
                          onFocus={() => screenChunks.preload(p.id)}
                          onKeyDown={(e) => {
                            if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "ArrowRight" || e.key === "ArrowLeft") {
                              e.preventDefault();
                              step(p.id, e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1);
                            }
                          }}
                        >
                          <span class="settings-tab-name">{p.title}</span>
                          <Show when={settingsAttention()[p.id]}>
                            <span class="update-dot" aria-hidden="true" />
                          </Show>
                          <Show when={unsavedTabs().has(p.id)}>
                            <span class="settings-tab-dot" aria-hidden="true" />
                            <span class="visually-hidden">, unsaved changes</span>
                          </Show>
                        </button>
                      )}
                    </For>
                  </div>
                )}
              </For>
            </div>
            <Show when={below()}>
              {(b) => (
                <button type="button" class="settings-rail-more" aria-label={`${b().count} more below. Go to ${b().group}.`} data-item="frame:shell#rail-more" onClick={showBelow}>
                  <span class="settings-rail-more-count">{b().count} more below</span>
                  <span class="settings-rail-more-group">{b().group}</span>
                </button>
              )}
            </Show>
          </nav>
          <For each={PAGES}>
            {(p) => (
              <Show when={tab() === p.id}>
                <ScreenPanel page={p} ctx={ctx} />
              </Show>
            )}
          </For>
        </div>
        <Show when={closeHeld() && unsaved().length > 0}>
          <div class="settings-close-held" data-item="frame:shell#close">
            <Banner
              tone="warn"
              title={`Your ${formNames(unsaved())} changes aren't saved.`}
              body={dirty().length === 0 ? "Save them on their tab, or discard them and close." : "Save them, or discard them and close."}
              action={
                <span class="settings-close-held-actions">
                  <button type="button" class="button button-sm button-ghost" onClick={() => setCloseHeld(false)}>
                    Keep Editing
                  </button>
                  <button type="button" class="button button-sm" onClick={discardAndClose}>
                    Discard and Close
                  </button>
                </span>
              }
            />
          </div>
        </Show>
        <div class="modal-foot settings-foot" classList={{ "settings-foot-dirty": dirty().length > 0 }} data-item="frame:shell#footer">
          <p
            class="settings-foot-status"
            id="settings-foot-status"
            classList={{ "settings-foot-status-problem": problemTab() !== null }}
            data-item={problemTab() ? frameMark(problemTab()!, "field-problems") : undefined}
          >
            {footLine()}
          </p>
          <button type="button" class="button button-ghost" ref={closeButton} onClick={() => (dirty().length > 0 ? discardAndClose() : requestClose())}>
            {dirty().length > 0 ? "Cancel" : "Close"}
          </button>
          <Show when={dirty().length > 0}>
            <button
              type="button"
              class="button button-primary settings-foot-edit"
              // Off while it writes, but still where the person is: a natively disabled button would drop the focus.
              disabled={!savingAny() && invalid().length > 0}
              aria-disabled={savingAny() ? "true" : undefined}
              aria-describedby="settings-foot-status"
              onClick={() => {
                if (!savingAny()) void saveAll();
              }}
            >
              {savingAny() ? "Saving…" : "Save Changes"}
            </button>
          </Show>
        </div>
      </div>
    </>
  );
}

/**
 * One screen's panel: its title, its name in the rail (lib/settings/pages), then the screen, from its own chunk
 * (./settings/screens.tsx). The title shows at once; under it a loading line until the chunk comes, or, when it
 * fails, a banner whose Try Again loads it afresh. The head's where-and-save words read the declarations the
 * chunk brings, so they come with the screen. Until a
 * screen is rebuilt on the kit, its own first heading may repeat that title (the same word twice,
 * one under the other): the frame keeps it for screen readers and its tests and hides it from view.
 */
function ScreenPanel(props: { page: SettingsPage; ctx: ScreenContext }) {
  let panel!: HTMLDivElement;
  const id = props.page.id;
  const chunk = chunkState(() => screenChunks.load(id));
  const ready = () => {
    const s = chunk.state();
    return s.kind === "ready" ? s.value : null;
  };
  /** Where the screen's settings are kept and how they save, when every setting the screen draws agrees
      (lib/settings/screen-scope: a setting hidden now, or one its page doesn't place, never decides it).
      The place word is PLACES' own; whether a store syncs isn't shown at the head yet, so nothing reads the sync switch here. */
  const scope = createMemo((): ScreenScope => {
    const c = ready();
    return c ? screenScope(id, () => false, c.decls, c.placed ? { placed: c.placed } : {}) : {};
  });
  onMount(() => {
    const quiet = () => {
      for (const h of panel.querySelectorAll<HTMLElement>("h3:not(.settings-page-title)")) {
        if (sameName(h.textContent ?? "", props.page.title)) h.classList.add("visually-hidden", "settings-repeated-title");
        break;
      }
    };
    quiet();
    // A screen that reads before it draws puts its heading in later.
    const mo = new MutationObserver(quiet);
    mo.observe(panel, { childList: true, subtree: true });
    onCleanup(() => mo.disconnect());
  });
  // The one scroller for every screen's sections: a section asked for (a link, a find-box pick, an opener) is the
  // element `settings-<screen>-<id>` (the kit's PageView names each section so; a screen drawn by hand gives its
  // section the same id). Once it is in the panel, the panel alone scrolls to it (scrollIntoView would also scroll
  // the modal, hiding its title), its heading takes focus, and the ask is answered. A find-box item hit names a row
  // inside the section (`item`): that row comes into view and takes focus instead. A headingless section has no
  // title to focus: the section itself is the destination and its first row takes focus, whether a find-box item or
  // a link asked for it. A screen that reads before it draws puts the section in later, so the panel watches for it
  // and never gives up on a section that may still come: the one-second wait counts from the draw. A hit inside a
  // drawn section whose row is never drawn waits a second from the draw and lands on its section (its heading or
  // first row); a hit that names no section waits for the screen to draw, then a second, and lands on its top and
  // title. An ask the screen never answers goes when the screen is left, so it never fires on a later visit.
  createEffect(() => {
    const ask = settingsSectionAsk();
    if (!ask || ask.tab !== id) return;
    const target = `settings-${id}-${ask.id}`;
    let answered = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const clearTimer = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    };
    const settle = () => {
      clearTimer();
      answered = true;
      clearSettingsSection(ask);
    };
    const scrollTo = (el: HTMLElement, focus: () => void) => {
      requestAnimationFrame(() => {
        panel.scrollTop += el.getBoundingClientRect().top - panel.getBoundingClientRect().top;
        focus();
      });
    };
    const landOn = (row: HTMLElement) => {
      settle();
      const at = landingOf(row);
      scrollTo(at, () => focusRow(at));
    };
    const armGiveUp = () => {
      if (timer === undefined && !answered) timer = setTimeout(giveUp, SECTION_GIVE_UP_MS);
    };
    const answer = () => {
      if (answered) return;
      if (ask.id) {
        const section = document.getElementById(target);
        // The section may still come (a slow chunk or read): never give up on it.
        if (!section || !panel.contains(section)) return;
        // A section drawn but not laid out yet (its part or lazy body has not shown it, e.g. Profiles' When a Chat
        // Starts while Models is still the chosen part) is not an answer: wait for the mutation that shows it, so
        // the heading can actually take focus instead of the ask settling on a display:none heading. A section that
        // draws nothing at all stays hidden: a pick whose control is drawn elsewhere lands there.
        if (!laidOut(section)) {
          const elsewhere = ask.item ? drawnElsewhere(panel, ask.item) : undefined;
          if (elsewhere) landOn(elsewhere);
          return;
        }
        const row = ask.item ? panel.querySelector<HTMLElement>(`[data-item="${CSS.escape(ask.item)}"]`) : null;
        if (row) {
          // An item hit whose row is drawn lands on that row, whatever kind of section it is in.
          landOn(row);
          return;
        }
        if (!ask.item) {
          // A section destination lands on its heading, or on its first row when it has no heading.
          settle();
          const heading = document.getElementById(`${target}-title`);
          if (heading) scrollTo(section, () => heading.focus({ preventScroll: true }));
          else scrollTo(section, () => focusRow(firstRowOf(section)));
          return;
        }
        // The section has drawn but its row hasn't: a second from the draw, then land on the section.
        armGiveUp();
        return;
      }
      // A hit that names no section waits for the screen to draw, then a second for its row or its top and title.
      if (panel.querySelector('[data-item$="#chunk-loading"]') || panel.querySelector('[aria-busy="true"]')) return;
      const row = ask.item ? panel.querySelector<HTMLElement>(`[data-item="${CSS.escape(ask.item)}"]`) : null;
      if (row) {
        landOn(row);
        return;
      }
      armGiveUp();
    };
    const giveUp = () => {
      if (answered) return;
      const section = ask.id ? document.getElementById(target) : null;
      settle();
      if (section && panel.contains(section)) {
        const heading = document.getElementById(`${target}-title`);
        scrollTo(section, () => (heading ? heading.focus({ preventScroll: true }) : focusRow(firstRowOf(section))));
        return;
      }
      requestAnimationFrame(() => {
        panel.scrollTop = 0;
        document.getElementById(`settings-page-title-${id}`)?.focus({ preventScroll: true });
      });
    };
    answer();
    if (answered) return;
    const mo = new MutationObserver(answer);
    // aria-busy too: a pick of a control drawn elsewhere waits for the screen's read to end.
    mo.observe(panel, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-busy"] });
    onCleanup(() => {
      clearTimer();
      mo.disconnect();
      if (!answered) clearSettingsSection(ask);
    });
  });
  return (
    <div class="settings-panel form" role="tabpanel" id={`settings-panel-${id}`} aria-labelledby={`settings-tab-${id}`} ref={panel} data-mesh-ui={id === "mesh" ? "" : undefined}>
      <ScreenHead id={id} title={props.page.title} scope={scope()} />
      <Show when={settingsNotice()?.tab === id && settingsNotice()}>
        {(n) => (
          <div class="settings-page-notice">
            <Banner tone="info" title={n().text} />
          </div>
        )}
      </Show>
      <Switch>
        <Match when={ready()}>{(c) => c().view(props.ctx)}</Match>
        <Match when={chunk.state().kind !== "ready"}>
          <ChunkNotice id={id} title={props.page.title} state={chunk.state()} retry={chunk.retry} />
        </Match>
      </Switch>
    </div>
  );
}

/** A screen's head as the frame draws it: its title, and the where-kept and save words when the screen agrees on them. */
export function ScreenHead(props: { id: SettingsTab; title: string; scope: ScreenScope }) {
  const scope = () => props.scope;
  return (
    <div class="settings-page-head" data-item={frameMark(props.id, "heading")}>
      <h3 class="settings-page-title" id={`settings-page-title-${props.id}`} tabindex="-1">
        {props.title}
      </h3>
      <Show when={scope().where || scope().save}>
        <p class="settings-page-scope" data-item={frameMark(props.id, "where")}>
          <Show when={scope().where}>{(w) => <span class="chip">{w().word}</span>}</Show>
          <Show when={scope().save}>
            {(w) => (
              <span class="settings-page-save">
                <Icon name={saveIcon(w())} small />
                {w()}
              </span>
            )}
          </Show>
        </p>
      </Show>
    </div>
  );
}

/** What a screen shows while its chunk isn't there: a loading line, or, when the load failed, a banner with Try Again. */
export function ChunkNotice(props: { id: SettingsTab; title: string; state: ChunkState<unknown>; retry: () => void }) {
  return (
    <Switch>
      <Match when={props.state.kind === "failed"}>
        <div class="settings-page-notice" data-item={frameMark(props.id, "chunk-error")}>
          <Banner
            tone="error"
            title={`Couldn't load ${props.title}.`}
            body="Check the connection to Sova, then try again."
            action={
              <button type="button" class="button button-sm" onClick={() => props.retry()}>
                Try Again
              </button>
            }
          />
        </div>
      </Match>
      <Match when={props.state.kind === "loading"}>
        <p class="settings-intro" role="status" data-item={frameMark(props.id, "chunk-loading")}>
          Loading {props.title}…
        </p>
      </Match>
    </Switch>
  );
}
