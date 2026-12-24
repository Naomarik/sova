/**
 * The chats Sova keeps out of your way, whoever started them: the merge queue's own (its thread, each reviewer;
 * shared/merge-queue.ts queueChatRole) and an extension's check chats (§app.extensions/check-chats). One test for
 * both, so a list that leaves one out leaves the other out too: ask `isQuietChat` of a row, `isQuietProfile` of a
 * profile alone. What only the queue's chats do (their tab, their worktrees) still asks `queueChat`.
 * Pure: imported by the server and the client.
 */
import { QUEUE_CHAT_MODE_REFUSAL, queueChatRole } from "./merge-queue";

type ProfileMark = { id?: string; source?: string; builtin?: boolean; extension?: string } | null | undefined;

/** The profile a check chat's session file carries (server/check-chats.ts): never listed, so no pick names it. */
export const CHECK_CHAT_PROFILE = "extension-check";

/** The extension a check chat belongs to, by the profile Sova started it on (never by title); undefined: no check chat. */
export function checkChatOf(profile: ProfileMark): { extension: string } | undefined {
  if (!profile || profile.id !== CHECK_CHAT_PROFILE || profile.source !== "sova") return undefined;
  return typeof profile.extension === "string" && profile.extension ? { extension: profile.extension } : undefined;
}

export const isQuietProfile = (profile: ProfileMark): boolean => !!queueChatRole(profile) || !!checkChatOf(profile);

/** Whether a session row is one of these chats: no list of ordinary sessions shows it and nothing asks for you in it. */
export const isQuietChat = (s: { queueChat?: unknown; checkChat?: unknown }): boolean => !!s.queueChat || !!s.checkChat;

/** What anyone but Sova is told when they write in a check chat. */
export const CHECK_CHAT_REFUSAL = "That is an extension's check chat: nothing is sent to it.";
/** Why a check chat's modes, model or profile can't be switched. */
export const CHECK_CHAT_FIXED = "That is an extension's check chat: it keeps what it was started with.";

/** Why a quiet chat's modes and settings stay as they are. */
export const quietModeRefusal = (s: { checkChat?: unknown }): string => (s.checkChat ? CHECK_CHAT_FIXED : QUEUE_CHAT_MODE_REFUSAL);
