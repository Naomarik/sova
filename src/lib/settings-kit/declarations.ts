/**
 * The declarations the kit's forms are made over, as each screen hands them over: a screen's forms file
 * (src/lib/settings-forms/<screen>.ts) imports its own declarations from shared/settings/<screen>.ts and calls
 * `knowDeclarations` with them, so a screen's lazily loaded chunk carries its own declarations and never the full
 * list (shared/settings/index, which only test files and lazily loaded kit-wide code may import). No DOM, no Solid.
 */
import type { Decl } from "../../../shared/settings/declare";

const known = new Map<string, Decl>();

/** Hand the kit a screen's declarations (its shared/settings/<screen>.ts export). Once per module, at load. */
export function knowDeclarations(decls: Readonly<Record<string, Decl>>): void {
  for (const [id, d] of Object.entries(decls)) {
    const had = known.get(id);
    // The same declaration again (a test helper and a forms file both handing it over) is fine; another one under
    // the same id would silently change what every form of that setting draws and checks.
    if (had && had !== d) throw new Error(`settings kit: ${id} was handed over already as another declaration (${had.kind} "${had.label}", now ${d.kind} "${d.label}")`);
    known.set(id, d);
  }
}

/** A declaration the kit has been handed, or undefined. */
export const knownDeclaration = (id: string): Decl | undefined => known.get(id);
