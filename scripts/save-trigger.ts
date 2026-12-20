/** FR-4: the save trigger's declared-setting and rule checks, shared by the size guard, the proof writer,
    and the proof runner (which passes the screen chunk's own declarations at runtime). */
import { check } from "../shared/form-rules";
import type { Decl, Setting } from "../shared/settings/declare";
import { SETTINGS, screenOf } from "../shared/settings/index";

export interface SaveEdit {
  setting: string;
  value: unknown;
}

export interface ProofSave {
  edit: SaveEdit;
}

/** The declarations shared/settings/index.ts declares for one screen (used by the guard and the writer). */
export function repoDeclarationsForScreen(screen: string): readonly Decl[] {
  return Object.values(SETTINGS).filter((d) => screenOf(d.id) === screen);
}

function sameJson(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameJson(v, b[i]));
  }
  const ka = Object.keys(a as Record<string, unknown>);
  const kb = Object.keys(b as Record<string, unknown>);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Why a save trigger's edit is invalid for `screen`, or null when the setting is declared on that screen and
    its value passes the declaration's kind/choices/rule. `decls` are the screen's own declarations. */
export function validateSaveEdit(screen: string, edit: SaveEdit, decls: readonly Decl[]): string | null {
  const where = `save edit for "${edit.setting}" on screen "${screen}"`;
  const decl = decls.find((d) => d.id === edit.setting);
  if (!decl) return `${where}: setting is not declared on screen "${screen}"`;
  if (decl.kind === "action" || decl.kind === "fact") return `${where}: it is a ${decl.kind}, not a declared setting`;
  const setting = decl as Setting<unknown>;
  const value = edit.value;
  const bad = (why: string) => `${where}: value does not pass its declared rule (${why})`;
  const nullAllowed = (): boolean => setting.default === null;
  if (value === undefined) return bad("a value is required");
  if (value === null) {
    if (setting.kind === "choice") {
      if (!(setting.choices ?? []).some((c) => sameJson(c, null))) return bad("null is not one of its declared choices");
      return null;
    }
    if (setting.kind === "switch") return bad("a switch takes true or false");
    if (setting.kind === "list") return bad("a list setting takes an array of strings");
    if (!nullAllowed()) return bad("null is not allowed (its default is not null)");
    return null;
  }
  if (setting.kind === "switch") {
    if (typeof value !== "boolean") return bad("a switch takes true or false");
  } else if (setting.kind === "choice") {
    const choices = setting.choices ?? [];
    if (!choices.some((c) => sameJson(c, value))) return bad(`not one of its declared choices ${JSON.stringify(choices)}`);
  } else if (setting.kind === "text") {
    if (typeof value !== "string") return bad("a text setting takes a string or null");
  } else if (setting.kind === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) return bad("a number setting takes a finite number");
  } else if (setting.kind === "list") {
    if (!Array.isArray(value)) return bad("a list setting takes an array of strings");
    if (!value.every((v) => typeof v === "string")) return bad("every list item must be a string");
  } else if (setting.kind === "composite") {
    if (typeof value !== "object") return bad("a composite setting takes an object or array");
  } else if (setting.kind === "model") {
    const why = modelProblem(setting, value);
    if (why) return bad(why);
  }
  if (setting.rule) {
    let raw: unknown = value;
    if (setting.kind === "number") raw = String(typeof value === "number" ? value / (setting.scale ?? 1) : value);
    else if (setting.kind === "list") raw = (value as string[]).join("\n");
    else if (typeof value !== "string") return bad(`a ${setting.kind} value has no text form for its rule`);
    const r = check(setting.rule, raw);
    if (!r.ok) return bad(r.message);
  }
  return null;
}

/** A model pick's declared shape: null where the declaration defaults to null; otherwise its owner's parse when it has
    one, or the shape its default/model object declares (WorkerChoice, {model, thinking?}, or a string model ref). */
function modelProblem(setting: Setting<unknown>, value: unknown): string | null {
  if (typeof setting.parse === "function") {
    let parsed: unknown;
    try {
      parsed = setting.parse(value, undefined);
    } catch {
      return "the declaration's parse refused it";
    }
    if (parsed === undefined) return "the declaration's parse refused it";
    if (value !== null && parsed === null) return "the declaration's parse refused it";
    if (value === null && parsed !== null) return "the declaration's parse refused it";
    return null;
  }
  if (value === null) return setting.default === null ? null : "null is not allowed (its default is not null)";
  if (typeof value === "string") {
    if (typeof setting.default === "string") return value.trim() ? null : "a model reference must not be empty";
    return "a model value must be a model object (or null where its default is null)";
  }
  if (typeof value !== "object" || Array.isArray(value)) return "a model value must be a model object";
  const obj = value as Record<string, unknown>;
  if (typeof obj.model !== "string" || !obj.model.trim()) return "a model object needs a non-empty string \"model\"";
  const def = setting.default;
  if (def && typeof def === "object" && !Array.isArray(def)) {
    for (const [k, dv] of Object.entries(def as Record<string, unknown>)) {
      if (dv === null || dv === undefined) continue;
      if (typeof dv === "string" || typeof dv === "number" || typeof dv === "boolean") {
        if (typeof obj[k] !== typeof dv) return `a model object field "${k}" must be a ${typeof dv}`;
      }
    }
  }
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (k === "thinking" && v !== null && typeof v !== "string") return "a model object's \"thinking\" must be a string or null";
    if ((k === "backend" || k === "effort" || k === "model") && typeof v !== "string") return `a model object's "${k}" must be a string`;
  }
  return null;
}
