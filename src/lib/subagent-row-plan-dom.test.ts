// Run: pnpm test -- src/lib/subagent-row-plan-dom.test.ts
// The row mark of a worker its chat handed a plan (§chat.alignment/worker-handoff,
// §app.subagents-pane/worker-rows): the worker's own row — not only its view head — carries a quiet
// `plan {id}` chip before its status chip, its title naming the plan ("The plan this chat handed it
// when it started: \"{title}\" ({id})."), and a worker given none shows nothing. Rendered with
// Solid's SSR build (src/lib/align-card-ssr.mjs), the way the other component tests draw a screen.
import assert from "node:assert/strict";
import { test } from "node:test";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const solid = await import("solid-js");
const { renderToString } = await import("solid-js/web");
const { SubagentPane } = await importSsr(new URL("../components/SubagentPane.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
type WorkerInfo = import("../../shared/protocol").WorkerInfo;

const worker = (id: string, extra: Partial<WorkerInfo> = {}): WorkerInfo => ({ id, name: id, status: "waiting", working: false, ...extra });

/** The list, nothing selected: the rows and no view head, so what is asserted is the row's own markup. */
const draw = (workers: WorkerInfo[]): string =>
  renderToString(() =>
    solid.createComponent(SubagentPane as never, {
      path: "/sessions/one.jsonl",
      chatWorkers: workers,
      insight: { data: undefined, error: undefined, pending: false },
      selected: null,
      onSelect: () => {},
      view: null,
      onView: () => {},
    } as never),
  )
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[^>]*-->/g, "");

/** One row's markup, by its worker id. */
const rowOf = (markup: string, id: string): string => {
  const at = markup.indexOf(`data-worker="${id}"`);
  assert.ok(at >= 0, `${id} has a row: ${markup}`);
  const open = markup.lastIndexOf("<button", at);
  const close = markup.indexOf("</button>", at);
  return markup.slice(open, close);
};

test("a worker its chat handed a plan carries the plan's mark on its row, before the status chip, the title naming the plan", () => {
  const row = rowOf(draw([worker("ag_01", { plan: { id: "al_3", title: "Export settings" } })]), "ag_01");
  assert.match(row, /class="chip chip-count"[^>]*>plan al_3</, `the row's mark: ${row}`);
  assert.match(row, /title="The plan this chat handed it when it started: &quot;Export settings&quot; \(al_3\)\."/, "the title names the plan");
  assert.ok(row.indexOf(">plan al_3<") < row.indexOf('<span class="chip">'), `before the status chip: ${row}`);
});

test("a worker given no plan shows no mark on its row, and its other chip is still there", () => {
  const markup = draw([worker("ag_01", { plan: { id: "al_3", title: "Export settings" } }), worker("ag_02")]);
  assert.doesNotMatch(rowOf(markup, "ag_02"), /plan al_/, "nothing to name");
  assert.match(rowOf(markup, "ag_01"), /plan al_3/, "and the one that has one keeps it");
});

test("the view head's team chip tooltip is the team's objective, cut to 300 characters like the team heading's", () => {
  const long = "word ".repeat(200);
  const w = worker("ag_01", { teamId: "team_01" });
  const team = {
    id: "team_01", name: "Crew", objective: long, createdAt: 0, parentPath: "/sessions/one.jsonl", live: true, working: 0,
    members: [{ workerId: "ag_01", role: "dev", orchestrator: false, backend: "pi", ownedPaths: [], addedAt: 0, worker: w }],
  };
  const markup = renderToString(() =>
    solid.createComponent(SubagentPane as never, {
      path: "/sessions/one.jsonl",
      chatWorkers: [w],
      insight: { data: { teams: [team], workers: [w] }, error: null, pending: false },
      selected: "ag_01",
      onSelect: () => {},
      view: "detail",
      onView: () => {},
    } as never),
  )
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[^>]*-->/g, "");
  const title = /title="(word (?:word )*…|word[^"]*)"/.exec(markup)?.[1];
  assert.ok(title, `an objective tooltip is drawn: ${markup.slice(0, 500)}`);
  assert.ok(title!.length <= 301, `cut to about 300 characters, got ${title!.length}`);
  assert.ok(title!.endsWith("…"), "with an ellipsis");
  assert.ok([...markup.matchAll(/title="([^"]*)"/g)].every((m) => !m[1]!.includes(long)), "the whole long objective is not a tooltip");
  assert.match(markup, /Team · Crew/);
});
