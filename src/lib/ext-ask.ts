/**
 * One question to an extension about a place on Sova's screens (GET /ext/<id>/api/screens/<place>, through the proxy,
 * which strips Sova's token): the answer as JSON, or a throw for one that is late, too large, not JSON or not HTTP 2xx.
 * The time limit holds even for an answer that never heeds the abort.
 */
import { readCappedJson } from "./reply-slot";

export type ExtFetch = (url: string, init: RequestInit) => Promise<Response>;

export async function askExtension(fetch: ExtFetch, url: string, opts: { timeoutMs: number; maxBytes: number; signal?: AbortSignal }): Promise<unknown> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), opts.timeoutMs);
  const stop = () => ac.abort();
  if (opts.signal?.aborted) stop();
  opts.signal?.addEventListener("abort", stop, { once: true });
  const late = new Promise<never>((_, fail) => {
    const say = () => fail(new Error(`no answer in ${opts.timeoutMs / 1000} s`));
    if (ac.signal.aborted) say();
    else ac.signal.addEventListener("abort", say, { once: true });
  });
  try {
    return await Promise.race([
      fetch(url, { signal: ac.signal, headers: { accept: "application/json" }, credentials: "same-origin" }).then((res) => readCappedJson(res, opts.maxBytes)),
      late,
    ]);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", stop);
  }
}

const warned = new Set<string>();
/** The console warning for an extension that got something wrong: once per message, not per question. */
export function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}
