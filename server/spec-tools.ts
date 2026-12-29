import { parseMinorFlag } from "../pi-config/extensions/mode/minor.ts";
import type { PiExtensionAPI } from "./harness/pi/extension-types";
import type { ToolCtx } from "../shared/harness";
import { toolStateWriter } from "./harness/pi/state";
import { toolCtx, toPiTool } from "./harness/pi/tools";
import { chatModeOf } from "./mode-state";
import { specCodingTool } from "./spec-coding-tool";
import { DraftCapture } from "./spec-draft-capture";
import { specReviewTool } from "./spec-review";

/** A chat and its workers each get their own writer and review tickets. As in the
 * modes engine, a worker takes Spec from its launch flags or dedicated census
 * slot (code-writing workers), never the host default. */
export function specToolExtension(workerFlags?: Record<string, string | true> | null, writerWorker = false) {
  return {
    name: "sova-spec",
    hidden: true,
    factory(pi: PiExtensionAPI) {
      const writer = toolStateWriter(pi);
      const specOn = (ctx: ToolCtx) => workerFlags === undefined
        ? chatModeOf(ctx.state()).minorModes.includes("spec")
        : writerWorker || parseMinorFlag(workerFlags?.minor)?.minorModes.includes("spec") === true;
      pi.registerTool(toPiTool(specCodingTool()));
      // A spec-mode tool: registered inactive, in the loadout only while Spec is on (§app.spec-lookup/spec-tool).
      pi.registerTool({ ...toPiTool(specReviewTool(writer, specOn)), defaultActive: false } as never);
      // A worker has no mode menu of its own: its launch flags decide, so the extension keeps the tool in step.
      if (workerFlags !== undefined) {
        const sync = (ctx: ToolCtx) => {
          try {
            const want = specOn(ctx), current = pi.getActiveTools(), has = current.includes("spec_review");
            if (want && !has) pi.setActiveTools([...current, "spec_review"]);
            else if (!want && has) pi.setActiveTools(current.filter((t) => t !== "spec_review"));
          } catch {
            // Before the session exists there is no loadout to change; session_start syncs it.
          }
        };
        pi.on("session_start", async (_event, ctx) => sync(toolCtx(ctx)));
        pi.on("before_agent_start", async (_event, ctx) => sync(toolCtx(ctx)));
      }
      const capture = new DraftCapture();
      pi.on("tool_call", async (event, ctx) => { await capture.start(event, toolCtx(ctx)); });
      pi.on("tool_result", async (event, ctx) => { await capture.finish(event, writer, ctx.signal); });
      pi.on("tool_execution_end", async (event) => { capture.close(event.toolCallId); });
    },
  };
}
