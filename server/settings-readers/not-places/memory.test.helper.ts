// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/mode.ts": { why: "the mode menu's answer: shows the memory choice new chats start on", only: ["readModeFile(), defaultMemoryChoice())"] },
};
