/**
 * Settings kit contract (b): the field binding and the row. Types only: no runtime code, no DOM, no Solid.
 *
 * A row never takes a raw value and an onInput. It takes a field binding, which is made from one declared setting
 * and one save unit (a form) of its page. The binding keeps what was typed, carries the problem in the shared rule's
 * own words (shared/form-rules.ts, the rule the server checks too) and blocks the save. The save goes through the
 * form, which is built from a `FormSpec` over a `Transport`. The browser hands it the page's fetch; the proof hands it
 * the in-process app (rule R2), and nothing else differs between the two.
 *
 * Accessors are plain functions. In the page they are reactive (Solid signals); in the proof they are plain cells.
 */
import type { Action, Fact, Screen, Setting } from "../settings/declare";
import type { InForceOf, SettingOnlyId, ValueOf } from "./read-point";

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
}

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
  /** The first field's problem in page order, "{label}: {sentence}", or null. Save waits while there is one. */
  problem(): string | null;
  saving(): boolean;
  /** Why the last save failed, until the next edit, discard or save. */
  error(): SaveFailure | null;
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
  readonly spec: FormSpec<Ids>;
  field<I extends Ids>(id: I): FieldBinding<ValueOf<I>>;
}

/**
 * One setting's field in a form. The declaration (`decl`) is the row's handle: its label, kind, rule, choices,
 * default, store and followers. A row reads everything else from here, and changes the value only through
 * `input` (a box: what was typed, kept as typed) or `pick` (a switch, a choice, a picker).
 */
export interface FieldBinding<T> {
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
  /** The read point, when the form's read carries it: the row says why another value acts. */
  inForce(): InForceOf<SettingOnlyId>[SettingOnlyId] | undefined;
  /** The field's one sentence, or null: the shared rule's own words, the same the server refuses in. */
  problem(): string | null;
  dirty(): boolean;
  /** Shown, by the declaration's `visibleWhen` over the form's draft. */
  shown(): boolean;
  /** Why it can't be changed now (`enabledWhen`'s reason, a save in flight, not read yet), or null. */
  disabled(): string | null;
  input(raw: string): void;
  pick(value: T): void;
  /** Its default, staged like any edit (a section's Reset to Defaults). */
  toDefault(): void;
}

/** A read-only fact's row: its declaration and what it says now. */
export interface FactBinding {
  readonly decl: Fact;
  text(): string | null;
  loading(): boolean;
  error(): string | null;
}

/**
 * A button's row: its declaration (label, confirm question, effects) and its press. `press` asks first through
 * `ask` when the declaration has a question, then runs over the page's transport.
 */
export interface ActionBinding {
  readonly decl: Action;
  press(ask: (question: string) => Promise<boolean>): Promise<SaveOutcome>;
  running(): boolean;
  error(): SaveFailure | null;
  disabled(): string | null;
}

/** One option's words, for a choice row. `part`: its parity part, when it isn't the value ("technical" for "default"). */
export interface OptionCopy {
  label: string;
  hint?: string;
  part?: string;
}

/** A choice value as a key of its copy: "eager", "30", "null". */
export type ChoiceKey<T> = T extends null ? "null" : T extends string | number ? `${T}` : never;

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
  placeholder?: string;
} & (IsChoice<T> extends true ? { choices: { readonly [K in ChoiceKey<T>]: OptionCopy } } : { choices?: { readonly [K in ChoiceKey<T>]?: OptionCopy } });

/** Literal unions of strings (or numbers, or with null) that aren't wide types and aren't booleans. */
export type IsChoice<T> = [T] extends [boolean] ? false : [Exclude<T, null>] extends [string | number] ? (string extends Exclude<T, null> ? false : number extends Exclude<T, null> ? false : true) : false;

/** A setting's row: switch, choice, number, text (gate G1); list and model (G2). */
export interface RowProps<T> {
  field: FieldBinding<T>;
  copy?: RowCopy<T>;
}
export interface FactRowProps {
  fact: FactBinding;
  hint?: string;
}
export interface ButtonRowProps {
  action: ActionBinding;
  hint?: string;
}
