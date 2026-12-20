// Run: pnpm test -- src/lib/settings-kit-notifications.test.ts
// Settings → Notifications on the Settings kit: its one staged form over GET/PUT /api/push (the screen's own form
// spec), the quiet-hours G3 editor over the composite's field bindings, the screen's views over named snapshots, the
// live screen's one DOM-free source factory (createNotificationsLive: open, actions, re-reads, Send Test, Copy Path,
// network failures), the footer join, and the banner words. Every parity item's mark is checked by the generated R1
// render test (src/lib/settings-kit-r1-notifications.test.ts); saving each declared setting against the real app is
// the generated R2 suite (src/lib/settings-r2-notifications.test.ts).
// Time (R6): 0.2-0.4 s fresh with the kit's SSR cache warm; the first run in a fresh checkout compiles the
// component's TSX graph for Solid's SSR build (measured 1.0 s cold, cached under .cache/settings-kit-ssr by content).
import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import type { PushInfo, PushSettings, PushTestResult } from "../../shared/protocol";
import type { FormBinding, Transport } from "../../shared/settings-kit";
import { NOTIFICATIONS_SNAPSHOTS, PHONE, LAPTOP, pushInfoFixture } from "./notifications-states.test.helper";
import {
  COPY_PATH_TOAST,
  createNotificationsLive,
  failureMessage,
  mountNotifications,
  NO_WHY,
  notePushInfo,
  quietHoursProblem,
  type NotificationsViewSource,
} from "./notifications-screen";
import { NOTIFICATIONS_FORM, QUIET_ENABLED, QUIET_END, QUIET_START } from "./settings-forms/notifications";
import { PAGE } from "./settings-pages/notifications";
import { compileSsr, loadR1Screen } from "./settings-kit/r1.test.helper";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { route, UNREACHABLE } from "./settings-kit/http";
import { setHome } from "./ui-state";
import "./settings-kit/all-declarations.test.helper";

const { renderToString } = await import("solid-js/web");
const componentUrl = new URL("../components/NotificationsSettings.r1.test.helper.tsx", import.meta.url);
const loaded = await loadR1Screen("notifications", {
  component: componentUrl,
  words: "NOTIFICATIONS_WORDS",
  views: "NOTIFICATIONS_VIEWS",
  editors: "NOTIFICATIONS_EDITORS",
  rowDrawers: "NOTIFICATIONS_ROW_DRAWERS",
});
const { PageView, words: NOTIFICATIONS_WORDS, views: DEFAULT_VIEWS, editors: NOTIFICATIONS_EDITORS, rowDrawers: NOTIFICATIONS_ROW_DRAWERS } = loaded;
type ScreenModule = {
  makeNotificationsViews(source: NotificationsViewSource): Readonly<Record<string, () => unknown>>;
  snapshotSource(snapshot: import("./notifications-states.test.helper").NotificationsSnapshot): Promise<NotificationsViewSource>;
};
const screen = (await import(pathToFileURL(compileSsr(componentUrl.pathname)).href)) as ScreenModule;

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const textOf = (out: string) =>
  out
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

/** A fake server for GET /api/push and PUT/POST /api/push/*, holding one PushInfo. */
function fakePush() {
  const s = {
    info: pushInfoFixture({ devices: [PHONE] }) as PushInfo,
    puts: [] as PushSettings[],
    getFails: false,
    putFails: null as { status: number; error: string } | null,
    testResult: { results: [{ id: PHONE.id, label: PHONE.label, ok: true }] },
  };
  const t: Transport = async (path, req) => {
    if (path === "/api/push" && !req?.method) {
      if (s.getFails) return Response.json({ error: "The Sova server isn't reachable." }, { status: 500 });
      return Response.json(s.info);
    }
    if (path === "/api/push/settings" && req?.method === "PUT") {
      const body = JSON.parse(String(req.body)) as PushSettings;
      if (s.putFails) return Response.json({ error: s.putFails.error }, { status: s.putFails.status });
      s.puts.push(body);
      s.info = { ...s.info, settings: body };
      return Response.json({ settings: body, defaults: s.info.defaults, file: s.info.file });
    }
    if (path === "/api/push/test" && req?.method === "POST") return Response.json(s.testResult);
    return new Response("no route", { status: 404 });
  };
  return { s, t };
}

async function loadedForm(init?: (s: ReturnType<typeof fakePush>["s"]) => void) {
  const fake = fakePush();
  init?.(fake.s);
  const form = createForm(NOTIFICATIONS_FORM, fake.t, plainCells);
  await form.load();
  return { ...fake, form };
}

const render = (form: FormBinding<any>, source?: NotificationsViewSource) =>
  html(() =>
    PageView({
      page: PAGE,
      forms: [form],
      words: NOTIFICATIONS_WORDS,
      views: source ? screen.makeNotificationsViews(source) : DEFAULT_VIEWS,
      editors: NOTIFICATIONS_EDITORS,
      rowDrawers: NOTIFICATIONS_ROW_DRAWERS,
    }),
  );

