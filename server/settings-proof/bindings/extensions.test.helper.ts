/**
 * Settings → Extensions, proven (shared/settings/extensions.ts). Saved and pressed the way the screen does, through
 * its routes (server/extension-routes.ts): an extension not on the list is added as Add Extension adds it (Review's
 * POST /api/extensions/inspect for its version, then POST /api/extensions/install), and turned on or off with POST
 * /api/extensions/:id/on|off; Approve and Choose Folder review the entry or the folder first, as the screen does. The
 * extension is a folder with a description and a page and no program, so nothing starts a program. The place proven
 * is the extension's own page at /ext/<id>/ (server/app.ts): served while it is on as approved, "Unknown extension"
 * otherwise. Product modules are imported when a place first acts, after the test file set the scratch agent dir.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scratchRoot } from "../../test-scratch";
import type { ActionBinding, ProofEnv, SettingBinding } from "../engine.test.helper";
import { json } from "../harness.test.helper";
import { PROGRAM, PROGRAM_PROOF } from "./extensions-program.test.helper";
import { fromBPeer, meshWorld } from "./mesh-peer.test.helper";

const ID = "proof-ext";
const TITLE = "Proof Extension";
const PAGE = "<!doctype html><title>Proof Extension</title>";
/** The card type it offers chats: a question, drawn by Sova. */
const CARD = { name: "ask", title: "Ask", when: "When stuck.", draws: "question", answer: "at-once", toolkit: 1 };
const CARD_TYPE = `${ID}.ask`;

