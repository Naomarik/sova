import type { MemorySaveResult, MemorySettings, MemorySettingsInfo, WorkerChoice } from "../../../shared/protocol";
import type { FormRead, FormSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { MEMORY } from "../../../shared/settings/memory";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, route, type RouteAnswer } from "../settings-kit/http";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(MEMORY);

/** The settings the page draws today: the two model rows and the two Summary sizes. */
type Ids = Exclude<SettingIdsOf<"memory">, "memory.new-chats-type">;

/** Sova's Memory file: the summarizer (primary and optional fallback) and each type's Summary size. */
const FILE = "/api/settings/memory";

/**
 * The one answer of GET /api/settings/memory the form's read took (its stored path and saved default type), so the
 * screen's stored-in line, Copy Path and help read the same answer as its form, never a second GET (desk 6 M1).
 * `resetMemoryInfo` runs when the screen opens, so a failed read leaves no stale path or type.
 */
let currentInfo: MemorySettingsInfo | null = null;
export const memoryInfoNow = (): MemorySettingsInfo | null => currentInfo;
export function resetMemoryInfo(): void {
  currentInfo = null;
}

const valuesOf = (info: MemorySettingsInfo): Values<Ids> => ({
  "memory.summarizer": info.settings.summarizer.primary,
  "memory.fallback": info.settings.summarizer.fallback,
  "memory.size-uniichat": info.settings.sizes?.uniichat ?? info.defaults.sizes?.uniichat ?? 128,
  "memory.size-zoomable": info.settings.sizes?.zoomable ?? info.defaults.sizes?.zoomable ?? 32,
});

async function read(t: Transport): Promise<FormRead<Ids>> {
  const info = await readRoute<MemorySettingsInfo>(t, FILE);
  currentInfo = info;
  return { values: valuesOf(info) };
}

const sameChoice = (a: WorkerChoice, b: WorkerChoice): boolean => a.backend === b.backend && a.model === b.model && a.effort === b.effort;

/**
 * One staged form, as today (MEM-002): Save Changes writes the summarizer and both sizes in one PUT, and the server's
 * notes (an unverifiable or policy-denied model) come back as "Saved, with notes.". The stored `default` type is not
 * sent, so a chat's Save as default keeps it.
 */
async function write(t: Transport, next: Values<Ids>, _fresh: FormRead<Ids>): Promise<WriteAnswer<Ids>> {
  const body: MemorySettings = {
    version: 1,
    summarizer: { primary: next["memory.summarizer"], fallback: next["memory.fallback"] },
    sizes: { uniichat: next["memory.size-uniichat"], zoomable: next["memory.size-zoomable"] },
  };
  const a: RouteAnswer<MemorySaveResult> = await route<MemorySaveResult>(t, FILE, { method: "PUT", body });
  if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
  currentInfo = a.body;
  return { ok: true, read: { values: valuesOf(a.body) }, ...(a.body.warnings.length ? { notes: a.body.warnings } : {}) };
}

/**
 * Problems across the form's fields (MEM-010): one sentence in the form's own words, as the server refuses them.
 * Checked once every field passes its own rule; Save waits while one holds.
 */
function check(next: Values<Ids>): string | null {
  const primary = next["memory.summarizer"];
  const fallback = next["memory.fallback"];
  if (!primary.model) return "Memory needs a primary model.";
  if (!primary.effort) return "Memory needs an effort for its primary model.";
  if (fallback && !fallback.model) return "Memory needs a fallback model.";
  if (fallback && !fallback.effort) return "Memory needs an effort for its fallback model.";
  if (fallback && sameChoice(primary, fallback)) return "Memory has a fallback that's the same model as its primary.";
  return null;
}

/** Memory's one staged form, typed by its settings (the screen makes it from this). */
export const MEMORY_FORM: FormSpec<Ids> & { readonly screen: "memory" } = {
  screen: "memory",
  label: "Memory",
  save: "staged",
  settings: ["memory.summarizer", "memory.fallback", "memory.size-uniichat", "memory.size-zoomable"],
  read,
  write,
  check,
};

/** Settings → Memory's forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"memory">[] = [MEMORY_FORM];
