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
  if (setting.kind === "switch" && typeof value !== "boolean") return bad("a switch takes true or false");
  if (setting.kind === "choice") {
    const choices = setting.choices ?? [];
    if (!choices.some((c) => sameJson(c, value))) return bad(`not one of its declared choices ${JSON.stringify(choices)}`);
  }
  if (setting.kind === "text" && value !== null && typeof value !== "string") return bad("a text setting takes a string or null");
  if (setting.kind === "number" && (typeof value !== "number" || !Number.isFinite(value))) return bad("a number setting takes a finite number");
  if (setting.kind === "list" && !Array.isArray(value)) return bad("a list setting takes an array");
  if (setting.kind === "composite" && (!Array.isArray(value) && (typeof value !== "object" || value === null))) return bad("a composite setting takes an object or array");
  if (value === undefined) return bad("a value is required");
  if (setting.rule) {
    let raw: unknown = value;
    if (setting.kind === "number") raw = String(typeof value === "number" ? value / (setting.scale ?? 1) : value);
    else if (setting.kind === "list") {
      if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) return bad("a list setting takes text lines");
      raw = value.join("\n");
    }
    const r = check(setting.rule, raw);
    if (!r.ok) return bad(r.message);
  }
  return null;
}
