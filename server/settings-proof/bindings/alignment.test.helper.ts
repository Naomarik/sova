/**
 * Settings → Alignment, proven (shared/settings/alignment.ts). Eagerness, Writing style and Draw when it helps are saved
 * as the screen's Save sends them (src/lib/alignment-draft.ts writeAlignment): the file's settings as loaded, one field
 * changed, PUT /api/settings/align {version: 1, style, visuals, eagerness only when Careful}; Adversarial review through
 * Sova's own settings (PUT /api/settings {alignment: {review}}). No profile sets its own alignment here, so the chats
 * the places make (one nothing names a helper profile for) follow these. The places:
 * - open-chats × modes/engine.ts: the Eagerness and style a turn's model request tells a chat with align on, read in
 *   order (the align block, then the engine's notes), a chat open across the save told the new ones at its next turn;
 * - new-chats × engine.ts and chat-manager.ts: the Visuals and the review a new chat's launch record starts it with,
 *   kept by a chat started before the save.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProofEnv, SettingBinding } from "../engine.test.helper";
import { json, PROOF_PI_BASE } from "../harness.test.helper";
import { aTurn, alignChat, cwdOf, hold, launchVisuals, newChat, toldAlign } from "./profiles.test.helper";

/** A turn the stand-in provider refuses ends at once (no retry), on pi's model the chats open on. */
async function quietTurns(env: ProofEnv): Promise<void> {
  mkdirSync(cwdOf(env), { recursive: true });
  writeFileSync(join(env.agentDir, "settings.json"), JSON.stringify({ defaultProvider: PROOF_PI_BASE.split("/")[0], defaultModel: PROOF_PI_BASE.split("/")[1], defaultThinkingLevel: "off", retry: { enabled: false } }));
}

type AlignFile = { style: string; visuals: boolean; eagerness?: string };
/** Save as Settings → Alignment's Save sends the file's half: the settings as loaded, `change` applied. */
async function saveAlign(env: ProofEnv, change: Partial<AlignFile>): Promise<Response> {
  const info = (await (await env.request("/api/settings/align")).json()) as { settings: AlignFile };
  const next = { ...info.settings, ...change };
  const { eagerness, style, visuals } = next;
  return env.request("/api/settings/align", json("PUT", { version: 1, style, visuals, ...(eagerness === "careful" ? { eagerness } : eagerness === "eager" ? {} : { eagerness }) }));
}

/** What a chat with align on is told at its turn: the Eagerness and style. */
const told = async (env: ProofEnv, path: string) => toldAlign(await aTurn(env, path));
/** A chat open before the save, with a turn told the earlier ones. */
async function openAligned(env: ProofEnv): Promise<string> {
  const path = await hold(await alignChat(env));
  await aTurn(env, path);
  return path;
}
const toldPlace = (seam: string, pick: (t: unknown) => unknown, expect: (v: string) => unknown) => ({
  seam,
  observe: async (env: ProofEnv) => pick(await told(env, await alignChat(env))),
  expect,
  opened: { take: openAligned, observe: async (h: unknown, env: ProofEnv) => pick(await told(env, h as string)) },
});
const field = (k: "eagerness" | "style") => (t: unknown) => (typeof t === "object" && t ? (t as Record<string, unknown>)[k] : t);

/** The review a chat's launch record starts it with, as the chat holds it. */
async function launchReview(path: string): Promise<unknown> {
  const { acquireChat } = await import("../../chat-manager");
  return (await acquireChat(path)).alignLaunch?.data?.review ?? "(no launch values)";
}
/** A new chat on no profile (nothing names a helper pick, no default applied). */
const plainChat = (env: ProofEnv) => newChat(env, { ownProfile: true });

export const ALIGNMENT_BINDINGS = {
  "alignment.eagerness": {
    prepare: quietTurns,
    save: (v: string, env) => saveAlign(env, { eagerness: v }),
    places: {
      "open-chats": toldPlace("server/modes/engine.ts alignNow (server/align-settings.ts alignInForce over mode-align.json, read at each turn) → the Eagerness its turn's model request gives a chat with align on", field("eagerness"), (v) => v),
    },
  },
  "alignment.style": {
    prepare: quietTurns,
    save: (v: string, env) => saveAlign(env, { style: v }),
    places: {
      "open-chats": toldPlace("server/modes/engine.ts alignNow (server/align-settings.ts alignInForce over mode-align.json, read at each turn) → the writing style its turn's model request gives a chat with align on", field("style"), (v) => v),
    },
  },
  "alignment.visuals": {
    prepare: quietTurns,
    save: (v: boolean, env) => saveAlign(env, { visuals: v }),
    places: {
      "new-chats": {
        seam: "server/chat-manager.ts alignLaunchOf (alignInForcePick over mode-align.json) → the Visuals a new chat's launch record starts it with",
        observe: async (env) => launchVisuals(await plainChat(env)),
        expect: (v: boolean) => v,
        opened: { take: async (env) => hold(await plainChat(env)), observe: async (h) => launchVisuals(h as string) },
      },
    },
  },
  "alignment.review": {
    prepare: quietTurns,
    save: (v: boolean, env) => env.request("/api/settings", json("PUT", { alignment: { review: v } })),
    places: {
      "new-chats": {
        seam: "server/chat-manager.ts alignLaunchOf (server/web-settings.ts reviewInForce) → the adversarial review a new chat's launch record starts it with",
        observe: async (env) => launchReview(await plainChat(env)),
        expect: (v: boolean) => v,
        opened: { take: async (env) => hold(await plainChat(env)), observe: async (h) => launchReview(h as string) },
      },
    },
  },
  // Its press stages the draft on the page alone (no store, no route): the kit's page test proves the staging, not yet
  // through proveOneEffect; a "proven by a page test" form comes with the kit's R2 engine join.
  "alignment.reset": { pending: "a page-only button: it stages the alignment draft; src/lib/settings-kit-alignment.test.ts proves the staging on the kit's page, until the kit's page-test proof form binds it here" },
} satisfies Record<string, SettingBinding | { pending: string }>;
