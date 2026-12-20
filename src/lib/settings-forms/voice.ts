/**
 * Settings → Voice's one immediate form (shared/settings-kit/field.ts `FormSpec`): everything is kept on this host and
 * saves at once, so there is no footer form and no staged draft. The two settings (both in the `voice-settings` store,
 * `<state root>/voice/settings.json`):
 * - `voice.model`: the model the whole host dictates with. Picking a model is today's Use This Model: POST
 *   /api/voice/models/<id>/use starts a switch (it self-tests the model first and keeps the prior model when it fails),
 *   and the save waits for the job to end, answering its error when it failed. A value outside the six catalog ids is
 *   refused in the screen's own words and nothing is sent.
 * - `voice.device-settings`: each device's decoding settings per model, changed only by calibration's own routes (Use
 *   These Settings, Revert to Previous, Find Best Settings): the page's form never writes it, and a direct write is
 *   refused in the screen's own words.
 * The read is GET /api/voice (`VoiceStatus`), the one status read the screen and its polling share: `voice.model` is
 * `activeModel`; `voice.device-settings` is what the status knows of this device's settings (or empty without one).
 * The page's form reads through the status module (one shared GET, the log accumulated, the last status kept for the
 * kit's fresh read before a save so a save sends no GET first); the static spec used by R2 reads the route itself.
 * A failed read throws only the screen's own words, never the server's text.
 */
