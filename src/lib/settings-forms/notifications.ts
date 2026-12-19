import { PUSH_KINDS, type PushInfo, type PushKind, type PushSettings, type PushSettingsInfo } from "../../../shared/protocol";
import type { FormRead, FormSpec, PartSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { NOTIFICATIONS } from "../../../shared/settings/notifications";
import { QUIET_HOURS_DEFAULT, quietHoursProblem, type QuietHours } from "../notifications-screen";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, route } from "../settings-kit/http";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(NOTIFICATIONS);

type Ids = SettingIdsOf<"notifications">;

/** The phone notifications' settings file and its devices (`GET /api/push`) and the settings' save (`PUT`). */
const PUSH = "/api/push";
const PUSH_SETTINGS = "/api/push/settings";

/** Each notification kind's declaration id, from its PushKind key (shared/protocol.ts). */
export const KIND_IDS: Readonly<Record<PushKind, Ids>> = {
  "needs-input": "notifications.needs-input",
  "open-questions": "notifications.open-questions",
  error: "notifications.error",
  "baton-needs-you": "notifications.baton",
  "worker-error": "notifications.worker-error",
  "playbook-review": "notifications.playbook-review",
  "whatsapp-down": "notifications.whatsapp-down",
  "owner-outage": "notifications.owner-outage",
};

/** The 11 settings' values, as the declarations name them, from the server's PushSettings. */
export function notificationsValuesOf(s: PushSettings): Values<Ids> {
  return {
    "notifications.enabled": s.enabled,
    "notifications.contact": s.contact,
    "notifications.needs-input": s.kinds["needs-input"],
    "notifications.open-questions": s.kinds["open-questions"],
    "notifications.error": s.kinds.error,
    "notifications.baton": s.kinds["baton-needs-you"],
    "notifications.worker-error": s.kinds["worker-error"],
    "notifications.playbook-review": s.kinds["playbook-review"],
    "notifications.whatsapp-down": s.kinds["whatsapp-down"],
    "notifications.owner-outage": s.kinds["owner-outage"],
    "notifications.quiet-hours": { ...s.quietHours },
  };
}

/** The PushSettings a save writes: the whole file, every field from the form's draft. */
export function pushSettingsOf(v: Values<Ids>): PushSettings {
  const kinds = {} as Record<PushKind, boolean>;
  for (const k of PUSH_KINDS) kinds[k] = v[KIND_IDS[k]] as boolean;
  return {
    version: 1,
    enabled: v["notifications.enabled"],
    contact: v["notifications.contact"],
    kinds,
    quietHours: { ...v["notifications.quiet-hours"] },
  };
}

/** Who hears each answer of the screen's GET /api/push (a read or a save's): the screen's views follow it. */
const answered = new Set<(info: PushInfo) => void>();
/** Hear each answer of the screen's route: the devices, the stored contact and the file the views show. */
export function followNotificationsAnswers(f: (info: PushInfo) => void): () => void {
  answered.add(f);
  return () => answered.delete(f);
}
/** The last answer, for a save whose follow-up read fails. */
let lastInfo: PushInfo | null = null;
const heard = (info: PushInfo): void => {
  lastInfo = info;
  for (const f of answered) f(info);
};

async function read(t: Transport): Promise<FormRead<Ids>> {
  const info = await readRoute<PushInfo>(t, PUSH);
  heard(info);
  return { values: notificationsValuesOf(info.settings) };
}

/**
 * One staged form over the one `push.json` store: Save Changes writes the whole settings file as PUT /api/push/settings
 * (the screen's own form, shared with the proof). The answer is followed by a read of the devices, so the rows the
 * settings affect (Send Test's devices, the contact) stay current; a failed follow-up read keeps the saved settings.
 */
async function write(t: Transport, next: Values<Ids>, _fresh: FormRead<Ids>): Promise<WriteAnswer<Ids>> {
  const a = await route<PushSettingsInfo>(t, PUSH_SETTINGS, { method: "PUT", body: pushSettingsOf(next) });
  if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
  const full = await route<PushInfo>(t, PUSH);
  if (full.ok) heard(full.body);
  else
    heard({
      ...(lastInfo ?? { publicKey: "", devices: [] }),
      settings: a.body.settings,
      defaults: a.body.defaults,
      file: a.body.file,
    });
  return { ok: true, read: { values: notificationsValuesOf(a.body.settings) } };
}

/** Quiet hours' switch part: the "Quiet hours" row inside its editor (its own parity mark is the editor's). */
export const QUIET_ENABLED: PartSpec<QuietHours, boolean> = {
  key: "enabled",
  label: "Quiet hours",
  kind: "switch",
  read: (q) => q?.enabled,
  toValue: (q, on) => ({ ...(q ?? QUIET_HOURS_DEFAULT), enabled: on }),
};

const withWhole = (q: QuietHours | undefined, patch: Partial<QuietHours>): QuietHours => ({ ...(q ?? QUIET_HOURS_DEFAULT), ...patch });

/** Quiet hours' start part: the "From" 24-hour time box (validated with the whole by `quietHoursProblem`). */
export const QUIET_START: PartSpec<QuietHours, string> = {
  key: "start",
  label: "From",
  kind: "text",
  read: (q) => q?.start,
  toValue: (q, raw) => withWhole(q, { start: String(raw) }),
};

/** Quiet hours' end part: the "To" 24-hour time box. */
export const QUIET_END: PartSpec<QuietHours, string> = {
  key: "end",
  label: "To",
  kind: "text",
  read: (q) => q?.end,
  toValue: (q, raw) => withWhole(q, { end: String(raw) }),
};

/** Settings → Notifications' one staged form, typed by its settings (the screen makes it from this). */
export const NOTIFICATIONS_FORM: FormSpec<Ids> & { readonly screen: "notifications" } = {
  screen: "notifications",
  label: "Notifications",
  save: "staged",
  settings: [
    "notifications.enabled",
    "notifications.contact",
    "notifications.needs-input",
    "notifications.open-questions",
    "notifications.error",
    "notifications.baton",
    "notifications.worker-error",
    "notifications.playbook-review",
    "notifications.whatsapp-down",
    "notifications.owner-outage",
    "notifications.quiet-hours",
  ],
  read,
  write,
  check: (next) => quietHoursProblem(next["notifications.quiet-hours"]),
};

/** Settings → Notifications' forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"notifications">[] = [NOTIFICATIONS_FORM];
