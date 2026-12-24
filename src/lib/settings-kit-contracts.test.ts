// The Settings kit's contracts the page files don't exercise: the hand-off record (shared/settings-kit/read-point.ts
// `HandOff`), the bindings' brand (field.ts) and a page's parity marks (page.ts `PartOf`). The type checker holds them: each @ts-expect-error line below is a
// case it must refuse, so `pnpm run typecheck` fails if it stops refusing one. The run checks the hand-off names rule.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HANDOFF_KINDS, type ActionBinding, type ActionPartBinding, type ActionPartDecl, type AtOnce, type ButtonRowProps, type CompositeGridCopy, type ConfirmAnswer, type ConfirmAsk, type ConfirmOptionAsk, type ConfirmQuestion, type DisclosureBinding, type DisclosureDoc, type DisclosureRowProps, type DynamicChoice, type EditorCopy, type EditorProps, type FieldBinding, type FormBinding, type FormSpec, type FormStatus, type HandOff, type InForce, type ModelNoneSeed, type ModelRefPick, type ModelThinkingCopy, type ModelWords, type Page, type PageAction, type PartBinding, type PartOf, type PartSpec, type ReorderCopy, type ReorderProps, type ResetPartOf, type RowBinding, type RowConfirmBinding, type RowCopy, type RowProps, type SaveOutcome } from "../../shared/settings-kit";
import type { WorkerChoice } from "../../shared/protocol";
import type { ActionPartSpec, EditVariantId, EditVariantSpec, OptionsFrom } from "../../shared/settings/declare";
import type { CompositeEditButtonProps } from "../components/form/composite-edit";
import type { ActionErrorSlotProps } from "../components/form/action-error-slot";
import { SETTINGS, type Setting } from "../../shared/settings/index";
import { handOffProblems } from "./settings-kit/handoff-rules.test.helper";
import { bindForTest } from "./settings-kit/testing.test.helper";
import "./settings-kit/all-declarations.test.helper";

const ok: HandOff<{ review: boolean }> = {
  kind: "chat",
  by: "server/chat-manager.ts#launchRecord",
  contexts: ["new-chats"],
  carries: ["server/chat-manager.ts"],
  base: { "alignment.review": true },
  build: async () => ({ review: true }),
};

export const REFUSED: HandOff[] = [
  // @ts-expect-error it names the modules it carries followers through
  { kind: "chat", by: "server/chat-manager.ts#launchRecord", contexts: ["new-chats"], build: async () => null },
  // @ts-expect-error at least one
  { kind: "chat", by: "server/chat-manager.ts#launchRecord", contexts: ["new-chats"], carries: [], build: async () => null },
  // @ts-expect-error base values are declared settings'
  { kind: "chat", by: "server/chat-manager.ts#launchRecord", contexts: ["new-chats"], carries: ["server/chat-manager.ts"], base: { "alignment.nope": true }, build: async () => null },
  // @ts-expect-error it hands settings to at least one place
  { kind: "chat", by: "server/chat-manager.ts#launchRecord", contexts: [], carries: ["server/chat-manager.ts"], build: async () => null },
  // @ts-expect-error base values are settings', never a button's
  { kind: "chat", by: "server/chat-manager.ts#launchRecord", contexts: ["new-chats"], carries: ["server/chat-manager.ts"], base: { "search.start": 1 }, build: async () => null },
  // @ts-expect-error each base value is its own setting's type
  { kind: "chat", by: "server/chat-manager.ts#launchRecord", contexts: ["new-chats"], carries: ["server/chat-manager.ts"], base: { "alignment.review": "yes" }, build: async () => null },
  // @ts-expect-error a kind of hand-off that isn't listed
  { kind: "browser", by: "server/chat-manager.ts#launchRecord", contexts: ["new-chats"], carries: ["server/chat-manager.ts"], build: async () => null },
];
// @ts-expect-error a record is plain JSON: a Date would compare by more than its bytes
export const NOT_JSON: HandOff<{ at: Date }> = { ...ok, build: async () => ({ at: new Date() }) };

