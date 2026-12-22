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
 * Two faces: the page's own conditions (Kit 115) over the `voice.status` probe show Setup while Voice isn't Ready
 * (unsupported, not-installed, needs-packages, installing, failed) and the five ready sections only when it is
 * Ready; the screen's `VOICE_PROBE` maps an unread status to not-installed, so Setup is drawn before the first read.
 * The same conditions hide the inactive face from Find a setting (`find-facts.ts` reads `voice.status`).
 * The when-line prints nothing (ruling 8). The four templated confirms are Kit's own confirm (Kit 65 + 101): the
 * declaration's template filled from live data, its own yes label, asked once, Cancel sends nothing.
 */
export const PAGE = {
  screen: "voice",
  sections: [
    {
      id: "setup",
      title: "Setup",
      when: { setting: "voice.status", in: ["unsupported", "not-installed", "needs-packages", "installing", "failed"] },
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
          actions: ["voice.setup", "voice.cancel-setup"],
        },
      ],
    },
    {
      id: "engine",
      title: "Engine on this host",
      when: { setting: "voice.status", equals: "ready" },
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
      when: { setting: "voice.status", equals: "ready" },
      items: [
        { view: "models-lead", parts: ["voice.model#one-per-host"] },
        {
          editor: "models",
          settings: ["voice.model"],
          facts: ["voice.models"],
          actions: ["voice.download-model", "voice.delete-model"],
          // Plain-data words for the buttons marked as a setting part (Kit 120): today's words.
          copy: { choose: "Use This Model" },
        },
      ],
    },
    {
      id: "this-device",
      title: "This device",
      when: { setting: "voice.status", equals: "ready" },
      items: [{ editor: "this-device", settings: ["voice.device-settings"], actions: ["voice.calibrate", "voice.find-best", "voice.delete-clips"] }],
    },
    {
      id: "other-devices",
      title: "Other devices",
      when: { setting: "voice.status", equals: "ready" },
      items: [{ view: "other-devices", parts: ["voice.device-settings#other-devices", "voice.forget-device#confirm"], actions: ["voice.forget-device"] }],
    },
    {
      id: "maintenance",
      title: "Maintenance",
      when: { setting: "voice.status", equals: "ready" },
      items: [{ view: "maintenance", parts: ["voice.uninstall#open", "voice.uninstall#confirm"], actions: ["voice.repair", "voice.uninstall"] }],
    },
  ],
} as const satisfies Page<"voice">;

