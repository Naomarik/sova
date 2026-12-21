import type { WebSettings, WebSettingsPatch } from "../../../shared/protocol";
import type { FormRead, FormSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { EXPERIMENTAL } from "../../../shared/settings/experimental";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, UNREACHABLE } from "../settings-kit/http";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(EXPERIMENTAL);

type Ids = SettingIdsOf<"experimental">;

const SETTINGS = "/api/settings";

/** The four controls' values, as the declarations name them, from the server's answer. */
export function experimentalValuesOf(settings: Partial<WebSettings> | undefined): Values<Ids> {
  return {
    "experimental.antigravity": settings?.experimental?.antigravity === true,
    "experimental.team-briefing": settings?.teamBriefing?.on === true,
    "experimental.briefing-mode": settings?.teamBriefing?.mode === "one" ? "one" : "all",
    "experimental.plan-to-workers": settings?.experimental?.alignWorkerCard === true,
  };
}

/**
 * What Save Changes sends for the form: one PUT carries all three stores (Sova's settings file, the team briefing
 * file and the plan hand-off's file), as today. Every key is named, so a save writes the whole form as read and
 * edited, and the server writes the plan hand-off's file last (a file it refuses leaves the rest written, `partial`).
 */
export const experimentalPatchOf = (values: Values<Ids>): WebSettingsPatch => ({
  experimental: {
    antigravity: values["experimental.antigravity"],
    alignWorkerCard: values["experimental.plan-to-workers"],
  },
  teamBriefing: {
    on: values["experimental.team-briefing"],
    mode: values["experimental.briefing-mode"],
  },
});

async function read(t: Transport): Promise<FormRead<Ids>> {
  return { values: experimentalValuesOf(await readRoute<WebSettings>(t, SETTINGS)) };
}

/** What a failed answer says and whether the rest of the save was written (server/web-settings.ts). */
async function failureOf(res: Response): Promise<{ message: string; partial: boolean }> {
  let message = `${res.status} ${res.statusText}`.trim();
  let partial = false;
  try {
    const body = (await res.json()) as { error?: unknown; partial?: unknown };
    if (typeof body?.error === "string" && body.error.trim()) message = body.error;
    partial = body?.partial === true;
    // Item 184 (q14): the kit's save-failed banner adds "Your other changes were saved." to every partial save; the
    // server's own trailing "The rest of this save was written." says the same, so drop it here (never doubled).
    if (partial) message = message.replace(/\s*The rest of this save was written\.?$/i, "");
  } catch {
    // Not JSON: the status line says it.
  }
  return { message, partial };
}

/**
 * One staged form over three stores, as today: a single PUT /api/settings writes Antigravity to Sova's settings file,
 * Team briefing and its mode to its own file in the agent dir, and the plan hand-off to its own file there. A refusal
 * of the team briefing file writes nothing; the plan hand-off's own file is written last, so its refusal after the
 * rest was written answers `partial` and the banner says what landed.
 */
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
  settings: ["experimental.antigravity", "experimental.team-briefing", "experimental.briefing-mode", "experimental.plan-to-workers"],
  read,
  write,
};

/** Settings → Experimental's forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"experimental">[] = [EXPERIMENTAL_FORM];
