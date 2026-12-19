/**
 * Settings → Hand-off defaults, proven (shared/settings/organizations.ts). Saved the way the screen saves:
 * the whole hand-off draft through PUT /api/baton/settings, the Project Assistant's default through its
 * own PUT /api/settings/project-assistant. The places:
 * - gathering-sessions: a new hand-off session's message limit (server/baton.ts createBaton, read back
 *   with batonById), and what a writing link may send now: photos (server/baton-images.ts photosFor) and
 *   files (server/baton-files.ts filesFor); what a gathering run is told about photos (server/baton-loadout.ts
 *   runStart) and the session strip's no-photos line (server/org-routes.ts GET /api/baton);
 * - project-assistant: the model an organization that picks none runs on
 *   (server/project-assistant-store.ts effectiveAssistantModel).
 * Product modules are imported when a place first acts, after the test file set the scratch agent dir.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { scratchRoot } from "../../test-scratch";
import type { HEntry } from "../../../shared/harness";
import type { SettingBinding, ProofEnv } from "../engine.test.helper";
import { json, PROOF_PI_MODEL, PROOF_PI_OTHER } from "../harness.test.helper";

type Draft = { messagesMax: number; photos: Record<string, unknown>; files: Record<string, unknown> };

/** Save one field of the hand-off draft as Save Changes does: the draft as loaded, that field changed. */
async function saveDraft(env: ProofEnv, change: (d: Draft) => void): Promise<Response> {
  const now = (await (await env.request("/api/baton/settings")).json()) as Draft & { assistant?: unknown };
  const d: Draft = { messagesMax: now.messagesMax, photos: { ...now.photos }, files: { ...now.files } };
  change(d);
  return env.request("/api/baton/settings", json("PUT", d));
}

/** One organization with one project and one person, made once. */
let world: Promise<{ orgId: string; projectId: string; personId: string; dir: string }> | undefined;
export function theWorld(env: ProofEnv) {
  world ??= (async () => {
    const orgs = await import("../../orgs");
    // Outside the agent dir: Sova's own state is never a project's folder.
    const root = scratchRoot("sova-proof-org-");
    const org = await orgs.createOrg({ name: "Proof", dir: join(root, "ws") });
    mkdirSync(join(root, "proj"), { recursive: true });
    const project = await orgs.addProject(org.id, { name: "Proof", root: join(root, "proj") });
    const person = await orgs.addPerson(org.id, { name: "Pat Proof", role: "Data" });
    return { orgId: org.id, projectId: project.id, personId: person.id, dir: "" };
  })();
  return world;
}

/** A new hand-off session, as Start Hand-off makes one, with no limit of its own (nor a model). */
export async function gatheringSession(env: ProofEnv, abilities?: Record<string, boolean>) {
  const w = await theWorld(env);
  const baton = await import("../../baton");
  const c = await baton.createBaton({ orgId: w.orgId, projectId: w.projectId, to: w.personId, publicTitle: "Proof", goal: "Prove the setting", ...(abilities ? { abilities } : {}) });
  const hit = baton.batonById(c.sessionId);
  if (!hit) throw new Error("the new session isn't listed");
  return hit;
}

/** A branch whose model sees images, so only the setting decides whether photos may be sent. */
const seeingBranch = (): HEntry[] => [{ kind: "setting", what: "model", provider: "anthropic", modelId: "claude-opus-5-5" } as unknown as HEntry];

type Hit = Awaited<ReturnType<typeof gatheringSession>>;
async function photosOf(hit: Hit) {
  const { photosFor } = await import("../../baton-images");
  return photosFor(hit.row, hit.dir, undefined, seeingBranch());
}
/** One session made once, asked again at every fire: photos and files follow from a session's next message or upload. */
const standing = new Map<string, Promise<Hit>>();
const session = (env: ProofEnv, kind: "plain" | "files") => {
  let s = standing.get(kind);
  if (!s) standing.set(kind, (s = gatheringSession(env, kind === "files" ? { files: true } : undefined)));
  return s;
};
const photosNow = async (env: ProofEnv) => photosOf(await session(env, "plain"));

/** The session's own file, as its chat and the strip's route name it. */
const pathOf = async (hit: Hit) => (await import("../../baton")).sessionPathOf(hit.dir, hit.row);
/**
 * A gathering run starts (server/baton-loadout.ts runStart, its model seeing images, as the chat says at each run): does
 * its prompt tell the model people can attach photos (PHOTOS_ON), or that they can't (PHOTOS_OFF)?
 */
