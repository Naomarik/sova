/**
 * Settings kit (item 68): a folded section or group's disclosure — the drawer module a screen with folded page
 * sections or groups supplies as PageView's `rowDrawers.fold` (FOLD_DRAWER). Own module, not the shared page chunk.
 *
 * Ruled (main chat, item 68): hide, not unmount. Closed, the body is not drawn; the first time it opens it mounts and,
 * when it closes or another member of an exclusive group opens, stays mounted hidden while the screen is open, so
 * in-progress state inside (a sign-in waiting for its code) survives folding; only leaving the screen unmounts it (its
 * own cleanup cancels). An exclusive fold is open while its choice setting holds its value; opening one picks that
 * value through the field's binding (an immediate form saves at once), so one member is open at a time. A shown field
 * with a problem opens its fold on its own. A section ask or find pick naming the section (Frame's
 * settingsSectionAsk) opens the fold it names.
 */
import { createEffect, createSignal, Show, type JSX } from "solid-js";
import "./fold-view.css";
import type { FieldBinding, FoldDrawerProps, FoldSpec } from "../../../shared/settings-kit";
import { fieldOf, viewOf as pageViewOf } from "./page";

type Itemish = { row?: string; editor?: string; settings?: readonly string[]; group?: unknown; items?: readonly Itemish[] };

/** The fields a fold's items draw (rows, editors' settings and nested groups): a shown field with a problem opens it. */
function itemFields(view: FoldDrawerProps["view"], items: readonly unknown[]): FieldBinding<unknown>[] {
  const out: FieldBinding<unknown>[] = [];
  for (const raw of items as readonly Itemish[]) {
    if (raw.row != null) out.push(fieldOf(view.forms, raw.row as never));
    else if (raw.editor != null) for (const id of raw.settings ?? []) out.push(fieldOf(view.forms, id as never));
    else if (raw.group && Array.isArray(raw.items)) out.push(...itemFields(view, raw.items));
  }
  return out;
}

/** Item 177: a binding a drawer's read gate checks must be a real FormBinding (`loaded()`/`loadError()`), never a plain
 * stand-in (e.g. a screen's fold adapter): fail at mount naming it, never later with "f.loaded is not a function". */
const isFormBinding = (f: unknown): boolean =>
  typeof f === "object" && f !== null && typeof (f as { loaded?: unknown }).loaded === "function" && typeof (f as { loadError?: unknown }).loadError === "function";

