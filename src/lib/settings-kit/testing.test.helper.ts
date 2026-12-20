/**
 * For tests: a field binding in a chosen state, made by a real form (createForm over plain cells and a transport
 * that answers from memory), so a row test exercises the binding the page hands it, never a hand-made object
 * (shared/settings-kit/field.ts: the binding is branded; only createForm makes one).
 *
 * The state comes from the form's own operations: `stored` is what the read answers, `typed` is typed into the box,
 * `picked` is picked, `loaded: false` leaves it unread. `over` replaces accessors for a state a single form can't
 * reach in one step (a condition's reason, a save in flight); the brand and the real `input`/`pick` stay.
 * No DOM, no Solid.
 */
import type { FieldBinding, FormRead, FormSpec, SettingOnlyId, Transport, ValueOf, Values } from "../../../shared/settings-kit";
import { declOf } from "../../../shared/settings/index";
import type { Setting } from "../../../shared/settings/declare";
import { plainCells } from "./cells";
import { createForm } from "./form";
import "./all-declarations.test.helper";

export interface TestState<T> {
  /**
   * What the owner holds, which the read answers (a secret's read answers its default: a key is never read back).
   * Default: the declaration's default.
   */
  stored?: T;
  /** Typed into the box after the read. */
  typed?: string;
  /** Picked after the read. */
  picked?: T;
  /** false: never read (the row is disabled, "Not read yet."). */
  loaded?: boolean;
  /** The value of a setting outside the form that a condition names. */
  outside?(id: string): unknown;
  /** Whether a condition of this computer holds (`available`), by its id. Default: holds. */
  available?(when: string): boolean;
}

const noTransport: Transport = async () => {
  throw new Error("bindForTest: no transport (the test form reads and writes in memory)");
};

const ownerOf = new WeakMap<object, () => unknown>();
/** What the owner of a test field's form holds now: what its last save wrote (a secret's too, never read back). */
export const ownerHolds = (field: FieldBinding<any>): unknown => ownerOf.get(field.form)?.();

export async function bindForTest<I extends SettingOnlyId>(
  id: I,
  state: TestState<ValueOf<I>> = {},
  over: Partial<Record<"text" | "value" | "saved" | "inForce" | "problem" | "dirty" | "shown" | "disabled" | "atOnce", () => unknown>> = {},
): Promise<FieldBinding<ValueOf<I>>> {
  const decl = declOf(id) as Setting<ValueOf<I>> | undefined;
  if (!decl || (decl.kind as string) === "action" || (decl.kind as string) === "fact") throw new Error(`bindForTest: ${id} isn't a declared setting`);
  let stored = (Object.hasOwn(state, "stored") ? state.stored : decl.default) as ValueOf<I>;
  const read = (): FormRead<I> => ({ values: { [id]: decl.secret === true ? decl.default : stored } as unknown as Values<I> });
  const spec: FormSpec<I> = {
    screen: id.slice(0, id.indexOf(".")) as FormSpec<I>["screen"],
    label: "Test",
    save: decl.save as FormSpec<I>["save"],
    settings: [id],
    read: async () => read(),
    write: async (_t, next) => {
      stored = (next as Record<string, unknown>)[id] as ValueOf<I>;
      return { ok: true, read: read() };
    },
  };
  const outside = state.outside ?? (decl.visibleWhen || decl.enabledWhen ? () => undefined : undefined);
  const available = state.available ?? (decl.available ? () => true : undefined);
  const form = createForm(spec, noTransport, plainCells, { ...(outside ? { outside } : {}), ...(available ? { available } : {}) });
  ownerOf.set(form, () => stored);
  if (state.loaded !== false) await form.load();
  const field = form.field(id);
  if (state.typed !== undefined) field.input(state.typed);
  if (Object.hasOwn(state, "picked")) field.pick(state.picked as ValueOf<I>);
  return Object.keys(over).length ? { ...field, ...over } as FieldBinding<ValueOf<I>> : field;
}
