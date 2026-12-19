import type { ActionBinding } from "../../shared/settings-kit";
import type { PushDevice, PushInfo, PushTestResult } from "../../shared/protocol";
import type { PushSupport } from "./push";

/**
 * Settings → Notifications' screen-side pieces: what its views read (a live source over the form and this browser,
 * or a named state's snapshot), the pure words of the states the brief places (briefs/notifications.md), and the
 * quiet-hours validation the form and its editor share (shared/push-limits.ts's HHMM). DOM- and Solid-free.
 */

/** The quiet-hours composite, as shared/settings/notifications.ts declares it. */
export interface QuietHours {
  enabled: boolean;
  start: string;
  end: string;
}

/** The quiet hours as they are when nothing is saved. */
export const QUIET_HOURS_DEFAULT: QuietHours = { enabled: false, start: "22:00", end: "07:00" };

/**
 * Why the quiet-hours value can't be saved (NOT-034), in today's words (src/lib/push-draft.ts when the screen was
 * hand-drawn), or null: both times are HH:MM, and they can't be the same.
 */
export function quietHoursProblem(q: QuietHours | undefined | null): string | null {
  if (!q) return null;
  if (!HHMM.test(q.start) || !HHMM.test(q.end)) return "quiet hours need a start and an end time.";
  if (q.start === q.end) return "quiet hours can't start and end at the same time.";
  return null;
}

/** HH:MM, 24-hour, as shared/push-limits.ts checks it on the server. */
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Why this browser can't enable notifications (NOT-005…NOT-008), with its parity part, or null when it can. */
export function supportWarning(support: PushSupport): { part: "home-screen" | "insecure" | "dev-server" | "unsupported"; text: string } | null {
  switch (support) {
    case "ios-home-screen":
      return { part: "home-screen", text: "On iPhone and iPad, add Sova to your Home Screen first, then open it from there to turn this on." };
    case "insecure":
      return { part: "insecure", text: "This browser allows notifications only over https or on localhost." };
    case "no-worker":
      return { part: "dev-server", text: "Notifications need the built app. The development server runs no service worker." };
    case "unsupported":
      return { part: "unsupported", text: "This browser can't receive push notifications." };
    default:
      return null;
  }
}

/** Browser notifications blocked for Sova (NOT-009), in today's words. */
export const BLOCKED_TEXT = "Notifications are blocked for Sova in this browser's settings. Allow them there to turn this on.";

/** This browser's state, as the dot-and-word status says it (NOT-010). */
export function thisDeviceWords(on: boolean): { word: "On" | "Off"; line: string } {
  return on ? { word: "On", line: "On for this device." } : { word: "Off", line: "Not on for this device." };
}

/** A reason as one sentence (the server's messages end with or without a period). */
export const asSentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

/** Send Test's result line (NOT-019): how many devices were reached, then each failure by label and reason. */
export function testSummary(r: PushTestResult): string {
  const ok = r.results.filter((x) => x.ok).length;
  const failed = r.results.filter((x) => !x.ok);
  const head = `Sent to ${ok} of ${r.results.length} device${r.results.length === 1 ? "" : "s"}.`;
  return failed.length ? `${head} ${failed.map((f) => `${f.label}: ${asSentence(f.error ?? "failed")}`).join(" ")}` : head;
}

/** Whether the latest try failed after the last good delivery (NOT-016). */
export const lastTryFailed = (d: Pick<PushDevice, "lastError" | "lastErrorAt" | "lastOkAt">): boolean => !!d.lastError && (d.lastErrorAt ?? 0) >= (d.lastOkAt ?? 0);

/**
 * What Settings → Notifications' views read: the server's last PushInfo (devices, the settings file, the saved
 * contact), this browser's ability and permission, the device actions (declared actions over the page's transport)
 * and the path copy. A live source reads Solid signals; a named state for R1 reads a snapshot.
 */
export interface NotificationsViewSource {
  /** The last answer of GET /api/push, or null before the read (and after a failed one). */
  info(): PushInfo | null;
  support(): PushSupport;
  permission(): NotificationPermission | "unsupported";
  /** This browser's device id while it holds a subscription; null without one. */
  thisDeviceId(): string | null;
  /** The last Send Test answer, or null before one. */
  testResult(): PushTestResult | null;
  enable: ActionBinding;
  disable: ActionBinding;
  sendTest: ActionBinding;
  /** Remove for one row: that device alone. */
  remove(device: PushDevice): ActionBinding;
  copyPath(text: string): Promise<boolean>;
}

/** One named state's snapshot: what the live source's accessors answer, and any action failure or busy state. */
export interface NotificationsSnapshot {
  info?: PushInfo | null;
  support?: PushSupport;
  permission?: NotificationPermission | "unsupported";
  thisDeviceId?: string | null;
  testResult?: PushTestResult | null;
  /** The action running now: its id, or `remove:<device id>`. */
  busy?: string | null;
  enableError?: string | null;
  disableError?: string | null;
  sendTestError?: string | null;
  removeError?: { id: string; message: string } | null;
}