export function foldView(props: FoldDrawerProps & { items?: readonly unknown[]; ask?: () => { tab: string; id: string } | null }): JSX.Element {
  const view = props.view;
  const screen = view.page.screen;
  const fold: FoldSpec<any> = props.fold;
  const exclusive = fold.exclusive;
  const [localOpen, setLocalOpen] = createSignal(!!fold.open);
  const [seen, setSeen] = createSignal(false);
  const items = (): readonly unknown[] => props.section?.items ?? props.group?.items ?? props.items ?? [];
  const field = (): FieldBinding<unknown> | undefined => (exclusive ? fieldOf(view.forms, exclusive.field as never) : undefined);
  const fieldOpen = (): boolean => exclusive !== undefined && field()?.value() === exclusive.value;
  const fields = (): readonly FieldBinding<unknown>[] => itemFields(view, items());
  const blocking = (): boolean => fields().some((f) => f.shown() && !!f.problem());
  // Item 177: the status read gate (B4: forms' loaded()/loadError() and the reading line its views get) needs real
  // FormBindings; a plain object handed in fails here at mount, named, rather than crashing later as "f.loaded is not
  // a function" (Accounts' fold adapter did, before it spread the real form).
  if (fold.status !== undefined) {
    const bad = (what: string): never => {
      throw new Error(`fold ${props.id}: ${what} is not a FormBinding (needs loaded/loadError)`);
    };
    if (!Array.isArray(view.forms)) bad("forms");
    (view.forms as readonly unknown[]).forEach((f, i) => {
      if (!isFormBinding(f)) bad(`forms[${i}]`);
    });
    for (const f of fields()) {
      const name = (f as { decl?: { id?: string } }).decl?.id ?? "a field";
      if (!isFormBinding((f as { form?: unknown }).form)) bad(`${name}'s form`);
    }
  }
  const isOpen = (): boolean => !!view.openFolds?.includes(props.id) || blocking() || (exclusive !== undefined ? fieldOpen() : localOpen());
  const openIt = (): void => {
    if (exclusive === undefined) setLocalOpen(true);
    else if (!fieldOpen()) field()?.pick(exclusive.value as never);
  };
  const toggle = (): void => {
    if (exclusive !== undefined) {
      if (!fieldOpen()) openIt();
      return;
    }
    if (isOpen() && !view.openFolds?.includes(props.id) && !blocking()) setLocalOpen(false);
    else openIt();
  };
  // A section ask or a find pick naming this section opens the fold it names.
  createEffect(() => {
    const ask = props.ask?.();
    if (ask && ask.tab === screen && ask.id === props.sectionId && !isOpen()) openIt();
  });
  // Once seen, keep the body mounted while the screen is open (hidden when closed). S2 (desk 6): a blocking problem
  // inside — or a fold the screen opens through `openFolds` (Overseer's form-level EXPLORER_NEEDS -> ["advanced"]) —
  // opens the fold on its own and the auto-open is latched into the fold's local open state for the visit, so fixing
  // the problem (or openFolds dropping it) never closes the fold under the person (master OverseerSettings.tsx:152-163
  // setAdvancedOpen(true) on the issue's place, :526 stays open until folded); leaving the screen unmounts the drawer,
  // so a new visit starts from fold.open.
  createEffect(() => {
    (blocking() || view.openFolds?.includes(props.id) === true) && setLocalOpen(true);
    isOpen() && setSeen(true);
  });
  /** One of the screen's views for this fold (its suffix or status view): throws when the screen doesn't draw it. */
  const viewOf = (name: string): unknown => pageViewOf(screen, view.views, name, view.forms, () => view.forms.some((f) => !f.loaded() && f.loadError() === null));
  /** Desk 6 B4: the fold's live status view is a summary of the settings its items draw; it is drawn only once those
   * forms have read successfully (loaded with no read error), never while reading or after a failed read, when it
   * would be built from defaults. Master gates its own live summary and running line on the settings read:
   * OverseerSettings.tsx:255 `Show when={loaded() && d()}` (perMessageSummary at :350, runningNowLine at :263). */
  const statusRead = (): boolean => {
    const drawn = fields().map((f) => f.form);
    const unique = [...new Set(drawn)];
    const forms = unique.length > 0 ? unique : view.forms;
    return forms.length > 0 && forms.every((f) => f.loaded() && f.loadError() === null);
  };
  const mounted = (): boolean => isOpen() || seen();
  const slug = props.id.replace(/[^\w-]/g, "-");
  const bodyId = `fold-${screen}-${slug}`;
  const where = <span class="settings-scope" data-when="">{props.where}</span>;
  const title = (): JSX.Element => (
    <Show
      when={props.section?.title}
      fallback={
        <>
          <span class={`form-legend${props.group?.legend === fold.summary ? " visually-hidden" : ""}`} id={`settings-${screen}-${slug}-legend`}>
            {props.group?.legend}
          </span>
          {where}
        </>
      }
    >
      {(t) => (
        <>
          <span class={`form-title${t() === fold.summary ? " visually-hidden" : ""}`} id={`settings-${screen}-${props.sectionId}-title`} data-item={`frame:${screen}#section-${props.sectionId}`} tabindex="-1">
            {t()}
            {props.section?.suffix !== undefined ? (viewOf(props.section.suffix) as unknown as JSX.Element) : null}
          </span>
          {where}
        </>
      )}
    </Show>
  );
  // Item 171: a plain fold only shows or hides, so its summary is a registered view-only local button (data-local
  // "Fold", LOCAL_BUTTONS) usable while the form reads. An exclusive fold's opening writes its choice field, so it is
  // no local button: it carries data-fold="exclusive" and stays usable while reading like master's Accounts tabs
  // (ProviderKeys.tsx:104-128). R1 skips an exclusive summary only when this file draws that marker with fold-summary.
  const summary = (cls: string): JSX.Element => {
    const body = (
      <>
        <span class="fold-twisty" aria-hidden="true">
          {isOpen() ? "▾" : "▸"}
        </span>
        {title()}
        <span class="fold-summary-text">{fold.summary}</span>
        <Show when={fold.status !== undefined && statusRead()}>
          <span class="fold-status">{viewOf(fold.status!) as unknown as JSX.Element}</span>
        </Show>
      </>
    );
    return exclusive === undefined ? (
      <button type="button" class={`fold-summary ${cls}`} aria-expanded={`${isOpen()}`} aria-controls={bodyId} data-local="Fold" onClick={toggle}>
        {body}
      </button>
    ) : (
      <button type="button" class={`fold-summary ${cls}`} aria-expanded={`${isOpen()}`} aria-controls={bodyId} data-fold="exclusive" onClick={toggle}>
        {body}
      </button>
    );
  };
  const content = (rows: unknown): JSX.Element => (
    <>
      <Show when={props.section?.hint ?? props.group?.hint}>{(h) => h() !== fold.summary && <p class="field-hint fold-hint">{h()}</p>}</Show>
      {rows as unknown as JSX.Element}
    </>
  );
  if (props.kind === "section") {
    return (
      <section class="form-section" data-section={props.sectionId} id={`settings-${screen}-${props.sectionId}`} aria-labelledby={props.section?.title ? `settings-${screen}-${props.sectionId}-title` : undefined}>
        <div class="form-head">
          {summary("sec-fold")}
          {props.head?.() as unknown as JSX.Element}
        </div>
        {mounted() ? (
          <div class="fold-body" id={bodyId} hidden={!isOpen()}>
            {content(<div class="form-body stack-5">{props.renderItems(items(), props.prefix) as unknown as JSX.Element}</div>)}
          </div>
        ) : null}
      </section>
    );
  }
  return (
    <fieldset class="field row-group fold-group" data-fold-group={props.id}>
      <legend class="form-legend">{summary("group-fold")}</legend>
      {mounted() ? (
        <div class="fold-body" id={bodyId} hidden={!isOpen()}>
          {content(<div class="form-stack">{props.renderItems(items(), props.prefix) as unknown as JSX.Element}</div>)}
        </div>
      ) : null}
    </fieldset>
  );
}

