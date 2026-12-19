import { createEffect, createMemo, createResource, createSignal, For, type JSX, on, onCleanup, onMount, Show } from "solid-js";
import { getClaudeCliStatus } from "../lib/api";
import { accountSetup } from "../lib/account-setup";
import { settingsAttention } from "../lib/updates";
import { clearSettingsNotice, clearSettingsSection, openSettings, settingsNotice, settingsProject, settingsSectionAsk, settingsTabRequest, showSettingsSection, tabName, type SettingsTab } from "../lib/settings-nav";
import { PAGE_GROUPS, PAGES, PAGES_BY_ID, type SettingsPage } from "../lib/settings/pages";
import { screenScope } from "../lib/settings/screen-scope";
import { AlignmentSettings } from "./AlignmentSettings";
import { KeyboardSettingsSection } from "./KeyboardSettings";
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
import { DecisionSettingsSection } from "./DecisionSettings";
import { MeshSettingsSection } from "./MeshSettings";
import { AccountsPanel } from "./ProviderKeys";
import { ExtensionsSettingsSection } from "./ExtensionsSettings";
import { McpSettingsSection } from "./McpSettings";
import { SearchSettingsSection } from "./SearchSettings";
import { OverseerSettingsSection } from "./OverseerSettings";
import { PublicLinksSettingsSection } from "./PublicLinksSettings";
import { OutreachSettingsSection } from "./OutreachSettings";
import { PushSettingsSection } from "./PushSettings";
import { SessionTitleSettingsSection } from "./SessionTitleSettings";
import { MemorySettingsSection } from "./MemorySettings";
import { MergeQueueSettingsSection } from "./settings/MergeQueueSettings";
import { SummarizerSettingsSection } from "./SummarizerSettings";
import { BatonSettingsSection } from "./BatonSettings";
import { ProfilesSettingsSection } from "./ProfilesSettings";
import { VoiceSettingsSection } from "./VoiceSetup";
import { Banner, trapFocus } from "./ui";
import { ExperimentalPanel } from "./ExperimentalSettings";
import { GeneralPanel } from "./GeneralSettings";
import { ModelsPanel } from "./ModelsSettings";
import { ThemesPanel } from "./ThemesSettings";
import { SettingsFind } from "./SettingsFind";
import "./SettingsDialog.css";

/** The rail's order, top to bottom: design J's five groups (lib/settings/pages), which arrow keys step through. */
const RAIL: readonly SettingsTab[] = PAGES.map((p) => p.id);

