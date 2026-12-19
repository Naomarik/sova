import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readTeamBriefing, writeTeamBriefing } from "../pi-config/extensions/subagents/briefing.ts";
import { seedReviewer } from "../pi-config/extensions/subagents/subagent-profiles.ts";
import { alignWorkerCardOn, writeAlignWorkerCard } from "../pi-config/extensions/mode/align-worker-card.ts";
import { agentRoot, stateRoot } from "./state-root";
import { ALIGNMENT } from "../shared/settings/alignment";
import { EXPERIMENTAL } from "../shared/settings/experimental";
import { GENERAL } from "../shared/settings/general";
import { inForce, type InForce } from "../shared/settings/in-force";
import type { InForceOf } from "../shared/settings-kit/read-point";
import type { BriefingMode, ExperimentalSettings, StorageWebSettings, TeamBriefingInfo, WebSettings } from "../shared/protocol";

/**
 * Sova's own settings — the ones that belong to the webapp rather than to pi or to an
 * extension's shared file. Today that is Settings → Alignment's Adversarial review switch
 * (`alignment.review`, §chat.alignment-review/flag) and Settings → Experimental's switches: Antigravity (Google),
 * `experimental.antigravity`, off unless stored `true`, and Hand a chat's plan to its workers (off unless its own
 * file says on, §chat.alignment/worker-handoff). Settings → Experimental's Team briefing switch and mode
 * (§app/team-briefing) travel on this same wire but are stored in their own file (`team-briefing.json`, at the
 * agent dir root), because the subagents extension reads them; this module reads that file for the screen and
 * writes it through its writer.
 * Adversarial review used to be Experimental's `adversarialReview`: a file
 * that has no `alignment.review` reads that value instead, and the first write stores it as
 * `alignment.review` (the old key is left as it was, never read again). The Claude Code provider used
 * to be an Experimental switch too; it is always on now, and an old file's
 * `experimental.claudeCodeProvider` is ignored, never written. So is "Sova runs chat modes" (`sovaModes`):
 * Sova always runs chat modes, and an old file's `experimental.sovaModes`, `false` included, is ignored. Slim
 * tools (`experimental.slimTools`) was the last Experimental setting: every main chat Sova hosts gets the slim
 * tools now, so a stored value is ignored, and an older page's request carrying it is answered as any other (the
 * key is neither checked nor written). Unlike server/settings.ts, whose file shape is a contract with the subagents extension, nothing outside Sova reads this one.
 *
 * It lives under the agent dir, so PI_CODING_AGENT_DIR (the hermetic .agent) isolates it the
 * same way it isolates sessions and web-sessions.json.
 */
const FILE = join(stateRoot(), "settings.json");


/**
 * The Experimental switches stored here, each a boolean, off unless stored `true`: Antigravity (Google). A new switch is
 * one key here and in ExperimentalSettings (shared/protocol.ts); reading, validating and the merge-write all follow this
 * list. Any other key in this file or in a request is ignored. Team briefing is deliberately not one: its on/off and its
 * mode are one file of their own at the agent dir root (`team-briefing.json`, pi-config/extensions/subagents/briefing.ts),
 * which the subagents extension reads at use and this file only points at (below, §app/team-briefing).
 */
type ExperimentalFlag = keyof ExperimentalSettings;
const EXPERIMENTAL_FLAGS: readonly ExperimentalFlag[] = ["antigravity"];

/**
 * The switch stored in a file of its own rather than in this one (§chat.alignment/worker-handoff): its value is
 * `<agent dir>/align-worker-card.json`, where Sova's mode engine reads it at every worker start, so GET carries it
 * as a normal Experimental setting and PUT writes that file (pi-config/extensions/mode/align-worker-card.ts).
 */
const ALIGN_WORKER_CARD_KEY = "alignWorkerCard" as const;

