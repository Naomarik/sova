import type { PushDevice, PushInfo, PushTestResult } from "../../shared/protocol";
import type { ActionBinding, FormBinding, SaveOutcome, Transport } from "../../shared/settings-kit";
import { NOTIFICATIONS } from "../../shared/settings/notifications";
import type { Cells } from "./settings-kit/cells";
import { createAction } from "./settings-kit/actions";
import { route, UNREACHABLE } from "./settings-kit/http";
import type { PushSupport } from "./push";

/**
 * Settings → Notifications' screen side: the quiet-hours validation and the words of its states (briefs/notifications.md),
 * the one live source factory the screen, its tests and the R1 named states all build (createNotificationsLive), and
 * the answers the screen's route gives the views. DOM- and Solid-free (the factory takes its cells and every outside
 * call — the form, the transport, the browser's push subscription, the toast — as arguments).
 */

/** The quiet-hours composite, as shared/settings/notifications.ts declares it. */
export interface QuietHours {
  enabled: boolean;
  start: string;
  end: string;
}

/** The quiet hours as they are when nothing is saved. */
export const QUIET_HOURS_DEFAULT: QuietHours = { enabled: false, start: "22:00", end: "07:00" };

/** HH:MM, 24-hour, as shared/push-limits.ts checks it on the server. */
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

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

/**
 * What an action's failure says: the server's own reason (or our own sentence), never a raw browser fetch error.
 * Kit item 3a's rule (src/lib/settings-kit/http.ts route): a fetch rejection is a TypeError in each browser's own
 * words ("Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed"), which says UNREACHABLE.
 */
export const failureMessage = (err: unknown): string => (!(err instanceof TypeError) && err instanceof Error && err.message ? err.message : UNREACHABLE);

/** What the Copy Path toast says. */
export const COPY_PATH_TOAST = "Copied the path.";

/**
 * A control that is off with no reason line of its own: ButtonRow disables a button whose `disabled()` is not null and
 * draws the reason only when it is a non-empty string. Send Test with no device is simply off (the empty-state line
 * describes it); this keeps "No device is subscribed yet." from being said twice.
 */
export const NO_WHY = "";

/** Send Test's result line (NOT-019): how many devices were reached, then each failure by label and reason. */
export function testSummary(r: PushTestResult): string {
  const ok = r.results.filter((x) => x.ok).length;
  const failed = r.results.filter((x) => !x.ok);
  const head = `Sent to ${ok} of ${r.results.length} device${r.results.length === 1 ? "" : "s"}.`;
  return failed.length ? `${head} ${failed.map((f) => `${f.label}: ${asSentence(f.error ?? "failed")}`).join(" ")}` : head;
}

/** Whether the latest try failed after the last good delivery (NOT-016). */
export const lastTryFailed = (d: Pick<PushDevice, "lastError" | "lastErrorAt" | "lastOkAt">): boolean => !!d.lastError && (d.lastErrorAt ?? 0) >= (d.lastOkAt ?? 0);

// ---- the screen's route answers ------------------------------------------------------------------------------------

/** Who hears each answer of the screen's GET /api/push (its form's read, a save's): the live sources follow it. */
const answered = new Set<(info: PushInfo) => void>();
/** Hear each answer of the screen's route: the devices, the stored contact and the file the views show. */
export function followNotificationsAnswers(f: (info: PushInfo) => void): () => void {
  answered.add(f);
  return () => answered.delete(f);
}
/** The last answer, for a save whose follow-up read fails. */
let lastInfo: PushInfo | null = null;
/** An answer of GET /api/push arrived: the live sources' views and the next save's fallback follow it. */
export function notePushInfo(info: PushInfo): void {
  lastInfo = info;
  for (const f of answered) f(info);
}
/** The last answer of GET /api/push, or null before one. */
export const lastPushInfo = (): PushInfo | null => lastInfo;

// ---- the live source (one factory for the screen, its tests and the R1 states) -------------------------------------

/**
 * What Settings → Notifications' views read: the server's last PushInfo (devices, the settings file, the saved
 * contact), this browser's ability and permission, the device actions (declared actions over the page's transport)
 * and the path copy.
 */
