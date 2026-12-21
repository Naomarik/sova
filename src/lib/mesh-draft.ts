import { createEffect, createRoot } from "solid-js";
import { fetchMesh } from "./api";
import { meshOn, setMeshState } from "./mesh";
import { joinFooter } from "./settings-draft";
import { MESH_FORM } from "./settings-forms/mesh";
import { createForm } from "./settings-kit/form";
import { pageTransport, solidCells } from "./settings-kit/solid";

/**
 * Settings → Mesh's one form (§mesh.ui/settings), made by the Settings kit from its FormSpec
 * (src/lib/settings-forms/mesh.ts): this host's name, the sync switches, which logins sync and the front door, all in
 * peers.json, saved with the footer (staged). It joins the footer and the close-hold once, here.
 */
/** The form's outside answers: whether the mesh is on (mesh.on, item 11), read from the app's /api/mesh state. */
export const meshFormOutside = (id: string): unknown => (id === "mesh.on" ? meshOn() : undefined);
export const meshForm = createForm(MESH_FORM, pageTransport, solidCells, { outside: meshFormOutside });
joinFooter(meshForm);

// The name shows on the card, in New Session and on the Mesh page: they read the mesh state, so a save refreshes it.
createRoot(() =>
  createEffect(() => {
    const known = MESH_FORM.settings.map((id) => meshForm.field(id).saved());
    if (known.some((v) => v !== undefined)) void fetchMesh().then(setMeshState, () => {});
  }),
);
