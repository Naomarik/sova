import type { MeshLocalSettings } from "../../../shared/mesh-local";
import type { SyncCategory } from "../../../shared/protocol";
import type { FormRead, FormSpec, InForceOf, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { MESH } from "../../../shared/settings/mesh";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, route } from "../settings-kit/http";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(MESH);

type Ids = SettingIdsOf<"mesh">;

/** GET/PUT /api/mesh/settings, plus the row read's read point (the peers store's in-force answers). */
type MeshRead = MeshLocalSettings & { inForce?: InForceOf<Ids> };

const ROUTE = "/api/mesh/settings";

const SYNC: readonly (readonly [string & Ids, SyncCategory])[] = [
  ["mesh.sync-settings", "settings"],
  ["mesh.sync-themes", "themes"],
  ["mesh.sync-extensions", "extensions"],
  ["mesh.sync-logins", "logins"],
];

/** The values as the person set them: stored, else the declaration's default. The subscriptions row shows the value in force. */
const valuesOf = (info: MeshRead): Values<Ids> => {
  const f = info.inForce;
  return {
    "mesh.host-name": f ? (f["mesh.host-name"].stored ?? null) : info.hostLabel,
    "mesh.sync-settings": f ? (f["mesh.sync-settings"].stored ?? true) : info.sync.settings,
    "mesh.sync-themes": f ? (f["mesh.sync-themes"].stored ?? true) : info.sync.themes,
    "mesh.sync-extensions": f ? (f["mesh.sync-extensions"].stored ?? true) : info.sync.extensions,
    "mesh.sync-logins": f ? (f["mesh.sync-logins"].stored ?? true) : info.sync.logins,
    "mesh.subscriptions": f ? f["mesh.subscriptions"].value : info.loginKinds === "api-keys" ? "api-keys" : "all",
    "mesh.front-door": f ? (f["mesh.front-door"].stored ?? null) : info.frontDoor,
  };
};

async function read(t: Transport): Promise<FormRead<Ids>> {
  const info = await readRoute<MeshRead>(t, ROUTE);
  return {
    values: valuesOf(info),
    inForce: {
      "mesh.host-name": info.inForce?.["mesh.host-name"] ?? { value: info.hostLabel, why: "default", stored: info.hostLabel },
      "mesh.sync-settings": info.inForce?.["mesh.sync-settings"] ?? { value: info.sync.settings, why: "default", stored: info.sync.settings },
      "mesh.sync-themes": info.inForce?.["mesh.sync-themes"] ?? { value: info.sync.themes, why: "default", stored: info.sync.themes },
      "mesh.sync-extensions": info.inForce?.["mesh.sync-extensions"] ?? { value: info.sync.extensions, why: "default", stored: info.sync.extensions },
      "mesh.sync-logins": info.inForce?.["mesh.sync-logins"] ?? { value: info.sync.logins, why: "default", stored: info.sync.logins },
      "mesh.subscriptions": info.inForce?.["mesh.subscriptions"] ?? {
        value: info.loginKinds === "api-keys" ? "api-keys" : "all",
        why: info.loginKindsPinned ? "overridden" : "default",
        stored: info.loginKinds === "api-keys" ? "api-keys" : undefined,
      },
      "mesh.front-door": info.inForce?.["mesh.front-door"] ?? { value: info.frontDoor, why: "default", stored: info.frontDoor },
    },
  };
}

/**
 * One staged form named Mesh, written by the footer (shared/settings-kit/field.ts). Peers rewrite parts of the same
 * file, so a save sends only the fields and sync categories the draft changed; the server merges them into what it has
 * then. The answer is read again through the row's read point, so every row shows what the store now holds.
 */
async function write(t: Transport, next: Values<Ids>, fresh: FormRead<Ids>): Promise<WriteAnswer<Ids>> {
  const was = fresh.values;
  const body: Partial<MeshLocalSettings> = {};
  if (next["mesh.host-name"] !== was["mesh.host-name"]) body.hostLabel = next["mesh.host-name"] ?? "";
  const sync: Partial<Record<SyncCategory, boolean>> = {};
  for (const [id, category] of SYNC) if (next[id] !== was[id]) sync[category] = next[id] as boolean;
  if (Object.keys(sync).length) body.sync = sync as Record<SyncCategory, boolean>;
  if (next["mesh.subscriptions"] !== was["mesh.subscriptions"]) body.loginKinds = next["mesh.subscriptions"] as "all" | "api-keys";
  if (next["mesh.front-door"] !== was["mesh.front-door"]) {
    const door = next["mesh.front-door"];
    body.frontDoor = door === null || door === "" ? null : door;
  }
  const res = await route<MeshLocalSettings>(t, ROUTE, { method: "PUT", body });
  if (!res.ok) {
    return { ok: false, outcome: res.outcome, message: res.message, partial: false, ...(res.status ? { status: res.status } : {}) };
  }
  return { ok: true, read: await read(t) };
}

/** Mesh's one staged form, typed by its settings (the screen makes it from this). */
export const MESH_FORM: FormSpec<Ids> & { readonly screen: "mesh" } = {
  screen: "mesh",
  label: "Mesh",
  save: "staged",
  settings: [
    "mesh.host-name",
    "mesh.sync-settings",
    "mesh.sync-themes",
    "mesh.sync-extensions",
    "mesh.sync-logins",
    "mesh.subscriptions",
    "mesh.front-door",
  ],
  read,
  write,
};

/** Settings → Mesh's forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"mesh">[] = [MESH_FORM];
