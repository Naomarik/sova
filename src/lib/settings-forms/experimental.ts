import type { WebSettings, WebSettingsPatch } from "../../../shared/protocol";
import type { FormRead, FormSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { EXPERIMENTAL } from "../../../shared/settings/experimental";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, UNREACHABLE } from "../settings-kit/http";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(EXPERIMENTAL);

type Ids = SettingIdsOf<"experimental">;

const SETTINGS = "/api/settings";

/** The one control's value, as the declaration names it, from the server's answer. */
export function experimentalValuesOf(settings: Partial<WebSettings> | undefined): Values<Ids> {
  return { "experimental.antigravity": settings?.experimental?.antigravity === true };
}

/** What Save Changes sends for the form: one PUT to Sova's settings file with the one switch it carries. */
export const experimentalPatchOf = (values: Values<Ids>): WebSettingsPatch => ({
  experimental: { antigravity: values["experimental.antigravity"] },
});

async function read(t: Transport): Promise<FormRead<Ids>> {
  return { values: experimentalValuesOf(await readRoute<WebSettings>(t, SETTINGS)) };
}

/** What a failed answer says (server/web-settings.ts). */
async function failureOf(res: Response): Promise<{ message: string; partial: boolean }> {
  let message = `${res.status} ${res.statusText}`.trim();
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body?.error === "string" && body.error.trim()) message = body.error;
  } catch {
    // Not JSON: the status line says it.
  }
  return { message, partial: false };
}

/** One staged form over Sova's settings file: a single PUT /api/settings writes Antigravity. */
async function write(t: Transport, next: Values<Ids>, _fresh: FormRead<Ids>): Promise<WriteAnswer<Ids>> {
  let res: Response;
  try {
    res = await t(SETTINGS, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(experimentalPatchOf(next)) });
  } catch (err) {
    // Kit item 3a's rule: a browser's fetch rejection is a TypeError in its own words ("Failed to fetch"); a request
    // that got no answer says Sova's own sentence, as the app's api words it. Another transport error keeps its message.
    const said = !(err instanceof TypeError) && err instanceof Error && err.message ? err.message : UNREACHABLE;
    return { ok: false, outcome: "failed", message: said, partial: false };
  }
  if (res.ok) {
    const body = (await res.json()) as Partial<WebSettings>;
    return { ok: true, read: { values: experimentalValuesOf(body) } };
  }
  const { message, partial } = await failureOf(res);
  return { ok: false, outcome: res.status >= 400 && res.status < 500 ? "refused" : "failed", message, partial, status: res.status };
}

/** Experimental's one staged form, typed by its settings (the screen makes it from this). */
export const EXPERIMENTAL_FORM: FormSpec<Ids> & { readonly screen: "experimental" } = {
  screen: "experimental",
  label: "Experimental",
  save: "staged",
  settings: ["experimental.antigravity"],
  read,
  write,
};

/** Settings → Experimental's forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"experimental">[] = [EXPERIMENTAL_FORM];
