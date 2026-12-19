import { onMount } from "solid-js";
import { meshForm, meshSubscriptionsPinned } from "../lib/mesh-draft";
import { PAGE } from "../lib/settings-pages/mesh";
import { PageView, type FormWords } from "./form/page";

/** The words Mesh's form failures are said in. */
export const MESH_WORDS: FormWords = { readFailed: "Couldn't read the mesh settings." };

/** Mesh's own parts that save nothing, by the page's view names. */
export const MESH_VIEWS = {
  pinned: () => (
    <span class="field-hint" data-item="mesh.subscriptions#pinned">
      {meshSubscriptionsPinned() ? "Set by SOVA_SYNC_LOGIN_KINDS on this host." : ""}
    </span>
  ),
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
  return <PageView page={PAGE} forms={[meshForm]} words={MESH_WORDS} views={MESH_VIEWS} />;
}
