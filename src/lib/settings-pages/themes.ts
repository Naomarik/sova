import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Themes' page (shared/settings-kit/page.ts), as its brief places the 39 inventory items
 * (settings-parallel/briefs/themes.md), in design J's order: Appearance, Dark themes, Light themes, Theme files,
 * Typography. Labels, choices and defaults are the declarations' (shared/settings/themes.ts); hints and option
 * words are today's.
 *
 * Interim, a listed gap waiting on Kit:
 * - the theme cards (composites themes.dark / themes.light) stay as today's read-only cards: picking and the grid's
 *   roving keyboard wait on Kit item 146 (a card-grid mode of CompositeChoice with a card body, nested card marks,
 *   disabled broken cards and the grid keyboard).
 */
const TEXT_HINT = "Everything you read: the sidebar, messages, and headings.";
const CODE_HINT = "Paths, ids, diffs, and code blocks.";

/** Today's TypographySection hint for a chosen face: the font's own note, else the kind's hint. */
const PLEX_MONO_NOTE = "Static weights: medium and display text render one step heavier.";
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
      suffix: "dark-count",
      items: [{ editor: "dark-themes", settings: ["themes.dark"] }],
    },
    {
      id: "light-themes",
      title: "Light themes",
      suffix: "light-count",
      items: [{ editor: "light-themes", settings: ["themes.light"] }],
    },
    {
      id: "theme-files",
      title: "Theme files",
      items: [
        {
          view: "theme-files",
          parts: ["frame:themes#load-error", "themes.files#folder-error", "themes.files#failed"],
          actions: ["themes.refresh"],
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
        {
          row: "themes.text-font",
          copy: {
            as: "select",
            choices: {
              null: { label: "Theme default", hint: TEXT_HINT, part: "theme-default" },
              inter: { label: "Inter", hint: TEXT_HINT },
              "source-sans-3": { label: "Source Sans 3", hint: TEXT_HINT },
              "atkinson-hyperlegible-next": { label: "Atkinson Hyperlegible Next", hint: TEXT_HINT },
              "ibm-plex-sans": { label: "IBM Plex Sans", hint: TEXT_HINT },
              "noto-sans": { label: "Noto Sans", hint: TEXT_HINT },
            },
          },
        },
        {
          row: "themes.code-font",
          copy: {
            as: "select",
            choices: {
              null: { label: "Theme default", hint: CODE_HINT, part: "theme-default" },
              "jetbrains-mono": { label: "JetBrains Mono", hint: CODE_HINT },
              "fira-code": { label: "Fira Code", hint: CODE_HINT },
              "ibm-plex-mono": { label: "IBM Plex Mono", hint: PLEX_MONO_NOTE },
              "source-code-pro": { label: "Source Code Pro", hint: CODE_HINT },
            },
          },
        },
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
