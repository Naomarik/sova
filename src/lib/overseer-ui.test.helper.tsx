// Test-side module for the Overseer DOM-shim tests (src/lib/overseer-ui.test.ts): mounts the screen's real G3 Quick
// actions editor and the real PageView over PAGE with a reactive stand-in source (bound to the form). Never shipped.
import { createSignal } from "solid-js";
import type { FormBinding } from "../../shared/settings-kit";
import { liveDelegateOptions } from "./claude-catalog";
import { QuickActionsEditor } from "../components/overseer-quick-actions";
import { PageView } from "../components/form/page";
import { OVERSEER_EDITORS, OVERSEER_ROW_DRAWERS, OVERSEER_WORDS, makeOverseerOffer, makeOverseerViews } from "../components/OverseerSettings";
export { makeOverseerOffer } from "../components/OverseerSettings";
import { PAGE } from "./settings-pages/overseer";
import { setOverseerSource, type OverseerSource } from "./overseer-screen";
import { AUTONOMY, INFO } from "./overseer-snapshot.test.helper";
import { notesIssueOf } from "./overseer-form";

/** A reactive source bound to the form (client Solid signals): the editor's and views' live reads under the DOM shim. */
export function bindTestSource(form: FormBinding<any>, opts: { info?: typeof INFO | null; autonomy?: typeof AUTONOMY | null } = {}): { source: OverseerSource; openSet: () => ReadonlySet<string> } {
  const [open, setOpen] = createSignal<ReadonlySet<string>>(new Set());
  const source: OverseerSource = {
    form: () => form,
    info: () => (opts.info === undefined ? INFO : opts.info),
    autonomy: () => (opts.autonomy === undefined ? AUTONOMY : opts.autonomy),
    notesIssue: () => notesIssueOf(form.error()?.message),
    explorerNeeds: () => (form.problem() ?? "").includes("The idea explorer needs a model and an effort."),
    quickActionsOpen: () => open(),
    toggleQuickActionOpen: (id, isOpen) => {
      setOpen((cur) => {
        const next = new Set(cur);
        if (isOpen) next.add(id);
        else next.delete(id);
        return next;
      });
    },
  };
  setOverseerSource(form, source);
  return { source, openSet: () => open() };
}

const QUICK_ACTIONS_COPY = (PAGE.sections.find((s) => s.id === "quick-actions") as { items: readonly Record<string, unknown>[] }).items.find((i) => "editor" in i)!.copy as Record<string, unknown>;

export function EditorMount(props: { form: FormBinding<any> }) {
  const fields = { "overseer.quick-actions": props.form.field("overseer.quick-actions") } as never;
  const part = ((id: never, spec: never) => props.form.part(id, spec)) as never;
  return QuickActionsEditor({ fields, part, copy: QUICK_ACTIONS_COPY as never } as never);
}

export function PageMount(props: { form: FormBinding<any>; source: OverseerSource; openFolds?: readonly string[]; folds?: () => readonly string[]; offerFromLive?: boolean }) {
  // The product's own offer read over the shared live options resource (src/lib/claude-catalog.ts):
  // makeOverseerOffer is what OverseerSettingsSection passes, never a copy of its rule.
  const offer = props.offerFromLive ? makeOverseerOffer(props.source, liveDelegateOptions()) : undefined;
  const page: Record<string, unknown> = {
    page: PAGE,
    forms: [props.form],
    words: OVERSEER_WORDS,
    views: makeOverseerViews(props.source),
    editors: OVERSEER_EDITORS,
    rowDrawers: OVERSEER_ROW_DRAWERS,
    ...(offer ? { offer } : {}),
    ...(props.openFolds ? { openFolds: props.openFolds } : {}),
  };
  // A reactive folds derivation, as the live section passes `openFolds={openFolds()}` from the form's own problem.
  const folds = props.folds;
  if (folds) Object.defineProperty(page, "openFolds", { get: () => folds(), enumerable: true });
  return PageView(page as never);
}
