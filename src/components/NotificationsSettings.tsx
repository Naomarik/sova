import { onCleanup, onMount, For, Show, type JSX } from "solid-js";
import type { PushDevice } from "../../shared/protocol";
import type { ActionBinding, EditorProps, FormBinding } from "../../shared/settings-kit";
import { deletePushSubscription } from "../lib/api";
import { relativeTime, tildePath } from "../lib/format";
import { notificationsForm } from "../lib/notifications-draft";
import {
  asSentence,
  BLOCKED_TEXT,
  lastTryFailed,
  mountNotifications,
  quietHoursProblem,
  supportWarning,
  testSummary,
  thisDeviceWords,
  type NotificationsViewSource,
} from "../lib/notifications-screen";
import { QUIET_ENABLED, QUIET_END, QUIET_START } from "../lib/settings-forms/notifications";
import { PAGE } from "../lib/settings-pages/notifications";
import { currentSubscription, deviceIdOf, disableThisDevice, enableThisDevice, notificationPermission, pushSupport } from "../lib/push";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { copyText, home } from "../lib/ui-state";
import { PageView, type FormWords } from "./form/page";
import { GROUP_DRAWER } from "./form/group";
import { rowBusy, SwitchRow, TextRow } from "./form/rows";
import { ButtonRow } from "./form/button-row";
import { Chip, CopyButton } from "./ui";
import "./NotificationsSettings.css";

/** The words Notifications' form failures are said in (NOT-003, NOT-035). */
export const NOTIFICATIONS_WORDS: FormWords = {
  readFailed: "Couldn't load the notification settings.",
  saveFailed: "Couldn't save the notification settings.",
  saveUnchanged: "Your saved settings are unchanged.",
};

/** The page's row drawers (Kit item 68): its Events part is a group, imported here so its code lands in this screen's chunk. */
export const NOTIFICATIONS_ROW_DRAWERS = { group: GROUP_DRAWER };

/**
 * A declared action's button cluster: the kit's ButtonRow over the declared ActionBinding, its row marked with the
 * action's parity target (an action's own mark is on its button too; the wrapper holds the hint and the busy words).
 * A failed action carries its failure part (`notifications.enable-device#failed`) on the cluster, around the reason
 * ButtonRow draws.
 */
function ActionBlock(props: { action: ActionBinding; part: string; failedPart?: string; hint?: string; name?: string }) {
  return (
    <div class="notifications-action" data-item={props.failedPart && props.action.error() ? props.failedPart : props.part}>
      <ButtonRow action={props.action} hint={props.hint} name={props.name} />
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
          <div class="push-this-device notifications-this-device" data-item="notifications.this-device#block">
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
      <div data-item="notifications.devices#block">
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
                <ActionBlock action={source.remove(dev)} part="notifications.remove-device" name={`Remove ${dev.label}`} />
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
      </div>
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
  // EditorCopy's hint is the editor's own words (a string), beside the model list's `unchecked` banner object.
  const hint = () => {
    const words = p.copy?.hint;
    return typeof words === "string" ? words : undefined;
  };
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
      <Show when={hint()}>{(text) => <p class="field-hint">{text()}</p>}</Show>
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

/**
 * Settings → Notifications (§app.push/settings): phone notifications. Drawn by the Settings kit from its page
 * (src/lib/settings-pages/notifications.ts) over its one staged form (notifications-draft.ts) and its quiet-hours
 * editor, with the screen's own views for this device, the devices and Stored in. The live source (the actions, their
 * busy states, re-reads and Copy Path) is one DOM-free factory (src/lib/notifications-screen.ts
 * createNotificationsLive); the component hands it this browser's functions, and the tests and R1 states hand it
 * stand-ins. Read when the tab opens (the panel is mounted only while its tab is): a clean form starts from what's
 * saved, a form holding edits keeps them and rebases on the read; the views follow the same read.
 */
export function NotificationsSettings() {
  const live = mountNotifications(
    {
      form: notificationsForm,
      transport: pageTransport,
      cells: solidCells,
      support: pushSupport(),
      permission: () => notificationPermission(),
      thisDeviceId: async () => {
        const sub = await currentSubscription().catch(() => null);
        return sub ? deviceIdOf(sub.endpoint) : null;
      },
      enableDevice: () => enableThisDevice(),
      disableDevice: () => disableThisDevice(),
      deleteDevice: (dev: PushDevice) => deletePushSubscription({ id: dev.id }),
      copyText: (text, done) => copyText(text, done),
    },
    { onMount: (run) => onMount(() => void run()), onCleanup: (run) => onCleanup(run) },
  );
  const views = makeNotificationsViews(live.source);
  return (
    <div class="notifications-screen">
      <PageView page={PAGE} forms={[notificationsForm]} words={NOTIFICATIONS_WORDS} views={views} editors={NOTIFICATIONS_EDITORS} rowDrawers={NOTIFICATIONS_ROW_DRAWERS} />
    </div>
  );
}
