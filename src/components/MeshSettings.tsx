import { onMount } from "solid-js";
import { meshForm, meshSubscriptionsPinned } from "../lib/mesh-draft";
import { PAGE } from "../lib/settings-pages/mesh";
import type { R1States } from "../lib/settings-kit/r1.test.helper";
import { PageView, type FormWords } from "./form/page";

/** The words Mesh's form failures are said in: its own words for the title and body (MSH-005, MSH-020). */
export const MESH_WORDS: FormWords = {
  readFailed: "Couldn't read the mesh settings.",
  saveFailed: "Couldn't save the mesh settings.",
  saveUnchanged: "Your saved settings are unchanged.",
};

/**
 * "Sync subscriptions to this host" pinned by SOVA_SYNC_LOGIN_KINDS. When the field's read point says it is
 * overridden, the kit's own row draws the reason line under `<id>#pinned`; this placeholder only keeps the mark
 * there while not pinned (and for R1's fake forms), never saying the sentence twice.
 */
const PinnedNote = (props: { pinned: boolean }) => (
  <span class="field-hint" data-item="mesh.subscriptions#pinned">
    {props.pinned ? "Set by SOVA_SYNC_LOGIN_KINDS on this host." : ""}
  </span>
);

/** Mesh's own parts that save nothing, by the page's view names. */
export const MESH_VIEWS = {
  pinned: () => (meshSubscriptionsPinned() ? null : <PinnedNote pinned={false} />),
};

/**
 * Mesh's named R1 states: the two boxes' rule problems, each drawn only while its box holds that kind of bad value.
 * The front door's three sentences are separate states because only one shows at a time.
 */
export const MESH_STATES: R1States = {
  "subscriptions-pinned": {
    shows: ["mesh.subscriptions#pinned"],
    enter: () => ({ views: { pinned: () => <PinnedNote pinned /> } }),
  },
  "host-name-blank": {
    shows: ["mesh.host-name#problems"],
    enter: ({ forms }) => {
      forms[0]!.field("mesh.host-name").input("   ");
      return {};
    },
  },
  "front-door-not-a-url": {
    shows: ["mesh.front-door#problems"],
    enter: ({ forms }) => {
      forms[0]!.field("mesh.front-door").input("not a web address");
      return {};
    },
  },
  "front-door-wrong-scheme": {
    shows: ["mesh.front-door#problems"],
    enter: ({ forms }) => {
      forms[0]!.field("mesh.front-door").input("ftp://sova.example.ts.net");
      return {};
    },
  },
  "front-door-with-path": {
    shows: ["mesh.front-door#problems"],
    enter: ({ forms }) => {
      forms[0]!.field("mesh.front-door").input("https://sova.example.ts.net/some/path");
      return {};
    },
  },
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
