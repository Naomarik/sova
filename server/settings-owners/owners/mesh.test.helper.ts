// The owners' readers for this screen's settings.
import { defaultSelfId, meshed, peersOf } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
// Unnamed, a host is called by its id; with no file it can read, by this computer's host name.
  "mesh.host-name": {
    store: "peers",
    pick: (s) => s.self.label,
    parse: meshed((c) => c.self.label),
    inherited: (doc) => ({ value: peersOf(doc)?.self.id ?? defaultSelfId(), from: "this host's id, else its host name" }),
  },
  "mesh.sync-settings": { store: "peers", pick: (s) => s.sync.settings ?? true, parse: meshed((c) => c.sync.settings) },
  "mesh.sync-themes": { store: "peers", pick: (s) => s.sync.themes ?? true, parse: meshed((c) => c.sync.themes) },
  "mesh.sync-extensions": { store: "peers", pick: (s) => s.sync.extensions ?? true, parse: meshed((c) => c.sync.extensions) },
  "mesh.sync-logins": { store: "peers", pick: (s) => s.sync.logins ?? true, parse: meshed((c) => c.sync.logins) },
  "mesh.subscriptions": { store: "peers", pick: (s) => s.loginKinds ?? "all", parse: meshed((c) => c.loginKinds) },
  "mesh.front-door": { store: "peers", pick: (s) => s.frontDoor, samples: ["https://sova.example.ts.net"], parse: meshed((c) => c.frontDoor) },
};
