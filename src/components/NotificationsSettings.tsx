import { createSignal, For, onMount, Show, type JSX } from "solid-js";
import type { PushDevice, PushTestResult } from "../../shared/protocol";
import type { ActionBinding, EditorProps, FormBinding, SaveOutcome, Transport } from "../../shared/settings-kit";
import { NOTIFICATIONS } from "../../shared/settings/notifications";
import { deletePushSubscription } from "../lib/api";
import { relativeTime, tildePath } from "../lib/format";
import { notificationsForm, pushInfo } from "../lib/notifications-draft";
import {
  asSentence,
  BLOCKED_TEXT,
  lastTryFailed,
  quietHoursProblem,
  supportWarning,
  testSummary,
  thisDeviceWords,
  type NotificationsSnapshot,
  type NotificationsViewSource,
} from "../lib/notifications-screen";
import { createAction } from "../lib/settings-kit/actions";
import { plainCells } from "../lib/settings-kit/cells";
import { route } from "../lib/settings-kit/http";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { QUIET_ENABLED, QUIET_END, QUIET_START } from "../lib/settings-forms/notifications";
import { PAGE } from "../lib/settings-pages/notifications";
import { currentSubscription, deviceIdOf, disableThisDevice, enableThisDevice, notificationPermission, pushSupport } from "../lib/push";
import { copyText, home } from "../lib/ui-state";
import { PageView, type FormWords } from "./form/page";
import { ButtonRow, rowBusy, SwitchRow, TextRow } from "./form/rows";
import { Chip, CopyButton } from "./ui";
import "./NotificationsSettings.css";

/** The words Notifications' form failures are said in (NOT-003, NOT-035). */
export const NOTIFICATIONS_WORDS: FormWords = {
  readFailed: "Couldn't load the notification settings.",
  saveFailed: "Couldn't save the notification settings.",
  saveUnchanged: "Your saved settings are unchanged.",
};

/**
 * A declared action's button cluster: the kit's ButtonRow over the declared ActionBinding, its row marked with the
 * action's parity target (an action's own mark is on its button too; the wrapper holds the hint and the busy words).
 * A failed action carries its failure part (`notifications.enable-device#failed`) on the cluster, around the reason
 * ButtonRow draws.
 */
function ActionBlock(props: { action: ActionBinding; part: string; failedPart?: string; hint?: string }) {
  return (
    <div class="notifications-action" data-item={props.failedPart && props.action.error() ? props.failedPart : props.part}>
      <ButtonRow action={props.action} hint={props.hint} />
    </div>
  );
}

/** This device: this browser's standing, the support or permission blocker, and Enable / Turn Off (NOT-005…NOT-013). */
function ThisDevice(props: { source: NotificationsViewSource }) {
  const source = props.source;
  const info = () => source.info();
  const warning = () => supportWarning(source.support());
  const on = () => {
    const id = source.thisDeviceId();
    return !!id && !!info()?.devices.some((d) => d.id === id);
  };
  const words = () => thisDeviceWords(on());
  return (
    <Show when={info()}>
      <Show when={warning()}>
        {(w) => (
          <p class="field-hint notifications-device-warning" data-item={`notifications.enable-device#${w().part}`}>
            {w().text}
          </p>
        )}
      </Show>
      <Show when={source.support() === "ok"}>
        <Show
          when={source.permission() !== "denied"}
          fallback={
            <p class="field-hint notifications-device-warning" data-item="notifications.enable-device#blocked">
              {BLOCKED_TEXT}
            </p>
          }
        >
          <div class="push-this-device notifications-this-device">
            <p class="push-status" data-item="notifications.this-device">
              <Chip tone={on() ? "success" : undefined}>{words().word}</Chip>
              <span>{words().line}</span>
            </p>
            <Show
              when={on()}
              fallback={<ActionBlock action={source.enable} part="notifications.enable-device" failedPart="notifications.enable-device#failed" />}
            >
              <ActionBlock action={source.disable} part="notifications.disable-device" failedPart="notifications.enable-device#failed" />
            </Show>
          </div>
        </Show>
      </Show>
    </Show>
  );
}