/** Every Experimental switch as the page reads them: this file's, then the one stored in its own file. */
const experimentalNow = (stored: Record<string, unknown>): ExperimentalSettings => ({ ...knownSwitches(stored), [ALIGN_WORKER_CARD_KEY]: alignWorkerCardOn(agentRoot()) });

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** The known switches out of a stored `experimental` object: `true` is on, anything else off. */
function knownSwitches(experimental: Record<string, unknown>): ExperimentalSettings {
  const out: Record<string, boolean> = {};
  for (const key of EXPERIMENTAL_FLAGS) out[key] = experimental[key] === true;
  return out as unknown as ExperimentalSettings;
}

/**
 * Settings → Experimental's Team briefing switch and mode as the extension stores them (§app/team-briefing): its own file
 * at the agent dir root, read here for the screen, never mirrored into this one. A missing or foreign-shaped file reads as
 * off, all at once; one that exists and can't be read says why, and a save is refused with it.
 */
function storedTeamBriefing(agentDir: string = agentRoot()): TeamBriefingInfo {
  const read = readTeamBriefing(agentDir);
  return { on: read.value.on, mode: read.value.mode, file: read.file, ...(read.state === "malformed" ? { error: (read.errors ?? []).join("; ") } : {}) };
}

/**
 * Adversarial review in a document of this file, by the shared in-force rule over its declaration
 * (shared/settings/alignment.ts): `alignment.review` when it is a boolean, else (a file an older build wrote)
 * Experimental's `adversarialReview`, else off.
 */
const reviewIn = (doc: unknown): InForce<boolean> => inForce(ALIGNMENT["alignment.review"], { doc });

/**
 * Settings → General's storage switch (§app.chat-homes/new-chats): ON unless stored `false`. `chatHomes` off makes new
 * chats as before homes; chats that have a home stay listed either way. An `autoCompress` an older Sova stored is
 * ignored: every archived chat is compressed at Archive (§app.session-list/archive-compression).
 */
const STORAGE_KEYS: readonly (keyof StorageWebSettings)[] = ["chatHomes"];
function storedStorage(data: Record<string, unknown>): StorageWebSettings {
  const storage = isObject(data.storage) ? data.storage : {};
  return { chatHomes: storage.chatHomes !== false };
}

/** The defaults (every experimental switch off, storage on): what a missing, unreadable or foreign-shaped file reads as. */
const defaults = (): WebSettings => ({ experimental: experimentalNow({}), alignment: { review: false }, storage: storedStorage({}), teamBriefing: storedTeamBriefing() });

/**
 * Read the stored settings, tolerantly: anything unexpected reads as the defaults rather than
 * throwing, because a broken settings file must not stop the server from serving.
 */
export function readWebSettings(): WebSettings {
  try {
    const data = JSON.parse(readFileSync(FILE, "utf8")) as unknown;
    if (!isObject(data) || data.version !== 1) return defaults();
    return { experimental: experimentalNow(isObject(data.experimental) ? data.experimental : {}), alignment: { review: reviewIn(data).value }, storage: storedStorage(data), teamBriefing: storedTeamBriefing() };
  } catch {
    return defaults(); // missing or corrupt: the defaults
  }
}

/**
 * Validate and persist. The body is `{ experimental?: {...}, alignment?: { review? }, storage?: {...}, teamBriefing?: {on, mode} }`:
 * each part, when present, must be an object, a known switch a boolean and the mode one of its two words; an
 * unknown key (an old `claudeCodeProvider` or `adversarialReview`, a newer build's switch) is ignored, and `{}`
 * writes nothing new. Writes are re-read + merge (like web-sessions.ts): the file on disk is the source of
 * truth, and only the known keys this request carries are replaced, so a setting another server instance added
 * survives. Atomic via tmp + rename.
 *
 * Two parts are not this file. `experimental.alignWorkerCard` lives in `<agent dir>/align-worker-card.json`
 * (pi-config/extensions/mode/align-worker-card.ts) and is written after this file: a file that refuses it (the
 * user's, malformed) leaves this save's other switches written, and the answer says so with `partial`. Its
 * refusal never costs the other Experimental switch its save. `teamBriefing` goes to the extension's own file at
 * the agent dir root, whole, through its writer (§app/team-briefing/switch) before this file — a refusal there is
 * this PUT's refusal, and this file is left as it was.
 */