// @ts-expect-error a field binding is made by a form, never by hand
export const HAND_MADE: FieldBinding<boolean> = { decl: SETTINGS["alignment.review"], form: null as never, text: () => "", value: () => true, saved: () => true, inForce: () => undefined, atOnce: () => null, problem: () => null, dirty: () => false, shown: () => true, disabled: () => null, input: () => {}, pick: () => {}, toDefault: () => {} };
// A field's read point is its own setting's: a switch's says a boolean.
export const inForceOfSwitch = (f: FieldBinding<boolean>): InForce<boolean> | undefined => f.inForce();
// @ts-expect-error and not another type's
export const inForceWrong = (f: FieldBinding<boolean>): InForce<string> | undefined => f.inForce();
// An immediate field's own save (AtOnce, field.ts; change 2 since the freeze): saving, saved with the server's notes,
// or failed with the server's reason; never a failure without its reason, a saved state without its notes.
export const AT_ONCE: AtOnce[] = [{ state: "saving" }, { state: "saved", notes: [] }, { state: "failed", failure: { message: "Refused.", partial: false } }];
// @ts-expect-error a failed save carries the server's reason
export const AT_ONCE_NO_REASON: AtOnce = { state: "failed" };
// @ts-expect-error a landed save carries its notes (none is [])
export const AT_ONCE_NO_NOTES: AtOnce = { state: "saved" };
// @ts-expect-error no other state
export const AT_ONCE_OTHER: AtOnce = { state: "queued" };
export const atOnceOf = (f: FieldBinding<boolean>): AtOnce | null => f.atOnce();
// What a form's last landed save said (FormStatus.said, field.ts; change 3 since the freeze): the server's notes, none
// as [], or null when there is nothing to say; never one sentence, never undefined.
export const saidOf = (f: FormStatus): readonly string[] | null => f.said();
// @ts-expect-error a list of notes, never one sentence
export const saidOne = (f: FormStatus): string | null => f.said();
// @ts-expect-error null when nothing landed, never undefined
export const saidUndefined = (f: FormStatus): readonly string[] | undefined => f.said();
// A page's parity mark (PartOf, page.ts): a frame part or a part of one of the screen's declarations. Change 5 since
// the freeze narrowed PartOf: a declared action's bare id is a reset's part only (ResetPartOf, e.g. Alignment's
// `alignment.reset`), never a view's part.
export const PARTS: PartOf<"alignment">[] = ["frame:alignment#reset", "alignment.eagerness#careful"];
// @ts-expect-error an action's bare id is a reset's part only, never a view's or another mark's (change 5)
export const PART_ACTION: PartOf<"alignment"> = "alignment.reset";
// A reset's part may be one of the screen's declared actions by its own id, or a part as above.
export const RESET_PARTS: ResetPartOf<"alignment">[] = ["alignment.reset", "frame:alignment#reset", "alignment.eagerness#careful"];
// @ts-expect-error another screen's action is no reset part
export const RESET_OTHER_SCREEN: ResetPartOf<"alignment"> = "general.check-now";
// @ts-expect-error a setting is marked by a part, never by its bare id (the bare id is the row's own mark)
export const PART_SETTING: PartOf<"alignment"> = "alignment.eagerness";
// @ts-expect-error another screen's action
export const PART_OTHER_SCREEN: PartOf<"alignment"> = "general.check-now";
// @ts-expect-error an id the screen doesn't declare
export const PART_UNDECLARED: PartOf<"alignment"> = "alignment.nope";
// @ts-expect-error a fact by its bare id (a fact's row carries it already)
export const PART_FACT: PartOf<"memory"> = "memory.how-it-works";

// Change 4 since the freeze. A part of a composite (PartBinding, field.ts) is made by its form alone (form.part), as a
// field is; its handle is never a declaration, so a part can't pass for a declared setting.
// @ts-expect-error a part binding is made by a form, never by hand
export const HAND_MADE_PART: PartBinding<number> = { decl: { id: "public-links.gateway#port", label: "Local port", kind: "number", of: SETTINGS["public-links.gateway"] }, form: null as never, text: () => "", value: () => 1, saved: () => 1, inForce: () => undefined, atOnce: () => null, problem: () => null, dirty: () => false, shown: () => true, disabled: () => null, input: () => {}, pick: () => {} };
export const partOf = (f: FormBinding<"public-links.gateway">): PartBinding<number> => f.part("public-links.gateway", { key: "port", label: "Local port", kind: "number" });
// @ts-expect-error a part's handle is no declared setting
export const partAsSetting = (p: PartBinding<number>): Setting<number> => p.decl;
// @ts-expect-error a part's spec reads its own composite's value
export const partWrongWhole = (f: FormBinding<"public-links.gateway">) => f.part("public-links.gateway", { key: "port", label: "Local port", kind: "number", read: (w: string) => w.length });
// A row takes a field or a part.
export const rowOverPart = (p: PartBinding<number>): RowProps<number> => ({ field: p });
// A model row's None (RowCopy.none): words only, and only on a setting that may hold none.
export const NONE_COPY: RowCopy<WorkerChoice | null> = { picker: "worker", none: { form: "select", none: { label: "None" }, some: { label: "A model" } }, unchecked: { title: "Couldn't check which models are offered.", body: "Your saved choice stays, marked not verified.", retry: "Check Again" }, refused: "Your saved fallback model is unchanged." };
// @ts-expect-error a setting that can't hold none has no None
export const NONE_ON_PRIMARY: RowCopy<WorkerChoice> = { picker: "worker", none: { form: "select", none: { label: "None" }, some: { label: "A model" } } };
// @ts-expect-error None is words, never a function that makes a value
export const NONE_START: RowCopy<WorkerChoice | null> = { picker: "worker", none: { form: "select", none: { label: "None" }, some: { label: "A model" }, start: () => null } };
// @ts-expect-error None is a select or a switch: the row names which
export const NONE_NO_FORM: RowCopy<WorkerChoice | null> = { picker: "worker", none: { none: { label: "None" }, some: { label: "A model" } } };
// Change 9 (round 4's fallback switch, amending change 4): a fallback switch's words; offLine is required, a select's options are not it.
export const NONE_SWITCH: RowCopy<WorkerChoice | null> = { picker: "worker", none: { form: "switch", label: "Fallback", offLine: "No fallback: sessions keep their titles." } };
// @ts-expect-error a switch says what is shown while it is off
export const NONE_NO_OFF: RowCopy<WorkerChoice | null> = { picker: "worker", none: { form: "switch", label: "Fallback" } };
// @ts-expect-error a switch has no select's options
export const NONE_MIX: RowCopy<WorkerChoice | null> = { picker: "worker", none: { form: "switch", label: "Fallback", offLine: "No fallback.", some: { label: "A model" } } };
// A switch row's checkbox style (item 114, change 14): plain data, only "checkbox".
export const SWITCH_CHECKBOX: RowCopy<boolean> = { form: "checkbox", hint: "Checks a box." };
// @ts-expect-error the only switch form is "checkbox"
export const SWITCH_FORM_OTHER: RowCopy<boolean> = { form: "switch" };
// Item 75 (change 57): a text box whose label is read aloud, not drawn (RowCopy.hideLabel, plain data, only true).
export const TEXT_HIDE_LABEL: RowCopy<string> = { hideLabel: true, hint: "Read before every decision." };
// @ts-expect-error hideLabel is only true
const TEXT_HIDE_LABEL_FALSE: RowCopy<string> = { hideLabel: false };
void TEXT_HIDE_LABEL_FALSE;
// Item 164: a model row may hide its legend too (the none switch's label shows the row's name).
export const MODEL_HIDE_LABEL: RowCopy<WorkerChoice | null> = { picker: "worker", hideLabel: true, none: { form: "switch", label: "Fallback", offLine: "No fallback." } };

