import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Mesh's page (shared/settings-kit/page.ts), as its brief places the 20 inventory items
 * (settings-parallel/briefs/mesh.md). Labels, rules, choices and defaults are the declarations'; every hint is today's
 * wording (src/components/MeshSettings.tsx before the rebuild); no J sample copy.
 *
 * Settled by the brief and the main chat's rulings (settings-parallel/briefs/RULINGS.md):
 * - two sections, J's headings: "This host" (name, front door) then "What syncs" (the four categories, under today's
 *   legend "Keep in sync with peers", and the subscriptions row);
 * - ruling 6: "Sync subscriptions to this host" stays on/off (on = all, off = api-keys), not J's wording;
 * - J's "Peers" section and its "Stored in ~/.sova/mesh.json" block are not built (verdict (b); peers are added on the
 *   Mesh page, and no path or Copy Path is added).
 */
export const PAGE = {
  screen: "mesh",
  intro: "How this host appears to its peers, and what it keeps the same as them. Peers themselves are added on the Mesh page.",
  sections: [
    {
      id: "this-host",
      title: "This host",
      items: [
        {
          row: "mesh.host-name",
          copy: { hint: "Shown beside its sessions on every host, and in New Session's Host field." },
        },
        {
          row: "mesh.front-door",
          copy: {
            hint: "One address that reaches whichever host is up. Leave it empty if you open each host by its own address.",
            placeholder: "https://sova.tail1234.ts.net",
          },
        },
      ],
    },
    {
      id: "what-syncs",
      title: "What syncs",
      items: [
        {
          group: "Keep in sync with peers",
          items: [
            {
              row: "mesh.sync-settings",
              copy: { hint: "Sova's settings, the model policy and mode defaults." },
            },
            {
              row: "mesh.sync-themes",
              copy: { hint: "The themes in your themes folder. Which one this browser wears stays its own." },
            },
            {
              row: "mesh.sync-extensions",
              copy: { hint: "Installed extensions and their manifest." },
            },
            {
              row: "mesh.sync-logins",
              copy: { hint: "Provider sign-ins and API keys in pi's auth.json, and Claude Code's login. Tailscale and SSH keys never leave their machine." },
            },
            {
              row: "mesh.subscriptions",
              copy: {
                choices: {
                  all: { label: "On", hint: "Sign-ins like Claude Code and ChatGPT move with the API keys.", part: "on" },
                  "api-keys": {
                    label: "Off",
                    hint: "Only API keys come and go. Sign-ins already here stay, but nothing refreshes or shares them, so a copy from another host can go stale.",
                    part: "off",
                  },
                },
              },
            },
            { view: "pinned", parts: ["mesh.subscriptions#pinned"] },
          ],
        },
      ],
    },
  ],
} as const satisfies Page<"mesh">;
