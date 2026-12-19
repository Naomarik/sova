import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Themes' page (shared/settings-kit/page.ts), as its brief places the 39 inventory items
 * (settings-parallel/briefs/themes.md), in design J's order: Appearance, Dark themes, Light themes, Theme files,
 * Typography. Labels, choices and defaults are the declarations' (shared/settings/themes.ts); hints and option
 * words are today's.
 *
 * Interim, each a listed gap waiting on Kit:
 * - the theme cards (composites themes.dark / themes.light) are read-only: picking and the roving keyboard wait on
 *   item 47 (a choice over a composite); the editor draws today's cards and marks.
 * - the two font pickers (themes.text-font / themes.code-font) are read-only, showing the current choice: today's
 *   native selects wait on item 24 (a select row).
 * - the "· {n}" count sits under the static "Dark themes" / "Light themes" section headings until item 59 (a title's
 *   suffix from a view) lands.
 * - the folder-error banner has no Retry button yet (Kit item 82, a per-placement button label); its text keeps
 *   today's "Retry or check the folder's permissions."
 */
export const PAGE = {
  screen: "themes",
  sections: [
    {
      id: "appearance",
      title: "Appearance",
      items: [
        {
          row: "themes.mode",
          copy: {
            hint: "Auto follows your system's light or dark setting.",
            choices: { light: { label: "Light" }, dark: { label: "Dark" }, auto: { label: "Auto" } },
          },
        },
      ],
    },
    {
      id: "dark-themes",
      title: "Dark themes",
      items: [{ editor: "dark-themes", settings: ["themes.dark"] }],
    },
    {
      id: "light-themes",
      title: "Light themes",
      items: [{ editor: "light-themes", settings: ["themes.light"] }],
    },
    {
      id: "theme-files",
      title: "Theme files",
      items: [
        {
          view: "theme-files",
          parts: ["frame:themes#load-error", "themes.files#folder-error", "themes.files#failed"],
        },
        { fact: "themes.files" },
        { button: "themes.refresh" },
        { view: "theme-files-folder", parts: ["themes.files#folder"] },
      ],
    },
    {
      id: "typography",
      title: "Typography",
      hint: "Fonts for this browser, over whichever theme is on. Theme default is the theme's own fonts.",
      items: [
        { editor: "typography-fonts", settings: ["themes.text-font", "themes.code-font"] },
        {
          row: "themes.text-size",
          copy: {
            hint: "Every text on the page, in this browser. Medium is the default.",
            choices: { small: { label: "Small" }, medium: { label: "Medium" }, large: { label: "Large" } },
          },
        },
        { button: "themes.theme-fonts" },
        { view: "preview", parts: ["themes.text-font#preview"] },
      ],
    },
  ],
} as const satisfies Page<"themes">;