import type { VoiceStatus } from "../../../shared/protocol";
import type { FormBinding, FormRead, FormSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { VOICE } from "../../../shared/settings/voice";
import { VOICE_MODEL_IDS } from "../../../shared/settings/voice";
import { UNREACHABLE } from "../settings-kit/action-state";
import type { Cells } from "../settings-kit/cells";
import { knowDeclarations } from "../settings-kit/declarations";
import { createForm, same } from "../settings-kit/form";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(VOICE);

type Ids = SettingIdsOf<"voice">;

/** What a failed status read says when it wasn't simply unreachable. */
export const VOICE_READ_FAILED = "Sova couldn't read the voice status right now.";

/** What the status says, as the form's two values. */
export function voiceValuesOf(s: VoiceStatus): Values<Ids> {
  const devices: Record<string, unknown> = {};
  if (s.device) {
    devices[s.device.id] = {
      label: s.device.label,
      app: s.device.app,
      lastSeenAt: 0,
      perModel: { [s.activeModel]: { settings: s.device.settings, source: s.device.source, updatedAt: 0 } },
    };
  }
  const model = (VOICE_MODEL_IDS as readonly string[]).includes(s.activeModel) ? (s.activeModel as (typeof VOICE_MODEL_IDS)[number]) : VOICE_MODEL_IDS[0]!;
  return { "voice.model": model, "voice.device-settings": devices };
}

/** The reason a status read failed, in the screen's own words (never the server's text). */
export function voiceReadReason(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  if (/isn't reachable|failed to fetch|networkerror|load failed/i.test(msg)) return UNREACHABLE;
  return VOICE_READ_FAILED;
}

/** One GET of the status through the transport (the static spec's read, and R2's world). */
async function readStatus(t: Transport, query = ""): Promise<VoiceStatus> {
  let res: Response;
  try {
    res = await t(`/api/voice${query}`);
  } catch (err) {
    throw new Error(voiceReadReason(err));
  }
  if (!res.ok) throw new Error(VOICE_READ_FAILED);
  try {
    return (await res.json()) as VoiceStatus;
  } catch {
    throw new Error(VOICE_READ_FAILED);
  }
}

/** Where the page's form reads and adopts the live status (the status module in the app; a stand-in in tests). */
export interface VoiceStatusPort {
  status(): VoiceStatus | null;
  /** Reads the status again for a form load; answers it, or throws the screen's own reason. */
  readStatus(): Promise<VoiceStatus>;
  /** Adopts a status a POST answered. */
  adopt(s: VoiceStatus): void;
  /** Reads the status once after a failed model-switch POST (today: a failed action calls refreshVoice once). */
  refresh?(): Promise<unknown>;
  /** Waits until the model switch `modelId` ended (the page's watcher polls meanwhile). */
  waitJob(modelId: string): Promise<VoiceStatus | null>;
}

/** The model switch's route answer, or a refusal in its own words. */
async function postModelUse(t: Transport, id: string): Promise<{ ok: true; status: VoiceStatus } | { ok: false; outcome: "refused" | "failed"; message: string }> {
  let res: Response;
  try {
    res = await t(`/api/voice/models/${encodeURIComponent(id)}/use`, { method: "POST" });
  } catch {
    return { ok: false, outcome: "failed", message: UNREACHABLE };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.ok && body && typeof body === "object") return { ok: true, status: body as VoiceStatus };
  const said = body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string" ? (body as { error: string }).error : "";
  const refused = res.status >= 400 && res.status < 500;
  return { ok: false, outcome: refused ? "refused" : "failed", message: said.trim() || (refused ? "That model couldn't be used." : "The Sova server couldn't switch the model.") };
}

/** Waits, by asking the route, until the switch ended: a quick check first, backing off to 1 s (today's job poll). */
async function waitModelJob(t: Transport, modelId: string, first: VoiceStatus): Promise<VoiceStatus> {
  const ended = (s: VoiceStatus | null) => !!s && (s.activeModel === modelId || (!!s.modelJob && s.modelJob.model === modelId && !!s.modelJob.outcome));
  let status = first;
  let wait = 0;
  for (let i = 0; i < 600 && !ended(status); i++) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    wait = wait === 0 ? 5 : Math.min(1000, Math.round(wait * 1.6));
    try {
      status = await readStatus(t);
    } catch {
      // A failed poll keeps waiting; the job may still end.
    }
  }
  return status;
}

/** The form's write, shared by the page's form and the static spec (rule R2). */
async function writeVoice(t: Transport, next: Values<Ids>, fresh: FormRead<Ids>, port?: VoiceStatusPort): Promise<WriteAnswer<Ids>> {
  const was = fresh.values;
  const modelChanged = next["voice.model"] !== was["voice.model"];
  const devicesChanged = !same(next["voice.device-settings"], was["voice.device-settings"]);
  if (devicesChanged) return { ok: false, outcome: "refused", message: "This device's settings are saved by calibration.", partial: false };
  if (!modelChanged) return { ok: true, read: { values: was } };
  const id = next["voice.model"];
  if (!(VOICE_MODEL_IDS as readonly string[]).includes(id)) {
    return { ok: false, outcome: "refused", message: "That isn't one of the speech models this host offers.", setting: "voice.model", partial: false };
  }
  const posted = await postModelUse(t, id);
  if (!posted.ok) {
    // Today's failed action clears nothing and reads the status once after its refusal (VoiceSetup.act's catch).
    try {
      if (port?.refresh) await port.refresh();
      else if (port) await port.readStatus();
      else await readStatus(t);
    } catch {
      // A failed re-read keeps the refusal's reason; the next poll reads again.
    }
    return { ok: false, outcome: posted.outcome, message: posted.message, setting: "voice.model", partial: false };
  }
  let status: VoiceStatus | null;
  if (port) {
    port.adopt(posted.status);
    status = await port.waitJob(id);
  } else {
    status = await waitModelJob(t, id, posted.status);
  }
  if (status?.modelJob && status.modelJob.model === id && status.modelJob.outcome === "failed") {
    return { ok: false, outcome: "refused", message: status.modelJob.error ?? "The model didn't pass its self-test.", setting: "voice.model", partial: false };
  }
  if (!status || status.activeModel !== id) {
    return { ok: false, outcome: "failed", message: "The model switch didn't finish.", setting: "voice.model", partial: false };
  }
  return { ok: true, read: { values: voiceValuesOf(status) } };
}

const voiceRead = async (t: Transport): Promise<FormRead<Ids>> => ({ values: voiceValuesOf(await readStatus(t)) });

/** Voice's one immediate form, typed by its settings. The static spec (the page and forms rules, R2) reads the route. */
export const VOICE_FORM: FormSpec<Ids> & { readonly screen: "voice" } = {
  screen: "voice",
  label: "Voice",
  save: "immediate",
  settings: ["voice.model", "voice.device-settings"],
  read: voiceRead,
  write: (t, next, fresh) => writeVoice(t, next, fresh),
};

/** Settings → Voice's forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"voice">[] = [VOICE_FORM];

/**
 * The page's form: its read takes the status module's live answer when the form was already read (a sync after a
 * poll, no request), the status read through the port on a load, and the last values for the kit's fresh read before a
 * save (so a save sends no GET first, as today). A test or the proof makes it with plain cells and its own port.
 */
export function makeVoiceForm(t: Transport, cells: Cells, port?: VoiceStatusPort): FormBinding<Ids> {
  let self: FormBinding<Ids> | null = null;
  let last: Values<Ids> | null = null;
  const spec: FormSpec<Ids> = {
    ...VOICE_FORM,
    async read(tr) {
      if (self?.saving() && last) return { values: last };
      if (self?.loaded()) {
        const s = port?.status() ?? null;
        if (s) {
          last = voiceValuesOf(s);
          return { values: last };
        }
        if (last) return { values: last };
      }
      const s = port ? await port.readStatus() : await readStatus(tr);
      last = voiceValuesOf(s);
      return { values: last };
    },
    async write(tr, next, fresh) {
      const answer = await writeVoice(tr, next, fresh, port);
      if (answer.ok) last = answer.read.values;
      return answer;
    },
  };
  self = createForm(spec, t, cells);
  return self;
}

/** The live status module's port for the page (src/lib/voice/status.ts): one shared GET, its log, its watcher. */
export function voiceStatusPort(api: {
  status(): VoiceStatus | null;
  error(): string | null;
  refresh(): Promise<VoiceStatus | null>;
  adopt(s: VoiceStatus): void;
  waitJob(modelId: string): Promise<VoiceStatus | null>;
}): VoiceStatusPort {
  return {
    status: api.status,
    async readStatus() {
      const now = api.status();
      if (now) return now;
      await api.refresh();
      const s = api.status();
      if (!s) throw new Error(voiceReadReason(api.error()));
      return s;
    },
    adopt: api.adopt,
    refresh: () => api.refresh(),
    waitJob: api.waitJob,
  };
}