/** The mode it brings, with one tool. */
const MODE = "proof-mode";
const MODE_FOLDER = `modes/${MODE}`;
const MODE_TOOL = { name: "say", description: "Say", params: { type: "object" }, command: ["sh", "-c", "echo said"], timeoutS: 5 };
/** What a call of that mode's tool is told in a chat that has it on, approved by you: "runs", or why not. */
async function modeCall(): Promise<string> {
  const { ownedToolRun, extensionApprovalRoot, discoverExtensionModes } = await import("../../modes/extension-modes");
  const { recordApproval } = await import("../../project-mode-approvals");
  const now = discoverExtensionModes().find((e) => e.ext === ID)?.modes[0];
  if (now) recordApproval(extensionApprovalRoot(ID), MODE, now.toolsHash, "user");
  const at = await ownedToolRun({ id: MODE, owner: { ext: ID }, toolsHash: now?.toolsHash ?? "" }, MODE_TOOL, "say", false);
  return "refusal" in at ? at.refusal.replace(/^.*?wasn't run: /, "") : "runs";
}

/** An extension's folder: its description and its page, no program. Outside the agent dir, as a user's folder is. */
let root: string | undefined;
function folderOf(name: string, title = TITLE): string {
  root ??= scratchRoot("sova-proof-ext-");
  const folder = join(root, name);
  mkdirSync(join(folder, "dist"), { recursive: true });
  writeFileSync(join(folder, "dist", "index.html"), PAGE);
  writeFileSync(join(folder, "sova-extension.json"), JSON.stringify({ version: 1, id: ID, title, needsContract: "1.30", page: "dist", cards: [CARD], records: ["senders"], modes: [MODE_FOLDER] }));
  mkdirSync(join(folder, MODE_FOLDER), { recursive: true });
  writeFileSync(join(folder, MODE_FOLDER, "MODE.md"), `---\ndescription: Proof\ntools: ${JSON.stringify([MODE_TOOL])}\n---\nProof.\n`);
  return folder;
}

const ok = async (res: Response, what: string): Promise<Response> => {
  if (!res.ok) throw new Error(`${what} was refused (${res.status}): ${await res.clone().text()}`);
  return res;
};
/** Review: the version the screen shows, for a folder or for an entry on the list. */
async function reviewed(env: ProofEnv, body: { folder: string; id?: string } | { id: string }): Promise<string> {
  return (await review(env, body)).version;
}
/** Review's answer: the version and the title its question names. */
async function review(env: ProofEnv, body: { folder: string; id?: string } | { id: string }): Promise<{ version: string; title: string }> {
  const r = (await (await ok(await env.request("/api/extensions/inspect", json("POST", body)), "Review")).json()) as { ok: boolean; review?: { version: string; title: string }; reason?: string };
  if (!r.ok || !r.review) throw new Error(`Review can't read it: ${r.reason}`);
  return r.review;
}
/**
 * The screen's step before a press: it asks the question shared/extension-questions.ts builds (the dialog shows exactly
 * that; the declaration names the builder as its `confirmBy`), and presses only on yes. `built` is the builder's own
 * output for this case, so the engine checks the words asked are the builder's, never a literal.
 */
const asking =
  (
    seam: string,
    question: (env: ProofEnv) => Promise<string>,
    press: (env: ProofEnv) => Promise<Response>,
    // The declared builder's own output for the same case (confirmBy): the engine checks the words asked equal it.
    built: (env: ProofEnv) => Promise<string>,
  ) => ({
    seam,
    step: async (answer: boolean, env: ProofEnv) => {
      const asked = await question(env);
      const made = await built(env);
      if (answer) await ok(await press(env), "the press after yes");
      return { asked, sent: answer, built: made };
    },
  });
const questions = () => import("../../../shared/extension-questions");
/** Add Extension's Install and Turn On, of a folder after its Review. */
async function install(env: ProofEnv, folder: string): Promise<Response> {
  return env.request("/api/extensions/install", json("POST", { folder, version: await reviewed(env, { folder }) }));
}
/** The extension's page, as the browser asks for it: what it shows. */
async function page(env: ProofEnv): Promise<string> {
  const res = await env.request(`/ext/${ID}/`);
  const text = await res.text();
  if (res.ok && text === PAGE) return "its page";
  // Listed and served, from a folder that is gone (its words name the folder's path).
  if (res.status === 404 && /^Extension "proof-ext" has no index\.html in .*\/dist$/.test(text)) return FOLDER_GONE;
  return `${res.status} ${text}`;
}
const NO_PAGE = "404 Unknown extension";
const FOLDER_GONE = "404 its folder is gone";
const listed = async (env: ProofEnv): Promise<boolean> =>
  ((await (await env.request("/api/extensions/installed")).json()) as { rows: { id: string }[] }).rows.some((r) => r.id === ID);
/** Off the list, as Remove leaves it. */
async function gone(env: ProofEnv): Promise<void> {
  if (await listed(env)) await ok(await env.request(`/api/extensions/${ID}`, json("DELETE", {})), "Remove");
}

type Entry = { id: string; off?: true };

/**
 * Who started a chat and who typed each message follows the installed list's offers (extensions.installed ×
 * extensions × server/session-senders.ts): the active list's `records` are cached in a memo (server/extensions.ts
 * recordsAsked) that the hot path reads with no file read, and updated by every whole read of the active list. The
 * key sync (server/extension-keys.ts startExtensionKeys) reads the active list whole every SYNC_MS (3000 ms) while
 * anything is installed or a key is held; at once when an approval moves what is active (wakeExtensionKeys); idle
 * (nothing installed, no key held) no timer runs and the manifest folder's word syncs at once; off with nothing
 * installed. Fake clock ports drive the timer here; the proof env's manifest is restored after each look.
 */
function keyClockPorts() {
  let timers: { fn: () => void; ms: number }[] = [];
  let onChange: (() => void) | null = null;
  const clock = {
    every(fn: () => void, ms: number) {
      const t = { fn, ms };
      timers.push(t);
      return () => void (timers = timers.filter((x) => x !== t));
    },
    watch(cb: () => void) {
      onChange = cb;
      return () => void (onChange = null);
    },
  };
  return { clock, timers: () => timers, tick: () => [...timers].forEach((t) => t.fn()), changed: () => onChange?.() };
}
type SenderTiming = {
  asked: boolean;
  syncMs: number | null;
  handEdit: "old-until-tick" | "new-at-once" | null;
  approvalAtOnce: boolean | null;
  tickedTo: boolean | null;
};
/** What the sender memo and the key sync's timing say now, in the saved state: see keyClockPorts. */
let senderLooks = 0;
async function senderTiming(env: ProofEnv): Promise<SenderTiming> {
  const { sendersAsked } = await import("../../session-senders");
  const { extensionsFile, installedIdsForKeys } = await import("../../extensions");
  const { ExtensionKeys, startExtensionKeys, SYNC_MS, wakeExtensionKeys } = await import("../../extension-keys");
  const file = extensionsFile();
  const original = existsSync(file) ? readFileSync(file, "utf8") : null;
  const entries = ((original === null ? null : (JSON.parse(original) as { extensions?: Entry[] }).extensions) ?? []) as Entry[];
  const entry = entries.find((e) => e.id === ID);
  const ports = keyClockPorts();
  // A fresh key store for this look, so "a key is held" is the saved extension's own key (minted by this sync), never an earlier look's.
  const keyDir = join(env.agentDir, `proof-senders-keys-${++senderLooks}`);
  const keys = new ExtensionKeys({
    dir: () => keyDir,
    hashFile: () => join(env.agentDir, `proof-senders-hashes-${senderLooks}.json`),
    installed: () => installedIdsForKeys(),
    isInstalled: (id) => !!installedIdsForKeys()?.includes(id),
    log: () => {},
  });
  const stop = startExtensionKeys(keys, ports.clock);
  // The key sync's first whole read set the memo from the manifest as the save left it.
  const asked = sendersAsked();
  const syncMs = ports.timers()[0]?.ms ?? null;
  let handEdit: SenderTiming["handEdit"] = null;
  let approvalAtOnce: boolean | null = null;
  let tickedTo: boolean | null = null;
  /** The manifest written by hand: the entry on as it was saved (wasOn), off, or gone (on === null). */
  const write = (on: boolean | null) => {
    const next = entries.flatMap((e) => {
      if (e.id !== ID) return [e];
      if (on === null) return [];
      if (on) {
        const { off: _off, ...rest } = e;
        return [rest];
      }
      return [{ ...e, off: true as const }];
    });
    writeFileSync(file, JSON.stringify({ version: 1, extensions: next }));
  };
  try {
    if (entry) {
      const wasOn = !entry.off;
      write(!wasOn);
      ports.changed();
      const afterChange = sendersAsked();
      handEdit = syncMs !== null ? (afterChange === asked ? "old-until-tick" : "new-at-once") : afterChange !== asked ? "new-at-once" : "old-until-tick";
      // Approval moves what is active: the keys wake and reread at once, no tick.
      wakeExtensionKeys();
      approvalAtOnce = sendersAsked();
      // Back to the saved state by hand; the timer (or none) then reads the list at its next tick.
      write(wasOn);
      ports.changed();
      ports.tick();
      tickedTo = sendersAsked();
    }
  } finally {
    stop();
    if (original === null) rmSync(file, { force: true });
    else writeFileSync(file, original);
    rmSync(keyDir, { recursive: true, force: true });
    rmSync(join(env.agentDir, `proof-senders-hashes-${senderLooks}.json`), { force: true });
    installedIdsForKeys(); // one whole read: the memo follows the restored list
  }
  return { asked, syncMs, handEdit, approvalAtOnce, tickedTo };
}
/** What senderTiming answers in the saved state: nothing installed, the extension on, or off. */
const expectSenders = (v: Entry[]): SenderTiming => {
  const want = v.find((e) => e.id === ID);
  if (!want) return { asked: false, syncMs: null, handEdit: null, approvalAtOnce: null, tickedTo: null };
  if (want.off) return { asked: false, syncMs: null, handEdit: "new-at-once", approvalAtOnce: true, tickedTo: false };
  return { asked: true, syncMs: 3000, handEdit: "old-until-tick", approvalAtOnce: false, tickedTo: true };
};

/** A chat by its id and transcript's path, as the cards know one (no transcript yet: it hasn't talked). */
type Chat = { id: string; path: string };
let chats = 0;
function aChat(): Chat {
  const id = `01b00000-0000-7000-8000-${String(++chats).padStart(12, "0")}`;
  root ??= scratchRoot("sova-proof-ext-");
  return { id, path: join(root, `chat_${id}.jsonl`) };
}
/** Does the chat's snapshot offer the extension's card? Its first ask takes the snapshot. */
async function offersCard(c: Chat): Promise<boolean> {
  const snap = await (await import("../../transcript-cards")).offeredCardSnapshot(c.id, c.path, root);
  return !!snap?.types.some((t) => t.type === CARD_TYPE);
}
/** A chat started before the save: its snapshot taken then. */
async function aStartedChat(): Promise<Chat> {
  const c = aChat();
  await offersCard(c);
  return c;
}
/**
 * A chat that started while the extension was on, as Sova keeps one: its transcript under the sessions folder and its
 * card snapshot (taken at its start, with the extension's card type). Made fresh by each call.
 */
let oldChats = 0;
async function anOldChat(env: ProofEnv): Promise<string> {
  const id = `01b00000-0000-7000-8000-${String(++oldChats).padStart(12, "f")}`.slice(0, 36);
  const dir = join(env.agentDir, "sessions", "--proof-ext--");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `2026-12-19T00-00-00-000Z_${id}.jsonl`);
  const cwd = join(env.agentDir, "proof-ext-cwd");
  mkdirSync(cwd, { recursive: true });
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id, timestamp: new Date().toISOString(), cwd })}\n`);
  const snap = await (await import("../../transcript-cards")).offeredCardSnapshot(id, path, cwd);
  if (!snap?.types.some((t) => t.type === CARD_TYPE)) throw new Error("the old chat's snapshot has no card of the extension: was it on?");
  return path;
}
/**
 * What that chat's earlier cards of the extension say, as its page reads them (GET /api/session-cards: the snapshot's
 * owners that are off, gone or blocked, which src/components/TranscriptCard.tsx words): drawn as cards, "<title> is
 * turned off", or "<title> is no longer installed".
 */
async function oldCards(env: ProofEnv, path: string): Promise<string> {
  const res = await env.request(`/api/session-cards?path=${encodeURIComponent(path)}`);
  const a = (await res.json()) as { gone?: string[]; off?: string[]; blocked?: string[]; error?: string };
  if (!res.ok) throw new Error(`GET /api/session-cards answered ${res.status}: ${a.error}`);
  return a.off?.includes(ID) ? "turned off" : a.gone?.includes(ID) ? "no longer installed" : a.blocked?.includes(ID) ? "can't run" : "drawn";
}
/** The old chat the setting's places look at, made once while the extension is on (prepare). */
let oldChat = "";

const INSTALLED = {
  "extensions.installed": {
    // The list as it stands: the one extension, on, then off.
    values: [[{ id: ID }], [{ id: ID, off: true }]] as Entry[][],
    save: async (v: Entry[], env) => {
      const want = v.find((e) => e.id === ID);
      if (!want) return (await gone(env), new Response("{}"));
      if (!(await listed(env))) await ok(await install(env, folderOf("main")), "Install and Turn On");
      return env.request(`/api/extensions/${ID}/${want.off ? "off" : "on"}`, json("POST", {}));
    },
    places: {
      extensions: [
        {
          seam: "server/app.ts GET /ext/:id/* (findExtension, re-read per request): the extension's page",
          observe: page,
          expect: (v: Entry[]) => (v.some((e) => e.id === ID && !e.off) ? "its page" : NO_PAGE),
          // A browser tab on its page asks again with its next request, and gets what is in force then.
          opened: { none: "a page asks the server at each request; nothing it holds from before the save serves the extension" },
        },
        {
          seam: "server/session-senders.ts sendersAsked over server/extensions.ts recordsAsked (the memo of the active list's offers.records, read on the hot path with no file read; updated by a whole read such as installedIdsForKeys, by server/extension-keys.ts startExtensionKeys every SYNC_MS (3000 ms) while anything is installed or a key is held, at once on approval through wakeExtensionKeys, and with nothing installed no timer runs and the manifest folder's word syncs at once): whether senders are recorded",
          observe: senderTiming,
          expect: expectSenders,
          // A sender look (what starting a chat or sending a message asks) made before the save: it asks the memo and the
          // key sync afresh at each call, so after a save it answers what the saved list says.
          opened: {
            take: async () => (e: ProofEnv) => senderTiming(e),
            observe: async (h: unknown, e: ProofEnv) => (h as (env: ProofEnv) => Promise<SenderTiming>)(e),
          },
        },
        {
          seam: "server/check-chats-routes.ts checkChatsRunFor (asked by the check chats' watch at each look, every second while one runs; server/check-chats.test.ts holds what a no does): whether its running check chats go on",
          observe: async () => (await import("../../check-chats-routes")).checkChatsRunFor(ID),
          expect: (v: Entry[]) => v.some((e) => e.id === ID && !e.off),
          opened: { none: "a running check chat holds no answer: its watch asks again at each look" },
        },
      ],
      "new-chats": {
        // A chat's cards are its snapshot, taken at its start: one started after the change offers the extension's card
        // while it is on; one started before keeps what it took.
        seam: "server/transcript-cards.ts cardSnapshotFor (a chat's start): the card types a chat may raise",
        observe: async () => offersCard(await aChat()),
        expect: (v: Entry[]) => v.some((e) => e.id === ID && !e.off),
        opened: { take: aStartedChat, observe: (h) => offersCard(h as Chat) },
      },
      "open-chats": [{
        seam: "server/modes/extension-modes.ts ownedToolRun (asked at every call by the mode engine and a helper's tool slot): whether a call of its mode's tool runs, in a chat that has the mode on",
        observe: modeCall,
        // Off the list it has no title left, only its id.
        expect: (v: Entry[]) => {
          const e = v.find((x) => x.id === ID);
          return e && !e.off ? "runs" : `the extension ${e ? TITLE : ID} is off, so its mode ${MODE} no longer applies.`;
        },
        // The chat's own registered tool: it holds the extension's id and asks again at each call.
        opened: { take: async () => modeCall, observe: (h) => (h as () => Promise<string>)() },
      }, {
        seam: "GET /api/session-cards → server/transcript-cards-routes.ts → transcript-cards.ts sessionCardsAt: whether a chat started while it was on lists the extension as off or gone, so its earlier cards say so",
        observe: (env) => oldCards(env, oldChat),
        expect: (v: Entry[]) => (!v.some((e) => e.id === ID) ? "no longer installed" : v.some((e) => e.id === ID && e.off) ? "turned off" : "drawn"),
        opened: { none: "the chat looked at is itself one from before every save; a page holds no answer, it asks the route again (its cards' poll, src/lib/card-controls.ts)" },
      }],
      // An extension offers the Overseer a command only with a program to answer it: proven in the integration tier.
      overseer: { provenIn: PROGRAM_PROOF, by: "server/overseer.ts" },
      mesh: [{
        seam: "server/sync/extensions.ts ExtensionSync's published list (GET /api/peer/sync/extensions, a linked computer, b, asking through the peer listener's gate): whether it names this extension",
        observe: async (env) => (await fromBPeer<{ entries: { id: string }[] }>(env, "GET", "/api/peer/sync/extensions")).entries.some((e) => e.id === ID),
        expect: (v: Entry[]) => v.some((e) => e.id === ID && !e.off),
        opened: { none: "a peer's ask is its own call each time, answered from the manifest read then by this host's one extension sync, made at the mesh's start before any save" },
      }, {
        // extensions.link-trust's proof (server/settings-proof/extensions.integration.test.ts) proves a trust turned on and off;
        // this half is the trust's tie to the approval, which on and off can't show: an extension that's off has no key to
        // propose with, and on again it is the same approval, so its trust rightly holds again.
        pending: "a link trust holds only while the extension is on as approved (server/extension-link-trust.ts approvalKey): seen only while its row reads Changed, or after Approve again, neither a value of this list",
        by: "server/extension-link-trust.ts",
      }],
    },
    // b listed in peers.json, as the Mesh page lists a peer: this host answers b's asks. The mesh world, built once, puts an
    // extension of its own on this host's list: the list is put back as it was.
    prepare: async (env) => {
      const { extensionsFile } = await import("../../extensions");
      const was = existsSync(extensionsFile()) ? readFileSync(extensionsFile(), "utf8") : null;
      await meshWorld(env);
      // The old chat, started while the extension was on (installed for it, then the list put back).
      if (!oldChat) {
        await ok(await install(env, folderOf("main")), "Install and Turn On");
        oldChat = await anOldChat(env);
      }
      if (was === null) rmSync(extensionsFile(), { force: true });
      else writeFileSync(extensionsFile(), was);
    },
  },
} satisfies Record<string, SettingBinding>;

const ADD: ActionBinding = {
  press: (env) => install(env, folderOf("main")),
  places: {
    extensions: {
      seam: "POST /api/extensions/install → server/extension-routes.ts → server/extension-loader.ts installFolder; the extension's page after it",
      arrange: async (env) => void (await gone(env)),
      observe: (_h, env) => page(env),
      before: NO_PAGE,
      after: "its page",
    },
  },
  refusals: [
    {
      // The folder changed after Review: the version Review showed no longer holds, and nothing is installed.
      what: "an install at a version Review didn't show",
      send: (env) => env.request("/api/extensions/install", json("POST", { folder: folderOf("main"), version: "not-the-reviewed-one" })),
      error: /changed/i,
    },
  ],
  confirm: asking(
    "shared/extension-questions.ts reviewTitle (Add Extension's review asks it of the folder reviewed)",
    async (env) => (await questions()).reviewTitle("install", (await review(env, { folder: folderOf("main") })).title),
    (env) => install(env, folderOf("main")),
    async (env) => (await questions()).reviewTitle("install", (await review(env, { folder: folderOf("main") })).title),
  ),
};

/** On the list, written there by hand (added outside this screen): Waiting for You, nothing served. */
async function waitingForYou(env: ProofEnv): Promise<void> {
  await gone(env);
  // Never approved here: an approval from an earlier install would serve it before the press.
  (await import("../../extension-gate")).forgetApproval(ID);
  const { extensionsFile } = await import("../../extensions");
  const folder = folderOf("main");
  writeFileSync(extensionsFile(), JSON.stringify({ version: 1, extensions: [{ id: ID, title: TITLE, folder, dist: join(folder, "dist"), needsContract: "1.20" }] }));
}
const APPROVE: ActionBinding = {
  press: async (env) => env.request(`/api/extensions/${ID}/approve`, json("POST", { version: await reviewed(env, { id: ID }) })),
  places: {
    extensions: {
      seam: "POST /api/extensions/:id/approve → server/extension-loader.ts approveExtension; the extension's page after it",
      arrange: waitingForYou,
      observe: (_h, env) => page(env),
      before: NO_PAGE,
      after: "its page",
    },
  },
  refusals: [{ what: "an approval at a version Review didn't show", send: (env) => env.request(`/api/extensions/${ID}/approve`, json("POST", { version: "not-the-reviewed-one" })), error: /changed/i }],
  confirm: asking(
    "shared/extension-questions.ts reviewTitle (Review asks it of the entry on the list)",
    async (env) => (await questions()).reviewTitle("approve", (await review(env, { id: ID })).title),
    async (env) => env.request(`/api/extensions/${ID}/approve`, json("POST", { version: await reviewed(env, { id: ID }) })),
    async (env) => (await questions()).reviewTitle("approve", (await review(env, { id: ID })).title),
  ),
};

/** Installed from a folder that is then gone: Folder Not Found, nothing served. */
async function folderGone(env: ProofEnv): Promise<void> {
  await gone(env);
  const folder = folderOf("moved-away");
  await ok(await install(env, folder), "Install and Turn On");
  rmSync(folder, { recursive: true, force: true });
}
const CHOOSE_FOLDER: ActionBinding = {
  press: async (env) => {
    const folder = folderOf("found-again");
    // The screen reviews the folder for this extension (its id named), as Choose Folder does.
    return env.request(`/api/extensions/${ID}/folder`, json("POST", { folder, version: await reviewed(env, { folder, id: ID }) }));
  },
  places: {
    extensions: {
      seam: "POST /api/extensions/:id/folder → server/extension-loader.ts chooseFolder; the extension's page after it",
      arrange: folderGone,
      observe: (_h, env) => page(env),
      before: FOLDER_GONE,
      after: "its page",
    },
  },
  refusals: [{ what: "a folder whose description names another extension", send: async (env) => {
    const other = folderOf("another");
    writeFileSync(join(other, "sova-extension.json"), JSON.stringify({ version: 1, id: "someone-else", title: "Else", needsContract: "1.20", page: "dist" }));
    return env.request(`/api/extensions/${ID}/folder`, json("POST", { folder: other, version: "x" }));
  }, error: `describes someone-else, not ${ID}` }],
  confirm: asking(
    "shared/extension-questions.ts reviewTitle (Choose Folder's review asks it of the new folder)",
    async (env) => (await questions()).reviewTitle("folder", (await review(env, { folder: folderOf("found-again"), id: ID })).title),
    async (env) => {
      const folder = folderOf("found-again");
      return env.request(`/api/extensions/${ID}/folder`, json("POST", { folder, version: await reviewed(env, { folder, id: ID }) }));
    },
    async (env) => (await questions()).reviewTitle("folder", (await review(env, { folder: folderOf("found-again"), id: ID })).title),
  ),
};

const REMOVE: ActionBinding = {
  press: (env) => env.request(`/api/extensions/${ID}`, json("DELETE", { deleteData: true })),
  places: {
    extensions: {
      seam: "DELETE /api/extensions/:id → server/extension-loader.ts removeExtension; the extension's page after it",
      arrange: async (env) => {
        await gone(env);
        await ok(await install(env, folderOf("main")), "Install and Turn On");
      },
      observe: (_h, env) => page(env),
      before: "its page",
      after: NO_PAGE,
    },
    "open-chats": {
      seam: "DELETE /api/extensions/:id, then GET /api/session-cards → server/transcript-cards-routes.ts → transcript-cards.ts sessionCardsAt: a chat started while it was installed lists it as gone, so its earlier cards say it's no longer installed",
      arrange: async (env) => {
        await gone(env);
        await ok(await install(env, folderOf("main")), "Install and Turn On");
        return anOldChat(env);
      },
      observe: (path, env) => oldCards(env, path as string),
      before: "drawn",
      after: "no longer installed",
    },
  },
  refusals: [{ what: "removing one that isn't on the list", send: (env) => env.request("/api/extensions/not-installed", json("DELETE", {})), error: "No such extension." }],
  confirm: asking(
    "shared/extension-questions.ts removeQuestion (Remove asks it of the row's title)",
    async (env) => (await questions()).removeQuestion(((await (await env.request("/api/extensions/installed")).json()) as { rows: { id: string; title: string }[] }).rows.find((r) => r.id === ID)!.title),
    (env) => env.request(`/api/extensions/${ID}`, json("DELETE", { deleteData: true })),
    async (env) => (await questions()).removeQuestion(((await (await env.request("/api/extensions/installed")).json()) as { rows: { id: string; title: string }[] }).rows.find((r) => r.id === ID)!.title),
  ),
  parts: { "confirm-button": { by: "confirm", note: "Remove in its question is the press the question ends in" } },
};

/**
 * Let it link computers without asking, saved as its switch saves it (POST /api/extensions/:id/link-trust { on }), this
 * extension on as approved first. Its place, a link its program proposes, needs a program: proven in the integration
 * tier, on the extension there that has one (bindings/extensions-program.test.helper.ts LINK_TRUST, the same route).
 */
const LINK_TRUST: SettingBinding<Record<string, unknown>> = {
  values: [{ [ID]: true }, {}],
  save: async (v, env) => {
    if (!(await listed(env))) await ok(await install(env, folderOf("main")), "Install and Turn On");
    await ok(await env.request(`/api/extensions/${ID}/on`, json("POST", {})), "Turn On");
    return env.request(`/api/extensions/${ID}/link-trust`, json("POST", { on: ID in v }));
  },
  places: { mesh: { provenIn: PROGRAM_PROOF, by: "server/mesh/index.ts" } },
};

/** An extension that asks to refuse edits, as an entry of the list naming a program of the person's own. */
const GUARD = "proof-guard";
/**
 * Let it refuse edits, saved as its switch saves it (off, so no list read probes a program: the choice stands either way)
 *  (POST /api/extensions/:id/edits { on }), on an extension that asks
 * to, approved from the list first. Its place is who a chat's edit is asked of: editGuards, read at each edit.
 */
const EDITS: SettingBinding<Record<string, unknown>> = {
  values: [{ [GUARD]: true }, {}],
  prepare: async (env) => {
    const { extensionsFile } = await import("../../extensions");
    const doc = existsSync(extensionsFile()) ? (JSON.parse(readFileSync(extensionsFile(), "utf8")) as { version: 1; extensions: Entry[] }) : { version: 1 as const, extensions: [] };
    if (doc.extensions.some((e) => e.id === GUARD)) return;
    const entry = { id: GUARD, title: "Proof Guard", api: "http://127.0.0.1:1", asks: ["edit"], needsContract: "1.32", off: true };
    writeFileSync(extensionsFile(), JSON.stringify({ ...doc, extensions: [...doc.extensions, entry] }));
    await ok(await env.request(`/api/extensions/${GUARD}/approve`, json("POST", { version: await reviewed(env, { id: GUARD }) })), "Approve");
  },
  save: (v, env) => env.request(`/api/extensions/${GUARD}/edits`, json("POST", { on: !(GUARD in v) })),
  places: {
    "open-chats": {
      seam: "server/edit-ask-live.ts editGuards: the extensions a chat's edit is asked of, read at each edit",
      observe: async () => (await import("../../edit-ask-live")).editGuards().some((g) => g.id === GUARD),
      expect: (v) => !(GUARD in v),
      opened: { none: "an edit asks the server each time; a chat holds only whether anything is to be asked" },
    },
  },
};

/**
 * Development mode, saved as its switch saves it (POST /api/extensions/:id/dev { on }), the extension installed again
 * first: on, as approved now. Each place makes its own act, and leaves the extension as it found it.
 */
const DEV_MODE: SettingBinding<Record<string, unknown>> = {
  values: [{ [ID]: true }, {}],
  save: async (v, env) => {
    await ok(await install(env, folderOf("main")), "Install and Turn On");
    return env.request(`/api/extensions/${ID}/dev`, json("POST", { on: ID in v }));
  },
  places: {
    extensions: {
      seam: "server/extension-loader.ts loaderPass → acceptEdits: an edit to its page, read by the next pass; its row (GET /api/extensions/installed) after it",
      observe: async (env) => {
        const { loaderPass } = await import("../../extension-loader");
        const index = join(root!, "main", "dist", "index.html");
        const state = async () => ((await (await env.request("/api/extensions/installed")).json()) as { rows: { id: string; state: string }[] }).rows.find((r) => r.id === ID)?.state;
        writeFileSync(index, `${PAGE}<!-- an edit -->`);
        await loaderPass();
        const after = await state();
        writeFileSync(index, PAGE);
        await loaderPass();
        return after === "changed" ? "waits for approval" : after === "running" ? "live" : `${after}`;
      },
      expect: (v) => (ID in v ? "live" : "waits for approval"),
      opened: { none: "the pass reads the mode at each pass, and an edit is judged by the pass that finds it" },
    },
    "open-chats": {
      seam: "server/extension-dev-tool.ts devExtensionsHere over server/extension-dev.ts devExtensions, as a chat asks at each message: whether a chat working in its folder is offered extension_dev",
      observe: async () => {
        const { devExtensionsHere } = await import("../../extension-dev-tool");
        const { devExtensions } = await import("../../extension-dev");
        const chat = { cwd: folderOf("main"), state: () => ({ latest: () => undefined }) } as unknown as Parameters<typeof devExtensionsHere>[0];
        return devExtensionsHere(chat, devExtensions()).some((d) => d.id === ID);
      },
      expect: (v) => ID in v,
      opened: { none: "an open chat holds no answer: it asks again at its next message, from the file as it is then" },
    },
    mesh: {
      seam: "server/extension-link-trust.ts setLinkTrust (POST /api/extensions/:id/link-trust { on: true }): whether it can be let to link computers without asking",
      observe: async (env) => {
        const res = await env.request(`/api/extensions/${ID}/link-trust`, json("POST", { on: true }));
        if (res.ok) await ok(await env.request(`/api/extensions/${ID}/link-trust`, json("POST", { on: false })), "off again");
        return res.ok ? "allowed" : ((await res.json()) as { error: string }).error;
      },
      expect: (v) => (ID in v ? "Development mode is on, so this extension can't link computers without asking. Nothing was changed." : "allowed"),
      opened: { none: "the switch asks the mode at each press; turning the mode on takes back a trust given before (server/extension-dev.test.ts)" },
    },
  },
  malformed: [{ body: { on: "yes" }, error: "Expected {on: true | false}.", send: (body, env) => env.request(`/api/extensions/${ID}/dev`, json("POST", body)) }],
};

export const EXTENSIONS_BINDINGS = {
  ...INSTALLED,
  "extensions.add": ADD,
  "extensions.approve": APPROVE,
  "extensions.choose-folder": CHOOSE_FOLDER,
  "extensions.remove": REMOVE,
  "extensions.program": PROGRAM,
  "extensions.link-trust": LINK_TRUST,
  "extensions.edits": EDITS,
  "extensions.dev-mode": DEV_MODE,
};
