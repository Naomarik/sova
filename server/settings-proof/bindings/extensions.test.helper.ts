/**
 * Settings → Extensions, proven (shared/settings/extensions.ts). Saved and pressed the way the screen does, through
 * its routes (server/extension-routes.ts): an extension not on the list is added as Add Extension adds it (Review's
 * POST /api/extensions/inspect for its version, then POST /api/extensions/install), and turned on or off with POST
 * /api/extensions/:id/on|off; Approve and Choose Folder review the entry or the folder first, as the screen does. The
 * extension is a folder with a description and a page and no program, so nothing starts a program. The place proven
 * is the extension's own page at /ext/<id>/ (server/app.ts): served while it is on as approved, "Unknown extension"
 * otherwise. Product modules are imported when a place first acts, after the test file set the scratch agent dir.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scratchRoot } from "../../test-scratch";
import type { ActionBinding, ProofEnv, SettingBinding } from "../engine.test.helper";
import { json } from "../harness.test.helper";

const ID = "proof-ext";
const TITLE = "Proof Extension";
const PAGE = "<!doctype html><title>Proof Extension</title>";

/** An extension's folder: its description and its page, no program. Outside the agent dir, as a user's folder is. */
let root: string | undefined;
function folderOf(name: string, title = TITLE): string {
  root ??= scratchRoot("sova-proof-ext-");
  const folder = join(root, name);
  mkdirSync(join(folder, "dist"), { recursive: true });
  writeFileSync(join(folder, "dist", "index.html"), PAGE);
  writeFileSync(join(folder, "sova-extension.json"), JSON.stringify({ version: 1, id: ID, title, needsContract: "1.20", page: "dist" }));
  return folder;
}

const ok = async (res: Response, what: string): Promise<Response> => {
  if (!res.ok) throw new Error(`${what} was refused (${res.status}): ${await res.clone().text()}`);
  return res;
};
/** Review: the version the screen shows, for a folder or for an entry on the list. */
async function reviewed(env: ProofEnv, body: { folder: string; id?: string } | { id: string }): Promise<string> {
  const r = (await (await ok(await env.request("/api/extensions/inspect", json("POST", body)), "Review")).json()) as { ok: boolean; review?: { version: string }; reason?: string };
  if (!r.ok || !r.review) throw new Error(`Review can't read it: ${r.reason}`);
  return r.review.version;
}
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
      extensions: {
        seam: "server/app.ts GET /ext/:id/* (findExtension, re-read per request): the extension's page",
        observe: page,
        expect: (v: Entry[]) => (v.some((e) => e.id === ID && !e.off) ? "its page" : NO_PAGE),
        // A browser tab on its page asks again with its next request, and gets what is in force then.
        opened: { none: "a page asks the server at each request; nothing it holds from before the save serves the extension" },
      },
      "new-chats": { pending: "the cards a chat started after the change can use (server/transcript-cards.ts)" },
      "open-chats": { pending: "an earlier card of an extension that's off says it's no longer installed (server/transcript-cards-routes.ts)" },
      overseer: { pending: "the extension commands the Overseer may call (server/overseer-ext-tools.ts)" },
      mesh: { pending: "linked computers list this computer's extensions (server/sync/extensions.ts)" },
    },
  },
} satisfies Record<string, SettingBinding>;

const QUESTION_IN_COMPONENT = { pending: "its question is src/lib/extensions-settings.ts's; the dialog that asks it, and presses only on yes, lives in src/components/ExtensionsSettings.tsx" };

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
  confirm: QUESTION_IN_COMPONENT,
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
  confirm: QUESTION_IN_COMPONENT,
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
  confirm: QUESTION_IN_COMPONENT,
};

const REMOVE: ActionBinding = {
  press: (env) => env.request(`/api/extensions/${ID}`, json("DELETE", {})),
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
    "open-chats": { pending: "its old cards say it's no longer installed (server/transcript-cards-routes.ts)" },
  },
  refusals: [{ what: "removing one that isn't on the list", send: (env) => env.request("/api/extensions/not-installed", json("DELETE", {})), error: "No such extension." }],
  confirm: QUESTION_IN_COMPONENT,
  parts: { "confirm-button": { pending: "the press its question ends in: waits with its confirmation" } },
};

export const EXTENSIONS_BINDINGS = {
  ...INSTALLED,
  "extensions.add": ADD,
  "extensions.approve": APPROVE,
  "extensions.choose-folder": CHOOSE_FOLDER,
  "extensions.remove": REMOVE,
};
