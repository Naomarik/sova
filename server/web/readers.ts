// Read's readers, one per kind of link (§ Read: one link, by what it points at): a web page (the local
// search service when it is on, else the plain reader), a PDF (pdftotext), a YouTube video's captions
// (yt-dlp), GitHub (raw files, an overview, issues and pull requests through gh) and an image.
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ToolBlock } from "../../shared/harness";
import { runProgram, type RunResult } from "./deadline";
import { decodeBody, guardedGet, mb, TooLargeError, type GetOptions } from "./http";
import { htmlToText, looksLikeHtml, titleOf } from "./html";
import type { LocalWebService } from "./local-service";
import type { WebDoc } from "./parts";

/** The most HTML the plain reader takes of one page (more is cut, and said). */
export const PAGE_MAX_BYTES = 5 * 1024 * 1024;
/** The largest PDF Read downloads. */
export const PDF_MAX_BYTES = 40 * 1024 * 1024;
/** The largest image Read returns as an image. */
export const IMAGE_MAX_BYTES = 3_500_000;
/** The most text a GitHub file read keeps. */
const FILE_MAX_BYTES = 5 * 1024 * 1024;

export type LinkKind = "page" | "pdf" | "image" | "youtube" | "github-repo" | "github-tree" | "github-blob" | "github-issue" | "github-pr";

const IMAGE_EXT = /\.(png|jpe?g|gif|webp)$/i;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

/** What a link points at, from its address alone (a page's content type can still turn it into a PDF or an image). Pure. */
export function linkKind(url: URL): LinkKind {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (youtubeId(url)) return "youtube";
  if (host === "github.com") {
    const seg = url.pathname.split("/").filter(Boolean);
    if (seg.length === 2) return "github-repo";
    if (seg.length >= 4 && seg[2] === "blob") return IMAGE_EXT.test(url.pathname) ? "image" : /\.pdf$/i.test(url.pathname) ? "pdf" : "github-blob";
    if (seg.length >= 4 && seg[2] === "tree") return "github-tree";
    if (seg.length >= 4 && seg[2] === "issues" && /^\d+$/.test(seg[3]!)) return "github-issue";
    if (seg.length >= 4 && seg[2] === "pull" && /^\d+$/.test(seg[3]!)) return "github-pr";
  }
  if (/\.pdf$/i.test(url.pathname)) return "pdf";
  if (IMAGE_EXT.test(url.pathname)) return "image";
  return "page";
}

/** A YouTube link's video id, or null. Pure. */
export function youtubeId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  const ok = (id: string | null | undefined) => (id && /^[\w-]{11}$/.test(id) ? id : null);
  if (host === "youtu.be") return ok(url.pathname.split("/")[1]);
  if (host !== "youtube.com" && host !== "youtube-nocookie.com") return null;
  if (url.pathname === "/watch") return ok(url.searchParams.get("v"));
  const m = /^\/(?:shorts|embed|live|v)\/([\w-]+)/.exec(url.pathname);
  return ok(m?.[1]);
}

/** What one reader gives back: a document to part and find in, or an image. */
export type ReadOut = { doc: WebDoc } | { image: Extract<ToolBlock, { type: "image" }>; url: string; finalUrl: string; bytes: number };

export interface ReadCtx {
  signal: AbortSignal;
  /** What the call is doing now, for a deadline's message ("downloading the PDF"). */
  step(what: string): void;
  /** The local search service, when on and usable. */
  local: LocalWebService | null;
  /** Why the local service, switched on, isn't used (a note for the reader's answer), or null. */
  localDown?: string | null;
  /** A helper program's full path, or null when it isn't installed. */
  which(program: "pdftotext" | "yt-dlp" | "gh"): Promise<string | null>;
  /** Tests: the guarded fetch's resolver and allowed addresses, and the program runner. */
  net?: Pick<GetOptions, "resolve" | "allow">;
  run?: typeof runProgram;
  /** GitHub's API base (tests). */
  githubApi?: string;
}

