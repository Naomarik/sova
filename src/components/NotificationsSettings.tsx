import { onCleanup, onMount, For, Show, type JSX } from "solid-js";
import type { PushDevice } from "../../shared/protocol";
import type { ActionBinding, EditorProps, FormBinding, RowBinding } from "../../shared/settings-kit";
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
import { TextField } from "./form";
import { boxProps, rowBusy, SwitchRow, type LinesCopy } from "./form/rows";
import { ButtonRow } from "./form/button-row";
import { StatusPanel } from "./form/status-panel";
import { StoredIn } from "./form/stored-in";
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
 * This device: one status panel, its state or the support or permission blocker, and Enable / Turn Off
 * (NOT-005…NOT-013). A failed action's reason opens under the state's line, inside `notifications.enable-device#failed`.
 */
function ThisDevice(props: { source: NotificationsViewSource }) {
  const source = props.source;
  const info = () => source.info();
  const on = () => {
    const id = source.thisDeviceId();
    return !!id && !!info()?.devices.some((d) => d.id === id);
  };
  const blocker = (): { part: string; text: string } | null =>
    supportWarning(source.support()) ?? (source.permission() === "denied" ? { part: "blocked", text: BLOCKED_TEXT } : null);
  const Act = (p: { action: ActionBinding; look?: "primary" }) => (
    <div data-item={p.action.error() ? "notifications.enable-device#failed" : p.action.decl.id}>
      <ButtonRow action={p.action} look={p.look} />
    </div>
  );
  return (
    <Show when={info()}>
      <Show
        when={blocker()}
        fallback={
          <div data-item="notifications.this-device#block">
            <StatusPanel
              icon="bell"
              tone={on() ? "success" : "quiet"}
              title={thisDeviceWords(on()).word}
              meta={thisDeviceWords(on()).line}
              mark="notifications.this-device"
              live
              actions={
                <Show when={on()} fallback={<Act action={source.enable} look="primary" />}>
                  <Act action={source.disable} />
                </Show>
              }
            />
          </div>
        }
      >
        {(b) => <StatusPanel icon="info" title={b().text} mark={`notifications.enable-device#${b().part}`} />}
      </Show>
    </Show>
  );
}

/** Devices: one list, a short row each with Remove, then Send Test and its result (NOT-014…NOT-019). */
function Devices(props: { source: NotificationsViewSource }) {
  const source = props.source;
  const info = () => source.info();
  const devices = () => info()?.devices ?? [];
  const hasContact = () => !!info()?.settings.contact;
  const Device = (p: { dev: PushDevice }) => {
    const remove = source.remove(p.dev);
    return (
      <li class="form-row form-row-short">
        <div class="form-row-text">
          <span class="cluster">
            <span class="form-row-label">{p.dev.label}</span>
            <Show when={p.dev.id === source.thisDeviceId()}>
              <span class="chip">This device</span>
            </Show>
          </span>
          <span class="form-row-hint">
            Added {relativeTime(p.dev.createdAt)}.
            <Show when={!lastTryFailed(p.dev) && p.dev.lastOkAt}>{(t) => <> Last delivered {relativeTime(t())}.</>}</Show>
          </span>
          <Show when={lastTryFailed(p.dev)}>
            <span class="field-error" data-item="notifications.devices#last-failed">
              Last try failed: {asSentence(p.dev.lastError!)}
            </span>
          </Show>
          {/* A failed Remove is said in the row's words, so the buttons of all rows stay in one column. */}
          <Show when={remove.error()}>
            {(err) => (
              <span class="field-error" role="alert">
                {err().message}
              </span>
            )}
          </Show>
        </div>
        <div class="form-row-control">
          <ButtonRow action={remove} name={`Remove ${p.dev.label}`} errorPlacement="slot" />
        </div>
      </li>
    );
  };
  return (
    <Show when={info()}>
      <div class="form-stack" data-item="notifications.devices#block">
        <Show when={devices().length > 0} fallback={<p class="form-empty" data-item="frame:notifications#empty">No devices yet.</p>}>
          <ul class="form-list" data-item="notifications.devices">
            <For each={devices()}>{(dev) => <Device dev={dev} />}</For>
          </ul>
        </Show>
        <div class="stack-2">
          <div class="form-actions">
            <ButtonRow action={source.sendTest} hint={!hasContact() ? "Save a contact address first." : undefined} />
          </div>
          <Show when={source.testResult()}>
            {(r) => (
              <p class="field-hint" role="status" data-item="notifications.send-test#result">
                {testSummary(r())}
              </p>
            )}
          </Show>
        </div>
      </div>
    </Show>
  );
}

/** One of the quiet hours' two times: a box as wide as a time, at the end of its line. */
function TimeRow(props: { field: RowBinding<string>; placeholder: string }) {
  const id = props.field.decl.id;
  return (
    <div class="row-text" data-item={id} aria-busy={rowBusy(props.field)}>
      <TextField {...boxProps(props.field, { placeholder: props.placeholder } as LinesCopy, `setting-${id}`, id)} row="short" inputClass="input-num" />
    </div>
  );
}

/**
 * Quiet hours (NOT-031…NOT-034): the composite's one G3 editor over its field bindings, one list: the Quiet hours
 * switch, then the From and To boxes, over the parts of `notifications.quiet-hours` (their own marks are the kit's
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
  const hint = typeof p.copy?.hint === "string" ? p.copy.hint : undefined;
  return (
    <div class="form-list" data-item="notifications.quiet-hours" aria-busy={rowBusy(field)}>
      <SwitchRow field={enabled} copy={{ hint }} />
      <div>
        <fieldset class="notifications-quiet-times" disabled={field.value()?.enabled !== true}>
          <TimeRow field={start} placeholder="22:00" />
          <TimeRow field={end} placeholder="07:00" />
        </fieldset>
        <Show when={problem()}>
          {(text) => (
            <p class="field-error notifications-quiet-problem" role="alert" data-item="notifications.quiet-hours#problems">
              {asSentence(text())}
            </p>
          )}
        </Show>
      </div>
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
    "stored-in": () => <Show when={source.info()}>{(info) => <StoredIn screen="notifications" path={tildePath(info().file, home())} canCopy onCopy={source.copyPath} />}</Show>,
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
    <PageView page={PAGE} forms={[notificationsForm]} words={NOTIFICATIONS_WORDS} views={views} editors={NOTIFICATIONS_EDITORS} rowDrawers={NOTIFICATIONS_ROW_DRAWERS} />
  );
}
