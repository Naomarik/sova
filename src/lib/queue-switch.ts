// A project's merge queue switch (kept on this computer): the words its places say, the turn-off confirm's line, and
// how a press reads the server's answer (POST /api/merge-queue/projects/:project/switch, api.ts switchMergeQueue). Pure.

/** What is in line when the queue would be turned off (the route's 409 needs-confirm `error.inLine`). */
export interface InLine {
  /** Approved branches not checking now (in line, back with their chat, waiting for you). */
  waiting: number;
  checking: number;
  branches: string[];
  /** Branches (among `branches`) whose pull or merge request is open on the host: it stays open, untouched. */
  openRequests?: string[];
}

/** The route's answer once the switch moved (or already stood). */
export interface SwitchResult {
  on: boolean;
  changed: boolean;
  /** Entries taken out of line by a turn-off. */
  removed?: number;
}

/** The tag beside the switch: where the setting lives. */
export const SWITCH_TAG = "This computer";

/** The off line's two sentences (the tab's banner: its title, then its body). */
export const offParts = (target: string): { title: string; body: string } => ({
  title: "The merge queue is off for this project.",
  body: `Its chats merge branches into ${target} themselves when you ask.`,
});
/** The off line, on the project's Merge Queue tab and in Settings → Merge Queue. */
export const offLine = (target: string): string => `${offParts(target).title} ${offParts(target).body}`;

/** Change Setup's place on a project whose queue is off. */
export const OFF_SETUP_LINE = "Turn the queue on to change its setup.";

/** The Releases tab's line in Start's place while the queue is off. */
export const OFF_RELEASE_LINE = "Turn the merge queue on to release.";

/** "2 in line, 1 checking": each part that isn't zero; "Nothing in line" when both are. */
export function inLineWords(n: Pick<InLine, "waiting" | "checking">): string {
  const parts = [...(n.waiting ? [`${n.waiting} in line`] : []), ...(n.checking ? [`${n.checking} checking`] : [])];
  return parts.length ? parts.join(", ") : "Nothing in line";
}

/** The turn-off confirm: what goes away, then what stays (the design system's confirmation pattern). */
export function turnOffWords(n: InLine): { title: string; line: string; branches: string[]; requests: string | null; confirm: string } {
  const count = n.waiting + n.checking;
  const them = count === 1 ? "it" : "them";
  const stop = n.checking ? `stops the check running now and takes ${them} out of line` : `takes ${them} out of line`;
  return {
    title: "Turn off the merge queue?",
    line: `${inLineWords(n)}. Turning it off ${stop}. Their branches, commits and spec drafts stay, and turning it back on doesn't put ${them} back in line.`,
    branches: n.branches,
    requests: requestsWords(n.openRequests ?? []),
    confirm: "Turn Off Queue",
  };
}

/** "feat/x's pull request stays open on the host.", "feat/x's and feat/y's requests stay open on the host.", or null. */
function requestsWords(open: readonly string[]): string | null {
  if (!open.length) return null;
  if (open.length === 1) return `${open[0]}'s request stays open on the host.`;
  const names = open.map((b) => `${b}'s`);
  const list = names.length === 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
  return `${list} requests stay open on the host.`;
}

/** What a press said once it went through. */
export function switchedWords(r: SwitchResult): string {
  if (r.on) return r.changed ? "Turned the merge queue on." : "The merge queue is already on.";
  if (!r.changed) return "The merge queue is already off.";
  return r.removed ? `Turned the merge queue off and took ${r.removed} ${r.removed === 1 ? "branch" : "branches"} out of line.` : "Turned the merge queue off.";
}

/** A press's refusal: needs a confirm (with what's in line), or a sentence to show. */
export type SwitchRefusal = { kind: "confirm"; inLine: InLine } | { kind: "refused"; message: string };

/** Reads a refusal off the route's error body ({ error: { code, message, inLine? } }); a network failure says itself. */
export function switchRefusal(err: unknown): SwitchRefusal {
  const body = (err as { body?: unknown } | null)?.body as { error?: unknown } | undefined;
  const e = body?.error as { code?: unknown; message?: unknown; inLine?: unknown } | string | undefined;
  if (e && typeof e === "object") {
    const il = e.inLine as Partial<InLine> | undefined;
    if (e.code === "needs-confirm" && il && typeof il === "object")
    {
      const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((b): b is string => typeof b === "string") : []);
      const open = strings(il.openRequests);
      return { kind: "confirm", inLine: { waiting: Number(il.waiting) || 0, checking: Number(il.checking) || 0, branches: strings(il.branches), ...(open.length ? { openRequests: open } : {}) } };
    }
    if (typeof e.message === "string") return { kind: "refused", message: e.message };
  }
  if (typeof e === "string") return { kind: "refused", message: e };
  return { kind: "refused", message: err instanceof Error ? err.message : String(err) };
}