export interface NotificationsViewSource {
  /** The last answer of GET /api/push, or null before the read (and after a failed one, or a closed and reopened tab). */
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

/**
 * What the live screen needs from outside itself: its form (over the page's transport), the cells (Solid's signals in
 * the page, plain cells in tests), this browser's push ability and subscription, the browser's push actions, and the
 * toast Copy Path uses. Every outside call is injected, so the whole live wiring runs without a DOM.
 */
export interface NotificationsDeps {
  form: FormBinding<any>;
  transport: Transport;
  cells: Cells;
  /** pushSupport() of this browser, decided when the screen opens. */
  support: PushSupport;
  /** notificationPermission() of this browser, read now and again after each action. */
  permission(): NotificationPermission | "unsupported";
  /** This browser's device id while it holds a subscription, or null. */
  thisDeviceId(): Promise<string | null>;
  /** Enable on This Device: asks permission, subscribes and registers the device. */
  enableDevice(): Promise<unknown>;
  /** Turn Off on This Device: unsubscribes the browser and removes the device. */
  disableDevice(): Promise<unknown>;
  /** Remove another device by its id. */
  deleteDevice(device: PushDevice): Promise<unknown>;
  /** copyText(text, done) from the app's toasts. */
  copyText(text: string, done: string): Promise<boolean>;
}

/** The live screen's source and its two lifecycle calls (open when the tab mounts, dispose when it unmounts). */
export interface NotificationsLive {
  source: NotificationsViewSource;
  /** Read the settings and this browser's push state: what the tab does when it opens. */
  open(): Promise<void>;
  /** Hear no more route answers (the tab closed). */
  dispose(): void;
}

/** How the screen's tab comes and goes: Solid's onMount and onCleanup in the component, plain stand-ins in tests. */
export interface NotificationsLifecycle {
  /** Register what starts the visit when its tab mounts (opens this visit's fresh factory). */
  onMount(run: () => Promise<void>): void;
  /** Register what runs when the tab is left or Settings closes (disposes this visit's factory). */
  onCleanup(run: () => void): void;
}

/**
 * The screen's assembly seam: one fresh live factory per visit, opened when its tab mounts and disposed when the tab
 * is left or Settings closes. The component hands this Solid's onMount/onCleanup and this browser's deps; the screen's
 * tests drive this same helper, so reusing one factory across visits or skipping the dispose turns them red.
 */
export function mountNotifications(deps: NotificationsDeps, lifecycle: NotificationsLifecycle): NotificationsLive {
  const live = createNotificationsLive(deps);
  lifecycle.onMount(() => live.open());
  lifecycle.onCleanup(() => live.dispose());
  return live;
}

type DeviceActionId = "notifications.enable-device" | "notifications.disable-device" | "notifications.remove-device" | "notifications.send-test";

/**
 * The live Notifications screen in one DOM-free factory: the same actions, busy states, re-reads after an action,
 * result line and Copy Path the component shows, over injected outside calls. The component calls it with this
 * browser's functions; the tests and the R1 named states call it with stand-ins.
 */
export function createNotificationsLive(deps: NotificationsDeps): NotificationsLive {
  const { cells, form } = deps;
  const info = cells.cell<PushInfo | null>(null);
  const permission = cells.cell<NotificationPermission | "unsupported">(deps.permission());
  const thisId = cells.cell<string | null>(null);
  const testResult = cells.cell<PushTestResult | null>(null);
  const busy = cells.cell<string | null>(null);
  const stop = followNotificationsAnswers((next) => info.set(next));

  const readThisDevice = async (): Promise<void> => {
    const id = await deps.thisDeviceId().catch(() => null);
    thisId.set(id);
  };
  const refresh = async (): Promise<void> => {
    permission.set(deps.permission());
    await readThisDevice();
    await form.load();
  };

  const busyWhy = (self: string): string | null =>
    !form.loaded() ? "Not read yet." : busy.get() !== null && busy.get() !== self ? "Another action is running." : null;

  const act = (
    id: DeviceActionId,
    self: string,
    words: string | undefined,
    run: (t: Transport) => Promise<void>,
    extra?: () => string | null,
  ): ActionBinding =>
    createAction(
      NOTIFICATIONS[id],
      async (t): Promise<SaveOutcome> => {
        busy.set(self);
        try {
          await run(t);
          return { status: "saved", notes: [] };
        } catch (err) {
          return { status: "failed", message: failureMessage(err), partial: false };
        } finally {
          try {
            await refresh();
          } finally {
            busy.set(null);
          }
        }
      },
      deps.transport,
      cells,
      {
        ...(words ? { busy: words } : {}),
        disabled: () => busyWhy(self) ?? extra?.() ?? null,
      },
    );

  const enable = act("notifications.enable-device", "enable", "Turning On…", async () => {
    await deps.enableDevice();
  });
  const disable = act("notifications.disable-device", "disable", "Turning Off…", async () => {
    await deps.disableDevice();
  });
  const removes = new Map<string, ActionBinding>();
  const remove = (dev: PushDevice): ActionBinding => {
    const known = removes.get(dev.id);
    if (known) return known;
    const self = `remove:${dev.id}`;
    const binding = act("notifications.remove-device", self, undefined, async () => {
      // This browser's own device: drop its subscription too, so nothing re-adds it.
      if (dev.id === thisId.get()) await deps.disableDevice();
      else await deps.deleteDevice(dev);
    });
    removes.set(dev.id, binding);
    return binding;
  };
  const sendTest = act(
    "notifications.send-test",
    "send-test",
    "Sending…",
    async (t) => {
      testResult.set(null);
      const a = await route<PushTestResult>(t, "/api/push/test", { method: "POST", body: {} });
      if (!a.ok) throw new Error(a.message);
      testResult.set(a.body);
    },
    // No device: the button is simply off, described by the empty-state line ("No devices yet."), with no line of its own.
    () => ((info.get()?.devices.length ?? 0) === 0 ? NO_WHY : null),
  );

  const source: NotificationsViewSource = {
    // Nothing shows until the form has read: a closed and reopened tab draws no stale devices or settings.
    info: () => (form.loaded() ? info.get() : null),
    support: () => deps.support,
    permission: () => permission.get(),
    thisDeviceId: () => thisId.get(),
    testResult: () => testResult.get(),
    enable,
    disable,
    sendTest,
    remove,
    copyPath: (text) => deps.copyText(text, COPY_PATH_TOAST),
  };

  return {
    source,
    open: refresh,
    dispose: stop,
  };
}
