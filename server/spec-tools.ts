import type { PiExtensionAPI } from "./harness/pi/extension-types";
import type { ToolSpec } from "../shared/harness";
import { CARD_RECORD_EVENT, type CardAnswer, type CardRecordAsk } from "../pi-config/extensions/mode/events.ts";
import { toolStateWriter } from "./harness/pi/state";
import { toolCtx, toPiTool } from "./harness/pi/tools";
import { specCodingTool } from "./spec-coding-tool";
import { DraftCapture } from "./spec-draft-capture";
import { KeptLists } from "./spec-kept";

/** The spec look-up of a chat (`worker` false) or a worker, and the review tool where the server declared it (`review`,
 * its declaration as this process registers it: the call runs in the server, which knows the caller by the link).
 * Nothing here says who may review: a chat process that was declared none has none. */
export function specToolExtension(o: { worker?: boolean; review?: ToolSpec; putCard?: (doc: unknown, cards: unknown) => Promise<CardAnswer> } = {}) {
  return {
    name: "sova-spec",
    hidden: true,
    factory(pi: PiExtensionAPI) {
      const writer = toolStateWriter(pi);
      pi.registerTool(toPiTool(specCodingTool()));
      // A chat's is registered inactive: the modes engine keeps it in the loadout only while Spec is on. A worker is
      // declared it only when it started with Spec on.
      if (o.review) pi.registerTool({ ...toPiTool(o.review), ...(o.worker ? {} : { defaultActive: false }) } as never);
      // A card of differences goes into its work's record, in the server, before align saves it, whether or not Spec is on.
      if (o.putCard) pi.events?.on(CARD_RECORD_EVENT, (ask) => {
        const { doc, cards, reply } = ask as CardRecordAsk;
        reply(o.putCard!(doc, cards));
      });
      const capture = new DraftCapture();
      pi.on("tool_call", async (event, ctx) => { await capture.start(event, toolCtx(ctx)); });
      // A chat's own agreed lists, saved as they change, and at a turn's end the promises their drafts change; a worker's record keeps none (§app.subagents-pane/spec-tab-kept).
      const kept = o.worker ? undefined : new KeptLists();
      pi.on("tool_result", async (event, ctx) => {
        capture.finish(event, writer, ctx.signal);
        kept?.check(toolCtx(ctx), writer);
      });
      if (kept) pi.on("turn_end", async (_event, ctx) => kept.check(toolCtx(ctx), writer, true));
      pi.on("tool_execution_end", async (event) => { capture.close(event.toolCallId); });
    },
  };
}
