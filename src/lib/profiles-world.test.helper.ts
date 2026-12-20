/**
 * Settings → Profiles' world fixture for the generated user-action proofs (scripts/write-user-action-proofs.ts and
 * src/lib/settings/user-action-proof.test.helper.ts): WORLD's fetch answers Profiles' read routes from the same R1
 * fixture data the render check uses (src/lib/profiles-r1-fixtures.test.helper.ts: listingOf, libraryOf,
 * HELPER, PROFILES_R1_OPTIONS/DELEGATE_SETTINGS/TEAM_DEFAULTS/MODELS), so the real screen mounts at every openable
 * address and each click-only part loads on its click. Test-only: no app module imports this file.
 */
import { HELPER, listingOf, libraryOf, USER_JOINED, PROFILES_R1_OPTIONS, PROFILES_R1_DELEGATE_SETTINGS, PROFILES_R1_TEAM_DEFAULTS, PROFILES_R1_MODELS } from "./profiles-r1-fixtures.test.helper";
import type { ProfilesListing } from "../../shared/profiles";

const WEB = { experimental: {}, alignment: { review: false }, storage: { chatHomes: true }, teamBriefing: { on: false, mode: "auto" } };

/** The R1 listing with the profile's helper half attached (the joined row's library, as the real server sends it).
    The open profile is user:mine (This chat), while the built-in Balanced starts as the default so the Make Default
    button is drawn for the save-trigger proof (FR-4: editing profiles.default picks "mine"). */
let defaultKey = "sova:balanced";
const listing = (): ProfilesListing => {
  const base = listingOf();
  const defaultProfile =
    defaultKey === "user:mine"
      ? { key: "user:mine", id: "mine", name: "Mine", chosen: true }
      : { key: "sova:balanced", id: "balanced", name: "Balanced", chosen: true };
  return {
    ...base,
    thisChat: "user:mine",
    defaultProfile,
    joined: (base.joined ?? []).map((w) => (w.key === USER_JOINED.key && !("library" in w) ? { ...w, library: { id: "mine", name: "Mine", ...HELPER() } } : w)) as never,
  };
};

const pathOf = (input: unknown): string => {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : typeof input === "object" && input !== null && "url" in input ? String((input as { url: unknown }).url) : String(input);
  return new URL(raw, "http://localhost").pathname;
};
const methodOf = (init?: { method?: string }): string => (init?.method ?? "GET").toUpperCase();
const json = (body: unknown, status = 200): Response => Response.json(body as object, { status });

function route(path: string, method: string, body: unknown): Response {
  if (method === "GET" && path === "/api/profiles") return json(listing());
  if (method === "PUT" && path === "/api/profiles/default") {
    const key = (body as { key?: unknown } | undefined)?.key;
    defaultKey = typeof key === "string" && key !== "" ? key : "user:mine";
    return json(listing());
  }
  if (method === "GET" && path === "/api/settings/subagents") return json(libraryOf());
  if (method === "GET" && path === "/api/settings/delegate/options") return json(PROFILES_R1_OPTIONS);
  if (method === "GET" && path === "/api/settings/delegate") return json(PROFILES_R1_DELEGATE_SETTINGS);
  if (method === "GET" && path === "/api/settings/team") return json(PROFILES_R1_TEAM_DEFAULTS);
  if (method === "GET" && path === "/api/settings") return json(WEB);
  if (method === "GET" && path === "/api/models") return json(PROFILES_R1_MODELS);
  if (method === "GET" && path === "/api/settings/models") return json({ disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] });
  return json({});
}

/** The world fixture the generated Profiles user-action proof installs (src/lib/settings/user-action-proof.test.helper.ts). */
export const WORLD: {
  fetch(input: unknown, init?: { method?: string; body?: unknown }): Promise<Response>;
  reset(): void;
} = {
  async fetch(input, init) {
    const rawBody = init?.body;
    const body = typeof rawBody === "string" ? JSON.parse(rawBody) : rawBody;
    return route(pathOf(input), methodOf(init), body);
  },
  reset() {
    defaultKey = "sova:balanced";
  },
};
