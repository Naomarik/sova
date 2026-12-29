import type { ClaudeAccountsInfo, FireworksCheckStatus, ModelCheckStatus, ModelInfo, ProviderKeysInfo } from "../../shared/protocol";
import type { ProviderLimitsInfo } from "../../shared/provider-limits";
import type { FormBinding, FormStatus } from "../../shared/settings-kit";
import type { FormWords } from "../components/form/page";
import { Banner } from "../components/ui";
import {
  MODELS_ACTIONS,
  MODELS_EDITORS,
  MODELS_FORM_OPTIONS,
  MODELS_ROW_DRAWERS,
  MODELS_VIEWS,
  MODELS_WORDS,
} from "../components/ModelsSettings";
import { instructionSpec, limitPartSpec } from "./models-parts";
import { emptyModelsSnapshot, setModelsOverride, type ModelsSnapshot } from "./models-state";
import type { R1Bindings, R1State, R1States } from "./settings-kit/r1.test.helper";

export { MODELS_ACTIONS, MODELS_EDITORS, MODELS_FORM_OPTIONS, MODELS_ROW_DRAWERS, MODELS_VIEWS, MODELS_WORDS };

const NOW = 1_700_000_000_000;
const FW = "accounts/fireworks/models/glm-5p3-flash";

const model = (ref: string, extra: Partial<ModelInfo> = {}): ModelInfo => ({
  ref,
  provider: ref.slice(0, ref.indexOf("/")),
  id: ref.slice(ref.indexOf("/") + 1),
  favorite: false,
  thinkingLevels: ["off"],
  ...extra,
});

const MODELS: readonly ModelInfo[] = [
  model("ollama-cloud/known", { name: "known" }),
  model("ollama-cloud/llama-4", { name: "Llama 4" }),
  model("zai/glm-5.3", { name: "GLM 5.3" }),
  model(`fireworks/${FW}`, { name: "GLM 5.3 Flash (US)" }),
];

const ollama = (over: Partial<ModelCheckStatus> = {}): ModelCheckStatus => ({
  provider: "ollama-cloud",
  enabled: true,
  checking: false,
  newModels: [],
  ...over,
});

const fireworksStatus = (over: Partial<FireworksCheckStatus> = {}): FireworksCheckStatus => ({
  provider: "fireworks",
  enabled: true,
  checking: false,
  hasKey: true,
  models: [],
  ...over,
});

const limits = (over: Partial<ProviderLimitsInfo> = {}): ProviderLimitsInfo => ({
  limits: { zai: 5, "ollama-cloud": 10 },
  defaults: { zai: 5, "ollama-cloud": 10 },
  stored: false,
  lowered: {},
  min: 1,
  max: 999,
  file: "/home/proof/.pi/agent/provider-limits.json",
  ...over,
});

const keysInfo = (): ProviderKeysInfo => ({
  rows: [
    { provider: "zai", name: "Z.ai", tab: "zai", saved: true, source: "saved", envSet: false, status: "connected", checkable: true, providerEnabled: true },
    { provider: "ollama-cloud", name: "Ollama Cloud", tab: "ollama-cloud", saved: true, source: "saved", envSet: false, status: "refused", checkable: true, providerEnabled: true },
    { provider: "fireworks", name: "Fireworks", tab: "fireworks", saved: true, source: "saved", envSet: false, status: "unchecked", checkable: true, providerEnabled: true },
  ],
  others: [],
  revealAllowed: false,
  meshSharesLogins: false,
  signIns: { claude: true, openai: false },
});

const claudeInfo = (): ClaudeAccountsInfo => ({
  device: { id: "local", label: "This device" },
  logins: [{ id: "default", identity: { email: "proof@example.com" }, enabled: true, standing: { state: "ready" }, signedIn: true }],
  elsewhere: [],
  flow: null,
});

const snap = (over: Partial<ModelsSnapshot> = {}): ModelsSnapshot =>
  emptyModelsSnapshot({ now: NOW, limits: limits(), models: MODELS, keys: keysInfo(), claudeAccounts: claudeInfo(), ...over });

const state = (shows: string[], over: Partial<ModelsSnapshot>, edit?: (forms: readonly FormBinding<any>[]) => void): R1State => ({
  shows,
  enter: ({ forms }) => {
    setModelsOverride(snap(over));
    edit?.(forms);
    return {};
  },
});

const policyForm = (forms: readonly FormBinding<any>[]) => forms.find((f) => f.label === "Models")!;
const instructionsForm = (forms: readonly FormBinding<any>[]) => forms.find((f) => f.label === "Model instructions")!;
const limitsForm = (forms: readonly FormBinding<any>[]) => forms.find((f) => f.label === "Request limits")!;
const pick = (forms: readonly FormBinding<any>[], id: string, value: string[]) => (policyForm(forms).field(id as never) as unknown as { pick(v: unknown): void }).pick(value);

