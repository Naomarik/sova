/**
 * An extension that can refuse an agent's edit (§app.extensions/edit-ask, extension contract v1.32): what a chat sends
 * the server before an edit, and what the page reads of the edits refused or not checked. Types and constants only.
 */

/** The tools asked about: every other way a file changes isn't seen (§app.extensions/edit-ask). */
export const EDIT_TOOLS: ReadonlySet<string> = new Set(["edit", "write"]);
/** All the extensions that cover a file have this long between them. */
export const EDIT_ASK_MS = 2_000;
/** How long a chat waits for the server's answer before it makes the edit. */
export const EDIT_ASK_WAIT_MS = 2_500;
/** After Sova let one question go unanswered, a chat doesn't wait for it again this long, unless Sova says anew that there is something to ask. */
export const EDIT_ASK_QUIET_MS = 60_000;
/** A change larger than this is left out of the question and marked. */
export const CHANGE_MAX = 256 * 1024;
/** The hidden note that tells an agent the user allowed an edit. */
export const EDIT_ALLOWED_NOTE = "sova-edit-allowed";

/** What the tool was given: an edit's replacements, or a write's whole text; past CHANGE_MAX, only that it was. */
export type EditChange = { edits: { oldText: string; newText: string }[] } | { content: string } | { tooLarge: true };

/** A chat's question before one edit. */
export interface EditAsk {
  /** This question alone: a model may give two calls of one chat the same `callId`. */
  ask: string;
  /** The transcript entry that holds the call, when it is saved. */
  entry?: string;
  sessionId: string;
  cwd: string;
  callId: string;
  tool: string;
  /** As the tool was given it. */
  path: string;
  /** The modes on in this chat as it asks, from the chat itself: what the server last heard may be a moment older. A
      helper's are those of the chat at the top. */
  modesOn?: string[];
  change: EditChange;
}
/** The server's answer. `allowed`: the edit uses one Allow Once, so how it ended is told back. */
export type EditVerdict = { refuse: string } | { ok: true; allowed?: true };

/** What an agent is told of your presses on Allow Once; `upTo` names the newest, so the next answer starts after it. */
export interface EditNote {
  text: string;
  upTo: string;
}

/** What a chat tells afterwards, kept until a server took it. */
export type EditReport =
  /** An edit that used an Allow Once, or whose answer wasn't waited for, ended. */
  | { kind: "ended"; sessionId: string; ask: string; ok: boolean }
  /** An edit was made with no answer from the server. */
  | { kind: "missed"; ask: Omit<EditAsk, "change"> };

/** One edit's mark in its chat, one per extension. */
export interface EditMark {
  id: string;
  callId: string;
  /** The transcript entry that holds the call: with `callId`, the one row it belongs to. */
  entry?: string;
  tool: string;
  ext: string;
  /** The extension's name when it was asked. */
  title: string;
  /** From the root of the checkout the file is in. */
  file: string;
  at: string;
  state: "refused" | "allowed" | "unchecked";
  /** Why it was refused, in the extension's words. */
  reason?: string;
  /** Why it wasn't checked. */
  why?: string;
}
/** A helper's refused edit, for the chat that started it. */
export interface HelperRefusal extends EditMark {
  /** `open`: the helper of this chat that it is, or is under. */
  session: { id: string; path: string; name: string; open: string };
  /** The last row of the asking chat when it was refused: where its line stands. */
  after?: string | null;
}
/** `GET /api/session-edits?path=`. */
export interface SessionEdits {
  edits: EditMark[];
  helpers: HelperRefusal[];
  /** Whether this page may press Allow Once here: the chat isn't archived, and is this computer's own. */
  canAllow: boolean;
  /** Of the extensions that refused these edits, those that can still refuse some (installed, on, and you let them): only
      their refusals can be allowed. */
  on: string[];
}

/** The session feed's frame: these chats' marks changed, or `all` when which extensions can refuse edits did (what
    may be allowed anywhere). Never on connect. */
export interface EditMarksFeed {
  type: "edit_marks_changed";
  sessions: string[] | "all";
}
