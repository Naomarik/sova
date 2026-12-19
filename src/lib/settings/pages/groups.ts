/**
 * Design J's five groups of Settings' screens, in rail order, each screen placed once in the order J's
 * rail lists it (Keyboard is the 22nd screen, added under Personal settings after Themes). Pure.
 */
import type { Screen } from "../../../../shared/settings/declare";

export const PAGE_GROUPS = [
  { id: "personal-settings", label: "Personal settings", short: "Personal", screens: ["general", "themes", "keyboard", "notifications", "voice"] },
  { id: "models-and-access", label: "Models and access", short: "Models", screens: ["accounts", "models", "profiles"] },
  { id: "agent-behavior", label: "Agent behavior", short: "Agents", screens: ["alignment", "overseer", "decisions", "summaries", "memory"] },
  { id: "tools-and-services", label: "Tools and services", short: "Tools", screens: ["extensions", "mcp-servers", "search", "experimental"] },
  { id: "projects-and-sharing", label: "Projects and sharing", short: "Projects", screens: ["merge-queue", "organizations", "mesh", "public-links", "outreach"] },
] as const satisfies readonly { id: string; label: string; short: string; screens: readonly Screen[] }[];

export type PageGroupId = (typeof PAGE_GROUPS)[number]["id"];
export type PageGroup = (typeof PAGE_GROUPS)[number];
