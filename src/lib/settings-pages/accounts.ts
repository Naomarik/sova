import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Accounts' page (shared/settings-kit/page.ts), as its brief places the 105 inventory items
 * (settings-parallel/briefs/accounts.md): one page of eight provider parts in today's order (Claude, OpenAI,
 * Antigravity, Ollama Cloud, DeepSeek, Z.ai, Fireworks, Other provider), each a disclosure closed to a status line
 * (J-053 / addition #5; ACC-001…ACC-006). The parts are one bespoke editor (gate G3) over every Accounts setting,
 * button and fact, because the parts share the one API-key row (accounts.api-keys is one composite used by every key
 * provider) and the Claude part carries the logins, pool, moved logins and add-login flows together. Every control
 * inside it is a kit row over a field/part binding or a kit ButtonRow/confirm; only the parts' summaries, the
 * sign-in steps' chrome and the status lines are the screen's own drawing.
 *
 * Sections: one untitled opening section `providers` (the frame draws the "Accounts" heading) as Models does.
 * Addresses: `#/settings/accounts/<provider>` still opens that provider's part through the frame's account request
 * (src/lib/settings-nav.ts accountTabRequest); the section ids of the brief's work split are not links of their own.
 */
export const PAGE = {
  screen: "accounts",
  sections: [
    {
      id: "providers",
      items: [
        {
          editor: "accounts",
          settings: [
            "accounts.tab",
            "accounts.claude-logins",
            "accounts.claude-order",
            "accounts.pool-keeper",
            "accounts.pool-order",
            "accounts.pool-logins",
            "accounts.api-keys",
          ],
          actions: [
            "accounts.add-login",
            "accounts.sign-in-again",
            "accounts.clear-login",
            "accounts.remove-login",
            "accounts.return-login",
            "accounts.take-back",
            "accounts.remove-key",
            "accounts.test-key",
            "accounts.openai-sign-in",
            "accounts.openai-sign-out",
            "accounts.antigravity-check",
          ],
          facts: ["accounts.claude-cli", "accounts.openai", "accounts.antigravity"],
          // Plain-data names for the buttons marked as a setting part (Kit 120): today's words.
          copy: {
            replace: "Replace",
            "open-mesh": "Open Mesh",
            cancel: "Cancel",
            "accounts.claude-order#move": { up: "Up", down: "Down", upName: "Move {item} up", downName: "Move {item} down" },
            "accounts.pool-order#order": { up: "Up", down: "Down", upName: "Move {item} up", downName: "Move {item} down" },
          },
        },
      ],
    },
  ],
} as const satisfies Page<"accounts">;