// Change 16 (item 95): a row's tooltip is plain words (RowCopy.title), and a button's title is plain words too
// (ButtonRowProps.title). Items 78/82/90: a button's per-placement label, its per-row accessible name and its look are
// plain data too.
export const ROW_TITLE: RowCopy<boolean> = { title: "Draws a picture when it helps." };
// @ts-expect-error a tooltip is plain words, never a function
const ROW_TITLE_FN: RowCopy<boolean> = { title: () => "Draws a picture when it helps." };
export const BUTTON_PLACEMENT: ButtonRowProps = { action: null as never, label: "Manage office", name: "Manage office", look: "destructive", title: "Remove this sender." };
export const BUTTON_QUIET: ButtonRowProps = { action: null as never, look: "quiet" };
// @ts-expect-error a button's look is destructive or quiet only
const BUTTON_LOOK_OTHER: ButtonRowProps = { action: null as never, look: "danger" };
// @ts-expect-error a placement label is plain words
const BUTTON_LABEL_FN: ButtonRowProps = { action: null as never, label: () => "Manage" };
// Item 17: a list row drawn as one textarea of `rows` lines.
export const LIST_LINES: RowCopy<string[]> = { lines: { rows: 3 }, placeholder: "~/work/client" };
// @ts-expect-error lines gives its row count as a number
const LIST_LINES_BAD: RowCopy<string[]> = { lines: { rows: "3" } };
// @ts-expect-error lines is plain data, never a function
const LIST_LINES_FN: RowCopy<string[]> = { lines: () => ({ rows: 3 }) };
// Item 87: a fact part's disclosure (DisclosureBinding, DisclosureRowProps) opens a document in the reading window
// and saves nothing. Its words are plain data; the read answers the document.
export const DISCLOSURE_DOC: DisclosureDoc = { title: "Release notes", subtitle: "v0.42.0", markdown: "# Notes" };
// @ts-expect-error a disclosure's document carries its markdown
const DISCLOSURE_DOC_NO_MARKDOWN: DisclosureDoc = { title: "Release notes" };
export const DISCLOSURE_PROPS: DisclosureRowProps = {
  disclosure: { decl: SETTINGS["general.version"], part: "built-in-notes", label: "Release Notes", failed: "Couldn't read the release notes.", offered: () => true, disabled: () => null, read: async () => DISCLOSURE_DOC },
  title: "Read this copy's built-in notes",
};
// @ts-expect-error a disclosure's words are plain strings
const DISCLOSURE_LABEL_BAD: DisclosureBinding = { decl: SETTINGS["general.version"], part: "built-in-notes", label: 3, failed: "x", offered: () => true, disabled: () => null, read: async () => DISCLOSURE_DOC };

// Change 8 (item 62): a button's confirm carries boolean options (ConfirmOptionAsk, ConfirmAnswer; ActionBinding.press
// widened). An answer is a plain boolean or `{ yes, options }`; each offered option has a boolean default.
export const confirmAsk = (a: ActionBinding): Promise<SaveOutcome> => a.press(async (q, options): Promise<ConfirmAnswer> => (options.length ? { yes: true, options: { [options[0]!.key]: true } } : q.length > 0));
export const confirmPlain = (a: ActionBinding): Promise<SaveOutcome> => a.press(async (q) => q.length > 0);
// @ts-expect-error an answer object carries each option's value by key
export const CONFIRM_NO_OPTIONS: ConfirmAnswer = { yes: true };
// @ts-expect-error an answer object says yes or no
export const CONFIRM_NO_YES: ConfirmAnswer = { options: {} };
// @ts-expect-error an option's value is a boolean
export const CONFIRM_BAD_VALUE: ConfirmAnswer = { yes: true, options: { "delete-data": "yes" } };
// @ts-expect-error every offered option says its boolean default (never omitted)
export const CONFIRM_ASK_NO_DEFAULT: ConfirmOptionAsk = { key: "delete-data", label: "Also delete its data" };

// Change 20 (item 65): a confirm's question is one string or several lines; asking() carries it; ButtonRow props carry
// own button words/part names and a declared confirmAction; change 22 (item 110): a gated confirm's answer carries the
// typed text.
export const CONFIRM_QUESTION: ConfirmQuestion[] = ["One line.", ["First line.", "Second line."]];
export const CONFIRM_TYPED: ConfirmAnswer = { yes: true, options: {}, typed: "UNLINK" };
export const CONFIRM_ASK: ConfirmAsk = { question: ["First line."], options: [{ key: "delete-data", label: "Also delete its data", default: false }] };
export const BUTTON_CONFIRM_COPY: ButtonRowProps = {
  action: null as never,
  confirmCopy: { confirm: "Restart Now", cancel: "Cancel", parts: { question: "confirm-back", yes: "back-now", cancel: "cancel" } },
};
// @ts-expect-error a confirm's typed gate text is a string
export const CONFIRM_TYPED_BAD: ConfirmAnswer = { yes: true, options: {}, typed: 7 };
// @ts-expect-error a confirmCopy part name is a string
export const BUTTON_CONFIRM_PARTS_BAD: ButtonRowProps = { action: null as never, confirmCopy: { parts: { question: 1 } } };

