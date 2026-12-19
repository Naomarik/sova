// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/decide-routes.ts": { why: "Settings → Decisions' own GET and PUT", only: ["settings: readDecisionSettings(),", "const stored = readDecisionSettings();"] },
  "server/attention-signals-wiring.ts": { why: "hands decisionSettings to the attention signals and merge follow-ups, declared", only: ["settings: decisionSettings,"] },
  "server/message-labeller-wiring.ts": { why: "hands decisionSettings to the message labeller, declared", only: ["settings: decisionSettings,"] },
};