/** A live factory over a fake server, recording every outside call it makes. */
function liveOver(init: { info?: PushInfo; permission?: NotificationPermission | "unsupported"; thisDeviceId?: string | null; calls?: string[] } = {}) {
  const calls = init.calls ?? [];
  let info = init.info ?? pushInfoFixture({ devices: [PHONE] });
  const transport: Transport = async (path, req) => {
    calls.push(`${(req?.method ?? "GET").toUpperCase()} ${path}`);
    if (path === "/api/push" && !req?.method) return Response.json(info);
    return new Response("no route", { status: 404 });
  };
  const form = createForm(NOTIFICATIONS_FORM, transport, plainCells);
  const live = createNotificationsLive({
    form,
    transport,
    cells: plainCells,
    support: "ok",
    permission: () => init.permission ?? "granted",
    thisDeviceId: async () => (init.thisDeviceId === undefined ? PHONE.id : init.thisDeviceId),
    enableDevice: async () => void calls.push("enable"),
    disableDevice: async () => void calls.push("disable"),
    deleteDevice: async (d) => void calls.push(`delete:${d.id}`),
    copyText: async (text, done) => (calls.push(`copy:${text} -> ${done}`), true),
  });
  const reads = () => calls.filter((c) => c === "GET /api/push").length;
  return { live, form, calls, reads, setInfo: (next: PushInfo) => (info = next) };
}

test("one staged form: reads the 11 settings from GET /api/push and saves the whole settings file in one PUT", async () => {
  const { s, form } = await loadedForm();
  assert.deepEqual(
    NOTIFICATIONS_FORM.settings.map((id) => form.field(id).value()),
    [true, "mailto:proof@example.invalid", true, true, true, true, false, true, true, true, { enabled: false, start: "22:00", end: "07:00" }],
  );
  form.field("notifications.enabled").pick(false);
  form.field("notifications.contact").input("  mailto:someone@example.com ");
  form.field("notifications.needs-input").pick(false);
  form.field("notifications.worker-error").pick(true);
  form.part("notifications.quiet-hours", QUIET_ENABLED).pick(true);
  form.part("notifications.quiet-hours", QUIET_START).input("21:30");
  form.part("notifications.quiet-hours", QUIET_END).input("06:15");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.equal(s.puts.length, 1);
  assert.deepEqual(s.puts[0], {
    version: 1,
    enabled: false,
    contact: "mailto:someone@example.com",
    kinds: { "needs-input": false, "open-questions": true, error: true, "baton-needs-you": true, "worker-error": true, "playbook-review": true, "whatsapp-down": true, "owner-outage": true },
    quietHours: { enabled: true, start: "21:30", end: "06:15" },
  });
  assert.equal(form.field("notifications.contact").saved(), "mailto:someone@example.com");
  assert.ok(!form.dirty());
});

test("quiet hours: both times required as HH:MM and never the same; Save waits in the form's words and writes nothing", async () => {
  assert.equal(quietHoursProblem({ enabled: false, start: "22:00", end: "07:00" }), null);
  assert.equal(quietHoursProblem({ enabled: true, start: "07:00", end: "07:00" }), "quiet hours can't start and end at the same time.");
  assert.equal(quietHoursProblem({ enabled: true, start: "", end: "07:00" }), "quiet hours need a start and an end time.");
  assert.equal(quietHoursProblem({ enabled: true, start: "25:00", end: "07:00" }), "quiet hours need a start and an end time.");
  assert.equal(quietHoursProblem({ enabled: true, start: "9", end: "07:00" }), "quiet hours need a start and an end time.");
  assert.equal(quietHoursProblem({ enabled: true, start: "22:00", end: "7:6x" }), "quiet hours need a start and an end time.");

  const { s, form } = await loadedForm();
  const start = form.part("notifications.quiet-hours", QUIET_START);
  start.input("07:00");
  assert.equal(form.field("notifications.quiet-hours").problem(), null, "the composite's own field leaves validation to the form's check");
  assert.equal(form.problem(), "Notifications: quiet hours can't start and end at the same time.");
  assert.deepEqual(await form.save(), { status: "skipped", why: "invalid" });
  assert.equal(s.puts.length, 0);
  start.input("");
  assert.equal(form.problem(), "Notifications: quiet hours need a start and an end time.");
  start.input("21:30");
  assert.equal(form.problem(), null);
  form.part("notifications.quiet-hours", QUIET_END).input("06:15");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.puts[0]!.quietHours, { enabled: false, start: "21:30", end: "06:15" });
});