// An editor gets one binding per setting it names, each of its own type.
export const editorFields = (p: EditorProps<"alignment.review" | "alignment.style">): [boolean | undefined, "pm" | "simplified" | "default" | undefined] => [
  p.fields["alignment.review"].value(),
  p.fields["alignment.style"].value(),
];
// Change 7 (item 56b): an editor also gets its form's `part`, so it binds a composite's parts through the same form
// (their typed text, rule, dirty and save are the form's), never by reaching into a field's form.
export const editorPartOf = (p: EditorProps<"public-links.gateway">): PartBinding<number> => p.part("public-links.gateway", { key: "port", label: "Local port", kind: "number" });
// Hand-made props with fields alone are refused: they miss the form's part (copy is optional).
// @ts-expect-error an editor's props carry its form's part
export const EDITOR_NO_PART: EditorProps<"alignment.review"> = { fields: {} as never };
// @ts-expect-error a part's spec reads its own composite's value, as form.part does
export const editorPartWrongWhole = (p: EditorProps<"public-links.gateway">) => p.part("public-links.gateway", { key: "port", label: "Local port", kind: "number", read: (w: string) => w.length });
// Change 13 (item 107): the screen's live offer read reaches the editor (EditorProps.offer), and its model list's
// "couldn't check" banner words live in the editor's copy (`copy.unchecked`, the shape RowCopy.unchecked takes).
export const EDITOR_OFFER: EditorProps<"alignment.review"> = { fields: {} as never, part: (() => undefined) as never, offer: { failed: () => true, retry: () => undefined } };
export const EDITOR_UNCHECKED_COPY: EditorProps<"alignment.review"> = {
  fields: {} as never,
  part: (() => undefined) as never,
  copy: { note: "x", unchecked: { title: "Couldn't check which models are offered.", body: "Your saved choices stay, marked not verified.", retry: "Check Again" } },
};
// @ts-expect-error an offer's failure state is a boolean function
export const EDITOR_OFFER_BAD: EditorProps<"alignment.review"> = { fields: {} as never, part: (() => undefined) as never, offer: { failed: "no" } };
// @ts-expect-error an unchecked banner needs its button's words too
export const EDITOR_UNCHECKED_PARTIAL: EditorProps<"alignment.review"> = { fields: {} as never, part: (() => undefined) as never, copy: { unchecked: { title: "Couldn't check.", body: "Not verified." } } };

// Item 52 (contract field): a button row draws over a declared action or a part of one (ButtonBinding). A part's
// declaration is never an Action or Setting: its id carries "#<key>" and `of` names its base (action or setting).
export const PART_BUTTON: ButtonRowProps = {
  action: {
    decl: { id: "voice.device-settings#entry", label: "Use These Settings", of: SETTINGS["voice.device-settings"] },
    press: async () => ({ status: "saved", notes: [] }),
    running: () => false,
    error: () => null,
    disabled: () => null,
    asking: () => null,
    typed: () => "",
    input: () => {},
  },
};
export const PART_OF_SETTING = (d: typeof SETTINGS["voice.device-settings"]): ActionPartDecl => ({ id: "voice.device-settings#entry", label: "Use These Settings", of: d });
// @ts-expect-error a part's mark carries its key after the declaration's id
export const PART_ID_NO_KEY: ActionPartDecl = { id: "voice.device-settings", label: "Use These Settings", of: SETTINGS["voice.device-settings"] };
// @ts-expect-error a part belongs to an action or a setting, never a fact
export const PART_OF_FACT: ActionPartDecl = { id: "voice.status#entry", label: "Entry", of: SETTINGS["voice.status"] };
// @ts-expect-error a part binding carries its confirm state too
export const PART_MISSING_CONFIRM_STATE: ActionPartBinding = { decl: PART_OF_SETTING(SETTINGS["voice.device-settings"]), press: async () => ({ status: "saved", notes: [] }), running: () => false, error: () => null, disabled: () => null };
// Item 127/main-chat ruling: a part only shown while something is in progress opts out of find with find: false (plain data).
export const PART_FIND_FALSE: ActionPartSpec = { key: "cancel", label: "Cancel", find: false };
// @ts-expect-error only find: false is allowed: a part is findable unless it opts out
export const PART_FIND_TRUE: ActionPartSpec = { key: "cancel", label: "Cancel", find: true };

