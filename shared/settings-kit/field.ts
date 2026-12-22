/**
 * Settings kit contract (b): the field binding and the row. Types only: no runtime code, no DOM, no Solid.
 *
 * A row never takes a raw value and an onInput. It takes a field binding, which is made from one declared setting
 * and one save unit (a form) of its page. The binding keeps what was typed, carries the problem in the shared rule's
 * own words (shared/form-rules.ts, the rule the server checks too) and blocks the save. The save goes through the
 * form, which is built from a `FormSpec` over a `Transport`. The browser hands it the page's fetch; the proof hands it
 * the in-process app (rule R2), and nothing else differs between the two.
 *
 * ONE implementation (rule R2): `createForm` (src/lib/settings-kit/form.ts) is the only maker of a `FormBinding` and of
 * its `FieldBinding`s. Its cells are injected: the page hands it Solid's signals (src/lib/settings-kit/solid.ts), the
 * proof and the tests plain cells (cells.ts). The staging, the rebase on a fresh read, the rule check and the save are
 * the same code in both. Both bindings are branded, as a declaration is (declare.ts `Setting`): an object made by
 * hand is refused by the type checker, so a row or a proof can't be handed a second model. A test that needs a
 * binding in a given state makes it through a real form (src/lib/settings-kit/testing.test.helper.ts `bindForTest`).
 *
 * Accessors are plain functions. In the page they are reactive (Solid signals); in the proof they are plain cells.
 */
import type { Rule } from "../form-rules";
import type { Action, ConfirmGate, ConfirmOption, EditActionSpec, EditEffectSpec, EditVariantId, Fact, OptionsFrom, Screen, Setting } from "../settings/declare";
import type { FoldSpec, Section } from "./page";
import type { InForce, InForceOf, SettingOnlyId, SettingIdsOf, ValueOf } from "./read-point";

/** The brand only `createForm` sets (by a cast): nothing else can stand in for a form or a field. */
declare const madeByForm: unique symbol;
/** A binding's shape without its brand: what `createForm` builds before it casts it. Casting is its alone. */
export type Unbranded<B> = Omit<B, typeof madeByForm>;

/**
 * How a page reaches the server: the page's own fetch, with its headers, or the proof's in-process app
 * (`ProofEnv.request`). The form's read and write use it, and only it.
 */
export type Transport = (path: string, init?: RequestInit) => Promise<Response>;

/** The save kinds a form has (shared/settings/declare.ts `SaveKind`, less button and read-only). */
export type FormSave = "staged" | "immediate" | "own-confirm";

/** Each setting of a form with a value of its own type. */
export type Values<Ids extends SettingOnlyId> = { readonly [I in Ids]: ValueOf<I> };

/**
 * What the form's read answers: each setting's value as the person set it (stored, else its default), and, when
 * the route carries it, the store's read point (stored, in force, why) for a row that says why another value acts.
 */
export interface FormRead<Ids extends SettingOnlyId> {
  values: Values<Ids>;
  inForce?: Partial<InForceOf<Ids>>;
  /**
   * Settings whose value is stored but never handed to the page (a secret: a key, a token), each `true`: the read
   * says a value is kept without its value (item 49(1)). `values[id]` stays the secret's default. Only a declared
   * `secret` of the form may be listed; a read naming another setting is refused whole (`secretRefused`, as for the
   * values).
   */
  stored?: Partial<Record<Ids, true>>;
  /**
   * The read says this form must be written before it can be used as it stands (item 50; Public links: the setup
   * can't be read). The screen's own reason, one sentence ("Your public links setup can't be read."). The form starts
   * dirty with it: Save writes with no edit and Discard cannot clear it (the read itself needs the write); it clears
   * when a save lands a read without it.
   */
  needsWrite?: string;
}

/**
 * What a write answers. `ok`: what the server has now and any notes it made ("Saved, with notes."). Otherwise the
 * server refused (`refused`: 4xx, in its own words, naming the setting when it says one) or the save failed (no answer,
 * 5xx). `partial`: some of it landed first (a form written to two stores). `status` is the HTTP status, when there was one.
 */
export type WriteAnswer<Ids extends SettingOnlyId> =
  | { ok: true; read: FormRead<Ids>; notes?: readonly string[] }
  | { ok: false; outcome: "refused" | "failed"; message: string; setting?: Ids; partial: boolean; status?: number };

/**
 * How a form reads a choice's `optionsFrom` (items 142, 147): the source setting's live value projected to the options
 * a pick writes, and the field's sentence for a value outside them. Plain functions in a FormSpec (like read/write/
 * check); the helpers live in src/lib/settings-kit/options-from.ts (`optionsFromField`) and are handed over by the
 * screen whose form declares an `optionsFrom` setting (Keyboard), so the shared page chunk carries none of it.
 * Required when any of the form's settings declares `optionsFrom`.
 */
export interface FormOptionsFrom {
  /** The source's live array projected to the options (the written picks, in source order). */
  options(of: OptionsFrom, source: unknown): readonly unknown[];
  /** The field's sentence for a value outside `options`, or null when it is one of them (or none is allowed). */
  problem(decl: Setting<unknown>, value: unknown, options: readonly unknown[]): string | null;
}

/**
 * One save unit of a page, as the screen writes it: the settings it holds, its route's read, and its write. Pure
 * over its transport: the same spec runs in the page and in the proof.
 */
export interface FormSpec<Ids extends SettingOnlyId> {
  screen: Screen;
  /** Its name in the footer and the close-hold: "Unsaved: {label}". */
  label: string;
  save: FormSave;
  /** In page order. Each one's declaration must say this form's `save`. */
  settings: readonly Ids[];
  read(t: Transport): Promise<FormRead<Ids>>;
  /**
   * Write `next`: the person's edits, rebased on `fresh`, a read taken just before (a setting they left alone
   * follows the server). Never throws for a refusal: it answers one.
   */
  write(t: Transport, next: Values<Ids>, fresh: FormRead<Ids>): Promise<WriteAnswer<Ids>>;
  /**
   * An `optionsFrom` choice's model (item 147): required when any of this form's settings declares `optionsFrom`
   * (hand it `optionsFromField` from src/lib/settings-kit/options-from.ts).
   */
  optionsFrom?: FormOptionsFrom;
  /**
   * Item 67: the choice settings of this form whose rows take their choices at render time from a page view
   * (`RowCopy.choicesFrom`): their allowed picks are the live values the form's `FormOptions.choicesNow` answers for
   * the setting's id; naming a setting that isn't a choice setting of this form, or making the form without
   * `choicesNow`, throws (fail closed). Plain data, setting ids of this form.
   */
  choicesFrom?: readonly Ids[];
  /**
   * A problem across its fields, or null: one sentence the person can act on ("The fallback is the same as the
   * primary."). Checked over the draft after every field's own rule passes; the form's problem is then
   * "{label}: {sentence}" and the save waits, as for a field's. The server refuses the same case in the same words.
   */
  check?(next: Values<Ids>): string | null;
  /**
   * An immediate ("at once") form only (Keyboard, KEY-008; contract change 14): when a write fails, edits made while
   * it was in flight are dropped with it — no follow-up write is sent, and the draft goes back to what is saved
   * (picked edits revert; typed text stays as any failed immediate save keeps it). A retry (a new edit), a reload
   * (`load`) or the end of a visit clears the failed state. Left out (the default): the latest edit is saved right
   * after the failed write. Plain data, no function.
   */
  dropLaterEditsOnFailure?: boolean;
  /**
   * Desk 6 S4 (Overseer): a write that fails outright (not a partial save) reads the form through its own `read` once
   * more after the failure and settles as a partial save does — untouched fields follow what the server holds now,
   * edits and typed text stay, and the save error and its banner stay until the next edit, discard or save; a failed
   * re-read leaves the last read standing. Partial saves already re-read. Plain data, no function; only `true` (left
   * out, a failed save sends nothing more). A screen declares it where its master refreshed saved state after any
   * failed save (Overseer), so every screen keeps its master's request count on a failed save.
   */
  rereadAfterFailedSave?: true;
}

/**
 * The forms of one screen, as its forms file lists them (src/lib/settings-forms/<screen>.ts, gathered by that
 * folder's index, `Forms`). Its settings are its screen's. A rule test holds the rest, which the types can't (a
 * declaration's save kind isn't in its type): every setting the screen's page draws is in exactly one of its forms,
 * every form's setting is drawn, and a form's `save` is each of its settings' declared `save`.
 */
export type ScreenForm<S extends Screen> = FormSpec<any> & { readonly screen: S; readonly settings: readonly SettingIdsOf<S>[] };
/** Every screen's forms, by screen. */
export type Forms = { readonly [S in Screen]: readonly ScreenForm<S>[] };

