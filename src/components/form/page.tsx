/**
 * Settings kit: a screen's page drawn from its declarations (shared/settings-kit/page.ts). Each section, in order,
 * with its title; each row through the kit row its setting's declared kind picks, over its form's field binding; the
 * screen's own views and editors by name. A page item the screen hasn't given a part for throws: nothing is drawn
 * from anywhere else (rule R1).
 *
 * Marks: the page root `frame:<screen>#form`, the intro `frame:<screen>#intro`, while a form is read a polite
 * status `frame:<screen>#loading` (each row says it waits, too), each form's read and save failures
 * `frame:<screen>#load-error` and `#save-error`, a section `data-section="<id>"`, an item's address
 * `data-address`. The where-and-when line of a section heading is the frame's (`span.sec-scope[data-when]`, empty
 * until its words function lands).
 */
import { For, Match, Show, Switch, type JSX } from "solid-js";
import type { ActionBinding, FactBinding, FieldBinding, FormBinding, Page, PageItem, RowCopy, Section, SettingOnlyId } from "../../../shared/settings-kit";
import type { Screen } from "../../../shared/settings/declare";
import { Banner } from "../ui";
import { same } from "../../lib/settings-kit/form";
import { Editor, type EditorDraw } from "./editor";
import { ListRow } from "./list-row";
import { ModelRow } from "./model-row";
import { ButtonRow, ChoiceRow, FactRow, NumberRow, ReadingScope, readLineId, rowReading, SwitchRow, TextRow } from "./rows";

/** A reason as one sentence. */
const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

/** The kit's own sentences on a form's failure banners, the same on every screen (R1 finds each inside its banner). */
export const FORM_SENTENCES = {
  /** Under a failed read. */
  readUnchanged: "Nothing was changed.",
  /** A failed save's title. */
  saveFailed: "Couldn't save the change.",
  /** After a failed save's reason, when nothing of it landed. */
  saveUnchanged: "Your saved setting is unchanged.",
} as const;

/** The words a form's failures are said in, on this screen. */
export interface FormWords {
  /** "Couldn't read the alignment settings." */
  readFailed: string;
}

export interface PageViewProps<S extends Screen> {
  page: Page<S>;
  /** The screen's forms, made by createForm from its FormSpecs. Every drawn setting is in one. */
  forms: readonly FormBinding<any>[];
  words: FormWords;
  /** The screen's own parts that save nothing, by the page's `view` name. */
  views?: Readonly<Record<string, () => JSX.Element>>;
  /** The screen's bespoke editors, by the page's `editor` name (gate G3). */
  editors?: Readonly<Record<string, EditorDraw<any>>>;
  /** The screen's read-only facts, by declaration id, made by createFact (src/lib/settings-kit/facts.ts). */
  facts?: Readonly<Record<string, FactBinding>>;
  /** The screen's buttons, by declaration id, made by createAction (src/lib/settings-kit/actions.ts). */
  actions?: Readonly<Record<string, ActionBinding>>;
}

/** The field of `id` from the one form that holds it. */
export function fieldOf(forms: readonly FormBinding<any>[], id: SettingOnlyId): FieldBinding<unknown> {
  const form = forms.find((f) => (f.spec.settings as readonly string[]).includes(id));
  if (!form) throw new Error(`settings kit: ${id} is drawn but in none of the screen's forms`);
  return form.field(id);
}

/**
 * A reset item has nothing to do: every setting it names already holds its default, with nothing half typed in its
 * box. Its button is then off, as it is while any of them is.
 */
export function atDefaults(fields: readonly FieldBinding<unknown>[]): boolean {
  return fields.every((f) => f.problem() === null && f.value() !== undefined && same(f.value(), f.decl.default));
}

/** A setting's row, by its declared kind. */
function Row(props: { field: FieldBinding<unknown>; copy?: RowCopy<unknown> }): JSX.Element {
  const kind = props.field.decl.kind;
  const p = props as never;
  switch (kind) {
    case "switch":
      return SwitchRow(p);
    case "choice":
      return ChoiceRow(p);
    case "number":
      return NumberRow(p);
    case "text":
      return TextRow(p);
    case "list":
      return ListRow(p);
    case "model":
      return ModelRow(p);
    default:
      throw new Error(`settings kit: ${props.field.decl.id} is a ${kind}: an editor draws it, never a row`);
  }
}

