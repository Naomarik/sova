// The served service worker carries the build it seeds. public/sw.js seeds its install cache from
// assets/sova-chunks.json (the build's list of every client chunk), but only when the browser sees a
// new worker: a byte-identical sw.js is never installed again, so a release whose chunks were renamed
// left install un-run and the new screens unseeded for anyone who had the old worker. The build
// therefore replaces public/sw.js's stamp with a digest of that manifest (vite.config.ts's
// sova-sw-stamp), and the cache name carries it, so new files mean a new worker, a new install and a
// fresh cache. Nothing is fetched to find this out: the worker's own bytes say it.
//
// The repo's public/sw.js keeps the placeholder and stays valid JS read on its own, as
// src/lib/sw.test.ts loads it.
import { createHash } from "node:crypto";

/** What public/sw.js holds where the build's digest goes. */
export const SW_STAMP_PLACEHOLDER = "__SOVA_BUILD_STAMP__";

/** The stamp a manifest earns: 12 hex characters of its digest. */
export function buildStamp(manifest: string): string {
  return createHash("sha256").update(manifest).digest("hex").slice(0, 12);
}

/** The worker as the build serves it: the placeholder is the manifest's digest. */
export function stampWorker(source: string, manifest: string): string {
  const token = `"${SW_STAMP_PLACEHOLDER}"`;
  const at = source.indexOf(token);
  if (at < 0 || source.indexOf(token, at + token.length) >= 0) {
    throw new Error(`the service worker must hold "${SW_STAMP_PLACEHOLDER}" exactly once for the build to stamp it`);
  }
  return source.replace(token, `"${buildStamp(manifest)}"`);
}
