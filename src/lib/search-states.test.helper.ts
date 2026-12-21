import type { LocalSearchState, SearchSettingsInfo, SearchSourceInfo, WebHelperInfo } from "../../shared/protocol";

/**
 * Settings → Search's R1 fixtures (test-side only; never imported by the app): one snapshot per state a parity item
 * shows in, so the kit's render check draws the page in each and finds that state's mark. Pure, DOM- and Solid-free.
 */

/** One named state Search can be drawn in (rule R1's per-state render). */
export interface SearchSnapshot {
  /** The standing, or absent before the first answer / when the read failed. */
  info?: SearchSettingsInfo;
  /** Try Again's failure line: "Couldn't start the local search service." + reason. */
  startError?: string | null;
  /** The switch is saving now (Try Again waits while it does). */
  saving?: boolean;
  /** The poll's read failure, shown when there is no standing (the form itself read). */
  readError?: string | null;
}

/** The helpers the server lists today. */
const HELPERS: WebHelperInfo[] = [
  { name: "pdftotext", reads: "PDFs", found: true },
  { name: "yt-dlp", reads: "YouTube transcripts", found: false },
  { name: "gh", reads: "GitHub issues and pull requests", found: true },
];

/** The sources the server lists today, the local service's availability following its state. */
function sources(local: boolean, claude = true, openai = false): SearchSourceInfo[] {
  return [
    { id: "exa", label: "Exa", role: "search, by default", available: true },
    { id: "local", label: "Local search service", role: "search when Exa can't, and reading pages", available: local, ...(local ? {} : { why: "turned off" }) },
    { id: "claude", label: "Claude", role: "researched answers", available: claude, ...(claude ? {} : { why: "not signed in on this computer" }) },
    { id: "openai", label: "OpenAI", role: "researched answers when Claude can't", available: openai, ...(openai ? {} : { why: "not signed in on this computer" }) },
  ];
}

const local = (over: Partial<LocalSearchState>): LocalSearchState => ({
  on: false,
  phase: "off",
  engine: null,
  engines: null,
  container: "sova-sharp-search",
  busy: false,
  since: 0,
  ...over,
});

/** No engine found: Docker and podman are both missing. */
const ENGINES_NONE = [
  { kind: "docker" as const, state: "missing" as const },
  { kind: "podman" as const, state: "missing" as const },
];
/** Off: both looked up, Docker found (not asked), podman missing. */
const ENGINES_FOUND = [
  { kind: "docker" as const, state: "found" as const },
  { kind: "podman" as const, state: "missing" as const },
];
/** On: Docker answered and is the engine in use. */
const DOCKER = { engine: { kind: "docker" as const, version: "27.1.0" }, engines: [{ kind: "docker" as const, state: "works" as const, version: "27.1.0" }, { kind: "podman" as const, state: "missing" as const }] };

const info = (over: { local: LocalSearchState; sources?: SearchSourceInfo[] }): SearchSettingsInfo => ({
  settings: { version: 1, localService: over.local.on },
  local: over.local,
  sources: over.sources ?? sources(over.local.on && (over.local.phase === "ready" || over.local.phase === "running") && !over.local.busy),
  helpers: HELPERS,
  file: "",
});

const CANT_START_WHY = "no container engine found: install Docker or podman";

export const SEARCH_SNAPSHOTS: Readonly<Record<string, SearchSnapshot>> = {
  off: { info: info({ local: local({ on: false, phase: "off", engines: ENGINES_FOUND }) }) },
  on: { info: info({ local: local({ on: true, phase: "ready", ...DOCKER }), sources: sources(true) }) },
  checking: { info: info({ local: local({ on: true, phase: "ready", busy: true, ...DOCKER }), sources: sources(true) }) },
  building: { info: info({ local: local({ on: true, phase: "building", busy: true, ...DOCKER }), sources: sources(false) }) },
  starting: { info: info({ local: local({ on: true, phase: "starting", busy: true, ...DOCKER }), sources: sources(false) }) },
  running: { info: info({ local: local({ on: true, phase: "running", ...DOCKER }), sources: sources(true, true, true) }) },
  "cant-start": { info: info({ local: local({ on: true, phase: "cant-start", why: CANT_START_WHY, engine: null, engines: ENGINES_NONE }), sources: sources(false) }) },
  // The switch failed to turn on: it reverts to off; the kit row draws the failure under search.local-service#failed.
  failed: { info: info({ local: local({ on: false, phase: "off", engines: ENGINES_FOUND }) }) },
  "engine-not-checked": { info: info({ local: local({ on: false, phase: "off", engine: null, engines: null }) }) },
  "engine-none": { info: info({ local: local({ on: false, phase: "off", engines: ENGINES_NONE }), sources: sources(false, true, false) }) },
  "engine-found": {
    info: info({
      local: local({
        on: false,
        phase: "off",
        engine: null,
        engines: [
          { kind: "docker", state: "no-access" },
          { kind: "podman", state: "missing" },
        ],
      }),
    }),
  },
  "start-failed": {
    info: info({ local: local({ on: true, phase: "cant-start", why: CANT_START_WHY, engine: null, engines: ENGINES_NONE }), sources: sources(false) }),
    startError: "Couldn't start the local search service. Cannot connect to the Docker daemon.",
  },
};
