// What the session pane's Gallery lists: the chat's light rows (GET /api/transcript?view=light, the active branch
// alone, so nothing a rewind took back) and its explanations, sorted into kinds, newest first. Every item names the
// place in the chat it leads to, as a row the thread DRAWS: a tool result paired with its call draws inside the
// call's row, so the call is the target. A host on an older Sova sends rows without `drawings`, `imageKeys` or
// `tool.tour`: its pictures are then tiles without a picture, and those kinds are simply absent.
//
// Pure: no DOM, no Solid.

import { type DocumentKind, documentKind, documentPath, documentQualifies, documentsNamedIn, type DocumentUse, fileToolUse } from "../../shared/document-files";
import type { AlignDocInfo, ExplanationInfo, LightDrawing, TranscriptItem } from "../../shared/protocol";
import { isOwnInput, sendersOf } from "../../shared/senders";
import { rowFacts } from "../../shared/wire-v1";
import { parseVis, visKindWord } from "../vis/parse";
import { canonicalKind } from "../vis/registry";
import { newestAlignRows } from "./align";
import type { JumpTarget } from "./jump";

/** Where a picture was: a message you sent, one someone else sent, a tool's result, a reply, a report, another row. */
export type ImageFrom = { kind: "you" | "message" | "reply" | "report" | "note" } | { kind: "tool"; tool: string };

/** How many times the chat showed it, and the newest of them: when, and where it leads. */
interface Seen {
  /** The same item across a refresh of the rows. */
  key: string;
  at?: string;
  count: number;
  target: JumpTarget;
}
export interface GalleryImage extends Seen {
  /** The row's own picture (`transcriptImageUrl`), a file named by path (`attachmentUrl`), or null: the host can't send it. */
  picture: { rowId: string; index: number } | { file: string } | null;
  from: ImageFrom;
  /** The picture's file name, when the chat says one. */
  name?: string;
}
export interface GalleryDrawing extends Seen, LightDrawing {
  /** The alignment that carries it; absent: a reply. */
  align?: string;
}
export interface GalleryTour extends Seen {
  title: string;
  steps: number;
}
export interface GalleryExplanation {
  info: ExplanationInfo;
  target: JumpTarget;
}
export interface GalleryFile extends Seen {
  /** The file's place: absolute, or `~/…`. */
  path: string;
  kind: DocumentKind;
  uses: Record<DocumentUse, number>;
}
export interface GalleryLink extends Seen {
  url: string;
}
export interface Gallery {
  images: GalleryImage[];
  drawings: GalleryDrawing[];
  tours: GalleryTour[];
  explanations: GalleryExplanation[];
  files: GalleryFile[];
  links: GalleryLink[];
}

/** The tools that open one web page by its address, whose call's line is that address. */
const LINK_TOOLS: ReadonlySet<string> = new Set(["read_link", "fetch_content", "web_fetch", "webfetch"]);
/** A light row's line is cut to exactly this many characters: one that long may have lost its end, so it names no file and no address. */
const CUT_AT = 200;

const bareTool = (name: string): string => name.replace(/^mcp__sova__/, "");
const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** One of the kinds as it fills: appearances in chat order, one item per key, the newest winning its place. */
function collect<T extends Seen>() {
  const byKey = new Map<string, { item: T; row: number; n: number }>();
  let n = 0;
  return {
    add(row: number, item: Omit<T, "count">, merge?: (old: T, now: T) => T) {
      const old = byKey.get(item.key)?.item;
      const now = { ...item, count: (old?.count ?? 0) + 1 } as T;
      byKey.set(item.key, { item: old && merge ? merge(old, now) : now, row, n: n++ });
    },
    /** Newest row first; what one row holds stays in its own order. */
    newestFirst: (): T[] => [...byKey.values()].sort((a, b) => b.row - a.row || a.n - b.n).map((x) => x.item),
  };
}

/** The visuals an alignment's card draws, each with its place among ALL the document's visuals: one whose source
    doesn't parse shows as its source, so it holds its place and is not a drawing. */
