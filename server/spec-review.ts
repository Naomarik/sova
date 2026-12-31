// The implementation files a review from before the review record was of: whether they are still what it saw.
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { join } from "node:path";
import { SpecToolRefusal } from "./spec-coding-tool";
import type { SpecReview } from "./spec-history";

/** Hash the named working files, not a commit or mtimes. Include absence for a
 * deleted implementation. Never follow links, hash devices or block on FIFOs. */
export async function implementationDigest(root: string, files: string[]): Promise<string> {
  const hash = createHash("sha256");
  const unsafe = () => new SpecToolRefusal("Need safe project-relative implementation files, not links, special files or folders.");
  if (!files.length || files.length > 512 || await realpath(root) !== root) throw unsafe();
  let remaining = 128 * 1024 * 1024;
  for (const file of [...new Set(files)].sort()) {
    const parts = file.split("/");
    if (/[\\\0]/.test(file) || parts.some(p => !p || p === "." || p === ".." || p === ".git")) throw unsafe();
    let path = root;
    let status;
    for (const part of parts) {
      path = join(path, part);
      status = await lstat(path).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== "ENOENT") throw err;
        return null;
      });
      if (!status) break;
      if (status.isSymbolicLink()) throw unsafe();
    }
    if (!status) {
      hash.update(JSON.stringify([file, null]));
      continue;
    }
    if (!status.isFile() || status.size > remaining) throw unsafe();
    const fd = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const held = await fd.stat();
      if (held.dev !== status.dev || held.ino !== status.ino || await realpath(path) !== path) throw unsafe();
      const content = createHash("sha256");
      for await (const chunk of fd.createReadStream({ autoClose: false })) {
        remaining -= chunk.length;
        if (remaining < 0) throw unsafe();
        content.update(chunk);
      }
      hash.update(JSON.stringify([file, status.mode, content.digest("hex")]));
    } finally {
      await fd.close();
    }
  }
  return hash.digest("hex");
}

/** Whether the reviewed files are still what the review saw. A deleted one changed; one that can't
 * be read says nothing. Caller must first resolve the same promise in this actor's allowed root. */
export async function implementationStanding(review: SpecReview): Promise<"current" | "code" | "unreadable"> {
  try {
    return await implementationDigest(review.root, review.files) === review.digest ? "current" : "code";
  } catch {
    return "unreadable";
  }
}
