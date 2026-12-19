// The owners' readers for this screen's settings.
import { POOL_LOGIN, pooled, registry } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "accounts.tab": { store: "browser-accounts-tab", pick: (s) => s },
  "accounts.claude-logins": {
    store: "claude-accounts",
    pick: (s) => s.logins,
    samples: [
      [{ id: "l-0000000a", label: "Work", addedAt: 1, enabled: false, device: "local", identity: null }],
      [{ id: "l-0000000a", addedAt: 1, enabled: true, device: null, identity: { email: "a@b.c" } }],
      [{ id: "bad", addedAt: 1, enabled: true, device: null, identity: null }],
    ],
    parse: registry((v) => v.logins),
  },
  "accounts.claude-order": {
    store: "claude-accounts",
    pick: (s) => s.devices,
    samples: [{ local: { order: ["default"], defaultEnabled: false } }, { local: { order: ["l-0000000a", "default"] } }, { "Bad Device": { order: [] } }],
    parse: registry((v) => v.devices),
  },
  "accounts.pool-keeper": { store: "claude-pool", pick: (s) => s.keeper.value, parse: pooled((d) => d.keeper.value) },
  "accounts.pool-order": { store: "claude-pool", pick: (s) => s.order.value, samples: [["l-0000000a", "l-0000000b"], ["bad"]], parse: pooled((d) => d.order.value) },
  "accounts.pool-logins": {
    store: "claude-pool",
    pick: (s) => s.logins,
    samples: [{ "l-0000000a": POOL_LOGIN }, { "l-0000000a": { ...POOL_LOGIN, pin: { value: "dev-b", at: 2, by: "dev-a" } } }, { bad: POOL_LOGIN }, { "l-0000000b": { addedAt: 1 } }],
    parse: pooled((d) => d.logins),
  },
};
