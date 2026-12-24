import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Search's page (shared/settings-kit/page.ts), as its brief places the 23 inventory items
 * (settings-parallel/briefs/search.md): the overall reading with the Local search service switch and state, the
 * container engine, the counts and Try Again; Sources; Helper programs; and Stored in.
 *
 * The declared switch is the page's one row. The facts (the container engine, the sources and the helpers) and the
 * Try Again action are drawn by the screen's own views (src/components/SearchSettings.tsx), over the same server
 * standing the switch reads, so each shows its state's parity marks and Try Again appears only when it can start
 * the service. Sources and Helper programs are titled sections whose live suffixes draw their counts (" · n", an
 * ellipsis before the first answer) from that standing; Stored in is the page's last line, under no heading.
 */
export const PAGE = {
  screen: "search",
  intro: "How chats search the web and read links on this computer. Search uses Exa by default and needs nothing installed.",
  sections: [
    {
      id: "overall",
      items: [
        { view: "summary", parts: [] },
        {
          row: "search.local-service",
          copy: {
            hint: "Off by default. On, Search falls back to it when Exa is busy, and Read reads pages through it. It runs in a container on this computer and uses about 150 to 300 MB of memory while it runs.",
          },
        },
        {
          view: "local-state",
          parts: [
            "search.local-service#off",
            "search.local-service#on",
            "search.local-service#checking",
            "search.local-service#building",
            "search.local-service#starting",
            "search.local-service#running",
            "search.local-service#cant-start",
            "search.local-service#failed",
            "search.start#failed",
          ],
          actions: ["search.start"],
        },
        { view: "engine", parts: ["search.engine#not-checked", "search.engine#none", "search.engine#found"], facts: ["search.engine"] },
        { view: "foot", parts: [] },
      ],
    },
    { id: "sources", title: "Sources", suffix: "sources-title", items: [{ view: "sources", parts: ["search.sources#list"], facts: ["search.sources"] }] },
    { id: "helpers", title: "Helper programs", suffix: "helpers-title", items: [{ view: "helpers", parts: ["search.helpers#list"], facts: ["search.helpers"] }] },
    { id: "stored-in", items: [{ view: "stored-in", parts: ["frame:search#stored-in"] }] },
  ],
} as const satisfies Page<"search">;