/** Two spellings of one name, case and spacing aside: a screen's own heading that repeats its title. */
const sameName = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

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
  // An openSettings while the dialog is open (Profiles' Open Accounts) moves it to that tab.
  createEffect(on(settingsTabRequest, (ask) => ask && setTab(ask.tab), { defer: true }));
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
  /** Focus sits on a footer button that just went away (nothing is dirty now): hand it to Close. */
  const keepFocus = () => {
    if (dirty().length === 0 && !closeButton.contains(document.activeElement)) closeButton.focus();
  };
  const saveAll = async () => {
    setLastSaved([]);
    const { saved, failed } = await saveAllDrafts();
    setLastSaved(saved);
    announce(status());
    if (failed.length > 0) {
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
    return named && unsavedTabs().has(p.id) ? `${named}, unsaved changes` : named;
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

  /** Each screen's own panel, mounted only while its tab is open (each comment says what that starts). */
  const SCREEN: Record<SettingsTab, () => JSX.Element> = {
    general: () => <GeneralPanel />,
    models: () => <ModelsPanel />,
    // Mounted only while its tab is: the logins and their standing are read when it opens, and
    // closing Settings cancels a sign-in still waiting for its code.
    accounts: () => <AccountsPanel claudeCli={() => <ClaudeCliStatusLine />} />,
    // It reads its servers while it shows, and saves on its own.
    "mcp-servers": () => <McpSettingsSection />,
    // It reads the search standing while it shows, and saves on its own.
    search: () => <SearchSettingsSection />,
    // The same: it reads its list while it shows, and saves on its own.
    extensions: () => (
      <ExtensionsSettingsSection
        onOpenServer={() => {
          openSettings("general", "server");
          setTab("general");
        }}
      />
    ),
    // Both of its stores are read when it opens.
    alignment: () => <AlignmentSettings />,
    // The backend discovery (a Claude Code CLI call) for its Models part runs when the tab opens, not with the dialog.
    profiles: () => <ProfilesSettingsSection cwd={props.cwd ?? null} chatPath={props.chatPath ?? null} />,
    overseer: () => <OverseerSettingsSection />,
    // The devices and settings are read when it opens.
    notifications: () => <PushSettingsSection />,
    // Like Profiles: it asks the same backend discovery.
    decisions: () => <DecisionSettingsSection />,
    summaries: () => (
      <>
        <SummarizerSettingsSection />
        <SessionTitleSettingsSection />
      </>
    ),
    memory: () => <MemorySettingsSection />,
    organizations: () => <BatonSettingsSection />,
    // The project's queue is read when it opens.
    "merge-queue": () => <MergeQueueSettingsSection project={settingsProject()} />,
    // The themes poll starts when this tab opens and stops with it, the lifecycle the settings dialog spec asks for.
    themes: () => <ThemesPanel />,
    // The keyboard sets are read again when it opens (lib/keyboard-sets).
    keyboard: () => <KeyboardSettingsSection />,
    // The mesh settings are read when the tab opens.
    mesh: () => <MeshSettingsSection />,
    // The setting is read when the tab opens. Not a mesh tab: a host that is its own gateway works with the mesh off.
    "public-links": () => <PublicLinksSettingsSection />,
    outreach: () => <OutreachSettingsSection />,
    // The voice status polls while it's open (every second while setup runs), and stops with it.
    voice: () => <VoiceSettingsSection />,
    // The settings are read when the tab opens.
    experimental: () => <ExperimentalPanel />,
  };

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
            onPick={(screen, section) => {
              setTab(screen);
              if (section) showSettingsSection(screen, section);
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
                          onClick={() => setTab(p.id)}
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
                <ScreenPanel page={p}>{SCREEN[p.id]()}</ScreenPanel>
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
          <p class="settings-foot-status" id="settings-foot-status" classList={{ "settings-foot-status-problem": invalid().length > 0 && !savingAny() }}>
            {footLine()}
          </p>
          <button type="button" class="button button-ghost" ref={closeButton} onClick={() => (dirty().length > 0 ? discardAndClose() : requestClose())}>
            {dirty().length > 0 ? "Cancel" : "Close"}
          </button>
          <Show when={dirty().length > 0}>
            <button
              type="button"
              class="button button-primary settings-foot-edit"
              disabled={savingAny() || invalid().length > 0}
              aria-describedby="settings-foot-status"
              onClick={() => void saveAll()}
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
 * One screen's panel: its title, its name in the rail (lib/settings/pages), then the screen. Until a
 * screen is rebuilt on the kit, its own first heading may repeat that title (the same word twice,
 * one under the other): the frame keeps it for screen readers and its tests and hides it from view.
 */
function ScreenPanel(props: { page: SettingsPage; children: JSX.Element }) {
  let panel!: HTMLDivElement;
  const id = props.page.id;
  /** Where the screen's settings are kept and how they save, when every one of them agrees (lib/settings/screen-scope).
      The place word is PLACES' own; whether a store syncs isn't shown at the head yet, so nothing reads the sync switch here. */
  const scope = screenScope(id, () => false);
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
  // the modal, hiding its title), its heading takes focus, and the ask is answered. A screen that reads before it
  // draws puts the section in later, so the panel watches for it. An ask the screen never answers goes when the
  // screen is left, so it never fires on a later visit.
  createEffect(() => {
    const ask = settingsSectionAsk();
    if (!ask || ask.tab !== id) return;
    const target = `settings-${id}-${ask.id}`;
    let answered = false;
    const answer = () => {
      const el = answered ? null : document.getElementById(target);
      if (!el || !panel.contains(el)) return;
      answered = true;
      clearSettingsSection(ask);
      requestAnimationFrame(() => {
        panel.scrollTop += el.getBoundingClientRect().top - panel.getBoundingClientRect().top;
        document.getElementById(`${target}-title`)?.focus({ preventScroll: true });
      });
    };
    answer();
    if (answered) return;
    const mo = new MutationObserver(answer);
    mo.observe(panel, { childList: true, subtree: true });
    onCleanup(() => {
      mo.disconnect();
      if (!answered) clearSettingsSection(ask);
    });
  });
  return (
    <div class="settings-panel" role="tabpanel" id={`settings-panel-${id}`} aria-labelledby={`settings-tab-${id}`} ref={panel} data-mesh-ui={id === "mesh" ? "" : undefined}>
      <div class="settings-page-head" data-item={`frame:${id}#heading`}>
        <h3 class="settings-page-title" id={`settings-page-title-${id}`}>
          {props.page.title}
        </h3>
        <Show when={scope.where || scope.save}>
          <p class="settings-page-scope" data-item={`frame:${id}#where`}>
            <Show when={scope.where}>{(w) => <span class="chip">{w().word}</span>}</Show>
            <Show when={scope.save}>{(w) => <span class="settings-page-save">{w()}</span>}</Show>
          </p>
        </Show>
      </div>
      <Show when={settingsNotice()?.tab === id && settingsNotice()}>
        {(n) => (
          <div class="settings-page-notice">
            <Banner tone="info" title={n().text} />
          </div>
        )}
      </Show>
      {props.children}
    </div>
  );
}

/**
 * Accounts → Claude's line under its sign-ins (§app.claude-logins/cli-status): whether the Claude Code CLI was
 * found, and how many of its models the picker has. A line, not a control — the provider is always
 * on. Read when the tab opens (the panel is mounted only while its tab is): the probe spawns
 * `claude --version` on the server.
 */
function ClaudeCliStatusLine() {
  // Asked again when the program comes or goes, so the line never says missing beside an Add Login that works.
  const [cliStatus] = createResource(() => `program ${accountSetup()?.claude.program}`, () => getClaudeCliStatus());
  const statusLine = () => {
    if (cliStatus.loading) return "Checking for the Claude Code CLI…";
    const status = cliStatus.error ? undefined : cliStatus();
    if (!status) return "";
    if (status.error) return `Claude Code CLI: ${status.error}`;
    const count = status.models ?? 0;
    return count > 0
      ? `Claude Code CLI ${status.version} · ${count} ${count === 1 ? "model" : "models"} in the picker.`
      : `Claude Code CLI ${status.version} found, but no models are registered yet — start a session, or restart the server.`;
  };
  return <p class="settings-intro">{statusLine()}</p>;
}
