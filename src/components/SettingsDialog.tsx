import { createEffect, createMemo, createResource, createSignal, For, on, onMount, Show } from "solid-js";
import { getClaudeCliStatus } from "../lib/api";
import { accountSetup } from "../lib/account-setup";
import { settingsAttention } from "../lib/updates";
import { openSettings, settingsProject, settingsTabRequest, tabName, type SettingsTab } from "../lib/settings-nav";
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
import { Banner, Icon, trapFocus } from "./ui";
import { ExperimentalPanel } from "./ExperimentalSettings";
import { GeneralPanel } from "./GeneralSettings";
import { ModelsPanel } from "./ModelsSettings";
import { ThemesPanel } from "./ThemesSettings";

/** The tab rail. Twenty-two screens; the rail is the structure further settings slot into. General is
    first because it is the one screen about this browser's own behaviour rather than a subsystem.
    Same ids, same order as `SETTINGS_TABS` (lib/settings-nav.ts), which is what opens it. */
export const TABS = [
  { id: "general", label: "General", icon: "settings" as const },
  { id: "models", label: "Models", icon: "sliders" as const },
  { id: "accounts", label: "Accounts", icon: "refresh" as const },
  { id: "mcp-servers", label: "MCP Servers", icon: "grid" as const },
  { id: "search", label: "Search", icon: "search" as const },
  { id: "extensions", label: "Extensions", icon: "sliders" as const },
  { id: "alignment", label: "Alignment", icon: "check" as const },
  { id: "profiles", label: "Profiles", icon: "wrench" as const },
  { id: "overseer", label: "Overseer", icon: "eye" as const },
  { id: "notifications", label: "Notifications", icon: "bell" as const },
  { id: "decisions", label: "Decisions", icon: "shield" as const },
  { id: "summaries", label: "Summaries", icon: "chat" as const },
  { id: "memory", label: "Memory", icon: "clock" as const },
  { id: "organizations", label: "Hand-off defaults", icon: "network" as const },
  { id: "merge-queue", label: "Merge Queue", icon: "code" as const },
  { id: "themes", label: "Themes", icon: "image" as const },
  { id: "keyboard", label: "Keyboard", icon: "command" as const },
  { id: "mesh", label: "Mesh", icon: "branch" as const },
  { id: "public-links", label: "Public links", icon: "external" as const },
  { id: "outreach", label: "Outreach", icon: "chat" as const },
  { id: "voice", label: "Voice", icon: "mic" as const },
  { id: "experimental", label: "Experimental", icon: "terminal" as const },
] as const satisfies readonly { id: SettingsTab; label: string; icon: string }[];
type TabId = (typeof TABS)[number]["id"];

