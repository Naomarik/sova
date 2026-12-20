// Test-side module for the Overseer DOM-shim tests (src/lib/overseer-ui.test.ts): mounts the screen's real G3 Quick
// actions editor and the real PageView over PAGE with a reactive stand-in source (bound to the form). Never shipped.
import { createSignal } from "solid-js";
import type { FormBinding } from "../../shared/settings-kit";
import { liveDelegateOptions } from "./claude-catalog";
import { QuickActionsEditor } from "../components/overseer-quick-actions";
import { PageView } from "../components/form/page";
import { OVERSEER_EDITORS, OVERSEER_ROW_DRAWERS, OVERSEER_WORDS, makeOverseerViews } from "../components/OverseerSettings";
import { PAGE } from "./settings-pages/overseer";
import { setOverseerSource, type OverseerSource } from "./overseer-screen";
import { AUTONOMY, INFO } from "./overseer-snapshot.test.helper";

/** A reactive source bound to the form (client Solid signals): the editor's and views' live reads under the DOM shim. */
export function bindTestSource(form: FormBinding<any>, opts: { info?: typeof INFO | null } = {}): { source: OverseerSource; openSet: () => ReadonlySet<string> } {
  const [open, setOpen] = createSignal<ReadonlySet<string>>(new Set());
  const source: OverseerSource = {
    form: () => form,
    info: () => (opts.info === undefined ? INFO : opts.info),
    autonomy: () => AUTONOMY,
    notesIssue: () => null,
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

export function PageMount(props: { form: FormBinding<any>; source: OverseerSource; openFolds?: readonly string[]; offerFromLive?: boolean }) {
  // The product's offer read over the shared live options resource (src/lib/claude-catalog.ts), as
  // OverseerSettingsSection passes it; only the DOM test that drives the read asks for it.
  const offer = props.offerFromLive
    ? (() => {
        const [workerOptions, { refetch }] = liveDelegateOptions();
        return { failed: () => workerOptions.error !== undefined, retry: () => void refetch() };
      })()
    : undefined;
  return PageView({
    page: PAGE,
    forms: [props.form],
    words: OVERSEER_WORDS,
    views: makeOverseerViews(props.source) as never,
    editors: OVERSEER_EDITORS,
    rowDrawers: OVERSEER_ROW_DRAWERS,
    ...(offer ? { offer } : {}),
    ...(props.openFolds ? { openFolds: props.openFolds } : {}),
  } as never);
}
