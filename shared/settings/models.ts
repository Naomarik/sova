/**
 * Settings → Models: which providers and models may be used at all, and which of those subagents may be
 * given (pi-config's `model-policy.json`, a contract with its model-policy and subagents extensions, synced
 * with Settings by Mesh), and how many requests each provider may have at once on this device (pi-config's
 * `provider-limits.json`), and the user's own instructions for a model's chats and workers (Sova's
 * `model-instructions.json`, server/model-instructions.ts). Every place reads the policy again at its next use: a model that is off is refused
 * everywhere, and a session already on it asks to switch before its next message.
 */
import type { ModelInstructions } from "../model-instructions";
import { LIMIT_RULE } from "../provider-limits";
import { action, fact, screen, setting } from "./decl-runtime";
import type { Followers } from "./declare";

/** Every place that runs a model or lists one, each reading the policy at its next use. */
const RUNS: Followers = [
  {
    context: "models",
    when: "next-message",
    note: "a chat's model: one that is off is refused before its next message, and pickers leave it out",
    by: ["server/chat-manager.ts", "server/sessions-configure.ts", "server/default-start.ts", "server/session-profile-routes.ts", "pi-config/extensions/model-policy/index.ts", "pi-config/extensions/command-palette/index.ts"],
  },
  { context: "workers", when: "next-worker", note: "a worker's model", by: ["pi-config/extensions/subagents/index.ts", "server/playbook-runs/env.ts", "server/harness/pi/modes.ts"] },
  // A team's roles and members are checked against the policy at each team action (tupleCheck, policyOutcome).
  { context: "teams", when: "next-worker", note: "a team's coordinator, monitor and members: one whose model is off runs on its fallback, or is refused", by: ["pi-config/extensions/subagents/index.ts"] },
  // Two gates: the start sites (default-start.ts startOnDefault, session-profile-routes.ts applyProfile) put a new chat on
  // the default profile only when its model may run (modelDenial), and the chat's own model switch refuses it again
  // (server/chat-manager.ts setModelRef, and its profile pick check). Else the chat starts on none.
  { context: "new-chats", when: "next-new-chat", note: "a new chat on a default profile whose model is off starts on no profile instead", by: ["server/default-start.ts", "server/session-profile-routes.ts", "server/chat-manager.ts"] },
  { context: "accounts", when: "at-once", note: "a key's row: the models it opens that are on", by: ["server/provider-keys.ts"] },
  { context: "decisions", when: "next-check", note: "the fallback model", by: ["server/decide-runtime.ts"] },
  { context: "summaries", when: "next-message", note: "the memory summarizer and the summary line's chain", by: ["server/memory/chat.ts", "pi-config/extensions/topic-outline/summarizers/policy-gate.ts"] },
  { context: "titles", when: "next-sweep", note: "the title models", by: ["server/app.ts"] },
  { context: "overseer", when: "next-turn", note: "its model and its idea explorer", by: ["server/overseer.ts"] },
  { context: "merge-queue", when: "next-landing", note: "its checks' and merge thread's models", by: ["server/merge-queue/models.ts"] },
  { context: "project-assistant", when: "next-message", note: "whether its model is ready", by: ["server/project-assistant-ready.ts"] },
  { context: "open-chats", when: "next-message", note: "a design run's model choices", by: ["server/design/setup.ts", "server/design/coordinator.ts", "server/design/describe.ts", "server/design/batch.ts"] },
  { context: "open-chats", when: "next-message", note: "describing an image for a model that can't see", by: ["pi-config/extensions/vision-delegate/index.ts"] },
];
/**
 * A model turned off alone reaches every place a provider turned off does but a key's row on Settings → Accounts,
 * which says only whether its provider is on (server/provider-keys.ts providerEnabled).
 */
const [RUNS_FIRST, ...RUNS_REST] = RUNS;
const RUNS_BUT_ROWS: Followers = [RUNS_FIRST, ...RUNS_REST.filter((f) => f.context !== "accounts")];
/** What subagents may be given: every place that starts a worker. */
const WORKERS: Followers = [
  { context: "workers", when: "next-worker", note: "a worker's model, discovery and spawn", by: ["pi-config/extensions/subagents/index.ts", "server/playbook-runs/env.ts", "server/overseer.ts", "server/harness/pi/modes.ts"] },
  { context: "teams", when: "next-worker", note: "a team's coordinator, monitor and members: one whose model is off for subagents runs on its fallback, or is refused", by: ["pi-config/extensions/subagents/index.ts"] },
  { context: "open-chats", when: "next-message", note: "a design run's model choices: a provider or model barred for workers is refused, and the Setup card and design_models leave it out", by: ["server/design/setup.ts"] },
];

/**
 * The policy is read whole: a list it can't read makes every list empty. While model-policy.json is missing (or isn't
 * JSON at all), the older helper settings file is read in its place (server/model-policy.ts readModelPolicy), its
 * bare lists meaning "not for workers": its value is inherited.
 */
