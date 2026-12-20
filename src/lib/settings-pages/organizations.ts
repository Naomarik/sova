import type { Page } from "../../../shared/settings-kit";
import { BATON_RULES } from "../../../shared/baton-limits";

/** A box's range as today's hint says it ("1–8"), from the shared rule the server checks too (ORG-011). */
const range = (r: { min: number; max: number }): string => `${r.min}–${r.max}`;

/**
 * Settings → Hand-off defaults' page (shared/settings-kit/page.ts; tab id `organizations`), as its brief places the 22
 * inventory items (settings-parallel/briefs/organizations.md). Labels, rules and defaults are the declarations'
 * (shared/settings/organizations.ts); every hint, warning and the intro are today's wording (the old
 * src/components/BatonSettings.tsx); J gives only the three section headings and the order.
 *
 * - Messages and files: the message limit and the largest file (today's "Hand-off sessions" limit and "Files in
 *   gathering chats" box under J's one heading).
 * - Photos: the switch, then its three limits, each box's hint its range; they wait while photos are off with the
 *   declared reason (`enabledWhen.because`), their values kept.
 * - Project Assistant: the one model picker (provider, model, thinking) over the default, its saved price (a fact),
 *   and today's warnings (the screen's view, read from the model list and Settings → Models).
 * Not drawn, by verdict: J's sample wording (J-181..J-184), Longest edge (J-185), the "5×" comparison (J-187), the
 * "would fall back" warning (J-188), J's lead line and its "Stored in" path. The when-line prints nothing (ruling 8).
 */
export const PAGE = {
  screen: "organizations",
  intro:
    "How many messages a hand-off session takes in, from everyone, before it comes back to you. A session can set its own when you start it, and you can extend one that reaches its limit.",
  sections: [
    {
      id: "messages-and-files",
      title: "Messages and files",
      items: [
        { row: "organizations.messages-max", copy: { hint: "New sessions only; sessions already started keep theirs." } },
        { row: "organizations.file-mb", copy: { hint: `${range(BATON_RULES.fileMb)}. Applies to gathering sessions that take files, from the next upload.` } },
      ],
    },
    {
      id: "photos",
      title: "Photos",
      items: [
        { row: "organizations.photos", copy: { hint: "Applies to every gathering session on this host, from its next message." } },
        { row: "organizations.photos-per-message", copy: { hint: range(BATON_RULES.perMessage) } },
        { row: "organizations.photo-mb", copy: { hint: range(BATON_RULES.mb) } },
        { row: "organizations.photos-per-conversation", copy: { hint: range(BATON_RULES.perConversation) } },
      ],
    },
    {
      id: "project-assistant",
      title: "Project Assistant",
      items: [
        { row: "organizations.assistant-model", copy: { picker: "pick", hint: "Every organization uses it unless it picks its own." } },
        { fact: "organizations.assistant-price" },
        { view: "assistant-warning", parts: ["organizations.assistant-model#warning"] },
      ],
    },
  ],
} as const satisfies Page<"organizations">;
