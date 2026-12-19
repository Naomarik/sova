// The owners' readers for this screen's settings.
import { VOICE_CATALOG, voiceOf } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
// Every model in the owner's catalogue: one the declaration doesn't list would be in force there and not here.
  "voice.model": { store: "voice-settings", pick: (s) => s.activeModel ?? "ggml-large-v3-turbo-q5_0", docs: VOICE_CATALOG.map((m) => ({ version: 1, models: {}, devices: {}, activeModel: m.id })) },
  "voice.device-settings": {
    store: "voice-settings",
    pick: (s) => s.devices,
    samples: [
      { "0123abcd-ef": { label: "Phone", app: true, lastSeenAt: 5, perModel: { "ggml-large-v3-turbo-q5_0": { settings: { beamSize: 4, prompt: "none" }, source: "chosen", updatedAt: 1, previous: null } } } },
      { "bad id!": { label: "x", perModel: {} } },
      { "abcdefgh": null, "abcdefgi": { label: 5, perModel: { m: { settings: { beamSize: 99 } } } } },
    ],
    parse: (_raw, doc) => voiceOf(doc).devices,
  },
};
