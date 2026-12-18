/**
 * Settings → General's browser settings, proven (shared/settings/general.ts) at the page: each saved as the screen's
 * control saves it (src/components/SettingsDialog.tsx: setRecentCount, setCompressWork, setShowSummaries,
 * setRowHoverCard), on this browser's storage (the proof's stand-in localStorage). Two places each: the use the page
 * makes of it now (the sidebar's Recent rows, a transcript's working runs, a board row drawn with Solid's SSR build as
 * src/lib/session-board-row.test.ts draws it, a sidebar row's tooltip), and what a page loading next starts with (the
 * module loaded again, as a new page loads it, reading this browser's storage). Page modules are imported when a place
 * first acts.
 */
import type { SettingBinding } from "../engine.test.helper";
import type { SessionSummary } from "../../../shared/protocol";

const done = () => new Response("{}");
/** A page drawn before the save redraws from the page's signal: Solid's server build here draws once. */
const DRAWN = { pending: "a view drawn before the save, which the page redraws from its signal: Solid's server build here draws once" } as const;

/** A page loading next: the module loaded again (its own copy, as a new page has), reading this browser's storage. */
let pages = 0;
const nextPage = <M>(spec: string): Promise<M> => import(`${spec}?next-page=${++pages}`) as Promise<M>;

// ---- Sessions in Recent ----------------------------------------------------------------------------------------

/** 25 ordinary sessions, each active a minute after the one before: more than the most Recent shows. */
const SESSIONS: SessionSummary[] = Array.from(
  { length: 25 },
  (_, i) => ({ id: `s${i}`, path: `/proof/sessions/s${i}.jsonl`, cwd: "/proof", title: `S${i}`, createdAt: "2026-12-01T00:00:00.000Z", lastActiveAt: new Date(Date.parse("2026-12-01T00:00:00.000Z") + i * 60_000).toISOString(), model: null, live: null, origin: "web" }) as unknown as SessionSummary,
);
type Recent = typeof import("../../../src/lib/recent");
/** The Recent region's rows as the sidebar takes them (src/components/Sidebar.tsx and src/lib/recent-preload.ts: sidebarRecent over its hits). */
const recentRows = (r: Recent): number => r.sidebarRecent(SESSIONS).length;

// ---- Compress thinking & tool calls ----------------------------------------------------------------------------

type Compression = typeof import("../../../src/lib/work-compression");
/**
 * Three working rows, a reply, then two more: how a transcript groups them, and whether an empty text block draws
 * (src/components/Thread.tsx: workRuns for its settled and streaming rows, drawsWhenCompressed for each block).
 */
async function runsOf(c: Compression): Promise<string> {
  const runs = c.workRuns([true, true, true, false, true, true], []).map((r) => (r ? String(r.steps) : "card")).join(" ");
  return `${runs}; an empty text block ${c.drawsWhenCompressed({ type: "text", text: "" }) ? "draws" : "draws nothing"}`;
}
const runsExpect = (v: boolean) => (v ? "3 3 3 card 2 2; an empty text block draws nothing" : "card card card card card card; an empty text block draws");

// ---- Summary line ----------------------------------------------------------------------------------------------

/** An Agents board row (src/components/SessionBoardRow.tsx), drawn as src/lib/session-board-row.test.ts draws one. */
let drawn: { SessionBoardRow: unknown; createSessionListState: () => unknown } | undefined;
async function drawnBoardRow(): Promise<string> {
  if (!drawn) {
    // @ts-expect-error untyped .mjs import
    const { importSsr } = await import("../../../src/lib/align-card-ssr.mjs");
    const ssr = (file: string) => importSsr(new URL(`../../../src/components/${file}`, import.meta.url), (s: string) => import.meta.resolve(s));
    drawn = { SessionBoardRow: (await ssr("SessionBoardRow.tsx")).SessionBoardRow, createSessionListState: (await ssr("SessionList.tsx")).createSessionListState };
  }
  const solid = await import("solid-js");
  const { renderToString } = await import("solid-js/web");
  const { SessionBoardRow, createSessionListState } = drawn;
  const session = { id: "s-board", path: "/proof/sessions/board.jsonl", cwd: "/proof", title: "Board row", createdAt: "2026-12-01T00:00:00.000Z", lastActiveAt: "2026-12-01T00:00:00.000Z", model: null, live: null, origin: "web" };
  const row = { session, agent: null, state: "idle", reason: null, word: "Idle", live: false, working: 0, total: 0, teams: [], lastActive: Date.parse("2026-12-01T00:00:00.000Z"), branches: [] };
  const ctx = { now: Date.parse("2026-12-02T00:00:00.000Z"), list: createSessionListState(), renaming: () => false, setRenaming() {}, spendOf: () => null, rateOf: () => null, tokensReported: false, detailsPath: null, onOpenDetails() {}, onOpenAgents() {}, onOpenSubagents() {}, onRefresh() {}, onArchiveChanged() {} };
  return renderToString(() => solid.createComponent(SessionBoardRow as never, { row, ctx, group: "idle", whereLine: "proof" } as never));
}
/** Whether the row draws its summary line (a session with none says "No summary yet" there). */
const summaryLine = async (): Promise<boolean> => (await drawnBoardRow()).includes("No summary yet");

