// Run: pnpm test -- src/lib/label-show-row.test.ts
// The labels an extension shows on sessions, as drawn (§app.extensions/shown-labels): with nothing to show a session
// row is exactly session-row.snapshot.json's; with values, one muted line after the facts, the values only, each a
// text node of its own (markup in a value is text), never a link or a button, the names and whose they are on hover
// and in the row's words; a linked computer's row the same. The head's line gives each value its name. The extension
// page's switch and the review's line are in the words below. Drawn as src/lib/list-place-row.test.ts draws a row.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const solid = await import("solid-js");
const { renderToString } = await import("solid-js/web");
const { SessionRow } = await importSsr(new URL("../components/Sidebar.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const { SessionBoardRow } = await importSsr(new URL("../components/SessionBoardRow.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const { createSessionListState } = await importSsr(new URL("../components/SessionList.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const { HeadLabels, RowLabels, sameLabelItems } = await importSsr(new URL("../components/ShownLabels.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const mesh = await import("./mesh");
const { LabelShowContext, NO_LABEL_SHOW } = await import("./label-show-page");
const { PLACE_WORDS } = await import("./extensions-settings");
const { whereLine } = await import("./agents-board");
type SessionSummary = import("../../shared/protocol").SessionSummary;
type LabelItem = import("./label-show").LabelItem;
type LabelShow = import("./label-show-page").LabelShow;

const SNAPSHOT = JSON.parse(readFileSync(new URL("./session-row.snapshot.json", import.meta.url), "utf8")) as Record<string, string>;
const NOW = Date.parse("2026-02-01T02:00:00.000Z");
const session = (over: Partial<SessionSummary> = {}): SessionSummary =>
  ({
    id: "s-1",
    path: "/state/sessions/a.jsonl",
    cwd: "/work/a",
    title: "Fix the build",
    createdAt: "2026-02-01T00:00:00.000Z",
    lastActiveAt: "2026-02-01T00:00:00.000Z",
    model: "anthropic/claude-opus-5",
    ...over,
  }) as SessionSummary;
mesh.noteHost("/peer/sessions/labelled.jsonl", "peer-1");

const item = (key: string, name: string, value: string, extension = "boxes", extensionTitle = "Boxes"): LabelItem => ({ extension, extensionTitle, key, name, value });
const PROJECT = item("project", "Project", "web-shop");
const BRANCH = item("branch", "Branch", "fix-rounding");
/** A page's shown labels that answer these items for every row and head. */
const showing = (items: LabelItem[]): LabelShow => ({ ...NO_LABEL_SHOW, rowItems: () => items, headItems: () => items });

const clean = (html: string) => html.replace(/ data-hk="[^"]*"/g, "").replace(/<!--[^>]*-->/g, "");
const drawRow = (s: SessionSummary, show?: LabelShow): string =>
  clean(
    renderToString(() => {
      const row = () => solid.createComponent(SessionRow as never, { session: s, selected: null, now: NOW, targets: [] } as never);
      return (
        show
          ? solid.createComponent(LabelShowContext.Provider, {
              value: show,
              get children() {
                return row() as never;
              },
            })
          : row()
      ) as never;
    }),
  );
const draw = (C: unknown, props: Record<string, unknown>) => clean(renderToString(() => solid.createComponent(C as never, props as never) as never));

const ROW_LINE =
  '<div class="list-line shown-labels shown-labels-row" title="Project web-shop · Branch fix-rounding · From Boxes"><span class="shown-labels-values" aria-hidden="true">' +
  '<span class="shown-labels-value" style="flex-shrink:1">web-shop</span><span class="shown-labels-sep">·</span><span class="shown-labels-value" style="flex-shrink:64">fix-rounding</span></span>' +
  '<span class="visually-hidden">, Project web-shop · Branch fix-rounding · From Boxes. </span></div>';

test("nothing to show: the row is exactly the snapshot's, with or without the page's shown labels", () => {
  assert.equal(drawRow(session()), SNAPSHOT.plain);
  assert.equal(drawRow(session(), NO_LABEL_SHOW), SNAPSHOT.plain);
  assert.equal(drawRow(session(), showing([])), SNAPSHOT.plain, "shown labels this row doesn't carry");
  assert.equal(drawRow(session({ outlineGist: "Fixing the CI build", outlineTopics: 3 }), showing([])), SNAPSHOT["summary, nothing else"]);
});

test("values: one line after the facts, the values only, and nothing else on the row moves", () => {
  const row = drawRow(session(), showing([PROJECT, BRANCH]));
  assert.equal(row.split(ROW_LINE).length, 2, row);
  // Last in the row's text column, right after the facts line closes.
  assert.ok(row.includes(`</p></div>${ROW_LINE}</div>`), row);
  assert.equal(row.replace(ROW_LINE, ""), SNAPSHOT.plain);
  const summed = drawRow(session({ outlineGist: "Fixing the CI build", outlineTopics: 3 }), showing([PROJECT, BRANCH]));
  assert.equal(summed.replace(ROW_LINE, ""), SNAPSHOT["summary, nothing else"]);
  // An archived session keeps its labels, and its row shows them.
  assert.equal(drawRow(session({ archived: true }), showing([PROJECT, BRANCH])).split(ROW_LINE).length, 2);
});

test("a linked computer's row shows its values the same way", () => {
  const peer = drawRow(session({ id: "s-p", path: "/peer/sessions/labelled.jsonl" }), showing([PROJECT]));
  assert.match(peer, /<div class="list-line shown-labels shown-labels-row" title="Project web-shop · From Boxes">/);
  assert.ok(peer.indexOf("session-host") < peer.indexOf("shown-labels"), "under the facts with its host");
});

test("a value is text: markup in it is drawn as characters, and the line holds no control", () => {
  const sly = item("project", "Project", '<img src=x onerror="alert(1)">');
  for (const html of [draw(RowLabels, { items: [sly] }), draw(HeadLabels, { items: [sly] })]) {
    // In a quoted attribute `<` is a character (its quote is escaped); outside one it is drawn as `&lt;`.
    assert.doesNotMatch(html.replace(/="[^"]*"/g, '=""'), /<img/, html);
    assert.match(html, /title="Project <img src=x onerror=&quot;alert\(1\)&quot;> /);
    assert.match(html, /<span class="shown-labels-value"[^>]*>&lt;img src=x onerror=/);
    assert.doesNotMatch(html, /<a[\s>]|<button|href=|onclick|tabindex/i);
  }
});

test("the head names each value; the hover and the hidden words say whose they are, once per extension", () => {
  const other = item("owner", "Owner", "kim", "people", "People");
  const head = draw(HeadLabels, { items: [PROJECT, BRANCH, other] });
  const title = "Project web-shop · Branch fix-rounding · From Boxes · Owner kim · From People";
  assert.ok(head.startsWith(`<p class="shown-labels shown-labels-head" title="${title}">`), head);
  assert.match(head, /<span class="shown-labels-item" style="flex-shrink:1"><span class="shown-labels-name">Project<\/span> <span class="shown-labels-value">web-shop<\/span><\/span><span class="shown-labels-sep">·<\/span><span class="shown-labels-item" style="flex-shrink:64">/);
  assert.ok(head.endsWith(`<span class="visually-hidden">${title}</span></p>`), head);
  assert.equal(draw(HeadLabels, { items: [] }), "");
  assert.equal(draw(RowLabels, { items: [] }), "");
});

test("the row's hover gives way to the details card, as its other tooltips do", () => {
  const html = draw(RowLabels, { items: [PROJECT], tip: () => undefined });
  assert.match(html, /^<div class="list-line shown-labels shown-labels-row">/);
  assert.match(html, /<span class="visually-hidden">, Project web-shop · From Boxes\. <\/span>/, "the row's words keep them");
});

test("a poll that changes nothing is the same items", () => {
  assert.ok(sameLabelItems([PROJECT, BRANCH], [{ ...PROJECT }, { ...BRANCH }]));
  assert.ok(!sameLabelItems([PROJECT], [{ ...PROJECT, value: "web-shop-2" }]));
  assert.ok(!sameLabelItems([PROJECT], [PROJECT, BRANCH]));
});

test("the review says it shows its labels on sessions", () => {
  assert.equal(PLACE_WORDS.labels, "Shows its labels on sessions");
});

test("the extension page's switch reads Hide Labels on Sessions, Show Labels on Sessions while hidden", () => {
  const view = readFileSync(new URL("../components/ExtensionView.tsx", import.meta.url), "utf8");
  assert.match(view, /<Show when=\{offersPlace\(props\.info\?\.offers, "labels"\)\}>\s*<button type="button" class="button button-sm button-ghost" onClick=\{\(\) => labelShowPolicy\.setOff\(props\.id, !labelShowOff\(props\.id\)\)\}>\s*\{labelShowOff\(props\.id\) \? "Show Labels on Sessions" : "Hide Labels on Sessions"\}/);
});

// ---- another list of session rows: the Agents board's (and a project's Sessions tab, the same row) ----------------

type BranchState = import("./project-sessions").BranchState;
const boardRow = (s: SessionSummary, branches: BranchState[]) => ({ session: s, agent: null, state: "idle", reason: null, word: "Idle", live: false, working: 0, total: 0, teams: [], lastActive: NOW, branches });
const drawBoard = (s: SessionSummary, show?: LabelShow, branches: BranchState[] = []): string =>
  clean(
    renderToString(() => {
      const ctx = {
        now: NOW,
        list: createSessionListState(),
        renaming: () => false,
        setRenaming() {},
        spendOf: () => null,
        rateOf: () => undefined,
        tokensReported: true,
        detailsPath: null,
        onOpenDetails() {},
        onOpenAgents() {},
        onOpenSubagents() {},
        onRefresh() {},
        onArchiveChanged() {},
      };
      const row = () => solid.createComponent(SessionBoardRow as never, { row: boardRow(s, branches), ctx, group: "idle", whereLine: (labels: boolean) => whereLine(s, (x) => x.cwd, labels) } as never);
      return (show ? solid.createComponent(LabelShowContext.Provider, { value: show, get children() { return row() as never; } }) : row()) as never;
    }),
  );

test("the Agents board's row: the same line under its where line, the labels in the title's hover; none, the row as before", () => {
  const plain = drawBoard(session());
  assert.equal(drawBoard(session(), showing([])), plain, "nothing to show: the board row is unchanged");
  const labelled = drawBoard(session(), showing([PROJECT, BRANCH]));
  assert.equal(labelled.split(ROW_LINE).length, 2, labelled);
  assert.ok(labelled.indexOf("board-where") < labelled.indexOf("shown-labels-row"), "under where it belongs");
  assert.match(labelled, /class="psess-title psess-link"[^>]*title="Fix the build\nProject web-shop · Branch fix-rounding · From Boxes"/);
  const peer = drawBoard(session({ id: "s-p", path: "/peer/sessions/labelled.jsonl" }), showing([PROJECT]));
  assert.match(peer, /<div class="list-line shown-labels shown-labels-row" title="Project web-shop · From Boxes">/, "another host's row too");
});

test("a board row says \"No project\" and \"No branch\" exactly when it shows no labels line and has no project or branch", () => {
  const SOVA = { projectId: "p", projectName: "Sova", kind: "folder" as const };
  const BR: BranchState = { branch: "feat/hero", stage: "other", word: "In progress", tone: "muted" };
  for (const labels of [[], [PROJECT, BRANCH]])
    for (const project of [undefined, SOVA])
      for (const branches of [[], [BR]]) {
        const html = drawBoard(session({ cwd: "/work/web-shop", ...(project ? { project } : {}) }), showing(labels), branches);
        const what = JSON.stringify({ labels: labels.length, project: !!project, branches: branches.length });
        const where = html.match(/class="[^"]*board-where[^"]*"[^>]*>([^<]*)</)?.[1];
        assert.equal(where, project ? "Sova" : labels.length ? "/work/web-shop" : "No project · /work/web-shop", `the where line keeps its folder: ${what}`);
        assert.equal(html.includes("No branch"), !labels.length && !branches.length, `No branch: ${what}`);
        assert.equal(html.includes("shown-labels-row"), labels.length > 0, what);
      }
});

// ---- the rule: one component draws each line, and only through it are the values drawn --------------------------

const root = join(import.meta.dirname, "..");
const walk = (dir: string): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(join(dir, d.name)) : /\.tsx?$/.test(d.name) && !d.name.includes(".test.") ? [join(dir, d.name)] : [],
  );
const sources = walk(".").map((f) => ({ f, src: readFileSync(join(root, f), "utf8") }));
const using = (re: RegExp) => sources.filter((x) => re.test(x.src)).map((x) => x.f).sort();

test("one component draws each line: RowLabels on the rows, HeadLabels in the head, and no one else draws a value", () => {
  assert.deepEqual(using(/class="[^"]*shown-labels-row/), ["components/ShownLabels.tsx"]);
  assert.deepEqual(using(/class="[^"]*shown-labels-head/), ["components/ShownLabels.tsx"]);
  assert.deepEqual(using(/<HeadLabels[\s>]/), ["components/SessionView.tsx"]);
  assert.equal(sources.find((x) => x.f === "components/SessionView.tsx")!.src.match(/<HeadLabels[\s>]/g)?.length, 1, "the full head only");
  // Rows: the sessions pane's and the board's (the board's row is also a project's Sessions tab row), each once.
  for (const f of using(/<RowLabels[\s>]/)) assert.equal(sources.find((x) => x.f === f)!.src.match(/<RowLabels[\s>]/g)?.length, 1, f);
  assert.ok(using(/<RowLabels[\s>]/).includes("components/Sidebar.tsx") && using(/<RowLabels[\s>]/).includes("components/SessionBoardRow.tsx"));
  // Values are text: the component sets no HTML.
  assert.doesNotMatch(sources.find((x) => x.f === "components/ShownLabels.tsx")!.src, /innerHTML|outerHTML|insertAdjacentHTML|<a[\s>]|<button[\s>]|onClick/);
});
