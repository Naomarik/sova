// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/voice/voice-devices-test-fixtures.ts": { why: "the voice tests' fixtures (a module the unit and integration tests load), never run by Sova" },
};
