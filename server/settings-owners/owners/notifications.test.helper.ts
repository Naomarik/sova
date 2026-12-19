// The owners' readers for this screen's settings.
import { baton, push } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "notifications.enabled": push((s) => s.enabled),
  "notifications.contact": push((s) => s.contact),
  "notifications.needs-input": push((s) => s.kinds["needs-input"]),
  "notifications.open-questions": push((s) => s.kinds["open-questions"]),
  "notifications.error": push((s) => s.kinds["error"]),
  "notifications.baton": push((s) => s.kinds["baton-needs-you"]),
  "notifications.worker-error": push((s) => s.kinds["worker-error"]),
  "notifications.playbook-review": push((s) => s.kinds["playbook-review"]),
  "notifications.whatsapp-down": push((s) => s.kinds["whatsapp-down"]),
  "notifications.owner-outage": push((s) => s.kinds["owner-outage"]),
  "notifications.quiet-hours": push((s) => s.quietHours, { samples: [{ enabled: true, start: "23:00", end: "06:30" }, { enabled: true, start: "07:00", end: "07:00" }, { enabled: false, start: "9:00", end: "10:00" }, { enabled: "yes", start: "01:00", end: "02:00" }] }),
};