/** What the page's save answers: the row, the footer and the proof all read this. */
export type SaveOutcome =
  | { status: "saved"; notes: readonly string[] }
  | { status: "skipped"; why: "clean" | "invalid" | "busy" | "not-loaded" }
  | { status: "refused" | "failed"; message: string; setting?: SettingOnlyId; partial: boolean; http?: number };

/** A failed save, as its form's banner says it. */
export interface SaveFailure {
  message: string;
  partial: boolean;
  setting?: SettingOnlyId;
}

/**
 * What anyone outside a form reads of it, whatever settings it holds: the footer, the close-hold, a field's row.
 * Not generic, so every form fits it.
 */
export interface FormStatus {
  readonly screen: Screen;
  /** Its name in the footer and the close-hold. */
  readonly label: string;
  /** How it saves (its spec's `save`). */
  readonly saves: FormSave;
  /** Read (or read again) through the spec: seeds a clean form, rebases a dirty one. */
  load(): Promise<void>;
  loaded(): boolean;
  /** Why the last read failed, in the page's words, or null. */
  loadError(): string | null;
  dirty(): boolean;
  /** Why the read says this form needs a write, in the screen's words, or null (item 50, `FormRead.needsWrite`). */
  needsWrite(): string | null;
  /** The first field's problem in page order, "{label}: {sentence}", or null. Save waits while there is one. */
  problem(): string | null;
  saving(): boolean;
  /** Why the last save failed, until the next edit, discard or save. */
  error(): SaveFailure | null;
  /**
   * Its Save Changes failed while another screen showed: keep that failure through the read that opens its own screen
   * (a successful read clears a save error otherwise), so the screen the dialog brings forward still says why.
   */
  keepFailure?(): void;
  /**
   * What the last save that landed said (the server's notes, possibly none), while nothing is unsaved; null before
   * one, after an edit, a failed save, a discard or a reset. The page's "Saved, with notes." banner shows it.
   */
  said(): readonly string[] | null;
  save(): Promise<SaveOutcome>;
  /** Discard Changes: back to what was read. */
  discard(): void;
  /** Settings closed: forget the draft and the read. */
  reset(): void;
}

/**
 * A form made from a `FormSpec` over one transport. For a staged form, `save` is the save "with the footer": it
 * reads afresh, rebases, writes, and joins the footer's registry and the close-hold. For an immediate form, each
 * field's change saves at once through the same function, while what was typed is valid. `own-confirm` waits for its
 * screen's own confirm (gate G4).
 */
export interface FormBinding<Ids extends SettingOnlyId = SettingOnlyId> extends FormStatus {
  readonly [madeByForm]: "form";
  readonly spec: FormSpec<Ids>;
  field<I extends Ids>(id: I): FieldBinding<ValueOf<I>>;
  /**
   * One part of a composite setting's value (`PartSpec`), bound like a field: what was typed into it is kept, its rule's
   * problem is the composite's (so Save waits), and its value goes into the composite's draft. The one maker of a
   * `PartBinding`; the same spec key answers the same binding.
   */
  part<I extends Ids, P>(id: I, spec: PartSpec<ValueOf<I>, P>): PartBinding<P>;
}

/**
 * An immediate ("at once") field's own save: its change is being written; it landed, with the server's notes; or it
 * was refused or failed, with the server's reason, its draft gone back to the saved value.
 */
export type AtOnce = { state: "saving" } | { state: "saved"; notes: readonly string[] } | { state: "failed"; failure: SaveFailure };

/**
 * One setting's field in a form. The declaration (`decl`) is the row's handle: its label, kind, rule, choices,
 * default, store and followers. A row reads everything else from here, and changes the value only through
 * `input` (a box: what was typed, kept as typed) or `pick` (a switch, a choice, a picker).
 */
export interface FieldBinding<T> {
  readonly [madeByForm]: "field";
  readonly decl: Setting<T>;
  readonly form: FormStatus;
  /** What a box shows: exactly what was typed, or the draft value as text when nothing has been typed since. */
  text(): string;
  /**
   * The draft value when it passes its rule; undefined while what was typed doesn't (see `problem`). A list is picked
   * whole, never typed: its value stays the draft, and its rule's problem is on `problem`.
   */
  value(): T | undefined;
  /** The value as last read (stored, else its default), or undefined before the first read. */
  saved(): T | undefined;
  /** A value is stored and never read back (a secret's read says so, `FormRead.stored`, item 49(1)). */
  stored(): boolean;
  /** The read point, when the form's read carries it: the row says why another value acts. */
  inForce(): InForce<T> | undefined;
  /** The field's one sentence, or null: the shared rule's own words, the same the server refuses in. */
  problem(): string | null;
  dirty(): boolean;
  /** Shown, by the declaration's `visibleWhen` over the form's draft. */
  shown(): boolean;
  /**
   * Why it can't be changed now (`enabledWhen`'s reason, a save in flight, not read yet), or null. An immediate
   * field that is picked (a switch, a choice, a picker) is off while its own change is written ("Saving…"); an
   * immediate box never is: keys typed meanwhile are saved right after it. A setting declared `pinnedWhenOverridden`
   * is off while its read point says `overridden`, with the read point's own words (`inForce().from`); its row then
   * shows the value in force (`inForce().value`) under `<id>#pinned`, and never stages it.
   */
  disabled(): string | null;
  /**
   * An immediate field's own save since its last change (`AtOnce`), until its next change; null for a staged or
   * own-confirm field, and before its first change. A failed one's row says the reason under `<id>#failed`; a saved
   * one's may say "Saved." politely.
   */
  atOnce(): AtOnce | null;
  input(raw: string): void;
  pick(value: T): void;
  /** Its default, staged like any edit (a section's Reset to Defaults). */
  toDefault(): void;
  /**
   * Its choice options now (item 142): for a setting declared `optionsFrom`, one per element of the source setting's
   * live value, in its order (each the written pick `{ [key], [label] }`); otherwise its `decl.choices`. Empty for a kind
   * that has no choice options.
   */
  options(): readonly T[];
}

/**
 * One part of a composite setting's value, typed or picked on its own row inside the composite's editor (a gateway's
 * public address, its port). Its parity mark is `<id>#<key>`. `rule` is the shared rule the server checks the part by
 * (shared/*-limits.ts).
 */
export interface PartSpec<C, P> {
  key: string;
  label: string;
  /**
   * A list part (item 123) holds an array picked whole (never typed), like a list setting: its rows move entries
   * through `pick` (ReorderButtons) or edit them; `kind: "list"` refuses typed input and a non-array pick. A model
   * part (item 113) holds a model value (a ref string or null, a ModelRefPick pair, a ModelPick or a WorkerChoice)
   * picked whole through ModelRow from a live choice list (the model catalogue or Delegate's options), never typed;
   * `kind: "model"` refuses typed input and a pick that isn't a model value.
   */
  kind: "text" | "number" | "switch" | "choice" | "list" | "model";
  rule?: Rule;
  choices?: readonly P[];
  /**
   * Item 67: a choice part whose options come at render time from a page view (General's release list): the view's
   * name, whose value is `readonly DynamicChoice[]`. Its allowed picks are the live values the form's
   * `FormOptions.choicesNow` answers for the part's binding id (`<setting>#<key>`); binding the part without
   * `choicesNow` throws (fail closed). Plain data; only a choice part takes it.
   */
  choicesFrom?: string;
  /** A secret's box (a password box, never filled in). */
  secret?: true;
  /** The part in the whole value; default `whole?.[key]`. */
  read?(whole: C | undefined): P | undefined;
  /** The whole value with this part changed; default `{ ...whole, [key]: part }`. */
  toValue?(whole: C | undefined, part: P): C;
  /**
   * Its own read point inside the composite's (an environment variable that pins this part alone), as the owner's
   * resolver answers it. While it says `overridden` the part is off, in its `from`'s words, as a pinned field is.
   */
  inForce?(whole: InForce<C> | undefined): InForce<P> | undefined;
}

/** A part's handle, as a row reads a declaration: never a `Setting`, so a part can't pass for a declared setting. */
export interface PartDecl<P> {
  readonly id: `${SettingOnlyId}#${string}`;
  readonly label: string;
  readonly kind: PartSpec<unknown, P>["kind"];
  readonly rule?: Rule;
  readonly choices?: readonly P[];
  /** Item 67: the view name a choice part's options come from at render time. */
  readonly choicesFrom?: string;
  readonly secret?: true;
  /** The composite setting it is part of. */
  readonly of: Setting<unknown>;
}

/**
 * A part of a composite's field, made only by its form (`FormBinding.part`). Every accessor means what the field's
 * does, over the part: `saved()` is the part of the read value, `dirty()` the part changed, `shown()` the composite's.
 * Its save result belongs to the part the save wrote (item 94): `atOnce()` is the composite's result only when the
 * last save wrote this part, else null, and `written()` says whether the last save wrote it. No `toDefault`: a
 * composite goes back to its default whole.
 */
