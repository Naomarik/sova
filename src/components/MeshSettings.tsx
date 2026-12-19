import { onMount } from "solid-js";
import { meshForm } from "../lib/mesh-draft";
import { PAGE } from "../lib/settings-pages/mesh";
import { PageView, type FormWords } from "./form/page";
import type { ScreenFormOptions } from "../lib/settings-kit/form";

/** The words Mesh's form failures are said in: its own words for the title and body (MSH-005, MSH-020). */
export const MESH_WORDS: FormWords = {
  readFailed: "Couldn't read the mesh settings.",
  saveFailed: "Couldn't save the mesh settings.",
  saveUnchanged: "Your saved settings are unchanged.",
};

/**
 * Settings → Mesh (§mesh.ui/settings): how this host appears to its peers, what it keeps in step with them, and the
 * front door's address. Drawn by the Settings kit from its page (src/lib/settings-pages/mesh.ts) over its one staged
 * form (mesh-draft.ts), so every control is a kit row over a field binding. Read when the tab opens (the panel is
 * mounted only while its tab is): a clean form starts from what's saved, a form holding edits keeps them and rebases
 * on the read.
 */
export function MeshSettingsSection() {
  onMount(() => void meshForm.load());
  return <PageView page={PAGE} forms={[meshForm]} words={MESH_WORDS} />;
}

/** Mesh's form options: mesh.on is a fact outside the form (Kit item 11), the sync switches show while the mesh is on. */
export const MESH_OPTIONS: ScreenFormOptions = () => ({ outside: (id) => (id === "mesh.on" ? true : undefined) });
