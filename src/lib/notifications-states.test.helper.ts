import type { PushDevice, PushInfo, PushSettings, PushTestResult } from "../../shared/protocol";
import type { PushSupport } from "./push";

/**
 * Settings → Notifications' R1 fixtures (test helper only: never shipped in the app chunk): one snapshot per state a
 * parity item shows in, so the kit's render check draws the page in each and finds that state's mark. Pure, DOM- and
 * Solid-free.
 */

/** One named state's snapshot: what the live source's injected calls answer, and any action failure or busy state. */
export interface NotificationsSnapshot {
  info?: PushInfo | null;
  support?: PushSupport;
  permission?: NotificationPermission | "unsupported";
  thisDeviceId?: string | null;
  testResult?: PushTestResult | null;
  /** The action running now: its key (`enable`, `disable`, `send-test`, or `remove:<device id>`). */
  busy?: string | null;
  enableError?: string | null;
  disableError?: string | null;
  sendTestError?: string | null;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 19, 12, 0, 0);

/** This browser's own device. */
export const PHONE: PushDevice = {
  id: "0123456789abcdef",
  label: "Pixel 9 · Chrome",
  service: "fcm.googleapis.com",
  createdAt: T0 - 2 * DAY,
  lastOkAt: T0 - HOUR,
};
/** Another device whose latest try failed. */
export const LAPTOP: PushDevice = {
  id: "fedcba9876543210",
  label: "MacBook Air · Safari",
  service: "web.push.apple.com",
  createdAt: T0 - 5 * DAY,
  lastOkAt: T0 - 3 * DAY,
  lastError: "Gone: the push service answered 410",
  lastErrorAt: T0 - 60_000,
};

const SETTINGS: PushSettings = {
  version: 1,
  enabled: true,
  contact: "mailto:proof@example.invalid",
  kinds: {
    "needs-input": true,
    "open-questions": true,
    error: true,
    "baton-needs-you": true,
    "worker-error": false,
    "playbook-review": true,
    "whatsapp-down": true,
    "owner-outage": true,
  },
  quietHours: { enabled: false, start: "22:00", end: "07:00" },
};

const settings = (over: Partial<PushSettings> = {}): PushSettings => ({ ...SETTINGS, kinds: { ...SETTINGS.kinds }, quietHours: { ...SETTINGS.quietHours }, ...over });

/** GET /api/push's answer, as the screen's views read it. */
export const pushInfoFixture = (over: Partial<PushInfo> = {}): PushInfo => ({
  publicKey: "proof-vapid-key",
  devices: [],
  settings: settings(),
  defaults: settings({ contact: null }),
  file: "/home/proof/.pi/agent/sova/push.json",
  ...over,
});

const TEST_RESULT: PushTestResult = {
  results: [
    { id: PHONE.id, label: PHONE.label, ok: true },
    { id: LAPTOP.id, label: LAPTOP.label, ok: false, error: "Gone" },
  ],
};

export const NOTIFICATIONS_SNAPSHOTS: Readonly<Record<string, NotificationsSnapshot>> = {
  // This device: the browser's blockers.
  "support: home screen": { info: pushInfoFixture({ devices: [PHONE] }), support: "ios-home-screen" },
  "support: insecure": { info: pushInfoFixture(), support: "insecure" },
  "support: dev server": { info: pushInfoFixture(), support: "no-worker" },
  "support: unsupported": { info: pushInfoFixture(), support: "unsupported" },
  blocked: { info: pushInfoFixture(), support: "ok", permission: "denied" },
  // This device: off, on, busy and failed.
  "device: off": { info: pushInfoFixture(), support: "ok", permission: "default", thisDeviceId: null },
  "device: on": { info: pushInfoFixture({ devices: [PHONE] }), support: "ok", permission: "granted", thisDeviceId: PHONE.id },
  "device: turning on": { info: pushInfoFixture(), support: "ok", permission: "default", thisDeviceId: null, busy: "enable" },
  "device: turning off": { info: pushInfoFixture({ devices: [PHONE] }), support: "ok", permission: "granted", thisDeviceId: PHONE.id, busy: "disable" },
  "device: enable failed": {
    info: pushInfoFixture(),
    support: "ok",
    permission: "default",
    thisDeviceId: null,
    enableError: "Notifications weren't allowed. Nothing was turned on.",
  },
  // Devices: the list with a failed latest try, no device, no contact, sending and the result.
  "devices: list": { info: pushInfoFixture({ devices: [PHONE, LAPTOP] }), thisDeviceId: PHONE.id },
  "devices: sending test": { info: pushInfoFixture({ devices: [PHONE] }), thisDeviceId: PHONE.id, busy: "send-test" },
  "devices: test result": { info: pushInfoFixture({ devices: [PHONE, LAPTOP] }), thisDeviceId: PHONE.id, testResult: TEST_RESULT },
  "devices: no contact": {
    info: pushInfoFixture({ devices: [PHONE], settings: settings({ contact: null }) }),
    thisDeviceId: null,
  },
  // Quiet hours and contact: values the form validates (the editor's and the row's own problem lines).
  "contact: invalid": { info: pushInfoFixture({ settings: settings({ contact: null }) }) },
  "quiet hours: same time": { info: pushInfoFixture() },
};