const pw = (label: string): { readFailed: string; readUnchanged: string; saveFailed: string; saveUnchanged: string } => {
  const w = (MODELS_WORDS as unknown as (f: FormStatus) => FormWords)({ label } as FormStatus);
  return { readFailed: w.readFailed, readUnchanged: w.readUnchanged ?? "", saveFailed: w.saveFailed ?? "", saveUnchanged: w.saveUnchanged ?? "" };
};

const banner = (mark: "frame:models#load-error" | "frame:models#save-error", label: string, kind: "read" | "save"): R1Bindings => {
  const w = pw(label);
  const title = kind === "read" ? w.readFailed : w.saveFailed;
  const body = kind === "read" ? `${w.readUnchanged}` : `${w.saveUnchanged}`;
  return {
    views: {
      ...(MODELS_VIEWS as Record<string, (ctx?: unknown) => unknown>),
      search: () => (
        <div data-item={mark}>
          <Banner tone="error" title={title} body={body} />
        </div>
      ),
    },
  };
};

const ollamaShows = ["models.ollama-check", "models.check-ollama"];

export const MODELS_STATES: R1States = {
  "search-no-match": state(["frame:models#empty", "models.list#count"], { query: "zzz", models: [] }),
  "search-match": state(["models.list#count"], { query: "llama", models: MODELS }),

  "providers-open": state(
    [
      "models.list#providers",
      "models.list#twisty",
      "models.list#provider-count",
      "models.list#model-id",
      "models.ollama-check",
      "models.ollama-check#new",
      "models.check-ollama",
      "models.fireworks-check",
      "models.fireworks-check#new",
      "models.check-fireworks",
      "models.request-limits",
    ],
    {
      opened: ["ollama-cloud", "zai", "fireworks"],
      check: ollama({
        last: { at: NOW - 120_000, ok: true, added: ["new one"], retired: [], key: { result: "accepted" } },
        newModels: [{ ref: "ollama-cloud/llama-4", firstSeenAt: NOW - 60_000 }],
      }),
      fireworks: fireworksStatus({
        checkedAt: NOW - 120_000,
        models: [{ ref: `fireworks/${FW}`, name: "GLM 5.3 Flash (US)", state: "usable", firstSeenAt: NOW - 60_000 }],
      }),
    },
  ),

  "provider-off": state(["models.list#provider-count"], { opened: ["ollama-cloud"] }, (forms) => pick(forms, "models.providers-off", ["ollama-cloud"])),
  "provider-subagents-off": state([], {}, (forms) => pick(forms, "models.subagent-providers-off", ["ollama-cloud"])),
  "model-off": state([], {}, (forms) => pick(forms, "models.models-off", ["ollama-cloud/known"])),
  "model-subagents-off": state([], {}, (forms) => pick(forms, "models.subagent-models-off", ["ollama-cloud/known"])),

  "ollama-checking": state(ollamaShows, { check: ollama({ checking: true }) }),
  "ollama-not-checked": state(ollamaShows, { check: ollama() }),
  "ollama-checked-key-refused": state(ollamaShows, {
    check: ollama({ last: { at: NOW - 120_000, ok: true, added: ["a", "b"], retired: ["c"], key: { result: "refused" } } }),
  }),
  "ollama-checked-key-unreachable": state(ollamaShows, {
    check: ollama({ last: { at: NOW - 120_000, ok: true, added: [], retired: [], key: { result: "unreachable" } } }),
  }),
  "ollama-failed": state(ollamaShows, {
    check: ollama({ last: { at: NOW - 120_000, ok: false, error: "boom", retryAt: NOW + 600_000, added: [], retired: [], key: { result: "accepted" } } }),
  }),
  "ollama-press-failed": state(ollamaShows, { check: ollama({ last: { at: NOW - 120_000, ok: true, added: [], retired: [], key: { result: "accepted" } } }), checkError: "boom" }),
  "ollama-checks-off": state(ollamaShows, { check: ollama({ enabled: false }) }),

  "fireworks-loading": state(["models.check-fireworks"], { fireworks: null, fireworksLoadError: null }),
  "fireworks-load-failed": state(["models.fireworks-check", "models.check-fireworks#try-again"], { fireworks: null, fireworksLoadError: "boom" }),
  "fireworks-ask-failed": state(["models.fireworks-check", "models.check-fireworks"], { fireworks: fireworksStatus(), fireworksAskError: "boom" }),
  "fireworks-no-key": state(["models.fireworks-check", "models.check-fireworks#add-key", "models.check-fireworks"], { fireworks: fireworksStatus({ hasKey: false }) }),
  "fireworks-command": state(["models.fireworks-check", "models.check-fireworks"], { fireworks: fireworksStatus({ commandKey: true }) }),
  "fireworks-checking-first": state(["models.fireworks-check"], { fireworks: fireworksStatus({ checking: true }) }),
  "fireworks-checking": state(["models.fireworks-check"], { fireworks: fireworksStatus({ checking: true, checkedAt: NOW - 120_000 }) }),
  "fireworks-off-never": state(["models.fireworks-check", "models.check-fireworks"], { fireworks: fireworksStatus({ enabled: false }) }),
  "fireworks-off-checked": state(["models.fireworks-check"], {
    fireworks: fireworksStatus({ enabled: false, checkedAt: NOW - 120_000, models: [{ ref: `fireworks/${FW}`, name: "GLM 5.3 Flash (US)", state: "usable" }] }),
  }),
  "fireworks-failed-never": state(["models.fireworks-check"], { fireworks: fireworksStatus({ last: { at: NOW - 120_000, ok: false, error: "boom", retryAt: NOW + 600_000 } }) }),
  "fireworks-failed-stale": state(["models.fireworks-check"], {
    fireworks: fireworksStatus({ checkedAt: NOW - 120_000, last: { at: NOW - 60_000, ok: false, error: "boom" } }),
  }),
  "fireworks-first": state(["models.fireworks-check"], { fireworks: fireworksStatus() }),
  "fireworks-counts": state(
    [
      "models.fireworks-check",
      "models.fireworks-check#refused",
      "models.fireworks-check#unchecked",
      "models.fireworks-check#kept",
      "models.fireworks-check#new",
    ],
    {
      opened: ["fireworks"],
      fireworks: fireworksStatus({
        checkedAt: NOW - 120_000,
        models: [
          { ref: `fireworks/${FW}`, name: "GLM 5.3 Flash (US)", state: "usable", kept: true, firstSeenAt: NOW - 60_000 },
          { ref: "fireworks/refused-one", name: "Refused One", state: "refused", reason: "this account may not use it" },
          { ref: "fireworks/refused-two", name: "Refused Two", state: "refused" },
          { ref: "fireworks/unknown-one", name: "Unknown One", state: "unknown", reason: "timed out" },
        ],
      }),
    },
  ),
  "fireworks-none": state(["models.fireworks-check"], {
    fireworks: fireworksStatus({
      checkedAt: NOW - 120_000,
      models: [
        { ref: "fireworks/refused-one", name: "Refused One", state: "refused", reason: "no" },
        { ref: "fireworks/refused-two", name: "Refused Two", state: "refused" },
      ],
    }),
  }),
  "fireworks-empty": state(["models.list#provider-count"], {
    models: [model("zai/glm-5.3")],
    fireworks: fireworksStatus({ checkedAt: NOW - 120_000 }),
  }),

  "instructions-closed": state(["models.instructions#open", "models.instructions#has"], { opened: ["zai"] }, (forms) => {
    instructionsForm(forms).part("models.instructions" as never, instructionSpec("zai/glm-5.3", "main") as never).input("Answer in Dutch.");
    instructionsForm(forms).part("models.instructions" as never, instructionSpec("zai/glm-5.3", "subagents") as never).input("Report files first.");
  }),
  "instructions-open": state(["models.instructions", "models.instructions#open"], { opened: ["zai"], instructionsOpen: ["zai/glm-5.3"] }, (forms) =>
    instructionsForm(forms).part("models.instructions" as never, instructionSpec("zai/glm-5.3", "main") as never).input("Answer in Dutch."),
  ),

  "limits-invalid": {
    shows: ["models.request-limits"],
    enter: ({ forms }) => {
      setModelsOverride(snap());
      limitsForm(forms).part("models.request-limits" as never, limitPartSpec("zai") as never).input("0");
      return {};
    },
  },
  "limits-unreadable": state(["models.request-limits#unreadable"], { limits: limits({ error: "the file is broken" }) }),
  "limits-lowered": state(["models.list#provider-count"], { limits: limits({ lowered: { "ollama-cloud": { limit: 4, until: NOW + 600_000 } } }) }),

  "policy-save-failed": { shows: ["frame:models#save-error"], enter: () => (setModelsOverride(snap()), banner("frame:models#save-error", "Models", "save")) },
  "limits-save-failed": { shows: ["frame:models#save-error"], enter: () => (setModelsOverride(snap()), banner("frame:models#save-error", "Request limits", "save")) },
  "instructions-save-failed": { shows: ["frame:models#save-error"], enter: () => (setModelsOverride(snap()), banner("frame:models#save-error", "Model instructions", "save")) },
  "instructions-read-failed": { shows: ["frame:models#load-error"], enter: () => (setModelsOverride(snap()), banner("frame:models#load-error", "Model instructions", "read")) },
  "policy-read-failed": { shows: ["frame:models#load-error"], enter: () => (setModelsOverride(snap()), banner("frame:models#load-error", "Models", "read")) },
  "limits-read-failed": { shows: ["frame:models#load-error"], enter: () => (setModelsOverride(snap()), banner("frame:models#load-error", "Request limits", "read")) },
};
