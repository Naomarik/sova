import type { Context } from "../../shared/settings";

/**
 * Settings whose places are proven in several test files, each one group of its contexts (a file per group keeps each
 * file in the unit tier's time), listed once here: `proveScreen(screen, i)` proves part i. settings-proof/bindings.test.ts
 * checks that a setting's parts hold each of its contexts once, and that each part has its file.
 */
export const PARTS: Readonly<Record<string, readonly (readonly Context[])[]>> = {
  "profiles.default": [["new-chats"], ["project-sessions", "overseer"], ["merge-queue", "gathering-sessions", "open-chats"]],
  "profiles.helpers": [["workers", "new-chats", "open-chats"], ["project-sessions", "project-overseer", "overseer"], ["mesh", "teams"]],
};