const LEGACY = "the older helper settings file (subagents/settings.json), read while model-policy.json is missing";
const list = (id: string, label: string, searchLabel: string, key: string, words: readonly string[], followers: Followers, oldKeys?: { key: string; while: { key: string; equals: undefined } }[]) =>
  setting<string[]>({
    id,
    kind: "list",
    label,
    searchLabel,
    words: ["model policy", ...words],
    default: [],
    ownerParse: true,
    store: "model-policy",
    key,
    ...(oldKeys ? { oldKeys } : {}),
    resolves: { inherited: LEGACY },
    save: "staged",
    followers,
  });

/** A file with no subagent lists is the old shape, whose bare lists meant "not for workers". */
const oldShape = (bare: string, other: string) => [{ key: bare, while: { key: other, equals: undefined } }];

export const MODELS = screen("models", {
  "models.providers-off": list("models.providers-off", "Enable <provider>", "Turn providers on or off", "disabledProviders", ["provider", "turn off"], RUNS),
  "models.models-off": list("models.models-off", "Enable <model>", "Turn models on or off", "disabledModels", ["model", "turn off"], RUNS_BUT_ROWS),
  "models.subagent-providers-off": list(
    "models.subagent-providers-off",
    "Allow subagents to use <provider>",
    "Providers subagents may use",
    "subagentDisabledProviders",
    ["subagents", "workers"],
    WORKERS,
    oldShape("disabledProviders", "subagentDisabledModels"),
  ),
  "models.subagent-models-off": list(
    "models.subagent-models-off",
    "Allow subagents to use <model>",
    "Models subagents may use",
    "subagentDisabledModels",
    ["subagents", "workers"],
    WORKERS,
    oldShape("disabledModels", "subagentDisabledProviders"),
  ),
  "models.request-limits": setting<Record<string, number>>({
    id: "models.request-limits",
    kind: "composite",
    label: "At once",
    words: ["requests at once", "rate limit", "concurrency"],
    rule: LIMIT_RULE,
    // The gate's own defaults (pi-config/extensions/provider-limits/gate.ts DEFAULT_PROVIDER_LIMITS), while the file is missing or can't be read.
    default: { zai: 5, "ollama-cloud": 10 },
    ownerParse: true,
    store: "provider-limits",
    key: "limits",
    save: "staged",
    followers: [
      {
        context: "models",
        when: "next-request",
        note: "requests to each provider on this device, chats and workers alike",
        by: ["pi-config/extensions/provider-limits/index.ts", "pi-config/extensions/provider-limits/stream.ts", "server/decide-llm.ts", "server/chat-manager.ts"],
      },
    ],
  }),
  // Each text's own rule names its model (shared/model-instructions.ts modelInstructionsRule), so no one rule stands here.
  "models.instructions": setting<ModelInstructions["models"]>({
    id: "models.instructions",
    kind: "composite",
    label: "Instructions",
    searchLabel: "Instructions per model",
    words: ["custom instructions", "main chat", "subagents", "workers", "system prompt"],
    default: {},
    ownerParse: true,
    store: "model-instructions",
    key: "models",
    save: "staged",
    followers: [
      { context: "open-chats", when: "next-turn", note: "the Main chat text of the model the user's own chat runs on; Sova's own chats get none", by: ["server/harness/pi/model-instructions.ts"] },
      { context: "workers", when: "next-worker", note: "the Subagents text of the model the worker runs on, taken as it starts or is resumed", by: ["server/chat-manager.ts"] },
      { context: "teams", when: "next-worker", note: "the same text for a team's coordinator, monitor and members", by: ["server/chat-manager.ts"] },
    ],
  }),
  "models.check-ollama": action({
    id: "models.check-ollama",
    label: "Check Now",
    searchLabel: "Check Ollama Cloud's list",
    words: ["Ollama Cloud", "model list", "new models"],
    effects: [{ context: "models", when: "at-once", note: "Ollama Cloud's list checked now, and the model list reloaded everywhere", by: ["server/app.ts"] }],
  }),
  "models.check-fireworks": action({
    id: "models.check-fireworks",
    label: "Check Now",
    searchLabel: "Check Fireworks' models",
    words: ["Fireworks", "key", "models this key can use"],
    effects: [{ context: "models", when: "at-once", note: "which Fireworks models this key can use, checked now", by: ["server/fireworks/routes.ts"] }],
  }),
  "models.ollama-check": fact({ id: "models.ollama-check", label: "Ollama Cloud's list check", words: ["checked", "new", "retired"], source: "probe" }),
  "models.fireworks-check": fact({ id: "models.fireworks-check", label: "Fireworks' check", words: ["not available with this key"], source: "probe" }),
  "models.list": fact({ id: "models.list", label: "Models", words: ["providers", "credentials"], source: "probe" }),
});
