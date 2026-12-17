import { createEffect, createMemo, createResource, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import type { ThemeInfo } from "../../shared/protocol";
import type { ThemeBase } from "../../shared/theme";
import { getClaudeCliStatus, getModelCheck, getProviderLimits, getThemes, getWebSettings, runModelCheck } from "../lib/api";
import {
  ALIGN_WORKER_CARD_HINT,
  ANTIGRAVITY_HINT,
  ANTIGRAVITY_RISK,
  antigravityDraft,
  BRIEFING_MODE_HINT,
  BRIEFING_MODE_OPTIONS,
  briefingModeDraft,
  EXPERIMENTAL_DEFAULTS,
  experimentalDraft,
  experimentalFormOf,
  experimentalSaveError,
  experimentalSaving,
  setAlignWorkerCardDraft,
  setAntigravityDraft,
  setBriefingModeDraft,
  setExperimentalSaved,
  setTeamBriefingDraft,
  TEAM_BRIEFING_HINT,
  teamBriefingDraft,
} from "../lib/experimental-draft";
import { accountSetup } from "../lib/account-setup";
import { clockTime, tildePath } from "../lib/format";
import {
  CLAUDE_CODE_PROVIDER,
  enabledCount,
  loadModelPolicy,
  modelEnabled,
  modelSubagentEnabled,
  modelSubagentPreference,
  providerEnabled,
  providerSubagentEnabled,
  providerSubagentPreference,
  setModelEnabled,
  setModelSubagents,
  setProviderEnabled,
  setProviderSubagents,
  type ModelPolicy,
} from "../lib/model-policy";
import { settingsAttention } from "../lib/updates";
import { ensureModels, loadModels, modelList } from "../lib/models";
import { checkLine, newRefs } from "../lib/model-check";
import { keptNote, newFireworksRefs } from "../lib/fireworks-check";
import type { ModelInfo } from "../../shared/protocol";
import { createFireworksStatus } from "../lib/fireworks-status";
import { listNames, matchesWords } from "../lib/model-names";
import { FIREWORKS_PROVIDER, providerWord } from "../../shared/fireworks";
import { FireworksCheckRow, FireworksUnoffered, fireworksUnoffered } from "./FireworksModels";
import { providerGrouper, type ProviderGroup } from "../lib/provider-groups";
import { createPoll } from "../lib/poll";
import {
  DEFAULT_RECENT_COUNT,
  MAX_RECENT_COUNT,
  MIN_RECENT_COUNT,
  RECENT_RULE,
  recentCount,
  recentCountValid,
  repairRecentCount,
  setRecentCount,
} from "../lib/recent";
import { setShowSummaries, showSummaries } from "../lib/summary-line";
import { rowHoverCard, setRowHoverCard } from "../lib/row-hover-card";
import { LIMIT_RULE } from "../../shared/provider-limits";
import { Choice, NumberField, SearchField, Select, Toggle } from "./form";
import { compressWork, setCompressWork } from "../lib/work-compression";
import { checkedThemeId, droppedNotice, droppedTheme, pickTheme, reconcileTheme, setThemeMode, shownBase, themeMode, type ThemeMode, typography } from "../lib/theme";
import { openSettings, settingsProject, settingsTabRequest, tabName, type SettingsTab } from "../lib/settings-nav";
import { AlignmentSettings } from "./AlignmentSettings";
import { KeyboardSettingsSection } from "./KeyboardSettings";
import { policyDraft, policySaveError, policySaving, setPolicyDraft, setPolicySaved } from "../lib/model-policy-draft";
import { limitsDraft, limitsSaveError, limitsSaveResult, limitsSaving, setLimitsDraft, setLimitsSaved } from "../lib/provider-limits-draft";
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
import { effectiveStack } from "../lib/typography";
import { announce, home } from "../lib/ui-state";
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
import { TypographySection } from "./TypographySection";
import { ServerSettingsSection } from "./ServerSettings";
import { ChatStorageSection } from "./ChatStorageSetting";
import { AgentCpuSection } from "./AgentCpuSettings";
import { ContextApprovalSection } from "./ContextApprovalSetting";
import { UpdatesSettingsSection } from "./UpdatesSettings";
import { VoiceSettingsSection } from "./VoiceSetup";
import { Banner, Icon, trapFocus } from "./ui";
import { sentence } from "./WorkerSlotRow";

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
  { id: "organizations", label: "Organizations", icon: "network" as const },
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

/**
 * Experimental: unfinished features, each off until it is turned on. Antigravity (Google) with its risk under it
 * (shared/antigravity.ts), then Team briefing with how a coordinator briefs under it while it is on
 * (§app/team-briefing/switch, §app/team-briefing/mode), then Hand a chat's plan to its workers
 * (§chat.alignment/worker-handoff). Slim tools, the earlier setting, is retired: every main chat Sova hosts gets the
 * slim tools. Staged and saved by the dialog's footer like every server-backed form (experimental-draft.ts).
 */
function ExperimentalPanel() {
  const [settings, { refetch }] = createResource(async () => experimentalFormOf(await getWebSettings()));
  createEffect(() => {
    const s = settings.error ? undefined : settings();
    if (s) setExperimentalSaved(s);
  });
  return (
    <>
      <p class="settings-intro">Unfinished features, off until you turn them on.</p>
      <Show when={settings.error}>
        <Banner
          tone="error"
          title="Couldn't read the experimental settings."
          body="Nothing was changed."
          action={
            <button type="button" class="button button-sm" onClick={() => void refetch()}>
              Try Again
            </button>
          }
        />
      </Show>
      <Show when={experimentalDraft()}>
        {(d) => (
          <>
            <Toggle
              switch
              class="settings-field"
              label="Antigravity (Google)"
              hint={
                <>
                  {ANTIGRAVITY_HINT}
                  <br />
                  {ANTIGRAVITY_RISK}
                </>
              }
              checked={d().antigravity}
              disabled={experimentalSaving()}
              onChange={(on) => setAntigravityDraft(on)}
            />
            <Show when={teamBriefingDraft() !== null}>
              <Toggle
                switch
                class="settings-field"
                label="Team briefing"
                hint={TEAM_BRIEFING_HINT}
                checked={teamBriefingDraft() === true}
                disabled={experimentalSaving()}
                onChange={(on) => setTeamBriefingDraft(on)}
              />
            </Show>
            {/* The order only exists while the switch is on: off, it is kept as it was for when it is turned back on
                (§app.team-briefing/mode). */}
            <Show when={teamBriefingDraft() === true && briefingModeDraft()}>
              {(mode) => (
                <Select
                  class="settings-field"
                  label="How the coordinator briefs"
                  hint={`${BRIEFING_MODE_HINT[mode()]} A team keeps the order it started with.`}
                  value={mode()}
                  disabled={experimentalSaving()}
                  options={BRIEFING_MODE_OPTIONS}
                  onChange={(v) => setBriefingModeDraft(v === "one" ? "one" : "all")}
                />
              )}
            </Show>
            <Toggle
              switch
              class="settings-field"
              label="Hand a chat's plan to its workers"
              hint={ALIGN_WORKER_CARD_HINT}
              checked={d().alignWorkerCard}
              disabled={experimentalSaving()}
              onChange={(on) => setAlignWorkerCardDraft(on)}
            />
          </>
        )}
      </Show>
      <Show when={experimentalSaveError()}>
        {(e) => (
          <Banner
            tone="error"
            title="Couldn't save the experimental settings."
            body={`${e().message}.${e().partial ? "" : " Your saved choice is unchanged."}`}
          />
        )}
      </Show>
    </>
  );
}

/**
 * General: preferences about how THIS browser draws the product, then this machine's updates.
 * The browser's part is written to no machine — no policy file, no server endpoint — which is the
 * line between it and Models, and the reason the sidebar's Recent region has no control of its own:
 * a count that could be set in two places would disagree in one of them. The Updates section at the
 * bottom is the machine's, Save-gated like every server-backed form (UpdatesSettings.tsx); above it,
 * where new chats are kept (ChatStorageSetting.tsx), the agents' CPU
 * ceiling (AgentCpuSettings.tsx), then the machine's server and Restart Sova (ServerSettings.tsx).
 */
function GeneralPanel() {
  /**
   * The field's own text, not the stored count. A number input hands over "" mid-edit (select-all,
   * then type), and the stored value must not become the default for the one keystroke that takes:
   * a valid draft writes through immediately, an invalid one says why and leaves the count alone.
   */
  const [draft, setDraft] = createSignal(String(recentCount()));
  /** Writes a valid draft the moment it is typed — the settings dialog spec's rule: a setting that needed a Save
      button would be lying about when it takes effect. */
  const onInput = (value: string) => {
    setDraft(value);
    if (recentCountValid(value)) setRecentCount(value);
  };

  /** Leaving the field is where an unusable draft gets repaired: it becomes the nearest count
      that works, and the field says so rather than sitting on red. */
  const onCommit = () => {
    const n = setRecentCount(repairRecentCount(draft()));
    const repaired = !recentCountValid(draft());
    setDraft(String(n));
    if (repaired) announce(`Recent shows ${n} ${n === 1 ? "session" : "sessions"}.`);
  };

  return (
    <>
      <p class="settings-intro">
        How this browser draws Sova. The settings above stay in this browser; another device keeps
        its own. The server and its updates, below, are this machine's.
      </p>
      <NumberField
        id="recent-count"
        class="settings-field"
        label="Sessions in Recent"
        hint={`The top of the sidebar lists this many sessions, the ones that moved last. They stay in Folders, your projects, and the Archive too. ${MIN_RECENT_COUNT}–${MAX_RECENT_COUNT}, ${DEFAULT_RECENT_COUNT} by default.`}
        rule={RECENT_RULE}
        value={draft()}
        onInput={onInput}
        onChange={onCommit}
        onBlur={onCommit}
      />
      <Toggle
        switch
        class="settings-field"
        label="Compress thinking & tool calls"
        hint="Show the working as a compact timeline. Off, thinking and tool calls use their original cards."
        checked={compressWork()}
        onChange={setCompressWork}
      />
      <Toggle
        switch
        class="settings-field"
        label="Summary line"
        hint="Under each title in the sidebar, what the session is for. Off, a row is its title and when it was last active. A draft's first line still shows."
        checked={showSummaries()}
        onChange={setShowSummaries}
      />
      <Toggle
        switch
        class="settings-field"
        label="Session details on hover"
        hint="Rest the pointer on a session in the sidebar, or Tab to it, and a card beside the list shows its full title, summary, status and facts. Needs a mouse or a keyboard."
        checked={rowHoverCard()}
        onChange={setRowHoverCard}
      />
      <ContextApprovalSection />
      <ChatStorageSection />
      <AgentCpuSection />
      <ServerSettingsSection />
      <UpdatesSettingsSection />
    </>
  );
}

/**
 * Settings → Models. One row per provider, its models behind a
 * twisty, and two switches on every row: Enabled, which decides whether the model may be used at
 * all, and Subagents, which decides whether a worker may be given it. Providers are group heads:
 * their switches cover every model under them.
 *
 * Every switch is staged; the dialog's Save Changes writes the whole policy (model-policy-draft.ts),
 * rebased onto a fresh read, and a failed save keeps the switches and says so. A globally disabled model's Subagents switch is greyed rather than cleared: it remembers
 * what you chose, and turning the model back on returns it.
 *
 * Each provider row also has an "At once" field (§app.provider-limits/setting): how many of that
 * provider's requests may run at once on this device, empty for no limit. Staged too, saved by the
 * same Save Changes into provider-limits.json (provider-limits-draft.ts).
 */
function ModelsPanel() {
  const [loaded] = createResource(() => ensureModels());
  /** The shared list once loaded, so a finished check's reload (below) updates the rows in place. */
  const models = () => modelList() ?? loaded();
  const [source, { refetch }] = createResource(() => loadModelPolicy());
  /** The policy as the user has set it: the saved policy, then every staged switch move. */
  const policy = policyDraft;
  const [query, setQuery] = createSignal("");
  const [opened, setOpened] = createSignal<string[]>([]);
  // setPolicySaved is untracked (settings-draft.ts), so this tracks the loaded policy only. A kept
  // draft is rebased onto each read: the switches the user moved stay, the rest follow the file.
  createEffect(() => {
    const p = source.error ? undefined : source();
    if (p) setPolicySaved(p);
  });

  const busy = () => policySaving() || source.loading;

  // The request limits (provider-limits.json): their own file and draft, on the same rows.
  const [limitsSource, { refetch: refetchLimits }] = createResource(() => getProviderLimits());
  createEffect(() => {
    const info = limitsSource.error ? undefined : limitsSource();
    if (info) setLimitsSaved(info.limits);
  });
  /** What the server said last: a save's answer, else the load's (the lowered limits, a file that can't be read). */
  const limitsInfo = () => limitsSaveResult() ?? (limitsSource.error ? undefined : limitsSource());
  const limitsBusy = () => limitsSaving() || limitsSource.loading || !!limitsInfo()?.error;
  const limitField = (provider: string) => limitsDraft()?.[provider] ?? "";
  const editLimit = (provider: string, text: string) => {
    const current = limitsDraft();
    if (!current || limitsBusy()) return;
    setLimitsDraft({ ...current, [provider]: text });
  };
  /** "lowered to 4 until 3:12 PM" while a 429 has the provider's limit lowered (the saved number is unchanged). */
  const loweredNote = (provider: string) => {
    const l = limitsInfo()?.lowered?.[provider];
    return l ? `lowered to ${l.limit} until ${clockTime(l.until)}` : undefined;
  };

  // Ollama Cloud's model list check (§app.model-levels/settings-line): its line under the provider,
  // Check Now, and the New marks. A finished check reloads the shared model list (picker included).
  const [checkSource, { mutate: setCheck }] = createResource(() => getModelCheck().catch(() => undefined));
  const [checking, setChecking] = createSignal(false);
  const [checkError, setCheckError] = createSignal<string | null>(null);
  const [now, setNow] = createSignal(Date.now());
  const tick = setInterval(() => setNow(Date.now()), 30_000);
  onCleanup(() => clearInterval(tick));
  const checkStatus = () => checkSource();
  const fresh = createMemo(() => newRefs(checkStatus(), now()));
  const checkNow = async () => {
    if (checking()) return;
    setChecking(true);
    setCheckError(null);
    try {
      setCheck(await runModelCheck());
      await loadModels().catch(() => undefined);
    } catch (e) {
      setCheckError(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
      setNow(Date.now());
    }
  };

  // Fireworks' own check, which also names the models the key is refused (§app.fireworks-provider/settings-group).
  const fireworks = createFireworksStatus();
  const freshFireworks = createMemo(() => newFireworksRefs(fireworks.status(), fireworks.now()));
  /** The Fireworks models the last check got no answer for, and what their rows say. */
  const keptFireworks = createMemo(() => new Map((fireworks.status()?.models ?? []).map((m) => [m.ref, keptNote(m)])));
  const named = createMemo(() => listNames(models() ?? []));
  /** A model as its row and switches say it: a Fireworks model by name, every other by `id`. */
  const word = (m: ModelInfo, id: string) => named()(m.ref) ?? id;

  /** A switch moved: staged, written by Save Changes. */
  const edit = (change: (p: ModelPolicy) => ModelPolicy) => {
    const current = policy();
    if (!current || busy()) return;
    setPolicyDraft(change(current));
  };

  /** Model rows grouped by provider, name-sorted — the same order the model picker lists — plus
      the Claude Code backend and any provider the policy names that has no models here. The
      grouping follows `models()` alone, so a switch never rebuilds a group (see provider-groups). */
  // The Claude Code backend is a provider of its own: one switch over every Claude worker, its
  // own default model included. It has no rows here because its models are the CLI's, not pi's.
  const grouper = providerGrouper({ provider: CLAUDE_CODE_PROVIDER, models: [], note: "Claude Code workers" });
  const baseGroups = createMemo(() => grouper.byModels(models() ?? []));
  // A provider the limits file names is listed too, with no models here: a limit you can't see is one you can't undo.
  // So is Fireworks while a key of its is in use, even with no model to offer.
  const limitNames = createMemo(() => [...Object.keys(limitsInfo()?.limits ?? {}), ...(fireworks.status()?.hasKey ? [FIREWORKS_PROVIDER] : [])], undefined, { equals: (a, b) => a.join() === b.join() });
  const groups = createMemo<ProviderGroup[]>(() => grouper.withPolicy(baseGroups(), policy(), limitNames()));

  /** Every query token must appear in the provider name, or in one of its models' refs or names. */
  const tokens = createMemo(() => query().toLowerCase().split(/\s+/).filter(Boolean));
  /** Fireworks' models without switches, as the search leaves them. */
  const unoffered = createMemo(() => fireworksUnoffered(fireworks, tokens(), tokens().every((t) => FIREWORKS_PROVIDER.includes(t))));
  const unofferedCount = (provider: string) => (provider === FIREWORKS_PROVIDER ? unoffered().refused.length + unoffered().unanswered.length : 0);
  const matching = createMemo(() => {
    const words = tokens();
    if (words.length === 0) return groups();
    return groups()
      .map((group) => {
        const hitProvider = words.every((t) => group.provider.includes(t));
        const hits = group.models.filter((m) => matchesWords(m, words));
        if (hitProvider) return group; // the whole group matched: keep all of its models
        return hits.length || unofferedCount(group.provider) ? { ...group, models: hits } : null;
      })
      .filter((group): group is ProviderGroup => group !== null);
  });
  const shown = createMemo(() => matching().reduce((sum, group) => sum + group.models.length, 0));
  const total = createMemo(() => (models() ?? []).length);
  /** What a search went through and found: the models without switches count here, as their rows show. */
  const found = () => shown() + unofferedCount(FIREWORKS_PROVIDER);
  const searched = () => {
    const all = fireworksUnoffered(fireworks, [], true);
    return total() + all.refused.length + all.unanswered.length;
  };

  // A search opens what it found: hiding the matches behind a twisty would answer the query with
  // a count. Without one, groups stay as the user left them — collapsed, so the list is a list.
  const isOpen = (provider: string) => tokens().length > 0 || opened().includes(provider);
  const toggleOpen = (provider: string) =>
    setOpened((list) => (list.includes(provider) ? list.filter((p) => p !== provider) : [...list, provider]));

  /** What a provider row says about itself: the count that answers "how much of this is on". */
  const providerMeta = (group: ProviderGroup, p: ModelPolicy) => {
    const lowered = loweredNote(group.provider);
    // A search that found only models without switches still says how many of the provider's own are on.
    const listed = group.models.length ? group.models : (groups().find((g) => g.provider === group.provider)?.models ?? []);
    const count = group.note
      ? group.provider === FIREWORKS_PROVIDER && fireworks.status()?.hasKey
        ? "No models to offer"
        : group.note
      : !providerEnabled(p, group.provider)
        ? `Off · ${listed.length} ${listed.length === 1 ? "model" : "models"}`
        : `${enabledCount(p, listed)} of ${listed.length} on`;
    return lowered ? `${count} · ${lowered}` : count;
  };

  return (
    <>
      <p class="settings-intro">
        What may be used, here and in the terminal, and what subagents may be given. A model that is off
        is refused everywhere — a session already on it asks you to switch before its next message.
      </p>
      <Show
        when={!source.error}
        fallback={
          <Banner
            tone="error"
            title="Couldn't read the model policy"
            body="The list below may not match the server. Nothing was changed."
            action={
              <button type="button" class="button button-sm" onClick={() => void refetch()}>
                Retry
              </button>
            }
          />
        }
      >
        <div class="model-policy-search">
          <SearchField label="Search models and providers" placeholder="Search models" spellcheck={false} value={query()} onInput={setQuery} />
        </div>
        <Show
          when={policy() && models() && !loaded.loading}
          fallback={
            <div aria-hidden="true">
              <div class="skeleton skeleton-row" />
              <div class="skeleton skeleton-row" />
              <div class="skeleton skeleton-row" />
            </div>
          }
        >
          {(_ready) => {
            const p = () => policy()!;
            return (
              <>
                <div class="model-policy-head">
                  <span>Model</span>
                  <span>Enabled</span>
                  <span>Subagents</span>
                  <span>At once</span>
                </div>
                <Show
                  when={matching().length > 0}
                  fallback={
                    <p class="model-policy-empty">0 models match “{query().trim()}”.</p>
                  }
                >
                  <ul class="model-policy-list">
                    <For each={matching()}>
                      {(group) => (
                        <li class="model-policy-group">
                          <div class="model-policy-row model-policy-provider">
                            <Show
                              when={group.models.length + unofferedCount(group.provider) > 0}
                              fallback={
                                /* A provider with no models of its own keeps the name column's
                                   shape without claiming a control that would open nothing. */
                                <span class="model-policy-twist model-policy-twist-static">
                                  <span class="model-policy-provider-name">{providerWord(group.provider)}</span>
                                  <span class="model-policy-meta">{providerMeta(group, p())}</span>
                                </span>
                              }
                            >
                              <button
                                type="button"
                                class="model-policy-twist"
                                aria-expanded={isOpen(group.provider)}
                                aria-controls={`models-${group.provider}`}
                                onClick={() => toggleOpen(group.provider)}
                              >
                                <Icon name={isOpen(group.provider) ? "chevron-down" : "chevron-right"} small />
                                <span class="model-policy-provider-name">{providerWord(group.provider)}</span>
                                <span class="model-policy-meta">{providerMeta(group, p())}</span>
                              </button>
                            </Show>
                            <Toggle
                              switch
                              class="model-policy-switch"
                              label={<span class="visually-hidden">Enable {providerWord(group.provider)}</span>}
                              checked={providerEnabled(p(), group.provider)}
                              disabled={busy()}
                              onChange={(on) => edit((cur) => setProviderEnabled(cur, group.provider, on))}
                            />
                            <Toggle
                              switch
                              class="model-policy-switch"
                              label={<span class="visually-hidden">Allow subagents to use {providerWord(group.provider)}</span>}
                              checked={providerSubagentPreference(p(), group.provider)}
                              disabled={busy() || !providerEnabled(p(), group.provider)}
                              title={providerEnabled(p(), group.provider) ? undefined : `${providerWord(group.provider)} is off, so subagents can't use it either`}
                              onChange={(on) => edit((cur) => setProviderSubagents(cur, group.provider, on))}
                            />
                            <NumberField
                              label={`Requests at once for ${providerWord(group.provider)}`}
                              hideLabel
                              rule={LIMIT_RULE}
                              ruleLabel={`${providerWord(group.provider)}'s At once`}
                              inputClass="model-policy-limit"
                              placeholder="No limit"
                              title={loweredNote(group.provider) ?? `How many ${providerWord(group.provider)} requests may run at once on this device (${LIMIT_RULE.min}–${LIMIT_RULE.max}); empty for no limit`}
                              value={limitField(group.provider)}
                              disabled={limitsBusy() || !limitsDraft()}
                              onInput={(v) => editLimit(group.provider, v)}
                            />
                          </div>
                          <Show when={checkStatus()?.provider === group.provider ? checkStatus() : undefined}>
                            {(status) => (
                              <div class="model-policy-check" aria-live="polite">
                                <span class="model-policy-check-line">{checkError() ? `Couldn't check: ${sentence(checkError()!)}` : checkLine(status(), now(), checking())}</span>
                                <button
                                  type="button"
                                  class="button button-sm"
                                  disabled={checking() || status().checking || !status().enabled}
                                  title={status().enabled ? `Check ${group.provider}'s model list now` : "Model checks are off on this server (PI_OFFLINE or SOVA_MODELS_FETCH=off)"}
                                  onClick={() => void checkNow()}
                                >
                                  Check Now
                                </button>
                              </div>
                            )}
                          </Show>
                          <Show when={group.provider === FIREWORKS_PROVIDER}>
                            <FireworksCheckRow check={fireworks} />
                          </Show>
                          <Show when={group.models.length + unofferedCount(group.provider) > 0 && isOpen(group.provider)}>
                           <div id={`models-${group.provider}`}>
                            <Show when={group.models.length > 0}>
                            <ul class="model-policy-models">
                              <For each={group.models}>
                                {(m) => (
                                  <li class="model-policy-row model-policy-model">
                                    <span class="model-policy-model-name" classList={{ "fireworks-name": m.provider === FIREWORKS_PROVIDER }} title={m.ref}>
                                      {word(m, m.id)}
                                      <Show when={keptFireworks().get(m.ref)}>{(why) => <span class="fireworks-kept">{why()}</span>}</Show>
                                      <Show when={fresh().has(m.ref) || freshFireworks().has(m.ref)}>
                                        {" "}
                                        <span class="chip chip-info" title={m.provider === FIREWORKS_PROVIDER ? "This key could first use it in the last week" : "Added from Ollama Cloud's list in the last week"}>New</span>
                                      </Show>
                                    </span>
                                    <Toggle
                                      switch
                                      class="model-policy-switch"
                                      label={<span class="visually-hidden">Enable {word(m, m.ref)}</span>}
                                      checked={modelEnabled(p(), m.ref)}
                                      disabled={busy() || !providerEnabled(p(), m.provider)}
                                      title={providerEnabled(p(), m.provider) ? undefined : `${providerWord(m.provider)} is off, so this model is too`}
                                      onChange={(on) => edit((cur) => setModelEnabled(cur, m.ref, on))}
                                    />
                                    <Toggle
                                      switch
                                      class="model-policy-switch"
                                      label={<span class="visually-hidden">Allow subagents to use {word(m, m.ref)}</span>}
                                      checked={modelSubagentPreference(p(), m.ref) && providerSubagentPreference(p(), m.provider)}
                                      disabled={busy() || !modelEnabled(p(), m.ref) || !providerSubagentEnabled(p(), m.provider)}
                                      title={
                                        modelEnabled(p(), m.ref)
                                          ? modelSubagentEnabled(p(), m.ref) || providerSubagentEnabled(p(), m.provider)
                                            ? undefined
                                            : `${providerWord(m.provider)} is off for subagents, so this model is too`
                                          : "This model is off, so subagents can't use it either"
                                      }
                                      onChange={(on) => edit((cur) => setModelSubagents(cur, m.ref, on))}
                                    />
                                    {/* The limit is the provider's: a model row keeps the column empty. */}
                                    <span aria-hidden="true" />
                                  </li>
                                )}
                              </For>
                            </ul>
                            </Show>
                            <Show when={group.provider === FIREWORKS_PROVIDER}>
                              <FireworksUnoffered {...unoffered()} />
                            </Show>
                           </div>
                          </Show>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
                <p class="model-policy-foot">
                  <Show
                    when={tokens().length > 0}
                    fallback={`${total()} ${total() === 1 ? "model" : "models"} with credentials on this machine.`}
                  >
                    {found()} of {searched()} {searched() === 1 ? "model" : "models"} match.
                  </Show>
                </p>
                <Show when={policySaveError()}>
                  {(e) => <Banner tone="error" title="Couldn't save the model policy." body={`${sentence(e().message)} Your saved policy is unchanged.`} />}
                </Show>
                <Show when={limitsSaveError()}>
                  {(e) => <Banner tone="error" title="Couldn't save the request limits." body={`${sentence(e().message)} Your saved limits are unchanged.`} />}
                </Show>
                <Show when={limitsInfo()?.error}>
                  {(why) => (
                    <Banner
                      tone="error"
                      title="Couldn't read the request limits."
                      body={`${sentence(why())} The defaults apply, and Save won't overwrite the file until it's fixed or removed.`}
                      action={
                        <button type="button" class="button button-sm" onClick={() => void refetchLimits()}>
                          Retry
                        </button>
                      }
                    />
                  )}
                </Show>
                <Show when={limitsSource.error}>
                  <Banner
                    tone="error"
                    title="Couldn't load the request limits."
                    body="The At once fields are off until they load. Nothing was changed."
                    action={
                      <button type="button" class="button button-sm" onClick={() => void refetchLimits()}>
                        Retry
                      </button>
                    }
                  />
                </Show>
              </>
            );
          }}
        </Show>
      </Show>
    </>
  );
}

/** The settings dialog spec: re-fetched every 2s while this tab is visible, so a file saved in another window shows
    up without a click. The panel unmounts with the tab, and the poll stops with it. */
const THEMES_POLL_MS = 2000;

/** The 5 swatches, in order: the theme's page, surface, accent, error, and text colors. */
const SWATCH_KEYS = ["bg", "surface", "accent", "status-error", "ink"] as const;

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** How many cards share the first card's row — the grid's column count as rendered. 1 when
    nothing is rendered yet, so Up/Down still mean something. */
const columnsOf = (cards: (HTMLElement | null)[]): number => {
  const first = cards[0];
  if (!first) return 1;
  let n = 0;
  for (const c of cards) {
    if (c && c.offsetTop === first.offsetTop) n++;
    else break;
  }
  return Math.max(1, n);
};

/** `Dark base · Built-in`, plus the third clause a user file that took a built-in's id earns —
    a Dracula that isn't ours is the one surprise this folder can spring. */
const metaLine = (t: ThemeInfo) => {
  const base = t.base === "light" ? "Light base" : "Dark base";
  const source = t.source === "user" ? "User" : "Built-in";
  return t.replacesBuiltin ? `${base} · ${source} · replaces the built-in` : `${base} · ${source}`;
};

const MODES: { id: ThemeMode; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "auto", label: "Auto" },
];

/** Appearance: the form kit's radios in one fieldset, built like Text size, so the legend names the
    group and arrow keys move the choice with no ARIA of our own. */
function AppearanceField() {
  return (
    <fieldset class="field settings-type-size" aria-describedby="theme-mode-hint">
      <legend class="field-label">Appearance</legend>
      <Choice
        label="Appearance"
        class="settings-type-size-options"
        value={themeMode()}
        options={MODES.map((m) => ({ value: m.id, label: m.label }))}
        onChange={(id) => {
          const opt = MODES.find((m) => m.id === id)!;
          setThemeMode(opt.id);
          announce(`Appearance is now ${opt.label}.`);
        }}
      />
      <span class="field-hint" id="theme-mode-hint">
        Auto follows your system's light or dark setting.
      </span>
    </fieldset>
  );
}

const baseWord = (base: ThemeBase) => (base === "light" ? "Light" : "Dark");

/**
 * Settings → Themes. Appearance on top, then every theme the app can find, split by base into
 * a Dark theme section and then a Light theme section (Dark first, at every width), each a
 * radiogroup where the row IS the preview:
 * swatches and a font sample painted out of the theme's own values. Those values came off disk,
 * which is why the server checks them at read time rather than at apply time — by the time a row
 * draws there is nothing left to sanitize.
 *
 * Choosing writes localStorage, and in the section that's showing applies immediately; in the
 * other it waits there until that base shows. There is no Save, no preview mode, and no server
 * round-trip: the theme is this browser's.
 */
function ThemesPanel() {
  const themes = createPoll(getThemes, THEMES_POLL_MS);
  const [refreshing, setRefreshing] = createSignal(false);
  const rows = () => themes.data()?.themes ?? [];
  /** Where a dropped-in theme goes, straight out of the payload with $HOME as `~`. Never a
      literal: the folder sits under PI_CODING_AGENT_DIR, which is a documented override, so the
      path in the copy deck is an example and `dir` is the only thing that knows the real one.
      Null until the first list lands — naming the wrong folder is worse than naming none. */
  const dir = () => {
    const d = themes.data()?.dir;
    return d ? tildePath(d, home()) : null;
  };

  /** One section's usable cards: its own base only (a broken file sits in the base it names,
      dark when it doesn't parse), never the broken ones, which can't be checked. */
  const usableOf = (slot: ThemeBase) => rows().filter((t) => t.base === slot && !t.error);
  const usable = { light: createMemo(() => usableOf("light")), dark: createMemo(() => usableOf("dark")) };
  const checkedId = (slot: ThemeBase) => checkedThemeId(slot, rows());
  /** Roving tabindex, one per section: the checked row is its group's one tab stop, or the first
      usable row when no card is checked (the pick was just deleted, and the next poll will say so;
      or the built-in is worn while a user file holds its id). */
  const tabStopId = (slot: ThemeBase) => {
    const list = usable[slot]();
    return list.find((t) => t.id === checkedId(slot))?.id ?? list[0]?.id;
  };
  const rowId = (t: ThemeInfo) => `theme-row-${t.base}-${t.id}`;
  /** When a section shows: now, in its mode, or under Auto while the system is its base. */
  const sectionNote = (slot: ThemeBase) =>
    slot === shownBase() ? "Showing now" : themeMode() === "auto" ? `Shows while your system is ${slot}` : `Shows in ${baseWord(slot)} mode`;

  // Every list the poll brings is also an answer about the picks: a file deleted or broken takes
  // its section back to its built-in, and one edited in another window re-applies. The check is
  // the boot one, so both paths agree on what "gone" means.
  createEffect(() => {
    const list = themes.data();
    if (list && list.themes.length > 0) reconcileTheme(list);
  });

  const choose = (t: ThemeInfo) => {
    if (t.error) return; // a broken theme is listed, never worn
    pickTheme({ id: t.id, base: t.base, tokens: t.tokens }); // the store clears that section's fallback notice
  };

  /**
   * Arrows move the choice, the way they do in the rail — across the grid, not down a list:
   * Left/Right step one card and wrap, Up/Down step one ROW and stop at the edges, Home/End go
   * to the first and last. The column count is read off the rendered cards (how many share the
   * first card's top edge) rather than restated from the CSS, so a panel of any width agrees
   * with itself. Broken cards are skipped: they can't be checked, so landing on one would be a
   * dead stop. Each section is a grid of its own: an arrow never leaves the section it is in.
   */
  const onRowKeyDown = (e: KeyboardEvent, t: ThemeInfo) => {
    const list = usable[t.base]();
    if (list.length === 0) return;
    const here = Math.max(0, list.findIndex((x) => x.id === t.id));
    let to: number;
    switch (e.key) {
      case "ArrowRight":
        to = (here + 1) % list.length;
        break;
      case "ArrowLeft":
        to = (here - 1 + list.length) % list.length;
        break;
      case "ArrowDown":
      case "ArrowUp": {
        const cols = columnsOf(list.map((x) => document.getElementById(rowId(x))));
        to = here + (e.key === "ArrowDown" ? cols : -cols);
        if (to < 0 || to >= list.length) to = here; // the edge: stay, don't wrap to another column
        break;
      }
      case "Home":
        to = 0;
        break;
      case "End":
        to = list.length - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    const next = list[to];
    if (!next) return;
    if (next.id !== t.id) choose(next);
    (document.getElementById(rowId(next)) as HTMLButtonElement | null)?.focus();
  };

  /** Refresh, for the moment you don't want to wait 2 seconds — and for the case where the poll
      is the thing that's broken. A failure hands back to the poll, which owns the error. */
  const refresh = async () => {
    setRefreshing(true);
    try {
      themes.set(await getThemes());
    } catch {
      themes.refetch();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <>
      <p class="settings-intro">
        A pick in the list that's showing applies at once; the other list's pick shows when its mode does. The choice is remembered in this browser.
      </p>
      <AppearanceField />
      <Show when={droppedTheme()}>
        {(d) => {
          const notice = () => droppedNotice(d());
          return <Banner tone="info" title={<>{notice().lead}<code>{d().id}</code>{notice().tail}</>} />;
        }}
      </Show>
      <Show when={themes.data()?.error && dir()}>
        {(folder) => (
          <Banner
            tone="error"
            title={<>We couldn't read <code>{folder()}/</code>.</>}
            body="Your own themes aren't listed; the built-in ones still work. Retry or check the folder's permissions."
            action={
              <button type="button" class="button button-sm" onClick={() => void refresh()}>
                Retry
              </button>
            }
          />
        )}
      </Show>
      <Show when={themes.error() && !themes.data()}>
        {(message) => (
          <Banner
            tone="error"
            title="Couldn't load the theme list"
            body={`The theme you're wearing is unchanged. ${message()}`}
            action={
              <button type="button" class="button button-sm" onClick={() => void refresh()}>
                Retry
              </button>
            }
          />
        )}
      </Show>
      <Show
        when={!themes.pending()}
        fallback={
          <div class="settings-theme-list" aria-hidden="true">
            <For each={[0, 1, 2, 3, 4, 5]}>{() => <div class="skeleton settings-theme-skeleton" />}</For>
          </div>
        }
      >
        <For each={["dark", "light"] as const}>
          {(slot) => (
            <>
              <div class="settings-type-head">
                <h3 class="settings-type-title">{baseWord(slot)} theme</h3>
                <span class="settings-intro">{sectionNote(slot)}</span>
              </div>
              <div class="settings-theme-list" role="radiogroup" aria-label={`${baseWord(slot)} theme`}>
                <For each={rows().filter((t) => t.base === slot)}>
                  {(t) => (
                    <button
                      type="button"
                      role="radio"
                      id={rowId(t)}
                      class={`settings-theme-row${t.error ? " settings-theme-broken" : ""}`}
                      aria-checked={!t.error && checkedId(slot) === t.id}
                      disabled={!!t.error}
                      tabindex={t.error ? -1 : tabStopId(slot) === t.id ? 0 : -1}
                      title={t.source === "user" ? t.path : undefined}
                      aria-label={t.error ? undefined : `${t.name}, ${t.base} base, ${t.source === "user" ? "user" : "built-in"}`}
                      onClick={() => choose(t)}
                      onKeyDown={(e) => onRowKeyDown(e, t)}
                      style={
                        t.error
                          ? undefined
                          : {
                              // The faces this theme would actually render in: the font pick on top of
                              // the theme's own tokens. An undefined value leaves the
                              // property unset, and the sample falls through to the root's face.
                              "--theme-font-body": effectiveStack("text", t.tokens, typography()),
                              "--theme-font-mono": effectiveStack("mono", t.tokens, typography()),
                            }
                      }
                    >
                      <span class="settings-theme-name">{t.error ? fileName(t.path) : t.name}</span>
                      <Show when={!t.error}>
                        <span class="settings-theme-check" aria-hidden="true">
                          <Icon name="check" small />
                        </span>
                      </Show>
                      <span class="settings-theme-meta">
                        {t.error ? `We couldn't read this theme. ${t.error}` : metaLine(t)}
                      </span>
                      <Show when={!t.error}>
                        {/* The one place in the product that paints a color the current theme doesn't
                            own. The values are the file's own, verbatim — checked when it was read. */}
                        <span class="settings-theme-swatches" role="img" aria-label="Page, surface, accent, error, and text colors">
                          <For each={SWATCH_KEYS}>
                            {(key) => <span class="settings-theme-swatch" style={{ background: t.tokens[key] }} />}
                          </For>
                        </span>
                        <span class="settings-theme-font-sample">
                          Aa <span class="mono">0x1F</span>
                        </span>
                      </Show>
                      <Show when={t.error}>
                        <span class="visually-hidden">, can't be used</span>
                      </Show>
                    </button>
                  )}
                </For>
              </div>
            </>
          )}
        </For>
      </Show>
      <TypographySection />
      <div class="settings-theme-footer">
        <Show when={dir()} fallback={<span />}>
          {(folder) => (
            <span>
              Drop a <code>.json</code> file in <code>{folder()}/</code> and it shows up here.
            </span>
          )}
        </Show>
        <button type="button" class="button button-sm" onClick={() => void refresh()} aria-busy={refreshing()}>
          <Icon name="refresh" small />
          Refresh
        </button>
      </div>
    </>
  );
}
