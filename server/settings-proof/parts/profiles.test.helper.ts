// Settings and buttons whose places/effects are proven in several test files, for this screen. Each setting's
// contexts are split across the three parts; each button sits in exactly one part (all its effect contexts listed in
// that part's list, the other parts' lists empty).
import type { Context } from "../../../shared/settings";

export const PARTS: Readonly<Record<string, readonly (readonly Context[])[]>> = {
  "profiles.default": [
    [
      "new-chats"
    ],
    [
      "project-sessions",
      "overseer"
    ],
    [
      "merge-queue",
      "gathering-sessions",
      "open-chats",
      "teams",
      "workers"
    ]
  ],
  "profiles.helpers": [
    [
      "workers",
      "new-chats",
      "open-chats"
    ],
    [
      "project-sessions",
      "project-overseer",
      "overseer"
    ],
    [
      "mesh",
      "teams"
    ]
  ],
  "profiles.hide": [["new-chats"], [], []],
  "profiles.approve": [["new-chats", "project-overseer"], [], []],
  "profiles.restore-library": [["workers"], [], []]
};