// Item 142: a part's label may be a plain-data template with declared variants (and its look may be "primary");
// a row-raised confirm binding (RowConfirmBinding) asks with a question and answers a ConfirmAnswer; a button may opt
// to stay focusable while declared-disabled; a field's options() answers its choice options; an optionsFrom choice
// names its source setting's key and label fields.
export const PART_VARIANTS: ActionPartSpec = { key: "reset", label: "Reset", variants: ["Back to {default}"], look: "primary" };
// Item 156: a composite setting's declared edit action (stages, plus a declared effect: route and plain-data body).
export const EDIT_PART: ActionPartSpec = { key: "new", label: "New Profile", edit: { stages: ["rows", "library"] } };
export const EDIT_PART_EFFECT: ActionPartSpec = {
  key: "reset",
  label: "Reset to Defaults",
  edit: { stages: ["rows"], effect: { route: "/api/profiles/mine/delete", method: "PUT", body: { key: "{key}", reset: true } } },
};
// @ts-expect-error an effect body's values are plain data (string, number or boolean), never a function
export const EDIT_PART_BAD_BODY: ActionPartSpec = { key: "x", label: "X", edit: { stages: ["rows"], effect: { route: "/x", body: { f: () => 1 } } } };
// @ts-expect-error an effect's method is POST or PUT
export const EDIT_PART_BAD_METHOD: ActionPartSpec = { key: "x", label: "X", edit: { stages: ["rows"], effect: { route: "/x", method: "DELETE" } } };
// @ts-expect-error a part's look is one of the three base.css looks
export const PART_LOOK_OTHER: ActionPartSpec = { key: "reset", label: "Reset", look: "danger" };
// Item 163: a switch-form none's seed (ModelNoneSeed): plain-data 101 templates filled from the row's values map,
// staged when the switch turns on (Summaries' Fallback starts as fallbackFor(primary)); with the switch as with the select.
export const NONE_SEED: ModelNoneSeed = { backend: "{backend}", model: "", effort: "" };
export const ROW_NONE_SEED: RowCopy<WorkerChoice | null> = { picker: "worker", none: { form: "switch", label: "Fallback", offLine: "No fallback.", seed: NONE_SEED } };
// @ts-expect-error a seed is plain data (a string template), never a function
export const NONE_SEED_FN: ModelNoneSeed = { backend: (p: { backend: string }) => p.backend };
// @ts-expect-error a seed's backend is a string template, never a number
export const NONE_SEED_BAD_BACKEND: ModelNoneSeed = { backend: 1 };
// Item 169: the select none takes the same seed (a literal seed works: Decisions' fallbackOn(true) claude-code).
export const ROW_SELECT_NONE_SEED: RowCopy<WorkerChoice | null> = { picker: "worker", none: { form: "select", none: { label: "None" }, some: { label: "A model" }, seed: { backend: "claude-code" } } };
// Item 160: each declared variant of a composite edit part has its own id, its own label and its own declared change;
// the button's variant prop and createEditPart's option take a declared variant id ("add" | "remove").
export const EDIT_PART_VARIANTS: ActionPartSpec = {
  key: "fallback",
  label: "Add Fallback",
  edit: { stages: ["library"] },
  editVariants: [
    { id: "add", label: "Add Fallback", edit: { stages: ["library"] } },
    { id: "remove", label: "Remove Fallback", edit: { stages: ["library"] } },
  ],
};
export const EDIT_VARIANT_SPEC: EditVariantSpec = { id: "remove", label: "Remove Fallback", edit: { stages: ["library"] } };
export const EDIT_VARIANT_ID: EditVariantId = "remove";
// @ts-expect-error a variant id is one of the declared ids (add, remove), never a misspelt one
export const EDIT_VARIANT_ID_BAD: EditVariantId = "remvoe";
// @ts-expect-error a variant's id is a declared variant id, never a misspelt one
export const EDIT_VARIANT_BAD_ID: EditVariantSpec = { id: "remvoe", label: "Remove Fallback", edit: { stages: ["library"] } };
// @ts-expect-error a variant carries its own declared staged change
export const EDIT_VARIANT_NO_EDIT: EditVariantSpec = { id: "remove", label: "Remove Fallback" };
export const EDIT_BUTTON_VARIANT: CompositeEditButtonProps["variant"] = "remove";
// @ts-expect-error the screen passes a declared variant id: a misspelt one fails the type checker
export const EDIT_BUTTON_VARIANT_BAD: CompositeEditButtonProps["variant"] = "remvoe";
export const BUTTON_PRIMARY: ButtonRowProps = { action: null as never, look: "primary", focusableWhenDisabled: true };
// Item 161 (contract field): a button row may route its failure to the screen's ActionErrorSlot instead of the row.
export const BUTTON_ERROR_SLOT: ButtonRowProps = { action: null as never, errorPlacement: "slot" };
// @ts-expect-error errorPlacement is only "slot" (the kit's ActionErrorSlot draws the failure there)
const BUTTON_ERROR_OTHER: ButtonRowProps = { action: null as never, errorPlacement: "body" };
void BUTTON_ERROR_OTHER;
export const SLOT_PROPS: ActionErrorSlotProps = { action: null as never as ActionBinding };
// @ts-expect-error a slot names the binding whose failure it draws
const SLOT_NO_ACTION: ActionErrorSlotProps = {};
void SLOT_NO_ACTION;
export const OPTIONS_FROM: OptionsFrom = { setting: "keyboard.sets", key: "id", label: "name" };
export const fieldOptions = (f: FieldBinding<"a" | "b">): readonly ("a" | "b")[] => f.options();
export const ROW_CONFIRM_ASK = (b: RowConfirmBinding): Promise<ConfirmAnswer> => b.ask(["Use it anyway?"]);
// @ts-expect-error a row confirm's answer carries a ConfirmAnswer
export const ROW_CONFIRM_ANSWER_BAD = (b: RowConfirmBinding): void => b.answer("yes");
export const PAGE_ACTION: PageAction = null as never as RowConfirmBinding;
// Item 123 (contract fields): a reorder control's plain-data words (ReorderCopy: up, down, upName, downName) and its
// props over a list field or list part (ReorderProps<T>.field: RowBinding<T[]>); a page editor's copy may carry a
// ReorderCopy under a mark for R1; a list part's PartSpec.kind is "list".
export const REORDER_COPY: ReorderCopy = { up: "Up", down: "Down", upName: "Move {item} up", downName: "Move {item} down" };
// @ts-expect-error a reorder control names both buttons' accessible names
const REORDER_NO_DOWN_NAME: ReorderCopy = { up: "Up", down: "Down", upName: "Move {item} up" };
void REORDER_NO_DOWN_NAME;
export const REORDER_PROPS = (field: RowBinding<string[]>, part: PartBinding<string[]>): ReorderProps<string>[] => [
  { field, index: 0, count: 2, item: "A", copy: REORDER_COPY },
  { field: part, index: 1, count: 2, item: "B", copy: REORDER_COPY, part: "move", disabled: "One action is running." },
];
export const EDITOR_COPY_REORDER: EditorCopy = { "accounts.claude-order#move": REORDER_COPY, replace: "Replace" };

