import { createEffect, on, onCleanup, onMount } from "solid-js";
import type { VoiceStatus } from "../../shared/protocol";
import { PAGE } from "../lib/settings-pages/voice";
import { makeVoiceForm, voiceStatusPort } from "../lib/settings-forms/voice";
import { VOICE_EDITORS, VOICE_VIEWS, voiceScreen } from "../lib/voice-screen";
import { adoptVoice, refreshVoice, voiceLog, voiceStatus, voiceStatusError, waitVoiceJob, watchVoice } from "../lib/voice/status";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { PageView } from "./form/page";
import "../design/voice.css";

/** The words Voice's banners say (Kit's read-failed banner: today's title, no unchanged sentence). */
const port = voiceStatusPort({
  status: voiceStatus,
  error: voiceStatusError,
  refresh: refreshVoice,
  adopt: adoptVoice,
  waitJob: waitVoiceJob,
});
const _form = makeVoiceForm(pageTransport, solidCells, port);
const LIVE = voiceScreen([_form], pageTransport, solidCells, {
  status: voiceStatus,
  statusError: voiceStatusError,
  adopt: adoptVoice,
  refresh: async () => {
    await refreshVoice();
    return voiceStatus();
  },
  log: () => voiceLog(),
});

/** Voice's form banner words (R1 reads this export). */
export const VOICE_WORDS = LIVE.words;
/** Voice's own parts that save nothing, by the page's view names. */
export { VOICE_EDITORS, VOICE_VIEWS };
/**
 * The page's probe answer for its conditions (Kit 115): `voice.status` is the live status's state; an unread status
 * answers not-installed, so Setup is drawn before the first read (today's face).
 */
export const VOICE_PROBE = (id: string): unknown => (id === "voice.status" ? (voiceStatus()?.state ?? "not-installed") : undefined);

/**
 * Settings → Voice (design J; the brief's two faces): Setup while the host isn't Ready, today's ready tools when it is —
 * drawn by the Settings kit from its page (src/lib/settings-pages/voice.ts) over its one immediate form
 * (src/lib/settings-forms/voice.ts), whose live status read is the status module's one GET and its polling
 * (every 1 s while a job runs, every 10 s idle). The screen's parts, editors, action bindings and handlers are the one
 * factory src/lib/voice-screen.tsx. Leaving the screen or closing Settings resets the per-item temporary state and the
 * form; the watcher stops with the component.
 */
export function VoiceSettingsSection() {
  watchVoice({ size: true });
  onMount(() => {
    LIVE.reset();
    void _form.load();
  });
  // The live status changed (a poll, an action's answer): sync the factory (per-item state resets on a model or device
  // change) and settle a clean, error-free form on the new values — no request (the form's read takes the status).
  createEffect(
    on(
      voiceStatus,
      () => {
        LIVE.sync();
        if (_form.loaded() && !_form.dirty() && !_form.saving() && _form.error() === null) void _form.load();
        else if (_form.loadError() !== null && voiceStatus()) void _form.load();
      },
      { defer: true },
    ),
  );
  onCleanup(() => {
    LIVE.reset();
    _form.reset();
  });
  // The page's own `when` conditions over VOICE_PROBE show Setup while Voice isn't Ready (or is unread) and the
  // ready sections only when it is (Kit 115); the same conditions hide the inactive face from Find a setting.
  return (
    <PageView
      page={PAGE}
      forms={[_form]}
      words={VOICE_WORDS}
      views={VOICE_VIEWS}
      editors={VOICE_EDITORS}
      actions={LIVE.pageActions()}
      probe={VOICE_PROBE}
    />
  );
}

/** Re-exported for the tab's list entry: the screen's component is Settings → Voice's kit panel. */
export default VoiceSettingsSection;
