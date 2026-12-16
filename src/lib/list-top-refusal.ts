/** How a drawing at the top of the session list is told that Sova refused a call: shared by the page (src/lib/list-top-view.ts)
    and the toolkit its code imports (src/card-toolkit/list-top.ts), so it imports nothing. */
export type ViewRefusal = "press" | "unknown" | "labels" | "busy" | "declined" | "failed" | "malformed" | "too-many";

/** A refusal's message starts so. One the drawing's code doesn't catch reaches the page as an error, and isn't a broken drawing. */
export const REFUSED = "Sova refused: ";
