/**
 * Settings → Overseer's named states for rule R1's render check: the states the kit's own (read, reading, read
 * failed, save failed, saving, saved in part, saved with notes) don't reach — the live count line, the notes clash and
 * over-limit warnings, the explorer's loading/failed, unchecked and needs-model lines, an invalid number keeping what
 * was typed and its rule's own label, an open quick-action row with its invalid label, an empty action and the over-12
 * warning. The live screen has none of these overrides.
 */
import type { FormBinding } from "../../shared/settings-kit";
import type { OverseerAutonomy, OverseerSettingsInfo } from "../../shared/protocol";
import { DEFAULT_CAPS, DEFAULT_PAIR_NOTES, DEFAULT_QUICK_ACTIONS, defaultExplorer } from "../../shared/overseer-limits";
import { setOverseerOverride, type OverseerOverride } from "./overseer-state";
import { bindQuickActionPart } from "./overseer-quick-actions-form";

const AUTONOMY: OverseerAutonomy = { running: 2, cap: 10, permits: [] };

const INFO: OverseerSettingsInfo = {
  settings: {
    version: 2,
    model: null,
    thinking: null,
    extraSystemPrompt: "",
    proactivity: "badge",
    quickActions: DEFAULT_QUICK_ACTIONS.map((a) => ({ ...a })),
    caps: { ...DEFAULT_CAPS },
    explorer: defaultExplorer(),
    autoResume: true,
    pairNotesEachWay: DEFAULT_PAIR_NOTES,
  },
  defaults: { quickActions: DEFAULT_QUICK_ACTIONS.map((a) => ({ ...a })), caps: { ...DEFAULT_CAPS }, explorer: defaultExplorer(), pairNotesEachWay: DEFAULT_PAIR_NOTES },
  file: "/home/proof/.pi/agent/sova/overseer.json",
};

const formOf = (forms: readonly FormBinding<any>[]): FormBinding<any> => forms.find((f) => f.label === "Overseer") ?? forms[0]!;
const fieldOf = (form: FormBinding<any>, id: string) =>
  form.field(id as never) as unknown as { pick(v: unknown): void; input(raw: string): void; value(): unknown };

interface Named {
  shows: readonly string[];
  override?: OverseerOverride;
  edit?(forms: readonly FormBinding<any>[]): void | Promise<void>;
}

function state(spec: Named) {
  return {
    shows: spec.shows,
    async enter(ctx: { forms: readonly FormBinding<any>[] }) {
      setOverseerOverride({
        info: INFO,
        autonomy: AUTONOMY,
        delegateLoading: false,
        delegateFailed: false,
        delegateOptionsFailed: false,
        explorerLoading: null,
        explorerUnchecked: false,
        explorerNeeds: false,
        notesIssue: null,
        ...spec.override,
      });
      await spec.edit?.(ctx.forms);
      return {};
    },
  };
}

const QUICK_ACTIONS = "overseer.quick-actions";

export const OVERSEER_STATES: Readonly<Record<string, ReturnType<typeof state>>> = {
  running: state({ shows: ["overseer.running-now"], override: { autonomy: AUTONOMY } }),
  "notes-clash": state({
    shows: ["overseer.notes#clash"],
    override: { notesIssue: "clash" },
  }),
  "notes-over-limit": state({
    shows: ["overseer.notes#over-limit"],
    override: { notesIssue: "over-limit" },
  }),
  "pair-notes-invalid": state({
    shows: ["overseer.pair-notes"],
    edit: (forms) => fieldOf(formOf(forms), "overseer.pair-notes").input("abc"),
  }),
  "explorer-loading": state({
    shows: ["overseer.explorer#loading"],
    override: { explorerLoading: "loading", delegateLoading: true },
  }),
  "explorer-failed": state({
    shows: ["overseer.explorer#loading"],
    override: {
      explorerLoading: "failed",
      delegateFailed: true,
      explorerSaved: { backend: "claude-code", model: "claude-opus-5-5", effort: "medium" },
    },
  }),
  "explorer-unchecked": state({
    shows: ["overseer.explorer#options-unchecked"],
    override: { explorerUnchecked: true },
  }),
  "explorer-needs-model": state({
    shows: ["overseer.explorer#needs-model"],
    override: { explorerNeeds: true },
    edit: (forms) => fieldOf(formOf(forms), "overseer.explorer").pick({ backend: "claude-code", model: "", effort: "medium" }),
  }),
  "quick-action-open": state({
    shows: ["overseer.quick-actions", "overseer.quick-actions#row", "overseer.quick-actions#edit", "overseer.quick-actions#move"],
    override: { quickActionsOpen: ["get-moving"] },
  }),
  "quick-action-invalid": state({
    shows: ["overseer.quick-actions", "overseer.quick-actions#row", "overseer.quick-actions#edit", "overseer.quick-actions#move"],
    override: { quickActionsOpen: ["get-moving"] },
    edit: (forms) => {
      const form = formOf(forms) as unknown as FormBinding<typeof QUICK_ACTIONS>;
      const part = bindQuickActionPart(form, "get-moving", "label", 0);
      part.input("");
    },
  }),
  "quick-action-empty": state({
    shows: ["overseer.quick-actions#row"],
    override: { quickActionsOpen: [] },
    edit: (forms) => fieldOf(formOf(forms), QUICK_ACTIONS).pick([{ id: "empty-1", label: "", description: "", prompt: "" }]),
  }),
  "quick-actions-over-12": state({
    shows: ["overseer.quick-actions#too-many"],
    override: { quickActionsOpen: [] },
    edit: (forms) =>
      fieldOf(formOf(forms), QUICK_ACTIONS).pick(Array.from({ length: 13 }, (_, i) => ({ id: `many-${i}`, label: `Action ${i + 1}`, description: "", prompt: "Go." }))),
  }),
};