// SUM-019 (RowCopy words field, plain data): a model row's warning state ("Neither title model can run right now.").
export const ROW_UNUSABLE: RowCopy<string | null> = { unusable: { title: "Neither title model can run right now.", body: "Primary: No login. Fallback: Off." } };
export const ROW_UNUSABLE_OF: RowCopy<string | null> = { unusable: { title: "Neither title model can run right now.", body: "Primary: No login.", of: "summaries.titles-primary" } };
// @ts-expect-error the warning carries its body as well as its title
export const ROW_UNUSABLE_NO_BODY: RowCopy<string | null> = { unusable: { title: "Neither title model can run right now." } };

// Item 113 (contract fields): a model part (PartSpec.kind: "model") with a live choice list, and a model row's
// plain-data words (RowCopy.words: ModelWords) for the ref shape (own model first, Claude Code suffix, effort words,
// out-of-list saved value kept) and the worker rows.
export const MODEL_WORDS: ModelWords = {
  choose: "Choose a model",
  checking: "Checking…",
  chooseEffort: "Choose",
  offForSubagents: " — off for subagents",
  notVerified: " — not verified",
  notOffered: " — not offered",
  keepOwn: "Keeps the chat's own model",
  claudeCode: " · Claude Code",
  effortDefault: "Its default",
  modelLabel: "This chat model",
  effortLabel: "This chat effort",
};
export const ROW_WORDS: RowCopy<ModelRefPick> = { picker: "ref", words: MODEL_WORDS };
export const CHAT_PAIR: ModelRefPick[] = [{ model: null, thinking: null }, { model: "zai/glm-5.3", thinking: "high" }, { model: "zai/glm-5.3", thinking: "" }];
// @ts-expect-error a ref row's words are plain text, never a function
export const MODEL_WORDS_FN: ModelWords = { keepOwn: () => "Keeps the chat's own model" };
// Item 165 (contract field): a worker row's plain-data backend order (copy.words.backends), e.g. master's summary
// line [claude-code, pi] (SummarizerSettings.tsx BACKENDS).
export const MODEL_WORDS_BACKENDS: ModelWords = { choose: "Choose a model", backends: ["claude-code", "pi"] };
// @ts-expect-error backends are plain backend ids (strings)
export const MODEL_WORDS_BACKENDS_BAD: ModelWords = { backends: [1] };

