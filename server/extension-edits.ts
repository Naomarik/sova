// Settings → Extensions' "Let {name} refuse edits" (§app.extensions/edit-refused): the extensions you don't let refuse
// an agent's edit. `<state root>/extension-edits.json`, outside every repository. Letting them is part of approving
// one that asks to; this holds only the ones you switched off. It stays through updates and Turn Off; Remove forgets it.
import { join } from "node:path";
import { inForce } from "../shared/settings/in-force";
import type { InForceOf } from "../shared/settings-kit/read-point";
import { EXTENSIONS } from "../shared/settings/extensions";
import { LoaderRefusal } from "./extension-loader-refusal";
import { listedExtension } from "./extensions";
import { readStore, writeJsonStore } from "./state-file";
import { stateRoot } from "./state-root";

export const extensionEditsFile = (): string => join(stateRoot(), "extension-edits.json");

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** The file as stored, or undefined when there is none or it can't be read. */
function editsDoc(file: string): unknown {
  const r = readStore<Record<string, unknown>>(file, (raw) => (isRecord(raw) && raw.version === 1 ? { ok: true, value: raw } : { ok: false, why: "it isn't Sova's list" }), { label: "which extensions may refuse edits", quarantine: false });
  return r.state === "ok" ? r.value : undefined;
}

export type EditsInForce = InForceOf<"extensions.edits">;
/** The one read point: the extensions switched off, what is stored and why. None by default. */
export function editsInForce(file = extensionEditsFile()): EditsInForce {
  return { "extensions.edits": inForce(EXTENSIONS["extensions.edits"], { doc: editsDoc(file), parse: (raw) => (isRecord(raw) ? raw : undefined) }) };
}

/** Whether this extension may refuse edits, as far as you decide it. */
export const mayRefuseEdits = (id: string): boolean => !Object.hasOwn(editsInForce()["extensions.edits"].value, id);

function write(off: Record<string, unknown>): void {
  writeJsonStore(extensionEditsFile(), { version: 1, off }, { pretty: true });
}

/** The switch, from your own page (the route checks that). */
export function setMayRefuseEdits(id: string, on: boolean): void {
  if (!listedExtension(id)) throw new LoaderRefusal("No such extension.", 404);
  if (on) return forgetEditsSwitch(id);
  const off = editsInForce()["extensions.edits"].value;
  if (!Object.hasOwn(off, id)) write({ ...off, [id]: { at: new Date().toISOString() } });
}

/** On again, or the extension removed. Writes only when it was there. */
export function forgetEditsSwitch(id: string): void {
  const off = { ...editsInForce()["extensions.edits"].value };
  if (!Object.hasOwn(off, id)) return;
  delete off[id];
  write(off);
}