async function runOffersPhotos(hit: Hit): Promise<boolean> {
  const { PHOTOS_ON, PHOTOS_OFF } = await import("../../baton-loadout");
  const { specialHostOf } = await import("../../chat-handle");
  const host = specialHostOf("baton") as unknown as { runStart(p: string, ctx: { branch(): unknown[] }, o: { images: boolean }): Promise<{ prompt: { customPrompt?: string } }> };
  const told = (await host.runStart(await pathOf(hit), { branch: () => [] }, { images: true })).prompt.customPrompt ?? "";
  if (told.includes(PHOTOS_ON) === told.includes(PHOTOS_OFF)) throw new Error("the run's prompt says neither photo line, or both");
  return told.includes(PHOTOS_ON);
}
/**
 * The session's strip (GET /api/baton?path=…, server/org-routes.ts): its "no photos" line, said while photos are on and
 * the session's model can't see them. This session has no model of its own and the proof world no default, so it can't
 * see: the line is said exactly when photos are on.
 */
async function stripSaysNoPhotos(env: ProofEnv, hit: Hit): Promise<boolean> {
  const res = await env.request(`/api/baton?path=${encodeURIComponent(await pathOf(hit))}`);
  if (!res.ok) throw new Error(`the strip's route answered ${res.status}: ${await res.text()}`);
  return ((await res.json()) as { noPhotos?: boolean }).noPhotos === true;
}

const photosOn = (env: ProofEnv) => saveDraft(env, (d) => (d.photos.enabled = true)).then(() => undefined);

// ---- the Project Assistant: a ready conversation ----------------------------------------------------------

/** A model that sees images, the one the host's model list (the outer port) offers: the assistant is ready on it. */
const SEEING = "proof-vis/seer";
const MB = 1024 * 1024;
/**
 * The org's owner with a live owner link, made once; the host's model list (the outer port the readiness rule
 * asks) offers the seeing model and the proof world's pi models, which a chat here can run.
 */
let owned: Promise<{ orgId: string; token: string }> | undefined;
function ownedOrg(env: ProofEnv): Promise<{ orgId: string; token: string }> {
  owned ??= (async () => {
    const w = await theWorld(env);
    (await import("../../project-assistant-ready")).setAssistantModelListForTests(async () => [{ ref: SEEING, input: ["text" as const, "image" as const] }, ...[PROOF_PI_MODEL, PROOF_PI_OTHER].map((ref) => ({ ref, input: ["text" as const] }))]);
    await (await import("../../owner")).setOwner(w.orgId, w.personId);
    return { orgId: w.orgId, token: (await import("../../person-links")).mintOwnerLink(w.orgId, w.personId).token };
  })();
  return owned;
}
/** That org, its assistant's default set to the seeing model. */
async function readyAssistant(env: ProofEnv): Promise<{ orgId: string; token: string }> {
  const o = await ownedOrg(env);
  // Each setting starts from an empty store (the engine clears it), the default with it: set again.
  const res = await env.request("/api/settings/project-assistant", json("PUT", { assistant: { model: SEEING } }));
  if (!res.ok) throw new Error(`the assistant's default wasn't saved: ${await res.text()}`);
  return o;
}
const assistantReady = (env: ProofEnv) => readyAssistant(env).then(() => undefined);
const photosOnAndReady = async (env: ProofEnv) => (await photosOn(env), await assistantReady(env));

let shareApp: { request(path: string, init?: RequestInit): Response | Promise<Response> } | undefined;
const share = async () => (shareApp ??= (await import("../../share/routes")).createShareApp());
/** The owner page's view of the assistant (GET /api/i/<token>/assistant): the photos it offers, or none. */
async function ownerView(token: string): Promise<{ perMessage: number; maxBytes: number } | null> {
  const res = await (await share()).request(`/api/i/${token}/assistant`);
  if (!res.ok) throw new Error(`the owner's view answered ${res.status}: ${await res.text()}`);
  return ((await res.json()) as { photos?: { perMessage: number; maxBytes: number } }).photos ?? null;
}
const viewNow = async (env: ProofEnv) => ownerView((await readyAssistant(env)).token);
/** The owner's upload of a photo declared far over any limit: the refusal's words name the limit in force. */
async function oversizeRefusal(token: string): Promise<string> {
  const res = await (await share()).request(`/api/i/${token}/assistant/image`, { method: "POST", headers: { "content-type": "image/png", "content-length": String(1024 * MB) }, body: new Uint8Array([0]) });
  return `${res.status} ${((await res.json()) as { error?: string }).error ?? ""}`;
}
/** The conversation's next reply starts (its model sees images): does its prompt tell it the owner can attach photos? */
async function promptOffersPhotos(path: string): Promise<boolean> {
  const { specialHostOf } = await import("../../chat-handle");
  const host = specialHostOf("project-assistant") as unknown as { runStart(p: string, ctx: { branch(): unknown[] }, o: { images: boolean }): Promise<{ prompt: { customPrompt: string } }> };
  const answer = await host.runStart(path, { branch: () => [] }, { images: true });
  return answer.prompt.customPrompt.includes("can attach photos and screenshots");
}
/**
 * The owner sends a message (server/project-assistant.ts sendOwnerMessage): the model and thinking level the
 * conversation's chat is set to answer on, as the send reaches the chat (its send, the port to the model, is
 * stopped there); null when the assistant refuses it as not ready.
 */
