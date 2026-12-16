// Client Tabs, the program. It answers Sova's place at the top of the session list (ext-contract-v1.25): a tab per
// client, a button to its own page, and a small drawing. The page writes one label, `client`, on a session through
// this program; Sova filters the list by that label itself, so nothing is asked per session. Node builtins only.
//
// The clients come from $SOVA_EXTENSION_DATA_DIR/clients.json, read on each ask, so an edit needs no restart and no
// new approval:  [{"id": "acorn", "name": "Acorn"}, …].  No file: the two made-up ones below.
import { readFileSync, realpathSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.PORT);
const SOVA = process.env.SOVA_URL ?? "";
const KEY_FILE = process.env.SOVA_EXTENSION_KEY_FILE ?? "";
const DATA = process.env.SOVA_EXTENSION_DATA_DIR ?? "";
const ID = process.env.SOVA_EXTENSION_ID || "client-tabs";
const KEY = "client";
const DAY_MS = 24 * 3600 * 1000;
/** How far back the drawing looks, and the sessions it draws per client at most (its data has room for 16 KB). */
const DAYS = 14;
const DOTS = 40;

const MADE_UP = [
  { id: "acorn", name: "Acorn" },
  { id: "birch", name: "Birch" },
];

/** The clients file, its bad entries left out. `all` and `none` are this sample's own option ids. */
export function readClients(file = join(DATA, "clients.json")) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return MADE_UP;
  }
  const good = (c) => /^[a-z0-9][a-z0-9-]{0,31}$/.test(c?.id) && c.id !== "all" && c.id !== "none" && typeof c.name === "string" && c.name.trim().length > 0;
  return (Array.isArray(raw) ? raw : []).filter(good).map((c) => ({ id: c.id, name: c.name.trim().slice(0, 24).trim() }));
}

/** The answer to GET /api/screens/list-top. `rows` are this computer's sessions with their client (listSessions). */
export function listTopAnswer(clients, rows, now = Date.now()) {
  if (!clients.length) return { controls: [] }; // nothing to show: no controls, no filter
  const label = { key: KEY };
  const options = [
    // First, so it is never cut: the option without `show` is what Show All chooses.
    { id: "all", label: "All" },
    ...clients.map((c) => ({ id: c.id, label: c.name, show: { label, is: [c.id] } })),
    { id: "none", label: "None", show: { label, is: [], unlabelled: "all" } },
  ];
  const controls = [
    // Sova takes 5 tabs, but past about four short ones the last are out of sight. A menu takes up to 32 options.
    { kind: options.length > 4 ? "menu" : "tabs", id: "client", label: "Client", options },
    { kind: "button", label: "Sort Sessions", icon: "folder", open: "" },
  ];
  // What tabs can't say: how recently each client's sessions were used.
  const lately = clients.map((c) => ({
    ...c,
    days: rows
      .filter((r) => r.client === c.id)
      .map((r) => Math.round(((now - r.at) / DAY_MS) * 10) / 10)
      .filter((d) => d <= DAYS)
      .sort((a, b) => a - b)
      .slice(0, DOTS),
  }));
  if (lately.some((c) => c.days.length)) {
    controls.push({ kind: "view", label: "When each client was last worked on", view: "views/clients.tsx", height: Math.min(240, 24 + 32 * clients.length), data: { days: DAYS, clients: lately } });
  }
  // No `refresh`: Sova asks again when the list changes, and a written label is a change.
  return { controls };
}

/** A call to Sova with this extension's key, read each time: Sova may replace the key. */
async function sova(path, body) {
  const res = await fetch(`${SOVA}${path}`, {
    method: body ? "POST" : "GET",
    headers: { "x-sova-token": readFileSync(KEY_FILE, "utf8").trim(), ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(body ? 10_000 : 1500), // Sova waits 2 s for the list-top answer
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

let known = [];
/** This computer's open sessions with their client. The last ones read when Sova is slow, so the drawing stays. */
async function listSessions() {
  try {
    const r = await sova(`/api/sessions?scope=open&labels=${ID}:${KEY}`);
    // A helper's session has no client of its own: Sova gives it its parent's.
    if (r.status === 200) known = r.body.filter((s) => !s.workerSession).map((s) => ({ id: s.id, title: s.title, cwd: s.cwd, at: Date.parse(s.lastActiveAt), client: s.labels?.[ID]?.[KEY] ?? null }));
  } catch {
    // keep what was read last
  }
  return known;
}

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

async function readBody(req) {
  let text = "";
  for await (const chunk of req) if ((text += chunk).length > 10_000) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function answer(req, res) {
  const path = new URL(req.url ?? "/", "http://x").pathname;
  if (path === "/api/health") return json(res, 200, { ok: true });
  if (req.method === "GET" && path === "/api/screens/list-top") return json(res, 200, listTopAnswer(readClients(), await listSessions()));
  // The page's own two calls.
  if (req.method === "GET" && path === "/api/sort") return json(res, 200, { clients: readClients(), sessions: await listSessions() });
  if (req.method === "POST" && path === "/api/sort") {
    // JSON only: a page of another site can't send that type here without asking first.
    if (!String(req.headers["content-type"]).startsWith("application/json")) return json(res, 415, { error: "Send JSON." });
    const b = await readBody(req);
    if (typeof b?.id !== "string" || !(b.client === null || readClients().some((c) => c.id === b.client))) return json(res, 400, { error: "Expected { id, client }." });
    const r = await sova("/api/sessions/labels", { id: b.id, labels: { [KEY]: b.client } });
    return json(res, r.status, r.body);
  }
  json(res, 404, { error: "Not found" });
}

/** Run as the program, not imported: compared as real paths, since Node resolves a symlinked folder for the module
    but not for argv[1]. */
const isMain = () => {
  try {
    return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};

if (isMain()) {
  createServer((req, res) => {
    answer(req, res).catch((err) => json(res, 502, { error: `Sova didn't answer: ${err?.message ?? err}` }));
  }).listen(PORT, "127.0.0.1", () => console.log(`${ID} on 127.0.0.1:${PORT}`));
}
