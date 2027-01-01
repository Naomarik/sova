// Run: pnpm test -- src/lib/spec-metrics-dom.test.ts
// The Spec tab's measures, drawn: the real section (components/ProjectSpecMetrics.tsx) rendered with Solid's SSR build
// (src/lib/align-card-ssr.mjs) against a view as the server answers it, and read back from its markup. What is asserted
// is what a reader must be able to see: each measure's label, definition and what it is out of; unknown as a bucket of
// its own; a bucket listing exactly the rows it counted; each session's figures apart; rule updates reading as pending
// or not read, never as a figure, until its own read answers; and "2 of 4", never a percentage.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { SpecActivity, SpecActivityActor, SpecActivityRow } from "../../shared/spec-activity";
import type { SpecAdoption, SpecMetric, SpecMetricBucket, SpecView } from "../../shared/spec-view";

// The year the period is of: a date of another year prints it.
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-14T12:00:00.000Z") });

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const solid = await import("solid-js");
const { renderToString } = await import("solid-js/web");
const { ProjectSpecMetrics, createSpecMetricsState } = await importSsr(new URL("../components/ProjectSpecMetrics.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const { indexView, completeMetric } = await import("./spec-tab");
// The server's own builder of the measures: what the route answers with, from the activity its provider read.
const { activityMetrics } = await import("../../server/projects/spec-metrics");

const interval = { since: "2026-11-15", until: "2026-12-15", bounds: "[)" as const };
const chat: SpecActivityActor = { key: "a1", kind: "parent", label: "Chat" };
const worker: SpecActivityActor = { key: "a2", kind: "worker", label: "Worker 1", parent: "a1" };
const edit = (id: string, actor: SpecActivityActor, classification: SpecActivityRow["classification"]): SpecActivityRow => ({
  id,
  promise: "area/one",
  promiseTitle: "The first promise",
  actor,
  edit: { at: "2026-12-04T08:00:00Z", path: "src/a.ts", tool: "edit" },
  classification,
  preExisting: true,
});
const rows = [edit("r1", chat, "before"), edit("r2", chat, "after"), edit("r3", chat, "unknown"), edit("r4", chat, "before"), edit("r5", worker, "before"), edit("r6", worker, "unknown")];
const session = (id: string, actor: SpecActivityActor, mode?: SpecAdoption["mode"]): SpecAdoption => ({ id, actor, firstTurnAt: "2026-12-04T08:00:00Z", ...(mode && { mode }) });
const sessions = [session("s1", chat, { spec: true, rest: "align on" }), session("s2", { key: "a3", kind: "parent", label: "Chat" }, { spec: false, rest: "" }), session("s3", worker), session("s4", { key: "a4", kind: "parent", label: "Chat" })];
const bucket = (id: string, label: string, ids: string[], unknown = false): SpecMetricBucket => ({ id, label, rows: ids, ...(unknown && { unknown: true as const }) });

const adoption: SpecMetric = {
  id: "spec-adoption", label: "Spec adoption", definition: "Sessions whose first user turn is in the period, by the mode in force at that turn.", denominatorLabel: "sessions", of: "sessions", read: "ok", denominator: 4,
  buckets: [bucket("on", "Spec on", ["s1"]), bucket("off", "Spec off", ["s2"]), bucket("unknown", "Unknown mode", ["s3", "s4"], true)],
  groups: [], sessions, landings: [], pending: [],
};
const use: SpecMetric = {
  id: "rule-use", label: "Rule use", definition: "Each session and pre-existing promise with a first mapped edit, by what was delivered there.", denominatorLabel: "session and promise pairs", of: "activity", read: "ok", denominator: 6,
  buckets: [],
  groups: [
    { actor: chat, denominator: 4, timely: ["r1", "r4"], buckets: [bucket("before", "Full before", ["r1", "r4"]), bucket("late", "Late", ["r2"]), bucket("unknown", "Unknown", ["r3"], true)] },
    { actor: worker, denominator: 2, timely: ["r5"], buckets: [bucket("before", "Full before", ["r5"]), bucket("late", "Late", []), bucket("unknown", "Unknown", ["r6"], true)] },
  ],
  sessions: [], landings: [], pending: [],
};
const handoffs: SpecMetric = {
  id: "worker-handoffs", label: "Worker handoffs", definition: "Each worker session and promise it mapped, by whether the handoff attached the rule.", denominatorLabel: "worker and promise rows", of: "activity", read: "ok", denominator: 2,
  buckets: [],
  groups: [{ actor: worker, denominator: 2, timely: ["r5"], buckets: [bucket("attached", "Attached by the handoff", ["r5"]), bucket("independent", "Delivered independently", []), bucket("unknown", "Unknown", ["r6"], true)] }],
  sessions: [], landings: [], pending: [],
};
const updates: SpecMetric = {
  id: "rule-updates", label: "Rule updates", definition: "Landed changes that touched a promise's mapped code, by whether the landing updated its wording.", denominatorLabel: "landed changes", of: "landings", read: "ok", denominator: 3,
  buckets: [bucket("updated", "Updated the wording", ["l1"]), bucket("neutral", "Neutral", ["l2"]), bucket("unknown", "Unknown", ["l3"], true)],
  groups: [], sessions: [],
  landings: [
    { id: "l1", day: "2026-12-01", revision: "0123456789abcdef0123", state: "updated", promise: "area/one", promiseTitle: "The first promise" },
    { id: "l2", day: "2026-12-02", revision: "fedcba9876543210fedc", state: "neutral", promise: "area/one", promiseTitle: "The first promise" },
    { id: "l3", day: "2026-12-03", state: "unknown", promise: null, promiseTitle: "", why: "Its history is missing." },
  ],
  pending: [{ id: "p1", promise: "area/two", promiseTitle: "The second promise" }],
};

const view = {
  state: "ok", revisionRead: "0123456789abcdef0123", interval, snapshot: [], events: [], metrics: [adoption, use, handoffs],
  promises: [], decisions: [], tests: [], checks: { read: "ok", problems: [] },
  activity: { read: "ok", interval, rows, mappingGaps: [], unread: [], actors: [] },
  unlinked: { read: "ok", decisions: [], hasOutsidePeriod: false },
  missing: [], measured: true,
} as unknown as SpecView;

type Updates = { metric?: SpecMetric; error?: string; unserved?: boolean; view?: SpecView };
/** The section's markup, hydration markers left out, with `updates` as its own read stands and `opened` rows on show. */
function draw(u: Updates, opened: Record<string, string> = {}): string {
  const html: string = renderToString(() =>
    solid.createComponent(ProjectSpecMetrics, { projectId: "p", view: u.view ?? view, index: indexView(u.view ?? view), updates: { metric: () => u.metric, error: () => u.error ?? null, unserved: () => !!u.unserved, retry: () => {} }, state: createSpecMetricsState(), expanded: true, onToggle: () => {}, opened }),
  );
  return html.replace(/<!--[\s\S]*?-->/g, "").replace(/ data-hk="[^"]*"/g, "");
}
/** One measure's part of the markup: from its own item to the next measure's. */
function measure(html: string, id: SpecMetric["id"]): string {
  const parts = html.split(/(?=<li[^>]*class="spec-item"[^>]*data-measure=")/);
  const part = parts.find((p) => new RegExp(`^<li[^>]*data-measure="${id}"`).test(p));
  assert.ok(part, `${id} is drawn`);
  return part;
}
const text = (html: string): string => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
/** Each bucket button of a part: its id, the row ids it names, its printed figure, and whether it is drawn as unknown. */
function buckets(part: string): { id: string; rows: string[]; figure: string; unknown: boolean }[] {
  return [...part.matchAll(/<button[^>]*data-bucket="([^"]*)"([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({
    id: m[1]!,
    rows: (/data-rows="([^"]*)"/.exec(m[2]!)?.[1] ?? "").split(" ").filter(Boolean),
    figure: text(/class="spec-count-figure"[^>]*>([\s\S]*?)<\/span>/.exec(m[3]!)?.[1] ?? ""),
    unknown: /data-unknown/.test(m[2]!),
  }));
}
const shownRows = (part: string): string[] => [...(part.split("data-shown")[1] ?? "").matchAll(/data-row="([^"]*)"/g)].map((m) => m[1]!);
const groupRow = (part: string, key: string): string => text(new RegExp(`<tr[^>]*data-group="${key}"[^>]*>([\\s\\S]*?)</tr>`).exec(part)?.[1] ?? "");

