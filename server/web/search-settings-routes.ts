import type { Hono } from "hono";
import { StoreBlockedError } from "../state-file";
import type { SearchSettingsInfo, SearchSourceInfo, WebHelperInfo, WebHelperName } from "../../shared/protocol";
import { localWebService, parseSearchSettingsBody, searchSettingsFile, type LocalService } from "./local-service";

/**
 * Settings → Search (§app.web-search/settings): the local search service's switch and standing, the
 * container engine, the search sources and the helper programs Read uses.
 *
 *   GET  /api/settings/search               SearchSettingsInfo
 *   PUT  /api/settings/search               { localService: boolean } → SearchSettingsInfo
 *   POST /api/settings/search/local/start   try starting now → SearchSettingsInfo (409 when off)
 */

/** What else Settings shows: the helper programs and the answer sources (server/web/helpers.ts finds them). */
export interface WebFound {
  pdftotext: boolean;
  "yt-dlp": boolean;
  gh: boolean;
  /** Claude Code can write researched answers (its CLI is here and signed in). */
  claude: boolean | { available: boolean; why?: string };
  /** OpenAI's hosted web search can (a ChatGPT sign-in on this computer). */
  openai: boolean | { available: boolean; why?: string };
}

export interface SearchSettingsDeps {
  service?: () => LocalService;
  found: () => Promise<WebFound>;
  file?: () => string;
}

const NO_STORE = { "Cache-Control": "no-store" };
/** How long Start waits for the try before answering with the state as it is then. */
const START_WAIT_MS = 2500;

const HELPERS: { name: WebHelperName; reads: string }[] = [
  { name: "pdftotext", reads: "PDFs" },
  { name: "yt-dlp", reads: "YouTube transcripts" },
  { name: "gh", reads: "GitHub issues and pull requests" },
];

const answerSource = (v: WebFound["claude"]): { available: boolean; why?: string } => (typeof v === "boolean" ? { available: v } : v);

/** The whole standing, as GET answers it. */
export async function searchSettingsInfo(deps: SearchSettingsDeps): Promise<SearchSettingsInfo> {
  const service = (deps.service ?? localWebService)();
  const [local, found] = await Promise.all([service.state(), deps.found().catch(() => null)]);
  const claude = found ? answerSource(found.claude) : { available: false, why: "couldn't be checked" };
  const openai = found ? answerSource(found.openai) : { available: false, why: "couldn't be checked" };
  const localWhy =
    !local.on ? "turned off" : local.phase === "cant-start" ? "can't start (the reason is above)" : local.phase === "building" ? "its image is building" : undefined;
  const sources: SearchSourceInfo[] = [
    { id: "exa", label: "Exa", role: "search, by default", available: true },
    { id: "local", label: "Local search service", role: "search when Exa can't, and reading pages", available: !localWhy, ...(localWhy ? { why: localWhy } : {}) },
    { id: "claude", label: "Claude", role: "researched answers", available: claude.available, ...(!claude.available ? { why: claude.why ?? "not available" } : {}) },
    { id: "openai", label: "OpenAI", role: "researched answers when Claude can't", available: openai.available, ...(!openai.available ? { why: openai.why ?? "not signed in on this computer" } : {}) },
  ];
  const helpers: WebHelperInfo[] = HELPERS.map((h) => ({ ...h, found: found ? found[h.name] === true : false }));
  return { settings: { version: 1, localService: local.on }, local, sources, helpers, file: (deps.file ?? searchSettingsFile)() };
}

export function registerSearchSettingsRoutes(app: Hono<any>, deps: SearchSettingsDeps): void {
  const service = () => (deps.service ?? localWebService)();
  app.get("/api/settings/search", async (c) => c.json(await searchSettingsInfo(deps), 200, NO_STORE));
  app.put("/api/settings/search", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected a JSON body" }, 400);
    }
    const parsed = parseSearchSettingsBody(body);
    if ("error" in parsed) return c.json({ error: parsed.error }, 400);
    try {
      await service().setOn(parsed.localService);
    } catch (err) {
      if (err instanceof StoreBlockedError) return c.json({ error: err.message }, 409);
      throw err;
    }
    return c.json(await searchSettingsInfo(deps), 200, NO_STORE);
  });
  app.post("/api/settings/search/local/start", async (c) => {
    if (!service().on()) return c.json({ error: "The local search service is off: turn it on first." }, 409);
    // A build can take minutes: answer once the try ends or after a moment, whichever is first; the tab polls.
    await Promise.race([service().startNow(), new Promise((r) => setTimeout(r, START_WAIT_MS))]);
    return c.json(await searchSettingsInfo(deps), 200, NO_STORE);
  });
}
