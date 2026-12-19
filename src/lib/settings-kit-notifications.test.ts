// Run: pnpm test -- src/lib/settings-kit-notifications.test.ts
// Settings → Notifications on the Settings kit: its one staged form over GET/PUT /api/push (the screen's own form
// spec), the quiet-hours G3 editor over the composite's field bindings, the screen's views (this device, devices,
// stored in) over named snapshots, and the banner words. Every parity item's mark is checked by the generated R1
// render test (src/lib/settings-kit-r1-notifications.test.ts); saving each declared setting against the real app is
// the generated R2 suite (src/lib/settings-r2-notifications.test.ts).
// Time (R6): 0.2-0.4 s fresh with the kit's SSR cache warm; the first run in a fresh checkout compiles the
// component's TSX graph for Solid's SSR build (measured 1.0 s cold, cached under .cache/settings-kit-ssr by content).
import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import type { PushInfo, PushSettings } from "../../shared/protocol";
import type { FormBinding, Transport } from "../../shared/settings-kit";
import { NOTIFICATIONS_SNAPSHOTS, PHONE, pushInfoFixture } from "./notifications-states";
import { quietHoursProblem, type NotificationsViewSource } from "./notifications-screen";
import { NOTIFICATIONS_FORM, QUIET_ENABLED, QUIET_END, QUIET_START } from "./settings-forms/notifications";
import { PAGE } from "./settings-pages/notifications";
import { compileSsr, loadR1Screen } from "./settings-kit/r1.test.helper";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { setHome } from "./ui-state";
import "./settings-kit/all-declarations.test.helper";

const { renderToString } = await import("solid-js/web");
const componentUrl = new URL("../components/NotificationsSettings.tsx", import.meta.url);
const loaded = await loadR1Screen("notifications", {
  component: componentUrl,
  words: "NOTIFICATIONS_WORDS",
  views: "NOTIFICATIONS_VIEWS",
  editors: "NOTIFICATIONS_EDITORS",
});
const { PageView, words: NOTIFICATIONS_WORDS, views: DEFAULT_VIEWS, editors: NOTIFICATIONS_EDITORS } = loaded;
type ScreenModule = {
  makeNotificationsViews(source: NotificationsViewSource): Readonly<Record<string, () => unknown>>;
  snapshotSource(snapshot: import("./notifications-screen").NotificationsSnapshot): NotificationsViewSource;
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
    }),
  );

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
  const view = (name: string) => textOf(render(form, screen.snapshotSource(NOTIFICATIONS_SNAPSHOTS[name]!)));

  const off = view("device: off");
  assert.match(off, /Off Not on for this device\./);
  assert.match(off, /Enable on This Device/);
  assert.match(off, /No devices yet\./);
  assert.match(off, /Send Test/);

  const on = view("device: on");
  assert.match(on, /On On for this device\./);
  assert.match(on, /Turn Off on This Device/);
  assert.match(on, /Pixel 9 · Chrome · this device/);
  assert.match(on, /Last delivered/);

  assert.match(view("support: home screen"), /On iPhone and iPad, add Sova to your Home Screen first/);
  assert.doesNotMatch(view("support: home screen"), /Enable on This Device/);
  assert.match(view("support: insecure"), /This browser allows notifications only over https or on localhost\./);
  assert.match(view("support: dev server"), /Notifications need the built app\. The development server runs no service worker\./);
  assert.match(view("support: unsupported"), /This browser can't receive push notifications\./);
  assert.match(view("blocked"), /Notifications are blocked for Sova in this browser's settings\. Allow them there to turn this on\./);

  const list = view("devices: list");
  assert.match(list, /MacBook Air · Safari/);
  assert.match(list, /Last try failed: Gone: the push service answered 410/);
  assert.equal((list.match(/\bRemove\b/g) ?? []).length, 2);
  assert.match(view("devices: no contact"), /Save a contact address first\./);
  assert.match(view("devices: test result"), /Sent to 1 of 2 devices\. MacBook Air · Safari: Gone\./);
  assert.match(view("device: enable failed"), /Notifications weren't allowed\. Nothing was turned on\./);
  assert.match(view("device: turning on"), /Turning On…/);
  assert.match(view("device: turning off"), /Turning Off…/);
  assert.match(view("devices: sending test"), /Sending…/);
});

test("Stored in shows the file shortened to home with Copy Path, and the banners say the screen's words", async () => {
  setHome("/home/proof");
  try {
    const { s, form } = await loadedForm();
    const views = screen.makeNotificationsViews(screen.snapshotSource(NOTIFICATIONS_SNAPSHOTS["devices: list"]!));
    const out = html(() => PageView({ page: PAGE, forms: [form], words: NOTIFICATIONS_WORDS, views, editors: NOTIFICATIONS_EDITORS }));
    assert.match(out, /data-item="frame:notifications#stored-in"/);
    assert.match(textOf(out), /Stored in ~\/\.pi\/agent\/sova\/push\.json\s*\./);
    assert.match(out, />Copy Path<\/button>/);

    // A failed read: the screen's title, the server's reason and Try Again.
    const bad = fakePush();
    bad.s.getFails = true;
    const failed = createForm(NOTIFICATIONS_FORM, bad.t, plainCells);
    await failed.load();
    const readFailed = html(() => PageView({ page: PAGE, forms: [failed], words: NOTIFICATIONS_WORDS, views: DEFAULT_VIEWS, editors: NOTIFICATIONS_EDITORS }));
    assert.match(textOf(readFailed), /Couldn't load the notification settings\. The Sova server isn't reachable\. Nothing was changed\./);
    assert.match(readFailed, />Try Again<\/button>/);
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
