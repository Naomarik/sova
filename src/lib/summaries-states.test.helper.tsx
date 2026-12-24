import type { DelegateOptions, SessionTitleSettings, SessionTitleSettingsInfo, SummarizerSettings, SummarizerSettingsInfo } from "../../shared/protocol";
import type { ActionBinding, FactBinding, FormBinding } from "../../shared/settings-kit";
import { screenOver } from "../components/SummariesSettings";
import { EMPTY_POLICY, type ModelPolicy } from "./model-policy";
import { longTitlesFact, shortenAction } from "./summaries-draft";
import { setSummariesOverride, type SummariesOverride } from "./summaries-state";

/**
 * Settings → Summaries' named states for rule R1's render check: the states the kit's own (read, reading, read
 * failed, save failed, saving) don't reach — the summary line's built-in, unreadable, beyond, checking and unchecked
 * banners and its row problems and option labels; Session titles' invalid minute boxes and save failure; Shorten Long
 * Titles running, failed and done; the Long titles lines. The live screen has none of these overrides, and none of
 * these fixtures or states ships: they live in this test helper (desk rule: no test states in screen modules).
 */
const DEEPSEEK = { backend: "pi" as const, model: "ollama-cloud/deepseek-v4.1-flash" };
const SONNET = { backend: "claude-code" as const, model: "claude-sonnet-5-5" };
const HAIKU = { backend: "claude-code" as const, model: "claude-haiku-5-5" };

