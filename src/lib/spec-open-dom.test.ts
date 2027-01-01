// The label of an open difference on a project's Spec page, drawn with Solid's SSR build: in the list and opened, on a
// promise and on a heading.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SpecPromise, SpecView } from "../../shared/spec-view";
import { indexView, OPEN_WHERE, openLine } from "./spec-tab";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const solid = await import("solid-js");
const { renderToString } = await import("solid-js/web");
const load = (file: string) => importSsr(new URL(`../components/${file}`, import.meta.url), (s: string) => import.meta.resolve(s));
const { PromiseRows } = await load("ProjectSpecTab.tsx");
const { ProjectSpecPromise } = await load("ProjectSpecPromise.tsx");

// Its words carry the sentence chats once wrote: only the record counts.
const OLD = "It was agreed that the total shows first; this is not settled yet.";
const promise = (id: string, over: Partial<SpecPromise> = {}): SpecPromise => ({ id, title: `Title of ${id}`, kind: "behavior", file: "claims/shop.md", text: `## ${id}\n\nBuilt.`, labels: {}, check: { mark: "unchecked", binding: "no-check" }, codeMoved: "no-check", decisionIds: [], testState: "none-linked", ...over });
const view = {
  state: "ok", promises: [promise("§shop/total", { open: 2, agreed: { by: "author", at: "2026-12-01T10:00:00Z", older: true } }), promise("§shop/tax", { text: `## §shop/tax\n\n${OLD}` })],
  headings: [{ id: "§shop", title: "The shop", text: "# §shop — The shop\n\nWhat the shop does.", open: 1 }],
  snapshot: [], events: [], decisions: [], tests: [], checks: { read: "ok", problems: [] }, activity: { read: "ok", rows: [], mappingGaps: [], unread: [] }, unlinked: { read: "ok", decisions: [] },
  interval: { since: "2026-12-01", until: "2026-12-31", bounds: "[)" }, revisionRead: null,
} as unknown as SpecView;
const index = indexView(view);
const draw = (component: unknown, props: object) => (renderToString(() => solid.createComponent(component as never, props as never) as never) as string)
  .replace(/<!--[^>]*-->/g, "").replace(/<\/(p|div|td|th|tr|h3|a|span|dd|dt)>/g, "\n").replace(/<[^>]+>/g, "").replace(/&#39;/g, "'").split("\n").map(l => l.replace(/\s+/g, " ").trim()).filter(Boolean);
const rows = (typed: string) => draw(PromiseRows, { projectId: "p", rows: view.promises, headings: index.findHeadings(typed), index, checksRead: true, typed, onTyped() {}, drawn: 25, onMore() {} });
const opened = (id: string) => draw(ProjectSpecPromise, { projectId: "p", id, view, index, backHref: "#" });

test("a record that lists open differences says so in the list, on a heading too; one that only has the old sentence doesn't", () => {
  assert.deepEqual([openLine(undefined), openLine(0), openLine(1)], [undefined, undefined, "Differs from what was agreed · 1 open"]);
  const text = rows("");
  assert.deepEqual(text.filter(l => l.startsWith("Differs")), ["Differs from what was agreed · 1 open", "Differs from what was agreed · 2 open"]);
  assert.ok(text.indexOf("The shop") < text.indexOf("Title of §shop/total") && text.includes("A heading, not a promise. No promise covers what differs."), text.join("\n"));
  assert.deepEqual([rows("shop does").includes("The shop"), rows("tax").includes("The shop")], [true, false], "Find looks in a heading's words too");
});

test("opened, the promise or the heading says it, where to look, and never what differs", () => {
  const promised = opened("§shop/total"), heading = opened("§shop"), plain = opened("§shop/tax");
  assert.ok(promised.includes("Differs from what was agreed · 2 open") && promised.includes(OPEN_WHERE) && promised.some(l => l.endsWith(", older than the text")), promised.join("\n"));
  assert.ok(heading.includes("Differs from what was agreed · 1 open") && heading.includes(OPEN_WHERE), heading.join("\n"));
  assert.ok(!heading.some(l => /Labels|Decisions|No test|isn't in the spec/.test(l)), "nothing a promise has");
  assert.ok(!plain.some(l => l.startsWith("Differs")) && !plain.includes(OPEN_WHERE));
});
