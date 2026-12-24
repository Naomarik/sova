// A small good extension, and the same with one thing changed: what the check's tests read and run.
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const DESCRIPTION = {
  version: 1,
  id: "notes",
  title: "Notes",
  needsContract: "1.32",
  page: "page",
  backend: { run: ["node", "server.mjs"] },
  commands: [{ name: "add", label: "Add Note" }],
  screens: ["session-tab"],
  cards: [{ name: "ask", title: "Ask", draws: "buttons", answer: "at-once", toolkit: 1 }],
  modes: ["modes/note-keeper"],
  asks: ["edit"],
};

/** Keeps its notes in its data folder, and says nothing of where it runs. */
export const SERVER = `import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
const file = join(process.env.SOVA_EXTENSION_DATA_DIR, "notes.json");
if (!existsSync(file)) writeFileSync(file, '["first"]');
/* START */
const answers = {
  "/api/health": () => ({ ok: true }),
  "/api/notes": () => JSON.parse(readFileSync(file, "utf8")),
  "/api/screens/session-tab": () => ({}),
  "/api/asks/edit": () => ({ paths: [] }),
  /* ANSWERS */
};
createServer((req, res) => {
  const answer = answers[new URL(req.url, "http://x").pathname];
  res.writeHead(answer ? 200 : 404, { "content-type": "application/json" });
  res.end(JSON.stringify(answer ? answer() : { error: "Not found" }));
}).listen(Number(process.env.PORT), "127.0.0.1");
`;

export const MODE = `---
description: Keeps notes
tools: [{"name": "note", "description": "Adds a note", "command": ["node", "./note.mjs"]}]
---
Keep notes.
`;

export type Files = Record<string, string>;
export const GOOD: Files = {
  "sova-extension.json": JSON.stringify(DESCRIPTION, null, 2),
  "server.mjs": SERVER,
  "page/index.html": '<!doctype html>\n<link rel="stylesheet" href="/design/tokens.css">\n<a href="https://example.com/help">Help</a>\n<script type="module" src="page.js"></script>\n',
  "page/page.js": 'const rows = await (await fetch("api/notes")).json();\ndocument.body.append(rows.join());\n',
  "modes/note-keeper/MODE.md": MODE,
  "modes/note-keeper/note.mjs": "console.log(process.env.SOVA_PROJECT_ROOT);\n",
  "README.md": "Install it from a folder such as /home/you/notes.\n",
};
export const described = (change: Record<string, unknown>): Files => ({ "sova-extension.json": JSON.stringify({ ...DESCRIPTION, ...change }, null, 2) });
/** The good program with a line at its start, and answers of its own. */
export const program = (start: string, answers = ""): Files => ({ "server.mjs": SERVER.replace("/* START */", () => start).replace("/* ANSWERS */", () => answers) });

export const base = realpathSync(mkdtempSync(join(tmpdir(), "ext-check-")));
let n = 0;
export function put(folder: string, files: Files): void {
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, rel)), { recursive: true });
    writeFileSync(join(folder, rel), text);
  }
}
export function folderOf(files: Files): string {
  const folder = join(base, `f${++n}`);
  put(folder, files);
  return folder;
}
/** The good extension with `files` changed. */
export const extension = (files: Files = {}): string => folderOf({ ...GOOD, ...files });
