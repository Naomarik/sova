/**
 * Each store's owner as the settings checks read it (server/settings-in-force.test.ts,
 * server/settings-stores.test.ts): how the owner reads a whole document of its store, how one setting's
 * value is picked out of what it read, and sample values for the kinds no edge list can generate. The
 * owners are today's (server/*-settings.ts, pi-config's parsers): nothing here reads a file the owner
 * doesn't, and nothing changes one.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { valueAt, type Setting, type SettingId, type StoreId } from "../shared/settings";
import { normalizeDecisionSettings } from "./decide-settings";
import { readBatonSettings } from "./baton-settings";
import { reconcileOn } from "../src/lib/decision-form";
import { RECONCILE_DEFAULT } from "../shared/decisions";
import { parseChoice } from "../pi-config/extensions/mode/delegate.ts";
import { normalizeMemorySettings } from "./memory/settings";

const dir = mkdtempSync(join(tmpdir(), "sova-settings-owners-"));
export const cleanupOwners = () => rmSync(dir, { recursive: true, force: true });
let n = 0;
/** Read a whole document through an owner that reads a file. */
const viaFile =
  <T>(read: (file: string) => T) =>
  (doc: unknown): T => {
    const file = join(dir, `${++n}.json`);
    writeFileSync(file, doc === undefined ? "" : JSON.stringify(doc));
    return read(file);
  };

