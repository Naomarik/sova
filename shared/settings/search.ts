/**
 * Settings → Search: how chats search the web and read links on this computer. Exa needs nothing installed; the
 * local search service (Sova's search-settings.json, `localService`), when on, is the fallback while Exa is busy
 * and what Read uses, started in a container at the first search or read that needs it. The container engine,
 * the answer sources and the helper programs are what the server finds here, shown and never saved.
 */
import { action, fact, screen, setting } from "./decl-runtime";

export const SEARCH = screen("search", {
  "search.local-service": setting<boolean>({
    id: "search.local-service",
    kind: "switch",
    label: "Local search service",
    words: ["Exa", "container", "Docker", "Podman", "fallback", "Read"],
    // Off: nothing runs; Exa only, and the plain reader.
    default: false,
    store: "search-settings",
    key: "localService",
    save: "immediate",
    followers: [
      { context: "search", when: "at-once", note: "a search falls back to it while Exa is busy, and Read uses it", by: ["server/web/tools.ts"] },
      { context: "server", when: "at-once", note: "its container starts at the first search or read that needs it, and is removed when it is switched off", by: ["server/web/local-service.ts"] },
    ],
  }),
  "search.start": action({
    id: "search.start",
    label: "Try Again",
    words: ["Can't start", "start the local search service"],
    effects: [{ context: "search", when: "at-once", note: "tries starting the switched-on service now", by: ["server/web/search-settings-routes.ts", "server/web/local-service.ts"] }],
  }),
  "search.engine": fact({ id: "search.engine", label: "Container engine", words: ["Docker", "Podman", "Install Docker or Podman"], source: "probe", where: "host" }),
  "search.sources": fact({ id: "search.sources", label: "Sources", words: ["Available", "Not available", "Claude Code", "OpenAI"], source: "probe", where: "host" }),
  "search.helpers": fact({ id: "search.helpers", label: "Helper programs", words: ["pdftotext", "yt-dlp", "gh", "Found", "Not found"], source: "probe", where: "host" }),
});
