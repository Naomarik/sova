// Test-side module for the R1 render check (src/lib/settings-kit-r1-notifications.test.ts) and the screen's tests:
// re-exports Notifications' words, view factory and editors, and supplies the named states built on the screen's own
// live factory (createNotificationsLive) over stand-in deps and a fake transport. Never shipped in the app chunk.
import type { ActionBinding, FormBinding, Transport } from "../../shared/settings-kit";
import { NOTIFICATIONS_FORM, QUIET_START } from "../lib/settings-forms/notifications";
import { createNotificationsLive, type NotificationsViewSource } from "../lib/notifications-screen";
import { NOTIFICATIONS_SNAPSHOTS, type NotificationsSnapshot } from "../lib/notifications-states.test.helper";
import { plainCells } from "../lib/settings-kit/cells";
import { createForm } from "../lib/settings-kit/form";
import type { R1State, R1States } from "../lib/settings-kit/r1.test.helper";
import { NOTIFICATIONS_EDITORS, NOTIFICATIONS_WORDS, makeNotificationsViews } from "./NotificationsSettings";

export { NOTIFICATIONS_EDITORS, NOTIFICATIONS_WORDS, makeNotificationsViews };

/** A promise that never settles: a browser call the snapshot stands as still working. */
const held = (): Promise<never> => new Promise<never>(() => {});

/** The fake server a snapshot answers: GET /api/push with its info, POST /api/push/test with its result or refusal. */
function snapshotTransport(s: NotificationsSnapshot): Transport {
  return async (path, init) => {
    if (path === "/api/push" && !init?.method) return s.info ? Response.json(s.info) : Response.json({ error: "The server couldn't answer." }, { status: 500 });
    if (path === "/api/push/test" && init?.method === "POST") {
      if (s.busy === "send-test") return held();
      if (s.sendTestError) return Response.json({ error: s.sendTestError }, { status: 409 });
      if (s.testResult) return Response.json(s.testResult);
      return Response.json({ results: [] });
    }
    return new Response("no route", { status: 404 });
  };
}

/** The screen's live factory over a snapshot's stand-in deps and fake server. */
function snapshotLive(s: NotificationsSnapshot, transport: Transport) {
  return createNotificationsLive({
    form: createForm(NOTIFICATIONS_FORM, transport, plainCells),
    transport,
    cells: plainCells,
    support: s.support ?? "ok",
    permission: () => s.permission ?? "granted",
    thisDeviceId: async () => s.thisDeviceId ?? null,
    enableDevice: async () => {
      if (s.enableError) throw new Error(s.enableError);
      if (s.busy === "enable") return held();
    },
    disableDevice: async () => {
      if (s.disableError) throw new Error(s.disableError);
      if (s.busy === "disable") return held();
    },
    deleteDevice: async (d) => {
      if (s.busy === `remove:${d.id}`) return held();
    },
    copyText: async () => true,
  });
}

/**
 * The views' source for one snapshot, built by the screen's own live factory and put in the state the snapshot names
 * through its own actions (a held browser call makes an action busy; a refusal makes it fail).
 */
export async function snapshotSource(s: NotificationsSnapshot): Promise<NotificationsViewSource> {
  const transport = snapshotTransport(s);
  const live = snapshotLive(s, transport);
  await live.open();
  const press = async () => true;
  if (s.testResult) await live.source.sendTest.press(press);
  else if (s.busy === "enable") void live.source.enable.press(press);
  else if (s.busy === "disable") void live.source.disable.press(press);
  else if (s.busy === "send-test") void live.source.sendTest.press(press);
  else if (s.enableError) await live.source.enable.press(press);
  else if (s.disableError) await live.source.disable.press(press);
  else if (s.sendTestError) await live.source.sendTest.press(press);
  const source = live.source;
  live.dispose();
  return source;
}

