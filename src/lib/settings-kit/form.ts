/**
 * The Settings kit's form: one save unit of a page (shared/settings-kit/field.ts `FormSpec`) made live over one
 * transport. It keeps, per setting, the value as read, the draft value and what was typed. A box keeps exactly what
 * was typed; a value its declared rule refuses (shared/form-rules.ts, the rule the server checks) is the field's
 * problem, in the rule's own words, and the save waits for it.
 *
 * Its `save` is the page's save function, one per save kind:
 * - staged, "with the footer": read afresh, rebase the edits on that read (a setting the person left alone follows
 *   the server), write unless nothing would change, and take what the server answers;
 * - immediate, "at once": each valid change saves through the same write, except what is typed into a text box,
 *   which waits for its commit (its row's Enter, or the screen's own button: `save()`), never a save per key; a
 *   change made while a save is in flight is saved right after it, and `save()` answers the save that carries the newest change. Each field it carries
 *   says how its own save went (`atOnce`): a picked one is off while it is written; a refused or failed one goes
 *   back to the saved value, with the server's reason.
 * The row and the proof call this same code (rule R2); only the transport and the cells differ. No DOM, no Solid.
 */
import { check } from "../../../shared/form-rules";
import { conditionValue } from "../../../shared/settings/decl-runtime";
import type { Condition, Setting } from "../../../shared/settings/declare";
import type { AtOnce, FieldBinding, FormBinding, FormRead, FormSpec, FormStatus, PartBinding, PartSpec, SaveFailure, SaveOutcome, SettingOnlyId, Transport, Unbranded, ValueOf, Values } from "../../../shared/settings-kit";
import type { Cells } from "./cells";
import { knownDeclaration } from "./declarations";
import { partialSaveWords } from "./action-state";
import { HELD, closeHeld } from "./held-state";

export interface FormOptions {
  /**
   * The value of a setting outside this form that a condition of one of its settings names (`visibleWhen`,
   * `enabledWhen`). Required when there is such a condition: the form refuses to be made without it. (Not `valueOf`:
   * every object has one, so a check for it would always pass.)
   */
  outside?(id: string): unknown;
  /**
   * Whether a condition of this computer holds (`available.when`): false means the field can't be changed here, with
   * `available.because` as its why (item 11). Required when a setting in the form declares `available`, as `outside`
   * is for an outside condition.
   */
  available?(when: string): boolean;
  /**
   * Why the whole form can't be changed now, in the screen's words, or null: something its own read reports that no
   * declaration says (Merge Queue: the project file has an uncommitted edit, or a save waits for a branch's check).
   * Every field is disabled with it; an edit held for the screen's own confirm (held.ts) won't open or send then.
   */
  locked?(): string | null;
  /**
   * Item 67: the live allowed values of a choice setting or part declared `choicesFrom` (the view's
   * `DynamicChoice[]` mapped to its values), or undefined when this id's choices are static. Required when the form
   * spec or a bound part declares `choicesFrom`; a pick outside the live list is refused in the field's own words.
   */
  choicesNow?(id: string): readonly (string | number | null)[] | undefined;
}

/**
 * A screen's options for each of its forms, as its component hands them to createForm: one call per form spec, with
 * the screen's forms read lazily (a form's options may name a sibling made after it: one form's save locks another,
 * a condition names a setting in another form). The render check (R1) makes the screen's forms with the same export.
 */
export type ScreenFormOptions = (spec: FormSpec<any>, forms: () => readonly FormBinding<any>[]) => FormOptions;

type AnyValues = Record<string, unknown>;

/** Structural equality of two stored values (JSON-shaped). */
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => Object.hasOwn(b, k) && same((a as AnyValues)[k], (b as AnyValues)[k]));
}

/** A stored value as its box shows it: a number in the units it is typed in, blank for none. */
export function textOf(decl: { readonly kind: string; readonly scale?: number }, value: unknown): string {
  if (value == null) return "";
  if (decl.kind === "number" && typeof value === "number") return String(value / (decl.scale ?? 1));
  return typeof value === "string" ? value : String(value);
}

/** A ruleless whole number from a box's text, or the box's sentence. */
const whole = (label: string, text: string): { ok: true; value: number } | { ok: false; message: string } =>
  /^-?\d+$/.test(text) ? { ok: true, value: Number(text) } : { ok: false, message: `${label} must be a whole number.` };

/** The one boolean-pick check both a switch setting and a switch part share. */
const pickSwitch = (id: string, value: unknown): void => {
  if (typeof value !== "boolean") throw new Error(`settings kit: ${id} is a switch: pick true or false`);
};

