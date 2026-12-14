// New Session Tab Demo, the program: answers Sova's New Session place (ext-contract-v1.23) with the tab
// the dialog draws. Node builtins only.
//
// What the tab says is read on each ask from $SOVA_EXTENSION_DATA_DIR/tab.json, so a test can point it at
// another host without a new approval (the data folder is not part of what you approve):
//   {"label": "Demo Box", "host": "peer-id", "route": "new-session", "icon": "wrench", "off": false}
// No file: a "Demo Tab" on whatever Host is chosen.
import { readFileSync, realpathSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.PORT);
const DATA = process.env.SOVA_EXTENSION_DATA_DIR ?? "";

/** The answer to GET /api/screens/new-session: `{tab}`, or `{}` for no tab this time. */
export function tabAnswer(file = join(DATA, "tab.json")) {
  let cfg = {};
  try {
    cfg = JSON.parse(readFileSync(file, "utf8")) ?? {};
  } catch {
    // no file, or not JSON: the defaults
  }
  if (cfg.off === true) return {};
  const tab = { label: typeof cfg.label === "string" ? cfg.label : "Demo Tab", icon: typeof cfg.icon === "string" ? cfg.icon : "wrench", route: typeof cfg.route === "string" ? cfg.route : "new-session" };
  if (typeof cfg.host === "string" && cfg.host) tab.host = cfg.host;
  return { tab };
}

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

/** Run as the program, not imported (a test imports tabAnswer): compared as real paths, since Node resolves a symlinked
    folder for the module but not for argv[1]. */
const isMain = () => {
  try {
    return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};

if (isMain()) {
  createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (path === "/api/health") return json(res, 200, { ok: true });
    if (req.method === "GET" && path === "/api/screens/new-session") return json(res, 200, tabAnswer());
    json(res, 404, { error: "Not found" });
  }).listen(PORT, "127.0.0.1", () => console.log(`ns-tab-demo on 127.0.0.1:${PORT}`));
}
