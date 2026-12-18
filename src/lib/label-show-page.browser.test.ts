// Run: pnpm test -- src/lib/label-show-page.browser.test.ts (Solid's reactive build).
// The page's lane for the labels Sova shows (src/lib/label-show-page.ts, §app.extensions/shown-labels): inert when
// unused (no request, no timer, no pair, nothing drawn while no extension names `labels`); with one, one request per
// list, a list change asking again no sooner than ROW_ASK_MIN_MS after; extensions in their order; the labels kept from
// last time drawn from the first list until the extension answers; the user's switch and three bad answers take
// them away, and the page asks nothing for one switched off.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const solid = await import("solid-js");
const { createLabelShow, LABEL_SHOW_OFF_KEY, LABELS_SHOWN_KEY } = await import("./label-show-page");
const { ROW_ASK_MIN_MS } = await import("./row-place");
const { createSlotPolicy } = await import("./reply-slot");
const mesh = await import("./mesh");
type ExtensionInfo = import("../../shared/protocol").ExtensionInfo;
type SessionSummary = import("../../shared/protocol").SessionSummary;
type RowClock = import("./row-place").RowClock;

const tick = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};
const memory = (init: Record<string, string> = {}) => {
  const m = new Map<string, string>(Object.entries(init));
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const LABELS = { boxes: { project: "web-shop", branch: "fix-rounding", box: "kim--fix" }, desk: { client: "acme" } };
const row = (i: number): SessionSummary =>
  ({ id: `s-${i}`, path: `/state/sessions/${i}.jsonl`, cwd: "/w", title: `S${i}`, createdAt: "", lastActiveAt: "", model: null, labels: LABELS }) as unknown as SessionSummary;
const many = (n: number) => Array.from({ length: n }, (_, i) => row(i));

const plain: ExtensionInfo = { id: "notes", title: "Notes", status: "ok" };
const rowOnly: ExtensionInfo = { id: "ci", title: "CI", status: "ok", offers: { screens: ["row", "list", "list-top"] } };
const boxes: ExtensionInfo = { id: "boxes", title: "Boxes", status: "ok", offers: { screens: ["labels"] } };
const desk: ExtensionInfo = { id: "desk", title: "Desk", status: "ok", offers: { screens: ["labels"] } };
const ANSWERS: Record<string, unknown> = {
  boxes: { show: [{ key: "project", name: "Project", on: ["row", "head"] }, { key: "branch", name: "Branch", on: ["row", "head"] }, { key: "box", name: "Box", on: ["head"] }] },
  desk: { show: [{ key: "client", name: "Client", on: ["row"] }] },
};

function clock() {
  let now = 5_000_000;
  const timers = new Set<{ at: number; fn: () => void }>();
  const c: RowClock = {
    now: () => now,
    setTimeout: (fn, ms) => {
      const t = { at: now + ms, fn };
      timers.add(t);
      return t;
    },
    clearTimeout: (t) => void timers.delete(t as never),
  };
  return {
    c,
    timers,
    advance(ms: number) {
      now += ms;
      for (const t of [...timers].sort((a, b) => a.at - b.at))
        if (t.at <= now && timers.has(t)) {
          timers.delete(t);
          t.fn();
        }
    },
  };
}

function page(opts: {
  extensions: ExtensionInfo[] | undefined;
  answers?: Record<string, unknown>;
  kept?: Record<string, string>;
  reads?: (p: string) => boolean;
  rows?: () => SessionSummary[];
}) {
  const calls: string[] = [];
  const asked: string[][] = [];
  const time = clock();
  const store = memory(opts.kept);
  const policy = createSlotPolicy(memory(), LABEL_SHOW_OFF_KEY);
  const [sessions, setSessions] = solid.createSignal<SessionSummary[] | undefined>(undefined);
  const [extensions, setExtensions] = solid.createSignal<ExtensionInfo[] | undefined>(opts.extensions);
  let show!: ReturnType<typeof createLabelShow>;
  const dispose = solid.createRoot((d) => {
    show = createLabelShow({
      sessions,
      extensions,
      policy,
      clock: time.c,
      storage: store,
      reads: opts.reads ?? (() => true),
      ...(opts.rows ? { rows: opts.rows } : {}),
      readLabels: (p) => asked.push([...p]),
      fetch: async (url, init) => {
        calls.push(`${init.method ?? "GET"} ${url}`);
        const id = decodeURIComponent(url.split("/")[2]!);
        const a = (opts.answers ?? ANSWERS)[id];
        return a === undefined ? new Response(null, { status: 204 }) : new Response(JSON.stringify(a));
      },
    });
    return d;
  });
  const values = (where: "row" | "head", s: SessionSummary = row(0)) => (where === "row" ? show.rowItems(s) : show.headItems(s)).map((i) => i.value);
  return { calls, asked, show, values, store, policy, setSessions, setExtensions, dispose, advance: time.advance, timers: time.timers };
}

describe("inert when unused", () => {
  test("no extension names the labels place: no request, no timer, no pair, nothing drawn, however the list changes", async () => {
    const p = page({ extensions: [plain, rowOnly] });
    p.setSessions(many(3));
    await tick();
    for (let i = 0; i < 5; i++) {
      p.setSessions(many(3 + i));
      p.advance(ROW_ASK_MIN_MS * 2);
      await tick();
    }
    p.setExtensions([plain]);
    p.setExtensions(undefined);
    await tick();
    assert.deepEqual(p.calls, []);
    assert.equal(p.timers.size, 0, "no timer");
    assert.ok(p.asked.every((x) => x.length === 0), "never a label pair");
    assert.deepEqual([p.values("row"), p.values("head"), p.store.m.size], [[], [], 0]);
    p.dispose();
  });
});

describe("with extensions that show labels", () => {
  test("asked once per extension when the list is there, again no sooner than ROW_ASK_MIN_MS after a list change; never per row", async () => {
    const p = page({ extensions: [boxes, desk] });
    await tick();
    assert.deepEqual(p.calls, [], "no list yet: no ask");
    p.setSessions(many(200));
    await tick();
    assert.deepEqual(p.calls, ["GET /ext/boxes/api/screens/labels", "GET /ext/desk/api/screens/labels"]);
    for (let i = 0; i < 5; i++) p.setSessions(many(201 + i));
    await tick();
    assert.equal(p.calls.length, 2, "a burst of list changes waits");
    p.advance(ROW_ASK_MIN_MS);
    await tick();
    assert.equal(p.calls.length, 4, "one trailing ask each");
    p.dispose();
  });

  test("extensions in their order on rows and in the header; their pairs read after the others'", async () => {
    const p = page({ extensions: [desk, boxes] });
    p.setSessions(many(1));
    await tick();
    assert.deepEqual(p.values("row"), ["acme", "web-shop", "fix-rounding"]);
    assert.deepEqual(p.values("head"), ["web-shop", "fix-rounding", "kim--fix"]);
    assert.deepEqual(p.asked.at(-1), ["desk:client", "boxes:project", "boxes:branch", "boxes:box"]);
    // A session known only by its id (a project's recorded coding session) reads the page's own row of it.
    assert.deepEqual(p.show.rowItemsFor("s-0").map((i) => i.value), ["acme", "web-shop", "fix-rounding"]);
    assert.deepEqual(p.show.rowItemsFor("not-held"), []);
    p.dispose();
    // A pair the page doesn't read (past the 16) isn't shown.
    const tight = page({ extensions: [boxes], reads: (pair) => pair !== "boxes:project" });
    tight.setSessions(many(1));
    await tick();
    assert.deepEqual(tight.values("row"), ["fix-rounding"]);
    tight.dispose();
  });

  test("what was shown is kept: a reload draws it with the first list, until the extension answers or goes", async () => {
    const first = page({ extensions: [boxes] });
    first.setSessions(many(1));
    await tick();
    const kept = Object.fromEntries(first.store.m);
    assert.ok(kept[LABELS_SHOWN_KEY], "kept in this browser");
    first.dispose();

    // The next load: drawn before the extension list or any answer, and nothing asked to change.
    const next = page({ extensions: undefined, kept, answers: {} });
    next.setSessions(many(1));
    await tick();
    assert.deepEqual(next.values("row"), ["web-shop", "fix-rounding"]);
    assert.deepEqual(next.asked, [], "nothing known yet: nothing said");
    next.setExtensions([boxes]);
    await tick();
    assert.equal(next.calls.length, 1);
    // Its answer, a 204 here, ends last time's.
    assert.deepEqual([next.values("row"), next.asked.at(-1), next.store.m.has(LABELS_SHOWN_KEY)], [[], [], false]);
    next.dispose();

    // Last time's extension is gone from a loaded list: its labels go at once.
    const gone = page({ extensions: undefined, kept });
    gone.setExtensions([plain]);
    await tick();
    assert.deepEqual([gone.values("row"), gone.asked.at(-1), gone.store.m.has(LABELS_SHOWN_KEY)], [[], [], false]);
    gone.dispose();
  });

  test("the user's switch takes them away and asks nothing while off; three bad answers mute them", async () => {
    const p = page({ extensions: [boxes, desk] });
    p.setSessions(many(2));
    await tick();
    p.policy.setOff("boxes", true);
    await tick();
    assert.deepEqual([p.values("row"), p.asked.at(-1)], [["acme"], ["desk:client"]]);
    const n = p.calls.length;
    p.setSessions(many(3));
    p.advance(ROW_ASK_MIN_MS * 2);
    await tick();
    assert.deepEqual(p.calls.slice(n), ["GET /ext/desk/api/screens/labels"], "the hidden one is never asked");
    p.policy.setOff("boxes", false);
    p.advance(ROW_ASK_MIN_MS);
    await tick();
    assert.deepEqual(p.values("row"), ["web-shop", "fix-rounding", "acme"]);
    p.dispose();

    const bad = page({ extensions: [boxes], answers: { boxes: { show: "project" } } });
    bad.setSessions(many(1));
    await tick();
    for (let i = 0; i < 3; i++) {
      bad.setSessions(many(2 + i));
      bad.advance(ROW_ASK_MIN_MS);
      await tick();
    }
    assert.equal(bad.policy.isMuted("boxes"), true);
    const m = bad.calls.length;
    bad.setSessions(many(9));
    bad.advance(ROW_ASK_MIN_MS * 3);
    await tick();
    assert.equal(bad.calls.length, m, "muted: never asked again this page");
    assert.deepEqual(bad.values("row"), []);
    bad.dispose();
  });

  test("a partly bad answer, given again and again, keeps its good labels drawn and is never muted", async () => {
    const partly = {
      show: [
        { key: "project", name: "Project", on: ["row"] },
        { key: "project", name: "Again", on: ["row"] },
        { key: "branch", name: "Folder", on: ["row"] },
        { key: "box", name: "Box", on: [] },
        { key: "a", name: "A", on: ["row"] },
        { key: "b", name: "B", on: ["row"] },
      ],
    };
    const p = page({ extensions: [boxes], answers: { boxes: partly } });
    p.setSessions(many(1));
    await tick();
    for (let i = 0; i < 5; i++) {
      p.setSessions(many(2 + i));
      p.advance(ROW_ASK_MIN_MS);
      await tick();
    }
    assert.equal(p.calls.length, 6, "asked every time");
    assert.equal(p.policy.isMuted("boxes"), false);
    assert.deepEqual(p.values("row"), ["web-shop"]);
    p.dispose();
  });

  test("a linked computer's helper chat shows its parent's labels there, never a same-id chat's of another computer", async () => {
    const at = (id: string, path: string, over: Partial<SessionSummary> = {}) => ({ ...row(0), id, path, labels: undefined, ...over }) as SessionSummary;
    const parent = at("p-1", "/peer/sessions/p.jsonl", { labels: { boxes: { project: "api" } } });
    const helper = at("h-1", "/peer/sessions/h.jsonl", { workerSession: true, workerOf: { id: "p-1", path: "/peer/sessions/p.jsonl" } });
    // This computer's chat with the parent's id: a different chat.
    const local = at("p-1", "/state/sessions/p.jsonl", { labels: { boxes: { project: "local" } } });
    const lone = at("h-2", "/peer2/sessions/h.jsonl", { workerSession: true, workerOf: { id: "p-1", path: "/peer2/sessions/p.jsonl" } });
    mesh.noteHost(parent.path, "peer-1");
    mesh.noteHost(helper.path, "peer-1");
    mesh.noteHost(lone.path, "peer-2");
    // The page's list is this computer's; the rows the lookup reads are every computer's.
    const p = page({ extensions: [boxes], rows: () => [local, parent, helper, lone] });
    p.setSessions([local]);
    await tick();
    assert.deepEqual([p.values("row", helper), p.values("head", helper)], [["api"], ["api"]]);
    assert.deepEqual(p.values("row", lone), [], "its parent isn't held: nothing, not this computer's p-1");
    p.dispose();
    for (const path of [parent.path, helper.path, lone.path]) mesh.noteHost(path, null);
  });

  test("the extension going away forgets its labels, its pairs and its timers", async () => {
    const p = page({ extensions: [boxes] });
    p.setSessions(many(2));
    await tick();
    assert.ok(p.values("row").length);
    p.setExtensions([plain]);
    await tick();
    assert.deepEqual([p.values("row"), p.asked.at(-1), p.timers.size], [[], [], 0]);
    p.dispose();
  });
});
