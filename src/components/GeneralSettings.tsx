import { createSignal } from "solid-js";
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
import { NumberField, Toggle } from "./form";
import { compressWork, setCompressWork } from "../lib/work-compression";
import { announce } from "../lib/ui-state";
import { ServerSettingsSection } from "./ServerSettings";
import { ChatStorageSection } from "./ChatStorageSetting";
import { AgentCpuSection } from "./AgentCpuSettings";
import { ContextApprovalSection } from "./ContextApprovalSetting";
import { UpdatesSettingsSection } from "./UpdatesSettings";

/**
 * General: preferences about how THIS browser draws the product, then this machine's updates.
 * The browser's part is written to no machine — no policy file, no server endpoint — which is the
 * line between it and Models, and the reason the sidebar's Recent region has no control of its own:
 * a count that could be set in two places would disagree in one of them. The Updates section at the
 * bottom is the machine's, Save-gated like every server-backed form (UpdatesSettings.tsx); above it,
 * where new chats are kept (ChatStorageSetting.tsx), the agents' CPU
 * ceiling (AgentCpuSettings.tsx), then the machine's server and Restart Sova (ServerSettings.tsx).
 */
export function GeneralPanel() {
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
