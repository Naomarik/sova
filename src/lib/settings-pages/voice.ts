import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Voice's page (shared/settings-kit/page.ts; tab id `voice`), as its brief places the 84 inventory items
 * (settings-parallel/briefs/voice.md): Setup (while Voice isn't ready) and the ready tools — Engine on this host,
 * Models, This device, Other devices, Maintenance. Everything is on This host and saves immediately; there is no
 * footer form.
 *
 * - `voice.model` is drawn by the Models editor (today's list of six model rows with Use This Model/Download/Delete
 *   Model; today has no select) and `voice.device-settings` by the This device editor (the calibration flow);
 * - `voice.status` and `voice.models` are the views' facts (the live GET /api/voice probe), and the eleven declared
 *   actions are drawn by the views and editors inside their wrapper parts.
 *
 * Two faces: the screen filters this page's sections by the host's live status before PageView (Setup only while
 * Voice isn't Ready; the other sections only when Ready). The declarations carry no `visibleWhen` for a probe fact,
 * so Kit's sectionState / the find box cannot hide the inactive face: a named gap (Kit 89/40b).
 * The when-line prints nothing (ruling 8). The confirm templates need values (Kit 101) and own labels (Kit 65); until
 * they land the views draw today's filled question once and press the declared binding with it already answered.
 */
export const PAGE = {
  screen: "voice",
  sections: [
    {
      id: "setup",
      title: "Setup",
      items: [
        {
          view: "setup",
          parts: [
            "voice.status#unsupported",
            "voice.status#not-installed",
            "voice.status#action-error",
            "voice.setup#progress",
            "voice.setup#steps",
            "voice.setup#log",
            "voice.setup#no-log",
            "voice.setup#needs-packages",
            "voice.setup#copy-command",
            "voice.setup#copy-failed",
            "voice.setup#cpu",
            "voice.setup#stopped",
            "voice.setup#retry",
            "voice.cancel-setup#cancelled",
          ],
          facts: ["voice.status"],
          actions: ["voice.setup", "voice.cancel-setup"],
        },
      ],
    },
    {
      id: "engine",
      title: "Engine on this host",
      items: [
        {
          view: "engine",
          parts: ["voice.status#ready", "voice.status#stopped-server", "voice.status#action-error", "voice.test-mic#heard", "voice.test-mic#no-recording", "voice.test-mic#blocked", "voice.test-mic#timed-out"],
          facts: ["voice.status"],
          actions: ["voice.test-mic"],
        },
      ],
    },
    {
      id: "models",
      title: "Models",
      items: [{ editor: "models", settings: ["voice.model"], facts: ["voice.models"], actions: ["voice.download-model", "voice.delete-model"] }],
    },
    {
      id: "this-device",
      title: "This device",
      items: [{ editor: "this-device", settings: ["voice.device-settings"], actions: ["voice.calibrate", "voice.find-best", "voice.delete-clips"] }],
    },
    {
      id: "other-devices",
      title: "Other devices",
      items: [{ view: "other-devices", parts: ["voice.device-settings#other-devices", "voice.forget-device#confirm"], actions: ["voice.forget-device"] }],
    },
    {
      id: "maintenance",
      title: "Maintenance",
      items: [{ view: "maintenance", parts: ["voice.uninstall#open", "voice.uninstall#confirm"], actions: ["voice.repair", "voice.uninstall"] }],
    },
  ],
} as const satisfies Page<"voice">;

/** The sections that show only when Voice is Ready; `setup` shows only while it isn't. */
export const VOICE_READY_SECTIONS: readonly string[] = ["engine", "models", "this-device", "other-devices", "maintenance"];