test("an incoming update keeps the person's edits per field and kind, and follows saved values for the rest (NOT-037)", async () => {
  const { s, form } = await loadedForm();
  form.field("notifications.needs-input").pick(false);
  form.field("notifications.contact").input("mailto:mine@example.invalid");
  s.info = {
    ...s.info,
    settings: {
      ...s.info.settings,
      enabled: false,
      contact: "mailto:other@example.invalid",
      kinds: { ...s.info.settings.kinds, "needs-input": true, error: false },
      quietHours: { enabled: true, start: "23:00", end: "06:00" },
    },
  };
  await form.load();
  assert.equal(form.field("notifications.needs-input").value(), false, "the edited kind keeps its edit");
  assert.equal(form.field("notifications.contact").text(), "mailto:mine@example.invalid", "the typed box keeps what was typed");
  assert.equal(form.field("notifications.error").value(), false, "a kind nobody touched follows the file");
  assert.equal(form.field("notifications.enabled").value(), false, "the switch nobody touched follows the file");
  assert.deepEqual(form.field("notifications.quiet-hours").value(), { enabled: true, start: "23:00", end: "06:00" });
});

test("the quiet-hours editor draws the switch, From and To over the composite's field; off while Quiet hours is off, one problems line", async () => {
  const { form } = await loadedForm();
  const off = render(form);
  assert.match(off, /data-item="notifications\.quiet-hours"/);
  assert.match(off, /Quiet hours/);
  assert.match(off, /From/);
  assert.match(off, /To/);
  assert.match(off, /value="22:00"/);
  assert.match(off, /value="07:00"/);
  assert.match(off, /<fieldset class="push-quiet notifications-quiet-times" disabled/);
  assert.doesNotMatch(off, /data-item="notifications\.quiet-hours#problems"/);

  form.part("notifications.quiet-hours", QUIET_ENABLED).pick(true);
  form.part("notifications.quiet-hours", QUIET_START).input("07:00");
  const bad = render(form);
  assert.match(bad, /data-item="notifications\.quiet-hours#problems"/);
  assert.match(textOf(bad), /quiet hours can't start and end at the same time\./);
  assert.doesNotMatch(bad, /<fieldset class="push-quiet notifications-quiet-times" disabled/);
  assert.equal(form.problem(), "Notifications: quiet hours can't start and end at the same time.");
});

test("the views draw this browser's states, the support and permission blockers, and the device list with its result", async () => {
  const { form } = await loadedForm();
  const view = async (name: string) => textOf(render(form, await screen.snapshotSource(NOTIFICATIONS_SNAPSHOTS[name]!)));

  const off = await view("device: off");
  assert.match(off, /Off Not on for this device\./);
  assert.match(off, /Enable on This Device/);
  assert.match(off, /No devices yet\./);
  assert.match(off, /Send Test/);
  assert.doesNotMatch(off, /No device is subscribed yet\./, "no reason line of its own under Send Test with no device");

  const on = await view("device: on");
  assert.match(on, /On On for this device\./);
  assert.match(on, /Turn Off on This Device/);
  assert.match(on, /Pixel 9 · Chrome · this device/);
  assert.match(on, /Last delivered/);

  assert.match(await view("support: home screen"), /On iPhone and iPad, add Sova to your Home Screen first/);
  assert.doesNotMatch(await view("support: home screen"), /Enable on This Device/);
  assert.match(await view("support: insecure"), /This browser allows notifications only over https or on localhost\./);
  assert.match(await view("support: dev server"), /Notifications need the built app\. The development server runs no service worker\./);
  assert.match(await view("support: unsupported"), /This browser can't receive push notifications\./);
  assert.match(await view("blocked"), /Notifications are blocked for Sova in this browser's settings\. Allow them there to turn this on\./);

  const list = await view("devices: list");
  assert.match(list, /MacBook Air · Safari/);
  assert.match(list, /Last try failed: Gone: the push service answered 410/);
  assert.equal((list.match(/\bRemove\b/g) ?? []).length, 2);
  assert.match(await view("devices: no contact"), /Save a contact address first\./);
  assert.match(await view("devices: test result"), /Sent to 1 of 2 devices\. MacBook Air · Safari: Gone\./);
  assert.match(await view("device: enable failed"), /Notifications weren't allowed\. Nothing was turned on\./);
  assert.match(await view("device: turning on"), /Turning On…/);
  assert.match(await view("device: turning off"), /Turning Off…/);
  assert.match(await view("devices: sending test"), /Sending…/);
});

test("the live factory: open reads the form and browser, and closed its views show no stale data", async () => {
  const { live, form, calls, reads } = liveOver();
  try {
    assert.equal(live.source.info(), null, "views draw nothing before the form has read");
    assert.equal(live.source.thisDeviceId(), null, "and no device is known yet");
    await live.open();
    assert.equal(reads(), 1, "open reads the form");
    assert.equal(live.source.info()?.devices[0]?.id, PHONE.id, "the read's answer reaches the views");
    assert.equal(live.source.thisDeviceId(), PHONE.id, "open reads this browser's subscription");
    form.reset(); // the Settings dialog closed
    assert.equal(live.source.info(), null, "a closed tab draws no stale devices or settings before its next read");
    await live.open();
    assert.equal(live.source.info()?.devices[0]?.id, PHONE.id, "opening again reads afresh");
    assert.ok(calls.filter((c) => c === "GET /api/push").length === 2);
  } finally {
    live.dispose();
  }
});

test("a new visit starts clean: Send Test's result, an action failure and its busy state reset when the screen is left or Settings closes", async () => {
  let info = pushInfoFixture({ devices: [PHONE] });
  const transport: Transport = async (path, init) => {
    if (path === "/api/push" && !init?.method) return Response.json(info);
    if (path === "/api/push/test" && init?.method === "POST") return Response.json({ results: [{ id: PHONE.id, label: PHONE.label, ok: true }] });
    return new Response("no route", { status: 404 });
  };
  const form = createForm(NOTIFICATIONS_FORM, transport, plainCells);
  const deps = (enableDevice: () => Promise<unknown>) => ({
    form,
    transport,
    cells: plainCells,
    support: "ok" as const,
    permission: () => "granted" as const,
    thisDeviceId: async () => PHONE.id,
    enableDevice,
    disableDevice: async () => {},
    deleteDevice: async () => {},
    copyText: async () => true,
  });

  const first = createNotificationsLive(deps(async () => {
    throw new Error("Notifications weren't allowed. Nothing was turned on.");
  }));
  await first.open();
  await first.source.sendTest.press(async () => true);
  await first.source.enable.press(async () => true);
  assert.ok(first.source.testResult(), "the first visit has a Send Test result");
  assert.equal(first.source.enable.error()?.message, "Notifications weren't allowed. Nothing was turned on.");

  // Switching tabs or closing the dialog unmounts the screen: it stops hearing answers and its temporary state is gone.
  first.dispose();
  info = pushInfoFixture({ devices: [LAPTOP] });
  notePushInfo(info);
  assert.equal(first.source.info()?.devices[0]?.id, PHONE.id, "a disposed screen no longer hears route answers");

  // Coming back to the tab (the form survives the switch) starts a fresh live source whose views show nothing stale.
  const second = createNotificationsLive(deps(async () => {}));
  try {
    assert.equal(second.source.info(), null, "before its own read a new visit draws nothing");
    assert.equal(second.source.testResult(), null, "no stale Send Test result");
    assert.equal(second.source.enable.error(), null, "no stale action failure");
    assert.equal(second.source.sendTest.error(), null);
    await second.open();
    assert.equal(second.source.info()?.devices[0]?.id, LAPTOP.id, "the new visit reads the devices afresh");
    assert.equal(second.source.testResult(), null);
    const out = render(form, second.source);
    assert.doesNotMatch(out, /data-item="notifications\.send-test#result"/, "the result line is gone on the new visit");
    assert.doesNotMatch(textOf(out), /Notifications weren't allowed/, "the action failure is gone on the new visit");
    assert.equal(second.source.enable.error(), null);
    assert.equal(second.source.sendTest.disabled(), null, "nothing is left busy");

    // Closing Settings resets the form (the next visit reads afresh): no stale devices, result or failure either.
    form.reset();
    second.dispose();
    assert.equal(second.source.info(), null, "a closed Settings shows no stale devices or settings");
    const third = createNotificationsLive(deps(async () => {}));
    try {
      assert.equal(third.source.info(), null);
      await third.open();
      assert.equal(third.source.info()?.devices[0]?.id, LAPTOP.id);
      assert.equal(third.source.testResult(), null);
      assert.equal(third.source.enable.error(), null);
    } finally {
      third.dispose();
    }
  } finally {
    second.dispose();
  }
});

test("a failed Remove says why on that device's row after the list is read again; another device's row says nothing", async () => {
  const info = pushInfoFixture({ devices: [PHONE, LAPTOP] });
  let reads = 0;
  const transport: Transport = async (path, init) => {
    if (path === "/api/push" && !init?.method) {
      reads++;
      return Response.json(info);
    }
    return new Response("no route", { status: 404 });
  };
  const form = createForm(NOTIFICATIONS_FORM, transport, plainCells);
  const live = createNotificationsLive({
    form,
    transport,
    cells: plainCells,
    support: "ok",
    permission: () => "granted",
    thisDeviceId: async () => PHONE.id,
    enableDevice: async () => {},
    disableDevice: async () => {},
    deleteDevice: async (d) => {
      if (d.id === LAPTOP.id) throw new Error("The disk is full.");
    },
    copyText: async () => true,
  });
  try {
    await live.open();
    const pressed = live.source.remove(LAPTOP);
    await pressed.press(async () => true);
    assert.equal(pressed.error()?.message, "The disk is full.");
    assert.equal(reads, 2, "the action re-read the list");
    // The row is drawn again from the re-read's fresh device objects: its Remove must be the same action.
    const again = live.source.remove({ ...LAPTOP });
    assert.equal(again, pressed, "the factory keeps one Remove action per device id");
    assert.equal(again.error()?.message, "The disk is full.", "after the re-read the row still says why Remove failed");
    assert.equal(live.source.remove({ ...PHONE }).error(), null, "another device's row says nothing");
    const out = render(form, live.source);
    const rows = out.split(/<li class="push-device">/).slice(1).map((r) => r.split("</li>")[0]!);
    const laptopRow = rows.find((r) => r.includes("MacBook Air · Safari")) ?? "";
    const phoneRow = rows.find((r) => r.includes("Pixel 9 · Chrome")) ?? "";
    assert.match(laptopRow, /The disk is full\./);
    assert.doesNotMatch(phoneRow, /The disk is full\./);
  } finally {
    live.dispose();
  }
});

test("the mount helper the component calls opens one fresh factory per visit and disposes it on leave or close", async () => {
  let info = pushInfoFixture({ devices: [PHONE] });
  const transport: Transport = async (path, init) => {
    if (path === "/api/push" && !init?.method) return Response.json(info);
    if (path === "/api/push/test" && init?.method === "POST") return Response.json({ results: [{ id: PHONE.id, label: PHONE.label, ok: true }] });
    return new Response("no route", { status: 404 });
  };
  const form = createForm(NOTIFICATIONS_FORM, transport, plainCells);
  const deps = {
    form,
    transport,
    cells: plainCells,
    support: "ok" as const,
    permission: () => "granted" as const,
    thisDeviceId: async () => PHONE.id,
    enableDevice: async () => {},
    disableDevice: async () => {},
    deleteDevice: async () => {},
    copyText: async () => true,
  };

  // Visit 1: one mount registers exactly one open and one dispose; temporary state can appear on that factory.
  const firstOpens: (() => Promise<void>)[] = [];
  const firstCloses: (() => void)[] = [];
  const first = mountNotifications(deps, { onMount: (run) => firstOpens.push(run), onCleanup: (run) => firstCloses.push(run) });
  assert.equal(firstOpens.length, 1, "mount registers the screen's open");
  assert.equal(firstCloses.length, 1, "mount registers the screen's dispose");
  await firstOpens[0]!();
  assert.equal(first.source.info()?.devices[0]?.id, PHONE.id);
  await first.source.sendTest.press(async () => true);
  assert.ok(first.source.testResult(), "the first visit has temporary state");
  // Leaving the tab (or closing Settings) runs the registered dispose: this visit hears no more answers.
  firstCloses[0]!();
  info = pushInfoFixture({ devices: [LAPTOP] });
  notePushInfo(info);
  assert.equal(first.source.info()?.devices[0]?.id, PHONE.id, "a disposed visit hears no route answers");

  // Visit 2 is a new mount: a fresh factory with nothing stale before its read and none of visit 1's temporary state.
  const secondOpens: (() => Promise<void>)[] = [];
  const secondCloses: (() => void)[] = [];
  const second = mountNotifications(deps, { onMount: (run) => secondOpens.push(run), onCleanup: (run) => secondCloses.push(run) });
  assert.notEqual(second.source, first.source, "two visits get two fresh factories");
  assert.equal(second.source.info(), null, "a new visit draws nothing before its own read");
  assert.equal(second.source.testResult(), null, "a new visit carries none of the first visit's temporary state");
  await secondOpens[0]!();
  assert.equal(second.source.info()?.devices[0]?.id, LAPTOP.id, "the new visit reads afresh");
  assert.equal(second.source.testResult(), null);
  secondCloses[0]!();

  // Closing Settings resets the shared form; the next visit still gets a fresh factory and reads afresh.
  form.reset();
  const thirdOpens: (() => Promise<void>)[] = [];
  const thirdCloses: (() => void)[] = [];
  const third = mountNotifications(deps, { onMount: (run) => thirdOpens.push(run), onCleanup: (run) => thirdCloses.push(run) });
  assert.equal(third.source.info(), null);
  await thirdOpens[0]!();
  assert.equal(third.source.info()?.devices[0]?.id, LAPTOP.id);
  assert.equal(third.source.testResult(), null);
  thirdCloses[0]!();
});

test("each Remove button's accessible name names its device while its visible label stays Remove", async () => {
  const { form } = await loadedForm();
  const out = render(form, await screen.snapshotSource(NOTIFICATIONS_SNAPSHOTS["devices: list"]!));
  const removes = [...out.matchAll(/<div\b[^>]*data-item="notifications\.remove-device"[^>]*>[\s\S]*?(<button\b[^>]*>)([^<]*)<\/button>/g)].map((m) => ({
    html: m[1]!,
    visible: m[2]!,
    aria: /aria-label="([^"]*)"/.exec(m[1]!)?.[1] ?? null,
  }));
  assert.equal(removes.length, 2, "one Remove button per device");
  assert.deepEqual(removes.map((r) => r.visible), ["Remove", "Remove"], "the visible label stays Remove");
  assert.deepEqual(removes.map((r) => r.aria), ["Remove Pixel 9 · Chrome", "Remove MacBook Air · Safari"], "each Remove's accessible name includes its device");
});

test("Enable and Turn Off run their own browser call; Remove drops this browser's subscription or deletes another; each re-reads the form", async () => {
  const { live, calls, reads } = liveOver({ info: pushInfoFixture({ devices: [PHONE, LAPTOP] }) });
  try {
    await live.open();
    let before = reads();
    await live.source.enable.press(async () => true);
    assert.ok(calls.includes("enable") && !calls.includes("disable"), "Enable runs Enable on This Device");
    assert.equal(reads(), before + 1, "a read again after Enable");
    before = reads();
    await live.source.disable.press(async () => true);
    assert.equal(calls.filter((c) => c === "disable").length, 1, "Turn Off runs Turn Off on This Device");
    assert.equal(reads(), before + 1, "a read again after Turn Off");
    before = reads();
    await live.source.remove(PHONE).press(async () => true);
    assert.equal(calls.filter((c) => c === `delete:${PHONE.id}`).length, 0, "this device's own row does not delete by id alone");
    assert.equal(calls.filter((c) => c === "disable").length, 2, "…it drops this browser's subscription too");
    assert.equal(reads(), before + 1, "a read again after Remove");
    before = reads();
    await live.source.remove(LAPTOP).press(async () => true);
    assert.ok(calls.includes(`delete:${LAPTOP.id}`), "another device is deleted by id");
    assert.equal(calls.filter((c) => c === "disable").length, 2, "another device leaves this browser alone");
    assert.equal(reads(), before + 1, "a read again after Remove");
  } finally {
    live.dispose();
  }
});

test("while one action runs the other buttons are held", async () => {
  let release!: () => void;
  const holding = new Promise<void>((resolve) => (release = resolve));
  const calls: string[] = [];
  const info = pushInfoFixture({ devices: [PHONE, LAPTOP] });
  const transport: Transport = async (path, init) => (path === "/api/push" && !init?.method ? Response.json(info) : new Response("no route", { status: 404 }));
  const form = createForm(NOTIFICATIONS_FORM, transport, plainCells);
  const live = createNotificationsLive({
    form,
    transport,
    cells: plainCells,
    support: "ok",
    permission: () => "granted",
    thisDeviceId: async () => PHONE.id,
    enableDevice: () => holding,
    disableDevice: async () => {},
    deleteDevice: async () => {},
    copyText: async () => true,
  });
  try {
    await live.open();
    const running = live.source.enable.press(async () => true);
    assert.equal(live.source.sendTest.disabled(), "Another action is running.", "Send Test waits while Enable runs");
    assert.equal(live.source.disable.disabled(), "Another action is running.");
    assert.equal(live.source.remove(LAPTOP).disabled(), "Another action is running.");
    assert.ok(calls.length === 0);
    release();
    await running;
    assert.equal(live.source.sendTest.disabled(), null);
  } finally {
    live.dispose();
  }
});

test("Send Test posts to /api/push/test, keeps the server's refusal, and shows its result line", async () => {
  const calls: string[] = [];
  let reply: { status: number; body: unknown } = { status: 409, body: { error: "Save a contact address first. Push services refuse requests without one." } };
  const info = pushInfoFixture({ devices: [PHONE] });
  const transport: Transport = async (path, init) => {
    calls.push(`${(init?.method ?? "GET").toUpperCase()} ${path}`);
    if (path === "/api/push" && !init?.method) return Response.json(info);
    if (path === "/api/push/test" && init?.method === "POST") return Response.json(reply.body, { status: reply.status });
    return new Response("no route", { status: 404 });
  };
  const form = createForm(NOTIFICATIONS_FORM, transport, plainCells);
  const live = createNotificationsLive({
    form,
    transport,
    cells: plainCells,
    support: "ok",
    permission: () => "granted",
    thisDeviceId: async () => PHONE.id,
    enableDevice: async () => {},
    disableDevice: async () => {},
    deleteDevice: async () => {},
    copyText: async () => true,
  });
  try {
    await live.open();
    await live.source.sendTest.press(async () => true);
    assert.equal(live.source.sendTest.error()?.message, "Save a contact address first. Push services refuse requests without one.", "the server's refusal is shown in its own words");
    assert.ok(calls.includes("POST /api/push/test"), "Send Test posts to /api/push/test");
    assert.equal(live.source.testResult(), null);
    const result: PushTestResult = { results: [{ id: PHONE.id, label: PHONE.label, ok: true }] };
    reply = { status: 200, body: result };
    await live.source.sendTest.press(async () => true);
    assert.equal(live.source.sendTest.error(), null);
    assert.deepEqual(live.source.testResult(), result, "the result line's answer is kept");
  } finally {
    live.dispose();
  }
});

test("Copy Path copies the path shown and toasts 'Copied the path.'", async () => {
  const { live, calls } = liveOver();
  try {
    await live.source.copyPath("~/.pi/agent/sova/push.json");
    assert.equal(COPY_PATH_TOAST, "Copied the path.");
    assert.deepEqual(calls.filter((c) => c.startsWith("copy:")), ["copy:~/.pi/agent/sova/push.json -> Copied the path."]);
  } finally {
    live.dispose();
  }
});

test("with no device Send Test is off with no reason line of its own; the empty state describes it", async () => {
  const { live, form } = liveOver({ info: pushInfoFixture({ devices: [] }), thisDeviceId: null });
  try {
    await live.open();
    assert.equal(live.source.sendTest.disabled(), NO_WHY, "the button is off with no reason of its own");
    const out = render(form, live.source);
    assert.match(textOf(out), /No devices yet\./);
    assert.doesNotMatch(textOf(out), /No device is subscribed yet\./, "the empty-state line is the only place that says it");
    const button = /<div\b[^>]*data-item="notifications\.send-test"[^>]*>[\s\S]*?(<button\b[^>]*>)/.exec(out)?.[1] ?? "";
    assert.match(button, /\sdisabled(?:=""|\s|>|\/)/, "Send Test is off");
  } finally {
    live.dispose();
  }
});

test("an edit joins the footer: gatedForms and dirtyForms hold Notifications, the footer names it, and Save Changes writes it", async () => {
  const original = globalThis.fetch;
  const { notificationsForm } = await import("./notifications-draft");
  const draft = await import("./settings-draft");
  try {
    const base = pushInfoFixture({ devices: [PHONE] });
    let stored: PushSettings | null = null;
    const puts: PushSettings[] = [];
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "PUT") {
        assert.equal(u, "/api/push/settings");
        const body = JSON.parse(String(init.body)) as PushSettings;
        puts.push(body);
        stored = body;
        return Response.json({ settings: body, defaults: base.defaults, file: base.file });
      }
      assert.equal(u, "/api/push");
      return Response.json({ ...base, settings: stored ?? base.settings });
    }) as typeof fetch;
    notificationsForm.reset();
    await notificationsForm.load();
    assert.ok(
      draft.gatedForms().some((f) => f.label === "Notifications" && f.tab === "notifications" && f.kit === true),
      "Notifications joins the footer: Save Changes, the unsaved dot and the close question read gatedForms/dirtyForms",
    );
    assert.ok(!draft.dirtyForms().some((f) => f.label === "Notifications"));
    notificationsForm.field("notifications.enabled").pick(false);
    assert.deepEqual(draft.dirtyForms().map((f) => f.label), ["Notifications"], "an edit joins the footer's unsaved list");
    assert.equal(draft.footerStatus({ saving: false, dirty: draft.dirtyForms(), problem: null, failed: [], lastSaved: [] }), "Unsaved: Notifications");
    const saved = await draft.saveAllDrafts();
    assert.deepEqual(saved.saved.map((f) => f.label), ["Notifications"], "Save Changes writes Notifications through its own form");
    assert.equal(puts.length, 1);
    assert.equal(puts[0]!.enabled, false);
    assert.equal(draft.footerStatus({ saving: false, dirty: draft.dirtyForms(), problem: null, failed: [], lastSaved: saved.saved }), "Saved Notifications.");
  } finally {
    globalThis.fetch = original;
    notificationsForm.reset();
  }
});