// Item 61: a worker picker without Effort (`effort: false`) and its background offer (`offer: "background"`), with the
// screen's plain-data words (turnedOff for a model the global policy turned off; notVerified/notOffered/choose/checking).
export const ROW_WORKER_NO_EFFORT: RowCopy<WorkerChoice> = { picker: "worker", effort: false };
export const ROW_BACKGROUND_OFFER: RowCopy<WorkerChoice> = {
  picker: "worker",
  offer: "background",
  words: { turnedOff: " — turned off", notVerified: " — not verified", notOffered: " — not offered", choose: "Choose a model", checking: "Checking…" },
};
// @ts-expect-error effort is only false: a worker picker shows the Effort select or leaves it out
export const ROW_EFFORT_TRUE: RowCopy<WorkerChoice> = { picker: "worker", effort: true };
// @ts-expect-error offer is "delegate", "background" or "overseer"
export const ROW_OFFER_BAD: RowCopy<WorkerChoice> = { picker: "worker", offer: "other" };
// @ts-expect-error a model row's words are plain data, never a function
export const MODEL_TURNED_OFF_FN: ModelWords = { turnedOff: () => " — turned off" };
// Item 73: a worker picker's overseer offer with its loading and failed words (failed a {backend}/{model}/{effort} template).
export const ROW_OVERSEER_OFFER: RowCopy<WorkerChoice> = {
  picker: "worker",
  offer: "overseer",
  words: { loading: "Loading the backends…", failed: "Couldn't load the backends. Saved: {backend} · {model} · {effort}." },
};
// @ts-expect-error a model row's words are plain data, never a function (loading)
export const MODEL_LOADING_FN: ModelWords = { loading: () => "Loading the backends…" };
// @ts-expect-error a model row's words are plain data, never a function (failed)
export const MODEL_FAILED_FN: ModelWords = { failed: () => "Couldn't load the backends." };
// A model part: PartSpec.kind is "model", its value the row's model shape (ref string or null, a pair, a pick, a worker choice).
export const MODEL_PART: PartSpec<{ m?: string | null }, string | null> = { key: "m", label: "M", kind: "model" };
export const CHAT_PART_SPEC: PartSpec<{ chat?: ModelRefPick }, ModelRefPick> = { key: "chat", label: "This chat model", kind: "model" };
// Item 144: a select row's stored outside value placed in numeric order among the declared choices.
export const ROW_OUTSIDE_ORDER: RowCopy<number> = { as: "select", outside: "{range}", outsideOrder: "numeric", choices: { "16": { label: "Small" } } };
// @ts-expect-error outsideOrder is only "numeric"
export const ROW_OUTSIDE_ORDER_BAD: RowCopy<number> = { as: "select", outside: "{range}", outsideOrder: "alphabetical", choices: { "16": { label: "Small" } } };
// @ts-expect-error a reorder control's field holds a list, never one item's text
const REORDER_NOT_LIST: ReorderProps<string> = { field: null as unknown as RowBinding<string>, index: 0, count: 2, item: "A", copy: REORDER_COPY };
void REORDER_NOT_LIST;
// Item 70 (change 62): the ∞ Unlimited button's words on a number row whose setting may hold null (RowCopy.unlimited).
export const ROW_UNLIMITED: RowCopy<number | null> = { unlimited: { label: "Unlimited: Notes each way, per pairing" } };
// @ts-expect-error a number row that can't hold null has no Unlimited (a plain number)
export const ROW_UNLIMITED_NUMBER: RowCopy<number> = { unlimited: { label: "Unlimited" } };
// @ts-expect-error nor a text that may hold null
export const ROW_UNLIMITED_TEXT: RowCopy<string | null> = { unlimited: { label: "Unlimited" } };
// @ts-expect-error a model row that may hold none has no Unlimited either
export const ROW_UNLIMITED_MODEL: RowCopy<WorkerChoice | null> = { unlimited: { label: "Unlimited" } };
// @ts-expect-error the button's words are plain data, never a function
export const ROW_UNLIMITED_FN: RowCopy<number | null> = { unlimited: { label: () => "Unlimited" } };
// Item 69 (change 66): one picker over a model setting and its thinking sibling (PageItem modelThinking).
export const MODEL_THINKING_PAGE: Page<"overseer"> = { screen: "overseer", sections: [{ id: "model", title: "Model", items: [{ modelThinking: { model: "overseer.model", thinking: "overseer.thinking", copy: { hint: "Applies when the Overseer is idle." } } }] }] };
// @ts-expect-error modelThinking.thinking names a setting of the same screen
export const MODEL_THINKING_OTHER: Page<"overseer"> = { screen: "overseer", sections: [{ id: "model", items: [{ modelThinking: { model: "overseer.model", thinking: "alignment.review" } }] }] };
// @ts-expect-error modelThinking.model names a setting of the same screen (the rule test holds it is a model setting)
export const MODEL_THINKING_MODEL_OTHER: Page<"overseer"> = { screen: "overseer", sections: [{ id: "model", items: [{ modelThinking: { model: "alignment.style", thinking: "overseer.thinking" } }] }] };
// @ts-expect-error a modelThinking copy's hint is plain words, never a function
export const MODEL_THINKING_FN: ModelThinkingCopy = { hint: () => "Applies when the Overseer is idle." };
// Item 71 (change 65): a number row's live after line names a page view or fact (RowCopy.after, plain data).
export const ROW_AFTER: RowCopy<number> = { after: "running-now" };
// @ts-expect-error after names a view or fact, never a function
export const ROW_AFTER_FN: RowCopy<number> = { after: () => "Now: 3 of 10 running." };
// Item 66: a number row's repair on blur, with the sentence it announces (RowCopy.repairOnBlur, plain data).
export const ROW_REPAIR: RowCopy<number> = { repairOnBlur: { announce: "Recent shows {n} sessions." } };
export const ROW_REPAIR_NULL: RowCopy<number | null> = { repairOnBlur: { announce: "Recent shows {n} sessions." } };
// @ts-expect-error repairOnBlur is only on a number row (a text has no count to repair)
export const ROW_REPAIR_TEXT: RowCopy<string> = { repairOnBlur: { announce: "Recent shows {n} sessions." } };
// @ts-expect-error the announcement is plain words, never a function
export const ROW_REPAIR_FN: RowCopy<number> = { repairOnBlur: { announce: () => "Recent shows 5 sessions." } };
// @ts-expect-error repairOnBlur needs its announce sentence
export const ROW_REPAIR_NO_ANNOUNCE: RowCopy<number> = { repairOnBlur: {} };
// Item 67: a choice row's options from a page view at render time (RowCopy.choicesFrom, plain data).
export const ROW_CHOICES_FROM: RowCopy<"a" | "b"> = { choicesFrom: "sets" };
export const ROW_CHOICES_FROM_WORDS: RowCopy<"a" | "b"> = { choicesFrom: "sets", choices: undefined };
// @ts-expect-error a choice row gives choices or choicesFrom, never both
export const ROW_CHOICES_FROM_BOTH: RowCopy<"a" | "b"> = { choicesFrom: "sets", choices: { a: { label: "A" }, b: { label: "B" } } };
// @ts-expect-error a choice row without static choices needs choicesFrom
export const ROW_CHOICES_FROM_EMPTY: RowCopy<"a" | "b"> = {};
// @ts-expect-error choicesFrom names a view, never a function
export const ROW_CHOICES_FROM_FN: RowCopy<"a" | "b"> = { choicesFrom: () => [] };
export const DYNAMIC_CHOICE: DynamicChoice = { value: "v0.19.0", label: "v0.19.0", hint: "Newest." };
export const DYNAMIC_CHOICE_NULL: DynamicChoice = { value: null, label: "None" };
// @ts-expect-error a dynamic choice's label is words
export const DYNAMIC_CHOICE_BAD: DynamicChoice = { value: "a", label: 3 };
// Item 67: a choice part's options from a view at render time (PartSpec.choicesFrom), and a form's choicesFrom setting ids.
export const PART_CHOICES_FROM: PartSpec<{ tag?: string }, string> = { key: "tag", label: "Release", kind: "choice", choices: [], choicesFrom: "release-choices" };
export const SPEC_CHOICES_FROM: Pick<FormSpec<"alignment.eagerness">, "choicesFrom"> = { choicesFrom: ["alignment.eagerness"] };
// @ts-expect-error choicesFrom names settings of this form
export const SPEC_CHOICES_FROM_OTHER: Pick<FormSpec<"alignment.eagerness">, "choicesFrom"> = { choicesFrom: ["alignment.style"] };
// Item 74 (change 61): a page's intro may be a view's text (Page.introView, a view name) instead of its `intro`.
export const PAGE_INTRO_VIEW: Page<"alignment"> = { screen: "alignment", introView: "intro", sections: [] };
// @ts-expect-error introView names a view, never a function
export const PAGE_INTRO_VIEW_FN: Page<"alignment"> = { screen: "alignment", introView: () => "Hello.", sections: [] };
// Item 75b (change 59): a section's head reset (Section.reset) names its screen's settings, its label and its mark.
export const SECTION_RESET: Page<"alignment"> = {
  screen: "alignment",
  sections: [{ id: "defaults", title: "Defaults", reset: { settings: ["alignment.eagerness", "alignment.style"], label: "Reset Alignment to Defaults", part: "alignment.reset" }, items: [] }],
};
// @ts-expect-error a head reset names only its screen's own settings
export const SECTION_RESET_OTHER: Page<"alignment"> = { screen: "alignment", sections: [{ id: "defaults", reset: { settings: ["general.recent-count"], label: "Reset to Defaults" }, items: [] }] };

