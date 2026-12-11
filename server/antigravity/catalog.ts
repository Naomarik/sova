// The Antigravity models as agy last reported them (§app/antigravity-provider), kept in Sova's state so the pickers
// list the user's plan's models without starting agy, and a model Google adds appears with no Sova update.
// Refreshed by every probe (switch-on, Check Again) and every chat start. Pi-free.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chatStateRoot } from "../state-root";

export interface AntigravityModel {
  /** agy's model value (its `model` config option), e.g. `gemini-4-neon`. */
  id: string;
  /** agy's name for it ("Gemini 4 Neon"). */
  name: string;
  /** The thinking levels agy offers for it (its `thought_level` values), lowest first. */
  efforts: string[];
  /** agy's default thinking level for it. */
  defaultEffort?: string;
}

export interface AntigravityCatalog {
  models: AntigravityModel[];
  /** The context window agy reported (usage_update.size), tokens. */
  contextWindow?: number;
  /** agy's version when read. */
  version?: string;
  /** When read (ms epoch). */
  at: number;
}

/** The fallback window when agy has not said (it reports 1,048,576 for every model seen so far). */
export const DEFAULT_CONTEXT_WINDOW = 1_048_576;

export const catalogFile = (): string => join(chatStateRoot(), "antigravity-models.json");

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Read the stored catalog, tolerantly: anything unreadable is an empty one. */
export function loadAntigravityCatalog(file: string = catalogFile()): AntigravityCatalog {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (!isObj(raw) || !Array.isArray(raw.models)) return { models: [], at: 0 };
    const models: AntigravityModel[] = [];
    for (const m of raw.models) {
      if (!isObj(m) || typeof m.id !== "string" || !m.id) continue;
      const efforts = Array.isArray(m.efforts) ? m.efforts.filter((e): e is string => typeof e === "string") : [];
      models.push({ id: m.id, name: typeof m.name === "string" && m.name ? m.name : m.id, efforts, ...(typeof m.defaultEffort === "string" ? { defaultEffort: m.defaultEffort } : {}) });
    }
    return {
      models,
      ...(typeof raw.contextWindow === "number" && raw.contextWindow > 0 ? { contextWindow: raw.contextWindow } : {}),
      ...(typeof raw.version === "string" ? { version: raw.version } : {}),
      at: typeof raw.at === "number" ? raw.at : 0,
    };
  } catch {
    return { models: [], at: 0 };
  }
}

export const loadAntigravityModels = (file?: string): AntigravityModel[] => loadAntigravityCatalog(file).models;

/** Store a catalog read from agy (atomically); an empty model list never replaces a stored one. */
export function saveAntigravityCatalog(catalog: AntigravityCatalog, file: string = catalogFile()): void {
  if (catalog.models.length === 0) return;
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(catalog, null, 2)}\n`);
  renameSync(tmp, file);
}

interface ConfigOption {
  id?: unknown;
  category?: unknown;
  currentValue?: unknown;
  options?: unknown;
}

/** One select option of a session's configOptions, by id or category. */
export function selectOption(configOptions: unknown, key: string): { current?: string; values: { value: string; name: string }[] } | null {
  if (!Array.isArray(configOptions)) return null;
  const opt = configOptions.find((o): o is ConfigOption => isObj(o) && (o.id === key || o.category === key));
  if (!opt || !Array.isArray(opt.options)) return null;
  const values: { value: string; name: string }[] = [];
  for (const v of opt.options) if (isObj(v) && typeof v.value === "string") values.push({ value: v.value, name: typeof v.name === "string" ? v.name : v.value });
  return { ...(typeof opt.currentValue === "string" ? { current: opt.currentValue } : {}), values };
}
