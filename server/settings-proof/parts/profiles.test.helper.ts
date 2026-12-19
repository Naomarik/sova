// Settings whose places are proven in several test files, for this screen.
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
  ]
};
