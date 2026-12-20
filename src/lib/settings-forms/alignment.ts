import type { AlignSettingsInfo, WebSettings } from "../../../shared/protocol";
import type { FormRead, FormSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { ALIGNMENT } from "../../../shared/settings/alignment";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, route, type RouteAnswer } from "../settings-kit/http";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(ALIGNMENT);

type Ids = SettingIdsOf<"alignment">;

/** The align mode's file (Eagerness, Writing style, Draw when it helps) and Sova's own settings (Adversarial review). */
const ALIGN = "/api/settings/align";
const WEB = "/api/settings";

const valuesOf = (align: AlignSettingsInfo, review: boolean): Values<Ids> => ({
  "alignment.eagerness": align.settings.eagerness ?? "eager",
  "alignment.style": align.settings.style,
  "alignment.visuals": align.settings.visuals,
  "alignment.review": review,
});
const reviewOf = (web: WebSettings): boolean => web.alignment?.review === true;

async function read(t: Transport): Promise<FormRead<Ids>> {
  const [align, web] = await Promise.all([readRoute<AlignSettingsInfo>(t, ALIGN), readRoute<WebSettings>(t, WEB)]);
  return { values: valuesOf(align, reviewOf(web)) };
}

/**
 * One staged form over two stores, as today (ALN-002): Save Changes writes each store whose values changed, both at
 * once. Eager is written as no field, so an Eager file keeps the bytes an older device accepts. When one write lands
 * and the other doesn't, the answer is partial: never "unchanged".
 */
async function write(t: Transport, next: Values<Ids>, fresh: FormRead<Ids>): Promise<WriteAnswer<Ids>> {
  const was = fresh.values;
  const alignChanged = (["alignment.eagerness", "alignment.style", "alignment.visuals"] as const).some((id) => next[id] !== was[id]);
  const reviewChanged = next["alignment.review"] !== was["alignment.review"];
  const [align, web] = await Promise.all([
    alignChanged
      ? route<AlignSettingsInfo>(t, ALIGN, {
          method: "PUT",
          // Eager is written as no field (the bytes an older device accepts); every other value — Careful, or a value
          // the form should never carry — goes to the server, which refuses an outside choice in its own words.
          body: { version: 1, style: next["alignment.style"], visuals: next["alignment.visuals"], ...(next["alignment.eagerness"] === "eager" ? {} : { eagerness: next["alignment.eagerness"] }) },
        })
      : null,
    reviewChanged ? route<WebSettings>(t, WEB, { method: "PUT", body: { alignment: { review: next["alignment.review"] } } }) : null,
  ]);
  type Failure = Extract<RouteAnswer<unknown>, { ok: false }>;
  const failed: [Failure, Ids | undefined][] = [];
  if (align && !align.ok) failed.push([align, undefined]);
  if (web && !web.ok) failed.push([web, "alignment.review"]);
  if (failed.length) {
    const [a, setting] = failed[0]!;
    const landed = (align?.ok ?? false) || (web?.ok ?? false);
    return { ok: false, outcome: a.outcome, message: a.message, ...(setting ? { setting } : {}), partial: landed, ...(a.status ? { status: a.status } : {}) };
  }
  const alignNow: AlignSettingsInfo = align?.ok
    ? align.body
    : { settings: { version: 1, style: was["alignment.style"], visuals: was["alignment.visuals"], eagerness: was["alignment.eagerness"] }, file: "" };
  const reviewNow = web?.ok ? reviewOf(web.body) : was["alignment.review"];
  return { ok: true, read: { values: valuesOf(alignNow, reviewNow) } };
}

/** Alignment's one staged form, typed by its settings (the screen makes it from this). */
export const ALIGNMENT_FORM: FormSpec<Ids> & { readonly screen: "alignment" } = {
  screen: "alignment",
  label: "Alignment",
  save: "staged",
  settings: ["alignment.eagerness", "alignment.style", "alignment.visuals", "alignment.review"],
  read,
  write,
};

/** Settings → Alignment's forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"alignment">[] = [ALIGNMENT_FORM];
