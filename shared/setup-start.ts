/**
 * How a Setup chat opened (§app.project-setup/chat, /context, /opening), shared by the server that writes the chat's
 * hidden note and the page that draws its one opening line. Imports nothing at runtime.
 *
 * A Setup chat's instructions reach it as a hidden note of type SETUP_NOTE: the setup playbook's two head lines and an
 * order to read its PLAYBOOK.md, then `---` and the project's facts (server/projects/setup-chat.ts setupContext). A chat
 * started before that had the same head lines, the whole playbook and the same facts as its visible first message.
 * `parseSetupStart` reads either as the line "Setup chat started from {place}", the whole text kept for Show What the
 * Chat Was Told.
 */

/** The hidden note a new Setup chat is given first: its instructions and the project's facts. */
export const SETUP_NOTE = "sova-setup-brief";

/** Which part the user came from: the chat starts there. */
export const SETUP_FROM = ["merge-queue", "releases", "deploy", "settings"] as const;
export type SetupFrom = (typeof SETUP_FROM)[number];

/** Where each part is, as the opening line names it. */
export const SETUP_PLACE: Readonly<Record<SetupFrom, string>> = {
  "merge-queue": "the Merge Queue tab",
  releases: "the Releases tab",
  deploy: "the Deploy tab",
  settings: "Settings → Merge Queue",
};

/** The "They came from …" line of the facts: the place, then where to start. */
export const SETUP_FROM_WORDS: Readonly<Record<SetupFrom, string>> = {
  "merge-queue": `${SETUP_PLACE["merge-queue"]}: start with how branches land (the merge checks)`,
  releases: `${SETUP_PLACE.releases}: start with releases`,
  deploy: `${SETUP_PLACE.deploy}'s deploy panel: start with deploys`,
  settings: `${SETUP_PLACE.settings}: start with how branches land (the merge checks)`,
};

/** The line the facts give the project's id (the opening reads the project's setup by it). */
export const SETUP_ID_LINE = "- Project id: ";

export interface SetupStart {
  /** "Setup chat started from the Merge Queue tab"; "Setup chat started" when no part was named. */
  line: string;
  /** The project's id, when the facts name it (chats started before the opening view don't). */
  projectId: string | null;
}

/** The opening line of a place, or of none. Pure. */
export const setupStartLine = (from: SetupFrom | null): string => (from ? `Setup chat started from ${SETUP_PLACE[from]}` : "Setup chat started");

const PLAYBOOK_HEAD = /^Playbook: .* — (.+)\r?\n/;

/**
 * Whether `text` is what a Setup chat was told first (its hidden note, or an older chat's first message), and its
 * opening line. Only the setup playbook's head (a folder named `project-setup`) followed by the facts' `## This
 * project` block counts: no other chat is sent both. Pure.
 */
export function parseSetupStart(text: string | undefined | null): SetupStart | null {
  if (!text) return null;
  const head = PLAYBOOK_HEAD.exec(text);
  if (!head || !/[\\/]project-setup[\\/]?$/.test(head[1]!.trim())) return null;
  if (!/\n## This project\r?\n/.test(text)) return null;
  const came = /\nThey came from (.+?)(?:'s deploy panel)?:/.exec(text)?.[1];
  // Chats started before the opening line named the deploy panel so.
  const from = came === "the deploy panel" ? "deploy" : ((SETUP_FROM as readonly SetupFrom[]).find((f) => SETUP_PLACE[f] === came) ?? null);
  const id = new RegExp(`\\n${SETUP_ID_LINE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\S+)`).exec(text)?.[1] ?? null;
  return { line: setupStartLine(from), projectId: id };
}
