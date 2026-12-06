// A guarded HTTP GET for the web tools: public addresses only (checked on every redirect hop, in the
// connection's own lookup), a body cap counted after decompression, a stall limit between bytes, and
// the call's deadline. node:http(s), so the lookup can be pinned (fetch can't take one).
import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import type { Readable } from "node:stream";
import { checkLink, guardedLookup, type Resolve } from "./guard";
import { abortError } from "./deadline";

export const USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

export interface GetOptions {
  signal: AbortSignal;
  /** The most body bytes (after decompression) kept. */
  maxBytes: number;
  /** Past maxBytes: "cut" keeps what fits and says so (truncated), "fail" throws. */
  overflow: "cut" | "fail";
  accept?: string;
  headers?: Record<string, string>;
  maxRedirects?: number;
  /** No byte for this long ends the read (a stalled or trickling host). Default 15 s. */
  stallMs?: number;
  /** Tests: the resolver, and the addresses (their loopback fixtures) let through. */
  resolve?: Resolve;
  allow?: (address: string) => boolean;
}

export interface GetResult {
  /** The final URL, after redirects. */
  url: string;
  status: number;
  headers: http.IncomingHttpHeaders;
  contentType: string;
  body: Buffer;
  truncated: boolean;
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

/** A body larger than the cap, with overflow "fail". */
export class TooLargeError extends Error {
  override name = "TooLargeError";
}

export const mb = (bytes: number): string => `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`;

/** GET `link`, following up to `maxRedirects` redirects, each hop guarded. Non-2xx answers are returned, not thrown. */
export async function guardedGet(link: string, opts: GetOptions): Promise<GetResult> {
  let url = checkLink(link, opts.allow);
  const seen = new Set<string>();
  const max = opts.maxRedirects ?? 5;
  for (let hop = 0; ; hop++) {
    seen.add(url.href);
    const res = await oneGet(url, opts);
    const location = res.headers.location;
    if (!REDIRECTS.has(res.status) || !location) return res;
    if (hop >= max) throw new Error(`too many redirects (more than ${max})`);
    const next = checkLink(new URL(location, url), opts.allow);
    if (seen.has(next.href)) throw new Error(`the link redirects in a loop (${next.href})`);
    url = next;
  }
}

function oneGet(url: URL, opts: GetOptions): Promise<GetResult> {
  return new Promise((resolve, reject) => {
    if (opts.signal.aborted) return reject(abortError(opts.signal));
    let settled = false;
    let stall: ReturnType<typeof setTimeout> | undefined;
    const stallMs = opts.stallMs ?? 15_000;
    const done = (err: Error | null, value?: GetResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(stall);
      opts.signal.removeEventListener("abort", onAbort);
      if (err) {
        req.destroy();
        reject(err);
      } else resolve(value!);
    };
    const onAbort = () => done(abortError(opts.signal));
    const armStall = () => {
      clearTimeout(stall);
      stall = setTimeout(() => done(new Error(`${url.host} stopped sending (nothing for ${Math.round(stallMs / 1000)} s)`)), stallMs);
      stall.unref?.();
    };
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(
      url,
      {
        method: "GET",
        headers: {
          "User-Agent": USER_AGENT,
          Accept: opts.accept ?? "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          "Accept-Encoding": "gzip, deflate, br",
          ...opts.headers,
        },
        lookup: guardedLookup(opts.resolve, opts.allow) as never,
        // No connection reuse: each hop dials (and so checks) its own address.
        agent: false,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const contentType = String(res.headers["content-type"] ?? "").toLowerCase();
        if (REDIRECTS.has(status) && res.headers.location) {
          res.resume();
          return done(null, { url: url.href, status, headers: res.headers, contentType, body: Buffer.alloc(0), truncated: false });
        }
        const declared = Number(res.headers["content-length"]);
        if (opts.overflow === "fail" && declared > opts.maxBytes && !res.headers["content-encoding"]) {
          res.destroy();
          return done(new TooLargeError(`it is ${mb(declared)}, over the ${mb(opts.maxBytes)} limit`));
        }
        let body: Readable = res;
        const enc = String(res.headers["content-encoding"] ?? "").toLowerCase().trim();
        if (enc === "gzip" || enc === "x-gzip") body = res.pipe(zlib.createGunzip());
        else if (enc === "deflate") body = res.pipe(zlib.createInflate());
        else if (enc === "br") body = res.pipe(zlib.createBrotliDecompress());
        const chunks: Buffer[] = [];
        let size = 0;
        armStall();
        res.on("data", armStall);
        body.on("data", (c: Buffer) => {
          if (settled) return;
          if (size + c.length > opts.maxBytes) {
            if (opts.overflow === "fail") return done(new TooLargeError(`it is over the ${mb(opts.maxBytes)} limit`));
            chunks.push(c.subarray(0, opts.maxBytes - size));
            size = opts.maxBytes;
            // Settled first: the destroy below reports the connection as aborted.
            done(null, { url: url.href, status, headers: res.headers, contentType, body: Buffer.concat(chunks), truncated: true });
            return res.destroy();
          }
          chunks.push(c);
          size += c.length;
        });
        body.on("end", () => done(null, { url: url.href, status, headers: res.headers, contentType, body: Buffer.concat(chunks), truncated: false }));
        body.on("error", (err: Error) => done(new Error(`${url.host}: ${err.message}`)));
        res.on("error", (err: Error) => done(new Error(`${url.host}: ${err.message}`)));
        res.on("aborted", () => done(new Error(`${url.host} closed the connection mid-answer`)));
      },
    );
    opts.signal.addEventListener("abort", onAbort, { once: true });
    armStall();
    req.on("error", (err: Error) => done(err.name === "BlockedAddressError" ? err : new Error(requestErrorText(err, url.host, url.protocol === "https:"))));
    req.end();
  });
}

const CODE_WORDS: Record<string, string> = {
  ECONNREFUSED: "couldn't connect to {host} (connection refused)",
  ETIMEDOUT: "couldn't connect to {host} (timed out)",
  ECONNRESET: "{host} closed the connection",
  EHOSTUNREACH: "couldn't connect to {host} (host unreachable)",
  ENETUNREACH: "couldn't connect to {host} (network unreachable)",
  ENOTFOUND: "can't find {host}",
  EAI_AGAIN: "can't find {host} (name lookup failed)",
  CERT_HAS_EXPIRED: "{host}'s certificate has expired",
  DEPTH_ZERO_SELF_SIGNED_CERT: "{host}'s certificate isn't trusted (self-signed)",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "{host}'s certificate isn't trusted",
  ERR_TLS_CERT_ALTNAME_INVALID: "{host}'s certificate is for another name",
};

/**
 * A failed request's reason (before any answer came; `secure`: over https) in plain words, never empty: its code's words when known, else its own
 * message, else the first of an AggregateError's errors (Bun's happy-eyeballs connect failure has
 * message "" and a code), else the bare code. Pure.
 */
export function requestErrorText(err: unknown, host: string, secure = false): string {
  const e = err as { message?: unknown; code?: unknown; errors?: unknown[] } | null;
  const inner = Array.isArray(e?.errors) ? (e!.errors[0] as { message?: unknown; code?: unknown } | undefined) : undefined;
  const code = String(e?.code ?? inner?.code ?? "");
  // An https host that hangs up before any answer: Bun reports a refused certificate this way.
  if (secure && code === "ECONNRESET") return `${host} closed the connection before answering (often a certificate or TLS problem)`;
  if (CODE_WORDS[code]) return CODE_WORDS[code]!.replace("{host}", host);
  const msg = [e?.message, inner?.message].map((m) => (typeof m === "string" ? m.trim() : "")).find(Boolean);
  if (msg) return msg.startsWith(host) ? msg : `${host}: ${msg}`;
  return `couldn't reach ${host}${code ? ` (${code})` : ""}`;
}

/** The charset a response names (Content-Type, else a <meta> in its first bytes), as a TextDecoder label. Pure. */
export function charsetOf(contentType: string, head: Buffer): string {
  const fromType = /charset=["']?([\w-]+)/i.exec(contentType)?.[1];
  const fromMeta = fromType ? undefined : /<meta[^>]+charset=["']?([\w-]+)/i.exec(head.subarray(0, 4096).toString("latin1"))?.[1];
  return (fromType ?? fromMeta ?? "utf-8").toLowerCase();
}

/** A body as text, by its charset (UTF-8 when the label is unknown). */
export function decodeBody(body: Buffer, contentType: string): string {
  const label = charsetOf(contentType, body);
  try {
    return new TextDecoder(label).decode(body);
  } catch {
    return new TextDecoder("utf-8").decode(body);
  }
}