function alignDrawings(doc: AlignDocInfo): { index: number; drawing: LightDrawing }[] {
  const visuals = [doc.visual, ...(doc.questions ?? []).map((q) => q.visual)].filter((v) => !!v);
  return visuals.flatMap((v, index) => {
    const word = visKindWord(`vis ${v.kind}`) ?? "";
    // A chat's own kind: which of those it has isn't the rows' to know.
    if (word.includes(".")) {
      const title = /^title:\s*(.*)/.exec(v.source)?.[1]?.trim();
      return [{ index, drawing: { kind: word, ...(title ? { title } : {}) } }];
    }
    const r = parseVis(word, v.source);
    return r.ok ? [{ index, drawing: { kind: canonicalKind(word), ...(r.spec.title ? { title: r.spec.title } : {}) } }] : [];
  });
}

/** The address a link call opened, in its one spelling; null for anything but http(s). */
function webAddress(text: string): string | null {
  try {
    const u = new URL(text.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/** The home folder a chat's folder sits in, so `~/x` and its absolute spelling are one file. */
const homeOf = (cwd: string): string | null => /^(?:\/home\/[^/]+|\/Users\/[^/]+|\/root)(?=\/|$)/.exec(cwd)?.[0] ?? null;

/**
 * The chat's items by kind. `cwd`: the chat's folder, which relative paths are written from; without it a relative
 * path names no file. `standIn`: the local folder standing in for a target's `/` (an ssh chat's calls may name its
 * files either way): a path under it is the target's own. An explanation whose row isn't among `rows` was taken back
 * by a rewind, and isn't listed.
 */
export function galleryOf(rows: readonly TranscriptItem[], explanations: readonly ExplanationInfo[] = [], cwd?: string, standIn?: string): Gallery {
  const images = collect<GalleryImage>();
  const drawings = collect<GalleryDrawing>();
  const tours = collect<GalleryTour>();
  const files = collect<GalleryFile>();
  const links = collect<GalleryLink>();
  const explained = new Map<string, string>();

  const senders = sendersOf(rows);
  const newestAligns = newestAlignRows(rows);
  const home = cwd ? homeOf(cwd) : null;
  const calls = new Map<string, TranscriptItem>();

  const addFile = (row: number, raw: string, use: DocumentUse, at: string | undefined, target: JumpTarget) => {
    const written = documentPath(raw, cwd ?? "");
    const path = standIn && written?.startsWith(`${standIn}/`) ? written.slice(standIn.length) : written;
    const kind = path && documentKind(path);
    if (!path || !kind) return;
    const key = home && path.startsWith("~/") ? home + path.slice(1) : path;
    files.add(row, { key, path, kind, uses: { read: 0, written: 0, named: 0, [use]: 1 }, at, target }, (old, now) => ({
      ...now,
      uses: { ...old.uses, [use]: old.uses[use] + 1 },
    }));
  };

  rows.forEach((it, row) => {
    const own = it.kind === "user" && isOwnInput(it, senders);
    let target: JumpTarget = { rowId: it.id };
    let at = it.at;
    let from: ImageFrom = { kind: "note" };
    let name: string | undefined;

    if (it.kind === "user") from = { kind: own ? "you" : "message" };
    else if (it.kind === "assistant-text") from = { kind: "reply" };
    else if (it.kind === "report") from = { kind: "report" };
    else if (it.kind === "tool-call") {
      if (it.toolCallId) calls.set(it.toolCallId, it);
      return;
    } else if (it.kind === "tool-result") {
      const call = it.toolCallId ? calls.get(it.toolCallId) : undefined;
      const facts = rowFacts(it)?.tool;
      const mcp = call?.mcp ?? it.mcp;
      const tool = bareTool(call?.text ?? facts?.name ?? "tool");
      const said = call?.tool?.summary ?? "";
      const line = said.length === CUT_AT ? "" : said;
      at ??= call?.at;
      target = { rowId: call?.id ?? it.id, ...(it.toolCallId ? { callId: it.toolCallId } : {}) };
      from = { kind: "tool", tool: mcp ? `${mcp.server} · ${mcp.tool}` : tool };
      const use = mcp ? null : fileToolUse(tool);
      if (use || /^\S+\.(?:png|jpe?g|webp|gif)$/i.test(line)) name = baseName(line) || undefined;
      // Only what worked: a failed read opened nothing. A server's own `read` or `read_link` isn't Sova's.
      if (!facts?.isError && line) {
        if (use) addFile(row, line, use, at, target);
        const url = !mcp && LINK_TOOLS.has(tool.toLowerCase()) ? webAddress(line) : null;
        if (url) links.add(row, { key: url, url, at, target });
      }
      const tour = it.tool?.tour;
      if (tour) tours.add(row, { key: tour.tourId, title: tour.title, steps: tour.steps, at, target });
    } else if (it.kind === "align") {
      const doc = it.align?.doc;
      if (it.toolCallId) target.callId = it.toolCallId;
      if (doc && newestAligns.has(it.id))
        for (const { index, drawing } of alignDrawings(doc))
          drawings.add(row, { key: `${doc.id}#${index}`, ...drawing, align: doc.id, at, target: { ...target, part: "drawing", index } });
    }

    it.images?.forEach((_, index) => {
      // Same means the same bytes: a stored picture without a key is only ever itself, whatever its file is called.
      const bytes = it.imageKeys?.[index];
      images.add(row, { key: bytes ? `b:${bytes}` : `r:${it.id}#${index}`, picture: bytes ? { rowId: it.id, index } : null, from, name, at, target: { ...target, part: "image", index } });
    });
    // Named by path alone, the file on disk now is what every mention shows: one tile per path, apart from any stored picture.
    for (const a of it.attachments ?? [])
      if (a.available) images.add(row, { key: `p:${a.path}`, picture: { file: a.path }, from, name: a.name, at, target: { ...target, part: "image", file: a.path } });
    it.drawings?.forEach((d, index) => drawings.add(row, { key: `${it.id}#${index}`, ...d, at, target: { ...target, part: "drawing", index } }));
    if (own) for (const raw of documentsNamedIn(it.text ?? "")) addFile(row, raw, "named", at, target);
    if (it.report?.explain) explained.set(it.report.explain.id, it.id);
  });

  return {
    images: images.newestFirst(),
    drawings: drawings.newestFirst(),
    tours: tours.newestFirst(),
    explanations: [...explanations]
      .filter((x) => explained.has(x.id))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((info) => ({ info, target: { rowId: explained.get(info.id)! } })),
    // Judged once every use is known, so a read before the write that made it one of the chat's files still counts.
    files: files.newestFirst().filter((f) => (Object.keys(f.uses) as DocumentUse[]).some((use) => f.uses[use] > 0 && documentQualifies(f.path, use))),
    links: links.newestFirst(),
  };
}

/** Nothing in any of them. */
export const galleryEmpty = (g: Gallery): boolean => Object.values(g).every((list: unknown[]) => list.length === 0);

/** What pressing a file does: a text document opens in the reading window; any other, and every file of a chat on
    another computer (`elsewhere`: a peer's or a target's), leads to its place in the chat. */
export const filePress = (file: Pick<GalleryFile, "kind">, elsewhere: boolean): "open" | "jump" => (file.kind === "text" && !elsewhere ? "open" : "jump");

/** A file's folder as its row says it: from the chat's folder down when it is in it, else its place with home as `~`. */
export function shownFolder(path: string, cwd?: string): string {
  const folder = path.slice(0, path.lastIndexOf("/")) || "/";
  if (cwd && folder.startsWith(`${cwd}/`)) return folder.slice(cwd.length + 1);
  const home = cwd ? homeOf(cwd) : null;
  return home && (folder === home || folder.startsWith(`${home}/`)) ? `~${folder.slice(home.length)}` : folder;
}
