// The owners' readers for this screen's settings.
import { meshed } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  // What is stored only (none: null, the declared default). Unnamed, a host is called by its id, else this computer's
  // host name: that inherited name is the store's read point's (server/mesh/peers.ts meshInForce), proven by
  // server/settings-proof/read-point-peers.test.ts, and never read back here as if it were stored.
  "mesh.host-name": { store: "peers", pick: (s) => s.self.label ?? null, parse: meshed((c) => c.self.label) },
  "mesh.sync-settings": { store: "peers", pick: (s) => s.sync.settings ?? true, parse: meshed((c) => c.sync.settings) },
  "mesh.sync-themes": { store: "peers", pick: (s) => s.sync.themes ?? true, parse: meshed((c) => c.sync.themes) },
  "mesh.sync-extensions": { store: "peers", pick: (s) => s.sync.extensions ?? true, parse: meshed((c) => c.sync.extensions) },
  "mesh.sync-logins": { store: "peers", pick: (s) => s.sync.logins ?? true, parse: meshed((c) => c.sync.logins) },
  "mesh.subscriptions": { store: "peers", pick: (s) => s.loginKinds ?? "all", parse: meshed((c) => c.loginKinds) },
  "mesh.front-door": { store: "peers", pick: (s) => s.frontDoor, samples: ["https://sova.example.ts.net"], parse: meshed((c) => c.frontDoor) },
};
