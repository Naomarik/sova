// Settings whose places are proven in several test files, for this screen. Every setting whose three places start
// chats (open-chats, overseer, project-overseer) proves one place per file — memory.test.ts (open-chats, plus the
// unsplit type new chats start on), memory-overseer.test.ts (overseer) and memory-project-overseer.test.ts
// (project-overseer) — so each file stays under the 5 s ceiling while every setting × context still gets two values.
import type { Context } from "../../../shared/settings";

export const PARTS: Readonly<Record<string, readonly (readonly Context[])[]>> = {
  "memory.summarizer": [["open-chats"], ["overseer"], ["project-overseer"]],
  "memory.fallback": [["open-chats"], ["overseer"], ["project-overseer"]],
  "memory.size-uniichat": [["open-chats"], ["overseer"], ["project-overseer"]],
  "memory.size-zoomable": [["open-chats"], ["overseer"], ["project-overseer"]],
};