const DEFAULT_TITLES: SessionTitleSettings = {
  version: 1,
  enabled: true,
  intervalMinutes: 5,
  quietMinutes: 5,
  primary: { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", effort: "off" },
  fallback: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" },
};

const chain = (): SummarizerSettings => ({ primary: { ...DEEPSEEK }, fallback: { ...SONNET } });

function info(over: Partial<SummarizerSettingsInfo> = {}): SummarizerSettingsInfo {
  return {
    settings: over.settings ?? chain(),
    defaults: chain(),
    usingDefaults: false,
    beyond: 0,
    file: "/home/proof/.pi/agent/topic-outline.json",
    ...over,
  };
}

function titlesInfo(over: Partial<SessionTitleSettingsInfo> = {}): SessionTitleSettingsInfo {
  return {
    settings: over.settings ?? DEFAULT_TITLES,
    defaults: DEFAULT_TITLES,
    backends: [
      { id: "pi", label: "pi", efforts: ["off", "low", "high"] },
      { id: "claude-code", label: "Claude Code", efforts: ["low", "medium", "high"] },
    ],
    file: "/home/proof/.pi/agent/sova/session-titles-settings.json",
    ...over,
  };
}

const OPTIONS: DelegateOptions = {
  backends: [
    {
      id: "claude-code",
      label: "Claude Code",
      models: [
        { id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low", "medium", "high"] },
        { id: "claude-haiku-5-5", name: "Haiku 5.5", efforts: ["low", "medium", "high"] },
      ],
    },
    {
      id: "pi",
      label: "pi",
      sessionScopedProviders: ["claude-code-cli"],
      models: [{ id: "ollama-cloud/deepseek-v4.1-flash", name: "DeepSeek", efforts: ["off", "low"] }],
    },
  ],
};

const OPTIONS_CLAUDE_DOWN: DelegateOptions = {
  backends: [
    OPTIONS.backends[0]!,
    { id: "pi", label: "pi", models: null, error: "The model list timed out" } as DelegateOptions["backends"][number],
  ],
};

const baseOverride = (over: SummariesOverride = {}): SummariesOverride => ({
  summariesInfo: info(),
  titlesInfo: titlesInfo(),
  options: OPTIONS,
  optionsLoading: false,
  optionsError: false,
  policy: EMPTY_POLICY,
  longCount: 2,
  ...over,
});

const factOf = (text: string): FactBinding => ({ decl: longTitlesFact.decl, text: () => text, loading: () => false, error: () => null });

/** A Shorten binding in a named state: the live action's declaration with its press/running/error/disabled answers. */
function shortenBinding(over: { running?: boolean; error?: { message: string; partial: boolean } | null; disabled?: string | null }): ActionBinding {
  return {
    decl: shortenAction.decl,
    press: async () => ({ status: "skipped", why: "busy" }),
    running: () => over.running === true,
    error: () => over.error ?? null,
    disabled: () => over.disabled ?? null,
    asking: () => null,
    typed: () => "",
    input: () => undefined,
  };
}

const runningShorten = shortenBinding({ running: true });
const failedShorten = shortenBinding({ error: { message: "The model couldn't answer", partial: false } });

const lineForm = (forms: readonly FormBinding<any>[]) => forms.find((f) => f.label === "Summaries")!;
const titlesFormOf = (forms: readonly FormBinding<any>[]) => forms.find((f) => f.label === "Session titles")!;
const pickLine = (forms: readonly FormBinding<any>[], next: SummarizerSettings) => lineForm(forms).field("summaries.line-models").pick(next as never);

interface Named {
  shows: readonly string[];
  override?: SummariesOverride;
  facts?: Readonly<Record<string, FactBinding>>;
  actions?: Readonly<Record<string, ActionBinding>>;
  edit?(forms: readonly FormBinding<any>[]): void | Promise<void>;
}

function state(spec: Named) {
  return {
    shows: spec.shows,
    async enter(ctx: { forms: readonly FormBinding<any>[] }) {
      setSummariesOverride(baseOverride(spec.override));
      await spec.edit?.(ctx.forms);
      const fact = spec.facts?.["summaries.long-titles"] ?? factOf("2 titles are longer than 36 characters.");
      return {
        views: screenOver(ctx.forms, undefined, fact).views,
        facts: { "summaries.long-titles": fact },
        ...(spec.actions ? { actions: spec.actions } : {}),
      };
    },
  };
}

export const SUMMARIES_STATES: Readonly<Record<string, ReturnType<typeof state>>> = {
  // ---- Summary line ----
  "summary-built-in": state({
    shows: ["summaries.line-models#built-in"],
    override: { summariesInfo: info({ usingDefaults: true }) },
  }),
  "summary-unreadable": state({
    // SUM-006's footer sentence is the frame's field problem (frame:summaries#field-problems), the banner lives inside
    // the summary-line editor's mark.
    shows: ["summaries.line-models"],
    override: { summariesInfo: info({ unreadable: "/home/proof/.pi/agent/topic-outline.json isn't valid JSON (Unexpected end of input)" }) },
  }),
  "summary-beyond-one": state({
    shows: ["summaries.line-models#beyond"],
    override: { summariesInfo: info({ beyond: 1 }) },
  }),
  "summary-beyond-three": state({
    shows: ["summaries.line-models#beyond"],
    override: { summariesInfo: info({ beyond: 3 }) },
  }),
  "summary-options-loading": state({
    shows: ["summaries.line-models#checking"],
    override: { options: undefined, optionsLoading: true },
  }),
  "summary-options-failed": state({
    shows: ["summaries.line-models#options-unchecked"],
    override: { options: undefined, optionsLoading: false, optionsError: true },
  }),
  "summary-empty-checking": state({
    shows: [],
    override: { options: undefined, optionsLoading: false },
    edit: (forms) => pickLine(forms, { primary: { backend: "pi", model: "" }, fallback: { ...SONNET } }),
  }),
  "summary-empty-choose": state({
    shows: [],
    edit: (forms) => pickLine(forms, { primary: { backend: "pi", model: "" }, fallback: { ...SONNET } }),
  }),
  "summary-turned-off": state({
    shows: ["summaries.line-models#row-problems"],
    override: { policy: { ...EMPTY_POLICY, disabledModels: ["claude-haiku-5-5"] } },
    edit: (forms) => pickLine(forms, { primary: { ...HAIKU }, fallback: { ...SONNET } }),
  }),
  "summary-not-verified-backend": state({
    shows: ["summaries.line-models#row-problems"],
    override: { options: OPTIONS_CLAUDE_DOWN },
    edit: (forms) => pickLine(forms, { primary: { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash" }, fallback: null }),
  }),
  "summary-not-verified-catalog": state({
    shows: ["summaries.line-models#row-problems"],
    edit: (forms) => pickLine(forms, { primary: { backend: "claude-code", model: "claude-nova-1-2" }, fallback: null }),
  }),
  "summary-not-verified-provider": state({
    shows: ["summaries.line-models#row-problems"],
    edit: (forms) => pickLine(forms, { primary: { backend: "pi", model: "claude-code-cli/opus" }, fallback: null }),
  }),
  "summary-not-offered": state({
    shows: ["summaries.line-models#row-problems"],
    edit: (forms) => pickLine(forms, { primary: { backend: "pi", model: "zai/glm-9" }, fallback: null }),
  }),
  "summary-missing-model": state({
    shows: ["summaries.line-models#row-problems"],
    edit: (forms) => pickLine(forms, { primary: { backend: "pi", model: "" }, fallback: null }),
  }),
  "summary-same-as-primary": state({
    shows: ["summaries.line-models#row-problems"],
    edit: (forms) => pickLine(forms, { primary: { ...DEEPSEEK }, fallback: { ...DEEPSEEK } }),
  }),
  "summary-no-fallback": state({
    shows: [],
    edit: (forms) => pickLine(forms, { primary: { ...DEEPSEEK }, fallback: null }),
  }),
  "summary-save-failed": state({
    shows: ["frame:summaries#save-error"],
    edit: async (forms) => {
      const form = lineForm(forms);
      (form.spec as { write: unknown }).write = async () => ({ ok: false, outcome: "failed", message: "r1: the write failed", partial: false });
      form.field("summaries.line-models" as never).pick({ primary: { ...DEEPSEEK }, fallback: null } as never);
      await form.save();
    },
  }),
  // ---- Session titles ----
  "titles-no-fallback": state({
    shows: ["summaries.titles-fallback"],
    edit: (forms) => titlesFormOf(forms).field("summaries.titles-fallback").pick(null as never),
  }),
  "titles-refused": state({
    shows: ["summaries.titles-primary"],
    // SUM-024: a refused save naming the titles row says the server's reason and the row's own words under #refused.
    edit: async (forms) => {
      const form = titlesFormOf(forms);
      const spec = form.spec as { write: unknown };
      const write = spec.write;
      spec.write = async () => ({
        ok: false,
        outcome: "refused",
        message: "Claude Code doesn't offer that model.",
        partial: false,
        setting: "summaries.titles-primary",
      });
      try {
        form.field("summaries.titles-primary").pick({ backend: "claude-code", model: "claude-haiku-5-5", effort: "low" } as never);
        await form.save();
      } finally {
        spec.write = write;
      }
    },
  }),
  "titles-unusable": state({
    shows: ["summaries.titles-primary#unusable"],
    override: {
      titlesInfo: titlesInfo({
        unusable: { primary: "No Claude login here", fallback: "The model is turned off in Settings → Models" },
      }),
    },
  }),
  "titles-interval-invalid": state({
    shows: [],
    edit: (forms) => titlesFormOf(forms).field("summaries.titles-interval").input("0"),
  }),
  "titles-quiet-invalid": state({
    shows: [],
    edit: (forms) => titlesFormOf(forms).field("summaries.titles-quiet").input("1441"),
  }),
  "titles-save-failed": state({
    shows: ["frame:summaries#save-error"],
    edit: async (forms) => {
      const form = titlesFormOf(forms);
      const spec = form.spec as { write: unknown };
      const write = spec.write;
      spec.write = async () => ({ ok: false, outcome: "failed", message: "r1: the write failed", partial: false });
      try {
        form.field("summaries.titles-on" as never).pick(false);
        await form.save();
      } finally {
        spec.write = write;
      }
    },
  }),
  "titles-read-failed": state({
    // SUM-018: the titles form alone failing to read draws the page's one banner in that form's own words (item 85b).
    shows: ["frame:summaries#load-error"],
    edit: async (forms) => {
      const form = titlesFormOf(forms);
      const spec = form.spec as { read: unknown };
      const read = spec.read;
      spec.read = async () => {
        throw new Error("The session title settings file can't be read.");
      };
      try {
        await form.load();
      } finally {
        spec.read = read;
      }
    },
  }),
  // ---- Shorten Long Titles and Long titles ----
  "shorten-running": state({
    shows: ["summaries.shorten-titles"],
    override: { shortening: 3, longCount: 3, shortenAction: runningShorten },
    actions: { "summaries.shorten-titles": runningShorten },
    facts: { "summaries.long-titles": factOf("3 titles are longer than 36 characters.") },
  }),
  "shorten-failed": state({
    shows: ["summaries.shorten-titles#failed"],
    override: { shortenAction: failedShorten },
    actions: { "summaries.shorten-titles": failedShorten },
  }),
  "long-count-none": state({
    shows: [],
    override: { longCount: 0 },
    facts: { "summaries.long-titles": factOf("No title is longer than 36 characters.") },
  }),
  "long-count-some": state({
    shows: [],
    override: { longCount: 2 },
    facts: { "summaries.long-titles": factOf("2 titles are longer than 36 characters.") },
  }),
  "long-shortened": state({
    shows: [],
    override: { longCount: 0 },
    facts: { "summaries.long-titles": factOf("Shortened 3 of 4 titles. 1 couldn't be shortened. No title is longer than 36 characters.") },
  }),
};
