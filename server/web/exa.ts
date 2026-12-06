// Exa's keyless public search (the MCP endpoint pi-web-access 0.29.0 `exa.ts` calls with no key, MIT
// License, Copyright (c) 2025 Nico Bailon): at most EXA_IN_FLIGHT calls at once from this server.
import { abortError } from "./deadline";

export const EXA_MCP_URL = "https://mcp.exa.ai/mcp";
const EXA_TOOL = "web_search_exa";
/** How many Exa calls this server makes at once (q7). */
export const EXA_IN_FLIGHT = 2;

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
}

/** Exa said 429 (or its words for it). */
export class RateLimitedError extends Error {
  override name = "RateLimitedError";
}

/** Both Exa slots are taken and the caller would rather not wait. */
export class BusyError extends Error {
  override name = "BusyError";
}

let inFlight = 0;
const waiters: (() => void)[] = [];

/** How many Exa calls run now (Settings and tests). */
export const exaInFlight = (): number => inFlight;

/** One Exa slot: at once when free; when both are taken, BusyError if `wait` is false, else the next freed
    slot, handed over directly so no other caller takes it in between (or the signal's abort). */
async function takeSlot(signal: AbortSignal, wait: boolean): Promise<() => void> {
  if (inFlight >= EXA_IN_FLIGHT) {
    if (!wait) throw new BusyError("Exa is busy with other searches");
    await new Promise<void>((resolve, reject) => {
      if (signal.aborted) return reject(abortError(signal));
      const go = () => {
        signal.removeEventListener("abort", stop);
        resolve();
      };
      const stop = () => {
        const i = waiters.indexOf(go);
        if (i >= 0) waiters.splice(i, 1);
        reject(abortError(signal));
      };
      waiters.push(go);
      signal.addEventListener("abort", stop, { once: true });
    });
  } else inFlight++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = waiters.shift();
    if (next) next();
    else inFlight--;
  };
}

/** Exa's text answer → hits. Each block starts "Title: …" and has "URL: …", then Highlights or Text. Pure. */
export function parseExaText(text: string): SearchHit[] {
  return text
    .split(/(?=^Title: )/m)
    .map((block) => {
      const title = /^Title: (.+)/m.exec(block)?.[1]?.trim() ?? "";
      const url = /^URL: (.+)/m.exec(block)?.[1]?.trim() ?? "";
      let body = "";
      const t = block.indexOf("\nText: ");
      if (t >= 0) body = block.slice(t + 7);
      else {
        const h = /\nHighlights:\s*\n/.exec(block);
        if (h) body = block.slice(h.index + h[0].length);
      }
      return { title, url, snippet: body.replace(/\n---\s*$/, "").trim() };
    })
    .filter((h) => /^https?:\/\//.test(h.url));
}

/** The MCP endpoint's body (an event stream or plain JSON) → the tool's text, or the error it reports. Pure. */
export function exaResultText(body: string): string {
  type Rpc = { result?: { isError?: boolean; content?: { type: string; text?: string }[] }; error?: { code?: number; message?: string } };
  let parsed: Rpc | null = null;
  for (const line of body.split("\n")) {
    if (!line.startsWith("data:")) continue;
    try {
      const c = JSON.parse(line.slice(5).trim()) as Rpc;
      if (c?.result || c?.error) {
        parsed = c;
        break;
      }
    } catch {
      /* not this line */
    }
  }
  if (!parsed) {
    try {
      const c = JSON.parse(body) as Rpc;
      if (c?.result || c?.error) parsed = c;
    } catch {
      /* neither */
    }
  }
  if (!parsed) throw new Error("Exa gave an empty answer");
  const text = parsed.result?.content?.find((c) => c.type === "text" && c.text?.trim())?.text;
  if (parsed.error || parsed.result?.isError) {
    const why = parsed.error?.message ?? text ?? "an error";
    if (/rate.?limit|too many requests|\b429\b/i.test(why)) throw new RateLimitedError(`Exa is rate-limiting searches (${why.slice(0, 120)})`);
    throw new Error(`Exa reported ${why.slice(0, 200)}`);
  }
  if (!text) throw new Error("Exa gave an empty answer");
  return text;
}

export interface ExaOptions {
  signal: AbortSignal;
  /** Wait for a free slot when both are taken (else BusyError at once). */
  wait: boolean;
  fetch?: typeof fetch;
  url?: string;
}

/** One Exa search: up to `limit` hits. Throws RateLimitedError on 429, BusyError when busy and not waiting, else an Error with the reason. */
export async function exaSearch(query: string, limit: number, opts: ExaOptions): Promise<SearchHit[]> {
  const release = await takeSlot(opts.signal, opts.wait);
  try {
    const res = await (opts.fetch ?? fetch)(`${opts.url ?? EXA_MCP_URL}?tools=${EXA_TOOL}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: EXA_TOOL, arguments: { query, numResults: limit } } }),
      signal: opts.signal,
    });
    const body = (await res.text()).slice(0, 2_000_000);
    if (res.status === 429) throw new RateLimitedError("Exa is rate-limiting searches (429)");
    if (!res.ok) throw new Error(`Exa answered HTTP ${res.status}`);
    return parseExaText(exaResultText(body)).slice(0, limit);
  } catch (err) {
    if (opts.signal.aborted) throw abortError(opts.signal);
    if (err instanceof RateLimitedError || err instanceof BusyError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(msg.startsWith("Exa") ? msg : `Exa failed: ${msg}`);
  } finally {
    release();
  }
}
