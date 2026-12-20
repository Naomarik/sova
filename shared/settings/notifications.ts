/**
 * Settings → Notifications (§app.push): phone notifications. The settings (on, contact address, which kinds,
 * quiet hours) are kept in `push.json`, the devices in `push-subscriptions.json` (server/push-store.ts); every
 * send reads them again (server/push.ts), so a save reaches the next notification.
 */
import { problemOf } from "../form-rules";
import type { PushKind } from "../protocol";
import { CONTACT_RULE, HHMM } from "../push-limits";
import { action, fact, screen, setting } from "./decl-runtime";
import type { Followers } from "./declare";

const SENDS: Followers = [{ context: "notifications", when: "next-notification", by: ["server/push.ts"] }];
const DEVICE_ROUTES = ["server/push-routes.ts"] as const;
/**
 * The Overseer loop's tick (server/overseer.ts) asks server/push.ts pushWanted, before it reads what needs you,
 * whether a phone notification could go out at all: sending on, a contact, a device. Only then does it hand the
 * digest to notifyBlockers.
 */
const TICK_GATE = { context: "notifications", when: "next-notification", by: ["server/overseer.ts"], note: "the Overseer loop's tick hands what needs you to the phone only while sending is on with a contact and a device" } as const;

/** One kind's switch: notifications of that kind go out while it is on. */
const kind = <const N extends string>(name: N, key: PushKind, label: string, on: boolean, words: readonly string[], oldKeys?: { key: string }[]) =>
  setting<boolean>({
    id: `notifications.${name}`,
    kind: "switch",
    label,
    words: ["notification kinds", ...words],
    default: on,
    store: "push",
    key: `kinds.${key}`,
    ...(oldKeys ? { oldKeys } : {}),
    save: "staged",
    followers: [{ ...SENDS[0], note: `a ${label.toLowerCase()} notification` }],
  });

type QuietHours = { enabled: boolean; start: string; end: string };

export const NOTIFICATIONS = screen("notifications", {
  "notifications.enabled": setting<boolean>({
    id: "notifications.enabled",
    kind: "switch",
    label: "Send phone notifications",
    words: ["push", "phone"],
    default: true,
    store: "push",
    key: "enabled",
    save: "staged",
    followers: [TICK_GATE, { ...SENDS[0], note: "every notification but Send Test" }],
  }),
  "notifications.contact": setting<string | null>({
    id: "notifications.contact",
    kind: "text",
    label: "Contact address",
    words: ["mailto", "VAPID", "email"],
    rule: CONTACT_RULE,
    default: null,
    // Trimmed; a blank one is none; one the rule refuses is ignored.
    parse: (raw) => {
      if (raw === null) return null;
      if (typeof raw !== "string") return undefined;
      const c = raw.trim();
      return problemOf(CONTACT_RULE, c) ? undefined : c || null;
    },
    store: "push",
    key: "contact",
    save: "staged",
    followers: [TICK_GATE, { ...SENDS[0], note: "nothing is delivered without one" }],
  }),
  "notifications.needs-input": kind("needs-input", "needs-input", "Needs input", true, ["dialog"]),
  // "asks-you" became "open-questions": an older file's value counts while the new key is absent.
  "notifications.open-questions": kind("open-questions", "open-questions", "Open questions", true, ["alignment"], [{ key: "kinds.asks-you" }]),
  "notifications.error": kind("error", "error", "Error", true, ["failed turn"]),
  "notifications.baton": kind("baton", "baton-needs-you", "Baton", true, ["hand-off"]),
  "notifications.worker-error": kind("worker-error", "worker-error", "Subagent error", false, ["worker", "helper"]),
  "notifications.playbook-review": kind("playbook-review", "playbook-review", "Playbook needs you", true, ["playbook", "approve"]),
  "notifications.whatsapp-down": kind("whatsapp-down", "whatsapp-down", "WhatsApp down", true, ["WhatsApp", "Outreach"]),
  "notifications.owner-outage": kind("owner-outage", "owner-outage", "App down", true, ["outage", "Project Assistant"]),
  "notifications.quiet-hours": setting<QuietHours>({
    id: "notifications.quiet-hours",
    kind: "composite",
    label: "Quiet hours",
    words: ["From", "To", "do not disturb", "night"],
    default: { enabled: false, start: "22:00", end: "07:00" },
    // One value: on, from, to, kept together and read together (both times HH:MM, never the same).
    parse: (raw) => {
      if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return undefined;
      const q = raw as Record<string, unknown>;
      if (typeof q.enabled !== "boolean" || typeof q.start !== "string" || typeof q.end !== "string" || !HHMM.test(q.start) || !HHMM.test(q.end) || q.start === q.end) return undefined;
      return { enabled: q.enabled, start: q.start, end: q.end };
    },
    store: "push",
    key: "quietHours",
    save: "staged",
    followers: [{ ...SENDS[0], note: "nothing in that period is sent, even later (server clock)" }],
  }),
  "notifications.enable-device": action({
    id: "notifications.enable-device",
    label: "Enable on This Device",
    words: ["subscribe", "this device"],
    store: "push-devices",
    effects: [{ context: "notifications", when: "at-once", note: "this browser is a device notifications reach", by: [...DEVICE_ROUTES, "server/overseer.ts", "server/push.ts"] }],
  }),
  "notifications.disable-device": action({
    id: "notifications.disable-device",
    label: "Turn Off on This Device",
    words: ["unsubscribe", "this device"],
    store: "push-devices",
    effects: [{ context: "notifications", when: "at-once", note: "this browser no longer gets them", by: [...DEVICE_ROUTES, "server/overseer.ts", "server/push.ts"] }],
  }),
  "notifications.remove-device": action({
    id: "notifications.remove-device",
    label: "Remove",
    words: ["device"],
    store: "push-devices",
    effects: [{ context: "notifications", when: "at-once", note: "that device no longer gets them", by: [...DEVICE_ROUTES, "server/overseer.ts", "server/push.ts"] }],
  }),
  "notifications.send-test": action({
    id: "notifications.send-test",
    label: "Send Test",
    words: ["test notification"],
    effects: [{ context: "notifications", when: "at-once", note: "one test to the registered devices, even with sending off", by: [...DEVICE_ROUTES, "server/push.ts"] }],
  }),
  "notifications.this-device": fact({ id: "notifications.this-device", label: "This device", words: ["on", "off"], source: "probe" }),
  "notifications.devices": fact({ id: "notifications.devices", label: "Devices", words: ["phones", "last delivery"], source: "push-devices" }),
});
