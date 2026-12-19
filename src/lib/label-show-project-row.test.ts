// Run: pnpm test -- src/lib/label-show-project-row.test.ts
// The labels an extension shows on sessions reach every list of session rows (§app.extensions/shown-labels,
// §app.project-overseer/sessions-list): on a project's Sessions tab, a coding session the page's session list doesn't
// hold is drawn from the overseer's record alone, and its labels line is read from that record's labels (GET
// /api/projects/:pid/overseer with the page's label pairs), under the same rules, caps and order as every row's.
// Drawn on the server build, as src/lib/label-show-row.test.ts draws a row.
import assert from "node:assert/strict";
import { test } from "node:test";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const solid = await import("solid-js");
const { renderToString } = await import("solid-js/web");
const { SessionsTab } = await importSsr(new URL("../components/ProjectSessionsTab.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const { createLabelShow, LabelShowContext, LABELS_SHOWN_KEY } = await import("./label-show-page");
const { validateShowAnswer } = await import("./label-show");
type SessionSummary = import("../../shared/protocol").SessionSummary;
type CodingSession = import("../../shared/project-overseer").CodingSession;

const shown = validateShowAnswer(
  { show: [{ key: "project", name: "Project", on: ["row", "head"] }, { key: "secret", name: "Secret", on: ["head"] }] },
  { id: "boxes", title: "Boxes" },
).answer;

const coding = (over: Partial<CodingSession> & Record<string, unknown> = {}): CodingSession =>
  ({
    sessionId: "c-1",
    path: "/state/sessions/c.jsonl",
    title: "Fix the rounding",
    startedBy: "operator",
    branch: null,
    base: null,
    target: null,
    running: false,
    workers: 0,
    createdAt: "2026-02-01T00:00:00.000Z",
    ...over,
  }) as CodingSession;

/** The tab as drawn for these recorded coding sessions, with a session list that holds `listed`. */
function drawTab(recorded: CodingSession[], listed: SessionSummary[] = []): string {
  const memory = new Map([[LABELS_SHOWN_KEY, JSON.stringify(shown)]]);
  const poll = <T,>(v: T) => ({ data: () => v, error: () => null, pending: () => false, fresh: () => true, refetch: () => {}, set: () => {} });
  const po = {
    projectId: () => "p-1",
    host: () => null,
    info: poll({ coding: recorded }),
    worktrees: poll(undefined),
    listed: () => [],
    actions: poll([]),
    ideas: poll({ ideas: [] }),
    todos: poll(undefined),
    error: () => null,
    links: () => null,
    setLinks: () => {},
    busy: () => false,
    run: async () => true,
  };
  const keep = globalThis.setInterval;
  // The tab's minute clock and spend poll: nothing to wait for while drawing once.
  (globalThis as { setInterval: unknown }).setInterval = () => 0;
  try {
    return renderToString(() => {
      const show = createLabelShow({
        sessions: () => listed,
        extensions: () => undefined,
        reads: () => true,
        readLabels: () => {},
        storage: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v), removeItem: (k) => void memory.delete(k) },
      });
      return solid.createComponent(LabelShowContext.Provider, {
        value: show,
        get children() {
          return solid.createComponent(SessionsTab as never, { po, sessions: () => listed } as never) as never;
        },
      });
    });
  } finally {
    (globalThis as { setInterval: unknown }).setInterval = keep;
  }
}
/** Each labels line on a row: its drawn values (the hidden words that repeat them for a screen reader left out). */
const lines = (html: string) =>
  [...html.matchAll(/class="[^"]*shown-labels-row[^"]*"[^>]*>[\s\S]*?class="shown-labels-values"[^>]*>([\s\S]*?)<\/span><span class="visually-hidden"/g)].map((m) =>
    m[1]!.replace(/<[^>]+>/g, "").trim(),
  );

test("a labelled coding session the session list doesn't hold shows its labels line, read from the overseer's record", () => {
  const html = drawTab([coding({ labels: { boxes: { project: "web-shop", secret: "head-only" } } })]);
  assert.match(html, /Fix the rounding/, "the row is drawn");
  assert.deepEqual(lines(html), ["web-shop"], "its row line: the row-placed values only");
});

test("the record's labels pass the same checks as every row's: no line for none, nor for a value that can't be drawn", () => {
  assert.deepEqual(lines(drawTab([coding()])), []);
  assert.deepEqual(lines(drawTab([coding({ labels: { boxes: { project: "web\u202eshop" }, other: { project: "nope" } } })])), []);
});

test("each row kind says \"No branch\" exactly when it shows no labels line and has no branch", () => {
  const listedAs = (labels?: Record<string, Record<string, string>>): SessionSummary =>
    ({ id: "c-1", path: "/state/sessions/c.jsonl", cwd: "/work/web-shop", title: "Fix the rounding", createdAt: "2026-02-01T00:00:00.000Z", lastActiveAt: "2026-02-01T00:00:00.000Z", model: null, project: { projectId: "p-1", projectName: "web-shop", kind: "coding", operator: true }, ...(labels ? { labels } : {}) }) as SessionSummary;
  const LABELS = { boxes: { project: "web-shop" } };
  for (const labelled of [false, true])
    for (const branch of [null, "fix-rounding"]) {
      const labels = labelled ? LABELS : undefined;
      // The record alone (a row the session list doesn't hold), and the session list's own row of it (the board's row).
      for (const [kind, html] of [
        ["record", drawTab([coding({ branch, ...(labels ? { labels } : {}) })])],
        ["listed", drawTab([coding({ branch })], [listedAs(labels)])],
      ] as const) {
        const what = `${kind} ${JSON.stringify({ labelled, branch })}`;
        assert.match(html, /Fix the rounding/, what);
        assert.equal(html.includes("board-act-details"), kind === "listed", `${what}: the board's row has Session details, the record's has none`);
        assert.equal(lines(html).length, labelled ? 1 : 0, what);
        assert.equal(html.includes("No branch"), !labelled && !branch, what);
      }
    }
});
