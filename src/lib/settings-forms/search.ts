import type { SearchSettingsInfo } from "../../../shared/protocol";
import type { FormRead, FormSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { SEARCH } from "../../../shared/settings/search";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, route, type RouteAnswer } from "../settings-kit/http";
import { switchFailure } from "../search-settings";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(SEARCH);

type Ids = SettingIdsOf<"search">;

/** Settings → Search's one store: <state root>/search-settings.json (its GET and PUT, server/web/search-settings-routes.ts). */
const SEARCH_PATH = "/api/settings/search";

const valuesOf = (info: SearchSettingsInfo): Values<Ids> => ({ "search.local-service": info.settings.localService });

async function read(t: Transport): Promise<FormRead<Ids>> {
  return { values: valuesOf(await readRoute<SearchSettingsInfo>(t, SEARCH_PATH)) };
}

/**
 * One immediate switch: its valid change is written at once through PUT /api/settings/search `{ localService }`.
 * A refusal leaves the store as it was; the failure's words are the switch's own ("Couldn't turn the local search
 * service on/off." plus the server's reason).
 */
async function write(t: Transport, next: Values<Ids>, fresh: FormRead<Ids>): Promise<WriteAnswer<Ids>> {
  const on = next["search.local-service"];
  if (on === fresh.values["search.local-service"]) return { ok: true, read: fresh };
  const a: RouteAnswer<SearchSettingsInfo> = await route<SearchSettingsInfo>(t, SEARCH_PATH, { method: "PUT", body: { localService: on } });
  if (!a.ok) return { ok: false, outcome: a.outcome, message: switchFailure(on, a.message), setting: "search.local-service", partial: false, ...(a.status ? { status: a.status } : {}) };
  return { ok: true, read: { values: valuesOf(a.body) } };
}

/** Settings → Search's one immediate form (shared/settings-kit/field.ts `FormSpec`), typed by its setting. */
export const SEARCH_FORM: FormSpec<Ids> & { readonly screen: "search" } = {
  screen: "search",
  label: "Search",
  save: "immediate",
  settings: ["search.local-service"],
  read,
  write,
};

/** Settings → Search's forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"search">[] = [SEARCH_FORM];
