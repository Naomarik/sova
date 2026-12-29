/**
 * Settings → Experimental: unfinished features, off until turned on. Antigravity (Google) is kept in Sova's
 * `settings.json`. Team briefing and Hand a chat's plan to its workers are standard now and their switches left
 * (§app/team-briefing, §chat.alignment/worker-handoff); the retired values are ignored wherever they remain.
 */
import { screen, setting } from "./decl-runtime";

export const EXPERIMENTAL = screen("experimental", {
  "experimental.antigravity": setting<boolean>({
    id: "experimental.antigravity",
    kind: "switch",
    label: "Antigravity (Google)",
    words: ["Google", "agy", "Gemini"],
    default: false,
    // Only a stored `true` is on.
    parse: (raw) => (raw === true ? true : raw === false ? false : undefined),
    store: "web",
    key: "experimental.antigravity",
    save: "staged",
    followers: [
      { context: "models", when: "at-once", note: "its models are listed and may run; off drops them from every list", by: ["server/models.ts", "server/harness/pi/antigravity.ts", "server/app.ts"] },
      { context: "accounts", when: "at-once", note: "the Antigravity tab and its status", by: ["server/antigravity/status.ts"] },
    ],
  }),
});