/**
 * The Settings dialog: a modal with a left tab rail. Models edits the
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
  const [tab, setTab] = createSignal<TabId>(props.initialTab ?? "general");
  // An openSettings while the dialog is open (Profiles' Open Accounts) moves it to that tab.
  createEffect(on(settingsTabRequest, (ask) => ask && setTab(ask.tab as TabId), { defer: true }));

  /** Close was asked for over unsaved edits on a Save-gated form: the foot asks what to do with them. */
  const [closeHeld, setCloseHeld] = createSignal(false);
  /** Every gated form holding unsaved edits, in rail order — the registry the drafts join (settings-draft.ts). */
  const dirty = createMemo(() => dirtyForms());
  /** Every way out (Close, Esc, the scrim) comes through here, so none of them drops a draft silently. */
  /** What a close asks about: the gated forms' drafts and the edits a tab saves on its own. */
  const unsaved = createMemo(() => [...dirty(), ...heldEdits()]);
  const requestClose = () => {
    const held = unsaved();
    if (held.length > 0) {
      // To the first screen that holds an edit, unless the one showing already does.
      if (!held.some((f) => f.tab === tab())) setTab(held[0]!.tab as TabId);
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
      if (!failed.some((f) => f.tab === tab())) setTab(failed[0]!.tab as TabId);
      requestAnimationFrame(() => {
        const banners = document.querySelectorAll<HTMLElement>(`#settings-panel-${tab()} .banner-error`);
        [...banners].find((b) => b.textContent?.startsWith("Couldn't save"))?.scrollIntoView({ block: "nearest" });
      });
    }
    keepFocus();
  };
  const tabButtons = new Map<TabId, HTMLButtonElement>();
  onMount(() => tabButtons.get(tab())?.focus());

  return (
    <>
      <div class="scrim" onClick={requestClose} />
      <div
        class="modal modal-wide settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        ref={(el) => trapFocus(el)}
        onKeyDown={(e) => {
          if (e.key === "Escape") requestClose();
        }}
      >
        <div class="sheet-grip" aria-hidden="true" />
        <div class="modal-head">
          <h2 class="modal-title" id="settings-title">
            Settings
          </h2>
        </div>
        <div class="settings-body">
          <nav class="settings-tabs" aria-label="Settings sections" role="tablist" aria-orientation="vertical">
            <For each={TABS}>
              {(t) => (
                <button
                  type="button"
                  role="tab"
                  class="settings-tab"
                  aria-selected={tab() === t.id}
                  aria-label={tabName(t.label, settingsAttention()[t.id])}
                  aria-controls={`settings-panel-${t.id}`}
                  id={`settings-tab-${t.id}`}
                  tabindex={tab() === t.id ? 0 : -1}
                  ref={(el) => tabButtons.set(t.id, el)}
                  // The one tab the mesh adds: the parity check with the mesh off removes it.
                  data-mesh-ui={t.id === "mesh" ? "" : undefined}
                  onClick={() => setTab(t.id)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                      e.preventDefault();
                      const delta = e.key === "ArrowDown" ? 1 : -1;
                      const idx = (TABS.findIndex((x) => x.id === tab()) + delta + TABS.length) % TABS.length;
                      const next = TABS[idx] ?? t; // a bad index can only mean one tab: stay on it
                      setTab(next.id);
                      (document.getElementById(`settings-tab-${next.id}`) as HTMLButtonElement | null)?.focus();
                    }
                  }}
                >
                  <Icon name={t.icon} small />
                  <span>{t.label}</span>
                  <Show when={settingsAttention()[t.id]}>
                    <span class="update-dot" aria-hidden="true" />
                  </Show>
                </button>
              )}
            </For>
          </nav>
          <Show when={tab() === "general"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-general" aria-labelledby="settings-tab-general">
              <GeneralPanel />
            </div>
          </Show>
          <Show when={tab() === "models"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-models" aria-labelledby="settings-tab-models">
              <ModelsPanel />
            </div>
          </Show>
          {/* Mounted only while its tab is: the logins and their standing are read when it opens,
              and closing Settings cancels a sign-in still waiting for its code. */}
          <Show when={tab() === "accounts"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-accounts" aria-labelledby="settings-tab-accounts">
              <AccountsPanel claudeCli={() => <ClaudeCliStatusLine />} />
            </div>
          </Show>
          {/* Mounted only while its tab is: it reads its servers while it shows, and saves on its own. */}
          <Show when={tab() === "mcp-servers"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-mcp-servers" aria-labelledby="settings-tab-mcp-servers">
              <McpSettingsSection />
            </div>
          </Show>
          {/* Mounted only while its tab is: it reads the search standing while it shows, and saves on its own. */}
          <Show when={tab() === "search"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-search" aria-labelledby="settings-tab-search">
              <SearchSettingsSection />
            </div>
          </Show>
          {/* The same: it reads its list while it shows, and saves on its own. */}
          <Show when={tab() === "extensions"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-extensions" aria-labelledby="settings-tab-extensions">
              <ExtensionsSettingsSection onOpenServer={() => {
                  openSettings("general", "server");
                  setTab("general");
                }} />
            </div>
          </Show>
          {/* Mounted only while its tab is: both of its stores are read when it opens. */}
          <Show when={tab() === "alignment"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-alignment" aria-labelledby="settings-tab-alignment">
              <AlignmentSettings />
            </div>
          </Show>
          {/* Mounted only while its tab is: the backend discovery (a Claude Code CLI call) for its
              Models part runs when the tab opens, not with the dialog. */}
          <Show when={tab() === "profiles"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-profiles" aria-labelledby="settings-tab-profiles">
              <ProfilesSettingsSection cwd={props.cwd ?? null} chatPath={props.chatPath ?? null} />
            </div>
          </Show>
          <Show when={tab() === "overseer"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-overseer" aria-labelledby="settings-tab-overseer">
              <OverseerSettingsSection />
            </div>
          </Show>
          {/* Mounted only while its tab is: the devices and settings are read when it opens. */}
          <Show when={tab() === "notifications"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-notifications" aria-labelledby="settings-tab-notifications">
              <PushSettingsSection />
            </div>
          </Show>
          {/* Mounted only while its tab is, like Profiles: it asks the same backend discovery. */}
          <Show when={tab() === "decisions"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-decisions" aria-labelledby="settings-tab-decisions">
              <DecisionSettingsSection />
            </div>
          </Show>
          {/* Mounted only while its tab is, like Profiles: it asks the same backend discovery. */}
          <Show when={tab() === "summaries"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-summaries" aria-labelledby="settings-tab-summaries">
              <SummarizerSettingsSection />
              <SessionTitleSettingsSection />
            </div>
          </Show>
          <Show when={tab() === "memory"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-memory" aria-labelledby="settings-tab-memory">
              <MemorySettingsSection />
            </div>
          </Show>
          <Show when={tab() === "organizations"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-organizations" aria-labelledby="settings-tab-organizations">
              <BatonSettingsSection />
            </div>
          </Show>
          {/* Mounted only while its tab is: the project's queue is read when it opens. */}
          <Show when={tab() === "merge-queue"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-merge-queue" aria-labelledby="settings-tab-merge-queue">
              <MergeQueueSettingsSection project={settingsProject()} />
            </div>
          </Show>
          {/* The panel is mounted only while its tab is: the themes poll starts when this tab
              opens and stops with it, which is the lifecycle the settings dialog spec asks for. */}
          <Show when={tab() === "themes"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-themes" aria-labelledby="settings-tab-themes">
              <ThemesPanel />
            </div>
          </Show>
          {/* Mounted only while its tab is: the keyboard sets are read again when it opens (lib/keyboard-sets). */}
          <Show when={tab() === "keyboard"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-keyboard" aria-labelledby="settings-tab-keyboard">
              <KeyboardSettingsSection />
            </div>
          </Show>
          {/* Mounted only while its tab is: the mesh settings are read when the tab opens. */}
          <Show when={tab() === "mesh"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-mesh" aria-labelledby="settings-tab-mesh" data-mesh-ui>
              <MeshSettingsSection />
            </div>
          </Show>
          {/* Mounted only while its tab is: the setting is read when the tab opens. Not a mesh tab:
              a host that is its own gateway works with the mesh off. */}
          <Show when={tab() === "public-links"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-public-links" aria-labelledby="settings-tab-public-links">
              <PublicLinksSettingsSection />
            </div>
          </Show>
          <Show when={tab() === "outreach"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-outreach" aria-labelledby="settings-tab-outreach">
              <OutreachSettingsSection />
            </div>
          </Show>
          {/* Mounted only while its tab is: the voice status polls while it's open (every second
              while setup runs), and stops with it. */}
          <Show when={tab() === "voice"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-voice" aria-labelledby="settings-tab-voice">
              <VoiceSettingsSection />
            </div>
          </Show>
          {/* Same lifecycle as the other panels: mounted only while its tab is, so the settings
              are read when the tab opens. */}
          <Show when={tab() === "experimental"}>
            <div class="settings-panel" role="tabpanel" id="settings-panel-experimental" aria-labelledby="settings-tab-experimental">
              <ExperimentalPanel />
            </div>
          </Show>
        </div>
        <Show when={closeHeld() && unsaved().length > 0}>
          <div class="settings-close-held">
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
        <div class="modal-foot settings-foot" classList={{ "settings-foot-dirty": dirty().length > 0 }}>
          <p class="settings-foot-status" id="settings-foot-status" classList={{ "settings-foot-status-problem": invalid().length > 0 && !savingAny() }}>
            {status()}
          </p>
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
          <button type="button" class="button button-ghost" ref={closeButton} onClick={() => (dirty().length > 0 ? discardAndClose() : requestClose())}>
            {dirty().length > 0 ? "Cancel" : "Close"}
          </button>
        </div>
      </div>
    </>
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
