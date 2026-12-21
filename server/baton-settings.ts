import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { FILE_MB, MB, PHOTO_DEFAULTS, assistantPickOf, type BatonFileSettings, type BatonPhotoSettings, type BatonSettings } from "../shared/baton";
import { BATON_RULES } from "../shared/baton-limits";
import { problemOf } from "../shared/form-rules";
import type { ModelPick } from "../shared/powers";
import { THINKING_LEVELS, type ThinkingLevel } from "../shared/profiles";
import { inForce } from "../shared/settings/in-force";
import { ORGANIZATIONS } from "../shared/settings/organizations";
import type { InForceOf } from "../shared/settings-kit/read-point";
import { stateRoot } from "./state-root";

/**
 * The host's defaults for baton sessions (§app.baton/goal-and-loadout), set in Settings → Hand-off
 * defaults: the message limit for new sessions, photos in gathering chats
 * (§app.baton/images), which every session on this host follows from its next message, and the
 * Project Assistant's default model (`assistant`, §app.project-assistant/models). Host
 * state, like the links (never the workspace repo): a restored org keeps each session's own limit
 * in its baton statechart. Same file rules as web-settings.ts: tolerant read, re-read + merge on write,
 * atomic tmp + rename.
 *
 * This module is the store's one read point: batonInForce answers each setting's value in force, what is stored and
 * why, read afresh from the file at every call. The row's GET (readBatonSettings, through project-assistant-routes.ts),
 * a new session's limit (baton.ts), a link's photos and files (baton-images.ts, baton-files.ts), a run's loadout
 * (baton-loadout.ts, project-assistant-loadout.ts), the strip (org-routes.ts) and the Project Assistant's photos and
 * default model (project-assistant.ts, project-assistant-store.ts) all read through it; nothing else opens the file.
 */
const file = () => join(stateRoot(), "baton-settings.json");
/** The file itself, for a check that it is no link out of Sova's folders (server/sova-settings.ts): never to read it. */
export const batonSettingsFile = file;

type Box = keyof typeof BATON_RULES;
/** Why a stored or sent value fails its box's rule (the form's words), or null; sizes are bytes, a whole number of MB. */
const why = (box: Box, v: unknown): string | null =>
  problemOf(BATON_RULES[box], typeof v !== "number" ? null : box === "mb" || box === "fileMb" ? (v % MB === 0 ? v / MB : null) : v);
const ok = (box: Box, v: unknown): v is number => why(box, v) === null;
export const FILE_DEFAULTS: BatonFileSettings = { maxBytes: FILE_MB.default * MB };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export { assistantPickOf };

/** A PUT's `assistant`: absent keeps what is stored, null clears it, a bad pick is an error. */
function assistantOf(v: unknown): ModelPick | null | { error: string } | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  const p = assistantPickOf(v);
  if (!p) return { error: "assistant.model is written as provider/model" };
  if (isRecord(v) && v.thinking !== undefined && v.thinking !== null && p.thinking === undefined) return { error: `assistant.thinking must be one of ${THINKING_LEVELS.join(", ")}` };
  return p;
}

/** The stored file settings (§app.baton/files): a bad value reads as its default. */
function readFiles(raw: unknown): BatonFileSettings {
  const f = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return { maxBytes: ok("fileMb", f.maxBytes) ? f.maxBytes : FILE_DEFAULTS.maxBytes };
}

/** A PUT's `files`, or an error; absent keeps what is stored. */
function filesOf(v: unknown): BatonFileSettings | { error: string } | undefined {
  if (v === undefined) return undefined;
  const f = typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  const e = why("fileMb", f?.maxBytes);
  if (!f || e) return { error: e ?? "files must be an object" };
  return { maxBytes: f.maxBytes as number };
}

/** The stored photo settings, each field on its own: a bad one reads as its default. */
function readPhotos(raw: unknown): BatonPhotoSettings {
  const p = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    enabled: typeof p.enabled === "boolean" ? p.enabled : PHOTO_DEFAULTS.enabled,
    perMessage: ok("perMessage", p.perMessage) ? p.perMessage : PHOTO_DEFAULTS.perMessage,
    maxBytes: ok("mb", p.maxBytes) ? p.maxBytes : PHOTO_DEFAULTS.maxBytes,
    perConversation: ok("perConversation", p.perConversation) ? p.perConversation : PHOTO_DEFAULTS.perConversation,
  };
}

/** Each setting of the hand-off defaults' file: its value in force, what is stored and why (the kit's read point shape). */
export type BatonInForce = InForceOf<
  | "organizations.messages-max"
  | "organizations.photos"
  | "organizations.photos-per-message"
  | "organizations.photo-mb"
  | "organizations.photos-per-conversation"
  | "organizations.file-mb"
  | "organizations.assistant-model"
>;