/** Devices: the registered devices with Remove, then Send Test and its result (NOT-014…NOT-019). */
function Devices(props: { source: NotificationsViewSource }) {
  const source = props.source;
  const info = () => source.info();
  const devices = () => info()?.devices ?? [];
  const hasContact = () => !!info()?.settings.contact;
  const result = () => source.testResult();
  return (
    <Show when={info()}>
      <Show when={devices().length > 0} fallback={<p class="field-hint" data-item="frame:notifications#empty">No devices yet.</p>}>
        <ul class="push-devices notifications-devices" data-item="notifications.devices">
          <For each={devices()}>
            {(dev) => (
              <li class="push-device">
                <div class="push-device-text">
                  <span class="push-device-name">
                    {dev.label}
                    <Show when={dev.id === source.thisDeviceId()}>
                      <span class="field-hint"> · this device</span>
                    </Show>
                  </span>
                  <span class="push-device-fact">
                    Added {relativeTime(dev.createdAt)}.{" "}
                    <Show when={lastTryFailed(dev)} fallback={<Show when={dev.lastOkAt}>{(t) => <>Last delivered {relativeTime(t())}.</>}</Show>}>
                      <span class="push-device-error" data-item="notifications.devices#last-failed">
                        Last try failed: {dev.lastError}
                      </span>
                    </Show>
                  </span>
                </div>
                <ActionBlock action={source.remove(dev)} part="notifications.remove-device" />
              </li>
            )}
          </For>
        </ul>
      </Show>
      <div class="settings-delegate-actions notifications-send-test">
        <ActionBlock action={source.sendTest} part="notifications.send-test" hint={!hasContact() ? "Save a contact address first." : undefined} />
      </div>
      <Show when={result()}>
        {(r) => (
          <p class="field-hint" role="status" data-item="notifications.send-test#result">
            {testSummary(r())}
          </p>
        )}
      </Show>
    </Show>
  );
}

/** Stored in: the settings file the server reads, shortened to home, with Copy Path (NOT-036). */
function StoredIn(props: { source: NotificationsViewSource }) {
  const info = () => props.source.info();
  const shown = () => (info() ? tildePath(info()!.file, home()) : "");
  return (
    <Show when={info()}>
      <div class="settings-delegate-file notifications-stored-in" data-item="frame:notifications#stored-in">
        <span>
          Stored in <code>{shown()}</code>.
        </span>
        <CopyButton label="Copy Path" text={() => shown()} onCopy={(t) => props.source.copyPath(t)} />
      </div>
    </Show>
  );
}

/**
 * Quiet hours (NOT-031…NOT-034): the composite's one G3 editor over its field bindings — the Quiet hours switch and
 * the From and To boxes are kit rows over the parts of `notifications.quiet-hours` (their own marks are the kit's
 * part marks); the editor's root carries the single `notifications.quiet-hours` mark its brief places, and its one
 * validation line `notifications.quiet-hours#problems`. From and To are off while Quiet hours is off (a native
 * disabled fieldset around the kit rows). The validation is the same `quietHoursProblem` the form's check runs, so
 * Save waits in the same words.
 */