export function writeWebSettings(raw: unknown): WebSettings | { error: string; partial?: true } {
  const bad = { error: "Expected { experimental?: { <switch>: boolean }, alignment?: { review?: boolean }, storage?: { chatHomes?: boolean }, teamBriefing?: { on?: boolean, mode?: \"all\" | \"one\" } }" };
  if (!isObject(raw)) return bad;
  if (raw.experimental !== undefined && !isObject(raw.experimental)) return bad;
  if (raw.alignment !== undefined && !isObject(raw.alignment)) return bad;
  if (raw.storage !== undefined && !isObject(raw.storage)) return bad;
  if (raw.teamBriefing !== undefined && !isObject(raw.teamBriefing)) return bad;
  const requestedStorage = isObject(raw.storage) ? raw.storage : {};
  const storageChanges: Record<string, boolean> = {};
  for (const key of STORAGE_KEYS) {
    if (!(key in requestedStorage)) continue;
    const value = requestedStorage[key];
    if (typeof value !== "boolean") return { error: `Expected storage.${key} to be a boolean` };
    storageChanges[key] = value;
  }
  const requested = isObject(raw.experimental) ? raw.experimental : {};
  const changes: Record<string, unknown> = {};
  for (const key of EXPERIMENTAL_FLAGS) {
    if (!(key in requested)) continue;
    const value = requested[key];
    if (typeof value !== "boolean") return { error: `Expected experimental.${key} to be a boolean` };
    changes[key] = value;
  }
  // Hand a chat's plan to its workers lives in its own file. Its value is validated here, with every other key,
  // before anything is written; the file itself is written last, so a file it refuses cannot cost this save's
  // other switches theirs.
  const alignWorkerCard = requested[ALIGN_WORKER_CARD_KEY];
  if (alignWorkerCard !== undefined && typeof alignWorkerCard !== "boolean") return { error: "Expected experimental.alignWorkerCard to be a boolean" };
  const requestedBriefing = isObject(raw.teamBriefing) ? raw.teamBriefing : null;
  let briefing: { on: boolean; mode: BriefingMode; file: string } | null = null;
  if (requestedBriefing) {
    const now = storedTeamBriefing();
    if (now.error) return { error: `The team briefing setting can't be saved: ${now.error}` };
    if (requestedBriefing.on !== undefined && typeof requestedBriefing.on !== "boolean") return { error: "Expected teamBriefing.on to be a boolean" };
    if (requestedBriefing.mode !== undefined && requestedBriefing.mode !== "all" && requestedBriefing.mode !== "one") return { error: 'Expected teamBriefing.mode to be "all" or "one"' };
    briefing = { on: requestedBriefing.on ?? now.on, mode: (requestedBriefing.mode as BriefingMode | undefined) ?? now.mode, file: now.file };
  }
  const requestedAlignment = isObject(raw.alignment) ? raw.alignment : {};
  if (requestedAlignment.review !== undefined && typeof requestedAlignment.review !== "boolean") return { error: "Expected alignment.review to be a boolean" };
  const review = requestedAlignment.review as boolean | undefined;

  // Re-read so keys we do not know about, or that another writer just added, are not dropped.
  let stored: Record<string, unknown> = {};
  try {
    const data: unknown = JSON.parse(readFileSync(FILE, "utf8"));
    if (isObject(data)) stored = data;
  } catch {
    stored = {}; // missing or corrupt: start from nothing rather than refusing the write
  }
  const storedExperimental = isObject(stored.experimental) ? stored.experimental : {};
  const experimental = { ...storedExperimental, ...changes };
  // The migration, once: the first write stores the review value as alignment.review (the old
  // Experimental key's, when this file has none), so the old key is never consulted again.
  const storedAlignment = isObject(stored.alignment) ? stored.alignment : {};
  // The review as stored whatever the file's version, as before the read point (a version-less file still carries it).
  const alignment = { ...storedAlignment, review: review ?? reviewIn({ ...stored, version: 1 }).value };
  // The first save that turns adversarial review on gives every subagent profile without a
  // reviewer the default one (§chat.alignment-review/route). `seeded` remembers it ran, so an
  // off-and-on again seeds nothing; a library that can't be read leaves it unmarked, to retry.
  const seeded: Record<string, unknown> = isObject(stored.seeded) ? { ...stored.seeded } : {};
  if (review === true && seeded.adversarialReview !== true) {
    try {
      if (seedReviewer(agentRoot()).ok) seeded.adversarialReview = true;
    } catch (error) {
      console.warn("[settings] seeding the default reviewer failed:", error instanceof Error ? error.message : error);
    }
  }
  const storage = { ...(isObject(stored.storage) ? stored.storage : {}), ...storageChanges };
  // Team briefing first: its file refuses a save over one it cannot read, and then nothing of this request is written.
  if (briefing) {
    const refused = writeTeamBriefing(agentRoot(), { on: briefing.on, mode: briefing.mode });
    if (refused) return { error: `The team briefing setting can't be saved: ${refused.error}` };
  }
  const next = { ...stored, version: 1, experimental, alignment, storage, ...(Object.keys(seeded).length > 0 ? { seeded } : {}) };
  mkdirSync(dirname(FILE), { recursive: true });
  const tmp = `${FILE}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(next, null, "\t")}\n`);
  renameSync(tmp, FILE);
  if (typeof alignWorkerCard === "boolean") {
    const refusal = writeAlignWorkerCard(agentRoot(), alignWorkerCard);
    if (refusal) return { error: `${refusal.error} The rest of this save was written.`, partial: true };
  }
  return { experimental: experimentalNow(experimental), alignment: { review: alignment.review }, storage: storedStorage({ storage }), teamBriefing: briefing ? { on: briefing.on, mode: briefing.mode, file: briefing.file } : storedTeamBriefing() };
}