/** The file's document as stored (parsed JSON), or undefined when there is none or it isn't JSON. */
function batonDoc(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * The one read point of Settings → Hand-off defaults' file: for each of its settings the value in force, by the shared
 * in-force rule (shared/settings/in-force.ts) over the declaration, each field on its own: a missing, corrupt or
 * out-of-bounds value is its default (sizes kept in bytes, a whole number of MB within its rule). Read afresh at every
 * call: no cache.
 */
export function batonInForce(path = file()): BatonInForce {
  const doc = batonDoc(path);
  const O = ORGANIZATIONS;
  return {
    "organizations.messages-max": inForce(O["organizations.messages-max"], { doc }),
    "organizations.photos": inForce(O["organizations.photos"], { doc }),
    "organizations.photos-per-message": inForce(O["organizations.photos-per-message"], { doc }),
    "organizations.photo-mb": inForce(O["organizations.photo-mb"], { doc }),
    "organizations.photos-per-conversation": inForce(O["organizations.photos-per-conversation"], { doc }),
    "organizations.file-mb": inForce(O["organizations.file-mb"], { doc }),
    "organizations.assistant-model": inForce(O["organizations.assistant-model"], { doc }),
  };
}

/** The values in force, in the file's shape: what a session, a link, a loadout and the row's GET use. */
export const batonValues = (b: BatonInForce): BatonSettings => ({
  messagesMax: b["organizations.messages-max"].value,
  photos: {
    enabled: b["organizations.photos"].value,
    perMessage: b["organizations.photos-per-message"].value,
    maxBytes: b["organizations.photo-mb"].value,
    perConversation: b["organizations.photos-per-conversation"].value,
  },
  files: { maxBytes: b["organizations.file-mb"].value },
  assistant: b["organizations.assistant-model"].value,
});

/** Settings → Hand-off defaults' read (GET /api/baton/settings): the values in force, through batonInForce. */
export const readBatonSettings = (path = file()): BatonSettings => batonValues(batonInForce(path));

/** Whether the first default already adopted the organizations' matching picks (it happens once per host). */
export function assistantPicksAdopted(path = file()): boolean {
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    return typeof raw?.assistantAdoptedAt === "string";
  } catch {
    return false;
  }
}

/** Marks the one-time adoption done (re-read + merge, atomic). */
export function markAssistantPicksAdopted(now = Date.now(), path = file()): void {
  let stored: Record<string, unknown> = {};
  try {
    const raw = JSON.parse(readFileSync(path, "utf8"));
    if (isRecord(raw)) stored = raw;
  } catch {
    stored = {};
  }
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ ...stored, assistantAdoptedAt: new Date(now).toISOString() }, null, 2)}\n`);
  renameSync(tmp, path);
}

/** A PUT's `photos`, or an error; absent keeps what is stored. */
function photosOf(v: unknown): BatonPhotoSettings | { error: string } | undefined {
  if (v === undefined) return undefined;
  const p = typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  if (!p || typeof p.enabled !== "boolean") return { error: "photos.enabled must be true or false" };
  const e = why("perMessage", p.perMessage) ?? why("mb", p.maxBytes) ?? why("perConversation", p.perConversation);
  if (e) return { error: e };
  return { enabled: p.enabled, perMessage: p.perMessage as number, maxBytes: p.maxBytes as number, perConversation: p.perConversation as number };
}

/** Validate and persist; `{ error }` for a bad body. Keys this version doesn't know survive. */
export function writeBatonSettings(body: unknown, path = file()): BatonSettings | { error: string } {
  const b = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const e = why("messagesMax", b.messagesMax);
  if (e) return { error: e };
  const v = b.messagesMax as number;
  const photos = photosOf(b.photos);
  if (photos && "error" in photos) return photos;
  const files = filesOf(b.files);
  if (files && "error" in files) return files;
  // The Project Assistant's default is never set here: it has its own route, which needs mesh `admin`
  // (PUT /api/settings/project-assistant, writeAssistantDefault); this one takes `sessions`.
  if (b.assistant !== undefined) return { error: "assistant is set through PUT /api/settings/project-assistant" };
  let stored: Record<string, unknown> = {};
  try {
    const raw = JSON.parse(readFileSync(path, "utf8"));
    if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) stored = raw;
  } catch {
    stored = {};
  }
  const nextPhotos = photos ?? readPhotos(stored.photos);
  const nextFiles = files ?? readFiles(stored.files);
  const nextAssistant = assistantPickOf(stored.assistant);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ ...stored, version: 1, messagesMax: v, photos: nextPhotos, files: nextFiles }, null, 2)}\n`);
  renameSync(tmp, path);
  return { messagesMax: v, photos: nextPhotos, files: nextFiles, assistant: nextAssistant };
}

/** Set or clear the Project Assistant's default (PUT /api/settings/project-assistant {assistant}); `{ error }`
    for a bad pick. Every other key is kept (re-read + merge, atomic). */
export function writeAssistantDefault(body: unknown, path = file()): { assistant: ModelPick | null } | { error: string } {
  const b = isRecord(body) ? body : {};
  if (!("assistant" in b)) return { error: "Expected { assistant: {model, thinking?} | null }" };
  const assistant = assistantOf(b.assistant);
  if (assistant && "error" in assistant) return assistant;
  let stored: Record<string, unknown> = {};
  try {
    const raw = JSON.parse(readFileSync(path, "utf8"));
    if (isRecord(raw)) stored = raw;
  } catch {
    stored = {};
  }
  const { assistant: _old, ...rest } = stored;
  const next = assistant ?? null;
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ ...rest, version: 1, ...(next ? { assistant: next } : {}) }, null, 2)}\n`);
  renameSync(tmp, path);
  return { assistant: next };
}