function QuietHoursEditor(p: EditorProps<"notifications.quiet-hours">) {
  const field = p.fields["notifications.quiet-hours"];
  const form = field.form as FormBinding<"notifications.quiet-hours">;
  const enabled = form.part("notifications.quiet-hours", QUIET_ENABLED);
  const start = form.part("notifications.quiet-hours", QUIET_START);
  const end = form.part("notifications.quiet-hours", QUIET_END);
  const problem = () => quietHoursProblem(field.value());
  return (
    <div class="field stack-2 notifications-quiet" data-item="notifications.quiet-hours" aria-busy={rowBusy(field)}>
      <SwitchRow field={enabled} />
      <fieldset class="push-quiet notifications-quiet-times" disabled={field.value()?.enabled !== true}>
        <TextRow field={start} copy={{ placeholder: "22:00" }} />
        <TextRow field={end} copy={{ placeholder: "07:00" }} />
      </fieldset>
      <Show when={problem()}>
        {(text) => (
          <span class="field-error notifications-quiet-problem" role="alert" data-item="notifications.quiet-hours#problems">
            {asSentence(text())}
          </span>
        )}
      </Show>
      <Show when={p.copy?.hint}>{(hint) => <p class="field-hint">{hint()}</p>}</Show>
    </div>
  );
}

/** Settings → Notifications' quiet-hours editor, by its page's editor name. */
export const NOTIFICATIONS_EDITORS = { "quiet-hours": QuietHoursEditor };

/** The screen's own parts that save nothing, by the page's view names. */
export function makeNotificationsViews(source: NotificationsViewSource): Readonly<Record<string, () => JSX.Element>> {
  return {
    "this-device": () => <ThisDevice source={source} />,
    devices: () => <Devices source={source} />,
    "stored-in": () => <StoredIn source={source} />,
  };
}

const NO_TRANSPORT: Transport = async () => {
  throw new Error("notifications snapshot: no transport");
};

/** One snapshot action: busy (through createAction, so its busy words draw), failed, or ready. */
function snapshotAction(
  id: "notifications.enable-device" | "notifications.disable-device" | "notifications.remove-device" | "notifications.send-test",
  error: string | null | undefined,
  disabled: () => string | null,
  busy: boolean,
  busyWords: string,
): ActionBinding {
  if (busy) {
    const a = createAction(NOTIFICATIONS[id], () => new Promise<SaveOutcome>(() => {}), NO_TRANSPORT, plainCells, { busy: busyWords, disabled });
    void a.press(async () => true);
    return a;
  }
  return {
    decl: NOTIFICATIONS[id],
    press: async () => ({ status: "saved", notes: [] }),
    running: () => false,
    error: () => (error ? { message: error, partial: false } : null),
    disabled,
  };
}

/** A static source for a named state (rule R1's per-state render, and the screen's own render tests). */
export function snapshotSource(s: NotificationsSnapshot): NotificationsViewSource {
  const info = () => s.info ?? null;
  const busy = s.busy ?? null;
  const other = (self: string): string | null => (busy !== null && busy !== self ? "Another action is running." : null);
  const enable = snapshotAction("notifications.enable-device", s.enableError, () => other("enable"), busy === "enable", "Turning On…");
  const disable = snapshotAction("notifications.disable-device", s.disableError, () => other("disable"), busy === "disable", "Turning Off…");
  const sendTest = snapshotAction(
    "notifications.send-test",
    s.sendTestError,
    () => other("send-test") ?? ((info()?.devices.length ?? 0) === 0 ? "No device is subscribed yet." : null),
    busy === "send-test",
    "Sending…",
  );
  const remove = (dev: PushDevice): ActionBinding => {
    const self = `remove:${dev.id}`;
    return snapshotAction(
      "notifications.remove-device",
      s.removeError?.id === dev.id ? s.removeError.message : null,
      () => other(self),
      busy === self,
      "Removing…",
    );
  };
  return {
    info,
    support: () => s.support ?? "ok",
    permission: () => s.permission ?? "granted",
    thisDeviceId: () => s.thisDeviceId ?? null,
    testResult: () => s.testResult ?? null,
    enable,
    disable,
    sendTest,
    remove,
    copyPath: async () => true,
  };
}

/** Views for the R1 generator's read/reading/read-failed renders: no standing yet, so the views draw nothing yet. */
export const NOTIFICATIONS_VIEWS = makeNotificationsViews(snapshotSource({}));