export interface PartBinding<P> extends Omit<FieldBinding<P>, typeof madeByForm | "decl" | "toDefault"> {
  readonly [madeByForm]: "part";
  readonly decl: PartDecl<P>;
  /** Whether the form's last save wrote this part (it was changed in the value that save sent); false before any. */
  written(): boolean;
}

/** What a row is drawn over: a declared setting's field, or a part of a composite's. */
export type RowBinding<T> = FieldBinding<T> | PartBinding<T>;

/** A read-only fact's row: its declaration and what it says now. */
export interface FactBinding {
  readonly decl: Fact;
  text(): string | null;
  loading(): boolean;
  error(): string | null;
}

/** One declared confirm option, as the ask offers it. */
export interface ConfirmOptionAsk {
  key: string;
  label: string;
  default: boolean;
}

/** What a fact part's disclosure opens in the reading window (item 87): its title, optional subtitle and markdown. */
export interface DisclosureDoc {
  title: string;
  subtitle?: string;
  markdown: string;
}

/**
 * A fact part that opens a document (item 87; general.version#built-in-notes): the fact whose part it is, the part's
 * name (the row's parity mark is `<decl.id>#<part>`), its plain-data words and its read. Made by createDisclosure
 * (src/lib/settings-kit/disclosures.ts); like ActionBinding it carries no brand. It saves nothing.
 */
export interface DisclosureBinding {
  readonly decl: Fact;
  readonly part: string;
  /** Its visible words ("Release Notes"). */
  readonly label: string;
  /**
   * Its failed words as plain data ("Couldn't read the release notes."): a failed read says
   * `"<failed> <reason sentence>"` through the app's toast, as today's Release Notes does; never drawn on the row.
   */
  readonly failed: string;
  /** Whether it is offered now (the screen's read says so, notesAvailable); left out, offered. */
  offered(): boolean;
  /** Why it can't be pressed now (the screen's own reason), or null. */
  disabled(): string | null;
  /** Reads the document through the screen's transport (GET /api/updates/notes today); rejects with the reason. */
  read(): Promise<DisclosureDoc>;
}

/** A disclosure row's props (item 87): the fact part's binding and an optional tooltip. */
export interface DisclosureRowProps {
  disclosure: DisclosureBinding;
  /** A tooltip on the button (item 95): plain words, drawn as its title attribute. */
  title?: string;
}

/** A confirm's question (item 65): one line, or several paragraphs (General's restart/upgrade/go-back confirms). */
export type ConfirmQuestion = string | readonly string[];

/** What an action's confirm is asking now (item 65): its question (one string or lines), its offered options and its gate. */
export interface ConfirmAsk {
  question: ConfirmQuestion;
  options: readonly ConfirmOptionAsk[];
  gate?: ConfirmGate;
  /**
   * The confirm group's declared accessible name (item 131), already filled from item 101's values when its
   * declaration's `confirmName` had placeholders (General's "Confirm the restart"). Left out, the group is named
   * `${name}?`.
   */
  name?: string;
}

/**
 * A confirm's answer: go ahead or not, each option's value by key, and (item 110) a typed-word gate's text. A plain
 * boolean is yes/no with the defaults and no typed text.
 */
export type ConfirmAnswer = boolean | { yes: boolean; options: Readonly<Record<string, boolean>>; typed?: string };

/**
 * A button's row: its declaration (label, confirm question, options, effects) and its press. `press` asks first
 * through `ask` when the declaration has a question, then runs over the page's transport.
 */
export interface ActionBinding {
  readonly decl: Action;
  /**
   * Asks first, through `ask(question, options, gate?)`: the declaration's confirm words (or the screen's built ones,
   * one string or lines: item 65), its `confirmOptions` (empty when none) and its `confirmGate` (item 110). `ask`
   * answers the yes/no, each option's value and any typed gate text; a plain boolean leaves each option at its
   * `default`. While it runs, `running()` is true and a second press is skipped as busy; while an ask is open, a second
   * press is skipped too.
   */
  press(ask: (question: ConfirmQuestion, options: readonly ConfirmOptionAsk[], gate?: ConfirmGate) => Promise<ConfirmAnswer>): Promise<SaveOutcome>;
  running(): boolean;
  error(): SaveFailure | null;
  disabled(): string | null;
  /**
   * The confirm asking now (item 65): its question, offered options and gate; null when no confirm is open. Set when
   * the press asks and cleared by the answer, a cancel and the visit's end; a screen's named state opens a confirm by
   * calling the binding's press with an ask that doesn't answer yet.
   */
  asking(): ConfirmAsk | null;
  /** The typed-word gate's text now (item 110); empty until typed, reset on open, cancel, answer and the visit's end. */
  typed(): string;
  /** Type into the gate (item 110). */
  input(raw: string): void;
}

/**
 * One part of a declared action or composite setting (item 52), as a button row reads it: never an Action or a
 * Setting, so a part can't pass for a declaration. Its mark is `<base id>#<key>` (Voice's calibration Apply on
 * voice.device-settings#entry, Public links' candidate Cancel on public-links.verify#cancel, Accounts' cancel part
 * on accounts.add-login#cancel). The words are the base declaration's `parts` entry (declare.ts ActionPartSpec);
 * createActionPart (src/lib/settings-kit/actions.ts) is its one maker.
 */
export interface ActionPartDecl {
  readonly id: `${string}#${string}`;
  readonly label: string;
  /** The declaration the part belongs to: the action or setting whose id starts this mark. */
  readonly of: Action | Setting;
  /** Its own question, when it asks first (plain words), as the declaration's part gave it. */
  readonly confirm?: string;
  /** Its icon (item 139), drawn before its label with the existing Icon component; decorative. */
  readonly icon?: string;
  /** Its icon drawn small (16px). */
  readonly iconSmall?: boolean;
  /** Its small look beside `button`: `"sm"` adds `button-sm`. */
  readonly size?: "sm";
  /** Its look beyond the plain `.button` (item 142): base.css `button-destructive` / `button-ghost` / `button-primary`. */
  readonly look?: "destructive" | "quiet" | "primary";
}

/** A button bound to one part of a declared action or setting, made only by `createActionPart`. */
export interface ActionPartBinding {
  readonly decl: ActionPartDecl;
  /** As ActionBinding.press: asks first through `ask` when the part has a question, then runs over the transport. */
  press(ask: (question: ConfirmQuestion, options: readonly ConfirmOptionAsk[], gate?: ConfirmGate) => Promise<ConfirmAnswer>): Promise<SaveOutcome>;
  running(): boolean;
  error(): SaveFailure | null;
  disabled(): string | null;
  asking(): ConfirmAsk | null;
  typed(): string;
  input(raw: string): void;
}

/** What a button row is drawn over: a declared action or a part of one. */
export type ButtonBinding = ActionBinding | ActionPartBinding;

/**
 * A composite edit action's handle (item 156), as a composite editor's button reads it: never an Action or a Setting.
 * Its mark is `<setting id>#<key>` (e.g. profiles.yours#new, profiles.helpers#fallback); its words are the declaration's
 * parts entry, its label or a declared variant filled from the binding's plain-data values (item 142). Its press stages
 * a draft change through the composite's field binding (no server write); a declared effect runs at the form's save.
 */
export interface EditPartDecl {
  readonly id: `${SettingOnlyId}#${string}`;
  /** The composite setting the declared part belongs to. */
  readonly of: Setting<unknown>;
  /** Its visible words and accessible name, filled from the binding's plain-data values (142's rule). */
  readonly label: string;
  /** The declaration's part spec (or the declared variant's own), plain data (stages and any declared server effect). */
  readonly edit: EditActionSpec;
  /** Item 160: the declared variant this binding draws (a declared variant id), when one is passed; left out, the part itself. */
  readonly variant?: EditVariantId;
  /** Its icon (item 139), drawn before its label with the existing Icon component; decorative. */
  readonly icon?: string;
  /** Its icon drawn small (16px). */
  readonly iconSmall?: boolean;
  /** Its small look beside `button`: `"sm"` adds `button-sm`. */
  readonly size?: "sm";
  /** Its look beyond the plain `.button` (base.css `button-destructive` / `button-ghost` / `button-primary`). */
  readonly look?: "destructive" | "quiet" | "primary";
}

/** A declared server effect a staged edit carries to the form's save (item 156): route, method and filled body. */
export interface StagedEditEffect {
  /** The composite setting whose staged draft value carries the effect (its value in `next` still equals the staged one). */
  readonly setting: SettingOnlyId;
  readonly route: string;
  readonly method: "POST" | "PUT";
  /** The body, its string templates filled from the binding's plain-data values; absent when the effect declares none. */
  readonly body?: Record<string, string | number | boolean>;
}

