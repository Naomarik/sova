// The owners' readers for this screen's settings.
import { builtinHelpers, chosenDefault, legacyHelpers, libraryOf, mineOf } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "profiles.yours": {
    store: "session-profiles",
    pick: (s) => s.profiles,
    samples: [
      [{ id: "mine", label: "Mine", mode: "delegate", minorModes: ["align"], remove: ["web"], grant: ["sessions.read"], limits: { hops: 2 }, firstMessage: "hi", overseerMayStart: true }],
      [{ id: "a", label: "A" }, { id: "a", label: "B" }],
      [{ id: "default", label: "Mine" }],
      [{ id: "x", label: "X", minorModes: ["memory"] }],
      [{ id: "y", label: "Y", limits: { hops: 0 } }],
    ],
    parse: (_raw, doc) => mineOf(doc),
  },
  "profiles.helpers": {
    store: "subagent-profiles",
    pick: (s) => s.profiles,
    samples: [
      [{ ...builtinHelpers("claude"), id: "mine", name: "Mine" }],
      [{ ...builtinHelpers("openai"), id: "a", name: "A" }, { ...builtinHelpers("claude"), id: "a", name: "B" }],
      [{ id: "bad", name: "Bad" }],
    ],
    parse: (_raw, doc) => libraryOf(doc),
    // Only a library that is there and can't be read falls to the older files; an absent one is empty.
    inherited: (doc) => (doc !== undefined && libraryOf(doc) === undefined ? { value: legacyHelpers(), from: "the older helper files" } : undefined),
  },
  "profiles.default": { store: "default-profile", pick: (s) => s.profile, samples: ["mine", "off"], parse: (_raw, doc) => chosenDefault(doc) },
};
