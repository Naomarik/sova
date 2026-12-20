/**
 * Settings → Overseer's stand-in sources for R1's named states and the screen's page tests: the screen's own views
 * and editor drawn over fixed server answers, never over the live reading (the live wiring is driven in
 * src/lib/overseer-live.test.ts). DOM-, Solid- and JSX-free.
 */
import type { OverseerAutonomy, OverseerSettingsInfo } from "../../shared/protocol";
import type { FormBinding } from "../../shared/settings-kit";
import { DEFAULT_CAPS, DEFAULT_PAIR_NOTES, DEFAULT_QUICK_ACTIONS, defaultExplorer } from "../../shared/overseer-limits";
import { bindQuickActionPart } from "./overseer-quick-actions-form";
import type { OverseerNotesIssue, OverseerSource } from "./overseer-screen";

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
  /** Folds this state opens (Kit item 68: a section id, or `<section id>/<index>` for a folded group). */
  folds?: readonly string[];
  info?: OverseerSettingsInfo | null;
  autonomy?: OverseerAutonomy | null;
  notesIssue?: OverseerNotesIssue;
  /** Desk 6 S3 option (a): the state's form refused a notes save with the clash sentence, drawn only in the save-failed banner. */
  clash?: true;
  explorerNeeds?: boolean;
  quickActionsOpen?: readonly string[];
  /** Runs before the state renders (the helper prepares a kit row's module state, never the product). */
  prepare?(): void | Promise<void>;
  edit?(forms: readonly FormBinding<any>[]): void | Promise<void>;
}

/** The stand-in source a named state draws over: the screen's own views and editor, over fixed server answers. */
export function snapshotSource(spec: NamedSpec, forms: readonly FormBinding<any>[]): OverseerSource {
  const form = formOf(forms);
  const open = new Set(spec.quickActionsOpen ?? []);
  const info = spec.info === undefined ? INFO : spec.info;
  const autonomy = spec.autonomy === undefined ? AUTONOMY : spec.autonomy;
  return {
    form: () => form,
    info: () => info,
    autonomy: () => autonomy,
    notesIssue: () => spec.notesIssue ?? null,
    explorerNeeds: () => spec.explorerNeeds ?? false,
    quickActionsOpen: () => open,
    toggleQuickActionOpen: (id, isOpen) => {
      if (isOpen) open.add(id);
      else open.delete(id);
    },
  };
}

const QUICK_ACTIONS = "overseer.quick-actions";
const CAP_IDS = [
  "overseer.sessions-created",
  "overseer.prompts-sent",
  "overseer.sessions-archived",
  "overseer.ideas-explored",
  "overseer.links-made",
  "overseer.organization-changes",
  "overseer.gatherings-started",
  "overseer.extension-commands",
] as const;

export const OVERSEER_SNAPSHOTS: Readonly<Record<string, NamedSpec>> = {
  running: { shows: ["overseer.running-now"], autonomy: AUTONOMY },
  "per-message-open": {
    shows: ["overseer.sessions-created#fold", ...CAP_IDS],
    folds: ["overseer-limits/2"],
    edit: (forms) => fieldOf(formOf(forms), "overseer.sessions-created").input("7"),
  },
  "notes-clash": { shows: ["frame:overseer#save-error"], notesIssue: "clash", clash: true },
  "notes-over-limit": { shows: ["overseer.notes#over-limit"], notesIssue: "over-limit" },
  "pair-notes-invalid": {
    shows: ["overseer.pair-notes"],
    edit: (forms) => fieldOf(formOf(forms), "overseer.pair-notes").input("abc"),
  },
  "pair-notes-unlimited": {
    shows: ["overseer.pair-notes#unlimited"],
    edit: (forms) => fieldOf(formOf(forms), "overseer.pair-notes").pick(null),
  },
  "model-not-available": {
    shows: ["overseer.model"],
    edit: (forms) => fieldOf(formOf(forms), "overseer.model").pick("gone/model-x"),
  },
  "advanced-open": {
    shows: ["overseer.explorer#reset", "overseer.explorer#about", "overseer.explorer", "overseer.extra-instructions", "overseer.auto-resume"],
    folds: ["advanced"],
  },
  "explorer-loading": { shows: ["overseer.explorer#loading"], folds: ["advanced"], prepare: prepareLoading },
  "explorer-failed": { shows: ["overseer.explorer#loading"], folds: ["advanced"], prepare: prepareFailed },
  "explorer-unchecked": { shows: ["overseer.explorer#options-unchecked"], folds: ["advanced"], prepare: prepareUnchecked },
  "explorer-needs-model": {
    shows: ["overseer.explorer#needs-model"],
    folds: ["advanced"],
    explorerNeeds: true,
    edit: (forms) => fieldOf(formOf(forms), "overseer.explorer").pick({ backend: "claude-code", model: "", effort: "medium" }),
  },
  "quick-action-open": {
    shows: ["overseer.quick-actions", "overseer.quick-actions#row", "overseer.quick-actions#edit", "overseer.quick-actions#move", "overseer.quick-actions#remove"],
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

// The kit worker row's backends state (src/components/form/model-catalog.ts): test-only preparation so R1's named
// states draw the loading line, the failed sentence and the unchecked banner the real row draws.
const BACKENDS = [
  { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high", "max"] },
  { id: "pi" as const, label: "pi", efforts: ["off", "low", "medium", "high"] },
];
const OPTIONS = { backends: [{ id: "claude-code" as const, label: "Claude Code", models: [] }, { id: "pi" as const, label: "pi", models: [] }] };

async function catalog(): Promise<typeof import("../components/form/model-catalog")> {
  return import("../components/form/model-catalog");
}

/** Reset the catalog to loaded so every state starts from the same place (the previous state may have failed it). */
export async function resetCatalog(): Promise<void> {
  const c = await catalog();
  await c.loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: BACKENDS }));
}

async function prepareLoading(): Promise<void> {
  const c = await catalog();
  await c.loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: undefined as never }));
}

async function prepareFailed(): Promise<void> {
  const c = await catalog();
  await c.loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: undefined as never }));
  const original = globalThis.fetch;
  globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
  try {
    c.ensureDelegateCatalog();
    for (let i = 0; i < 200 && !c.delegateBackendsFailed(); i++) await new Promise((r) => setTimeout(r, 1));
  } finally {
    globalThis.fetch = original;
  }
}

async function prepareUnchecked(): Promise<void> {
  await resetCatalog();
  setOfferFailed(true);
}

let offerFailed = false;
export function setOfferFailed(next: boolean): void {
  offerFailed = next;
}
/** The R1 offer read: its failure follows the named state's override (test-side only). */
export const OVERSEER_OFFER = { failed: () => offerFailed, retry: () => undefined };