/** A composite edit action's binding (item 156): made by createEditPart (src/lib/settings-kit/composite-edit.ts). */
export interface EditPartBinding {
  readonly decl: EditPartDecl;
  /** Why it can't be pressed now (the screen's own reason, or its field's), or null. */
  disabled(): string | null;
  /**
   * Stages its declared change through the field binding(s): nothing when the stage answers no change or it is off.
   * Item 167 (change 78): a press loads the code it needs first (the kit's save-time effect store, a screen's own
   * stage module) and stages once that load and the stage answer; it may answer a promise. A caller waits for it (the
   * drawn button is aria-busy meanwhile and ignores a second press).
   */
  press(): void | Promise<void>;
}

/** The words and part names of a row-raised confirm (item 142), as a ButtonRow's confirmCopy. */
export interface RowConfirmCopy {
  /** The Cancel button's words; left out, "Cancel". */
  cancel?: string;
  /** The group's accessible name (plain data; `{…}` filled from the binding's values); left out, the declaration's. */
  name?: string;
  /**
   * The marks' parts after the declaration's id: the group (`question`, default "confirm"), the yes button (`yes`,
   * default "now"), Cancel (`cancel`, default "cancel"), and an optional wrapper around the buttons (`actions`,
   * marked `<id>#<actions>`; Keyboard's taken-key confirm marks it `swap` around Swap Keys and Cancel).
   */
  parts?: { question?: string; yes?: string; cancel?: string; actions?: string };
}

/**
 * A declared confirm with no opener (item 142): a row raises it (Keyboard's KeyRecorderRow asking keyboard.sets'
 * confirmBy warning or taken-key question). Made by createRowConfirm (src/lib/settings-kit/actions.ts) from a
 * declaration with `confirm`/`confirmBy`; it asks with the same confirm group, marks, options, gate and declared name
 * as a button's inline confirm, one ask at a time, and is cleared at the visit's end.
 */
export interface RowConfirmBinding {
  /** The declaration whose confirm it is (keyboard.sets). */
  readonly decl: Action | Setting;
  /** The confirm asking now: its question, offered options, gate and declared name; null when none is open. */
  asking(): ConfirmAsk | null;
  /** The typed-word gate's text now; reset on open, answer, cancel and the visit's end. */
  typed(): string;
  /** Type into the gate. */
  input(raw: string): void;
  /**
   * Raise the confirm with this question (its words built by the screen, as createAction's `question` for a confirmBy
   * declaration), answering the person's reply through the drawn confirm's buttons. One ask at a time (ask-once): a
   * second raise while one is open answers `false` and asks nothing again.
   */
  ask(question: ConfirmQuestion): Promise<ConfirmAnswer>;
  /** Answer the open confirm (the drawn buttons call it): clears `asking()` and settles `ask()`. */
  answer(reply: ConfirmAnswer): void;
  /** Close it without an answer (Cancel, the visit's end): settles `ask()` with `false`. */
  cancel(): void;
}

/** What a page's actions map holds: a button row's binding, or a row-raised confirm's (PageViewProps.actions). */
export type PageAction = ButtonBinding | RowConfirmBinding;

/** One option's words, for a choice row. `part`: its parity part, when it isn't the value ("technical" for "default"). */
export interface OptionCopy {
  label: string;
  hint?: string;
  part?: string;
}

/** A choice value as a key of its copy: "eager", "30", "null". */
export type ChoiceKey<T> = T extends null ? "null" : T extends string | number ? `${T}` : never;

/** The words of a model list's "couldn't check" banner: its title and body, and its Check Again button's words. */
export interface UncheckedCopy {
  title: string;
  body: string;
  retry: string;
}

/**
 * A model row's plain-data words (item 113), in the screen's own wording; each key left out keeps the kit's wording
 * today (Delegate's "Choose a model" / "Checking…" / "Choose" / " — off for subagents" / " — not verified" /
 * " — not offered", the ref picker's "pi's default" and "(not available)", "Model", "Effort", "Model default").
 * Plain data, no functions.
 */
export interface ModelWords {
  /** A worker row's empty model option while the list is ready ("Choose a model"). */
  choose?: string;
  /** A worker row's empty model option while the list still loads ("Checking…"). */
  checking?: string;
  /**
   * A worker row's line under `<id>#loading` while the backends still load ("Loading the backends…", item 73; plain
   * text, required with `offer: "overseer"`).
   */
  loading?: string;
  /**
   * A worker row's line under `<id>#loading` when the backends couldn't be read (item 73; required with
   * `offer: "overseer"`): a 101 template filled from the row's draft value with `{backend}`, `{model}` (its option
   * label when the list holds it, else the stored id/ref through namedModel) and `{effort}` ("Couldn't load the
   * backends. Saved: {backend} · {model} · {effort}."); an unknown placeholder throws.
   */
  failed?: string;
  /** An effort select's empty option when no effort is picked yet ("Choose"). */
  chooseEffort?: string;
  /**
   * A worker row's plain-data backend order (item 165, e.g. Summaries' summary line [claude-code, pi], master
   * SummarizerSettings.tsx BACKENDS): the Backend select lists these ids first, in this order, and any backend the
   * server lists that isn't named here follows in the server's order; a blank row starts on the first one. Plain
   * data; left out, the server's own order.
   */
  backends?: readonly string[];
  /** After a model the policy turned off for subagents (" — off for subagents"): still choosable. */
  offForSubagents?: string;
  /**
   * After a model the global model policy turned off, under `offer: "background"` (" — turned off", item 61): still
   * choosable. Unlike `offForSubagents` (Delegate's subagent switch), a background job obeys only the global policy.
   */
  turnedOff?: string;
  /** After a stored model the list doesn't hold and couldn't verify (" — not verified"). */
  notVerified?: string;
  /** After a stored model the backend no longer offers (" — not offered"). */
  notOffered?: string;
  /** The ref model select's first option, for keeping the screen's own model ("Keeps the chat's own model"; left out "pi's default"). */
  keepOwn?: string;
  /** A Claude Code model's label suffix in the ref list (" · Claude Code"): the model reads "<name> · Claude Code". */
  claudeCode?: string;
  /** The ref row's effort select's first option, for the model's own effort ("Its default"; left out "Model default"). */
  effortDefault?: string;
  /** The ref model select's label ("This chat model"; left out "Model"). */
  modelLabel?: string;
  /** The ref effort select's label ("This chat effort"; left out "Effort"). */
  effortLabel?: string;
}

/**
 * A ref-shaped model row's value when the row also edits the model's effort (item 113: Profiles' "This chat model"
 * and "This chat effort"): `model` is the model ref, or null for the screen's own model ("Keeps the chat's own
 * model"); `thinking` is the effort level, null for the model's own effort ("Its default"), or "" when a model
 * change left the effort unset (the screen's form problem holds Save). A plain string (or null) stays the ref-only
 * row (Overseer's Model, "pi's default").
 */
export interface ModelRefPick {
  model: string | null;
  thinking?: string | null;
}

/**
 * A model-and-thinking row's plain-data words (item 69, change 66; PageItem `modelThinking`): the hint line under the
 * picker and the model-list words it uses (`ModelWords`: `keepOwn` for the first model option "pi's default",
 * `effortDefault` for the first thinking option "Model default"). The two selects' labels are the declarations' own
 * labels; the runnable-models filter (models that can run the Overseer) and the outside label "(not available)" are
 * the kit's own, as the ref picker's. Plain data, no functions.
 */
export interface ModelThinkingCopy {
  /** The hint under the picker (Overseer's "Applies when the Overseer is idle. ..."), marked `<model id>#applies`. */
  hint?: string;
  /** Plain-data words for the two selects' first options. */
  words?: ModelWords;
}

/**
 * The screen's live offer read (item 107): whether the model list couldn't be read (`failed`), and the read again every
 * "couldn't check" Check Again button calls (`retry`). A screen hands it to PageView; PageView passes its `failed()`
 * and `retry` to each model row, and both to each editor (EditorProps.offer, contract change 13).
 */
export interface OfferRead {
  failed: () => boolean;
  retry?: () => void;
}

/**
 * An editor's own words by part (`copy`), plus its model list's "couldn't check" banner (`unchecked`, the same words a
 * model row's RowCopy.unchecked takes): the kit's Editor host draws that banner for the editor (item 107, change 13).
 */
export interface EditorCopy {
  /**
   * A part's words by its key: a button's plain-data label (item 120, keyed by the part), a reorder control's words
   * (item 123, keyed by its mark `<field id>#<part>`; a ReorderCopy), or a card grid's marks and disabled reason
   * (item 146, keyed `grid`; a CompositeGridCopy), which R1 checks the drawn marks and words against. `unchecked` is
   * the editor's own banner below.
   */
  readonly [part: string]: string | UncheckedCopy | ReorderCopy | CompositeGridCopy | undefined;
  /** The "Couldn't check" banner's words, drawn by the Editor host while the page's offer read failed. */
  readonly unchecked?: UncheckedCopy;
}

