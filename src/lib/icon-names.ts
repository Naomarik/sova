/** Sova's icon set (`public/icons/<name>.svg`): the names a page may draw. A list, not only a type, so a name an
    extension sends is checked at run time (an unknown name would draw an empty box). */
export const ICON_NAMES = [
  "alert-circle", "alert-triangle", "check-circle", "check-double", "progress", "archive", "arrow-right", "attach",
  "branch", "command", "image", "attention", "chat", "check", "chevron-down", "chevron-left", "chevron-right",
  "bell", "clock", "close", "copy", "external", "eye", "file", "folder", "compass", "info", "minus", "more", "stop",
  "panel-collapse", "panel-expand", "pencil", "plus", "refresh", "search", "shield", "shield-on", "shield-partial",
  "shield-off", "star", "trash", "undo", "settings", "sliders", "terminal", "gauge", "worker", "network", "grid",
  "building", "activity", "usage-coin", "agents-working", "bulb", "wrench", "mic", "share", "code", "expand",
  "subagents", "link", "bolt", "lock", "mode-delegate", "mode-create", "mode-align", "mode-spec", "mode-vis", "mode-memory",
] as const;
export type IconName = (typeof ICON_NAMES)[number];
const known: ReadonlySet<string> = new Set(ICON_NAMES);
export const isIconName = (v: string): v is IconName => known.has(v);
