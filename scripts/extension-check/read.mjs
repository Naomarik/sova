// What an extension's folder says, with nothing run: its description by Sova's own rules, and its files' text. A finding
// is `{file, line?, what, fix}`: what ties the extension to one place or loses work, and what to do.
import { readFileSync, realpathSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { cantApprove, codeFoldersOf, codeReadNow, EXTENSION_DESCRIPTION, linkLeads, skippedPart, whole } from "../../server/extension-fingerprint.ts";
import { commandsLeftOut, declaredMode, describeFolder, modeFoldersOf, modeSteps } from "../../server/extension-folder.ts";
import { contractTooNew, parseContract } from "../../shared/extension-loader.ts";
import { copied, reachesOut } from "./copies.mjs";
import { LOOK, placeSaid, placesFor } from "./places.mjs";

const TEXT_MAX = 8 * 1024 * 1024;
/** Lines named per file and kind of finding; the rest are counted. */
const LINES_MAX = 3;
/** Names a guide's example uses for "you": no one's computer. */
const EXAMPLE_NAMES = new Set(["you", "your-name", "yourname", "me", "user", "username", "name", "someone", "example", "demo"]);
const HOME_PATH = /(?<![\w.~@-])(?:\/(?:home|Users)|[A-Za-z]:[\\/]+Users)[\\/]+(\w(?:[\w.-]*[\w-])?)|(?<![\w./~@-])\/root\//g;
/** The first keys whose older Sova refuses the whole description, where Sova itself doesn't say so (it does of modes and asks). */
const KEYS_SINCE = { reads: [1, 21], records: [1, 22] };
/** Notes and addresses named in one; the rest are counted. */
const NAMED_MAX = 6;

/** An outside address a page loads by itself: never a link someone presses, a namespace or a comment's reference. */
const OUTSIDE = String.raw`(?:https?:|wss?:)?\/\/(?!\/)[^\s"'\`<>)]+`;
const LOADS = {
  html: [
    new RegExp(String.raw`<(?:script|img|iframe|frame|embed|video|audio|source|track|input|image|use)\b[^>]*?\s(?:src|srcset|poster|href|xlink:href)\s*=\s*["']?\s*(${OUTSIDE})`, "gi"),
    new RegExp(String.raw`<object\b[^>]*?\sdata\s*=\s*["']?\s*(${OUTSIDE})`, "gi"),
    // A `link` that only names an address (canonical, alternate, author) loads nothing.
    new RegExp(String.raw`<link\b(?=[^>]*\srel\s*=\s*["']?[^"'>]*(?:stylesheet|icon|preload|prefetch|modulepreload|manifest))[^>]*?\shref\s*=\s*["']?\s*(${OUTSIDE})`, "gi"),
  ],
  css: [new RegExp(String.raw`url\(\s*["']?\s*(${OUTSIDE})`, "gi"), new RegExp(String.raw`@import\s+["'](${OUTSIDE})`, "gi")],
  js: [
    new RegExp(String.raw`(?:\bfrom|\bimport)\s*\(?\s*["'\`](${OUTSIDE})`, "g"),
    new RegExp(String.raw`\b(?:fetch|importScripts|sendBeacon|WebSocket|EventSource|Worker|SharedWorker|Audio)\s*\(\s*["'\`](${OUTSIDE})`, "g"),
    new RegExp(String.raw`\.(?:src|srcset|poster)\s*=\s*["'\`](${OUTSIDE})`, "g"),
  ],
};
LOADS.html.push(...LOADS.css, ...LOADS.js);
const loadsOf = (file) => (/\.(html?|svg|vue|svelte)$/i.test(file) ? LOADS.html : /\.(css|scss|less)$/i.test(file) ? LOADS.css : /\.([cm]?[jt]sx?)$/i.test(file) ? [...LOADS.js, ...LOADS.html.slice(0, 5)] : []);

/** Any other address in a page's files. The SVG and XHTML names under www.w3.org are no address anyone asks. */
const ADDRESS = /(?:\b(?:https?|wss?):\/\/|(?<=["'`])\/\/(?=[\w-]+\.))(?!www\.w3\.org\/)[^\s"'`<>)]+/g;

/** `text` with its comments blanked and its lines kept: what stands in one loads nothing. */
function withoutComments(file, text) {
  const blank = (m) => m.replace(/[^\n]/g, " ");
  const html = /\.(html?|svg|vue|svelte)$/i.test(file);
  const code = (html ? text.replace(/<!--[\s\S]*?-->/g, blank) : text).replace(/(?<=^|[\s;{}(),])\/\*[\s\S]*?\*\//g, blank);
  return /\.css$/i.test(file) ? code : code.replace(html ? /(?<=^[ \t]*)\/\/.*/gm : /(?<=^|[\s;{}(),])\/\/.*/gm, blank);
}

/** The line a description's key is on, for a reason that names one. */
function lineOfKey(text, key) {
  if (!key) return undefined;
  const i = text.split("\n").findIndex((l) => l.includes(`"${key.split(".").at(-1)}"`));
  return i < 0 ? undefined : i + 1;
}

const LEFT_OUT = "Correct it or take it out: whoever installs the extension gets it without this.";

/** The line of the command at `at` in the list: where its name stands. The key's, for one with none or an earlier one's. */
function lineOfCommand(text, commands, at) {
  const lines = text.split("\n");
  const from = lineOfKey(text, "commands") ?? 1;
  const name = commands[at]?.name;
  if (typeof name !== "string" || commands.findIndex((c) => c?.name === name) !== at) return from;
  const i = lines.findIndex((l, n) => n >= from - 1 && l.includes(JSON.stringify(name)));
  return i < 0 ? from : i + 1;
}

/** The description by the rules Sova reads a folder with, no list of installed ones beside it. */
export function readDescribed(folder) {
  const findings = [];
  const read = describeFolder(folder, { taken: () => null, shadowing: () => new Set() });
  let text = "";
  try {
    text = readFileSync(join(folder, EXTENSION_DESCRIPTION), "utf8");
  } catch {
    // the reading says so
  }
  const at = (key) => ({ file: EXTENSION_DESCRIPTION, line: lineOfKey(text, key) });
  if (!read.ok) {
    const key = /can't be used: (\w+)/.exec(read.reason)?.[1] ?? /key Sova doesn't know: (.+)\.$/.exec(read.reason)?.[1] ?? /^Its (page|program|mode) is in/.exec(read.reason)?.[1]?.replace("program", "backend").replace("mode", "modes");
    findings.push({ ...at(key ?? "needsContract"), what: `Sova refuses the extension: ${read.reason}`, fix: "Nothing of it can be added until this is right." });
    return { described: null, findings };
  }
  const { entry, leftOut } = read.described;
  const commands = commandsLeftOut(entry.commands);
  for (const what of leftOut) {
    const command = commands.find((c) => c.said === what);
    if (command) {
      findings.push({ file: EXTENSION_DESCRIPTION, line: lineOfCommand(text, entry.commands, command.at), what: `Sova leaves out ${what}`, fix: LEFT_OUT });
      continue;
    }
    const key = ["commands", "screens", "cards", "drawings", "records", "modes", "asks"].find((k) => new RegExp(`\\b${k.replace(/s$/, "")}`).test(what)) ?? (/menu/.test(what) ? "commands" : undefined);
    findings.push({ ...at(key), what: `Sova leaves out ${what}`, fix: LEFT_OUT });
  }
  for (const [key, since] of Object.entries(KEYS_SINCE)) if (entry[key] !== undefined && contractTooNew(since, parseContract(read.described.needs))) findings.push({ ...at("needsContract"), what: `needsContract is ${read.described.needs}, and the key ${key} came with ${since.join(".")}`, fix: `Name ${since.join(".")} or later: a Sova before it refuses the whole extension for the key, and doesn't say that it is too old.` });
  // What approval refuses only once it has read every file: a link out of a mode, too many files, too large a mode.
  const refused = cantApprove(codeReadNow(codeFoldersOf(entry)).code);
  if (refused) findings.push({ file: ".", what: refused, fix: "Sova never turns it on like this." });
  for (const rel of modeFoldersOf(entry)) {
    if ("kind" in declaredMode(folder, rel)) continue; // left out above
    const mode = whole(modeSteps(entry.id, folder, rel, join(folder, "data")));
    if ("kind" in mode && !refused) findings.push({ file: rel, what: `Sova can't use the mode ${mode.id}: ${mode.error}`, fix: "Put what it needs in its folder, and keep that small." });
  }
  return { described: read.described, findings };
}

/** A file people read and nothing runs: a path in it is an example, or the author's own note. A mode's own text is read by its agent. */
const PROSE = /(^|\/)(README|LICEN[CS]E|NOTICE|CHANGELOG|CONTRIBUTING|AUTHORS|(Docker|Container)file(\.[\w-]+)?)$|\.(md|markdown|rst|adoc|txt)$/i;

/**
 * Paths into this computer, links that lead out, and what the page loads from outside. `notes`: addresses that only may be
 * loaded, and paths in what only people read. `notRead`: what approval doesn't cover, or isn't text. `late`: the first file it
 * had no more time for.
 */
export function readFiles(folderIn, entry, ms = LOOK.ms) {
  const until = Date.now() + ms;
  let late = null;
  const findings = [];
  const notRead = new Set();
  const addresses = [];
  const examples = [];
  const folder = resolve(folderIn);
  const real = realpathSync(folder);
  const places = placesFor(folder);
  const page = entry?.dist ? relative(folder, entry.dist).split(sep).join("/") : null;
  const modes = entry ? modeFoldersOf(entry) : [];
  for (const { rel, kind, size, to } of copied(real).entries) {
    if (Date.now() > until) {
      late = rel;
      break;
    }
    const skipped = skippedPart(rel.split("/")) !== null || rel.endsWith(".log");
    if (kind === "link") {
      const leads = linkLeads(join(folder, rel), { top: real });
      const out = reachesOut(real, rel);
      if (skipped && !out) continue;
      if (leads === "out" || (leads === "gone" && out && ![folder, real].some((f) => to === f || to.startsWith(f + sep)))) findings.push({ file: rel, what: `is a link out of what travels with the extension, to ${to}`, fix: "Put the files themselves in the folder: somewhere else, the link leads nowhere." });
      else if (leads === "gone" && !out) findings.push({ file: rel, what: `is a link to ${to}, where there is nothing`, fix: "Take it out, or put the file there." });
      else if (isAbsolute(to)) findings.push({ file: rel, what: `is a link by this folder's full path, ${to}`, fix: "Make it a relative link: after a move, this one leads to the old place." });
      continue;
    }
    if (skipped) {
      const parts = rel.split("/");
      const top = parts.findIndex((_, i) => skippedPart(parts.slice(0, i + 1)) !== null) + 1;
      notRead.add(top && (top < parts.length || kind === "folder") ? `${parts.slice(0, top).join("/")}/` : rel);
      if (kind !== "file" || !rel.startsWith("data/") || size > TEXT_MAX) continue;
      if ([...places(readFileSync(join(folder, rel), "latin1"))].some((p) => p.kind === "own")) findings.push({ file: rel, what: "names this folder by its full path", fix: "After a move this folder isn't there. What the program keeps belongs in SOVA_EXTENSION_DATA_DIR, not in the extension's folder." });
      continue;
    }
    if (kind === "closed") notRead.add(`${rel}/`);
    if (kind !== "file") continue;
    const bytes = size > TEXT_MAX ? null : readFileSync(join(folder, rel));
    if (bytes === null || bytes.subarray(0, 8192).includes(0)) {
      notRead.add(rel);
      continue;
    }
    const file = { rel, text: bytes.toString("utf8") };
    const lines = file.text.split("\n");
    const found = new Map();
    const say = (kind, i, what, fix) => {
      if (!found.has(kind)) found.set(kind, { fix, at: [] });
      const f = found.get(kind);
      if (f.at.at(-1)?.line !== i + 1) f.at.push({ line: i + 1, what });
    };
    const prose = PROSE.test(rel) && !modes.some((m) => rel.startsWith(`${m}/`));
    const inPage = page !== null && (page === "" || file.rel.startsWith(`${page}/`));
    const loads = inPage ? loadsOf(file.rel) : [];
    lines.forEach((line, i) => {
      const here = line.includes("/") || line.includes("%") || line.includes("\\") ? [...places(Buffer.from(line).toString("latin1"), false)] : [];
      const own = here.find((p) => p.kind === "own");
      const yours = here.find((p) => p.kind === "home");
      const other = here.find((p) => p.kind === "other");
      // With nothing after the name, a page may mean a route of its own: /home/notes.
      const at = own ? null : (yours?.path ?? [...line.matchAll(HOME_PATH)].find((m) => !EXAMPLE_NAMES.has((m[1] ?? "").toLowerCase()) && !(inPage && !/[\\/]/.test(line[m.index + m[0].length] ?? "")))?.[0]);
      const home = at && `names a home folder, ${at.replace(/[\\/]+$/, "")}`;
      if (prose) {
        const what = own ? "names this folder by its full path" : home || (other && `names ${placeSaid(other)}`);
        if (what) examples.push(`${rel}:${i + 1} ${what}`);
      } else if (own) say("own", i, "names this folder by its full path", "Work it out where it runs: import.meta.url in a program, SOVA_MODE_DIR in a mode's tool. After a move this folder isn't there.");
      else if (home) say("home", i, home, "No other computer has it. Keep files in SOVA_EXTENSION_DATA_DIR, and take the rest from what Sova hands the program.");
      else if (other) say("other", i, `names ${placeSaid(other)}`, "Another computer may not have it. Keep files in SOVA_EXTENSION_DATA_DIR, and take the rest from what Sova hands the program or the user sets.");
    });
    // Over the whole text: a tag often spans lines.
    const text = loads.length ? withoutComments(file.rel, file.text) : "";
    const lineAt = (i) => text.slice(0, i).split("\n").length;
    const loaded = loads.flatMap((re) => [...text.matchAll(re)]).sort((a, b) => a.index - b.index);
    const named = new Set(loaded.map((m) => m[1]));
    for (const m of text.matchAll(ADDRESS)) if (!named.has(m[0]) && named.add(m[0])) addresses.push(`${m[0].slice(0, 120)} (${file.rel}:${lineAt(m.index)})`);
    for (const m of loaded) say("outside", lineAt(m.index + m[0].length) - 1, `loads ${m[1].slice(0, 120)}`, "Put the file in the page's folder, use Sova's own under /design/, or ask your program at api/: without that address the page breaks.");
    for (const { at, fix } of found.values()) {
      for (const { line, what } of at.slice(0, LINES_MAX)) findings.push({ file: file.rel, line, what, fix });
      if (at.length > LINES_MAX) findings.push({ file: file.rel, what: `does the same on ${at.length - LINES_MAX} more lines`, fix: "" });
    }
  }
  const some = (list) => `${list.slice(0, NAMED_MAX).join(", ")}${list.length > NAMED_MAX ? ` and ${list.length - NAMED_MAX} more` : ""}`;
  const notes = [];
  if (addresses.length) notes.push(`Its page's files name addresses outside it: ${some(addresses)}. Right for a link someone presses. What the page loads from one is missing without that address.`);
  if (examples.length) notes.push(`What only people read names places of one computer: ${some(examples)}. Right for an example.`);
  return { findings, notes, notRead: [...notRead].sort(), late };
}

/** The names a description declares, whatever else is wrong with it: what old chats and cards go on naming. */
function namesIn(folder) {
  const d = JSON.parse(readFileSync(join(folder, EXTENSION_DESCRIPTION), "utf8"));
  const named = (list) => (Array.isArray(list) ? list.map((x) => x?.name).filter((n) => typeof n === "string") : []);
  const out = { id: d?.id, command: named(d?.commands), card: named(d?.cards), drawing: named(d?.drawings), mode: [], tools: new Map() };
  for (const rel of modeFoldersOf({ ...d, folder })) {
    const id = basename(resolve(folder, rel));
    out.mode.push(id);
    const mode = declaredMode(folder, rel);
    if (!("kind" in mode)) out.tools.set(id, { rel, names: (mode.parsed.tools ?? []).map((t) => t.name) });
  }
  return out;
}

/** What the last release named that this one doesn't. Throws when the last release can't be read. */
export function readLast(folder, last) {
  const was = namesIn(last);
  if (typeof was.id !== "string") throw new Error("its description has no id");
  let is;
  try {
    is = namesIn(folder);
  } catch {
    return []; // said already: this description can't be read
  }
  const text = readFileSync(join(folder, EXTENSION_DESCRIPTION), "utf8");
  const findings = [];
  const gone = (file, line, what, fix) => findings.push({ file, line, what, fix });
  if (is.id !== was.id) gone(EXTENSION_DESCRIPTION, lineOfKey(text, "id"), `the id was ${was.id} and is now ${is.id}`, `Keep ${was.id}: under another id it is another extension, with none of its data, approvals, labels or cards.`);
  for (const [kind, key] of [["command", "commands"], ["card", "cards"], ["drawing", "drawings"], ["mode", "modes"]])
    for (const name of new Set(was[kind])) if (!is[kind].includes(name)) gone(EXTENSION_DESCRIPTION, lineOfKey(text, key), `the ${kind} ${name} is gone`, `Bring the name back: chats${kind === "command" ? ", cards and scripts" : ""} from the last release still use it.`);
  for (const [mode, { names: tools }] of was.tools) {
    const now = is.tools.get(mode);
    if (!now) continue;
    for (const name of tools) if (!now.names.includes(name)) gone(`${now.rel}/MODE.md`, undefined, `the tool ${name} of the mode ${mode} is gone`, "Bring the name back: chats and helpers already at work still call it.");
  }
  return findings;
}