/**
 * A card grid's declared copy (item 146, CompositeChoice's grid mode — CompositeGrid): the marks the placement adds
 * around the kit's own option mark `<field id>#<key>`, the plain-data words for a disabled option's reason, and the
 * sub-marks a usable option's body wrapper may carry. Plain data; the page editor item's copy names it under `grid`,
 * and R1 checks the drawn grid against it.
 */
export interface CompositeGridCopy {
  /** The placement's marks: `keys` on the options list (role="radiogroup"), `body` on each usable option's body
   * wrapper (around the body slot), `broken` on a disabled option's content (e.g. themes.files#keys / #swatches / #broken). */
  marks?: { keys?: string; body?: string; broken?: string };
  /**
   * A disabled option's words: `reason` is a plain-data template (`{error}` filled from the option's `error`, and any
   * other `{key}` from its `reasonValues`, 101's rule; a missing key throws naming the option and placeholder);
   * `spoken` is an optional visually hidden suffix drawn beside it (Themes: ", can't be used").
   */
  disabled?: { reason: string; spoken?: string };
  /** Sub-marks a usable option's body wrapper may carry (e.g. themes.files#built-in / #user-file), each drawn inside
   * it when the option names one as its `mark`. */
  subMarks?: readonly string[];
}

/**
 * A reorder control's plain-data words (item 123): its two buttons' visible labels and their accessible names.
 * `{item}` in a name is filled with the item's name (Accounts' "Move Login 1 up"); the visible labels stay "Up" and
 * "Down". Plain data, no functions.
 */
export interface ReorderCopy {
  up: string;
  down: string;
  /** The Up button's accessible name; `{item}` is the item's name ("Move {item} up"). */
  upName: string;
  /** The Down button's accessible name; `{item}` is the item's name ("Move {item} down"). */
  downName: string;
}

/**
 * A reorder control's props (item 123): Up and Down buttons on one item of a list, saving the new order through the
 * list's field binding — a list setting's field, or a list part of a composite (`PartSpec.kind: "list"`): a press
 * moves the item one place and picks the new list with `field.pick`, so a staged form stages it and an immediate form
 * saves it at once. Matching today's Accounts login order (src/components/AccountsSettings.tsx:108-122, :243-256):
 * fewer than two items draws nothing; the first item's Up and the last item's Down stay drawn and are off (native
 * disabled; while its own write runs the pair is aria-disabled and ignores presses, item 119). Its wrapper carries
 * the parity mark `<field id>#<part>` when `part` is given (Accounts' accounts.claude-order#move,
 * accounts.pool-order#order; the part is the parity mark's part, never a bound part's key), and the buttons are
 * marked `data-reorder-by="up"|"down"` inside it, with `data-reorder-index` and `data-reorder-count` on the wrapper
 * so R1 can check the ends. `copy` is plain data: R1 checks the buttons' accessible names against the page editor's
 * copy entry for the mark (a ReorderCopy). Own module, not the shared page chunk.
 */
export interface ReorderProps<T> {
  /** The list setting or list part whose order a press changes (`field.pick`). */
  field: RowBinding<T[]>;
  /** The item's place now, 0-based in the field's list. */
  index: number;
  /** How many items the list has now. */
  count: number;
  /** The item's name in the accessible names ("Move {item} up"): Accounts' login name. */
  item: string;
  /** Plain-data words: the visible labels and the accessible-name templates. */
  copy: ReorderCopy;
  /** The parity mark's part: the wrapper carries `data-item="<field id>#<part>"`. */
  part?: string;
  /** The screen's own reason it can't be moved now (busy), plain data, or null. */
  disabled?: string | null;
  /** On a line of their own (`.form-actions`): full 44px buttons. Left out, the small ones a row's control takes. */
  ownLine?: true;
}

/**
 * A number row's ∞ Unlimited button's words (item 70, change 62): the button beside the box is marked `<id>#unlimited`,
 * shows ∞, has the tooltip "Unlimited" and the accessible name `label` ("Unlimited: Notes each way, per pairing");
 * pressed while the value is null, the box is disabled and reads "No limit"; a press picks null through the field
 * binding and a second press picks the last valid number typed before it (else the declaration's default). Plain data;
 * only on a number setting that may hold null (rule test holds the kind; the type holds the kind and null).
 */
export interface UnlimitedCopy {
  label: string;
}

/**
 * A number row's repair on blur's words (item 66, General's Sessions in Recent GEN-004): the sentence announced when
 * leaving a box whose text was invalid repaired it, with `{n}` replaced by the repaired value ("Recent shows {n}
 * sessions."). Plain data.
 */
export interface RepairOnBlurCopy {
  announce: string;
}

/**
 * One option a choice row offers at render time (item 67, round 5 §67; General's "Update from" release list): its
 * value (the setting's or part's own value, compared with Object.is), its visible label and an optional hint drawn as
 * the option's description. Plain data: a page view named by a row's `copy.choicesFrom` (or a part's
 * `PartSpec.choicesFrom`) answers `readonly DynamicChoice[]`.
 */
export interface DynamicChoice {
  value: string | number | null;
  label: string;
  hint?: string;
}

/**
 * The words a page adds to a declared row: the declaration has the label, never its hint or its options' words.
 * A setting whose value is a union of literals (a choice) must give every option's words; the type checker
 * holds it. `notes`: lines drawn under the row, each under its parity part ("profiles": the profile line).
 */
