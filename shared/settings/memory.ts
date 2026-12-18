/**
 * Settings → Memory (§chat.memory/settings): the summarizer every chat with memory on (and every overseer)
 * runs, its fallback, each memory type's Summary size, and the type new chats start on, which only a chat's
 * own menu sets today. Kept in `mode-memory.json` (server/memory/settings.ts); the summarizer is read
 * at each summary, the sizes at each chat's next message (UniiChat) or next compaction (Zoomable).
 */
import { MEMORY_TYPES } from "../memory";
import { MEMORY_SIZE_MAX, MEMORY_SIZE_MIN, type MemoryType, type WorkerChoice } from "../protocol";
import { fact, screen, setting, type Followers } from "./declare";

/** The summarizer runs in each chat with memory on, the Overseer and a project's overseer alike (one ChatMemory each). */
const SUMMARIES: Followers = [
  { context: "open-chats", when: "next-message", note: "each chat's next summary", by: ["server/memory/chat.ts"] },
  { context: "overseer", when: "next-message", note: "its next summary", by: ["server/memory/chat.ts"] },
  { context: "project-overseer", when: "next-message", note: "its next summary", by: ["server/memory/chat.ts"] },
];

/** A type's size: a chat's own record of its type at Settings' size, an overseer's switch at Settings' size. */
const SIZED: Followers = [
  { context: "open-chats", when: "next-message", note: "UniiChat from the next message, Zoomable from the next compaction", by: ["server/memory/chat.ts"] },
  { context: "open-chats", when: "at-once", note: "the memory outline of a chat no one holds", by: ["server/memory/routes.ts"] },
  { context: "overseer", when: "next-message", note: "the size its type reads", by: ["server/chat-manager.ts", "server/overseer.ts"] },
  { context: "overseer", when: "at-once", note: "its memory outline while no one holds its conversation", by: ["server/memory/routes.ts"] },
  { context: "project-overseer", when: "next-message", note: "the size its type reads", by: ["server/chat-manager.ts"] },
  { context: "project-overseer", when: "at-once", note: "its memory outline while no one holds its conversation", by: ["server/memory/routes.ts"] },
];

/** The sizes the select offers; the owner keeps any whole number of KB in [MEMORY_SIZE_MIN, MEMORY_SIZE_MAX]. */
const SIZES = [16, 32, 64, 128, 256] as const;
/** An older file's size kept beside its default type: that type's size, while `sizes` names none for it. */
const olderSize = (type: MemoryType) => [{ key: "default.size", while: { key: "default.type", equals: type } }];
const sizeOf = (raw: unknown): number | undefined =>
  typeof raw === "number" && Number.isInteger(raw) && raw >= MEMORY_SIZE_MIN && raw <= MEMORY_SIZE_MAX ? raw : undefined;

export const MEMORY = screen("memory", {
  "memory.summarizer": setting<WorkerChoice>({
    id: "memory.summarizer",
    kind: "model",
    label: "Primary",
    words: ["summarizer", "memory model", "backend", "effort"],
    default: { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" },
    ownerParse: true,
    store: "memory",
    key: "summarizer.primary",
    save: "staged",
    followers: SUMMARIES,
  }),
  "memory.fallback": setting<WorkerChoice | null>({
    id: "memory.fallback",
    kind: "model",
    label: "Fallback",
    words: ["summarizer", "memory model"],
    default: null,
    ownerParse: true,
    store: "memory",
    key: "summarizer.fallback",
    save: "staged",
    followers: [...SUMMARIES].map((f) => ({ ...f, note: `${f.note}, when the primary can't run` })) as unknown as Followers,
  }),
  "memory.size-uniichat": setting<number>({
    id: "memory.size-uniichat",
    kind: "choice",
    label: "UniiChat",
    words: ["summary size", "KB", "tokens"],
    choices: SIZES,
    default: 128,
    parse: sizeOf,
    store: "memory",
    key: "sizes.uniichat",
    oldKeys: olderSize("uniichat"),
    save: "staged",
    followers: SIZED,
  }),
  "memory.size-zoomable": setting<number>({
    id: "memory.size-zoomable",
    kind: "choice",
    label: "Zoomable compaction",
    words: ["summary size", "KB", "compaction"],
    choices: SIZES,
    default: 32,
    parse: sizeOf,
    store: "memory",
    key: "sizes.zoomable",
    oldKeys: olderSize("zoomable"),
    save: "staged",
    followers: SIZED,
  }),
  "memory.new-chats-type": setting<MemoryType>({
    id: "memory.new-chats-type",
    kind: "choice",
    label: "New chats start on",
    words: ["memory type", "UniiChat", "Zoomable"],
    choices: MEMORY_TYPES,
    default: "uniichat",
    store: "memory",
    key: "default.type",
    save: "staged",
    setElsewhere: {
      where: "a chat's mode menu, saving its choice as the default, and a profile's When a Chat Starts",
      by: ["server/chat-manager.ts", "server/mode.ts", "server/profile-editor-routes.ts"],
    },
    followers: [
      { context: "new-chats", when: "next-new-chat", note: "a chat with no memory choice of its own", by: ["server/memory/chat.ts", "server/playbook-payload.ts"] },
      { context: "open-chats", when: "at-once", note: "the memory outline of a chat no one holds that has no choice of its own", by: ["server/memory/routes.ts"] },
    ],
  }),
  "memory.how-it-works": fact({ id: "memory.how-it-works", label: "How memory works", words: ["help", "UniiChat", "Zoomable"], source: "memory" }),
});