/**
 * A web page Read got nothing from: the site refused (HTTP 403 or 429) or the page has no readable text (it builds
 * its text with scripts). A failure, never a document, so it is never kept. `localWhy`: why the local search service,
 * switched on, didn't read it ("couldn't start (…)", "is switched on but isn't running …"), else null; `byLocal`: the
 * local service read it and found nothing either. What to tell the user is the tool's to say (server/web/tools.ts).
 */
export class UnreadablePageError extends Error {
  override name = "UnreadablePageError";
  constructor(
    message: string,
    readonly why: "refused" | "empty",
    readonly localWhy: string | null,
    readonly byLocal = false,
  ) {
    super(message);
  }
}

const needs = (what: string, program: string) => new Error(`${what} needs ${program}, which isn't installed on this computer.`);

const doc = (url: string, finalUrl: string, title: string, kind: string, via: string, text: string, notes: string[] = []): ReadOut => ({
  doc: { url, finalUrl, title, kind, via, text, notes },
});

/** Reads `link` by what it points at. */
export async function readLink(link: URL, ctx: ReadCtx): Promise<ReadOut> {
  const kind = linkKind(link);
  switch (kind) {
    case "youtube":
      return readYoutube(link, ctx);
    case "pdf":
      return readPdf(link.href, link.href, ctx);
    case "image":
      return readImage(link.href, ctx);
    case "github-repo":
    case "github-tree":
      return readGithubOverview(link, ctx);
    case "github-blob":
      return readGithubBlob(link, ctx);
    case "github-issue":
    case "github-pr":
      return readGithubThread(link, kind, ctx);
    default:
      return readPage(link.href, ctx);
  }
}

/** The local service's refusal of a non-text page names its type: those go to their own reader. Pure. */
export const routedType = (message: string): "pdf" | "image" | null =>
  /application\/pdf/i.test(message) ? "pdf" : /image\/(png|jpe?g|gif|webp)/i.test(message) ? "image" : null;

/** A web page: the local search service when it is on, else the plain reader. */
export async function readPage(url: string, ctx: ReadCtx): Promise<ReadOut> {
  const notes: string[] = ctx.localDown ? [`The local search service ${ctx.localDown}, so Sova's plain reader read this page.`] : [];
  let localWhy = ctx.localDown ?? null;
  if (ctx.local) {
    ctx.step("reading the page through the local search service");
    try {
      const page = await ctx.local.fetchPage(url, ctx.signal);
      if (!page.markdown.trim()) throw new UnreadablePageError("the page has no readable text, even through the local search service", "empty", null, true);
      return doc(url, page.url || url, page.title ?? "", "page", "local search service", page.markdown, page.truncated ? ["The page was cut at 1,000,000 characters."] : []);
    } catch (err) {
      if (ctx.signal.aborted || err instanceof UnreadablePageError) throw err;
      const message = err instanceof Error ? err.message : String(err);
      const routed = routedType(message);
      if (routed === "pdf") return readPdf(url, url, ctx);
      if (routed === "image") return readImage(url, ctx);
      // A service that is on but can't run (no engine, a failed start) reads as one that is off: the plain reader reads the page.
      const down = unavailableWhy(message);
      if (down === null) throw err;
      notes.push(`The local search service couldn't start (${down}), so Sova's plain reader read this page.`);
      localWhy = `couldn't start (${down})`;
    }
  }
  return plainPage(url, ctx, notes, localWhy);
}

/** The local service's own "can't run" refusal (switched on, but unable to start or still building), as a short reason; null for any other error (the page's own). Pure. */
export function unavailableWhy(message: string): string | null {
  const m = /^the local search service (?:can't start|is still building its image|isn't available)(?::\s*)?(.*)$/is.exec(message.trim());
  if (!m) return null;
  const why = (m[1] ?? "").split(/(?<=[.:;])\s/)[0]!.replace(/[.:;]$/, "").trim();
  return (why || message.trim().replace(/^the local search service\s*/i, "")).slice(0, 160);
}

