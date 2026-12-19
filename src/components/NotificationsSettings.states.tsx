import type { ActionBinding, FormBinding } from "../../shared/settings-kit";
import { NOTIFICATIONS_SNAPSHOTS } from "../lib/notifications-states";
import { QUIET_START } from "../lib/settings-forms/notifications";
import type { R1State, R1States } from "../lib/settings-kit/r1.test.helper";
import { makeNotificationsViews, snapshotSource } from "./NotificationsSettings";

/**
 * Settings → Notifications' named states for rule R1's render check (src/lib/settings-kit-r1-notifications.test.ts):
 * the parts the kit's own states don't reach — this browser's support, permission and subscription, the device list,
 * Send Test's busy words and result, and the two validation lines — each drawn from a snapshot of GET /api/push
 * (src/lib/notifications-states.ts) plus the form's own edits for the invalid states.
 */
function fromSnapshot(name: string, shows: readonly string[], edit?: (form: FormBinding<any>) => void): R1State {
  const snap = NOTIFICATIONS_SNAPSHOTS[name]!;
  return {
    shows,
    enter({ forms }) {
      edit?.(forms[0]!);
      const source = snapshotSource(snap);
      const actions: Record<string, ActionBinding> = {};
      if (snap.busy === "enable") actions["notifications.enable-device"] = source.enable;
      if (snap.busy === "disable") actions["notifications.disable-device"] = source.disable;
      if (snap.busy === "send-test") actions["notifications.send-test"] = source.sendTest;
      return { views: makeNotificationsViews(source), actions };
    },
  };
}

export const NOTIFICATIONS_STATES: R1States = {
  "notifications.enable-device#home-screen": fromSnapshot("support: home screen", ["notifications.enable-device#home-screen"]),
  "notifications.enable-device#insecure": fromSnapshot("support: insecure", ["notifications.enable-device#insecure"]),
  "notifications.enable-device#dev-server": fromSnapshot("support: dev server", ["notifications.enable-device#dev-server"]),
  "notifications.enable-device#unsupported": fromSnapshot("support: unsupported", ["notifications.enable-device#unsupported"]),
  "notifications.enable-device#blocked": fromSnapshot("blocked", ["notifications.enable-device#blocked"]),
  "notifications.this-device#off": fromSnapshot("device: off", [
    "notifications.this-device",
    "notifications.enable-device",
    "frame:notifications#empty",
    "notifications.send-test",
    "frame:notifications#stored-in",
  ]),
  "notifications.this-device#on": fromSnapshot("device: on", [
    "notifications.this-device",
    "notifications.disable-device",
    "notifications.devices",
    "notifications.remove-device",
    "notifications.send-test",
  ]),
  "notifications.enable-device#turning-on": fromSnapshot("device: turning on", ["notifications.enable-device"]),
  "notifications.disable-device#turning-off": fromSnapshot("device: turning off", ["notifications.disable-device"]),
  "notifications.enable-device#failed": fromSnapshot("device: enable failed", [
    "notifications.enable-device#failed",
    "notifications.enable-device",
  ]),
  "notifications.devices#list": fromSnapshot("devices: list", [
    "notifications.devices",
    "notifications.devices#last-failed",
    "notifications.remove-device",
    "notifications.send-test",
    "frame:notifications#stored-in",
  ]),
  "notifications.send-test#no-contact": fromSnapshot("devices: no contact", ["notifications.send-test"]),
  "notifications.send-test#sending": fromSnapshot("devices: sending test", ["notifications.send-test"]),
  "notifications.send-test#result": fromSnapshot("devices: test result", ["notifications.send-test#result"]),
  "notifications.contact#problems": fromSnapshot("contact: invalid", ["notifications.contact#problems"], (form) => {
    form.field("notifications.contact").input("ops@example.com");
  }),
  "notifications.quiet-hours#problems": fromSnapshot("quiet hours: same time", ["notifications.quiet-hours", "notifications.quiet-hours#problems"], (form) => {
    (form as FormBinding<"notifications.quiet-hours">).part("notifications.quiet-hours", QUIET_START).input("07:00");
  }),
};
