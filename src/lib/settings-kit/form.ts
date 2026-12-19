/**
 * The Settings kit's form: one save unit of a page (shared/settings-kit/field.ts `FormSpec`) made live over one
 * transport. It keeps, per setting, the value as read, the draft value and what was typed. A box keeps exactly what
 * was typed; a value its declared rule refuses (shared/form-rules.ts, the rule the server checks) is the field's
 * problem, in the rule's own words, and the save waits for it.
 *
 * Its `save` is the page's save function, one per save kind:
 * - staged, "with the footer": read afresh, rebase the edits on that read (a setting the person left alone follows
 *   the server), write unless nothing would change, and take what the server answers;
 * - immediate, "at once": each valid change saves through the same write; a change made while a save is in flight
 *   is saved right after it, and `save()` answers the save that carries the newest change.
 * The row and the proof call this same code (rule R2); only the transport and the cells differ. No DOM, no Solid.
 */
import { check } from "../../../shared/form-rules";
import type { Condition, Setting } from "../../../shared/settings/declare";
import type { FieldBinding, FormBinding, FormRead, FormSpec, SaveFailure, SaveOutcome, SettingOnlyId, Transport, Unbranded, Values } from "../../../shared/settings-kit";
import type { Cells } from "./cells";
import { declOf } from "../../../shared/settings/index";

export interface FormOptions {
  /**
   * The value of a setting outside this form that a condition of one of its settings names (`visibleWhen`,
   * `enabledWhen`). Required when there is such a condition: the form refuses to be made without it. (Not `valueOf`:
   * every object has one, so a check for it would always pass.)
   */
  outside?(id: string): unknown;
  /**
   * Why the whole form can't be changed now, in the screen's words, or null: something its own read reports that no
   * declaration says (Merge Queue: the project file has an uncommitted edit, or a save waits for a branch's check).
   * Every field is disabled with it; an edit held for the screen's own confirm (held.ts) won't open or send then.
   */
  locked?(): string | null;
}

type AnyValues = Record<string, unknown>;

/** Structural equality of two stored values (JSON-shaped). */
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && same((a as AnyValues)[k], (b as AnyValues)[k]));
}

/** A stored value as its box shows it: a number in the units it is typed in, blank for none. */
export function textOf(decl: Setting<unknown>, value: unknown): string {
  if (value === null || value === undefined) return "";
  if (decl.kind === "number" && typeof value === "number") return String(value / (decl.scale ?? 1));
  return typeof value === "string" ? value : String(value);
}

/** What was typed into a setting's box, checked by its declared rule: the value to keep, or the rule's sentence. */
export function parseTyped(decl: Setting<unknown>, raw: string): { ok: true; value: unknown } | { ok: false; message: string } {
  if (decl.kind === "number") {
    if (!decl.rule) {
      const text = raw.trim();
      return /^-?\d+$/.test(text) ? { ok: true, value: Number(text) * (decl.scale ?? 1) } : { ok: false, message: `${decl.label} must be a whole number.` };
    }
    const r = check(decl.rule, raw);
    if (!r.ok) return r;
    return { ok: true, value: typeof r.value === "number" ? r.value * (decl.scale ?? 1) : r.value };
  }
  if (decl.kind === "text") return decl.rule ? check(decl.rule, raw) : { ok: true, value: raw };
  throw new Error(`settings kit: ${decl.id} is a ${decl.kind}: it is picked, not typed`);
}

/**
 * A list's problem: its rule checks the items one per line (a list's rule is over its lines, as its box once held
 * them, shared/decision-limits.ts). A list is picked whole, never typed, so its value stays the draft meanwhile.
 */
export function listProblem(decl: Setting<unknown>, value: unknown): string | null {
  if (!decl.rule || !Array.isArray(value)) return null;
  const r = check(decl.rule, value.join("\n"));
  return r.ok ? null : r.message;
}