function state(name: string, shows: readonly string[], edit?: (form: FormBinding<any>) => void): R1State {
  const snap = NOTIFICATIONS_SNAPSHOTS[name]!;
  return {
    shows,
    async enter({ forms }) {
      // Let a previous SSR render's deferred cleanup (PageView's endVisit clears every action's error, kit item 92) run
      // before this state builds its own actions, or a failed action's error would be cleared before this state draws.
      await new Promise((r) => setTimeout(r, 0));
      edit?.(forms[0]!);
      const source = await snapshotSource(snap);
      const actions: Record<string, ActionBinding> = {};
      if (snap.busy === "enable") actions["notifications.enable-device"] = source.enable;
      if (snap.busy === "disable") actions["notifications.disable-device"] = source.disable;
      if (snap.busy === "send-test") actions["notifications.send-test"] = source.sendTest;
      return { views: makeNotificationsViews(source), actions };
    },
  };
}

export const NOTIFICATIONS_STATES: R1States = {
  "notifications.enable-device#home-screen": state("support: home screen", ["notifications.enable-device#home-screen"]),
  "notifications.enable-device#insecure": state("support: insecure", ["notifications.enable-device#insecure"]),
  "notifications.enable-device#dev-server": state("support: dev server", ["notifications.enable-device#dev-server"]),
  "notifications.enable-device#unsupported": state("support: unsupported", ["notifications.enable-device#unsupported"]),
  "notifications.enable-device#blocked": state("blocked", ["notifications.enable-device#blocked"]),
  "notifications.this-device#off": state("device: off", [
    "notifications.this-device",
    "notifications.enable-device",
    "frame:notifications#empty",
    "notifications.send-test",
    "frame:notifications#stored-in",
  ]),
  "notifications.this-device#on": state("device: on", [
    "notifications.this-device",
    "notifications.disable-device",
    "notifications.devices",
    "notifications.remove-device",
    "notifications.send-test",
  ]),
  "notifications.enable-device#turning-on": state("device: turning on", ["notifications.enable-device"]),
  "notifications.disable-device#turning-off": state("device: turning off", ["notifications.disable-device"]),
  "notifications.enable-device#failed": state("device: enable failed", ["notifications.enable-device#failed", "notifications.enable-device"]),
  "notifications.devices#list": state("devices: list", [
    "notifications.devices",
    "notifications.devices#last-failed",
    "notifications.remove-device",
    "notifications.send-test",
    "frame:notifications#stored-in",
  ]),
  "notifications.send-test#no-contact": state("devices: no contact", ["notifications.send-test"]),
  "notifications.send-test#sending": state("devices: sending test", ["notifications.send-test"]),
  "notifications.send-test#result": state("devices: test result", ["notifications.send-test#result"]),
  "notifications.contact#problems": state("contact: invalid", ["notifications.contact#problems"], (form) => {
    form.field("notifications.contact").input("ops@example.com");
  }),
  "notifications.quiet-hours#problems": state("quiet hours: same time", ["notifications.quiet-hours", "notifications.quiet-hours#problems"], (form) => {
    (form as FormBinding<"notifications.quiet-hours">).part("notifications.quiet-hours", QUIET_START).input("07:00");
  }),
};

// The kit's own read / reading / read-failed / save-failed renders: a never-read source, so the views draw nothing yet.
const EMPTY_TRANSPORT: Transport = async () => {
  throw new TypeError("Failed to fetch");
};
const emptyLive = createNotificationsLive({
  form: createForm(NOTIFICATIONS_FORM, EMPTY_TRANSPORT, plainCells),
  transport: EMPTY_TRANSPORT,
  cells: plainCells,
  support: "ok",
  permission: () => "granted",
  thisDeviceId: async () => null,
  enableDevice: async () => {},
  disableDevice: async () => {},
  deleteDevice: async () => {},
  copyText: async () => true,
});
export const NOTIFICATIONS_VIEWS = makeNotificationsViews(emptyLive.source);
