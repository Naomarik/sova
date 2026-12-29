/**
 * The Lookbook: a chat's prototypes. Part of the command catalogue, assembled by shared/commands-catalog.ts
 * (rules: agents/server/commands/overview.md). Pure, erasable syntax only.
 */
import type { CommandEntry, CommandParam } from "./types.ts";

const session: CommandParam = { type: "session", description: "The chat the designs belong to, by id or by path", in: "query", key: "path", required: true };
const label: CommandParam = { type: "string", description: "The design's label (A, B, … AA)", in: "path", required: true };
const run: CommandParam = { type: "string", description: "The design run's id", in: "path", required: true };
const text: CommandParam = { type: "string", description: "What to say to the design", in: "body", required: true };
const key: CommandParam = { type: "string", description: "A key you make: sending again under it delivers nothing twice", in: "body", required: true };

const waitingKey: CommandParam = { type: "string", description: "The waiting message's key, as design.list gives it", in: "path", required: true };

const entry = (e: Omit<CommandEntry, "sessionKey" | "sessionFile" | "meshNeed"> & { meshNeed?: CommandEntry["meshNeed"] }): CommandEntry => ({ sessionKey: "path", sessionFile: "never", meshNeed: "full", ...e });

export const DESIGN_ENTRIES: CommandEntry[] = [
  entry({ id: "design.list", label: "List Designs", summary: "A chat's design runs and designs, without their pages.", effect: "looks", params: { session }, route: { method: "GET", path: "/api/design" } }),
  entry({ id: "design.page", label: "Read Design Page", summary: "A design's finished page as text: the newest, or the version asked for.", effect: "looks", params: { session, label, version: { type: "integer", description: "The version number", in: "query", key: "v" } }, route: { method: "GET", path: "/api/design/:label/page" } }),
  entry({ id: "design.setup.set", label: "Change Lookbook Setup", summary: "Replace a run's Lookbook Setup card before it starts. Takes the whole setup.", effect: "changes", params: { session, run, setup: { type: "json", description: "The whole setup: brief, models, directions", in: "body", required: true } }, route: { method: "PATCH", path: "/api/design/runs/:run/setup" } }),
  entry({ id: "design.setup.hide", label: "Hide a Lookbook Provider", summary: "Hide or show one provider's models on a run's open Setup card. Remembered for later cards; hidden models are unticked.", effect: "changes", params: { session, run, section: { type: "string", description: "The provider's section id on the card: claude, gpt, zai, deepseek, google, ollama-cloud, ollama, …", in: "body", required: true }, hidden: { type: "boolean", description: "true hides it, false shows it again", in: "body", required: true } }, route: { method: "POST", path: "/api/design/runs/:run/hidden" } }),
  entry({ id: "design.start", label: "Start Lookbook Creative Director", summary: "Start a Lookbook run's Creative Director, which writes its Design Brief. The designs start from the brief, by the user's click.", effect: "changes", params: { session, run }, route: { method: "POST", path: "/api/design/runs/:run/start" } }),
  entry({ id: "design.message", label: "Message a Design", summary: "Send a design's session a message. It waits if the session is busy.", effect: "changes", params: { session, label, text, key }, route: { method: "POST", path: "/api/design/:label/message" } }),
  entry({ id: "design.refine", label: "Refine a Design", summary: "Hand a design back with what to change: it looks at its page at desktop and phone width and fixes it.", effect: "changes", params: { session, label, text, key, quick: { type: "list", description: "Quick prompts to add", in: "body" } }, route: { method: "POST", path: "/api/design/:label/refine" } }),
  entry({ id: "design.retry", label: "Retry a Design", summary: "Try a failed design again, or start a stopped one again, in a fresh session.", effect: "changes", params: { session, label }, route: { method: "POST", path: "/api/design/:label/retry" } }),
  entry({ id: "design.coordinator.message", label: "Message the Lookbook Creative Director", summary: "Send a chat's Lookbook Creative Director a message. It waits if the Creative Director is busy.", effect: "changes", params: { session, text: { type: "string", description: "What to say to the Creative Director", in: "body", required: true }, key }, route: { method: "POST", path: "/api/design/coordinator/message" } }),
  entry({ id: "design.stop", label: "Stop a Design", summary: "Stop a design that is queued or being written. What it had written is kept as a still; one stopped mid-change keeps its last version.", effect: "changes", params: { session, label }, route: { method: "POST", path: "/api/design/:label/stop" } }),
  entry({ id: "design.remove", label: "Remove a Design", summary: "Set a design aside in its Lookbook's Removed section, stopping it first if it is being written. Nothing is deleted.", effect: "changes", params: { session, label }, route: { method: "POST", path: "/api/design/:label/remove" } }),
  entry({ id: "design.restore", label: "Restore a Design", summary: "Put a removed design back where it was, as it was.", effect: "changes", params: { session, label }, route: { method: "POST", path: "/api/design/:label/restore" } }),
  entry({ id: "design.history", label: "Read Lookbook History", summary: "What a chat's designs were told, in time order: each Full Prompt revision, each Start, every message a design was given and the version it led to, and each stop, removal and restore. Never a page's code.", effect: "looks", params: { session }, route: { method: "GET", path: "/api/design/history" } }),
  entry({ id: "design.waiting.remove", label: "Remove a Design's Waiting Message", summary: "Take back a message a design hasn't been handed yet. It is never delivered. One being handed over stays.", effect: "changes", params: { session, label, key: waitingKey }, route: { method: "DELETE", path: "/api/design/:label/waiting/:key" } }),
  entry({ id: "design.coordinator.waiting.remove", label: "Remove a Creative Director's Waiting Message", summary: "Take back a message the Creative Director hasn't been handed yet. It is never delivered. One being handed over stays.", effect: "changes", params: { session, key: waitingKey }, route: { method: "DELETE", path: "/api/design/coordinator/waiting/:key" } }),
  entry({ id: "design.delete", label: "Delete a Design", summary: "Remove one design from its chat.", effect: "changes", params: { session, label }, route: { method: "DELETE", path: "/api/design/:label" } }),
];