export type RowCopy<T> = {
  hint?: string;
  notes?: Readonly<Record<string, string>>;
  /** A number's unit after the box ("MB", "minutes"). */
  unit?: string;
  /**
   * Item 67: a choice row whose options come at render time (General's "Update from" release list): the
   * name of a view on the page (PageView's `views`) whose value is `readonly DynamicChoice[]` ({ value, label,
   * hint? }), drawn in place of `copy.choices` as the kit's radio cards (or the native select with `as: "select"`). A
   * stored value outside the list adds one option labelled by its own raw text (never replaced), selected and kept;
   * picking another releases it. A name the page doesn't draw throws naming the screen and the view; a bound fact's
   * name is refused naming it. Plain data; a choice row gives exactly one of `choices` and `choicesFrom` (the type
   * holds it; the rule test holds it is a choice row with a non-blank name, no static choices and no outside
   * templates). Drawn by the screen's choicesFrom drawer (CHOICE_FROM_DRAWER, src/components/form/choice-from.tsx);
   * its allowed picks are the form's `FormOptions.choicesNow` live values.
   */
  choicesFrom?: string;
  placeholder?: string;
  /**
   * A secret whose value is stored (item 49(1)): the screen's own line saying one is kept ("Token saved."), drawn
   * under the box with `<id>#stored` while `field.stored()` and nothing is typed (`!field.dirty()`), hidden while the
   * person types a new value and once it is saved (the answer's read no longer says stored). Required for a secret
   * row (a rule test holds it); never drawn for a non-secret. Plain data.
   */
  stored?: string;
  /**
   * A tooltip on the row (item 95, change 16): plain words, drawn as the title attribute of the row's marked element.
   * Never part of the row's accessible name. Plain data; ignored on a row with no marked element of its own.
   */
  title?: string;
  /**
   * A list row drawn as one textarea (item 17): `rows` lines tall, one item per line. The row keeps the raw text
   * while the binding still holds what it picked; each change picks the lines trimmed with blanks dropped, so the
   * declaration's rule's own sentence (at most 100 folders, each starting with / or ~/) is the row's. Plain data.
   */
  lines?: { rows: number };
  /**
   * A text or model row whose label is read aloud, not drawn (item 75, change 57; extended to model rows by item 164):
   * the section heading or editor row already says it, or a model row's none switch repeats it as its own label
   * ("Fallback"). A text box keeps its label as a visually hidden `<label>` tied to the box; a model row keeps its
   * `<legend>` visually hidden so the row's accessible name stays the declaration's label and its name is drawn once
   * visibly. Plain data, refused on any row but a text or model row (rule test; R1 checks both ways and that a
   * model row's visible name is drawn once).
   */
  hideLabel?: true;
  /**
   * A number row's live line after the box (item 71, change 65): the name of one of the page's views (PageView's
   * `views`) or bound facts (`facts`) drawn in the row's after slot inside `<id>#after` (Overseer's "Now: <running>
   * of <limit> running."); the view reads the page's fact and the draft field value. A name the page draws neither
   * throws at render naming it. Plain data, number rows only (rule test).
   */
  after?: string;
  /**
   * A hint by the draft value (item 11): drawn in place of `hint` while the value's key has words here, under parity
   * part `<id>#<key>` ("on"/"off" for a switch; a choice's ChoiceKey, or its option's `part` when it names one). A
   * state with no words here keeps `hint`. Plain data; ignored on rows that draw no hint line.
   */
  byState?: { readonly [K in string]?: string };
  /**
   * A switch row's control style (change 15): `"checkbox"` draws a checkbox with today's Profiles add-ons look (its
   * label beside it, no switch track and no role="switch"); left out, a switch. Plain data; ignored on other kinds.
   */
  form?: "checkbox";
  /**
   * A choice row drawn as a native dropdown `<select>` instead of its choice cards (item 24): each option is labelled
   * by its choice's `OptionCopy.label` (the choice's `hint` is plain data); under the box the row draws the chosen
   * option's `hint`, falling back to this row's `hint`. Plain data; refused on any row but a choice (rule test).
   */
  as?: "select";
  /**
   * A select row's label template for a stored value outside the declared choices (item 24: Memory's stored size
   * outside the list stays listed, "48–96 KB"): plain data, its `{…}` placeholders filled at render from PageView's
   * `values[id](value)`; a key the screen's function doesn't return throws naming the setting and placeholder. Required
   * when a select row's value can fall outside its choices (the outside option is labelled by it).
   */
  outside?: string;
  /**
   * A select row's hint template for a stored value outside the declared choices (item 24: MEM-015's sentence for an
   * outside size, "… ({range} is about {tokens} tokens) …"): plain data, filled like `outside`; left out, the row's
   * static `hint` is drawn.
   */
  outsideHint?: string;
  /**
   * A select row's stored value outside its declared choices, placed among them (item 144, Memory MEM-015/016): left
   * out, the outside option is drawn after the declared choices (item 24); `"numeric"`, the declared choices and the
   * outside option are placed in numeric order by their value (a value that isn't a finite number sorts last, stably),
   * keeping each option's mark and label. Only `"numeric"` is allowed, and only on a select choice row that gives
   * `outside` (rule test holds it). Plain data.
   */
  outsideOrder?: "numeric";
  /**
   * A model setting's picker, required on a model row (a rule test holds it; the kind isn't in the type):
   * `worker` a backend, model and effort (Delegate's options); `pick` one model from the list; `ref` a model's ref.
   */
  picker?: "worker" | "pick" | "ref";
  /**
   * A worker picker without the Effort select (item 61, Summaries' summary line SUM-010): Backend and Model only, its
   * pick `{ backend, model }` with no effort key, and a backend change picks `{ backend, model: "" }` at once (the
   * model blanks and Save waits). Left out, Backend, Model and Effort. Plain data; refused on any other row (rule test).
   */
  effort?: false;
  /**
   * A worker picker's offer mode (item 61): `"delegate"` (left out) keeps Delegate's options and subagent marks as
   * today; `"background"` lists the models a background job may run on (Antigravity's left out), marked " — turned
   * off" by the global model policy only, never Delegate's subagent denial (SUM-032), and needs the screen's `words`
   * (turnedOff, notVerified, notOffered, choose, checking); `"overseer"` (item 73, Overseer's idea explorer) keeps
   * Delegate's options and subagent marks but drops Claude Opus 5 (never offered for the explorer), keeping the
   * saved/current choice listed, and needs the screen's `words` loading and failed (the backends' line under
   * `<id>#loading`). Plain data; refused on any other row (rule test).
   */
  offer?: "delegate" | "background" | "overseer";
  /**
   * A model row's plain-data words (item 113): the worker picker's empty options and option suffixes, and the ref
   * picker's first option, Claude Code label suffix, effort select and labels. Left out, the kit's own wording stays
   * (today's Delegate words and the model list's). Required with `offer: "background"` (item 61: turnedOff, notVerified,
   * notOffered, choose, checking) and with `offer: "overseer"` (item 73: loading, failed). Plain data; ignored on other
   * rows.
   */
  words?: ModelWords;
  /**
   * A model row: the options list couldn't be read. A warn banner under `<id>#options-unchecked` with `title`, `body`
   * and a `retry` button that reads the list again; drawn only while the value isn't none.
   */
  unchecked?: UncheckedCopy;
  /**
   * A model row's plain-data warning state (SUM-019: Summaries' "Neither title model can run right now." when neither
   * configured title model can run — today's words and condition at src/components/SessionTitleSettings.tsx:50-55, :89):
   * ModelRow draws a warning banner under the row, marked `<id>#unusable` (or `<of>#unusable` when `of` names the
   * setting whose state it reports: Summaries draws it on the fallback row while its parity mark names the primary,
   * `summaries.titles-primary#unusable`). Plain data, no functions: the screen decides when it holds (today: the primary
   * can't run and the fallback is unset or can't run either) and gives `title` and `body` ("Primary: <why>. Fallback:
   * <why>."); left out, no banner is drawn.
   */
  unusable?: { title: string; body: string; of?: string };
  /**
   * The words after the server's reason when a save is refused naming this setting (`SaveFailure.setting`): the row
   * says "<reason> <refused>" under `<id>#refused` until the next edit, and the form's banner keeps its title alone.
   */
  refused?: string;
} & (null extends T
  ? {
      /**
       * A model setting that may hold none: how its row offers "none".
       * - `form: "cards"` (left out): the two cards: `none` (`<id>#none`) picks null; `some` (`<id>#model`) opens the
       *   picker, nothing picked until a whole choice is (the row's own state); a declared `seed` (item 169) stages
       *   that filled choice at once, before the picker opens (Decisions' fallbackOn(true) literal claude-code).
       * - `form: "switch"`: one switch labelled `label` (`<id>#none`): on shows the picker under `<id>#model`; off picks
       *   null and draws `offLine` under the switch ("No fallback: …"). Turning it on is the same "start choosing" the
       *   cards' `some` does: the value stays null until a whole model is picked (unless the switch declares `seed`,
       *   item 163: the filled seed choice is staged at once), and turning it off picks null.
       */
      none?:
        | {
            form?: "cards";
            none: OptionCopy;
            some: OptionCopy;
            /**
             * Item 169: the model choice staged when "A model" is chosen, before the picker opens — the same
             * ModelNoneSeed as the switch form: plain-data 101 templates filled from the row's `RowProps.values` map
             * (literal strings work too; `model`/`effort` left out are ""). Only on a worker picker's none.
             */
            seed?: ModelNoneSeed;
          }
        /** A select of the two words at the end of the row's own line, for a row in a list (Decisions' None / A model). */
        | { form: "select"; none: { label: string }; some: { label: string }; seed?: ModelNoneSeed }
        | {
            form: "switch";
            label: string;
            offLine: string;
            /**
             * Item 163: the model choice staged when the switch turns on, so a fallback starts on another row's
             * computed value (Summaries' Fallback starts as master's fallbackFor(primary) = { backend:
             * primary.backend, model: "", effort: "" }) instead of staying null. Plain data, never functions: each
             * field is a 101 template filled from the row's `RowProps.values` map; `model` and `effort` left out are
             * "". Only on a worker picker's switch-form none (refused at render on another picker).
             */
            seed?: ModelNoneSeed;
          };
    }
  : { none?: never }) &
  // Item 70 (change 62): a number setting that may hold null (Overseer's Notes each way) can offer ∞ Unlimited.
  ([T] extends [number | null] ? (null extends T ? { unlimited?: UnlimitedCopy } : { unlimited?: never }) : { unlimited?: never }) &
  // Item 66: a number row's repair on blur, with the sentence it announces; refused on any other kind.
  // On leaving a number box whose text is invalid, the screen's number drawer (NUMBER_ROW_DRAWER) repairs it to the
  // nearest value the declaration's rule takes (a typed number rounded and clamped into the whole rule's min..max; the
  // declaration's default, in the box's units, when the text states no number) through the same field binding (`input`:
  // staged stages it, immediate saves it at once), and announces `announce` with `{n}` replaced by the repaired value.
  // The invalid text stays while typing; only blur repairs; without it blur repairs nothing. The row draws its repair
  // mark `<id>#repair` around its box. Plain data, number rows only (the rule test holds `announce` non-blank).
  ([T] extends [never] ? { repairOnBlur?: never } : [T] extends [number | null] ? { repairOnBlur?: RepairOnBlurCopy } : { repairOnBlur?: never }) &
  (IsChoice<T> extends true
    ? { choices: { readonly [K in ChoiceKey<T>]: OptionCopy }; choicesFrom?: never } | { choicesFrom: string; choices?: never }
    : { choices?: { readonly [K in ChoiceKey<T>]?: OptionCopy } });

/** Literal unions of strings (or numbers, or with null) that aren't wide types and aren't booleans. */
export type IsChoice<T> = [T] extends [boolean] ? false : [Exclude<T, null>] extends [string | number] ? (string extends Exclude<T, null> ? false : number extends Exclude<T, null> ? false : true) : false;