// ---- Session details on hover ----------------------------------------------------------------------------------

type HoverCard = typeof import("../../../src/lib/row-hover-card");
/** A sidebar row part's tooltip (src/lib/row-card-scope.ts useRowTip inside the sidebar's RowCardScope), on a device that hovers. */
async function sidebarTip(): Promise<string> {
  const solid = await import("solid-js");
  const { renderToString } = await import("solid-js/web");
  const { RowCardScope, useRowTip } = await import("../../../src/lib/row-card-scope");
  (await import("../../../src/lib/row-hover-card")).noteHoverDevice(true);
  const html = renderToString(() => solid.createComponent(RowCardScope.Provider, { value: true, get children() { return useRowTip()("the row's title") ?? "no tooltip"; } }));
  return html.includes("no tooltip") ? "the card says it" : "its own tooltip";
}

export const GENERAL_BINDINGS = {
  "general.recent-count": {
    prepare: async () => void (await import("../../../src/lib/recent")).setRecentCount(5),
    values: [7],
    save: async (v: number) => ((await import("../../../src/lib/recent")).setRecentCount(v), done()),
    places: {
      page: [
        {
          seam: "src/components/Sidebar.tsx (the Recent region, and src/lib/recent-preload.ts its preload): src/lib/recent.ts sidebarRecent, the count as set by setRecentCount",
          observe: async () => recentRows(await import("../../../src/lib/recent")),
          expect: (v: number) => v,
          opened: DRAWN,
        },
        {
          seam: "src/components/Sidebar.tsx on a page loading next: src/lib/recent.ts sidebarRecent, the count as the module reads this browser's storage",
          observe: async () => recentRows(await nextPage<Recent>("../../../src/lib/recent.ts")),
          expect: (v: number) => v,
          opened: { none: "a page loading next reads the storage as it loads; one loaded before the save is the page above" },
        },
      ],
    },
  },
  "general.compress-work": {
    prepare: async () => (await import("../../../src/lib/work-compression")).setCompressWork(true),
    save: async (v: boolean) => ((await import("../../../src/lib/work-compression")).setCompressWork(v), done()),
    places: {
      page: [
        {
          seam: "src/components/Thread.tsx (a transcript's working rows and blocks): src/lib/work-compression.ts workRuns and drawsWhenCompressed, as set by setCompressWork",
          observe: async () => runsOf(await import("../../../src/lib/work-compression")),
          expect: runsExpect,
          opened: DRAWN,
        },
        {
          seam: "src/components/Thread.tsx on a page loading next: src/lib/work-compression.ts workRuns and drawsWhenCompressed, as the module reads this browser's storage",
          observe: async () => runsOf(await nextPage<Compression>("../../../src/lib/work-compression.ts")),
          expect: runsExpect,
          opened: { none: "a page loading next reads the storage as it loads; one loaded before the save is the page above" },
        },
      ],
    },
  },
  "general.summary-line": {
    prepare: async () => (await import("../../../src/lib/summary-line")).setShowSummaries(true),
    save: async (v: boolean) => ((await import("../../../src/lib/summary-line")).setShowSummaries(v), done()),
    places: {
      page: [
        {
          seam: "src/components/SessionBoardRow.tsx (an Agents board row, drawn): its summary line under showSummaries(), as set by setShowSummaries",
          observe: summaryLine,
          expect: (v: boolean) => v,
          opened: DRAWN,
        },
        {
          seam: "src/components/SessionBoardRow.tsx on a page loading next: src/lib/summary-line.ts showSummaries as the module reads this browser's storage",
          observe: async () => (await nextPage<typeof import("../../../src/lib/summary-line")>("../../../src/lib/summary-line.ts")).showSummaries(),
          expect: (v: boolean) => v,
          opened: { none: "a page loading next reads the storage as it loads; one loaded before the save is the page above" },
        },
      ],
    },
  },
  "general.hover-details": {
    prepare: async () => (await import("../../../src/lib/row-hover-card")).setRowHoverCard(false),
    save: async (v: boolean) => ((await import("../../../src/lib/row-hover-card")).setRowHoverCard(v), done()),
    places: {
      page: [
        {
          seam: "src/lib/row-card-scope.ts useRowTip (a sidebar row's tooltip, in the sidebar's RowCardScope) over rowHoverCard(), as set by setRowHoverCard",
          observe: sidebarTip,
          expect: (v: boolean) => (v ? "the card says it" : "its own tooltip"),
          opened: DRAWN,
        },
        {
          seam: "src/lib/row-card-scope.ts on a page loading next: src/lib/row-hover-card.ts rowHoverCard as the module reads this browser's storage",
          observe: async () => (await nextPage<HoverCard>("../../../src/lib/row-hover-card.ts")).rowHoverCard(),
          expect: (v: boolean) => v,
          opened: { none: "a page loading next reads the storage as it loads; one loaded before the save is the page above" },
        },
      ],
    },
  },
} satisfies Record<string, SettingBinding>;
