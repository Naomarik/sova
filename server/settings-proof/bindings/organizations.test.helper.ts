/**
 * Settings → Organizations, proven (shared/settings/organizations.ts). Saved the way the screen saves:
 * the whole hand-off draft through PUT /api/baton/settings, the Project Assistant's default through its
 * own PUT /api/settings/project-assistant. The places:
 * - gathering-sessions: a new hand-off session's message limit (server/baton.ts createBaton, read back
 *   with batonById), and what a writing link may send now: photos (server/baton-images.ts photosFor) and
 *   files (server/baton-files.ts filesFor);
 * - project-assistant: the model an organization that picks none runs on
 *   (server/project-assistant-store.ts effectiveAssistantModel).
 * Product modules are imported when a place first acts, after the test file set the scratch agent dir.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { scratchRoot } from "../../test-scratch";
import type { HEntry } from "../../../shared/harness";
import type { SettingBinding, ProofEnv } from "../engine.test.helper";
import { json } from "../harness.test.helper";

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
function theWorld(env: ProofEnv) {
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

/** A new hand-off session, as Start Hand-off makes one, with no limit of its own. */
async function newSession(env: ProofEnv, abilities?: Record<string, boolean>) {
  const w = await theWorld(env);
  const baton = await import("../../baton");
  const c = await baton.createBaton({ orgId: w.orgId, projectId: w.projectId, to: w.personId, publicTitle: "Proof", goal: "Prove the setting", ...(abilities ? { abilities } : {}) });
  const hit = baton.batonById(c.sessionId);
  if (!hit) throw new Error("the new session isn't listed");
  return hit;
}

/** A branch whose model sees images, so only the setting decides whether photos may be sent. */
const seeingBranch = (): HEntry[] => [{ kind: "setting", what: "model", provider: "anthropic", modelId: "claude-opus-5-5" } as unknown as HEntry];

type Hit = Awaited<ReturnType<typeof newSession>>;
async function photosOf(hit: Hit) {
  const { photosFor } = await import("../../baton-images");
  return photosFor(hit.row, hit.dir, undefined, seeingBranch());
}
/** One session made once, asked again at every fire: photos and files follow from a session's next message or upload. */
const standing = new Map<string, Promise<Hit>>();
const session = (env: ProofEnv, kind: "plain" | "files") => {
  let s = standing.get(kind);
  if (!s) standing.set(kind, (s = newSession(env, kind === "files" ? { files: true } : undefined)));
  return s;
};
const photosNow = async (env: ProofEnv) => photosOf(await session(env, "plain"));

const photosOn = (env: ProofEnv) => saveDraft(env, (d) => (d.photos.enabled = true)).then(() => undefined);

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
        observe: async (env) => refusedAfter((await newSession(env)).row.sessionId),
        expect: (v: number) => v,
        opened: { take: (env) => newSession(env), observe: async (h) => refusedAfter((h as { row: { sessionId: string } }).row.sessionId) },
      },
    },
  },
  "organizations.photos": {
    save: (v, env) => saveDraft(env, (d) => (d.photos.enabled = v)),
    places: {
      "gathering-sessions": {
        seam: "server/baton-images.ts photosFor",
        observe: async (env) => (await photosNow(env)) !== null,
        expect: (v: boolean) => v,
        // A session already open follows it from its next message.
        opened: { take: (env) => newSession(env), observe: async (h) => (await photosOf(h as Hit)) !== null },
      },
      // The Project Assistant's run start (server/project-assistant-loadout.ts runStart: its prompt's photo line) and
      // what its owner may send (server/project-assistant.ts assistantPhotoLimits) need a ready assistant conversation.
      "project-assistant": { pending: "the Project Assistant's run start needs a ready assistant conversation" },
    },
  },
  "organizations.photos-per-message": {
    prepare: photosOn,
    save: (v, env) => saveDraft(env, (d) => (d.photos.perMessage = v)),
    places: { "gathering-sessions": { seam: "server/baton-images.ts photosFor", observe: async (env) => (await photosNow(env))?.perMessage, expect: (v: number) => v, opened: { take: (env) => newSession(env), observe: async (h) => (await photosOf(h as Hit))?.perMessage } }, "project-assistant": { pending: "the Project Assistant's run start needs a ready assistant conversation" } },
  },
  "organizations.photo-mb": {
    prepare: photosOn,
    save: (v, env) => saveDraft(env, (d) => (d.photos.maxBytes = v)),
    places: { "gathering-sessions": { seam: "server/baton-images.ts photosFor", observe: async (env) => (await photosNow(env))?.maxBytes, expect: (v: number) => v, opened: { take: (env) => newSession(env), observe: async (h) => (await photosOf(h as Hit))?.maxBytes } }, "project-assistant": { pending: "the Project Assistant's run start needs a ready assistant conversation" } },
  },
  "organizations.photos-per-conversation": {
    prepare: photosOn,
    save: (v, env) => saveDraft(env, (d) => (d.photos.perConversation = v)),
    places: { "gathering-sessions": { seam: "server/baton-images.ts photosFor", observe: async (env) => (await photosNow(env))?.perConversation, expect: (v: number) => v, opened: { take: (env) => newSession(env), observe: async (h) => (await photosOf(h as Hit))?.perConversation } }, "project-assistant": { pending: "the Project Assistant's run start needs a ready assistant conversation" } },
  },
  "organizations.file-mb": {
    save: (v, env) => saveDraft(env, (d) => (d.files.maxBytes = v)),
    places: {
      "gathering-sessions": {
        seam: "server/baton-files.ts filesFor",
        observe: async (env) => (await import("../../baton-files")).filesFor((await session(env, "files")).row)?.maxBytes,
        expect: (v: number) => v,
        // A session already open takes the new limit from its next upload.
        opened: { take: (env) => newSession(env, { files: true }), observe: async (h) => (await import("../../baton-files")).filesFor((h as Hit).row)?.maxBytes },
      },
    },
  },
  "organizations.assistant-model": {
    values: [{ model: "anthropic/claude-opus-5-5", thinking: "high" }, { model: "zai/glm-5.3" }, null],
    save: (v, env) => env.request("/api/settings/project-assistant", json("PUT", { assistant: v })),
    malformed: [{ body: { model: "no-slash" }, error: "provider/model", send: (b, env) => env.request("/api/settings/project-assistant", json("PUT", { assistant: b })) }],
    places: {
      "project-assistant": {
        seam: "server/project-assistant-store.ts effectiveAssistantModel",
        observe: async (env) => (await import("../../project-assistant-store")).effectiveAssistantModel((await theWorld(env)).orgId, "reply")?.pick ?? null,
        expect: (v: unknown) => v,
        // An assistant conversation already running keeps its run's model: it needs a ready assistant conversation.
        opened: { pending: "an assistant conversation already running keeps its run's model: needs a ready assistant conversation" },
      },
    },
  },
} satisfies Record<string, SettingBinding>;
