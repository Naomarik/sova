import { agentRoot } from "./state-root";
import { endReviewInForce, endReviewPath, writeEndReview } from "../pi-config/extensions/mode/end-review.ts";
import type { EndReviewInfo } from "../shared/protocol";
import type { InForceOf } from "../shared/settings-kit/read-point";

/**
 * Settings → General's **End review** (§app.settings-dialog/end-review): the normal per-computer switch, on by default,
 * covering only the end check and its differences card. The file (`<agent dir>/end-review.json`) and its rules are the
 * mode extension's (pi-config/extensions/mode/end-review.ts), so that module has the one parse and the one write; the
 * mode engine, its prompt and hand-over and the done mark read it there. This module is only the server's row read and
 * save over that same module.
 */

/** The normal setting's read point, as the settings kit reads it. */
export type EndReviewInForce = InForceOf<"general.end-review">;

/** Each value in force over one read of the setting's file: for the row's GET. */
export const endReviewInForceAt = (dir = agentRoot()): EndReviewInForce => endReviewInForce(dir);

/** GET /api/settings/end-review: the switch in force and the file's path for the screen's footnote. */
export function endReviewInfo(dir = agentRoot()): EndReviewInfo {
  return { on: endReviewInForceAt(dir)["general.end-review"].value, file: endReviewPath(dir) };
}

/** PUT /api/settings/end-review: `{ on: true | false }`; anything else is refused in the declaration's words. */
export function saveEndReview(body: unknown, dir = agentRoot()): EndReviewInfo | { error: string } {
  const on = body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>).on : undefined;
  if (typeof on !== "boolean") return { error: "Expected on to be true or false." };
  const refused = writeEndReview(dir, on);
  if (refused) return refused;
  return endReviewInfo(dir);
}
