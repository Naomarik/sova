import { parseMinorFlag } from "../pi-config/extensions/mode/minor.ts";
import type { PiExtensionAPI } from "./harness/pi/extension-types";
import { toolStateWriter } from "./harness/pi/state";
import { toolCtx, toPiTool } from "./harness/pi/tools";
import { chatModeOf } from "./mode-state";
import { specCodingTool } from "./spec-coding-tool";
import { DraftCapture } from "./spec-draft-capture";
import { specReviewTool } from "./spec-review";

/** A chat and its workers each get their own writer and review tickets. As in the
 * modes engine, a worker takes Spec from its launch flags or dedicated census
 * slot (code-writing workers), never the host default. */
export function specToolExtension(workerFlags?: Record<string, string | true> | null, writerWorker = false, finish?: (root: string) => Promise<string>) {
  return {
    name: "sova-spec",
    hidden: true,
    factory(pi: PiExtensionAPI) {
      const writer = toolStateWriter(pi);
      pi.registerTool(toPiTool(specCodingTool()));
      pi.registerTool(toPiTool(specReviewTool(writer, ctx => workerFlags === undefined
        ? chatModeOf(ctx.state()).minorModes.includes("spec")
        : writerWorker || parseMinorFlag(workerFlags?.minor)?.minorModes.includes("spec") === true, finish)));
      const capture = new DraftCapture();
      pi.on("tool_call", async (event, ctx) => { await capture.start(event, toolCtx(ctx)); });
      pi.on("tool_result", async (event, ctx) => { await capture.finish(event, writer, ctx.signal); });
      pi.on("tool_execution_end", async (event) => { capture.close(event.toolCallId); });
    },
  };
}