/** What was typed into a setting's box, checked by its declared rule: the value to keep, or the rule's sentence. */
export function parseTyped(decl: Setting<unknown>, raw: string): { ok: true; value: unknown } | { ok: false; message: string } {
  if (decl.kind === "number") {
    if (!decl.rule) {
      const r = whole(decl.label, raw.trim());
      return r.ok ? { ok: true, value: r.value * (decl.scale ?? 1) } : r;
    }
    const r = check(decl.rule, raw);
    if (!r.ok) return r;
    return { ok: true, value: typeof r.value === "number" ? r.value * (decl.scale ?? 1) : r.value };
  }
  if (decl.kind === "text") {
    const r = decl.rule ? check(decl.rule, raw) : ({ ok: true, value: raw } as const);
    // A text whose default is none (null) holds none for an empty box, as its owner stores it, never "".
    return r.ok && r.value === "" && decl.default === null ? { ok: true, value: null } : r;
  }
  throw new Error(`settings kit: ${decl.id} is a ${decl.kind}: it is picked, not typed`);
}

/** What was typed into a part of a composite, checked by the part's rule: the part's value, or the rule's sentence. */
export function parsePart(spec: PartSpec<unknown, unknown>, raw: string): { ok: true; value: unknown } | { ok: false; message: string } {
  if (spec.kind === "number") return spec.rule ? check(spec.rule, raw) : whole(spec.label, raw.trim());
  if (spec.kind === "text") return spec.rule ? check(spec.rule, raw) : { ok: true, value: raw };
  if (spec.kind === "list") throw new Error(`settings kit: the part ${spec.label} is a list: it is picked, not typed`);
  throw new Error(`settings kit: the part ${spec.label} is a ${spec.kind}: it is picked, not typed`);
}

/** Whether `key` is what was typed for the setting `id`: its own box, or one of its parts (`<id>#<part>`). */
const typedFor = (key: string, id: string): boolean => key === id || key.startsWith(`${id}#`);
/** Whether two typed records agree on everything typed for `id`. */
function sameTyped(a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>, id: string): boolean {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => !typedFor(k, id) || a[k] === b[k]);
}