/** A setting's row: switch, choice, number, text (gate G1); list and model (G2). */
export interface RowProps<T> {
  /** A declared setting's field, or a part of a composite's (inside its editor). */
  field: RowBinding<T>;
  copy?: RowCopy<T>;
  /**
   * The screen's template values for this row (item 24, PageView's `values[id]`): a function from the stored or
   * drafted value to the `{…}` placeholder values of `copy.outside` / `copy.outsideHint` (Memory's computed range and
   * token count) and of a model row's switch-form none seed (item 163: `{ backend: primary.backend }`). Called at
   * render and re-evaluated when the value changes (a seed is filled at the press, from the map then current).
   * Functions in props are allowed; wording stays data.
   */
  values?: (value: T) => Readonly<Record<string, string>>;
}
/**
 * Item 163: a switch-form none's seed, plain data (RowCopy.none switch `seed`): the worker choice staged when the
 * switch turns on, its strings 101 templates filled from the row's `RowProps.values` map; `model` and `effort` left
 * out are "". Summaries' Fallback uses `{ backend: "{backend}" }` with a values map reading the primary row's backend.
 */
export interface ModelNoneSeed {
  backend: string;
  model?: string;
  effort?: string;
}

/**
 * What PageView hands a screen's row drawer for a page row it leaves to the screen's own module: the row's field, its
 * copy, the page's live offer read (model rows) and the page's row template values (a select row's outside label and
 * hint, item 24). The screen passes its drawers as PageView's `rowDrawers`, imported in the screen's own module so the
 * row's code stays in that screen's chunk: MODEL_ROW_DRAWER (src/components/form/model-row.tsx) for a `model` row
 * (item 138), LIST_ROW_DRAWER (src/components/form/list-row.tsx) for a `list` row (item 138),
 * CHOICE_SELECT_DRAWER (src/components/form/choice-select.tsx) for a `choice` row drawn as a select (`copy.as:
 * "select"`) or with options from another setting's live value (`optionsFrom`, items 24 and 142; item 147), and
 * FACT_ROW_DRAWER (src/components/form/fact-row.tsx) for a `fact` row (item 151 trim; FactDrawer). PageView throws when
 * a page draws such a row with no matching drawer ("PageView needs rowDrawers.<kind> for <id>"), never a silent blank
 * row.
 */
export interface RowDrawerProps {
  field: FieldBinding<unknown>;
  copy?: RowCopy<unknown>;
  offer?: OfferRead;
  /** The page's template values for this row (PageView's `values[id]`, item 24). */
  values?: (value: unknown) => Readonly<Record<string, string>>;
  /**
   * The page as drawn: its forms, named views and bound facts (item 71, change 65: a number row's `copy.after` names
   * a view or fact drawn in its after slot; the screen's NUMBER_ROW_DRAWER reads it, other drawers ignore it).
   */
  page?: { forms: readonly FormBinding<any>[]; views?: Readonly<Record<string, (ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }) => unknown>>; facts?: Readonly<Record<string, FactBinding>> };
}
/** A component drawing a row PageView leaves to a screen's own drawer: MODEL_ROW_DRAWER, LIST_ROW_DRAWER or CHOICE_SELECT_DRAWER. */
export type RowDrawer = (props: RowDrawerProps) => unknown;

/**
 * What PageView hands a screen's model-thinking drawer (item 69, change 66): the model setting's field and the
 * thinking sibling's field, one picker writes both (`PageItem.modelThinking`), and the row's copy. The screen imports
 * MODEL_THINKING_DRAWER (src/components/form/model-thinking.tsx) as PageView's `rowDrawers.modelThinking`; missing
 * throws `PageView needs rowDrawers.modelThinking for <model id>`.
 */
export interface ModelThinkingDrawerProps {
  model: FieldBinding<unknown>;
  thinking: FieldBinding<unknown>;
  copy?: ModelThinkingCopy;
}
export type ModelThinkingDrawer = (props: ModelThinkingDrawerProps) => unknown;
export interface FactRowProps {
  fact: FactBinding;
  hint?: string;
}
/**
 * A component drawing a page fact row (item 151 trim, same drawer pattern as items 138/147): FACT_ROW_DRAWER from
 * src/components/form/fact-row.tsx, passed as PageView's `rowDrawers.fact` by a screen whose page draws a `fact` row
 * (Themes, Organizations, Summaries, Overseer); PageView throws `PageView needs rowDrawers.fact for <id>` without it.
 */
export type FactDrawer = (props: FactRowProps) => unknown;

/**
 * What PageView hands a screen's fold drawer (item 68): the folded section or group, the page as drawn (its forms,
 * views, openFolds) and a callback that renders the folded items. The screen's own module supplies FOLD_DRAWER
 * (src/components/form/fold.tsx) as PageView's `rowDrawers.fold`; PageView throws `PageView needs rowDrawers.fold for
 * <id>` (the section id, or `<section id>/<index>` for a folded group) when a page folds without it.
 */
export interface FoldView {
  page: { screen: Screen };
  forms: readonly FormBinding<any>[];
  views?: Readonly<Record<string, (ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }) => unknown>>;
  openFolds?: readonly string[];
}
export interface FoldDrawerProps {
  /** The page as drawn. */
  view: FoldView;
  /** The fold's key: the section id for a folded section, `<section id>/<index>` for a folded group. */
  id: string;
  /** The section the fold sits in (same as id for a folded section): a section ask or find pick opens it. */
  sectionId: string;
  kind: "section" | "group";
  fold: FoldSpec<any>;
  /** A folded section's declaration (title, suffix view, hint, items). */
  section?: Section<any>;
  /** A folded group's legend words, hint and items. */
  group?: { legend: string; hint?: string; items: readonly unknown[] };
  /** The section's or group's derived where words. */
  where?: string;
  /** The first section's reading line node (PageView's ReadLine). */
  head?: () => unknown;
  /** Renders the folded items (nested groups included) under the path prefix. */
  renderItems: (items: readonly unknown[], prefix: string) => unknown;
  prefix: string;
}
/** A component drawing a folded section or group (item 68): FOLD_DRAWER from src/components/form/fold.tsx. */
export type FoldDrawer = (props: FoldDrawerProps) => unknown;

/** What PageView hands a screen's button-item drawer (item 147 trim, item 151's pattern): a page `button` item. The
 * screen's own module supplies BUTTON_ITEM_DRAWER (src/components/form/button-item.tsx) as PageView's
 * `rowDrawers.button`; PageView throws `PageView needs rowDrawers.button for <id>` without it. */
export interface ButtonItemDrawerProps {
  action: ButtonBinding;
  hint?: string;
}
export type ButtonItemDrawer = (props: ButtonItemDrawerProps) => unknown;

/**
 * What PageView hands a screen's needs-write banner drawer (item 50(b)): the page's screen and its forms. The screen
 * imports NEEDS_WRITE_BANNER_DRAWER (src/components/form/needs-write-banner.tsx) as PageView's `rowDrawers.needsWrite`;
 * it draws one warn banner per form whose read says it needs a write (`form.needsWrite()`), above the sections under
 * `frame:<screen>#needs-write`. PageView throws `PageView needs rowDrawers.needsWrite for page` when a form needs a
 * write and no drawer is passed (never a silent blank).
 */
export interface NeedsWriteDrawerProps {
  screen: Screen;
  forms: readonly FormBinding<any>[];
}
export type NeedsWriteDrawer = (props: NeedsWriteDrawerProps) => unknown;

/**
 * What PageView hands a screen's group drawer (item 68 trim): a page `group` item (its legend or switch head, hint,
 * optional fold and items) and the page as drawn. The screen's own module supplies GROUP_DRAWER
 * (src/components/form/group.tsx) as PageView's `rowDrawers.group`; PageView throws `PageView needs
 * rowDrawers.group for <path>` without it.
 */
export interface GroupDrawerProps {
  view: FoldView;
  /** The group's legend words, or the switch whose own row heads it. */
  group: string | { switch: string };
  copy?: RowCopy<any>;
  hint?: string;
  fold?: FoldSpec<any>;
  items?: readonly unknown[];
  /** The group's own reset button (its `reset`), drawn by the screen's reset drawer; none, null. */
  end?: () => unknown;
  sectionId: string;
  /** The group's path key (item 68: its fold id prefix). */
  path: string;
  where?: string;
  renderItems: (items: readonly unknown[], prefix: string) => unknown;
}
export type GroupDrawer = (props: GroupDrawerProps) => unknown;

/**
 * What PageView hands a screen's reset-item drawer (item 68 trim, item 151's pattern): a page `reset` item's staged
 * defaults button. The screen's own module supplies RESET_ITEM_DRAWER (src/components/form/reset-button.tsx) as
 * PageView's `rowDrawers.reset`; PageView throws `PageView needs rowDrawers.reset for <item>` without it.
 */
