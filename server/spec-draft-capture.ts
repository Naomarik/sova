import { relative, resolve } from "node:path";
import { canonRecord, recordsIn } from "../pi-config/extensions/spec/core/layout.mjs";
import type { SessionStateWriter, ToolCtx } from "../shared/harness";
import { specRootFor } from "./spec-coding-tool";
import { compareVersion, passages, specFile, validPromise } from "./spec-comparison";
import { readSpecHistory, saveSpecHistory } from "./spec-history";
import { chatFolders } from "./review-callers";
import { WORKTREES } from "./harness/state-kinds";

type Call = { toolCallId: string; toolName: string; input: unknown };
type Ctx = Pick<ToolCtx, "cwd" | "state">;
type FileUpdate = { root: string; draft: string; path: string; before?: string; expected: string };

function intended(body: string | undefined, name: string, input: Record<string, unknown>): string | undefined {
  if (name === "write") return typeof input.content === "string" ? input.content : undefined;
  if (!body) return;
  // Independently reconstruct the intended bytes. If another writer touched this file
  // between the call and the result, even a successful result cannot claim its changes.
  const edits = Array.isArray(input.edits) ? input.edits : [input];
  const changes: { at: number; end: number; text: string }[] = [];
  for (const { oldText, newText } of edits) {
    if (typeof oldText !== "string" || !oldText || typeof newText !== "string") return;
    const at = body.indexOf(oldText);
    if (at < 0 || at !== body.lastIndexOf(oldText)) return;
    changes.push({ at, end: at + oldText.length, text: newText });
  }
  let result = body, right = body.length;
  for (const { at, end, text } of changes.sort((a, b) => b.at - a.at)) {
    if (end > right) return;
    result = result.slice(0, at) + text + result.slice(end);
    right = at;
  }
  return result;
}

function units(path: string, body?: string): Map<string, string> {
  if (!body) return new Map();
  if (path.endsWith(".md")) return passages(body);
  return new Map(Object.entries(recordsIn(JSON.parse(body))).map(([id, record]) => [id, canonRecord(record)!]));
}

function changedIn({ path, before, expected }: Pick<FileUpdate, "path" | "before" | "expected">): string[] {
  const prev = units(path, before), next = units(path, expected);
  return [...new Set([...prev.keys(), ...next.keys()])].filter(id => validPromise(id) && prev.get(id) !== next.get(id));
}

/** A busy call's current target, not evidence of a successful change. Reading an
 * already-written or otherwise inapplicable edit identifies no pending change. */
export function pendingDraftIds(root: string, draft: string, file: string, toolName: string, args: Record<string, unknown>): string[] {
  const path = relative(resolve(root, ".sova/spec"), file);
  if (!path.startsWith(`drafts/${draft}/spec/`) || !/\.(?:md|json)$/.test(path) || !["edit", "write"].includes(toolName)) return [];
  try {
    const before = specFile(root, path);
    const expected = intended(before, toolName, args);
    if (expected === undefined || expected === before) return [];
    return changedIn({ path, before, expected }).filter(id => compareVersion(root, draft, id, path));
  } catch { return []; }
}

/** Capture is observational only. It neither gates a tool nor writes to the checkout. One
 * instance per actor; blocked calls, failed calls and abandoned turns earn no change. */
export class DraftCapture {
  private readonly calls = new Map<string, FileUpdate>();

  start(event: Call, ctx: Ctx): void {
    const { toolName, toolCallId } = event;
    if (toolName !== "edit" && toolName !== "write") return;
    const input = event.input as Record<string, unknown>;
    if (!ctx.cwd || typeof input?.path !== "string") return;
    const file = resolve(ctx.cwd, input.path);
    const m = /^(.*)\/\.sova\/spec\/(drafts\/([a-z0-9][a-z0-9_-]{0,63})\/spec\/.+\.(?:md|json))$/.exec(file);
    if (!m) return;
    try {
      const root = specRootFor(ctx, m[1]), path = m[2]!, draft = m[3]!;
      const before = specFile(root, path);
      const expected = intended(before, toolName, input);
      if (expected !== undefined && expected !== before) this.calls.set(toolCallId, { root, draft, path, before, expected });
    } catch { /* No attributable before image. */ }
  }

  close(callId: string): void { this.calls.delete(callId); }

  finish(event: { toolCallId: string; isError?: boolean }, writer: SessionStateWriter, signal?: AbortSignal): void {
    const callId = event.toolCallId;
    const edit = this.calls.get(callId);
    this.close(callId);
    if (!edit || event.isError || signal?.aborted) return;
    const { root, draft, path, expected } = edit;
    try {
      if (specFile(root, path) !== expected) return;
      const at = Date.now();
      for (const id of changedIn(edit)) {
        const version = compareVersion(root, draft, id, path);
        if (!version) continue;
        const { title, revision, before, after, pin } = version;
        // A record writer can never claim a wording change made by another actor,
        // even if the proposed words differ from the draft's own baseline.
        const change = path.endsWith(".json") && version.change !== "reverted" ? "details" : version.change;
        saveSpecHistory(writer, { kind: "change", callId, root, draft, id, title, revision, at, change, before, after, pin });
      }
    } catch { /* Damaged draft or state write failure: never alter the tool's own outcome. */ }
  }

  /** The actor says, with its reason (`intent`, `authored`), that it made the change a draft holds now, by shell or
   * otherwise: it is on its own record once, as an edit it made with a tool is. The server took the call already. */
  attest(event: { toolCallId: string; toolName: string; input: unknown; isError?: boolean }, writer: SessionStateWriter, ctx: Ctx): void {
    const input = event.input as { op?: unknown; id?: unknown; draft?: unknown; root?: unknown; authored?: unknown } | undefined;
    if (event.toolName !== "spec_review" || event.isError || input?.op !== "intent" || input.authored !== true || !ctx.cwd) return;
    const { id, draft, root: named } = input;
    if (typeof id !== "string" || typeof draft !== "string") return;
    try {
      // With no root named it is the one folder that has the draft, as the server takes it.
      const roots = typeof named === "string" ? [specRootFor(ctx, named)] : chatFolders(ctx.cwd, ctx.state().latest(WORKTREES)?.data).filter(root => compareVersion(root, draft, id));
      const version = roots.length === 1 ? compareVersion(roots[0]!, draft, id) : undefined;
      if (!version || version.change === "reverted" || version.change === "unknown") return;
      const { title, revision, change, before, after, pin } = version, root = roots[0]!;
      if (readSpecHistory(ctx.state()).some(e => e.kind === "change" && e.id === id && e.root === root && e.draft === draft && e.pin === pin)) return;
      saveSpecHistory(writer, { kind: "change", callId: event.toolCallId, root, draft, id, title, revision, at: Date.now(), change, before, after, pin });
    } catch { /* A draft or root that can't be read: nothing to attribute. */ }
  }
}