async function ownerMessageRunsOn(orgId: string): Promise<{ model: string; thinking?: string } | null> {
  const pa = await import("../../project-assistant");
  const { acquireChatHandle } = await import("../../chat-handle");
  const proto = Object.getPrototypeOf(await acquireChatHandle((await pa.ensureAssistant(orgId)).path)) as {
    send(this: { mirror: { model: { ref: string } | null } }, m: unknown): Promise<unknown>;
    setThinking(this: unknown, level: string, o?: unknown): Promise<string>;
  };
  const { send, setThinking } = proto;
  let seen: { model: string; thinking?: string } | null = null;
  let thinking: string | undefined;
  proto.setThinking = function (level, o) {
    thinking = level;
    return setThinking.call(this, level, o);
  };
  proto.send = async function () {
    seen = { model: this.mirror.model?.ref ?? "(none)", ...(thinking ? { thinking } : {}) };
    return { queued: false, turnId: null };
  };
  try {
    await pa.sendOwnerMessage(orgId, "Which model answers me?");
  } catch (e) {
    if ((e as { code?: string }).code !== "not-ready") throw e;
  } finally {
    proto.send = send;
    proto.setThinking = setThinking;
  }
  return seen;
}
const conversation = async (env: ProofEnv) => (await (await import("../../project-assistant")).ensureAssistant((await readyAssistant(env)).orgId)).path;

/** How many messages the stored session takes before the gate says its limit is reached. */
async function refusedAfter(sessionId: string): Promise<number | null> {
  const { batonById, budgetSpent } = await import("../../baton");
  const row = batonById(sessionId)?.row;
  if (!row) return null;
  for (let used = 0; used <= 10_000; used++) if (budgetSpent({ budget: { ...row.budget, messagesUsed: used } })) return used;
  return null;
}