export interface ResetDrawerProps {
  /** Drawn on its own in the page (not at the end of a heading): a button with an edge, never bare words at an indent. */
  alone?: true;
  screen: Screen;
  label: string;
  part?: string;
  fields: readonly FieldBinding<unknown>[];
}
export type ResetDrawer = (props: ResetDrawerProps) => unknown;
export interface ButtonRowProps {
  action: ButtonBinding;
  hint?: string;
  /** Drawn as a row of the menu it sits in (.popover-item), not as a button of its own. */
  menuRow?: boolean;
  /**
   * The opener button's parity part (item 125): its mark is `<id>#<part>` (e.g. `"open"` for a parity item naming
   * the opener, such as outreach.unlink#open). Left out, the opener has no mark of its own: the row root carries the
   * action's mark `<id>` around both the opener and its inline confirm. Plain data.
   */
  part?: string;
  /**
   * Words and part names for the inline confirm (item 65): each button's words left out is the action's label /
   * "Cancel"; `parts` names the marks' parts after the action's id — `question` (default "confirm", the group with
   * question, gate and options), `yes` (default "now") and `cancel` (default "cancel"). Plain data, never functions.
   */
  confirmCopy?: {
    confirm?: string;
    cancel?: string;
    /**
     * The open confirm group's accessible name in this placement (item 131), overriding the declaration's
     * `confirmName` or the `${name}?` fallback; `{…}` placeholders filled from the action's item 101 values. Plain
     * data, read on each render (so a screen's reactive expression fits: General's "Confirm going back to v0.18.2").
     */
    name?: string;
    parts?: { question?: string; yes?: string; cancel?: string };
    /** The yes button's look where it isn't the opener's: a quiet Remove in a row, red once it is asked. */
    look?: "destructive" | "primary";
  };
  /**
   * Draw `confirmAction` between the confirm button and Cancel (item 131), as General's Go Back confirm does (Go Back
   * Now, Read Their Notes, Cancel); left out, it follows the confirm and Cancel buttons as before. Plain data.
   */
  confirmActionBeforeCancel?: boolean;
  /**
   * One more declared action drawn inside the confirm beside the confirm and cancel buttons (General's "Read Their
   * Notes", general.version#read-notes): its own ButtonRow with its own mark and label from its declaration, disabled
   * while it or the confirm's action runs; not drawn outside the confirm. Its own ask is skipped: it runs where the
   * confirm already is.
   */
  confirmAction?: ActionBinding;
  /**
   * Its visible words in this place, instead of the declaration's label (item 82: "Manage office", "Retry", a view's
   * live "Shortening 37 titles…"), and its accessible name unless `name` is given. Plain data, read on each render.
   */
  label?: string;
  /**
   * Its accessible name when the visible label repeats across rows (item 78: "Remove Notes", "Manage office"):
   * `aria-label`. Left out, its visible label names it. Plain data.
   */
  name?: string;
  /**
   * An icon drawn before the button's label with the existing Icon component (item 139: `icon: "undo"`, `iconSmall:
   * true` for today's `<Icon name="undo" small />`); decorative (aria-hidden), so the accessible name and label stay
   * the button's own. Plain data; overrides a part declaration's `icon`.
   */
  icon?: string;
  /** Draw the icon small (16px); overrides a part declaration's `iconSmall`. */
  iconSmall?: boolean;
  /** Its small look beside `button`: `"sm"` adds `button-sm` (item 139). Overrides a part's `size`. */
  size?: "sm";
  /**
   * Its look beyond the plain `.button`: `"destructive"` draws base.css `button-destructive`, `"quiet"` draws
   * `button-ghost` (item 90), `"primary"` draws `button-primary` (item 142); overrides a part declaration's `look`. The
   * inline confirm's own buttons stay the plain `.button` and Cancel `.button button-ghost`. Plain data.
   */
  look?: "destructive" | "quiet" | "primary";
  /** A tooltip on the button (item 95): plain words, drawn as its title attribute; never its name. */
  title?: string;
  /**
   * Opt-in (item 142, Keyboard's KEY-022 Delete Set on the last set): a button off for a declared reason
   * (`action.disabled()`) stays focusable — `aria-disabled="true"` without the native `disabled` attribute, its reason
   * named in `aria-describedby`, and presses ignored as item 119's controls do — so a person can reach it and hear why.
   * Left out, a declared-disabled button keeps the native `disabled` attribute as today.
   */
  focusableWhenDisabled?: boolean;
  /**
   * Where a failed press's words go (item 161): left out, under the button in the row as today (`.field-error`,
   * `role="alert"`); `"slot"`, nowhere in the row — the screen draws the same binding's failure in its own place
   * with ActionErrorSlot (src/components/form/action-error-slot.tsx, marked `<id>#error`), as Public links' resync
   * sheet does inside its body. Plain data; R1 requires exactly one slot for a slot-placed button and the action's
   * failure drawn once there (an error banner), never under the button. The button keeps focus either way.
   */
  errorPlacement?: "slot";
}

/**
 * A part-pick button's props (item 120): a button bound to a field (or a part of a composite) that picks one value
 * through its binding (Voice's "Use This Model" picks voice.model, marked voice.model#choose), so the form saves as
 * usual. A press calls `field.pick(value)`. The mark `<field id>#<part>` is on the button; `label` is its visible
 * words and (unless `name` names it when the label repeats) its accessible name, plain data from the page's copy
 * (R1 checks the accessible name against the editor's copy word); the copy word may be a plain-data item template
 * ("Remove {name}", "Edit {name}", desk 6 S1) that the screen fills per item, and the button draws and is named by
 * the filled words — R1 accepts a name matching the copy word or that template filled in, and any other text is red;
 * `disabled` is the screen's own reason it can't be
 * pressed now, plain data, or null. A value the field refuses (not one of its declared choices, or failing its rule)
 * throws at render, so the button can never pick it. Own module, not the shared page chunk (lazy).
 */
export interface PartPickButtonProps<T> {
  field: RowBinding<T>;
  /** Its parity part: the button is marked `<field id>#<part>` (e.g. `voice.model#choose`). */
  part: string;
  /** The value a press picks through `field.pick(value)`. */
  value: T;
  /** Its visible words and accessible name, plain data ("Use This Model"), or the filled item template the page's
   * copy word gives the part for this item ("Remove {name}" filled to "Remove Get Things Moving"). */
  label: string;
  /** Its accessible name when the visible label repeats across rows, plain data (may be the filled item template too). */
  name?: string;
  /** The screen's own reason it can't be pressed now, plain data, or null. */
  disabled?: string | null;
  /** On a line of its own (`.form-actions`): the full 44px button. Left out, the small one a row's control takes. */
  ownLine?: true;
}

/**
 * A part-save button's props (item 126): a button bound to a field (or a part of a composite) that saves its typed
 * value through its form (`field.form.save()`): Accounts' Save Name over a login's label part, Decisions' Save Key
 * over the key. It is off while the field has a problem, is unchanged, is disabled (`field.disabled()`) or its form
 * is saving; while its own form saves it is aria-disabled and ignores a press (item 119). A landed save calls
 * `onSaved` (Accounts closes its rename box). `label` is plain data read on each render (a screen may pass a
 * reactive busy word, "Checking…" while the form saves). Own module, not the shared page chunk (lazy).
 */
export interface PartSaveButtonProps<P> {
  field: RowBinding<P>;
  /** Its visible words and accessible name, plain data, read on each render ("Save Name", "Save Key"). */
  label: string;
  /** Called once a save lands (`status: "saved"`), never on a refusal or failure. */
  onSaved?: () => void;
}

/**
 * A bespoke editor's props (gate G3): one field binding per setting its page item names, from the same form, and
 * the page's words for it by part. Never a raw value and a handler: an editor changes a value only through its
 * fields' `input` and `pick`, so its save, its problems and its proof are the form's.
 */
export interface EditorProps<Ids extends SettingOnlyId> {
  fields: { readonly [I in Ids]: FieldBinding<ValueOf<I>> };
  /**
   * One part of one of its settings, bound by its form (`FormBinding.part`): the Editor host passes its own form's
   * `part`, so an editor's parts are the form's (their typed text, rule, dirty and save are the form's).
   */
  part<I extends Ids, P>(id: I, spec: PartSpec<ValueOf<I>, P>): PartBinding<P>;
  /**
   * The editor's own words by part, plus its model list's "couldn't check" banner (`copy.unchecked`: the kit's Editor
   * host draws it under `<setting>#options-unchecked` while `offer.failed()`, its Check Again calling `offer.retry`).
   */
  copy?: EditorCopy;
  /**
   * The screen's live offer read (item 107, change 13): the Editor host passes it from PageView, so an editor knows when
   * its model list couldn't be read (`failed()`) and can read it again (`retry()`), as its own options-unchecked banner
   * (drawn by the host from `copy.unchecked`) does.
   */
  offer?: OfferRead;
}