async function plainPage(url: string, ctx: ReadCtx, carried: string[], localWhy: string | null): Promise<ReadOut> {
  ctx.step("downloading the page");
  const res = await guardedGet(url, { signal: ctx.signal, maxBytes: PAGE_MAX_BYTES, overflow: "cut", ...ctx.net });
  if (res.status === 403 || res.status === 429) throw new UnreadablePageError(`the site answered HTTP ${res.status} (it refuses automated readers)`, "refused", localWhy);
  if (res.status < 200 || res.status >= 300) throw new Error(`the site answered HTTP ${res.status}`);
  const type = res.contentType.split(";")[0]!.trim();
  if (type === "application/pdf" || res.body.subarray(0, 5).toString("latin1") === "%PDF-") {
    if (res.truncated) return readPdf(url, res.url, ctx);
    return pdfFromBytes(url, res.url, res.body, ctx);
  }
  if (IMAGE_TYPES.has(type)) {
    if (res.truncated || res.body.length > IMAGE_MAX_BYTES) throw new Error(`the image is over the ${mb(IMAGE_MAX_BYTES)} limit`);
    return { image: { type: "image", data: res.body.toString("base64"), mimeType: type }, url, finalUrl: res.url, bytes: res.body.length };
  }
  if (type.startsWith("image/") || type.startsWith("video/") || type.startsWith("audio/") || type === "application/octet-stream" || type === "application/zip")
    throw new Error(`it isn't a page Read can show as text (${type})`);
  ctx.step("extracting the page's text");
  const text = decodeBody(res.body, res.contentType);
  const notes = [...carried, ...(res.truncated ? [`The page was cut at ${mb(PAGE_MAX_BYTES)}.`] : [])];
  const html = type.includes("html") || (!type && looksLikeHtml(text)) || (type === "text/plain" ? false : looksLikeHtml(text));
  if (!html) return doc(url, res.url, "", "text", "plain reader", text, notes);
  const body = htmlToText(text, res.url);
  if (/<script/i.test(text) && scriptOnly(body)) throw new UnreadablePageError("the page has no readable text: it builds its text with scripts, which Sova's plain reader doesn't run", "empty", localWhy);
  if (!body.trim()) throw new UnreadablePageError("the page has no readable text", "empty", localWhy);
  if (body.trim().length < 200 && /<script/i.test(text)) notes.push("The page may build more of its text with scripts, which Sova's plain reader doesn't run.");
  return doc(url, res.url, titleOf(text), "page", "plain reader", body, notes);
}

/**
 * Whether a page with scripts left the plain reader no readable text of its own: next to nothing (under 40
 * characters), or only a short "enable JavaScript" / "loading" line. A short page with a real sentence is read. Pure.
 */
export function scriptOnly(body: string): boolean {
  const t = body.replace(/\s+/g, " ").trim();
  if (t.length < 40) return true;
  return t.length < 200 && /\b(?:enable|turn on|requires?|needs?|allow)\b[^.]{0,40}\bjavascript\b|\bjavascript\b[^.]{0,30}\b(?:is )?(?:required|disabled|off|needed)\b|^loading\b/i.test(t);
}

/** A PDF: downloaded (every hop guarded) and its text taken out by pdftotext. */
export async function readPdf(url: string, from: string, ctx: ReadCtx): Promise<ReadOut> {
  if (!(await ctx.which("pdftotext"))) throw needs("Reading PDFs", "pdftotext");
  ctx.step("downloading the PDF");
  let res;
  try {
    res = await guardedGet(from, { signal: ctx.signal, maxBytes: PDF_MAX_BYTES, overflow: "fail", accept: "application/pdf,*/*;q=0.5", ...ctx.net });
  } catch (err) {
    if (err instanceof TooLargeError) throw new Error(`the PDF is too large to read (${err.message})`);
    throw err;
  }
  if (res.status < 200 || res.status >= 300) throw new Error(`the site answered HTTP ${res.status}`);
  return pdfFromBytes(url, res.url, res.body, ctx);
}

