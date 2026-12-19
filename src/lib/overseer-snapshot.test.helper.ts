/**
 * Settings → Overseer's stand-in sources for R1's named states and the screen's page tests: the screen's own views
 * and editor drawn over fixed server answers, never over the live reading (the live wiring is driven in
 * src/lib/overseer-live.test.ts). DOM-, Solid- and JSX-free.
 */
import type { OverseerAutonomy, OverseerSettingsInfo } from "../../shared/protocol";
import type { FormBinding } from "../../shared/settings-kit";
import { DEFAULT_CAPS, DEFAULT_PAIR_NOTES, DEFAULT_QUICK_ACTIONS, defaultExplorer } from "../../shared/overseer-limits";
import { bindQuickActionPart } from "./overseer-quick-actions-form";
import type { OverseerExplorerLoading, OverseerNotesIssue, OverseerSource } from "./overseer-screen";

export const AUTONOMY: OverseerAutonomy = { running: 2, cap: 10, permits: [] };

export const INFO: OverseerSettingsInfo = {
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

export const formOf = (forms: readonly FormBinding<any>[]): FormBinding<any> => forms.find((f) => f.label === "Overseer") ?? forms[0]!;
export const fieldOf = (form: FormBinding<any>, id: string) =>
  form.field(id as never) as unknown as { pick(v: unknown): void; input(raw: string): void; value(): unknown };

export interface NamedSpec {
  shows: readonly string[];
  info?: OverseerSettingsInfo | null;
  autonomy?: OverseerAutonomy | null;
  notesIssue?: OverseerNotesIssue;
  explorerLoading?: OverseerExplorerLoading;
  explorerUnchecked?: boolean;
  explorerNeeds?: boolean;
  delegateLoading?: boolean;
  delegateFailed?: boolean;
  quickActionsOpen?: readonly string[];
  edit?(forms: readonly FormBinding<any>[]): void | Promise<void>;
}

/** The stand-in source a named state draws over: the screen's own views and editor, over fixed server answers. */
export function snapshotSource(spec: NamedSpec, forms: readonly FormBinding<any>[]): OverseerSource {
  const form = formOf(forms);
  const open = new Set(spec.quickActionsOpen ?? []);
  const info = spec.info === undefined ? INFO : spec.info;
  const autonomy = spec.autonomy === undefined ? AUTONOMY : spec.autonomy;
  const loading = () => spec.explorerLoading ?? (spec.delegateFailed ? "failed" : spec.delegateLoading ? "loading" : null);
  const unchecked = () => spec.explorerUnchecked ?? false;
  return {
    form: () => form,
    info: () => info,
    autonomy: () => autonomy,
    delegateLoading: () => spec.delegateLoading ?? false,
    delegateFailed: () => spec.delegateFailed ?? false,
    optionsFailed: unchecked,
    notesIssue: () => spec.notesIssue ?? null,
    explorerLoading: loading,
    explorerUnchecked: unchecked,
    explorerNeeds: () => spec.explorerNeeds ?? false,
    quickActionsOpen: () => open,
    toggleQuickActionOpen: (id, isOpen) => {
      if (isOpen) open.add(id);
      else open.delete(id);
    },
    retryOptions: () => {},
  };
}

const QUICK_ACTIONS = "overseer.quick-actions";

export const OVERSEER_SNAPSHOTS: Readonly<Record<string, NamedSpec>> = {
  running: { shows: ["overseer.running-now"], autonomy: AUTONOMY },
  "notes-clash": { shows: ["overseer.notes#clash"], notesIssue: "clash" },
  "notes-over-limit": { shows: ["overseer.notes#over-limit"], notesIssue: "over-limit" },
  "pair-notes-invalid": {
    shows: ["overseer.pair-notes"],
    edit: (forms) => fieldOf(formOf(forms), "overseer.pair-notes").input("abc"),
  },
  "explorer-loading": { shows: ["overseer.explorer#loading"], explorerLoading: "loading", delegateLoading: true },
  "explorer-failed": { shows: ["overseer.explorer#loading"], explorerLoading: "failed", delegateFailed: true },
  "explorer-unchecked": { shows: ["overseer.explorer#options-unchecked"], explorerUnchecked: true },
  "explorer-needs-model": {
    shows: ["overseer.explorer#needs-model"],
    explorerNeeds: true,
    edit: (forms) => fieldOf(formOf(forms), "overseer.explorer").pick({ backend: "claude-code", model: "", effort: "medium" }),
  },
  "quick-action-open": {
    shows: ["overseer.quick-actions", "overseer.quick-actions#row", "overseer.quick-actions#edit", "overseer.quick-actions#move"],
    quickActionsOpen: ["get-moving"],
  },
  "quick-action-invalid": {
    shows: ["overseer.quick-actions", "overseer.quick-actions#row", "overseer.quick-actions#edit", "overseer.quick-actions#move"],
    quickActionsOpen: ["get-moving"],
    edit: (forms) => {
      const form = formOf(forms) as unknown as FormBinding<typeof QUICK_ACTIONS>;
      const part = bindQuickActionPart(form, "get-moving", "label", 0);
      part.input("");
    },
  },
  "quick-action-empty": {
    shows: ["overseer.quick-actions#row"],
    quickActionsOpen: [],
    edit: (forms) => fieldOf(formOf(forms), QUICK_ACTIONS).pick([{ id: "empty-1", label: "", description: "", prompt: "" }]),
  },
  "quick-actions-over-12": {
    shows: ["overseer.quick-actions#too-many"],
    quickActionsOpen: [],
    edit: (forms) =>
      fieldOf(formOf(forms), QUICK_ACTIONS).pick(Array.from({ length: 13 }, (_, i) => ({ id: `many-${i}`, label: `Action ${i + 1}`, description: "", prompt: "Go." }))),
  },
};