test("four measures in the page's order, each with its label, its definition and what it is out of", () => {
  const html = draw({ metric: updates });
  const order = [...html.matchAll(/data-measure="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(order, ["spec-adoption", "rule-use", "rule-updates", "worker-handoffs"]);
  for (const m of [adoption, use, updates, handoffs]) {
    const part = text(measure(html, m.id));
    assert.ok(part.includes(m.label), `${m.id}: label`);
    assert.ok(part.includes(m.definition), `${m.id}: definition`);
    assert.ok(m.read === "ok" && part.includes(`Out of ${m.denominator} ${m.denominatorLabel}`), `${m.id}: what it is out of`);
  }
});

test("unknown is a bucket of its own: printed as its own count, flagged, and in no other bucket's figure", () => {
  const found = buckets(measure(draw({ metric: updates }), "spec-adoption"));
  assert.deepEqual(found.map((b) => [b.id, b.figure, b.unknown]), [["on", "1", false], ["off", "1", false], ["unknown", "2", true]]);
  // No bucket's rows hold another's: the unknown sessions are counted once, there.
  const all = found.flatMap((b) => b.rows);
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual(found[2]!.rows, ["s3", "s4"]);
});

test("a bucket lists exactly the rows it counted, from its own measure's list", () => {
  for (const [id, key, want] of [
    ["spec-adoption", "b:unknown", ["s3", "s4"]],
    ["spec-adoption", "b:on", ["s1"]],
    ["rule-updates", "b:neutral", ["l2"]],
  ] as const) {
    const part = measure(draw({ metric: updates }, { [id]: key }), id);
    assert.deepEqual(shownRows(part), want, `${id} ${key}`);
    assert.deepEqual(shownRows(part), buckets(part).find((b) => `b:${b.id}` === key)!.rows, `${id} ${key}: the button's own rows`);
  }
  // Nothing is listed until a bucket is opened.
  assert.deepEqual(shownRows(measure(draw({ metric: updates }), "spec-adoption")), []);
});

test("each session's figures stay apart: the chat and each worker are their own rows, with their own buckets and their own rows", () => {
  const html = draw({ metric: updates });
  const part = measure(html, "rule-use");
  assert.deepEqual([...part.matchAll(/data-group="([^"]*)"/g)].map((m) => m[1]), ["a1", "a2"]);
  assert.match(groupRow(part, "a1"), /Chat a1/);
  assert.match(groupRow(part, "a1"), /Full before 2 · Late 1 · Unknown 1/);
  assert.match(groupRow(part, "a2"), /Worker 1 a2/);
  assert.match(groupRow(part, "a2"), /A worker of Chat a1\./);
  // An empty bucket and an unknown one are both named for the worker; nothing of the chat's is in its line.
  assert.match(groupRow(part, "a2"), /Full before 1 · Late 0 · Unknown 1/);
  // No row or line adds the two sessions together: 6 appears only as what the measure is out of.
  assert.doesNotMatch(text(part).replace("Out of 6 session and promise pairs", ""), /\b6\b/);
  // A session opens only its own rows.
  assert.deepEqual(shownRows(measure(draw({ metric: updates }, { "rule-use": "g:a2" }), "rule-use")), ["r5", "r6"]);
  assert.deepEqual(shownRows(measure(draw({ metric: updates }, { "rule-use": "g:a1" }), "rule-use")), ["r1", "r4", "r2", "r3"]);
  assert.deepEqual([...measure(html, "worker-handoffs").matchAll(/data-group="([^"]*)"/g)].map((m) => m[1]), ["a2"]);
});

test("a session in no bucket lists its timely rows, said as that, and one that names none offers no list", () => {
  // The chat under worker handoffs: counted for timely delivery only, so the measure names only its timely rows for it.
  const withChat = { ...handoffs, groups: [{ actor: chat, denominator: 4, timely: ["r1", "r4"], buckets: [] }, ...(handoffs.read === "ok" ? handoffs.groups : [])] } as SpecMetric;
  const own = { ...view, metrics: [adoption, use, withChat] } as unknown as SpecView;
  const closed = measure(draw({ metric: updates, view: own }), "worker-handoffs");
  assert.match(groupRow(closed, "a1"), /In no bucket: counted for timely delivery only\./);
  assert.match(groupRow(closed, "a1"), /2 of 4 timely/);
  assert.match(groupRow(closed, "a1"), /Show Timely Rows/);
  assert.match(groupRow(closed, "a2"), /Show Rows/);
  const opened = measure(draw({ metric: updates, view: own }, { "worker-handoffs": "g:a1" }), "worker-handoffs");
  assert.deepEqual(shownRows(opened), ["r1", "r4"]);
  assert.match(text(opened.split("data-shown")[1]!), /Chat a1, timely: 2 rows\. These are its timely rows\. This measure names no others for it\./);
  // A worker's rows are its buckets' as before, with no such sentence.
  const worker2 = measure(draw({ metric: updates, view: own }, { "worker-handoffs": "g:a2" }), "worker-handoffs");
  assert.deepEqual(shownRows(worker2), ["r5", "r6"]);
  assert.doesNotMatch(text(worker2), /These are its timely rows/);
  // No timely row and no bucket: nothing to open, said in words, never a button that lists nothing.
  const none = { ...handoffs, groups: [{ actor: chat, denominator: 4, timely: [], buckets: [] }] } as SpecMetric;
  const bare = groupRow(measure(draw({ metric: updates, view: { ...view, metrics: [adoption, use, none] } as unknown as SpecView }), "worker-handoffs"), "a1");
  assert.match(bare, /0 of 4 timely/);
  assert.match(bare, /None listed/);
  assert.doesNotMatch(bare, /Show/);
});

test("timely is two figures the read sent, per session: \"2 of 4\", never a percentage", () => {
  const html = draw({ metric: updates });
  const part = measure(html, "rule-use");
  assert.match(groupRow(part, "a1"), /2 of 4 timely/);
  assert.match(groupRow(part, "a2"), /1 of 2 timely/);
  assert.doesNotMatch(text(html), /%|percent/i);
});

test("rule updates, until its own read answers: pending, failed or not read in words, never a figure or a bucket", () => {
  const html = draw({});
  const pending = measure(html, "rule-updates");
  assert.match(pending, /aria-busy="true"/);
  assert.deepEqual(buckets(pending), []);
  assert.equal(text(pending), "Rule updates");
  // The other three are drawn meanwhile, and the slot keeps its place between rule use and worker handoffs.
  assert.deepEqual([...html.matchAll(/data-measure="([^"]*)"/g)].map((m) => m[1]), ["spec-adoption", "rule-use", "rule-updates", "worker-handoffs"]);
  assert.ok(text(measure(html, "spec-adoption")).includes("Out of 4 sessions"));

  const failed = text(measure(draw({ error: "The server isn't reachable." }), "rule-updates"));
  assert.match(failed, /Couldn't read rule updates\. The server isn't reachable\./);
  assert.match(failed, /Read Again/);

  const unread: SpecMetric = { id: "rule-updates", label: "Rule updates", definition: updates.definition, denominatorLabel: "landed changes", of: "landings", read: "not-read", why: "Landed history is read on the host that holds the project.", pending: [{ id: "p1", promise: "area/two", promiseTitle: "The second promise" }] };
  const part = measure(draw({ metric: unread }), "rule-updates");
  assert.match(text(part), /Not read\. Landed history is read on the host that holds the project\./);
  assert.deepEqual(buckets(part), []);
  assert.doesNotMatch(text(part), /Out of/);
  // A draft's pending wording still shows, apart, when the history wasn't read.
  assert.match(part, /data-pending/);
});

test("a host on older code: rule updates it doesn't serve, and measures it doesn't report, are said in words with nothing pending and no figure", () => {
  // The read for rule updates answered "no such route": not pending, not a failure to retry, and the other three still draw.
  const unserved = draw({ unserved: true });
  const slot = measure(unserved, "rule-updates");
  assert.equal(text(slot), "Rule updates This host doesn't report rule updates.");
  assert.doesNotMatch(slot, /aria-busy/);
  assert.doesNotMatch(text(slot), /\d|Read Again/);
  assert.ok(text(measure(unserved, "spec-adoption")).includes("Out of 4 sessions"));

  // The answer carries no measures at all: one sentence, no measure drawn, nothing left loading.
  const none = draw({ view: { ...view, metrics: [], measured: false } as unknown as SpecView });
  assert.match(text(none), /This host doesn't report these measures\./);
  assert.doesNotMatch(none, /data-measure|aria-busy|data-bucket/);
  assert.doesNotMatch(text(none).replace(/Nov 15 to Dec 14/, ""), /\d/);
});

test("a draft's pending wording is listed apart and is in no bucket", () => {
  const part = measure(draw({ metric: updates }), "rule-updates");
  const [before, after] = part.split("data-pending");
  assert.ok(after !== undefined && /The second promise/.test(after), "the pending promise is listed");
  assert.ok(!buckets(before!).some((b) => b.rows.includes("p1")));
  assert.equal(buckets(before!).reduce((n, b) => n + b.rows.length, 0), 3);
  assert.match(text(part), /counted in no bucket/);
});

// ---- server to screen: the measures the route builds, drawn ---------------------------------------
// Not a hand-written measure: the activity as the provider answers it goes through the server's own
// `activityMetrics`, and what it returns is what is drawn and read back.

const worker2: SpecActivityActor = { key: "a3", kind: "worker", label: "Worker 2", parent: "a1" };
const lost: SpecActivityActor = { key: "a5", kind: "parent", label: "Chat" };
const unconfirmed: SpecActivityActor = { key: "a6", kind: "parent", label: "Chat" };
const undated: SpecActivityActor = { key: "a7", kind: "parent", label: "Chat" };
const on = (id: string, actor: SpecActivityActor, promiseId: string, classification: SpecActivityRow["classification"], over: Partial<SpecActivityRow> = {}): SpecActivityRow => ({ ...edit(id, actor, classification), promise: promiseId, promiseTitle: `Title of ${promiseId}`, ...over });
const read: SpecActivity = {
  read: "ok",
  interval,
  adoption: [session("ad1", chat, { spec: true, rest: "align on" }), session("ad2", worker, { spec: false, rest: "" }), session("ad3", worker2)],
  rows: [
    on("r1", chat, "area/one", "before"),
    on("r2", chat, "area/two", "after"),
    // Whether the promise existed at the edit is unknown: unknown, never a delivery bucket and never timely.
    on("r3", chat, "area/three", "before", { preExisting: null }),
    on("r4", worker, "area/one", "before", { handoff: "attached" }),
    on("r5", worker, "area/two", "partial", { handoff: "independent" }),
    // A worker's row with no handoff evidence: unknown for the handoff, title only for the delivery.
    on("r6", worker, "area/three", "title-only"),
    on("r7", worker2, "area/one", "incomplete-record", { handoff: "unknown" }),
    // The promise was added after this edit: in neither measure.
    on("r8", chat, "area/four", "before", { preExisting: false }),
  ],
  mappingGaps: [],
  actors: [],
  unread: [
    { actor: lost, why: "session-unreadable" },
    { actor: unconfirmed, why: "edit-unconfirmed" },
  ],
  unknownFirstTurn: [undated],
};
/** The view as the page holds it: the server's measures sent as JSON and made whole at the page's own boundary. */
const served = (activity: SpecActivity): SpecView => ({ ...view, metrics: (JSON.parse(JSON.stringify(activityMetrics(activity))) as unknown[]).map(completeMetric), activity }) as unknown as SpecView;
const servedMetric = (v: SpecView, id: SpecMetric["id"]) => {
  const m = v.metrics.find((x) => x.id === id);
  assert.ok(m && m.read === "ok", `${id} is read`);
  return m;
};

test("server to screen: rule use and worker handoffs draw the period's own buckets, unknown among them, and each opens exactly its rows", () => {
  const v = served(read);
  const html = draw({ metric: updates, view: v });
  for (const id of ["rule-use", "worker-handoffs"] as const) {
    const m = servedMetric(v, id);
    const part = measure(html, id);
    const drawn = buckets(part);
    // Every bucket the server sent is a tile: its id, the rows it names, its figure their number, unknown flagged.
    assert.ok(m.buckets.length > 0, `${id}: the server sends period buckets`);
    assert.deepEqual(drawn.map((b) => [b.id, b.rows, b.figure, b.unknown]), m.buckets.map((b) => [b.id, b.rows, String(b.rows.length), b.unknown === true]), id);
    // The buckets are disjoint and together are what the measure is out of: nothing counted twice, nothing dropped.
    const all = drawn.flatMap((b) => b.rows);
    assert.equal(new Set(all).size, all.length, `${id}: no row in two buckets`);
    assert.equal(all.length, m.denominator, `${id}: the buckets hold what it is out of`);
    assert.ok(text(part).includes(`Out of ${m.denominator} ${m.denominatorLabel}`), `${id}: what it is out of`);
    // Unknown is there, flagged, and not empty in this period.
    const unknown = drawn.filter((b) => b.unknown);
    assert.deepEqual(unknown.map((b) => b.id), ["unknown"], `${id}: one unknown bucket`);
    assert.ok(unknown[0]!.rows.length > 0, `${id}: unknown holds rows`);
    // Each bucket opens its own rows and no other's.
    for (const b of m.buckets) assert.deepEqual(shownRows(measure(draw({ metric: updates, view: v }, { [id]: `b:${b.id}` }), id)), b.rows, `${id} ${b.id}`);
  }
  // What the buckets hold, by the measures' own definitions.
  const use2 = Object.fromEntries(servedMetric(v, "rule-use").buckets.map((b) => [b.id, b.rows]));
  assert.deepEqual(use2, { before: ["r1", "r4"], after: ["r2"], partial: ["r5"], "title-only": ["r6"], "none-full-capture": [], unknown: ["r3", "r7"] });
  // Handoffs count worker rows only: the chat's are in no bucket, and a worker's row with no evidence is unknown.
  const hand = servedMetric(v, "worker-handoffs");
  assert.deepEqual(Object.fromEntries(hand.buckets.map((b) => [b.id, b.rows])), { attached: ["r4"], independent: ["r5"], unknown: ["r6", "r7"] });
  assert.equal(hand.denominator, 4);
  const handPart = measure(html, "worker-handoffs");
  assert.match(groupRow(handPart, "a1"), /In no bucket: counted for timely delivery only\./);
  assert.match(groupRow(handPart, "a2"), /Attached by handoff 1 · Delivered independently 1 · Unknown 1/);
  assert.match(groupRow(handPart, "a3"), /Attached by handoff 0 · Delivered independently 0 · Unknown 1/);
  // A promise added after the edit is in neither measure, on the screen as in the answer.
  assert.doesNotMatch(measure(html, "rule-use") + handPart, /data-rows="[^"]*\br8\b/);
  // Sessions stay apart under the period's buckets: each its own line, timely as two figures.
  const usePart = measure(html, "rule-use");
  assert.match(groupRow(usePart, "a1"), /Full before 1 · Late 1 · Partial 0 · Title only 0 · None with full capture 0 · Unknown 1/);
  assert.match(groupRow(usePart, "a1"), /1 of 3 timely/);
  assert.match(groupRow(usePart, "a2"), /1 of 3 timely/);
  assert.match(groupRow(usePart, "a3"), /0 of 1 timely/);
  assert.doesNotMatch(text(html), /%|percent/i);
});

test("server to screen: sessions adoption couldn't place are said on adoption itself, with why, and are in no bucket and no figure", () => {
  const v = served(read);
  const m = servedMetric(v, "spec-adoption");
  const part = measure(draw({ metric: updates, view: v }), "spec-adoption");
  // The figure and its buckets are the sessions with a known first turn; an unrecorded mode is its unknown bucket.
  assert.deepEqual(buckets(part).map((b) => [b.id, b.rows, b.figure, b.unknown]), [["on", ["ad1"], "1", false], ["off", ["ad2"], "1", false], ["unknown", ["ad3"], "1", true]]);
  assert.ok(text(part).includes(`Out of 3 ${m.denominatorLabel}`));
  // The two that couldn't be placed: listed apart on this measure, each with its own reason.
  assert.deepEqual(m.excluded, [{ actor: lost, why: "session-unreadable" }, { actor: undated, why: "first-turn-unknown" }]);
  const list = /<ul[^>]*\bdata-excluded(?!-)[^>]*>/.exec(part);
  assert.ok(list, "the list is drawn");
  const [before, apart] = [part.slice(0, list.index), part.slice(list.index)];
  assert.deepEqual([...part.matchAll(/data-excluded-actor="([^"]*)"/g)].map((x) => x[1]), ["a5", "a7"]);
  assert.match(text(before), /2 candidate sessions aren't counted Whether each belongs in this period couldn't be established\. They're in no bucket and not in what this is out of\.$/);
  assert.match(text(apart), /Chat a5 Its saved record couldn't be read\./);
  assert.match(text(apart), /Chat a7 When its first user turn was couldn't be told\./);
  // A session whose edits couldn't be confirmed was still placed by its first turn: it isn't among them.
  assert.doesNotMatch(apart, /a6/);
  // None of them is a bucket's row, and no figure takes them in: 2 is said only over their list, and 5 (the three
  // counted and these two) nowhere.
  assert.equal(buckets(part).reduce((n, b) => n + b.rows.length, 0), 3);
  assert.doesNotMatch(text(before).replace("2 candidate sessions", ""), /\b[25]\b/);

  // The activity wasn't read at all: adoption says so, shows no figure, and still names the sessions it couldn't place.
  const unread = served({ ...read, read: "not-read", why: "Local sessions are read on the host that holds the project." } as SpecActivity);
  const gone = measure(draw({ metric: updates, view: unread }), "spec-adoption");
  assert.match(text(gone), /Not read\. Local sessions are read on the host that holds the project\./);
  assert.deepEqual(buckets(gone), []);
  assert.doesNotMatch(text(gone), /Out of/);
  assert.deepEqual([...gone.matchAll(/data-excluded-actor="([^"]*)"/g)].map((x) => x[1]), ["a5", "a7"]);
  // One session: the heading counts one.
  const one = measure(draw({ metric: updates, view: served({ ...read, unknownFirstTurn: [] }) }), "spec-adoption");
  assert.match(text(one), /1 candidate session isn't counted/);
  // None, said by the read as an explicit empty list: nothing is drawn for it.
  assert.doesNotMatch(measure(draw({ metric: updates, view: served({ ...read, unread: [], unknownFirstTurn: [] }) }), "spec-adoption"), /data-excluded|aren't counted|isn't counted|may be uncounted/);

  // The read didn't say which sessions had no recorded first turn (a reader on older code): that more may be
  // uncounted is said on adoption with the read's reason, beside the ones it could name, and as no figure.
  const { unknownFirstTurn: _undated, ...silent } = read;
  const partial = served(silent as SpecActivity);
  const why = servedMetric(partial, "spec-adoption").excludedWhy;
  assert.ok(why, "the server gives its reason");
  const some = measure(draw({ metric: updates, view: partial }), "spec-adoption");
  assert.deepEqual([...some.matchAll(/data-excluded-actor="([^"]*)"/g)].map((x) => x[1]), ["a5"]);
  assert.ok(text(some).includes(`More sessions may be uncounted. ${why}`));
  assert.ok(text(some).includes("Out of 3 "), "what it is out of is unchanged");
  // And when it could name none: the reason still stands, alone.
  const alone = measure(draw({ metric: updates, view: served({ ...silent, unread: [] } as SpecActivity) }), "spec-adoption");
  assert.doesNotMatch(alone, /data-excluded-actor|aren't counted|isn't counted/);
  assert.ok(text(alone).includes(`More sessions may be uncounted. ${why}`));
  // Only adoption carries it.
  for (const id of ["rule-use", "worker-handoffs"] as const) assert.doesNotMatch(measure(draw({ metric: updates, view: partial }), id), /may be uncounted|data-excluded/);
});
