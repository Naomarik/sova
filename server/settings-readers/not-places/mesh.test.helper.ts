// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
// The peers store has one read point: its show-only modules are server/settings-proof/read-point-peers.test.ts's.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/auth-hosts-wiring.ts": {
    why: "hands the mesh's names, the front door among them, to the auth gate (server/auth.ts setAuthHosts), which reads them at each request",
    only: ["own: [config?.self.serveUrl, config?.frontDoor]"],
  },
  "server/sova-mesh-settings.ts": { why: "a Create chat's mesh settings card reads and writes the file as Settings → Mesh does" },
  "shared/settings/mesh.ts": { why: "the declarations themselves: a key's name is no read", only: ['key: "self.label",'] },
  "server/mesh/index.ts": {
    why: "the mesh's runtime handing its settings out (readMeshSettings, meshCardState, both declared readers; GET /api/mesh's front door, which the page's own followers read) and Settings → Mesh's own PUT; its own reads of a key stay places",
    only: [
      "const loginKinds = pinned ?? c.loginKinds;",
      "frontDoor: c.frontDoor,",
      "frontDoor: settings.frontDoor,",
      "typeof body.frontDoor === \"string\" && problemOf(FRONT_DOOR_RULE, body.frontDoor)",
      "if (body.loginKinds !== undefined && pinned && (body.loginKinds ?? \"all\") !== pinned)",
      "frontDoor: body.frontDoor !== undefined ? body.frontDoor : base.config.frontDoor,",
      "if (body.loginKinds !== undefined) next.loginKinds = body.loginKinds;",
    ],
  },
  "src/components/MeshSettings.tsx": { why: "Settings → Mesh's own form: shows and saves the host's name, the sync switches, the login kinds and the front door" },
  "src/lib/mesh-draft.ts": { why: "Settings → Mesh's form's draft: what the footer saves" },
  "src/lib/settings/find-facts.ts": { why: "the find box's fact readers: reads whether the mesh is on and whether Logins syncs only to decide which settings and sections the find box lists (find-world conditionsNamed), never a follower of the settings" },
  "src/lib/mesh-details.ts": { why: "the Mesh page's host details: each host's row shows its front door address from the details payload (frontDoorLine), never a follower of mesh.front-door (the Front door card's address is MeshView.tsx/mesh-front-door.ts's place)" },
};
