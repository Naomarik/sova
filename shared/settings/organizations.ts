/**
 * Settings → Organizations (the hand-off sessions' defaults, §app.baton/goal-and-loadout): the message limit
 * new hand-off sessions start with, photos and files in gathering chats, and the Project Assistant's
 * default model. Kept in `baton-settings.json` (server/baton-settings.ts); the limits are its rules
 * (shared/baton-limits.ts), sizes kept in bytes and typed in MB.
 */
import { MB, MESSAGES_DEFAULT, PHOTO_DEFAULTS, assistantPickOf } from "../baton";
import { BATON_RULES, FILE_MB } from "../baton-limits";
import type { ModelPick } from "../powers";
import { fact, screen, setting } from "./declare";

const photosOn = { setting: "organizations.photos", equals: true, because: "Turn on People can send photos first." } as const;

export const ORGANIZATIONS = screen("organizations", {
  "organizations.messages-max": setting<number>({
    id: "organizations.messages-max",
    kind: "number",
    label: "Message limit",
    words: ["hand-off", "baton", "messages"],
    aliases: ["Hand-off sessions"],
    rule: BATON_RULES.messagesMax,
    default: MESSAGES_DEFAULT,
    store: "baton",
    key: "messagesMax",
    save: "staged",
    followers: [{ context: "gathering-sessions", when: "next-session", note: "sessions already started keep theirs" }],
  }),
  "organizations.photos": setting<boolean>({
    id: "organizations.photos",
    kind: "switch",
    label: "People can send photos",
    words: ["photos", "images", "gathering"],
    default: PHOTO_DEFAULTS.enabled,
    store: "baton",
    key: "photos.enabled",
    save: "staged",
    followers: [{ context: "gathering-sessions", when: "next-message" }],
  }),
  "organizations.photos-per-message": setting<number>({
    id: "organizations.photos-per-message",
    kind: "number",
    label: "Per message",
    words: ["photos per message"],
    rule: BATON_RULES.perMessage,
    default: PHOTO_DEFAULTS.perMessage,
    store: "baton",
    key: "photos.perMessage",
    save: "staged",
    enabledWhen: photosOn,
    followers: [{ context: "gathering-sessions", when: "next-message" }],
  }),
  "organizations.photo-mb": setting<number>({
    id: "organizations.photo-mb",
    kind: "number",
    label: "Largest photo (MB)",
    words: ["photo size"],
    rule: BATON_RULES.mb,
    scale: MB,
    default: PHOTO_DEFAULTS.maxBytes,
    store: "baton",
    key: "photos.maxBytes",
    save: "staged",
    enabledWhen: photosOn,
    followers: [{ context: "gathering-sessions", when: "next-message" }],
  }),
  "organizations.photos-per-conversation": setting<number>({
    id: "organizations.photos-per-conversation",
    kind: "number",
    label: "Per conversation",
    words: ["photos per conversation"],
    rule: BATON_RULES.perConversation,
    default: PHOTO_DEFAULTS.perConversation,
    store: "baton",
    key: "photos.perConversation",
    save: "staged",
    enabledWhen: photosOn,
    followers: [{ context: "gathering-sessions", when: "next-message" }],
  }),
  "organizations.file-mb": setting<number>({
    id: "organizations.file-mb",
    kind: "number",
    label: "Largest file (MB)",
    words: ["files", "upload size"],
    rule: BATON_RULES.fileMb,
    scale: MB,
    default: FILE_MB.default * MB,
    store: "baton",
    key: "files.maxBytes",
    save: "staged",
    followers: [{ context: "gathering-sessions", when: "next-upload", note: "sessions that take files" }],
  }),
  "organizations.assistant-model": setting<ModelPick | null>({
    id: "organizations.assistant-model",
    kind: "model",
    label: "Default model",
    words: ["Project Assistant", "thinking"],
    default: null,
    parse: (raw) => assistantPickOf(raw) ?? null,
    store: "baton",
    key: "assistant",
    save: "staged",
    followers: [{ context: "project-assistant", when: "next-session", note: "every organization that doesn't pick its own" }],
  }),
  "organizations.assistant-price": fact({ id: "organizations.assistant-price", label: "Default model's price", source: "baton" }),
});