// Item 146: a card grid's declared copy (CompositeGridCopy): its marks, disabled reason/spoken plain words, and
// declared sub-marks; the page editor's copy carries it under `grid`.
export const GRID_COPY: CompositeGridCopy = {
  marks: { keys: "themes.files#keys", body: "themes.files#swatches", broken: "themes.files#broken" },
  disabled: { reason: "We couldn't read this theme. {error}", spoken: ", can't be used" },
  subMarks: ["themes.files#built-in", "themes.files#user-file"],
};
export const EDITOR_COPY_GRID: EditorCopy = { grid: GRID_COPY };
// @ts-expect-error a grid's disabled reason is plain words
const GRID_REASON_BAD: CompositeGridCopy = { disabled: { reason: 3 } };
void GRID_REASON_BAD;
// @ts-expect-error a grid's sub-marks are plain strings
const GRID_SUBMARK_BAD: CompositeGridCopy = { subMarks: [1] };
void GRID_SUBMARK_BAD;

test("bindForTest makes a real binding: what was typed stays, the rule's words are the problem", async () => {
  const f = await bindForTest("general.recent-count", { typed: "1e" });
  assert.equal(f.text(), "1e");
  assert.equal(f.value(), undefined);
  assert.ok(f.problem(), "a half-typed number is a problem");
  assert.equal(f.dirty(), true);
  const unread = await bindForTest("alignment.review", { loaded: false });
  assert.equal(unread.disabled(), "Not read yet.");
});

test("a hand-off's names are files, and its builder is an exported function", async () => {
  assert.deepEqual(await handOffProblems({ kind: "chat", by: "src/lib/settings-kit/form.ts#createForm", carries: ["src/lib/settings-kit/form.ts"] }), []);
  assert.deepEqual(await handOffProblems({ kind: "chat", by: "no/such.ts#nothing", carries: ["no/such/file.ts"] }), [
    "chat: it carries no/such/file.ts, which isn't a file",
    "chat: it is built by no/such.ts, which isn't a file",
  ]);
  assert.deepEqual(await handOffProblems({ kind: "chat", by: "src/lib/settings-kit/form.ts#nothing", carries: ["src/lib/settings-kit/form.ts"] }), [
    "chat: src/lib/settings-kit/form.ts exports no function nothing",
  ]);
});

test("the hand-off kinds are the five separate processes, in order", () => {
  assert.deepEqual([...HANDOFF_KINDS], ["chat", "worker", "team-member", "claude-code", "overseer"]);
});

test("the declarations registry takes a declaration again, and refuses another one under the same id", async () => {
  const { knowDeclarations, knownDeclaration } = await import("./settings-kit/declarations");
  const style = SETTINGS["alignment.style"];
  knowDeclarations({ "alignment.style": style });
  assert.equal(knownDeclaration("alignment.style"), style, "the same declaration again is fine");
  const imposter = { ...style, kind: "switch" } as never;
  assert.throws(() => knowDeclarations({ "alignment.style": imposter }), /alignment\.style was handed over already as another declaration/);
  assert.equal(knownDeclaration("alignment.style"), style, "the first stays");
});

// Desk 6 S4: FormSpec.rereadAfterFailedSave is plain data and only true.
export const S4_FLAG: Pick<FormSpec<"alignment.eagerness">, "rereadAfterFailedSave"> = { rereadAfterFailedSave: true };
// @ts-expect-error only true is accepted, never false
export const S4_FALSE: Pick<FormSpec<"alignment.eagerness">, "rereadAfterFailedSave"> = { rereadAfterFailedSave: false };
// @ts-expect-error plain data only, never a function
export const S4_FN: Pick<FormSpec<"alignment.eagerness">, "rereadAfterFailedSave"> = { rereadAfterFailedSave: () => true };