export type WebInForce = InForceOf<"alignment.review" | "experimental.antigravity" | "general.chat-homes">;

/**
 * Sova's own settings file (settings.json), its one read point (rule R3): each of the web store's settings' value in
 * force, what is stored and why, by the shared in-force rule over the declaration and read afresh from the file at
 * every call. A document of another version, or none, is the defaults. Every consumer reads its value here; the
 * screen's GET (readWebSettings) reads the same rule over the same file.
 */
export function webInForce(file: string = FILE): WebInForce {
  let doc: unknown;
  try {
    doc = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    doc = undefined; // missing or corrupt: nothing stored
  }
  return {
    "alignment.review": reviewIn(doc),
    "experimental.antigravity": inForce(EXPERIMENTAL["experimental.antigravity"], { doc }),
    "general.chat-homes": inForce(GENERAL["general.chat-homes"], { doc }),
  };
}

/** Settings → Alignment's Adversarial review, its value from the web store's read point (a chat's first start reads it). */
export const reviewInForce = (): InForceOf<"alignment.review">["alignment.review"] => webInForce()["alignment.review"];

/** Settings → Experimental's Antigravity (Google) switch, from the web store's read point. */
export const antigravityOn = (): boolean => webInForce()["experimental.antigravity"].value;

/** Settings → General's Chat homes switch, from the web store's read point. */
export const chatHomesOn = (): boolean => webInForce()["general.chat-homes"].value;
/** Settings → General's automatic compression switch as saved now (ON unless stored false). */