test("no path shows a raw browser error: a fetch rejection says Sova's UNREACHABLE sentence, and the server's reason is kept", async () => {
  // Device actions (Enable / Turn Off / Remove): a fetch rejection is a TypeError in each browser's own words; the
  // server's answer (a 409, a 5xx body) or our own sentence is kept.
  const { ApiError } = await import("./api");
  assert.equal(failureMessage(new TypeError("Failed to fetch")), UNREACHABLE);
  assert.equal(failureMessage(new TypeError("NetworkError when attempting to fetch resource.")), UNREACHABLE);
  assert.equal(failureMessage(new TypeError("Load failed")), UNREACHABLE);
  const serverReason = "Save a contact address first. Push services refuse requests without one.";
  assert.equal(failureMessage(new ApiError(serverReason, 409)), serverReason, "the server's own refusal is kept");
  assert.equal(failureMessage(new Error("Notifications weren't allowed. Nothing was turned on.")), "Notifications weren't allowed. Nothing was turned on.");

  // A device action over the live factory: a rejected browser fetch says UNREACHABLE, never the browser's words.
  const info = pushInfoFixture({ devices: [PHONE] });
  const t: Transport = async (path, init) => (path === "/api/push" && !init?.method ? Response.json(info) : new Response("no route", { status: 404 }));
  const form = createForm(NOTIFICATIONS_FORM, t, plainCells);
  const live = createNotificationsLive({
    form,
    transport: t,
    cells: plainCells,
    support: "ok",
    permission: () => "granted",
    thisDeviceId: async () => PHONE.id,
    enableDevice: async () => {
      throw new TypeError("Failed to fetch");
    },
    disableDevice: async () => {},
    deleteDevice: async () => {},
    copyText: async () => true,
  });
  try {
    await live.open();
    await live.source.enable.press(async () => true);
    assert.equal(live.source.enable.error()?.message, UNREACHABLE);
    assert.doesNotMatch(live.source.enable.error()?.message ?? "", /Failed to fetch/);
  } finally {
    live.dispose();
  }

  // Read and save over a transport whose fetch rejects (browser fetch): the read banner says the screen's own words only
  // (item 118), the save banner says UNREACHABLE, and neither shows the browser's words.
  const rejecting: Transport = async () => {
    throw new TypeError("Failed to fetch");
  };
  const failedRead = createForm(NOTIFICATIONS_FORM, rejecting, plainCells);
  await failedRead.load();
  assert.equal(failedRead.loadError(), UNREACHABLE);
  const readOut = render(failedRead);
  assert.match(textOf(readOut), /Couldn't load the notification settings\. Nothing was changed\./);
  assert.doesNotMatch(readOut, /Failed to fetch|The Sova server isn't reachable\./);

  const base = fakePush();
  const rejectingPut: Transport = async (path, init) => {
    if (init?.method === "PUT") throw new TypeError("Failed to fetch");
    return base.t(path, init);
  };
  const failedSave = createForm(NOTIFICATIONS_FORM, rejectingPut, plainCells);
  await failedSave.load();
  failedSave.field("notifications.enabled").pick(false);
  assert.equal((await failedSave.save()).status, "failed");
  assert.deepEqual(failedSave.error(), { message: UNREACHABLE, partial: false });
  const saveOut = render(failedSave);
  assert.match(textOf(saveOut), /Couldn't save the notification settings\. The Sova server isn't reachable\. Your saved settings are unchanged\./);
  assert.doesNotMatch(saveOut, /Failed to fetch/);

  // Send Test uses the kit's route: a rejected fetch says UNREACHABLE, an answered refusal keeps the server's reason.
  assert.deepEqual(await route(rejecting, "/api/push/test", { method: "POST", body: {} }), { ok: false, outcome: "failed", message: UNREACHABLE });
  const refusing: Transport = async () => Response.json({ error: serverReason }, { status: 409 });
  assert.deepEqual(await route(refusing, "/api/push/test", { method: "POST", body: {} }), { ok: false, outcome: "refused", message: serverReason, status: 409 });
});

test("Stored in shows the file shortened to home with Copy Path, and the banners say the screen's words", async () => {
  setHome("/home/proof");
  try {
    const { s, form } = await loadedForm();
    const views = screen.makeNotificationsViews(await screen.snapshotSource(NOTIFICATIONS_SNAPSHOTS["devices: list"]!));
    const out = html(() => PageView({ page: PAGE, forms: [form], words: NOTIFICATIONS_WORDS, views, editors: NOTIFICATIONS_EDITORS, rowDrawers: NOTIFICATIONS_ROW_DRAWERS }));
    assert.match(out, /data-item="frame:notifications#stored-in"/);
    assert.match(textOf(out), /Stored in ~\/\.pi\/agent\/sova\/push\.json\s*\./);
    assert.match(out, />Copy Path<\/button>/);

    // A failed read: the screen's title, its own unchanged words and Try Again, never the server's text (item 118).
    const bad = fakePush();
    bad.s.getFails = true;
    const failed = createForm(NOTIFICATIONS_FORM, bad.t, plainCells);
    await failed.load();
    const readFailed = html(() => PageView({ page: PAGE, forms: [failed], words: NOTIFICATIONS_WORDS, views: DEFAULT_VIEWS, editors: NOTIFICATIONS_EDITORS, rowDrawers: NOTIFICATIONS_ROW_DRAWERS }));
    assert.match(textOf(readFailed), /Couldn't load the notification settings\. Nothing was changed\./);
    assert.doesNotMatch(readFailed, /The Sova server isn't reachable\./);
    assert.match(readFailed, />Try Again<\/button>/);
    assert.equal((readFailed.match(/data-item="frame:notifications#load-error"/g) ?? []).length, 1, "one read-failed banner");
    assert.doesNotMatch(readFailed, /data-item="notifications\.this-device"/, "no device or settings rows draw before the read");

    // A failed save: the screen's save words, with the saved settings unchanged.
    s.putFails = { status: 500, error: "The disk is full" };
    form.field("notifications.enabled").pick(false);
    assert.equal((await form.save()).status, "failed");
    const saveFailed = render(form);
    assert.match(textOf(saveFailed), /Couldn't save the notification settings\. The disk is full\. Your saved settings are unchanged\./);
  } finally {
    setHome(null);
  }
});
