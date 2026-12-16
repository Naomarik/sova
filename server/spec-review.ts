// Session-local finishing review. Opening a version is read-only. The opaque ticket is
// single-use and stays in this tool instance: neither an implementation hash oracle nor
// a way to submit a client-selected revision. No agreement or promotion runs here.
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { join } from "node:path";
import type { SessionStateWriter, ToolCtx, ToolSpec } from "../shared/harness";
import { draftDir, specRootFor, SpecToolRefusal } from "./spec-coding-tool";
import { comparePromise } from "./spec-comparison";
import { readSpecHistory, saveSpecHistory, type SpecReview } from "./spec-history";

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

/** Caller must first resolve the same id and draft in this actor's allowed root. */
export async function isReviewCurrent(review: SpecReview, revision: string): Promise<boolean> {
  if (!revision || revision !== review.revision) return false;
  try {
    return await implementationDigest(review.root, review.files) === review.digest;
  } catch {
    return false;
  }
}

interface ReviewParams {
  id?: string;
  draft?: string;
  root?: string;
  outcome: "begin" | "intent" | "finish" | SpecReview["outcome"];
  files?: string[];
  reason?: string;
  authored?: boolean;
  version?: string;
}

const answer = (text: string) => ({ content: [{ type: "text" as const, text }], details: undefined });

export function specReviewTool(writer: SessionStateWriter, enabled: (ctx: ToolCtx) => boolean, finish?: (root: string) => Promise<string>): ToolSpec<ReviewParams> {
  const tickets = new Map<string, { key: string; files: string[]; digest: string }>();
  return {
    name: "spec_review",
    label: "Spec review",
    description: "With Spec on, record intent per changed draft §id and verification notes separately. Begin per §id to compare implementation, report version + outcome; ask before rewriting stale promises or weakening agreements. Writer checks are not verdicts. Main chat: finish (root only) starts independent review when all work is done, not after replies. This can cost money; it never approves landing.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string" }, root: { type: "string" }, draft: { type: "string" },
        outcome: { type: "string", enum: ["begin", "intent", "unchanged", "updated", "stale", "disagreement", "finish"], description: "unchanged = no wording change needed" },
        files: { type: "array", items: { type: "string" }, description: "begin: relevant implementation files beyond those listed on the promise, project-relative" },
        version: { type: "string", description: "From begin (not needed for intent)" },
        authored: { type: "boolean", description: "intent: true only to attest you made this exact draft change, including via shell" },
        reason: { type: "string", maxLength: 600, description: "Except begin: why this change (intent) or review finding. No paths, private text or ids." },
      },
      required: ["outcome"], additionalProperties: false,
    },
    exposure: "model-only",
    executionMode: "sequential",
    async execute(callId, params, signal, _update, ctx) {
      if (!ctx || !enabled(ctx)) throw new SpecToolRefusal("Spec review needs Spec mode on.");
      const { id, draft, outcome, version } = params;
      const root = await realpath(specRootFor(ctx, params.root));
      if (outcome === "finish") {
        if (!finish) throw new SpecToolRefusal("Only the owning chat can finish Spec work.");
        if (Object.keys(params).some(k => k !== "outcome" && k !== "root")) throw new SpecToolRefusal("Finish reviews the whole checkout. Give only root and outcome.");
        signal?.throwIfAborted();
        return answer(await finish(root));
      }
      if (!id) throw new SpecToolRefusal("Name the promise by §id.");
      if (draft !== undefined) draftDir(draft);
      const promise = await comparePromise(root, draft, id);
      if (!promise?.revision || promise.status === "unavailable") throw new SpecToolRefusal("Can't identify this promise version. Check root, draft and §id.");
      const { title, revision } = promise;
      const base = { id, draft, root, revision, title, callId };
      const key = JSON.stringify([ctx.sessionId, root, draft, id, revision]);
      if (outcome === "begin") {
        const files = [...new Set([...promise.files, ...(params.files ?? [])])];
        if (!files.length) throw new SpecToolRefusal("Name the relevant implementation files in files.");
        const digest = await implementationDigest(root, files);
        signal?.throwIfAborted();
        const ticket = randomUUID();
        if (tickets.size >= 128) tickets.delete(tickets.keys().next().value!);
        tickets.set(ticket, { key, digest, files });
        return answer(`Compare the promise and implementation now, then report with version ${ticket}.`);
      }
      const reason = params.reason?.trim();
      if (!reason || reason.length > 600) throw new SpecToolRefusal("Give this promise's reason in at most 600 characters.");
      signal?.throwIfAborted();
      if (outcome === "intent") {
        if (!draft) throw new SpecToolRefusal("Name the draft for this intent.");
        const at = Date.now();
        const { change, before, after, pin } = promise;
        if (params.authored && change !== "reverted" && change !== "unknown" && !readSpecHistory(ctx.state()).some(e =>
          e.kind === "change" && e.id === id && e.root === root && e.draft === draft && e.pin === pin)) {
          saveSpecHistory(writer, { ...base, draft, kind: "change", at, change, before, after, pin });
        }
        saveSpecHistory(writer, { ...base, kind: "intent", at, reason });
      } else {
        const ticket = version && tickets.get(version);
        if (version) tickets.delete(version);
        if (!ticket || ticket.key !== key || await implementationDigest(root, ticket.files) !== ticket.digest) {
          throw new SpecToolRefusal("Missing or changed version. Begin again and re-check before reporting.");
        }
        signal?.throwIfAborted();
        saveSpecHistory(writer, { ...base, kind: "review", at: Date.now(), outcome, reason, digest: ticket.digest, files: ticket.files });
      }
      return answer(outcome === "stale" || outcome === "disagreement" ? "Saved. Ask for a decision before rewriting." : "Saved.");
    },
  };
}
