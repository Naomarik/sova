// Tests only: a chat's saved conversation as pi writes it (one JSONL line per entry, each parented on the one before
// unless moved with `at`), for the merge queue's check of the user's typed word (typed-word.ts, typed-check.ts).
import { writeFileSync } from "node:fs";
import type { HEntry } from "../../shared/harness";
import { parsePiBranch } from "../harness/pi/reader";

const T = "2026-12-01T00:00:00.000Z";

export class Convo {
  readonly lines: Record<string, unknown>[] = [];
  /** The entry the next one is parented on. */
  leaf: string | null = null;
  private n = 0;

  constructor(
    readonly cwd: string,
    readonly id = "0199dddd-0000-7000-8000-000000000001",
  ) {
    this.lines.push({ type: "session", version: 3, id, timestamp: T, cwd });
  }

  private add(e: Record<string, unknown>): string {
    const id = `e${++this.n}`;
    this.lines.push({ type: e.type, id, parentId: this.leaf, timestamp: T, ...e });
    this.leaf = id;
    return id;
  }

  /** A user message: the text as typed (a string content when `asString`). */
  user(text: string, o: { asString?: boolean } = {}): string {
    return this.add({ type: "message", message: { role: "user", content: o.asString ? text : [{ type: "text", text }], timestamp: 0 } });
  }

  reply(text = "ok"): string {
    return this.add({ type: "message", message: { role: "assistant", content: [{ type: "text", text }], provider: "stub", model: "stub", api: "stub", stopReason: "stop", timestamp: 0 } });
  }

  /** A sent marker naming `targetId` (landing.ts SENT_MARKERS' keys). */
  marker(customType: string, targetId: string): string {
    return this.add({ type: "custom", customType, data: { v: 1, targetId } });
  }

  /** The model's `worktree land` call and the tool's result, as the tool writes it (details.landing on success). */
  land(branch: string, commit: string, o: { isError?: boolean; tool?: string; word?: Record<string, unknown> } = {}): string {
    const call = `call_${this.n + 1}`;
    this.add({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: call, name: o.tool ?? "worktree", arguments: { action: "land" } }], provider: "stub", model: "stub", api: "stub", stopReason: "toolUse", timestamp: 0 } });
    const details = o.isError ? {} : { landing: { branch, commit, withoutSpecs: false, withoutReview: false, ...o.word }, trees: [] };
    return this.add({ type: "message", message: { role: "toolResult", toolCallId: call, toolName: o.tool ?? "worktree", content: [{ type: "text", text: o.isError ? "refused" : `Queued ${branch}` }], details, isError: o.isError === true, timestamp: 0 } });
  }

  /** `worktree land` over several branches, as the tool writes it: `details.landing` names the 1st and the whole set,
   *  each at its place, and the order the chat chose. */
  landSet(set: readonly { branch: string; commit: string }[], order?: "strict" | "any", o: { isError?: boolean } = {}): string {
    const call = `call_${this.n + 1}`;
    this.add({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: call, name: "worktree", arguments: { action: "land", paths: set.map((b) => b.branch), ...(order ? { order } : {}) } }], provider: "stub", model: "stub", api: "stub", stopReason: "toolUse", timestamp: 0 } });
    const landing = { branch: set[0]!.branch, commit: set[0]!.commit, withoutSpecs: false, withoutReview: false, ...(order ? { order } : {}), set: set.map((b, i) => ({ ...b, position: i + 1 })) };
    return this.add({ type: "message", message: { role: "toolResult", toolCallId: call, toolName: "worktree", content: [{ type: "text", text: o.isError ? "refused" : `Queued ${set.length} branches` }], details: o.isError ? {} : { landing, trees: [] }, isError: o.isError === true, timestamp: 0 } });
  }

  /** `worktree reorder`, as the tool writes it: `details.reorder` with its id, the new order and the order. */
  reorder(id: string, set: readonly { branch: string; commit: string }[], order?: "strict" | "any"): string {
    const call = `call_${this.n + 1}`;
    this.add({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: call, name: "worktree", arguments: { action: "reorder", paths: set.map((b) => b.branch) } }], provider: "stub", model: "stub", api: "stub", stopReason: "toolUse", timestamp: 0 } });
    return this.add({ type: "message", message: { role: "toolResult", toolCallId: call, toolName: "worktree", content: [{ type: "text", text: "Asked" }], details: { reorder: { id, set: set.map((b, i) => ({ ...b, position: i + 1 })), ...(order ? { order } : {}) }, trees: [] }, isError: false, timestamp: 0 } });
  }

  /** The chat's tracked worktrees (the worktrees extension's entry). */
  tracks(path: string, branch: string, how: "created" | "attached" = "created"): string {
    return this.add({ type: "custom", customType: "worktrees", data: { version: 1, trees: [{ path, branch, base: "0".repeat(40), status: "active", session: this.id, how, at: 0 }] } });
  }

  /** The chat's tracked worktrees, several at once (the entry is a whole snapshot: the newest wins). */
  tracksAll(trees: readonly { path: string; branch: string }[]): string {
    return this.add({ type: "custom", customType: "worktrees", data: { version: 1, trees: trees.map((t) => ({ path: t.path, branch: t.branch, base: "0".repeat(40), status: "active", session: this.id, how: "created", at: 0 })) } });
  }

  /** Continue from `id` (a rewind: what follows is a new branch beside the old one). */
  at(id: string | null): this {
    this.leaf = id;
    return this;
  }

  text(): string {
    return `${this.lines.map((l) => JSON.stringify(l)).join("\n")}\n`;
  }

  /** The active branch as the server reads the saved file (the neutral reader's parse). */
  history(): HEntry[] {
    return parsePiBranch(this.text()).branch;
  }

  write(path: string): string {
    writeFileSync(path, this.text());
    return path;
  }
}
