import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Profiles' page (shared/settings-kit/page.ts), as its brief places the 82 inventory items
 * (settings-parallel/briefs/profiles.md) in design J's order: the profile list (the three groups Yours / This project /
 * Built in), the editor head (the open profile's name, default, facts and actions), Models and When a Chat Starts,
 * then the stored-in foot. Labels, chips, roles, options and problem sentences are today's (the old
 * src/components/ProfilesSettings.tsx and SubagentProfilesSettings.tsx).
 *
 * Each composite setting is placed once: the profile editor holds profiles.yours and profiles.default (the list, the
 * editor head and its actions), the Models editor holds profiles.helpers; the When a Chat Starts view binds its parts
 * of profiles.yours through the page's forms, so its rows are the same form's. Every setting is in one staged form
 * ("Profiles"). "spec" is the way in's address on the Models editor (Configure Spec opens its Spec writer row).
 * The when-line prints nothing (ruling 8).
 */
export const PAGE = {
  screen: "profiles",
  sections: [
    {
      id: "list",
      items: [
        {
          view: "profile-list",
          parts: [
            "profiles.list#layout",
            "profiles.list#open-profile",
            "profiles.restore-library#notice",
            "profiles.restore-library#error",
            "profiles.yours#new",
            "profiles.default#note",
            "profiles.list#yours",
            "profiles.yours#unreadable",
            "profiles.list#project",
            "profiles.list#built-in",
            "profiles.list#row",
            "profiles.list#chips",
            "profiles.list#unreadable-file",
            "profiles.list#footprint",
          ],
          facts: ["profiles.list"],
          actions: ["profiles.restore-library"],
        },
      ],
    },
    {
      id: "editor-head",
      items: [
        {
          editor: "profile-editor",
          settings: ["profiles.yours", "profiles.default"],
          actions: ["profiles.hide", "profiles.approve"],
          facts: ["profiles.list", "profiles.this-chat"],
          copy: { "make-default": "Make Default" },
        },
      ],
    },
    {
      id: "models",
      title: "Models",
      when: { setting: "profiles.list", equals: "models" },
      items: [
        {
          editor: "models",
          settings: ["profiles.helpers"],
          addresses: ["spec"],
          copy: {
            "use-default-model": "Use Default Model",
            unchecked: {
              title: "Couldn't check which models are offered.",
              body: "Your saved choices stay, marked not verified.",
              retry: "Check Again",
            },
          },
        },
      ],
    },
    {
      id: "starts",
      title: "When a Chat Starts",
      when: { setting: "profiles.list", equals: "start" },
      items: [
        {
          view: "starts",
          parts: ["profiles.yours#starts-intro", "profiles.yours#default-add-ons", "profiles.list#project-read-only"],
        },
      ],
    },
    { id: "stored-in", items: [{ view: "stored-in", parts: ["frame:profiles#stored-in"] }] },
  ],
} as const satisfies Page<"profiles">;