const settingOf = (id: string): Setting<unknown> => {
  const d = declOf(id);
  if (!d || d.kind === "action" || d.kind === "fact") throw new Error(`settings kit: ${id} isn't a declared setting`);
  return d as Setting<unknown>;
};

export function createForm<Ids extends SettingOnlyId>(spec: FormSpec<Ids>, transport: Transport, cells: Cells, opts: FormOptions = {}): FormBinding<Ids> {
  const ids = spec.settings as readonly string[];
  const decls = new Map(ids.map((id) => [id, settingOf(id)]));
  for (const d of decls.values()) {
    if (d.save !== spec.save) throw new Error(`settings kit: ${d.id} saves ${d.save}, but its form ${spec.label} saves ${spec.save}`);
    for (const c of [d.visibleWhen, d.enabledWhen]) {
      if (c && !decls.has(c.setting) && !opts.outside) throw new Error(`settings kit: ${d.id} depends on ${c.setting}, outside its form ${spec.label}: give the form outside`);
    }
  }

  const read = cells.cell<FormRead<Ids> | null>(null);
  const draft = cells.cell<AnyValues | null>(null);
  const typed = cells.cell<Readonly<Record<string, string>>>({});
  const saving = cells.cell(false);
  const error = cells.cell<SaveFailure | null>(null);
  const loadError = cells.cell<string | null>(null);
  /** Bumped by `reset`: an answer to a read or save made before it changes nothing after it. */
  let generation = 0;
  const u = cells.untracked;

  const readValues = (): AnyValues | null => (read.get()?.values as AnyValues | undefined) ?? null;

  /** A field's value now: what was typed, when it passes, else the draft. Undefined while what was typed fails. */
  const valueNow = (id: string): unknown => {
    const raw = typed.get()[id];
    if (raw === undefined) return draft.get()?.[id];
    const p = parseTyped(decls.get(id)!, raw);
    return p.ok ? p.value : undefined;
  };
  const problemOf = (id: string): string | null => {
    const decl = decls.get(id)!;
    const raw = typed.get()[id];
    if (raw === undefined) return decl.kind === "list" ? listProblem(decl, draft.get()?.[id]) : null;
    const p = parseTyped(decl, raw);
    return p.ok ? null : p.message;
  };
  const holds = (c: Condition | undefined): boolean => {
    if (!c) return true;
    const v = decls.has(c.setting) ? (draft.get()?.[c.setting] ?? readValues()?.[c.setting]) : opts.outside!(c.setting);
    return same(v, c.equals);
  };
  const fieldDirty = (id: string): boolean => {
    const r = readValues();
    if (r === null || draft.get() === null) return false;
    if (problemOf(id) !== null) return true;
    return !same(valueNow(id), r[id]);
  };
  const formProblem = (): string | null => {
    for (const id of ids) {
      if (!holds(decls.get(id)!.visibleWhen)) continue;
      const p = problemOf(id);
      if (p) return `${spec.label}: ${p}`;
    }
    // Across fields, once each passes its own rule: over the draft as it would be saved.
    if (!spec.check || draft.get() === null) return null;
    const across = spec.check(Object.fromEntries(ids.map((id) => [id, valueNow(id)])) as Values<Ids>);
    return across ? `${spec.label}: ${across}` : null;
  };
  const dirty = (): boolean => ids.some(fieldDirty);

  /**
   * The server has `fresh` now. Each field nobody has touched since `base` (its draft equal to it, nothing typed
   * since `typedBase`) follows it; a field edited meanwhile keeps its edit and what was typed.
   */
  const settle = (fresh: FormRead<Ids>, base: AnyValues | null, typedBase: Readonly<Record<string, string>>) => {
    const d = draft.get();
    const t = typed.get();
    const next: AnyValues = {};
    const nextTyped: Record<string, string> = {};
    for (const id of ids) {
      const untouched = d === null || base === null || (same(d[id], base[id]) && t[id] === typedBase[id]);
      next[id] = untouched ? (fresh.values as AnyValues)[id] : d![id];
      if (!untouched && t[id] !== undefined) nextTyped[id] = t[id]!;
    }
    read.set(fresh);
    draft.set(next);
    typed.set(nextTyped);
  };

  /** The edits, rebased on `fresh`: an edited field keeps its value, every other follows the server. */
  const rebased = (fresh: FormRead<Ids>, d: AnyValues, base: AnyValues): AnyValues => {
    const next: AnyValues = { ...(fresh.values as AnyValues) };
    for (const id of ids) if (!same(d[id], base[id])) next[id] = d[id];
    return next;
  };

  async function load(): Promise<void> {
    const gen = generation;
    let fresh: FormRead<Ids>;
    try {
      fresh = await spec.read(transport);
    } catch (err) {
      if (gen === generation) loadError.set(err instanceof Error ? err.message : String(err));
      return;
    }
    if (gen !== generation) return;
    loadError.set(null);
    u(() => settle(fresh, readValues(), {}));
  }

  /** One write of the form as it is now: read afresh, rebase, write, take the answer. */
  async function writeOnce(): Promise<SaveOutcome> {
    const gen = generation;
    const base = u(readValues)!;
    // The draft as saved: every field's value now (a valid box's typed value included).
    const sent: AnyValues = u(() => Object.fromEntries(ids.map((id) => [id, valueNow(id)])));
    const typedAtStart = u(typed.get);
    saving.set(true);
    error.set(null);
    try {
      const fresh = await spec.read(transport);
      if (gen !== generation) return { status: "saved", notes: [] };
      const next = rebased(fresh, sent, base);
      if (ids.every((id) => same(next[id], (fresh.values as AnyValues)[id]))) {
        u(() => settle(fresh, sent, typedAtStart));
        return { status: "saved", notes: [] };
      }
      const a = await spec.write(transport, next as Values<Ids>, fresh);
      if (gen !== generation) return a.ok ? { status: "saved", notes: a.notes ?? [] } : { status: a.outcome, message: a.message, setting: a.setting, partial: a.partial, http: a.status };
      if (a.ok) {
        u(() => settle(a.read, sent, typedAtStart));
        return { status: "saved", notes: a.notes ?? [] };
      }
      error.set({ message: a.message, partial: a.partial, ...(a.setting ? { setting: a.setting } : {}) });
      if (a.partial) {
        // Part of it landed: the read takes what the server has now, so a field that landed is no longer an edit and
        // the rest stay edits. A read that fails here leaves the last one.
        const now = await spec.read(transport).catch(() => null);
        if (now && gen === generation) u(() => settle(now, readValues(), typed.get()));
      }
      return { status: a.outcome, message: a.message, ...(a.setting ? { setting: a.setting } : {}), partial: a.partial, ...(a.status ? { http: a.status } : {}) };
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).replace(/\.$/, "");
      if (gen === generation) error.set({ message, partial: false });
      return { status: "failed", message, partial: false };
    } finally {
      saving.set(false);
    }
  }

  const skipped = (): SaveOutcome | null =>
    u(() => {
      if (read.get() === null || draft.get() === null) return { status: "skipped", why: "not-loaded" };
      if (!dirty()) return { status: "skipped", why: "clean" };
      if (formProblem() !== null) return { status: "skipped", why: "invalid" };
      return null;
    });

  /** Save with the footer: one write at a time; a second press while one runs is skipped. */
  async function saveStaged(): Promise<SaveOutcome> {
    if (u(saving.get)) return { status: "skipped", why: "busy" };
    return skipped() ?? writeOnce();
  }

  /** Save at once: a change made while a save runs is saved right after it, by one more write. */
  let flight: Promise<SaveOutcome> | null = null;
  let flightState: { draft: AnyValues | null; typed: Readonly<Record<string, string>> } | null = null;
  let follow: Promise<SaveOutcome> | null = null;
  function saveAtOnce(): Promise<SaveOutcome> {
    if (flight) {
      // Nothing changed since the running save started: it is the answer.
      if (u(() => draft.get() === flightState!.draft && typed.get() === flightState!.typed)) return flight;
      follow ??= flight.then(() => {
        follow = null;
        return saveAtOnce();
      });
      return follow;
    }
    const skip = skipped();
    if (skip) return Promise.resolve(skip);
    flightState = u(() => ({ draft: draft.get(), typed: typed.get() }));
    flight = writeOnce().finally(() => {
      flight = null;
      flightState = null;
    });
    return flight;
  }

  const saveNow = (): Promise<SaveOutcome> => (spec.save === "immediate" ? saveAtOnce() : saveStaged());
  /** After a change: an immediate form saves it, when what was typed passes. */
  const changed = () => {
    error.set(null);
    if (spec.save === "immediate" && u(formProblem) === null) void saveAtOnce();
  };

  const fields = new Map<string, FieldBinding<unknown>>();
  // The one place a form and its fields are made: the brand is set here, by the casts, and nowhere else.
  const form = {
    spec,
    screen: spec.screen,
    label: spec.label,
    saves: spec.save,
    field<I extends Ids>(id: I) {
      let f = fields.get(id);
      if (!f) {
        const decl = decls.get(id);
        if (!decl) throw new Error(`settings kit: ${id} isn't in the form ${spec.label}`);
        f = {
          decl,
          form,
          text: () => typed.get()[id] ?? textOf(decl, draft.get()?.[id] ?? readValues()?.[id]),
          value: () => valueNow(id),
          saved: () => readValues()?.[id],
          inForce: () => read.get()?.inForce?.[id as Ids] as ReturnType<FieldBinding<unknown>["inForce"]> | undefined,
          problem: () => problemOf(id),
          dirty: () => fieldDirty(id),
          shown: () => holds(decl.visibleWhen),
          disabled: () => {
            if (read.get() === null) return loadError.get() ?? "Not read yet.";
            const lock = opts.locked?.() ?? null;
            if (lock) return lock;
            if (spec.save !== "immediate" && saving.get()) return "Saving…";
            return holds(decl.enabledWhen) ? null : decl.enabledWhen!.because;
          },
          input(raw: string) {
            u(() => {
              if (draft.get() === null) return;
              parseTyped(decl, raw); // a picked kind throws here: it has no box
              typed.set({ ...typed.get(), [id]: raw });
              const p = parseTyped(decl, raw);
              if (p.ok) draft.set({ ...draft.get()!, [id]: p.value });
            });
            changed();
          },
          pick(value: unknown) {
            u(() => {
              if (draft.get() === null) return;
              if (decl.kind === "switch" && typeof value !== "boolean") throw new Error(`settings kit: ${id} is a switch: pick true or false`);
              if (decl.kind === "choice" && !decl.choices!.some((c) => same(c, value))) throw new Error(`settings kit: ${id} has no choice ${JSON.stringify(value)}`);
              const { [id]: _, ...rest } = typed.get();
              typed.set(rest);
              draft.set({ ...draft.get()!, [id]: value });
            });
            changed();
          },
          toDefault() {
            f!.pick(decl.default);
          },
        } as Unbranded<FieldBinding<unknown>> as FieldBinding<unknown>;
        fields.set(id, f);
      }
      return f as never;
    },
    load,
    loaded: () => read.get() !== null,
    loadError: () => loadError.get(),
    dirty,
    problem: formProblem,
    saving: () => saving.get(),
    error: () => error.get(),
    save: saveNow,
    discard() {
      error.set(null);
      const r = u(readValues);
      if (r === null) return;
      draft.set({ ...r });
      typed.set({});
    },
    reset() {
      generation++;
      read.set(null);
      draft.set(null);
      typed.set({});
      error.set(null);
      loadError.set(null);
    },
  } as Unbranded<FormBinding<Ids>> as FormBinding<Ids>;
  return form;
}
