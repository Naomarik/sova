// Asking extensions before an edit, pi's half (§app.extensions/edit-ask; the rules are server/edit-ask.ts): an inline
// extension every chat, worker and team member loads. pi runs every tool call of every model here, Claude Code's and
// Antigravity's included, so this one hook sees them all. pi BLOCKS a call whose handler throws, so nothing here may:
// whatever goes wrong, the edit is made and the server is told it went unchecked. While nothing asks, it does nothing.
import { randomUUID } from "node:crypto";
import { CHANGE_MAX, EDIT_ALLOWED_NOTE, EDIT_ASK_QUIET_MS, EDIT_ASK_WAIT_MS, EDIT_TOOLS, type EditChange } from "../../../shared/edit-asks";
import { type EditAskPort, EditReports, editsAsked, onEditsAsked } from "../../edit-ask-port";
import { noteMessage } from "../../project-services/note";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { PiExtensionAPI } from "./extension-types";
import { toolCtx } from "./tools";

const isStr = (v: unknown): v is string => typeof v === "string";

/** What the tool was given, without its path; past CHANGE_MAX, only that it was too large. */
export function changeOf(tool: string, input: Record<string, unknown>): EditChange {
  const edits = Array.isArray(input.edits) ? input.edits : [];
  const change: EditChange =
    tool === "write"
      ? { content: isStr(input.content) ? input.content : "" }
      : { edits: edits.flatMap((e: { oldText?: unknown; newText?: unknown } | null) => (isStr(e?.oldText) && isStr(e?.newText) ? [{ oldText: e.oldText, newText: e.newText }] : [])) };
  const size = "content" in change ? change.content.length : "edits" in change ? change.edits.reduce((n, e) => n + e.oldText.length + e.newText.length, 0) : 0;
  return size > CHANGE_MAX ? { tooLarge: true } : change;
}

/** Why there is no answer: none within the time, or Stop came first. */
type Unanswered = "late" | "stopped";

/** The port's answer (null: it has none to give, or failed), waited for no longer than `ms`, and not once `stop` fires. */
async function within<T>(p: () => Promise<T | null>, ms: number, stop?: AbortSignal): Promise<T | null | Unanswered> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped: (() => void) | undefined;
  try {
    if (stop?.aborted) return "stopped";
    return await Promise.race([
      p(),
      new Promise<Unanswered>((r) => {
        timer = setTimeout(() => r("late"), ms);
        stop?.addEventListener("abort", (stopped = () => r("stopped")), { once: true });
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (stopped) stop?.removeEventListener("abort", stopped);
  }
}

/** The entry of the reply that makes this call, looked for from the chat's end back to that reply alone. */
function entryOfCall(sm: ExtensionContext["sessionManager"], callId: string): string | undefined {
  let e = sm.getLeafEntry();
  // What stands between them: the results of its other calls, and notes.
  while (e && !(e.type === "message" && (e.message.role === "assistant" || e.message.role === "user"))) e = e.parentId ? sm.getEntry(e.parentId) : undefined;
  return e?.type === "message" && e.message.role === "assistant" && e.message.content.some((b) => b.type === "toolCall" && b.id === callId) ? e.id : undefined;
}

export function editAskExtension(port: () => EditAskPort, opts: { asked?: () => boolean; waitMs?: number; now?: () => number } = {}) {
  const asked = opts.asked ?? editsAsked;
  const waitMs = opts.waitMs ?? EDIT_ASK_WAIT_MS;
  const now = opts.now ?? Date.now;
  return {
    name: "sova-edit-ask",
    hidden: true,
    factory: (pi: PiExtensionAPI) => {
      // A server that let one question go unanswered isn't waited for again this long: a hung or slow one would else
      // cost every edit the whole wait. Its word that there is something to ask ends that (a new link, a change); that it
      // took a report, or answered late, says nothing of the next question.
      let quietUntil = 0;
      const missed = () => void (quietUntil = now() + EDIT_ASK_QUIET_MS);
      const reports = new EditReports(async (r) => ((await within(() => port().report(r), waitMs)) === true ? true : null));
      /** Calls whose end is told back: they use an Allow Once, or their answer wasn't waited for and may have taken one. */
      const told = new Map<string, { sessionId: string; ask: string }>();
      const stop = onEditsAsked(() => {
        quietUntil = 0;
        void reports.flush();
      });
      pi.on("session_shutdown", () => stop());

      pi.on("tool_call", async (event, ctx) => {
        try {
          if (!EDIT_TOOLS.has(event.toolName) || !asked()) return undefined;
          const input = event.input as Record<string, unknown>;
          if (!isStr(input?.path)) return undefined;
          const entry = entryOfCall(ctx.sessionManager, event.toolCallId);
          const ask = { ask: randomUUID(), ...(entry ? { entry } : {}), sessionId: ctx.sessionManager.getSessionId(), cwd: ctx.cwd, callId: event.toolCallId, tool: event.toolName, path: input.path };
          if (now() < quietUntil) {
            reports.add({ kind: "missed", ask });
            return undefined;
          }
          const v = await within(() => port().ask({ ...ask, change: changeOf(event.toolName, input) }), waitMs, ctx.signal);
          if (v === "late") missed();
          if (v === null || v === "late" || v === "stopped") {
            told.set(event.toolCallId, ask);
            // Stopped, pi makes no edit of it: there is nothing to say.
            if (v !== "stopped") reports.add({ kind: "missed", ask });
            return undefined;
          }
          if ("refuse" in v) return isStr(v.refuse) && v.refuse ? { block: true, reason: v.refuse } : undefined;
          if (v.allowed) told.set(event.toolCallId, ask);
          return undefined;
        } catch (err) {
          console.warn(`[edit-ask] ${err instanceof Error ? err.message : String(err)}`);
          return undefined;
        }
      });

      pi.on("tool_execution_end", (event) => {
        const of = told.get(event.toolCallId);
        if (!of) return;
        told.delete(event.toolCallId);
        reports.add({ kind: "ended", sessionId: of.sessionId, ask: of.ask, ok: !event.isError });
      });

      // What you allowed while this chat wasn't working, at its next turn.
      pi.on("before_agent_start", async (_event, ctx) => {
        try {
          if (!asked() || now() < quietUntil) return undefined;
          void reports.flush();
          const c = toolCtx(ctx);
          const had = c.branch().flatMap((h) => (h.kind === "note" && !h.inMessage && h.noteType === EDIT_ALLOWED_NOTE ? [(h.details as { upTo?: unknown } | undefined)?.upTo] : [])).filter(isStr).at(-1);
          const note = await within(() => port().note(c.sessionId, had ?? null), waitMs, ctx.signal);
          if (note === "late") missed();
          if (!note || typeof note === "string") return undefined;
          const message = noteMessage(note.text, EDIT_ALLOWED_NOTE);
          return { message: { ...message, details: { ...message.details, upTo: note.upTo } } };
        } catch {
          return undefined;
        }
      });
    },
  };
}
