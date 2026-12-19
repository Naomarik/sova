import type { LocalSearchState, SearchSettingsInfo, SearchSourceInfo, WebHelperInfo } from "../../shared/protocol";

/**
 * Settings → Search's words (src/components/SearchSettings.tsx, §app.web-search/settings): the local
 * search service's state as a chip and a line, the container engine, the overall reading, the counts,
 * and each source's and helper's standing. Pure, so its test reads every state.
 */

export const SEARCH_TITLE = "Search";
export const SEARCH_INTRO = "How chats search the web and read links on this computer. Search uses Exa by default and needs nothing installed.";
export const LOCAL_LABEL = "Local search service";
export const READ_ONLY_SCOPE = "This host · Read-only";
export const LOCAL_HINT =
  "Off by default. On, Search falls back to it when Exa is busy, and Read reads pages through it. It runs in a container on this computer and uses about 150 to 300 MB of memory while it runs.";

export type ChipTone = "success" | "warn" | "error" | "info" | "neutral";

/** The local service's parity part: `search.local-service#<part>`. */
export type LocalPart = "off" | "on" | "checking" | "building" | "starting" | "running" | "cant-start";

/** Which state of the local service is showing. */
export function localPart(s: LocalSearchState): LocalPart {
  if (!s.on) return "off";
  switch (s.phase) {
    case "building":
      return "building";
    case "starting":
      return "starting";
    case "running":
      return "running";
    case "cant-start":
      return "cant-start";
    default:
      return s.busy ? "checking" : "on";
  }
}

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

/** The container engine's parity part: `search.engine#<part>`. */
export type EnginePart = "not-checked" | "none" | "found";

/** Which state of the container engine line is showing. */
export function enginePart(s: LocalSearchState): EnginePart {
  if (s.engine) return "found";
  if (!s.engines) return "not-checked";
  if (s.engines.every((e) => e.state === "missing")) return "none";
  return "found";
}

/** The container engine line. */
export function engineLine(s: LocalSearchState): string {
  if (s.engine) return `${engineName(s.engine.kind)} ${s.engine.version}`.trim();
  if (!s.engines) return "Not checked yet";
  if (s.engines.every((e) => e.state === "missing")) return "None found. Install Docker or Podman.";
  const found = s.engines.filter((e) => e.state === "found" || e.state === "works");
  if (found.length && s.engines.every((e) => e.state === "found" || e.state === "works" || e.state === "missing")) {
    return `${found.map((e) => engineName(e.kind)).join(" and ")} found. Sova tries ${found.length > 1 ? "them" : "it"} when you turn this on.`;
  }
  return s.engines.map((e) => (e.state === "missing" ? `${engineName(e.kind)} isn't installed` : `${engineName(e.kind)} can't be used (${e.why ?? "no answer"})`)).join(" · ");
}

export const engineName = (kind: "docker" | "podman") => (kind === "docker" ? "Docker" : "Podman");

/** A source's chip: Available or Not available. */
export function sourceChip(s: SearchSourceInfo): { tone: ChipTone; word: "Available" | "Not available" } {
  return s.available ? { tone: "success", word: "Available" } : { tone: "neutral", word: "Not available" };
}

/** A helper program's chip: Found or Not found. */
export function helperChip(h: WebHelperInfo): { tone: ChipTone; word: "Found" | "Not found" } {
  return h.found ? { tone: "success", word: "Found" } : { tone: "neutral", word: "Not found" };
}

/** The counts line (J-144): the sources and the helper programs only, never the container engine. */
export function tallyLine(info: SearchSettingsInfo): string {
  const sources = info.sources.filter((s) => s.available).length;
  const helpers = info.helpers.filter((h) => h.found).length;
  return `Sources ${sources} of ${info.sources.length} available · Helper programs ${helpers} of ${info.helpers.length} available`;
}

/** The overall reading (J-142): the status word and consequence come from the sources only (Exa is always available). */
export interface OverallReading {
  tone: ChipTone;
  word: "Working" | "Working, with gaps";
  text: string;
}

export function overallReading(info: SearchSettingsInfo): OverallReading {
  const total = info.sources.length;
  const available = info.sources.filter((s) => s.available).length;
  if (total > 0 && available === total) {
    return { tone: "success", word: "Working", text: "Agents can search the web, and every source is available." };
  }
  return { tone: "warn", word: "Working, with gaps", text: "Agents can search the web, but some sources aren't available until the gaps below are fixed." };
}

/** "Local search service on." / "Local search service off.": what the switch says when it has been saved. */
export const switchedAnnouncement = (on: boolean): string => `Local search service ${on ? "on" : "off"}.`;

/** "Couldn't turn the local search service on/off." plus the reason. */
export function switchFailure(on: boolean, reason: string): string {
  const why = clean(reason);
  return `Couldn't turn the local search service ${on ? "on" : "off"}.${why ? ` ${why}.` : ""}`;
}

/** "Couldn't start the local search service." plus the reason. */
export function startFailure(reason: string): string {
  const why = clean(reason);
  return `Couldn't start the local search service.${why ? ` ${why}.` : ""}`;
}

/** Whether the tab should look again soon: Sova is working on it. */
export const settling = (info: SearchSettingsInfo | undefined): boolean => !!info && info.local.on && (info.local.busy || info.local.phase === "building" || info.local.phase === "starting");

/** Whether Try Again is offered. */
export const canRetry = (s: LocalSearchState): boolean => s.on && s.phase === "cant-start" && !s.busy;

const capital = (t: string) => (t ? t[0]!.toUpperCase() + t.slice(1) : t);
const clean = (t: string) => t.trim().replace(/[.?!]+$/, "");
