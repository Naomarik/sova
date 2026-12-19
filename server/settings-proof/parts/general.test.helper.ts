// Settings whose places are proven in several test files, for this screen. The places that start chats or draw
// Solid's SSR build (chat homes, context approval, the summary line) are heavy enough that each gets its own file;
// the rest (browser prefs, Agents' CPU, worker priority, the Updates settings and their stand-in repository, and every
// button) stay in general.test.ts (part 0).
import type { Context } from "../../../shared/settings";

export const PARTS: Readonly<Record<string, readonly (readonly Context[])[]>> = {
  "general.summary-line": [[], ["page"], [], [], []],
  "general.chat-homes": [[], [], ["new-chats", "workers"], [], []],
  "general.context-approval": [[], [], [], ["new-chats", "overseer"], ["project-sessions"]],
  "general.move-chats": [["new-chats"], [], [], [], []],
  "general.restart": [["server"], [], [], [], []],
  "general.upgrade": [["updates"], [], [], [], []],
  "general.check-now": [["updates"], [], [], [], []],
};
