import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readTeamBriefing, writeTeamBriefing } from "../pi-config/extensions/subagents/briefing.ts";
import { seedReviewer } from "../pi-config/extensions/subagents/subagent-profiles.ts";
import { alignWorkerCardOn, writeAlignWorkerCard } from "../pi-config/extensions/mode/align-worker-card.ts";
import { parseNice } from "../pi-config/extensions/subagents/priority.ts";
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
const FILE = (): string => join(stateRoot(), "settings.json");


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
const experimentalNow = (antigravity: boolean): ExperimentalSettings => ({ antigravity, [ALIGN_WORKER_CARD_KEY]: alignWorkerCardOn(agentRoot()) });

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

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

/** Each setting this file keeps: its value in force, what is stored and why (the kit's read point shape). */
export type WebInForce = InForceOf<"alignment.review" | "experimental.antigravity" | "general.chat-homes" | "general.worker-priority">;

/** The worker priority's override: SOVA_WORKER_NICE in the environment when it holds a niceness (0..19), the stored value kept. */
const workerNiceOverride = (env: NodeJS.ProcessEnv): { value: number; from: string } | undefined => {
  const nice = parseNice(env.SOVA_WORKER_NICE);
  return nice === undefined ? undefined : { value: nice, from: "SOVA_WORKER_NICE" };
};

/**
 * The document the worker priority declaration reads: its saved `workerNice` is read from an object document whatever
 * the file's version (a version-less file the Create chat's card wrote before version 1, or another version), as
 * readWorkerNice always read it. The shared rule requires version 1 for the store, so hand it a version-1 document
 * holding only that key; every other setting still sees the file's own document and version.
 */
const workerDoc = (doc: unknown): unknown => {
  if (!isObject(doc)) return undefined;
  return { version: 1, ...(Object.hasOwn(doc, "workerNice") ? { workerNice: doc.workerNice } : {}) };
};

/** The settings in force over one document of this file (pure): the shared in-force rule over each declaration. */
const webIn = (doc: unknown, env: NodeJS.ProcessEnv = process.env): WebInForce => ({
  "alignment.review": reviewIn(doc),
  "experimental.antigravity": inForce(EXPERIMENTAL["experimental.antigravity"], { doc }),
  "general.chat-homes": inForce(GENERAL["general.chat-homes"], { doc }),
  "general.worker-priority": inForce(GENERAL["general.worker-priority"], { doc: workerDoc(doc), ...(workerNiceOverride(env) ? { override: workerNiceOverride(env) } : {}) }),
});

/** This file's document as stored (parsed JSON), or undefined when it is missing or corrupt: nothing stored. */
function webDoc(): unknown {
  try {
    return JSON.parse(readFileSync(FILE(), "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * This file's one read point (rule R3): each of its settings' value in force, what is stored and why, by the shared
 * in-force rule over the declarations (a document of another version holds nothing), read afresh at every call. The
 * screen's GET (readWebSettings), Adversarial review at a chat's first start, the Antigravity and Chat homes switches
 * wherever they act, all read through it; nothing else opens the file.
 */
export function webInForce(env: NodeJS.ProcessEnv = process.env): WebInForce {
  return webIn(webDoc(), env);
}

/**
 * The settings as the screen reads them (GET /api/settings): this file's values in force, and the two switches kept in
 * files of their own (team briefing, the plan hand-off) through their read points. Never throws: a broken file reads
 * as the defaults, because it must not stop the server from serving.
 */
export function readWebSettings(): WebSettings {
  const now = webInForce();
  return {
    experimental: experimentalNow(now["experimental.antigravity"].value),
    alignment: { review: now["alignment.review"].value },
    storage: { chatHomes: now["general.chat-homes"].value },
    teamBriefing: storedTeamBriefing(),
  };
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
    const data: unknown = JSON.parse(readFileSync(FILE(), "utf8"));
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
  mkdirSync(dirname(FILE()), { recursive: true });
  const tmp = `${FILE()}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(next, null, "\t")}\n`);
  renameSync(tmp, FILE());
  if (typeof alignWorkerCard === "boolean") {
    const refusal = writeAlignWorkerCard(agentRoot(), alignWorkerCard);
    if (refusal) return { error: `${refusal.error} The rest of this save was written.`, partial: true };
  }
  const written = webIn(next);
  return {
    experimental: experimentalNow(written["experimental.antigravity"].value),
    alignment: { review: alignment.review },
    storage: { chatHomes: written["general.chat-homes"].value },
    teamBriefing: briefing ? { on: briefing.on, mode: briefing.mode, file: briefing.file } : storedTeamBriefing(),
  };
}

/**
 * Settings → Alignment's Adversarial review, its one read point (rule R3): the value in force, what is stored and why,
 * read afresh from the file at every call. A chat's first start (chat-manager.ts) and the settings card read it here;
 * the screen's GET (readWebSettings) reads the same rule over the same file.
 */
export function reviewInForce(): WebInForce["alignment.review"] {
  return webInForce()["alignment.review"];
}

/**
 * Worker priority (general.worker-priority, saved by the Create chat's workers.priority card): re-reads the file, keeps
 * every other key and the document's shape (a version-less file stays version-less and no other key starts to count;
 * an existing version stays as it was) and writes `workerNice`, atomic via tmp + rename. The read point answers it
 * (with SOVA_WORKER_NICE's override), reading its saved value whatever the file's version; process-priority.ts and the
 * subagents extension read it there.
 */
export function writeWorkerNice(value: number): void {
  let stored: Record<string, unknown> = {};
  try {
    const data: unknown = JSON.parse(readFileSync(FILE(), "utf8"));
    if (isObject(data)) stored = data;
  } catch {
    stored = {};
  }
  const next = { ...stored, workerNice: value };
  mkdirSync(dirname(FILE()), { recursive: true });
  const tmp = `${FILE()}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(next, null, "\t")}\n`);
  renameSync(tmp, FILE());
}

/** Settings → Experimental's Antigravity (Google) switch as saved now (off unless stored true): read wherever an
    Antigravity model would be listed or agy started, so turning it off takes effect at once. */
export const antigravityOn = (): boolean => webInForce()["experimental.antigravity"].value;

/** Settings → General's Chat homes switch as saved now (ON unless stored false): read where a chat is born. */
export const chatHomesOn = (): boolean => webInForce()["general.chat-homes"].value;
/** Settings → General's automatic compression switch as saved now (ON unless stored false). */