/** Whether a field's read point pins it: declared `pinnedWhenOverridden` and overridden now. Its words, or null. */
export function pinnedBy(decl: Setting<unknown>, inForce: { why: string; from?: string } | undefined): string | null {
  if (!decl.pinnedWhenOverridden || inForce?.why !== "overridden") return null;
  return inForce.from ?? decl.resolves!.overridden!;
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

/**
 * A form's problem, said as the form's: "{label}: {sentence}", or the sentence alone when it already starts with the
 * label as a word ("Folders must…" under Folders, never "Folders: Folders must…").
 */
export function labelled(label: string, sentence: string): string {
  const named = sentence.startsWith(label) && !/[\p{L}\p{N}]/u.test(sentence.charAt(label.length));
  return named ? sentence : `${label}: ${sentence}`;
}

/**
 * A secret (a key, a token) is written, never read back: a read hands it its default, and its read point holds
 * nothing else. A read that hands one anything more is refused whole, in words naming the setting, never the value.
 */
function secretRefused(decls: ReadonlyMap<string, Setting<unknown>>, fresh: { values: unknown; inForce?: unknown; stored?: unknown }): string | null {
  for (const [id, d] of decls) {
    if (d.secret !== true) continue;
    const v = (fresh.values as AnyValues)[id];
    const f = (fresh.inForce as Record<string, { value?: unknown; stored?: unknown } | undefined> | undefined)?.[id];
    const fine = (x: unknown) => x === undefined || same(x, d.default);
    if (!same(v, d.default) || (f && (!fine(f.value) || !fine(f.stored)))) {
      return `settings kit: ${id} is a secret: its read hands back its default, never what is stored`;
    }
  }
  // Item 49(1): a read may say a secret is stored without handing its value; only a declared secret of the form, and
  // only `true`. Anything else is refused whole, as a secret's value would be.
  for (const [id, flag] of Object.entries((fresh.stored as Record<string, unknown> | undefined) ?? {})) {
    if (decls.get(id)?.secret !== true) return `settings kit: ${id} isn't a secret of this form: its read may not say it is stored`;
    if (flag !== true) return `settings kit: ${id}'s stored marker must be true`;
  }
  return null;
}

/** What was typed into a field's box since the read, kept apart from its draft (a secret's box draws only this). */
const typedOfField = new WeakMap<object, () => string | undefined>();
/** What was typed into this binding's box, or undefined when nothing was (or the binding isn't the form's own). */
export const typedOf = (field: object): string | undefined => typedOfField.get(field)?.();

/** Kit-internal (item 92): clears a form's last save error and its failed at-once states; the draft stays. */
const ERROR_CLEARERS = new WeakMap<object, () => void>();
export function clearFormSaveError(form: object): void {
  ERROR_CLEARERS.get(form)?.();
}

/** Kit-internal: how many pages draw each form now (page.tsx counts a visit's start and end). */
const DRAWN = new WeakMap<object, number>();
export function formDrawn(form: object, delta: 1 | -1): void {
  DRAWN.set(form, Math.max(0, (DRAWN.get(form) ?? 0) + delta));
}
const drawnNow = (form: object): boolean => (DRAWN.get(form) ?? 0) > 0;

const settingOf = (id: string): Setting<unknown> => {
  const d = knownDeclaration(id);
  if (!d) throw new Error(`settings kit: ${id} isn't known to the kit`);
  if (d.kind === "action" || d.kind === "fact") throw new Error(`settings kit: ${id} isn't a setting`);
  return d as Setting<unknown>;
};

export function createForm<Ids extends SettingOnlyId>(spec: FormSpec<Ids>, transport: Transport, cells: Cells, opts: FormOptions = {}): FormBinding<Ids> {
  const ids = spec.settings as readonly string[];
  const decls = new Map(ids.map((id) => [id, settingOf(id)]));
  for (const d of decls.values()) {
    if (d.save !== spec.save) throw new Error(`settings kit: ${d.id} saves ${d.save}, but its form ${spec.label} saves ${spec.save}`);
    // Items 142/147: a choice's options come from another setting's live value in this same form, through the form's
    // own `optionsFrom` model (the shared page chunk carries none of the optionsFrom helpers).
    if (d.optionsFrom) {
      if (!spec.optionsFrom) throw new Error(`settings kit: ${d.id} has optionsFrom: give its form optionsFrom`);
      if (!decls.has(d.optionsFrom.setting)) throw new Error(`settings kit: ${d.id}'s optionsFrom names ${d.optionsFrom.setting}, which isn't in its form ${spec.label}`);
    }
    for (const c of [d.visibleWhen, d.enabledWhen]) {
      if (c && !decls.has(c.setting) && !opts.outside) throw new Error(`settings kit: ${d.id} depends on ${c.setting}, outside its form ${spec.label}`);
    }
    if (d.available && !opts.available) throw new Error(`settings kit: ${d.id} is available only when ${d.available.when} holds: give the form available`);
  }
  /** Item 67: the form's choicesNow, or the fail-closed throw naming the id that needs it. */
  const need = (id: string): NonNullable<FormOptions["choicesNow"]> => {
    if (!opts.choicesNow) throw new Error(`${id}: choicesNow`);
    return opts.choicesNow;
  };
  // Item 67: a choice setting whose options come at render time (spec.choicesFrom) takes its live allowed values from
  // the form's choicesNow; only a choice setting of this form may be named, and without the provider the form refuses
  // to be made (fail closed).
  for (const id of spec.choicesFrom ?? []) {
    if (decls.get(id as string)?.kind !== "choice") throw new Error(`${id}: not a choice`);
    need(id);
  }

  const read = cells.cell<FormRead<Ids> | null>(null);
  const draft = cells.cell<AnyValues | null>(null);
  const typed = cells.cell<Readonly<Record<string, string>>>({});
  const saving = cells.cell(false);
  const error = cells.cell<SaveFailure | null>(null);
  /** The save error was raised while no page drew the form (Save Changes from another screen): the read that opens
   * the visit the dialog then brings it to keeps it (save-bar); any read after that clears it (item 92). */
  let unseenError = false;
  const loadError = cells.cell<string | null>(null);
  /** What the last save that landed said (its notes), until the next write, edit, discard or reset. */
  const landed = cells.cell<readonly string[] | null>(null);
  /** An immediate form's fields' own saves, by id, since each one's last change. */
  const atOnce = cells.cell<Readonly<Record<string, AtOnce>>>({});
  /** The bound parts each setting's last save wrote (item 94): a part's result belongs only to the part it wrote. */
  const writtenParts = new Map<string, ReadonlySet<string>>();
  /** Bumped by `reset`: an answer to a read or save made before it changes nothing after it. */
  let generation = 0;
  const u = cells.untracked;
  const lockNow = (): string | null => (opts.locked ? opts.locked() : null);
  /** A field or part's edit: ignored when locked or not read yet, else applied untracked on the draft. */
  const edit = (fn: () => void): void => {
    if (u(lockNow)) return;
    u(() => {
      if (draft.get() === null) return;
      fn();
    });
  };

  /** A read as the form takes it: one that hands a secret more than its default throws (`secretRefused`). */
  const checked = (fresh: FormRead<Ids>): FormRead<Ids> => {
    const why = secretRefused(decls, fresh);
    if (why) throw new Error(why);
    return fresh;
  };

  const readValues = (): AnyValues | null => (read.get()?.values as AnyValues | undefined) ?? null;
  /** One setting's read value, or undefined while there is no read or the read has no entry. */
  const readOf = (id: string): unknown => {
    const r = readValues();
    return r ? r[id] : undefined;
  };
  /** A setting's value for a rule or a line: the draft's entry when the draft has one (a staged null wins over the
   * read, desk 6 B2), else the read's value — never `draft[id] ?? read[id]`, which drops a deliberate null. */
  const draftOrRead = (id: string): unknown => {
    const d = draft.get();
    return d && Object.hasOwn(d, id) ? d[id] : readOf(id);
  };
  /** A field's value now: what was typed, when it passes, else the draft. Undefined while what was typed fails. */
  const valueNow = (id: string): unknown => {
    const raw = typed.get()[id];
    if (raw === undefined) return draft.get()?.[id];
    const p = parseTyped(decls.get(id)!, raw);
    return p.ok ? p.value : undefined;
  };
  /** A choice's options now (item 142): its source setting's live value projected to picks, else its declared choices. */
  const optionsNow = (id: string): readonly unknown[] => {
    const d = decls.get(id)!;
    if (!d.optionsFrom) return d.choices ?? [];
    const source = draftOrRead(d.optionsFrom.setting);
    return spec.optionsFrom!.options(d.optionsFrom, source);
  };
  /** The parts each composite's editor bound (`form.part`), in the order they were bound. */
  const partSpecs = new Map<string, Map<string, PartSpec<unknown, unknown>>>();
  /** The part's value inside a whole composite value (its spec's read, else the whole object read by key). */
  const readPartOf = (p: PartSpec<unknown, unknown>, whole: unknown): unknown =>
    p.read ? p.read(whole) : whole && typeof whole === "object" ? (whole as AnyValues)[p.key] : undefined;
  const partProblem = (id: string, p: PartSpec<unknown, unknown>): string | null => {
    const raw = typed.get()[`${id}#${p.key}`];
    if (raw === undefined) return null;
    const r = parsePart(p, raw);
    return r.ok ? null : r.message;
  };
  const problemOf = (id: string): string | null => {
    const decl = decls.get(id)!;
    for (const p of partSpecs.get(id)?.values() ?? []) {
      const problem = partProblem(id, p);
      if (problem) return problem;
    }
    const raw = typed.get()[id];
    if (raw === undefined) {
      if (decl.kind === "list") return listProblem(decl, draft.get()?.[id]);
      // Item 142: a choice whose options come from another setting's live value refuses a value not among them, in its
      // own words (the form's optionsFrom model says which); its default (none, when null) is always allowed.
      if (decl.optionsFrom && spec.optionsFrom && readValues() !== null) {
        const v = valueNow(id);
        return (v === undefined ? null : spec.optionsFrom.problem(decl, v, optionsNow(id))) || null;
      }
      return null;
    }
    const p = parseTyped(decl, raw);
    return p.ok ? null : p.message;
  };
  const holds = (c: Condition | undefined): boolean => {
    if (!c) return true;
    const v = decls.has(c.setting) ? draftOrRead(c.setting) : opts.outside ? opts.outside(c.setting) : undefined;
    return same(conditionValue(c, v), c.equals);
  };
  /**
   * Whether a declaration is shown now (item 11): its `visibleWhen` holds, and the declaration that condition names
   * is itself shown (transitive: mesh.subscriptions follows mesh.sync-logins, which follows the mesh.on fact). A loop
   * in the chain reads as not shown; a rule test refuses one over the declarations.
   */
  const shownNow = (id: string, seen: ReadonlySet<string> = new Set()): boolean => {
    if (seen.has(id)) return false;
    const d = decls.get(id) ?? knownDeclaration(id);
    const c = d === undefined || d.kind === "action" ? undefined : (d as { visibleWhen?: Condition }).visibleWhen;
    if (!c) return true;
    if (!holds(c)) return false;
    return shownNow(c.setting, new Set([...seen, id]));
  };
  const fieldDirty = (id: string): boolean => {
    const r = readValues();
    if (r === null || draft.get() === null) return false;
    if (problemOf(id) !== null) return true;
    return !same(valueNow(id), r[id]);
  };
  const formProblem = (): string | null => {
    for (const id of ids) {
      if (!shownNow(id)) continue;
      const p = problemOf(id);
      if (p) return labelled(spec.label, p);
    }
    // Across fields, once each passes its own rule: over the draft as it would be saved.
    if (!spec.check || draft.get() === null) return null;
    const across = spec.check(Object.fromEntries(ids.map((id) => [id, valueNow(id)])) as Values<Ids>);
    return across ? labelled(spec.label, across) : null;
  };
  /** Item 50: why the read says the form must be written before it can be used as it stands, or null. */
  const needsWriteNow = (): string | null => read.get()?.needsWrite ?? null;
  const dirty = (): boolean => ids.some(fieldDirty) || needsWriteNow() !== null;

  /**
   * The server has `fresh` now. Each field nobody has touched since `base` (its draft equal to it, nothing typed
   * since `typedBase`) follows it; a field edited meanwhile keeps its edit and what was typed. Typed text is cleared
   * only for the fields the save carried (item 124), and for a composite only for the parts the save wrote (item
   * 126): a sibling part the save didn't write keeps what was typed into it (its box and draft unchanged).
   */
  const settle = (fresh: FormRead<Ids>, base: AnyValues | null, typedBase: Readonly<Record<string, string>>, carried: ReadonlySet<string>) => {
    const d = draft.get();
    const t = typed.get();
    const next: AnyValues = {};
    const nextTyped: Record<string, string> = {};
    for (const id of ids) {
      const untouched = d === null || base === null || (same(d[id], base[id]) && sameTyped(t, typedBase, id));
      next[id] = untouched ? (fresh.values as AnyValues)[id] : d![id];
      for (const [k, v] of Object.entries(t)) {
        if (!typedFor(k, id)) continue;
        // Untouched entries stay unless the save wrote them: the setting itself (carried), or for a composite part
        // only the part whose sent value differed from the read (writtenParts, item 94's set).
        if (!untouched) nextTyped[k] = v;
        else if (k === id ? !carried.has(id) : writtenParts.get(id)?.has(k.slice(id.length + 1)) !== true) nextTyped[k] = v;
      }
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
      fresh = checked(await spec.read(transport));
    } catch (err) {
      if (gen === generation) loadError.set(err instanceof Error ? err.message : String(err));
      return;
    }
    if (gen !== generation) return;
    loadError.set(null);
    // A successful read clears any prior save error and its derived warnings (item 92); the draft and its Changed
    // marks stay, so Save is still offered for unsaved edits. A failure no page has shown yet stays through this read.
    if (unseenError) unseenError = false;
    else ERROR_CLEARERS.get(form)?.();
    writtenParts.clear();
    u(() => settle(fresh, readValues(), {}, new Set()));
  }

  /** One write of the form as it is now: read afresh, rebase, write, take the answer. */
  async function writeOnce(): Promise<SaveOutcome> {
    const gen = generation;
    const base = u(readValues)!;
    // The draft as saved: every field's value now (a valid box's typed value included).
    const sent: AnyValues = u(() => Object.fromEntries(ids.map((id) => [id, valueNow(id)])));
    const typedAtStart = u(typed.get);
    // The settings this save carries: those whose value sent differs from the read (item 124 clears typed text only for them).
    const carried = new Set(ids.filter((id) => !same(sent[id], base[id])));
    // Item 94: which bound parts of each setting this save writes (those whose value differs from the read).
    writtenParts.clear();
    for (const id of ids) {
      const specs = partSpecs.get(id);
      if (!specs) continue;
      const keys = new Set<string>();
      for (const [key, p] of specs) if (!same(readPartOf(p, sent[id]), readPartOf(p, base[id]))) keys.add(key);
      writtenParts.set(id, keys);
    }
    saving.set(true);
    error.set(null);
    unseenError = false;
    landed.set(null);
    /** Desk 6 S4: after a failed save that isn't partial, read once more when the form declares
     * `rereadAfterFailedSave` (master's post-failure refresh): untouched fields follow the fresh read, edits and typed
     * text stay, and the save error stays set (the page's banner keeps saying it); a failed re-read leaves the last
     * read standing. */
    const reread = () => spec.read(transport).then(checked).catch(() => null);
    const rereadAfterFailure = async (): Promise<void> => {
      if (spec.rereadAfterFailedSave !== true || gen !== generation) return;
      const now = await reread();
      if (now && gen === generation) u(() => settle(now, readValues(), typed.get(), carried));
    };
    try {
      const fresh = checked(await spec.read(transport));
      if (gen !== generation) return { status: "saved", notes: [] };
      // The fresh read may have locked it (a save began waiting, an edit appeared in the folder): send nothing.
      const lockedNow = u(lockNow);
      if (lockedNow) {
        // Take the read as a load does: the edits stay edits, every field left alone follows the server.
        u(() => settle(fresh, base, {}, new Set()));
        return { status: "refused", message: lockedNow, partial: false };
      }
      const next = rebased(fresh, sent, base);
      // Item 50: a read that says the form needs a write is written even when its values equal the fresh read's.
      if (fresh.needsWrite === undefined && ids.every((id) => same(next[id], (fresh.values as AnyValues)[id]))) {
        u(() => settle(fresh, sent, typedAtStart, carried));
        landed.set([]);
        return { status: "saved", notes: [] };
      }
      const a = await spec.write(transport, next as Values<Ids>, fresh);
      if (gen !== generation) return a.ok ? { status: "saved", notes: a.notes ?? [] } : { status: a.outcome, message: a.message, setting: a.setting, partial: a.partial, http: a.status };
      if (a.ok) {
        const answer = checked(a.read);
        u(() => settle(answer, sent, typedAtStart, carried));
        landed.set(a.notes ?? []);
        return { status: "saved", notes: a.notes ?? [] };
      }
      error.set({ message: a.message, partial: a.partial, ...(a.setting ? { setting: a.setting } : {}) });
      unseenError = !drawnNow(form);
      if (a.partial) {
        // Part of it landed: the read takes what the server has now, so a field that landed is no longer an edit and
        // the rest stay edits. A read that fails here leaves the last one.
        const now = await reread();
        if (now && gen === generation) u(() => settle(now, readValues(), typed.get(), carried));
      } else {
        // Desk 6 S4: a plain failed save re-reads only when the form's declaration asks for it (Overseer).
        await rereadAfterFailure();
      }
      return { status: a.outcome, message: a.message, ...(a.setting ? { setting: a.setting } : {}), partial: a.partial, ...(a.status ? { http: a.status } : {}) };
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).replace(/\.$/, "");
      if (gen === generation) {
        error.set({ message, partial: false });
        unseenError = !drawnNow(form);
      }
      await rereadAfterFailure();
      return { status: "failed", message, partial: false };
    } finally {
      saving.set(false);
    }
  }

  const skipped = (): SaveOutcome | null =>
    u(() => {
      if (read.get() === null || draft.get() === null) return { status: "skipped", why: "not-loaded" };
      if (!dirty()) return { status: "skipped", why: "clean" };
      // Locked (the screen's own read says the store can't be written now): refused in the lock's words, nothing sent.
      const lock = lockNow();
      if (lock) return { status: "refused", message: lock, partial: false };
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
      follow ??= flight.then((out) => {
        follow = null;
        // With dropLaterEditsOnFailure (item 112, Keyboard): an edit made while a failed write was in flight is dropped
        // with it — no follow-up write (the failure already put the draft back to what is saved).
        if (spec.dropLaterEditsOnFailure === true && (out.status === "refused" || out.status === "failed")) return out;
        return saveAtOnce();
      });
      return follow;
    }
    const skip = skipped();
    if (skip) return Promise.resolve(skip);
    const started = u(() => ({ draft: draft.get(), typed: typed.get() }));
    // The fields this write carries: each one changed from what was read.
    const carried = u(() => ids.filter(fieldDirty));
    const mark = (state: (id: string) => AtOnce | null) =>
      u(() => {
        const next: Record<string, AtOnce> = { ...atOnce.get() };
        for (const id of carried) {
          const s = state(id);
          if (s) next[id] = s;
          else delete next[id];
        }
        atOnce.set(next);
      });
    mark(() => ({ state: "saving" }));
    flightState = started;
    const gen = generation;
    flight = writeOnce()
      .then((out) => {
        if (gen !== generation) return out;
        // A field changed again since this write began answers for its newer change, not for this one.
        const untouched = (id: string) => u(() => same(draft.get()?.[id], started.draft?.[id]) && sameTyped(typed.get(), started.typed, id));
        if (out.status === "saved") {
          mark((id) => (u(atOnce.get)[id]?.state === "saving" ? { state: "saved", notes: out.notes } : (u(atOnce.get)[id] ?? null)));
        } else if (out.status === "refused" || out.status === "failed") {
          // Item 184 (q14): a partial save's row line says the kit's "Your other changes were saved." after the reason,
          // wherever a screen draws it (rows' AtOnceLines or a screen's own failed line).
          const failure: SaveFailure = { message: out.partial ? partialSaveWords(out.message) : out.message, partial: out.partial, ...(out.setting ? { setting: out.setting } : {}) };
          // Back to the saved value: each picked carried field nobody changed since (a field that landed in part already
          // is). What was typed into a box stays, draft and text together, so what a retry sends is the kept text (item
          // 86); a landed save or a discard clears it. A pick has no typed text, so it goes back alone (change 2).
          u(() => {
            const r = readValues();
            if (r === null || draft.get() === null) return;
            const t = typed.get();
            const typedHere = (id: string) => Object.keys(t).some((k) => typedFor(k, id));
            // With dropLaterEditsOnFailure (item 112, Keyboard): the failed write takes the later edits made while it was
            // in flight with it — every picked field changed since it started goes back to what is saved. Left out,
            // only carried fields nobody changed since revert; the later edit stays for the follow-up save.
            const back =
              spec.dropLaterEditsOnFailure === true
                ? ids.filter((id) => !typedHere(id) && (carried.includes(id) || !same(u(() => draft.get()?.[id]), r[id])))
                : carried.filter((id) => untouched(id) && !typedHere(id));
            draft.set({ ...draft.get()!, ...Object.fromEntries(back.map((id) => [id, r[id]])) });
          });
          // With dropLaterEditsOnFailure the failed write still claims the fields it carried, even if a later edit
          // cleared their saving mark before it failed.
          mark((id) =>
            spec.dropLaterEditsOnFailure === true || u(atOnce.get)[id]?.state === "saving" ? { state: "failed", failure } : (u(atOnce.get)[id] ?? null),
          );
        }
        return out;
      })
      .finally(() => {
        flight = null;
        flightState = null;
      });
    return flight;
  }

  const saveNow = (): Promise<SaveOutcome> => (spec.save === "immediate" ? saveAtOnce() : saveStaged());
  /** An own-confirm form's public save sends nothing: its write is its hold's alone (createHeld below). */
  const publicSave =
    spec.save === "own-confirm"
      ? (): Promise<SaveOutcome> => Promise.reject(new Error(`settings kit: ${spec.label} saves by its screen's own confirm: use its hold`))
      : saveNow;
  /**
   * After a change: an immediate form saves it, when what was typed passes. Text typed into a box waits for its
   * commit (`typedText`), never saved per key.
   */
  const changed = (id: string, typedText = false) => {
    error.set(null);
    unseenError = false;
    landed.set(null);
    if (u(atOnce.get)[id]) {
      const { [id]: _, ...rest } = u(atOnce.get);
      atOnce.set(rest);
    }
    if (typedText) return;
    if (spec.save === "immediate" && u(formProblem) === null) void saveAtOnce();
  };

  const fields = new Map<string, FieldBinding<unknown>>();
  const partBindings = new Map<string, PartBinding<unknown>>();
  // The one place a form and its fields are made: the brand is set here, by the casts, and nowhere else.
  const form = {
    spec,
    screen: spec.screen,
    label: spec.label,
    saves: spec.save,
    needsWrite: () => needsWriteNow(),
    field<I extends Ids>(id: I) {
      let f = fields.get(id);
      if (!f) {
        const decl = decls.get(id);
        if (!decl) throw new Error(`settings kit: ${id} not in ${spec.label}`);
        f = {
          decl,
          form,
          text: () => typed.get()[id] ?? textOf(decl, draftOrRead(id)),
          value: () => valueNow(id),
          saved: () => readOf(id),
          stored: () => read.get()?.stored?.[id as Ids] === true,
          inForce: () => read.get()?.inForce?.[id as Ids] as ReturnType<FieldBinding<unknown>["inForce"]> | undefined,
          problem: () => problemOf(id),
          dirty: () => fieldDirty(id),
          atOnce: () => (spec.save === "immediate" ? (atOnce.get()[id] ?? null) : null),
          shown: () => shownNow(id),
          options: () => optionsNow(id),
          disabled: () => {
            if (read.get() === null) return loadError.get() ?? "Not read yet.";
            const lock = opts.locked?.() ?? null;
            if (lock) return lock;
            // An immediate field that is picked waits for its own write; a box keeps taking keys (saved right after).
            if ((spec.save !== "immediate" && saving.get()) || (spec.save === "immediate" && decl.kind !== "text" && decl.kind !== "number" && atOnce.get()[id]?.state === "saving")) return "Saving…";
            const pinned = pinnedBy(decl, read.get()?.inForce?.[id as Ids]);
            if (pinned) return pinned;
            if (decl.available && !opts.available!(decl.available.when)) return decl.available.because;
            return holds(decl.enabledWhen) ? null : decl.enabledWhen!.because;
          },
          input(raw: string) {
            edit(() => {
              const p = parseTyped(decl, raw); // a picked kind throws here: it has no box
              typed.set({ ...typed.get(), [id]: raw });
              if (p.ok) draft.set({ ...draft.get()!, [id]: p.value });
            });
            changed(id, decl.kind === "text");
          },
          pick(value: unknown) {
            edit(() => {
              if (decl.kind === "switch") pickSwitch(id, value);
              // Item 24: a select row showing a stored value outside its choices can re-pick that stored value.
              // Item 142: an optionsFrom choice's values are live, so any pick is accepted and its problem says when it
              // isn't in its source (the server refuses in the same words); a declared choice keeps refusing. `null` is
              // a value a setting whose default is none may hold.
              const savedNow = readOf(id);
              // Item 67: a setting declared choicesFrom (spec.choicesFrom) allows its form's live values (choicesNow).
              if (decl.kind === "choice" && !decl.optionsFrom && !(spec.choicesFrom && spec.choicesFrom.includes(id) ? need(id)(id) ?? [] : decl.choices!).some((c) => same(c, value)) && !(readValues() !== null && same(savedNow, value)) && !same(decl.default, value)) throw new Error(`settings kit: ${id} has no choice ${JSON.stringify(value)}`);
              if (decl.kind === "choice" && decl.optionsFrom && value === undefined) throw new Error(`settings kit: ${id}: pick one`);
              const { [id]: _, ...rest } = typed.get();
              typed.set(rest);
              draft.set({ ...draft.get()!, [id]: value });
            });
            changed(id);
          },
          toDefault() {
            f!.pick(decl.default);
          },
        } as Unbranded<FieldBinding<unknown>> as FieldBinding<unknown>;
        typedOfField.set(f, () => typed.get()[id]);
        fields.set(id, f);
      }
      return f as never;
    },
    part<I extends Ids, P>(id: I, pspec: PartSpec<ValueOf<I>, P>): PartBinding<P> {
      const field = form.field(id) as FieldBinding<unknown>;
      const p = pspec as unknown as PartSpec<unknown, unknown>;
      const key = `${id}#${p.key}`;
      // Item 67: a choice part whose options come at render time (PartSpec.choicesFrom) needs the form's choicesNow.
      if (p.choicesFrom) need(key);
      const known = partSpecs.get(id)?.get(p.key);
      if (known && known !== p) throw new Error(`settings kit: ${key} is bound twice`);
      let b = partBindings.get(key);
      if (b) return b as PartBinding<P>;
      if (!partSpecs.has(id)) partSpecs.set(id, new Map());
      partSpecs.get(id)!.set(p.key, p);
      const withPart = (whole: unknown, part: unknown): unknown => (p.toValue ? p.toValue(whole, part) : { ...((whole as AnyValues | null) ?? {}), [p.key]: part });
      const wholeNow = (): unknown => draftOrRead(id);
      const set = (part: unknown) => draft.set({ ...draft.get()!, [id]: withPart(wholeNow(), part) });
      const inForce = () => p.inForce?.(field.inForce() as never) as ReturnType<PartBinding<unknown>["inForce"]>;
      const decl = { id: key, label: p.label, kind: p.kind, of: field.decl, ...(p.rule ? { rule: p.rule } : {}), ...(p.choices ? { choices: p.choices } : {}), choicesFrom: p.choicesFrom, ...(p.secret ? { secret: true } : {}) };
      const valueOf = (): unknown => {
        const raw = typed.get()[key];
        if (raw === undefined) return readPartOf(p, wholeNow());
        const r = parsePart(p, raw);
        return r.ok ? r.value : undefined;
      };
      const written = () => writtenParts.get(id)?.has(p.key) === true;
      b = {
        decl,
        form,
        text: () => typed.get()[key] ?? (() => { const v = readPartOf(p, wholeNow()); return v == null ? "" : String(v); })(),
        value: valueOf,
        saved: () => readPartOf(p, readOf(id)),
        stored: () => false, // FormRead.stored names settings only, never a part
        inForce,
        problem: () => partProblem(id, p),
        dirty: () => partProblem(id, p) !== null || (read.get() !== null && !same(valueOf(), readPartOf(p, readOf(id)))),
        shown: () => field.shown(),
        options: () => p.choices ?? [],
        disabled: () => {
          const whole = field.disabled();
          if (whole) return whole;
          const f = inForce();
          return f?.why === "overridden" ? (f.from ?? `${p.label} is set elsewhere.`) : null;
        },
        // Item 94: only the part the last save wrote draws its result; another part of the same composite sees null.
        atOnce: () => {
          const s = field.atOnce();
          return s !== null && written() ? s : null;
        },
        written,
        input(raw: string) {
          edit(() => {
            const r = parsePart(p, raw); // a picked kind throws here: it has no box
            typed.set({ ...typed.get(), [key]: raw });
            if (r.ok) set(r.value);
          });
          changed(id, p.kind === "text");
        },
        pick(value: unknown) {
          edit(() => {
            if (p.kind === "switch") pickSwitch(key, value);
            // Item 123: a list part is picked whole, never typed: its value is an array (ReorderButtons picks a moved order).
            if (p.kind === "list" && !Array.isArray(value)) throw new Error(`settings kit: ${key} is a list: pick a list`);
            // Item 113: a model part is picked whole from its live choice list: a ref string, null (none), or a model value object.
            if (p.kind === "model" && value !== null && typeof value !== "string" && !(typeof value === "object" && !Array.isArray(value))) throw new Error(`settings kit: ${key} is a model: pick a model`);
            // Item 24: a pick of the value already stored is accepted (a select showing an outside stored value).
            const savedWhole = readOf(id);
            const savedPart = savedWhole !== undefined && typeof p.read === "function" ? (p.read as (whole: unknown) => unknown)(savedWhole) : undefined;
            // Item 67: a choice part declared choicesFrom allows its form's live values (choicesNow), never a stale list.
            if (p.kind === "choice" && !(p.choicesFrom ? need(key)(key) ?? [] : p.choices ?? []).some((c) => same(c, value)) && !(readValues() !== null && same(savedPart, value))) throw new Error(`settings kit: ${key} has no choice ${JSON.stringify(value)}`);
            const { [key]: _, ...rest } = typed.get();
            typed.set(rest);
            set(value);
          });
          changed(id);
        },
      } as Unbranded<PartBinding<unknown>> as PartBinding<unknown>;
      typedOfField.set(b, () => typed.get()[key]);
      partBindings.set(key, b);
      return b as PartBinding<P>;
    },
    load,
    loaded: () => read.get() !== null,
    loadError: () => loadError.get(),
    dirty,
    problem: formProblem,
    saving: () => saving.get(),
    error: () => error.get(),
    said: () => (dirty() ? null : landed.get()),
    save: publicSave,
    discard() {
      error.set(null);
      unseenError = false;
      landed.set(null);
      // An own-confirm form's hold closes with its edits, whoever discards them (the close-hold, a screen's Cancel).
      closeHeld(form);
      const r = u(readValues);
      if (r === null) return;
      draft.set({ ...r });
      typed.set({});
      atOnce.set({});
      writtenParts.clear();
    },
    reset() {
      closeHeld(form);
      generation++;
      read.set(null);
      draft.set(null);
      typed.set({});
      error.set(null);
      unseenError = false;
      loadError.set(null);
      landed.set(null);
      atOnce.set({});
      writtenParts.clear();
    },
  } as Unbranded<FormBinding<Ids>> as FormBinding<Ids>;
  ERROR_CLEARERS.set(form, () => {
    unseenError = false;
    error.set(null);
    const now = atOnce.get();
    const next: Record<string, AtOnce> = {};
    let dropped = false;
    for (const [id, state] of Object.entries(now)) {
      if (state.state === "failed") dropped = true;
      else next[id] = state;
    }
    if (dropped) atOnce.set(next);
  });
  if (spec.save === "own-confirm") HELD.set(form, { save: saveStaged, locked: lockNow, cells });
  return form;
}
