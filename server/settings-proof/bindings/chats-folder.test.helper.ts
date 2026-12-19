/**
 * Settings → General's Move Chats (shared/settings/general.ts general.move-chats), pressed as the Chats folder section
 * presses it (src/lib/api.ts moveChatsFolder: POST /api/chats-folder/move { path }), the move run to its switch. Proven in
 * a test file of its own (server/settings-proof/chats-folder.test.ts): the proof world's chats folder is set by
 * SOVA_CHAT_HOMES, which refuses every move, so that file's chats folder is the state root's marker's, as on a computer.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { ActionBinding, EffectProof, ProofEnv } from "../engine.test.helper";
import { json } from "../harness.test.helper";
import { scratchRoot } from "../../test-scratch";

/** The file that proves the move's effect (it calls proveOneEffect for it). */
export const CHATS_FOLDER_PROOF = "server/settings-proof/chats-folder.test.ts";

/** The folder the next press moves the chats to (made fresh, empty, by each arrange). */
let target = "";
let made = 0;

const MOVING: ReadonlySet<string> = new Set(["stopping", "copying", "switching"]);
/** Settings → General's Chats folder as the section reads it (GET /api/chats-folder). */
const folderInfo = async (env: ProofEnv) => (await (await env.request("/api/chats-folder")).json()) as { path: string; move?: { phase: string; error?: string } };

/** Press Move Chats on `path`, and wait for the move the section then shows to end (its switch, or its failure). */
async function moveTo(env: ProofEnv, path: string): Promise<Response> {
  const res = await env.request("/api/chats-folder/move", json("POST", { path }));
  if (!res.ok) return res;
  for (let i = 0; i < 400; i++) {
    const m = (await folderInfo(env)).move;
    if (m && !MOVING.has(m.phase)) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  return res;
}

/** A new chat as the page makes one (POST /api/sessions), in a folder of its own: where its conversation is written. */
async function aNewChatPath(env: ProofEnv): Promise<string> {
  const cwd = join(env.agentDir, "proof-move-cwd");
  mkdirSync(cwd, { recursive: true });
  const res = await env.request("/api/sessions", json("POST", { cwd }));
  const out = (await res.json()) as { path?: string; error?: string };
  if (!res.ok || !out.path) throw new Error(`a new chat: ${res.status} ${out.error}`);
  return out.path;
}

/** Where the chats folder in force and a new chat's conversation are, said against the folders of this press. */
export const MOVE_PLACE: EffectProof<{ inForce: string; newChat: string }> = {
  seam: "POST /api/chats-folder/move → server/chat-homes/move-routes.ts → server/chat-homes/move-root.ts startMove, run to its switch: the chats folder in force (GET /api/chats-folder) and where a new chat's conversation is written (POST /api/sessions)",
  arrange: async (env) => {
    const from = (await folderInfo(env)).path;
    // Outside Sova's own settings folder (a move into it is refused), empty, made fresh.
    target = join(scratchRoot("settings-proof-chats-"), `moved-${++made}`);
    return { from, to: target };
  },
  observe: async (h, env) => {
    const { from, to } = h as { from: string; to: string };
    const said = (p: string) => (p === to || p.startsWith(`${to}/`) ? "the folder chosen" : p === from || p.startsWith(`${from}/`) ? "the folder before" : `another folder (${p})`);
    return { inForce: said((await folderInfo(env)).path), newChat: said(await aNewChatPath(env)) };
  },
  before: { inForce: "the folder before", newChat: "the folder before" },
  after: { inForce: "the folder chosen", newChat: "the folder chosen" },
};

export const MOVE_CHATS: ActionBinding = {
  press: (env) => moveTo(env, target),
  places: {
    "new-chats": { provenIn: CHATS_FOLDER_PROOF, by: "server/chat-homes/move-routes.ts" },
  },
  refusals: [
    { what: "a folder that isn't a full path", send: (env) => env.request("/api/chats-folder/move", json("POST", { path: "chats" })), error: "Pick a folder." },
    { what: "a press naming no folder", send: (env) => env.request("/api/chats-folder/move", json("POST", {})), error: "Expected { path: string }" },
    { what: "a folder inside Sova's own settings folder", send: (env) => env.request("/api/chats-folder/move", json("POST", { path: join(env.agentDir, "chats-inside") })), error: "That folder is inside Sova's own settings folder" },
  ],
  parts: {
    resume: { pending: "Resume Move goes on with a move the server's stop interrupted (the journal of files already checked): this world never stops its server partway; future proof: a move-routes test that interrupts the move journal, then posts the resume route and sees the switch reach the new folder" },
    cancel: { pending: "Cancel Move stops a move while it stops chats or copies (before its switch): a move here copies a few small files and switches before a press could land; future proof: a move-routes test that holds the copy of a large fixture open and posts cancel, then sees the partial copy gone and the old folder in force" },
  },
  // The screen's step: Change… opens the dialog titled src/lib/chats-folder.ts's question, where the folder is chosen,
  // above Move Chats and Cancel; only Move Chats sends the press. Accepted, it moves to the folder the last arrange made
  // (CHATS_FOLDER_PROOF runs the whole button with its place, to the switch); with none made, to a fresh one, which a
  // world whose chats folder is pinned (SOVA_CHAT_HOMES) refuses: the press was sent all the same.
  confirm: {
    seam: "src/lib/chats-folder.ts MOVE_CHATS_QUESTION (src/components/ChatsFolderSetting.tsx, the dialog's title) → POST /api/chats-folder/move on Move Chats",
    step: async (answer, env) => {
      const { MOVE_CHATS_QUESTION } = await import("../../../src/lib/chats-folder");
      if (answer) await moveTo(env, target || join(scratchRoot("settings-proof-chats-"), `moved-${++made}`));
      return { asked: MOVE_CHATS_QUESTION, sent: answer };
    },
  },
};