/** A store's owner: how it reads a whole document, and a whole valid one to set values into. */
export interface StoreOwner {
  read: (doc: unknown) => unknown;
  base: Record<string, unknown>;
}
export const STORE_OWNERS: Partial<Record<StoreId, StoreOwner>> = {
  decisions: {
    read: normalizeDecisionSettings,
    base: { version: 1, jev: { enabled: true }, fallback: null, features: { attention: false, tags: false }, exclusions: [], neverSendTui: false },
  },
  baton: { read: viaFile(readBatonSettings), base: {} },
  memory: { read: normalizeMemorySettings, base: { version: 1, summarizer: { primary: { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" }, fallback: null } } },
};

/** One setting as its owner reads it. */
export interface Owner {
  store: StoreId;
  pick: (read: any) => unknown;
  /** Valid values of a model, list or editor kind, the first not its default. */
  samples?: unknown[];
  /** The owner's reading of one value, for a setting only its owner reads (`ownerParse`). */
  parse?: (raw: unknown) => unknown;
}

/** A worker choice as Decisions reads its fallback (pi-config's parser). */
const choiceOf = (raw: unknown) => {
  if (raw === null) return null;
  const r = parseChoice(raw);
  return "error" in r ? undefined : r;
};

type Dec = ReturnType<typeof normalizeDecisionSettings>;
type Baton = ReturnType<typeof readBatonSettings>;
type Mem = ReturnType<typeof normalizeMemorySettings>;
const mem = (pick: (s: Mem) => unknown, more: Partial<Owner> = {}): Owner => ({ store: "memory", pick, ...more });
const WORKERS = [{ backend: "pi", model: "prov/m", effort: "off" }, { backend: "claude-code", model: "claude-sonnet-4-5", effort: "low" }, { backend: "pi", model: "m", effort: "nope" }];
/** A worker choice as Memory reads its primary: one that doesn't parse leaves the default. */
const workerOf = (raw: unknown) => {
  const r = parseChoice(raw);
  return "error" in r ? undefined : r;
};
const dec = (pick: (s: Dec) => unknown, more: Partial<Owner> = {}): Owner => ({ store: "decisions", pick, ...more });
const baton = (pick: (s: Baton) => unknown, more: Partial<Owner> = {}): Owner => ({ store: "baton", pick, ...more });

/** Every declared setting but a secret, by id (a check fails for one missing here). */
export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "decisions.jev": dec((s) => s.jev.enabled),
  "decisions.fallback": dec((s) => s.fallback, {
    samples: [{ backend: "pi", model: "prov/m", effort: "off" }, { backend: "claude-code", model: "claude-sonnet-4-5", effort: "low" }, { backend: "pi", model: "m", effort: "nope" }],
    parse: choiceOf,
  }),
  "decisions.attention": dec((s) => s.features.attention),
  // What the server acts on (server/reconcile.ts) and what the row shows (src/lib/decision-form.ts) must be one value.
  "decisions.reconcile": dec((s) => {
    const server = s.features.reconcile ?? RECONCILE_DEFAULT;
    if (server !== reconcileOn(s.features)) throw new Error("reconcile: the row and the server disagree");
    return server;
  }),
  "decisions.message-labels": dec((s) => s.features.messageLabels === true),
  "decisions.never-send-tui": dec((s) => s.neverSendTui),
  "decisions.exclusions": dec((s) => s.exclusions, { samples: [["/a", "~/b"], ["~"], ["/a", "x"], ["/a/", "/a", " ~/c "], Array.from({ length: 120 }, (_, i) => `/f${i}`)] }),
  "memory.summarizer": mem((s) => s.summarizer.primary, { samples: WORKERS, parse: workerOf }),
  "memory.fallback": mem((s) => s.summarizer.fallback, { samples: WORKERS, parse: choiceOf }),
  "memory.size-uniichat": mem((s) => s.sizes?.uniichat),
  "memory.size-zoomable": mem((s) => s.sizes?.zoomable),
  "memory.new-chats-type": mem((s) => s.default?.type ?? "uniichat"),
  "organizations.messages-max": baton((s) => s.messagesMax),
  "organizations.photos": baton((s) => s.photos.enabled),
  "organizations.photos-per-message": baton((s) => s.photos.perMessage),
  "organizations.photo-mb": baton((s) => s.photos.maxBytes),
  "organizations.photos-per-conversation": baton((s) => s.photos.perConversation),
  "organizations.file-mb": baton((s) => s.files.maxBytes),
  "organizations.assistant-model": baton((s) => s.assistant, { samples: [{ model: "prov/m" }, { model: "prov/m", thinking: "high" }] }),
};

/** A valid value of a setting that isn't its default: the other switch state, the rule's far edge, another choice, its first sample. */
export function otherValue(d: Setting, o: Owner): unknown {
  const scale = d.scale ?? 1;
  switch (d.kind) {
    case "switch":
      return !d.default;
    case "number": {
      const r = d.rule?.kind === "whole" ? d.rule : null;
      if (!r) throw new Error(`${d.id}: a number with no whole rule`);
      return (d.default === r.max * scale ? r.min : r.max) * scale;
    }
    case "choice":
      return d.choices!.find((c) => c !== d.default);
    case "text":
      return d.default === "x" ? "y" : "x";
    default:
      if (!o.samples?.length) throw new Error(`${d.id}: a ${d.kind} needs a sample`);
      return o.samples[0];
  }
}

/** A copy of a document with one dotted key set. */
export const setAt = (doc: Record<string, unknown>, key: string, v: unknown): Record<string, unknown> => {
  const out = structuredClone(doc);
  const parts = key.split(".");
  let at: Record<string, unknown> = out;
  for (const p of parts.slice(0, -1)) at = (at[p] = typeof at[p] === "object" && at[p] !== null ? (at[p] as Record<string, unknown>) : {}) as Record<string, unknown>;
  at[parts[parts.length - 1]!] = v;
  return out;
};
/** A copy of a document without one dotted key. */
export const without = (doc: Record<string, unknown>, key: string): Record<string, unknown> => {
  const out = structuredClone(doc);
  const parts = key.split(".");
  const parent = parts.length === 1 ? out : (valueAt(out, parts.slice(0, -1).join(".")) as Record<string, unknown> | undefined);
  if (parent) delete parent[parts[parts.length - 1]!];
  return out;
};
