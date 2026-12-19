// The owners' readers for this screen's settings.
import { SETS, keyboardSetsOf } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "keyboard.set": { store: "browser-keyboard-set", pick: (s) => s, samples: ['{"id":"work","name":"Work"}', '{"id":"work"}', "null", "[1]"] },
  "keyboard.sets": {
    store: "keyboard-sets",
    pick: (s) => s.sets,
    samples: SETS,
    parse: (_raw, doc) => keyboardSetsOf(doc).sets,
    // A version 1 file (never released): read as revision 0, its set in force Sova-wide ignored.
    docs: [{ version: 1, active: "work", sets: SETS[0] }, { version: 3, revision: 1, sets: SETS[0] }, { version: 2, revision: -1, sets: SETS[0] }],
  },
};
