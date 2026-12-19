import { FILE_MB, MB, PHOTO_DEFAULTS, type BatonSettings } from "../../../shared/baton";
import type { ModelPick } from "../../../shared/powers";
import type { PricedPick } from "../../../shared/project-assistant";
import type { FormRead, FormSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { ORGANIZATIONS } from "../../../shared/settings/organizations";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, route } from "../settings-kit/http";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(ORGANIZATIONS);

type Ids = SettingIdsOf<"organizations">;

/** The hand-off settings (baton-settings.json): the message limit, photos and files; the Project Assistant's default has its own route. */
export const BATON = "/api/baton/settings";
const ASSISTANT = "/api/settings/project-assistant";

/** A pick as stored: the model and its thinking only (a GET's price is dropped). */
export const plainPick = (p: ModelPick | PricedPick | null | undefined): ModelPick | null => (p ? { model: p.model, ...(p.thinking ? { thinking: p.thinking } : {}) } : null);

/** A value shaped like a pick (a malformed value sent to the write is never one). */
const isPick = (p: unknown): p is ModelPick => typeof p === "object" && p !== null && typeof (p as ModelPick).model === "string";

/** Two picks are the same: model and thinking. A malformed value is only the same as itself. */
export const samePick = (a: ModelPick | null | undefined, b: ModelPick | null | undefined): boolean => {
  if (a == null || b == null) return (a ?? null) === (b ?? null);
  if (!isPick(a) || !isPick(b)) return a === b;
  return a.model === b.model && (a.thinking ?? null) === (b.thinking ?? null);
};

const valuesOf = (s: BatonSettings): Values<Ids> => ({
  "organizations.messages-max": s.messagesMax,
  "organizations.photos": s.photos?.enabled ?? PHOTO_DEFAULTS.enabled,
  "organizations.photos-per-message": s.photos?.perMessage ?? PHOTO_DEFAULTS.perMessage,
  "organizations.photo-mb": s.photos?.maxBytes ?? PHOTO_DEFAULTS.maxBytes,
  "organizations.photos-per-conversation": s.photos?.perConversation ?? PHOTO_DEFAULTS.perConversation,
  "organizations.file-mb": s.files?.maxBytes ?? FILE_MB.default * MB,
  "organizations.assistant-model": plainPick(s.assistant),
});

/** The hand-off settings' GET asked of each transport and not answered yet. */
const inFlight = new WeakMap<Transport, Promise<BatonSettings>>();
/**
 * The hand-off settings' GET, one at a time: a read asked while another is on its way shares its answer, so the form's
 * read and the price row's as the screen opens are one request, as today. A write ends the sharing when it starts and
 * when it finishes: no read asked around a save takes an answer from before it, even a read asked while the write was
 * on its way and still unanswered when it landed.
 */
export function readBaton(t: Transport): Promise<BatonSettings> {
  let p = inFlight.get(t);
  if (!p) {
    const asked = readRoute<BatonSettings>(t, BATON).finally(() => {
      if (inFlight.get(t) === asked) inFlight.delete(t);
    });
    inFlight.set(t, (p = asked));
  }
  return p;
}

async function read(t: Transport): Promise<FormRead<Ids>> {
  return { values: valuesOf(await readBaton(t)) };
}

const BATON_IDS = [
  "organizations.messages-max",
  "organizations.photos",
  "organizations.photos-per-message",
  "organizations.photo-mb",
  "organizations.photos-per-conversation",
  "organizations.file-mb",
] as const;

/**
 * One staged form, as today (ORG-006..ORG-015): Save Changes writes the hand-off settings whole when one of them
 * changed, then the Project Assistant's default through its own route (mesh `admin`) when it differs from the stored
 * one. Sizes go in bytes (the declarations' `scale`, typed in MB). When the first write lands and the second doesn't,
 * the answer is partial, never "unchanged".
 */
async function write(t: Transport, next: Values<Ids>, fresh: FormRead<Ids>): Promise<WriteAnswer<Ids>> {
  inFlight.delete(t);
  try {
    const was = fresh.values;
    const batonChanged = BATON_IDS.some((id) => next[id] !== was[id]);
    const assistantChanged = !samePick(next["organizations.assistant-model"], was["organizations.assistant-model"]);
    let now: BatonSettings | null = null;
    if (batonChanged) {
      const a = await route<BatonSettings>(t, BATON, {
        method: "PUT",
        body: {
          messagesMax: next["organizations.messages-max"],
          photos: {
            enabled: next["organizations.photos"],
            perMessage: next["organizations.photos-per-message"],
            maxBytes: next["organizations.photo-mb"],
            perConversation: next["organizations.photos-per-conversation"],
          },
          files: { maxBytes: next["organizations.file-mb"] },
        },
      });
      if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
      now = a.body;
    }
    let assistant: ModelPick | null = now ? plainPick(now.assistant) : was["organizations.assistant-model"];
    if (assistantChanged) {
      const a = await route<{ assistant: PricedPick | null }>(t, ASSISTANT, { method: "PUT", body: { assistant: plainPick(next["organizations.assistant-model"]) } });
      if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, setting: "organizations.assistant-model", partial: batonChanged, ...(a.status ? { status: a.status } : {}) };
      assistant = plainPick(a.body.assistant);
    }
    const values: Values<Ids> = now ? { ...valuesOf(now), "organizations.assistant-model": assistant } : { ...was, "organizations.assistant-model": assistant };
    return { ok: true, read: { values } };
  } finally {
    // The write has landed (or failed): a read asked during it, still on its way, is no answer for a read asked after it.
    inFlight.delete(t);
  }
}

/** Hand-off defaults' one staged form, typed by its settings (the screen makes it from this). */
export const ORGANIZATIONS_FORM: FormSpec<Ids> & { readonly screen: "organizations" } = {
  screen: "organizations",
  label: "Hand-off defaults",
  save: "staged",
  settings: [...BATON_IDS, "organizations.assistant-model"],
  read,
  write,
};

/** Settings → Hand-off defaults' forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"organizations">[] = [ORGANIZATIONS_FORM];