export const ORGANIZATIONS_BINDINGS = {
  "organizations.messages-max": {
    save: (v, env) => saveDraft(env, (d) => (d.messagesMax = v)),
    places: {
      "gathering-sessions": {
        // The limit is copied into the session when it starts; every gate (a link's page, the owner's, a feature
        // chat) asks budgetSpent of the stored session, never the setting.
        seam: "server/baton.ts createBaton → budgetSpent(batonById(...).row)",
        observe: async (env) => refusedAfter((await gatheringSession(env)).row.sessionId),
        expect: (v: number) => v,
        opened: { take: (env) => gatheringSession(env), observe: async (h) => refusedAfter((h as { row: { sessionId: string } }).row.sessionId) },
      },
    },
  },
  "organizations.photos": {
    prepare: assistantReady,
    save: (v, env) => saveDraft(env, (d) => (d.photos.enabled = v)),
    places: {
      "gathering-sessions": [
        {
          seam: "server/baton-images.ts photosFor",
          observe: async (env) => (await photosNow(env)) !== null,
          expect: (v: boolean) => v,
          // A session already open follows it from its next message.
          opened: { take: (env) => gatheringSession(env), observe: async (h) => (await photosOf(h as Hit)) !== null },
        },
        {
          seam: "server/baton-loadout.ts runStart (a gathering run's start, its model seeing images): the prompt's photo line",
          observe: async (env) => runOffersPhotos(await session(env, "plain")),
          expect: (v: boolean) => v,
          // A session already open is told from its next run.
          opened: { take: (env) => gatheringSession(env), observe: (h) => runOffersPhotos(h as Hit) },
        },
        {
          seam: "server/org-routes.ts GET /api/baton (the session's strip): its no-photos line for a model that can't see",
          observe: async (env) => stripSaysNoPhotos(env, await session(env, "plain")),
          expect: (v: boolean) => v,
          // The strip reads it again at each ask.
          opened: { take: (env) => gatheringSession(env), observe: (h, env) => stripSaysNoPhotos(env, h as Hit) },
        },
      ],
      // The owner's conversation follows it from its next reply (its prompt's photo line) and the owner's page from its next read.
      "project-assistant": [
        {
          seam: "server/project-assistant-loadout.ts runStart (a reply's start, its model seeing images): the prompt's photo line",
          observe: async (env) => promptOffersPhotos(await conversation(env)),
          expect: (v: boolean) => v,
          opened: { take: conversation, observe: (h) => promptOffersPhotos(h as string) },
        },
        {
          seam: "server/share/routes.ts GET /api/i/:token/assistant → server/project-assistant.ts assistantView: the paperclip's photos",
          observe: async (env) => (await viewNow(env)) !== null,
          expect: (v: boolean) => v,
          opened: { take: async (env) => (await readyAssistant(env)).token, observe: async (h) => (await ownerView(h as string)) !== null },
        },
      ],
    },
  },
  "organizations.photos-per-message": {
    prepare: photosOnAndReady,
    save: (v, env) => saveDraft(env, (d) => (d.photos.perMessage = v)),
    places: { "gathering-sessions": { seam: "server/baton-images.ts photosFor", observe: async (env) => (await photosNow(env))?.perMessage, expect: (v: number) => v, opened: { take: (env) => gatheringSession(env), observe: async (h) => (await photosOf(h as Hit))?.perMessage } }, "project-assistant": { seam: "server/share/routes.ts GET /api/i/:token/assistant → server/project-assistant.ts assistantView: the paperclip's limit", observe: async (env) => (await viewNow(env))?.perMessage, expect: (v: number) => v, opened: { take: async (env) => (await readyAssistant(env)).token, observe: async (h) => (await ownerView(h as string))?.perMessage } } },
  },
  "organizations.photo-mb": {
    prepare: photosOnAndReady,
    save: (v, env) => saveDraft(env, (d) => (d.photos.maxBytes = v)),
    places: { "gathering-sessions": { seam: "server/baton-images.ts photosFor", observe: async (env) => (await photosNow(env))?.maxBytes, expect: (v: number) => v, opened: { take: (env) => gatheringSession(env), observe: async (h) => (await photosOf(h as Hit))?.maxBytes } }, "project-assistant": [
        { seam: "server/share/routes.ts GET /api/i/:token/assistant → server/project-assistant.ts assistantView: the paperclip's largest photo", observe: async (env) => (await viewNow(env))?.maxBytes, expect: (v: number) => v, opened: { take: async (env) => (await readyAssistant(env)).token, observe: async (h) => (await ownerView(h as string))?.maxBytes } },
        // The upload route refuses a photo over the limit in force, naming it.
        { seam: "server/share/routes.ts POST /api/i/:token/assistant/image → server/project-assistant.ts assistantPhotoLimits", observe: async (env) => oversizeRefusal((await readyAssistant(env)).token), expect: (v: number) => `413 Over ${Math.round(v / MB)} MB.`, opened: { take: async (env) => (await readyAssistant(env)).token, observe: (h) => oversizeRefusal(h as string) } },
      ] },
  },
  "organizations.photos-per-conversation": {
    prepare: photosOn,
    save: (v, env) => saveDraft(env, (d) => (d.photos.perConversation = v)),
    places: { "gathering-sessions": { seam: "server/baton-images.ts photosFor", observe: async (env) => (await photosNow(env))?.perConversation, expect: (v: number) => v, opened: { take: (env) => gatheringSession(env), observe: async (h) => (await photosOf(h as Hit))?.perConversation } } },
  },
  "organizations.file-mb": {
    save: (v, env) => saveDraft(env, (d) => (d.files.maxBytes = v)),
    places: {
      "gathering-sessions": {
        seam: "server/baton-files.ts filesFor",
        observe: async (env) => (await import("../../baton-files")).filesFor((await session(env, "files")).row)?.maxBytes,
        expect: (v: number) => v,
        // A session already open takes the new limit from its next upload.
        opened: { take: (env) => gatheringSession(env, { files: true }), observe: async (h) => (await import("../../baton-files")).filesFor((h as Hit).row)?.maxBytes },
      },
    },
  },
  "organizations.assistant-model": {
    // Models this host runs (the proof world's), so an owner's message is taken and only the setting decides which.
    values: [{ model: PROOF_PI_MODEL, thinking: "high" }, { model: PROOF_PI_OTHER }, null],
    save: (v, env) => env.request("/api/settings/project-assistant", json("PUT", { assistant: v })),
    malformed: [{ body: { model: "no-slash" }, error: "provider/model", send: (b, env) => env.request("/api/settings/project-assistant", json("PUT", { assistant: b })) }],
    places: {
      "project-assistant": {
        // The org picks none, so its owner's next message runs on the default as it is then: an open conversation is switched to it.
        seam: "server/project-assistant.ts sendOwnerMessage → server/project-assistant-store.ts effectiveAssistantModel → the chat's setModel / setThinking",
        observe: async (env) => ownerMessageRunsOn((await ownedOrg(env)).orgId),
        expect: (v: unknown) => v,
        opened: { take: async (env) => (await (await import("../../project-assistant")).ensureAssistant((await ownedOrg(env)).orgId)).path, observe: async (_h, env) => ownerMessageRunsOn((await ownedOrg(env)).orgId) },
      },
    },
  },
} satisfies Record<string, SettingBinding>;
