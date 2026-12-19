// Run: pnpm test -- src/lib/session-board-row.test.ts
// The Agents board row (components/SessionBoardRow.tsx) for a session on another host (§app.insights/team-cards,
// §mesh.remote-sessions/list): its host named before the project and to a screen reader, and none of what is this
// host's own: no Land, no branch summary, no spend line, no tokens a minute. Drawn with Solid's SSR build
// (src/lib/align-card-ssr.mjs), the same row on this host beside it as the control.
import assert from "node:assert/strict";
import { test } from "node:test";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const solid = await import("solid-js");
const { renderToString } = await import("solid-js/web");
const { SessionBoardRow } = await importSsr(new URL("../components/SessionBoardRow.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const { createSessionListState } = await importSsr(new URL("../components/SessionList.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const mesh = await import("./mesh");
type BoardRow = import("./agents-board").BoardRow;
type SessionSummary = import("../../shared/protocol").SessionSummary;

const HERE = "/state/sessions/here.jsonl";
const THERE = "/peer/sessions/there.jsonl";

const session = (path: string): SessionSummary =>
  ({
    id: path === HERE ? "s-here" : "s-there",
    path,
    cwd: "/work/sova",
    title: "Session row follow-ups",
    createdAt: "2026-02-01T00:00:00.000Z",
    lastActiveAt: "2026-02-01T00:00:00.000Z",
    model: null,
    live: null,
    origin: "web",
    branches: [{ branch: "feat/x", path: "/work/sova/.worktrees/x", exists: true, status: "active" }],
  }) as unknown as SessionSummary;

/** Idle, its one branch Ready to land with the queue's Land: the case where this host's row offers Land. */
const row = (path: string): BoardRow => ({
  session: session(path),
  agent: null,
  state: "idle",
  reason: null,
  word: "Idle",
  live: false,
  working: 0,
  total: 0,
  teams: [],
  lastActive: Date.parse("2026-02-01T00:00:00.000Z"),
  branches: [{ branch: "feat/x", stage: "ready", word: "Ready to land", tone: "success", land: { worktree: "/work/sova/.worktrees/x" } }],
});

const draw = (path: string): string =>
  renderToString(() => {
    const ctx = {
      now: Date.parse("2026-02-02T00:00:00.000Z"),
      list: createSessionListState(),
      renaming: () => false,
      setRenaming() {},
      // Spend and a figure are on hand for both rows: only the row decides whether it shows them.
      spendOf: () => 12.5,
      rateOf: () => ({ five: 48_000, thirty: 40_000, own5: 48_000, workers5: 0, partial: false }),
      tokensReported: true,
      detailsPath: null,
      onOpenDetails() {},
      onOpenAgents() {},
      onOpenSubagents() {},
      onRefresh() {},
      onArchiveChanged() {},
    };
    return solid.createComponent(SessionBoardRow as never, { row: row(path), ctx, group: "ready", whereLine: () => "sova" } as never);
  })
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[^>]*-->/g, "");

test("another host's row names its host and carries none of this host's own: no Land, summary, spend or tokens", () => {
  mesh.resetHosts();
  mesh.setMeshState({ enabled: true, self: { id: "desk", label: "flow", hostname: "flow" }, peers: [{ id: "mac", label: "MacBook", state: "up" } as never], sync: [], frontDoor: null });
  mesh.notePeerSessions("mac", [THERE]);
  try {
    const here = draw(HERE);
    const there = draw(THERE);
    // The control: on this host the same facts draw each part, so the checks below can fail.
    assert.match(here, /data-land[^>]*aria-label="Land feat\/x"/, "this host's row offers Land");
    assert.match(here, /psess-branch-open/, "and its branch name opens the summary");
    assert.match(here, /\$12\.50 spent/);
    assert.match(here, /tok\/min/);
    assert.doesNotMatch(here, /session-host/, "and names no host");

    assert.doesNotMatch(there, /data-land/, "no Land: it would act on this host's folder of that name");
    assert.doesNotMatch(there, /psess-branch-open/, "the branch name is words, not a summary button");
    assert.match(there, /Ready to land/, "its branch words still show");
    assert.match(there, /feat\/x/);
    assert.doesNotMatch(there, /spent/, "no spend line");
    assert.doesNotMatch(there, /tok\/min/, "no tokens a minute");
    assert.match(there, /title="[^"]*On another host: its tokens and spend aren't counted here\./, "its activity cell says why");
    // The third line: the host's mark, then where it belongs.
    assert.match(there, /<span class="psess-by board-where board-where-host"><span class="session-host[ "][^>]*><span class="session-host-name">MacBook</);
    assert.match(there, /board-where-text[^>]*>sova</);
    assert.match(there, /<span class="visually-hidden">, on MacBook<\/span>/, "a screen reader hears the host after the title");
  } finally {
    mesh.setMeshState(null);
    mesh.resetHosts();
  }
});