/**
 * Settings → Notifications (§app.push/settings): phone notifications. Drawn by the Settings kit from its page
 * (src/lib/settings-pages/notifications.ts) over its one staged form (notifications-draft.ts) and its quiet-hours
 * editor, with the screen's own views for this device, the devices and Stored in. Read when the tab opens (the panel
 * is mounted only while its tab is): a clean form starts from what's saved, a form holding edits keeps them and
 * rebases on the read; the views follow the same read.
 */
export function NotificationsSettings() {
  const form = notificationsForm;
  const support = pushSupport();
  const [permission, setPermission] = createSignal<NotificationPermission | "unsupported">(notificationPermission());
  const [thisId, setThisId] = createSignal<string | null>(null);
  const [testResult, setTestResult] = createSignal<PushTestResult | null>(null);
  const [busy, setBusy] = createSignal<string | null>(null);

  const readThisDevice = async () => {
    const sub = await currentSubscription().catch(() => null);
    setThisId(sub ? await deviceIdOf(sub.endpoint) : null);
  };
  const refresh = async () => {
    setPermission(notificationPermission());
    await readThisDevice();
    await form.load();
  };
  onMount(() => {
    void readThisDevice();
    void form.load();
  });

  const busyWhy = (self: string): string | null => (!form.loaded() ? "Not read yet." : busy() !== null && busy() !== self ? "Another action is running." : null);

  const act = (
    id: "notifications.enable-device" | "notifications.disable-device" | "notifications.remove-device" | "notifications.send-test",
    self: string,
    words: string | undefined,
    run: (t: Transport) => Promise<void>,
    extra?: () => string | null,
  ): ActionBinding =>
    createAction(
      NOTIFICATIONS[id],
      async (t): Promise<SaveOutcome> => {
        setBusy(self);
        try {
          await run(t);
          return { status: "saved", notes: [] };
        } catch (err) {
          return { status: "failed", message: err instanceof Error && err.message ? err.message : String(err), partial: false };
        } finally {
          await refresh();
          setBusy(null);
        }
      },
      pageTransport,
      solidCells,
      { ...(words ? { busy: words } : {}), disabled: () => busyWhy(self) ?? extra?.() ?? null },
    );

  const enable = act("notifications.enable-device", "enable", "Turning On…", async () => {
    await enableThisDevice();
  });
  const disable = act("notifications.disable-device", "disable", "Turning Off…", async () => {
    await disableThisDevice();
  });
  const remove = (dev: PushDevice): ActionBinding =>
    act("notifications.remove-device", `remove:${dev.id}`, undefined, async () => {
      // This browser's own device: drop its subscription too, so nothing re-adds it.
      if (dev.id === thisId()) await disableThisDevice();
      else await deletePushSubscription({ id: dev.id });
    });
  const sendTest = act(
    "notifications.send-test",
    "send-test",
    "Sending…",
    async (t) => {
      setTestResult(null);
      const a = await route<PushTestResult>(t, "/api/push/test", { method: "POST", body: {} });
      if (!a.ok) throw new Error(a.message);
      setTestResult(a.body);
    },
    () => ((pushInfo()?.devices.length ?? 0) === 0 ? "No device is subscribed yet." : null),
  );

  const source: NotificationsViewSource = {
    info: () => (form.loaded() ? pushInfo() : null),
    support: () => support,
    permission: () => permission(),
    thisDeviceId: () => thisId(),
    testResult: () => testResult(),
    enable,
    disable,
    sendTest,
    remove,
    copyPath: (text) => copyText(text, "Copied the path."),
  };
  const views = makeNotificationsViews(source);

  return (
    <div class="notifications-screen">
      <PageView page={PAGE} forms={[form]} words={NOTIFICATIONS_WORDS} views={views} editors={NOTIFICATIONS_EDITORS} />
    </div>
  );
}

export type { NotificationsSnapshot, NotificationsViewSource } from "../lib/notifications-screen";
export { NOTIFICATIONS_STATES } from "./NotificationsSettings.states";
