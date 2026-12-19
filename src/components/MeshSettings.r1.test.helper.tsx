// Test-side module for Mesh's R1 render check (src/lib/settings-kit-r1-mesh.test.ts) and the screen's tests:
// re-exports the screen's words from the shipped module and supplies the named states, each the screen's own form
// given a bad value. Never shipped in the app chunk.
import type { R1States } from "../lib/settings-kit/r1.test.helper";
import { GROUP_DRAWER } from "./form/group";

export { MESH_WORDS } from "./MeshSettings";

/** R1's row drawers for Mesh's page: the "Keep in sync with peers" group (Kit 68). */
export const MESH_R1_DRAWERS = { group: GROUP_DRAWER };

/** R1's form options: its in-memory forms have no /api/mesh, so the mesh is on (the sync rows show). */
export const MESH_FORM_OPTIONS = () => ({ outside: (id: string) => (id === "mesh.on" ? true : undefined) });

/**
 * Mesh's named R1 states: the two boxes' rule problems, each drawn only while its box holds that kind of bad value.
 * The front door's three sentences are separate states because only one shows at a time. The pinned subscriptions
 * row (MSH-015) is the kit's own row over an overridden read; it is proven by the screen test (provenBy) since the
 * render check's in-memory forms have no overridden read.
 */
export const MESH_STATES: R1States = {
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
