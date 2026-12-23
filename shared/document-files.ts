/**
 * The documents a chat used (the Gallery's Files): which files count, which calls and words name one, and how a
 * written path becomes the file's place. One copy of each rule, so what the Gallery lists and what the server opens
 * (server/session-file.ts) can't drift apart. Pure: no DOM, no fs, no Solid.
 */

/** `text`: opens in the reading window. `other`: a document Sova doesn't open; it jumps and copies its path. */
export type DocumentKind = "text" | "other";
/** How a chat came to a document. */
export type DocumentUse = "read" | "written" | "named";

const words = (s: string) => s.split(" ");
/** Prose and pages: an agent reads these by the dozen as it works, so a read alone doesn't make one the chat's. */
const PROSE = words("md mdx markdown txt text rst adoc asciidoc org");
const PAGES = words("html htm");
const TABLES = words("csv tsv");
const OFFICE = words("pdf doc docx xls xlsx ppt pptx odt ods odp rtf epub");
const MEDIA = words("mp3 wav m4a aac flac ogg oga opus aif aiff wma mp4 m4v mov webm mkv avi ogv mpg mpeg wmv");

const KINDS: ReadonlyMap<string, DocumentKind> = new Map([
  ...[...PROSE, ...TABLES].map((e) => [e, "text"] as const),
  ...[...PAGES, ...OFFICE, ...MEDIA].map((e) => [e, "other"] as const),
]);
const NEEDS_MORE_THAN_A_READ: ReadonlySet<string> = new Set([...PROSE, ...PAGES]);

/** A file's extension, lower case, "" without one (a dotfile's name is not one). */
function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** Said when a chat on another computer is asked to open one of its files, by the page and both computers' servers. */
export const FILES_OPEN_THERE = "This chat is on another computer. Its files open only there.";

/** What a path is by its extension, or null for anything that isn't a document (source code, JSON, pictures; a
    `.key` too, which is a key). */
export const documentKind = (path: string): DocumentKind | null => KINDS.get(extensionOf(path)) ?? null;

/** Whether a document used this way is one of the chat's Files: prose and web pages only when the chat wrote them or
    the user named them; everything else (PDFs, office files, tables, sound and video) also when it was only read. */
export const documentQualifies = (path: string, use: DocumentUse): boolean =>
  documentKind(path) !== null && (use !== "read" || !NEEDS_MORE_THAN_A_READ.has(extensionOf(path)));

const FILE_TOOLS: ReadonlyMap<string, Exclude<DocumentUse, "named">> = new Map([
  ["read", "read"],
  ["write", "written"],
  ["edit", "written"],
  ["multiedit", "written"],
]);

/** What a tool does to the file it names, or null when it isn't one of a chat's own file tools: pi's, Claude Code's,
    and Sova's own under their Claude Code names. Another MCP server's `read` is not one. */
export const fileToolUse = (tool: string | undefined): Exclude<DocumentUse, "named"> | null => FILE_TOOLS.get((tool ?? "").toLowerCase().replace(/^mcp__sova__/, "")) ?? null;

/**
 * A path as a call or a message wrote it, as the file's place: absolute, or `~/…` (only the chat's own computer knows
 * its home folder). A relative one is resolved against `cwd`, the chat's folder. `.` and `..` are worked out here, so
 * the answer never holds one. Null when it names no file.
 */
export function documentPath(raw: string, cwd: string): string | null {
  const at = raw.trim().replace(/^@/, "");
  if (!at || at.includes("\0")) return null;
  const home = at.startsWith("~/");
  if (at.startsWith("~") && !home) return null;
  if (!home && !at.startsWith("/") && !cwd.startsWith("/")) return null;
  const full = home ? at.slice(2) : at.startsWith("/") ? at : `${cwd}/${at}`;
  const parts: string[] = [];
  for (const p of full.split("/")) {
    if (!p || p === ".") continue;
    if (p === "..") {
      // Above the home folder is a place this side can't name.
      if (!parts.length && home) return null;
      parts.pop();
    } else parts.push(p);
  }
  return parts.length ? `${home ? "~" : ""}/${parts.join("/")}` : null;
}

/** Text without its fenced blocks: a pasted log or listing names files nobody pointed at. */
function outsideFences(text: string): string {
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of text.split("\n")) {
    const m = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence !== null) {
      if (m && m[0] === fence[0] && m.length >= fence.length && line.trim() === m) fence = null;
    } else if (m) fence = m;
    else out.push(line);
  }
  return out.join("\n");
}

/** A skill the user ran: its whole text stands in the message, and names its own files. Only what follows is theirs. */
const SKILL_TEXT = /^<skill name="[^"]*" location="[^"]*">\n[\s\S]*?\n<\/skill>/;
const TOKEN = /"([^"\n]+)"|`([^`\n]+)`|((?:\\ |[^\s"`,;])+)/g;
const ROOTED = /^(?:\/|~\/|\.\.?\/)/;
/** `example.org`, `github.com/…`: an address written without its scheme. */
const ADDRESS = /^(?:www\.|[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|io|dev|ai|app|co)(?:\/|$))/i;
/** A folder with no extension, at least two deep (`/review` is a command). */
const DEEP_FOLDER = /^(?:~|\/[^/]+)\/(?:[^/]+\/)*[^/.]+\/?$/;

/** The one path a word is, without the punctuation round it, or null: an address, a pattern or a variable is none. */
function named(word: string): string | null {
  const t = word
    .trim()
    .replace(/^[([<{'@]+/, "")
    .replace(/[)\]>}'.:!?…]+$/, "")
    .replace(/(?::\d+(?:[-:]\d+)?|#L\d+(?:-L?\d+)?)$/, "")
    .replace(/^\w+:(?=[/~](?!\/))/, "");
  if (!t || /[*?{}<>$|()[\]:]/.test(t) || /^[^/]*@/.test(t)) return null;
  if (!ROOTED.test(t) && ADDRESS.test(t)) return null;
  return documentKind(t) ? t : null;
}

/** The documents a message names, as written, in order, each once: bare, in backticks, or in the double quotes the
    composer's file menu puts round a path with spaces. Doubtful words name nothing: a web address, a pattern, a
    variable, a fenced block, and what may be the rest of an unquoted path with a space in it. */
export function documentsNamedIn(text: string): string[] {
  const out = new Set<string>();
  for (const line of outsideFences(text.replace(SKILL_TEXT, "")).split("\n")) {
    let cut = false;
    const add = (word: string) => {
      const n = named(word);
      if (n && !(cut && !ROOTED.test(n))) out.add(n);
      else if (DEEP_FOLDER.test(word)) cut = true;
    };
    // A Markdown link's address stands apart from its words.
    for (const [, quoted, code, bare] of line.replaceAll("](", "] (").matchAll(TOKEN)) {
      // A path dragged into a terminal, or copied from one, escapes its spaces.
      if (bare !== undefined) add(bare.replace(/\\ /g, " "));
      else if (quoted !== undefined) add(quoted);
      // Backticked words may be a command (`cat notes.md`): only one rooted path keeps its spaces.
      else if (ROOTED.test(code!) && !/\s[/~|-]/.test(code!)) add(code!);
      else for (const w of code!.split(/\s+/)) add(w);
    }
  }
  return [...out];
}