async function pdfFromBytes(url: string, finalUrl: string, body: Buffer, ctx: ReadCtx): Promise<ReadOut> {
  if (body.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("the link didn't give a PDF");
  const pdftotext = await ctx.which("pdftotext");
  if (!pdftotext) throw needs("Reading PDFs", "pdftotext");
  ctx.step("taking the text out of the PDF");
  const dir = await mkdtemp(join(tmpdir(), "sova-web-"));
  try {
    const file = join(dir, "doc.pdf");
    await writeFile(file, body, { mode: 0o600 });
    const r = await (ctx.run ?? runProgram)(pdftotext, ["-enc", "UTF-8", "-q", file, "-"], { signal: ctx.signal, cwd: dir, maxBytes: 20 * 1024 * 1024 });
    if (r.code !== 0) throw new Error(`pdftotext couldn't read the PDF${r.stderr.trim() ? `: ${r.stderr.trim().split("\n")[0]}` : ""}`);
    const pages = r.stdout.toString("utf8").split("\f");
    const text = pages
      .map((p, i) => (p.trim() ? `[page ${i + 1}]\n${p.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim()}` : ""))
      .filter(Boolean)
      .join("\n\n");
    const notes = text ? [] : ["The PDF has no text layer (it may be scanned images)."];
    const name = decodeURIComponent(new URL(finalUrl).pathname.split("/").pop() ?? "") || "PDF";
    return doc(url, finalUrl, name, "pdf", "pdftotext", text, notes);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** An image, as an image block, up to the cap. */
export async function readImage(url: string, ctx: ReadCtx): Promise<ReadOut> {
  ctx.step("downloading the image");
  let res;
  try {
    res = await guardedGet(url, { signal: ctx.signal, maxBytes: IMAGE_MAX_BYTES, overflow: "fail", accept: "image/png,image/jpeg,image/gif,image/webp,*/*;q=0.5", ...ctx.net });
  } catch (err) {
    if (err instanceof TooLargeError) throw new Error(`the image is too large (${err.message})`);
    throw err;
  }
  if (res.status < 200 || res.status >= 300) throw new Error(`the site answered HTTP ${res.status}`);
  const type = res.contentType.split(";")[0]!.trim();
  const sniffed = sniffImage(res.body);
  const mime = IMAGE_TYPES.has(type) ? type : sniffed;
  if (!mime || (sniffed && sniffed !== mime)) throw new Error(`the link didn't give a PNG, JPEG, GIF or WebP image (${type || "no type"})`);
  return { image: { type: "image", data: res.body.toString("base64"), mimeType: mime }, url, finalUrl: res.url, bytes: res.body.length };
}

/** An image's type from its first bytes, or null. Pure. */
export function sniffImage(b: Buffer): string | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 6 && /^GIF8[79]a$/.test(b.subarray(0, 6).toString("latin1"))) return "image/gif";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

// ---- YouTube ------------------------------------------------------------------------------------

/** WebVTT captions as plain text: cues joined, tags dropped, the rolling repeats of auto-captions removed, a [m:ss] mark every 30 s. Pure. */
export function vttToText(vtt: string): string {
  const out: string[] = [];
  let lastMark = -Infinity;
  let prev = "";
  const blocks = vtt.replace(/\r/g, "").split(/\n\n+/);
  for (const block of blocks) {
    const lines = block.split("\n");
    const ti = lines.findIndex((l) => l.includes("-->"));
    if (ti < 0) continue;
    const start = /^(?:(\d+):)?(\d{1,2}):(\d{2})[.,]\d+/.exec(lines[ti]!.trim());
    const secs = start ? Number(start[1] ?? 0) * 3600 + Number(start[2]) * 60 + Number(start[3]) : 0;
    for (const raw of lines.slice(ti + 1)) {
      const line = raw.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").trim();
      if (!line || line === prev) continue;
      prev = line;
      if (secs - lastMark >= 30) {
        lastMark = secs;
        const h = Math.floor(secs / 3600);
        const m = Math.floor((secs % 3600) / 60);
        const s = String(secs % 60).padStart(2, "0");
        out.push(`\n[${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${s}] `);
      }
      out.push(`${line} `);
    }
  }
  return out.join("").replace(/ +\n/g, "\n").replace(/ {2,}/g, " ").trim();
}

/** Which caption file to use: English written ones, then English automatic, then the video's own language, then any. Pure. */
export function pickCaptions(files: string[]): string | null {
  const vtt = files.filter((f) => f.endsWith(".vtt"));
  const lang = (f: string) => /\.([\w-]+)\.vtt$/.exec(f)?.[1] ?? "";
  return vtt.find((f) => lang(f) === "en") ?? vtt.find((f) => /^en(-|$)/.test(lang(f)) && !lang(f).endsWith("-orig")) ?? vtt.find((f) => lang(f).endsWith("-orig")) ?? vtt[0] ?? null;
}

export async function readYoutube(link: URL, ctx: ReadCtx): Promise<ReadOut> {
  const ytdlp = await ctx.which("yt-dlp");
  if (!ytdlp) throw needs("Reading YouTube videos", "yt-dlp");
  const id = youtubeId(link)!;
  const watch = `https://www.youtube.com/watch?v=${id}`;
  ctx.step("getting the video's captions with yt-dlp");
  const dir = await mkdtemp(join(tmpdir(), "sova-web-yt-"));
  try {
    const args = [
      "--ignore-config", "--no-playlist", "--no-warnings", "--no-progress",
      "--skip-download", "--no-simulate",
      "--write-subs", "--write-auto-subs", "--sub-langs", "en,en-US,en-GB,en-orig,.*-orig", "--sub-format", "vtt",
      "--print", "%(title)s\t%(channel)s\t%(duration_string)s",
      "-o", "%(id)s.%(ext)s", "--", watch,
    ];
    const r: RunResult = await (ctx.run ?? runProgram)(ytdlp, args, { signal: ctx.signal, cwd: dir, maxBytes: 1024 * 1024 });
    const [title = "", channel = "", duration = ""] = r.stdout.toString("utf8").trim().split("\n")[0]!.split("\t");
    const file = pickCaptions(await readdir(dir));
    if (r.code !== 0 && !file) throw new Error(`yt-dlp couldn't read the video${r.stderr.trim() ? `: ${r.stderr.trim().split("\n").pop()!.replace(/^ERROR:\s*/, "").slice(0, 300)}` : ""}`);
    if (!file) throw new Error("the video has no captions, so there is no transcript to read");
    const text = vttToText(await readFile(join(dir, file), "utf8"));
    const lang = /\.([\w-]+)\.vtt$/.exec(file)?.[1] ?? "";
    const facts = [channel && `Channel: ${channel}`, duration && `Length: ${duration}`, lang && `Captions: ${lang}${lang.endsWith("-orig") || !lang.startsWith("en") ? "" : ""}`].filter(Boolean).join(" · ");
    return doc(link.href, watch, title, "youtube", "yt-dlp captions", `${facts ? `${facts}\n\n` : ""}${text}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ---- GitHub -------------------------------------------------------------------------------------

const ghParts = (url: URL) => url.pathname.split("/").filter(Boolean).map(decodeURIComponent);

/** gh's output, or its error. */
async function gh(args: string[], ctx: ReadCtx, what: string): Promise<string> {
  const program = await ctx.which("gh");
  if (!program) throw needs(what, "gh");
  const r = await (ctx.run ?? runProgram)(program, args, { signal: ctx.signal, maxBytes: 10 * 1024 * 1024, env: { ...process.env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1", GH_NO_UPDATE_NOTIFIER: "1" } });
  if (r.code !== 0) throw new Error(`gh couldn't read it: ${(r.stderr.trim().split("\n").pop() ?? `exit ${r.code}`).slice(0, 300)}`);
  return r.stdout.toString("utf8");
}

/** One answer of GitHub's public API, as JSON (or raw text), through the guarded reader. */
async function githubApi(path: string, ctx: ReadCtx, raw = false): Promise<unknown> {
  const res = await guardedGet(`${ctx.githubApi ?? "https://api.github.com"}/${path}`, {
    signal: ctx.signal,
    maxBytes: FILE_MAX_BYTES,
    overflow: "cut",
    accept: raw ? "application/vnd.github.raw" : "application/vnd.github+json",
    ...ctx.net,
  });
  if (res.status === 404) throw new Error("GitHub has no such repository or path (or it is private)");
  if (res.status === 403 || res.status === 429) throw new Error(`GitHub refused (HTTP ${res.status}, likely its hourly limit for unsigned requests)`);
  if (res.status < 200 || res.status >= 300) throw new Error(`GitHub answered HTTP ${res.status}`);
  const text = res.body.toString("utf8");
  return raw ? text : JSON.parse(text);
}

/** A repository root (or a folder in it): its description, its readme and its list of files. */
export async function readGithubOverview(link: URL, ctx: ReadCtx): Promise<ReadOut> {
  const [owner, repo, , ref, ...rest] = ghParts(link);
  const sub = rest.join("/");
  ctx.step("reading the repository from GitHub");
  const info = (await githubApi(`repos/${owner}/${repo}`, ctx)) as { full_name?: string; description?: string; default_branch?: string; stargazers_count?: number; language?: string; license?: { spdx_id?: string }; pushed_at?: string; topics?: string[] };
  const branch = ref ?? info.default_branch ?? "HEAD";
  const lines: string[] = [];
  lines.push(`# ${info.full_name ?? `${owner}/${repo}`}${sub ? ` / ${sub}` : ""}`);
  if (info.description) lines.push("", info.description);
  const facts = [info.language && `Language: ${info.language}`, typeof info.stargazers_count === "number" && `Stars: ${info.stargazers_count}`, info.license?.spdx_id && `License: ${info.license.spdx_id}`, `Branch: ${branch}`, info.pushed_at && `Last push: ${info.pushed_at.slice(0, 10)}`, info.topics?.length && `Topics: ${info.topics.join(", ")}`].filter(Boolean);
  lines.push("", facts.join(" · "));
  const tree = (await githubApi(`repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, ctx).catch(() => null)) as { tree?: { path: string; type: string; size?: number }[]; truncated?: boolean } | null;
  const prefix = sub ? `${sub.replace(/\/$/, "")}/` : "";
  const entries = (tree?.tree ?? []).filter((e) => !prefix || e.path.startsWith(prefix)).map((e) => ({ ...e, path: e.path.slice(prefix.length) }));
  const readmeName = entries.find((e) => e.type === "blob" && !e.path.includes("/") && /^readme(\.|$)/i.test(e.path))?.path;
  let readme = "";
  if (sub ? readmeName : true) {
    readme = String(
      (await githubApi(sub ? `repos/${owner}/${repo}/contents/${prefix}${readmeName}?ref=${encodeURIComponent(branch)}` : `repos/${owner}/${repo}/readme${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`, ctx, true).catch(() => "")) ?? "",
    );
  }
  lines.push("", "## Files", "");
  const SHOWN = 500;
  for (const e of entries.slice(0, SHOWN)) lines.push(`${e.path}${e.type === "tree" ? "/" : ""}`);
  if (entries.length > SHOWN) lines.push(`… ${entries.length - SHOWN} more`);
  if (!entries.length) lines.push("(no file list)");
  if (tree?.truncated) lines.push("(GitHub cut the list: the repository is very large)");
  if (readme.trim()) lines.push("", `## ${readmeName ?? "README"}`, "", readme.trim());
  const base = `https://github.com/${owner}/${repo}`;
  return doc(link.href, link.href, info.full_name ?? `${owner}/${repo}`, "github", "GitHub", lines.join("\n"), [`Read a file with ${base}/blob/${branch}/<path>.`]);
}

/** A file on GitHub (a blob link): its raw text. */
export async function readGithubBlob(link: URL, ctx: ReadCtx): Promise<ReadOut> {
  const [owner, repo, , ref, ...rest] = ghParts(link);
  const raw = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${rest.map(encodeURIComponent).join("/")}`;
  ctx.step("downloading the file from GitHub");
  const res = await guardedGet(raw, { signal: ctx.signal, maxBytes: FILE_MAX_BYTES, overflow: "cut", accept: "*/*", ...ctx.net });
  if (res.status === 404) throw new Error("GitHub has no such file (or the repository is private)");
  if (res.status < 200 || res.status >= 300) throw new Error(`GitHub answered HTTP ${res.status}`);
  if (res.body.subarray(0, 8000).includes(0)) throw new Error("the file is binary, not text");
  return doc(link.href, raw, rest.join("/"), "github", "GitHub raw file", res.body.toString("utf8"), res.truncated ? [`The file was cut at ${mb(FILE_MAX_BYTES)}.`] : []);
}

/** gh's JSON of an issue or pull request as readable text. Pure. */
export function threadText(j: GhThread, kind: "github-issue" | "github-pr"): string {
  const who = (a?: { login?: string }) => a?.login ?? "someone";
  const lines = [`# ${j.title ?? ""}`, "", [`${kind === "github-pr" ? "Pull request" : "Issue"} by ${who(j.author)}`, j.state && `State: ${j.state}`, j.createdAt && `Opened: ${j.createdAt.slice(0, 10)}`, j.labels?.length && `Labels: ${j.labels.map((l) => l.name).join(", ")}`].filter(Boolean).join(" · ")];
  if (kind === "github-pr") {
    const facts = [j.baseRefName && j.headRefName && `${j.headRefName} → ${j.baseRefName}`, typeof j.additions === "number" && `+${j.additions} −${j.deletions ?? 0}`, j.files?.length && `${j.files.length} files`].filter(Boolean);
    if (facts.length) lines.push(facts.join(" · "));
  }
  lines.push("", (j.body ?? "").trim() || "(no description)");
  const notes = [...(j.comments ?? []).map((c) => ({ at: c.createdAt ?? "", who: who(c.author), body: c.body ?? "", what: "commented" })), ...(j.reviews ?? []).filter((r) => (r.body ?? "").trim()).map((r) => ({ at: r.submittedAt ?? "", who: who(r.author), body: r.body ?? "", what: `reviewed (${(r.state ?? "").toLowerCase()})` }))].sort((a, b) => a.at.localeCompare(b.at));
  for (const n of notes) lines.push("", `---`, `${n.who} ${n.what}${n.at ? ` on ${n.at.slice(0, 10)}` : ""}:`, "", n.body.trim());
  if (kind === "github-pr" && j.files?.length) lines.push("", "## Files changed", "", ...j.files.slice(0, 300).map((f) => `${f.path} (+${f.additions ?? 0} −${f.deletions ?? 0})`));
  return lines.join("\n");
}

interface GhThread {
  title?: string;
  body?: string;
  state?: string;
  createdAt?: string;
  author?: { login?: string };
  labels?: { name: string }[];
  comments?: { author?: { login?: string }; body?: string; createdAt?: string }[];
  reviews?: { author?: { login?: string }; body?: string; state?: string; submittedAt?: string }[];
  files?: { path: string; additions?: number; deletions?: number }[];
  additions?: number;
  deletions?: number;
  headRefName?: string;
  baseRefName?: string;
}

/** An issue or a pull request, with its comments, through gh. */
export async function readGithubThread(link: URL, kind: "github-issue" | "github-pr", ctx: ReadCtx): Promise<ReadOut> {
  const [owner, repo, , num] = ghParts(link);
  const what = kind === "github-pr" ? "pull request" : "issue";
  ctx.step(`reading the ${what} with gh`);
  const fields = kind === "github-pr" ? "title,body,state,createdAt,author,labels,comments,reviews,files,additions,deletions,headRefName,baseRefName" : "title,body,state,createdAt,author,labels,comments";
  const out = await gh([kind === "github-pr" ? "pr" : "issue", "view", num!, "-R", `${owner}/${repo}`, "--json", fields], ctx, `Reading GitHub ${what}s`);
  const j = JSON.parse(out) as GhThread;
  return doc(link.href, link.href, j.title ?? `${owner}/${repo}#${num}`, "github", "gh", threadText(j, kind));
}
