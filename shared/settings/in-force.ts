/**
 * The value in force, one rule for every setting (a4): what Sova acts on and what the setting's row says,
 * kept apart from what is stored. In order:
 * - `unavailable`: this computer can't have it (the platform, a missing service); the default is in force
 *   and the row says why;
 * - `overridden`: something above the person's choice sets it (an environment variable, a project's own
 *   value); the stored preference is kept as it is, never overwritten, and returns once the override goes;
 * - `stored`: the stored value, read by the setting's own parse or by its kind;
 * - `fails-closed`: a document is there but holds no usable value, and its owner then acts on the setting's
 *   `failsClosed` value, never its default (a switch whose unreadable file asks first);
 * - `inherited`: nothing stored here, so a wider value counts (a project following its host);
 * - `default`: nothing stored, or what is stored doesn't hold a value.
 * A retired key never reaches this: only a declared setting's `key`, then its `oldKeys`, are read.
 * Pure.
 */
import { check, type Rule } from "../form-rules";
import { oldKeyPath } from "./decl-runtime";
import type { Setting } from "./declare";
import { STORES, type Store } from "./stores";

export type InForceWhy = "unavailable" | "overridden" | "stored" | "fails-closed" | "inherited" | "default";

export interface InForce<T> {
  value: T;
  why: InForceWhy;
  /** What is stored, as read (undefined: nothing, or nothing that holds a value). Never replaced by the value in force. */
  stored: T | undefined;
  /** Where an override or inherited value comes from, or why it is unavailable, in the row's words. */
  from?: string;
}

export interface Situation<T> {
  /** The store's whole document as its owner keeps it (parsed JSON), or undefined when there is none. */
  doc?: unknown;
  inherited?: { value: T; from: string };
  override?: { value: T; from: string };
  /** Why this computer can't have it, when it can't. */
  unavailable?: string;
  /** For a setting read against another value of its store (`dependsOn`): the owner's correction of the value it would otherwise hold, stored or default. */
  adjust?: (value: T, doc: unknown) => T;
  /** The owner's own reading of one stored value, for a setting only its owner can read (`ownerParse`); `doc` is the whole document, for a value read against its siblings. */
  parse?: (raw: unknown, doc: unknown) => T | undefined;
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** The value at a dotted path of a document ("" is the document), or undefined when a step is missing. */
export function valueAt(doc: unknown, key: string): unknown {
  if (key === "") return doc;
  let at: unknown = doc;
  for (const part of key.split(".")) {
    if (!isRecord(at) || !Object.hasOwn(at, part)) return undefined;
    at = at[part];
  }
  return at;
}

/** Whether a dotted path is present in a document (present with `null` counts). */
export const hasKey = (doc: unknown, key: string): boolean => {
  if (key === "") return doc !== undefined;
  const parts = key.split(".");
  const parent = parts.length === 1 ? doc : valueAt(doc, parts.slice(0, -1).join("."));
  return isRecord(parent) && Object.hasOwn(parent, parts[parts.length - 1]!);
};

const ruleHolds = (rule: Rule | undefined, v: unknown): boolean => !rule || check(rule, v).ok;

/** A stored value read by its setting's kind, when the setting gives no parse of its own. */
export function byKind<T>(decl: Setting<T>, raw: unknown): T | undefined {
  const scale = decl.scale ?? 1;
  switch (decl.kind) {
    case "switch":
      return typeof raw === "boolean" ? (raw as T) : undefined;
    case "number": {
      if (raw === null && decl.default === null) return raw as T;
      if (typeof raw !== "number" || !Number.isInteger(raw) || raw % scale !== 0) return undefined;
      return ruleHolds(decl.rule, raw / scale) ? (raw as T) : undefined;
    }
    case "text":
      return typeof raw === "string" && ruleHolds(decl.rule, raw) ? (raw as T) : undefined;
    case "choice":
      // An optionsFrom choice's options are live (another setting's value): its owner reads the stored pick (parse) or
      // the pick's own shape; a declared choice is checked against its choices.
      if (decl.choices) return decl.choices.some((c) => Object.is(c, raw)) ? (raw as T) : undefined;
      return decl.optionsFrom && (raw === null || isRecord(raw)) ? (raw as T) : undefined;
    case "list":
      return Array.isArray(raw) ? (raw as T) : undefined;
    case "model":
      return raw === null || (isRecord(raw) && typeof raw.model === "string") ? (raw as T) : undefined;
    case "composite":
      return isRecord(raw) || Array.isArray(raw) ? (raw as T) : undefined;
  }
}

/** The stored value of a setting in its store's document: its key when it holds a value, else the first old key that does; undefined when none does. */
export function storedValue<T>(decl: Setting<T>, doc: unknown, ownerParse?: (raw: unknown, doc: unknown) => T | undefined): T | undefined {
  if (decl.ownerParse && !ownerParse) throw new Error(`settings: only its owner reads ${decl.id}: pass the owner's parse`);
  const requires = (STORES[decl.store] as Store).requires;
  if (requires && !Object.entries(requires).every(([k, v]) => Object.is(valueAt(doc, k), v))) return undefined;
  const read = ownerParse ?? decl.parse ?? ((raw: unknown, _doc: unknown) => byKind(decl, raw));
  for (const k of [decl.key, ...(decl.oldKeys ?? [])]) {
    const key = oldKeyPath(k);
    if (!hasKey(doc, key)) continue;
    if (typeof k !== "string" && (hasKey(doc, decl.key) || (k.while && !Object.is(valueAt(doc, k.while.key), k.while.equals)))) continue;
    const v = read(valueAt(doc, key), doc);
    if (v !== undefined) return v;
  }
  return undefined;
}

/** The value in force and why (see the file's header). */
export function inForce<T>(decl: Setting<T>, at: Situation<T> = {}): InForce<T> {
  if (decl.dependsOn && !at.adjust) throw new Error(`settings: ${decl.id} is read against ${decl.dependsOn}: pass the owner's adjust`);
  const stored = storedValue(decl, at.doc, at.parse);
  if (at.unavailable) return { value: decl.default, why: "unavailable", stored, from: at.unavailable };
  if (at.override) return { value: at.override.value, why: "overridden", stored, from: at.override.from };
  const own = (v: T) => (at.adjust ? at.adjust(v, at.doc) : v);
  if (stored !== undefined) return { value: own(stored), why: "stored", stored };
  if (decl.failsClosed !== undefined && at.doc !== undefined) return { value: decl.failsClosed, why: "fails-closed", stored };
  if (at.inherited) return { value: at.inherited.value, why: "inherited", stored, from: at.inherited.from };
  return { value: own(decl.default), why: "default", stored };
}
