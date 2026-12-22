import type { CompositeGridCopy, Page } from "../../../shared/settings-kit";

/**
 * Settings → Themes' page (shared/settings-kit/page.ts), as its brief places the 39 inventory items
 * (settings-parallel/briefs/themes.md), in design J's order: Appearance, Dark themes, Light themes, Theme files,
 * Typography. Labels, choices and defaults are the declarations' (shared/settings/themes.ts); hints and option
 * words are today's. The theme lists are Kit 146's card grid (CompositeGrid), with its marks, broken-file words and
 * sub-marks declared here.
 */
const TEXT_HINT = "Everything you read: the sidebar, messages, and headings.";
const CODE_HINT = "Paths, ids, diffs, and code blocks.";
const SIZE_HINT = "Every text on the page, in this browser. Medium is the default.";

/** Today's TypographySection hint for a chosen face: the font's own note, else the kind's hint. */
const PLEX_MONO_NOTE = "Static weights: medium and display text render one step heavier.";

/** The theme cards' grid copy (Kit 146): the THM marks, the broken file's reason words and the nested sub-marks. */
const GRID_COPY = {
  marks: { keys: "themes.files#keys", body: "themes.files#swatches", broken: "themes.files#broken" },
  disabled: { reason: "We couldn't read this theme. {error}", spoken: ", can't be used" },
  subMarks: ["themes.files#built-in", "themes.files#user-file"],
} as const satisfies CompositeGridCopy;
export const PAGE = {
  screen: "themes",
  sections: [
    { id: "list-problem", items: [{ view: "list-problem", parts: ["frame:themes#load-error"], actions: ["themes.refresh"] }] },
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
      end: "dark-showing",
      items: [{ editor: "dark-themes", settings: ["themes.dark"], copy: { grid: GRID_COPY } }],
    },
    {
      id: "light-themes",
      title: "Light themes",
      suffix: "light-count",
      end: "light-showing",
      items: [{ editor: "light-themes", settings: ["themes.light"], copy: { grid: GRID_COPY } }],
    },
    {
      id: "theme-files",
      title: "Theme files",
      items: [
        {
          view: "theme-files",
          parts: ["themes.files#count", "themes.files#folder-error", "themes.files#failed", "themes.files#folder"],
          facts: ["themes.files"],
          actions: ["themes.refresh"],
        },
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
          copy: { as: "select", choices: { small: { label: "Small", hint: SIZE_HINT }, medium: { label: "Medium", hint: SIZE_HINT }, large: { label: "Large", hint: SIZE_HINT } } },
        },
        { view: "preview", parts: ["themes.text-font#preview"], actions: ["themes.theme-fonts"] },
      ],
    },
  ],
} as const satisfies Page<"themes">;