function Item<S extends Screen>(props: { item: PageItem<S>; view: PageViewProps<S> }): JSX.Element {
  const item = props.item as PageItem<Screen>;
  const forms = props.view.forms;
  const addressed = (el: JSX.Element) => ("addresses" in item && item.addresses?.length ? <div data-address={item.addresses.join(" ")}>{el}</div> : el);
  if ("row" in item) return addressed(<Row field={fieldOf(forms, item.row)} copy={item.copy as RowCopy<unknown> | undefined} />);
  if ("fact" in item) {
    const fact = props.view.facts?.[item.fact];
    if (!fact) throw new Error(`settings kit: ${props.view.page.screen}'s page draws the fact ${item.fact}, which the screen doesn't bind`);
    return addressed(<FactRow fact={fact} hint={item.hint} />);
  }
  if ("button" in item) {
    const action = props.view.actions?.[item.button];
    if (!action) throw new Error(`settings kit: ${props.view.page.screen}'s page draws the button ${item.button}, which the screen doesn't bind`);
    return addressed(<ButtonRow action={action} hint={item.hint} />);
  }
  if ("group" in item) {
    return addressed(
      <fieldset class="field row-group">
        <legend class="legend">{item.group}</legend>
        <Show when={item.hint}>{(h) => <p class="field-hint">{h()}</p>}</Show>
        <div class="rows">
          <For each={item.items}>{(inner) => <Item item={inner} view={props.view as PageViewProps<Screen>} />}</For>
        </div>
      </fieldset>,
    );
  }
  if ("view" in item) {
    const draw = props.view.views?.[item.view];
    if (!draw) throw new Error(`settings kit: ${props.view.page.screen}'s page names the view ${item.view}, which the screen doesn't draw`);
    return addressed(draw());
  }
  if ("editor" in item) {
    // One editor saves with one form: the form that holds all its settings.
    const form = forms.find((f) => item.settings.every((id) => (f.spec.settings as readonly string[]).includes(id)));
    if (!form) throw new Error(`settings kit: the editor ${item.editor}'s settings aren't all in one of the screen's forms`);
    return addressed(<Editor item={item} form={form} editors={props.view.editors ?? {}} />);
  }
  if ("reset" in item) {
    // Stages each named setting's default, as any edit: Save Changes writes them.
    const fields = item.reset.map((id) => fieldOf(forms, id));
    return (
      <div class="cluster" data-item={item.part}>
        <button
          type="button"
          class="button button-ghost"
          disabled={fields.some((f) => f.disabled() !== null) || atDefaults(fields)}
          aria-describedby={fields.some(rowReading) ? readLineId(props.view.page.screen) : undefined}
          onClick={() => fields.forEach((f) => f.toDefault())}
        >
          {item.label}
        </button>
      </div>
    );
  }
  throw new Error(`settings kit: ${props.view.page.screen}'s page has an item the kit doesn't draw yet (${Object.keys(item)[0]})`);
}

/**
 * The page's one "Not read yet." line (rule: once per page, never under each row), in the first section's head
 * beside its title. Its box is there in every state, empty once read, in a row the title already takes, so nothing
 * moves when the read lands. Every control names it (`readLineId`) as its description while its form reads.
 */
function ReadLine(props: { screen: Screen; loading: boolean }): JSX.Element {
  return (
    <span class="field-hint" role="status" id={readLineId(props.screen)} data-item={props.loading ? `frame:${props.screen}#loading` : undefined}>
      {props.loading ? "Not read yet." : ""}
    </span>
  );
}

function SectionView<S extends Screen>(props: { section: Section<S>; view: PageViewProps<S>; line?: () => boolean }): JSX.Element {
  const s = props.section;
  const screen = props.view.page.screen;
  const title = (t: string) => (
    <h3 class="sec-title" id={`settings-${screen}-${s.id}-title`} tabindex="-1">
      {t}
    </h3>
  );
  return (
    <section class="sec" data-section={s.id} id={`settings-${screen}-${s.id}`} aria-labelledby={s.title ? `settings-${screen}-${s.id}-title` : undefined}>
      <Show when={s.title || props.line}>
        <div class="sec-head">
          <Show when={props.line} fallback={title(s.title!)}>
            {(line) => (
              <div class="cluster">
                <Show when={s.title}>{(t) => title(t())}</Show>
                <ReadLine screen={screen} loading={line()()} />
              </div>
            )}
          </Show>
          <span class="sec-scope scope" data-when="" />
        </div>
      </Show>
      <Show when={s.hint}>{(h) => <p class="field-hint">{h()}</p>}</Show>
      <div class="sec-body stack-5">
        <For each={s.items}>{(item) => <Item item={item} view={props.view} />}</For>
      </div>
    </section>
  );
}

/** Try Again on a read that failed: reads the form again (what its button runs). */
export const tryAgain = (form: Pick<FormBinding<any>, "load">) => (): void => void form.load();

/**
 * A form's read and save failures, in the screen's words and the server's. A save that landed in part never says
 * the saved setting is unchanged (as Experimental's banner already says it).
 */
function FormFailures(props: { form: FormBinding<any>; words: FormWords; screen: Screen }): JSX.Element {
  return (
    <>
      <Show when={props.form.loadError()}>
        <div data-item={`frame:${props.screen}#load-error`}>
          <Banner
            tone="error"
            title={props.words.readFailed}
            body={FORM_SENTENCES.readUnchanged}
            action={
              <button type="button" class="button button-sm" onClick={tryAgain(props.form)}>
                Try Again
              </button>
            }
          />
        </div>
      </Show>
      <Show when={props.form.error()}>
        {(err) => (
          <div data-item={`frame:${props.screen}#save-error`}>
            <Banner
              tone="error"
              title={FORM_SENTENCES.saveFailed}
              body={err().partial ? sentence(err().message) : `${sentence(err().message)} ${FORM_SENTENCES.saveUnchanged}`}
            />
          </div>
        )}
      </Show>
    </>
  );
}

export function PageView<S extends Screen>(props: PageViewProps<S>): JSX.Element {
  const screen = props.page.screen;
  const loading = () => props.forms.some((f) => !f.loaded() && !f.loadError());
  return (
    <div class="settings-page" data-item={`frame:${screen}#form`} aria-busy={loading() ? "true" : undefined}>
      <Show when={props.page.intro}>
        {(intro) => (
          <p class="settings-intro" data-item={`frame:${screen}#intro`}>
            {intro()}
          </p>
        )}
      </Show>
      {/* The page's one "Not read yet." line sits in the first section's head (ReadLine). */}
      <ReadingScope screen={screen} reading={loading}>
        <For each={props.page.sections}>{(s, i) => <SectionView section={s} view={props} line={i() === 0 ? loading : undefined} />}</For>
      </ReadingScope>
      <For each={props.forms}>{(form) => <FormFailures form={form} words={props.words} screen={screen} />}</For>
    </div>
  );
}
