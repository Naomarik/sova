import type { LocalSearchState, SearchSettingsInfo } from "../../shared/protocol";

/**
 * Settings → Search's words (src/components/SearchSettings.tsx, §app.web-search/settings): the local
 * search service's state as a chip and a line, the container engine, and each source's and helper's
 * standing. Pure, so its test reads every state.
 */

export const SEARCH_TITLE = "Search";
export const SEARCH_INTRO = "How chats search the web and read links on this computer. Search uses Exa by default and needs nothing installed.";
export const LOCAL_LABEL = "Local search service";
export const LOCAL_HINT =
  "Off by default. On, Search falls back to it when Exa is busy, and Read reads pages through it. It runs in a container on this computer and uses about 150 to 300 MB of memory while it runs.";

export type ChipTone = "success" | "warn" | "error" | "info" | "neutral";

/** The state's chip: a tone and a word (a dot and the word, never hue alone). */
export function localChip(s: LocalSearchState): { tone: ChipTone; word: string } {
  if (!s.on) return { tone: "neutral", word: "Off" };
  switch (s.phase) {
    case "building":
      return { tone: "info", word: "Building" };
    case "starting":
      return { tone: "info", word: "Starting" };
    case "running":
      return { tone: "success", word: "Running" };
    case "cant-start":
      return { tone: "error", word: "Can't start" };
    default:
      return s.busy ? { tone: "info", word: "Checking" } : { tone: "neutral", word: "On" };
  }
}

/** One line under the chip: what the state means now. */
export function localLine(s: LocalSearchState): string {
  if (!s.on) return "Nothing runs. Search uses Exa only, and Read reads pages with its plain reader.";
  switch (s.phase) {
    case "building":
      return "Building its image from the reviewed source. The first build takes a minute or two.";
    case "starting":
      return "Starting its container.";
    case "running":
      return `Running as ${s.container}, on this computer only.`;
    case "cant-start":
      // No engine: the engine line under it says why; don't say it twice.
      if (!s.engine && s.engines) return "It can't start without a container engine Sova can use. Search uses Exa only until it can.";
      return `${capital(s.why ?? "it couldn't start")}. Search uses Exa only until it can.`;
    default:
      return s.busy ? "Checking the container engine." : "It starts at the first search or read that needs it, and keeps running.";
  }
}

/** The container engine line. */
export function engineLine(s: LocalSearchState): string {
  if (s.engine) return `${engineName(s.engine.kind)} ${s.engine.version}`.trim();
  if (!s.engines) return "Not checked yet";
  if (s.engines.every((e) => e.state === "missing")) return "None found. Install Docker or Podman.";
  const found = s.engines.filter((e) => e.state === "found");
  if (found.length && s.engines.every((e) => e.state === "found" || e.state === "missing")) return `${found.map((e) => engineName(e.kind)).join(" and ")} found. Sova tries ${found.length > 1 ? "them" : "it"} when you turn this on.`;
  return s.engines.map((e) => (e.state === "missing" ? `${engineName(e.kind)} isn't installed` : `${engineName(e.kind)} can't be used (${e.why ?? "no answer"})`)).join(" · ");
}

export const engineName = (kind: "docker" | "podman") => (kind === "docker" ? "Docker" : "Podman");

/** Whether the tab should look again soon: Sova is working on it. */
export const settling = (info: SearchSettingsInfo | undefined): boolean => !!info && info.local.on && (info.local.busy || info.local.phase === "building" || info.local.phase === "starting");

/** Whether Try Again is offered. */
export const canRetry = (s: LocalSearchState): boolean => s.on && s.phase === "cant-start" && !s.busy;

const capital = (t: string) => (t ? t[0]!.toUpperCase() + t.slice(1) : t);
