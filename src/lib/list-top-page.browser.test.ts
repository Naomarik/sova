// Run: pnpm test -- src/lib/list-top-page.browser.test.ts (Solid's reactive build).
// The page's side of the top of the session list (src/lib/list-top-page.ts): inert without an extension that names the place; when
// it asks; what a slow, a malformed, a stopped, a hidden and a third extension leave on screen; what this browser remembers.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const solid = await import("solid-js");
const { createListTop, LIST_TOP_CHOICE_KEY, LIST_TOP_OFF_KEY, TOP_ASK_MIN_MS, TOP_BACKOFF_MAX_MS } = await import("./list-top-page");
const { LIST_TOP_KEY } = await import("./list-top-door");
const { createSlotPolicy, SLOT_TIMEOUT_MS } = await import("./reply-slot");
const ask = await import("./labels-ask");
type ExtensionInfo = import("../../shared/protocol").ExtensionInfo;
type SessionSummary = import("../../shared/protocol").SessionSummary;
type ListDeclaration = import("./list-place").ListDeclaration;
type ListTop = import("./list-top-door").ListTop;

const tick = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};
const row = (id: string, labels?: SessionSummary["labels"]) => ({ id, path: `/state/sessions/${id}.jsonl`, live: null, origin: "web", archived: false, labels }) as SessionSummary;
const ROWS = [row("a", { desk: { client: "acorn" } }), row("b", { desk: { client: "birch" } }), row("c")];
const ext = (id: string, over: Partial<ExtensionInfo> = {}): ExtensionInfo => ({ id, title: id.toUpperCase(), status: "ok", offers: { screens: ["list-top"], commands: [{ name: "build", label: "Build" }] }, ...over });
const opt = (id: string, key = "client") => ({ id, label: id, show: { label: { key }, is: [id] } });
const tabs = (over: object = {}) => ({ kind: "tabs", id: "client", label: "Client", options: [{ id: "all", label: "All" }, opt("acorn"), opt("birch")], ...over });
const people: ListDeclaration = { extension: "desk", extensionTitle: "DESK", ownerExt: "desk", ownerKey: "owner", people: [{ id: "lee", name: "Lee", initials: "LE", callers: [] }] };
const HANG = Symbol("no answer");

const cleanups: (() => void)[] = [];
beforeEach(() => {
  ask.setLabelsAsk(null);
  ask.setTopLabelsAsk([]);
  ask.noteLabelsRead([null], null);
});
afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
});

const memory = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

/** A page with its extensions' answers: a value is sent as JSON, HANG never comes, a Response goes as it is. */
function page(opts: { extensions?: ExtensionInfo[]; sessions?: SessionSummary[]; answers?: Record<string, unknown>; store?: ReturnType<typeof memory>; declaration?: ListDeclaration; person?: string; expected?: boolean } = {}) {
  const answers: Record<string, unknown> = opts.answers ?? { desk: { controls: [tabs()] } };
  const calls: string[] = [];
  let now = 5_000_000;
  const timers = new Set<{ at: number; fn: () => void }>();
  const store = opts.store ?? memory();
  const policy = createSlotPolicy(store, LIST_TOP_OFF_KEY);
  const [sessions, setSessions] = solid.createSignal<SessionSummary[] | undefined>("sessions" in opts ? opts.sessions : ROWS);
  const [extensions, setExtensions] = solid.createSignal<ExtensionInfo[] | undefined>("extensions" in opts ? opts.extensions : [ext("desk")]);
  const [visible, setVisible] = solid.createSignal(true);
  const [declaration, setDeclaration] = solid.createSignal<ListDeclaration | null>(opts.declaration ?? null);
  const [person, setPerson] = solid.createSignal<string | null>(opts.person ?? null);
  const [expected, setExpected] = solid.createSignal(opts.expected ?? false);
  let muted = false;
  let top!: ListTop;
  const dispose = solid.createRoot((d) => {
    top = createListTop({
      sessions,
      extensions,
      visible,
      policy,
      store,
      listMuted: () => muted,
      listPlace: { declaration, personOfCaller: () => undefined, expected, waitsFor: () => false, person, chosenPerson: person, choosePerson: setPerson },
      clock: {
        now: () => now,
        setTimeout: (fn, ms) => {
          const t = { at: now + ms, fn };
          timers.add(t);
          return t;
        },
        clearTimeout: (t) => void timers.delete(t as never),
      },
      fetch: async (url, init) => {
        calls.push(`${init.method ?? "GET"} ${url}`);
        if (init.method === "POST") return new Response(null, { status: 200 });
        const a = answers[url.split("/")[2]!];
        if (a === HANG) return new Promise<Response>(() => {});
        if (a instanceof Error) throw a;
        return a instanceof Response ? a.clone() : a === null ? new Response(null, { status: 204 }) : new Response(JSON.stringify(a));
      },
    });
    return d;
  });
  cleanups.push(dispose);
  return {
    top, calls, answers, store, policy, timers, setSessions, setExtensions, setVisible, setDeclaration, setExpected, person,
    mute: () => void (muted = true),
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = [...timers].filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        now = next.at;
        timers.delete(next);
        next.fn();
        await tick();
      }
      now = end;
      await tick();
    },
  };
}
const drawn = (p: ReturnType<typeof page>) => p.top.places().map((x) => x.id);
const rows = (p: ReturnType<typeof page>) => p.top.read(ROWS, { archivedUnread: 0 }).rows.map((r) => r.id).join("");
const landAll = () => ask.noteLabelsRead([null], ask.labelsAsk());

describe("inert when unused", () => {
  test("no extension names the place: no request, no timer, nothing stored, no pair, the same rows back", async () => {
    const p = page({ extensions: [{ id: "plain", title: "Plain", status: "ok" }, ext("row", { offers: { screens: ["row", "list"] } })] });
    for (let i = 0; i < 3; i++) {
      p.setSessions([...ROWS]);
      p.setVisible(i % 2 === 0);
      await p.advance(TOP_ASK_MIN_MS * 2);
    }
    assert.deepEqual([p.calls, p.timers.size, p.store.m.size, ask.labelsAsk()], [[], 0, 0, null]);
    assert.equal(p.top.read(ROWS, { archivedUnread: 9 }).rows, ROWS);
    assert.deepEqual([p.top.places(), p.top.waiting(), p.top.active(), p.top.peopleAtTop()], [[], [], false, false]);
  });
});

describe("when it asks", () => {
  test("once when the list is there; after list changes at most every 10 s; refresh only while looked at", async () => {
    const p = page({ sessions: undefined });
    await tick();
    assert.deepEqual(p.calls, []);
    p.setSessions([...ROWS]);
    await tick();
    assert.deepEqual(p.calls, ["GET /ext/desk/api/screens/list-top"]);
    await p.advance(TOP_ASK_MIN_MS * 5);
    assert.equal(p.calls.length, 1, "no refresh asked for: nothing on its own");
    for (let i = 0; i < 4; i++) p.setSessions([...ROWS]);
    await tick();
    assert.equal(p.calls.length, 2, "the last ask is long ago: at once, and once");
    p.setSessions([...ROWS]);
    await p.advance(TOP_ASK_MIN_MS - 1);
    assert.equal(p.calls.length, 2);
    p.answers.desk = { controls: [tabs()], refresh: 15 };
    await p.advance(1);
    assert.equal(p.calls.length, 3);
    await p.advance(30_000);
    assert.equal(p.calls.length, 5);
    p.setVisible(false);
    await p.advance(600_000);
    assert.equal(p.calls.length, 5, "nobody looks");
    p.setVisible(true);
    await tick();
    assert.equal(p.calls.length, 6, "looked at again");
  });
  test("a reload asks at once, its misses forgotten; while the page isn't looked at, as soon as it is again", async () => {
    const p = page();
    await tick();
    p.answers.desk = HANG;
    for (let i = 0; i < 4; i++) {
      p.setSessions([...ROWS]);
      await p.advance(60_000);
    }
    assert.equal(p.top.places()[0]?.stale, true, "slow, and marked as old");
    p.answers.desk = { controls: [tabs()] };
    let before = p.calls.length;
    p.policy.fresh("desk");
    await tick();
    assert.deepEqual([p.calls.length - before, p.top.places()[0]?.stale], [1, false]);
    p.setVisible(false);
    before = p.calls.length;
    p.policy.fresh("desk");
    await tick();
    assert.equal(p.calls.length, before);
    p.setVisible(true);
    await tick();
    assert.equal(p.calls.length, before + 1);
  });

  test("running a command posts {} and asks again at once; only a declared one runs", async () => {
    const p = page();
    await tick();
    assert.deepEqual(await p.top.run("desk", "build"), { ok: true, text: "Sent to DESK." });
    assert.deepEqual(p.calls.slice(1), ["POST /ext/desk/api/commands/build", "GET /ext/desk/api/screens/list-top"]);
    assert.equal((await p.top.run("desk", "other")).ok, false);
    assert.equal(p.calls.length, 3);
  });
});

describe("choosing", () => {
  test("a choice filters, is remembered, and Show All sticks over a default that filters", async () => {
    const p = page({ answers: { desk: { controls: [tabs({ default: "acorn" })] } } });
    await tick();
    assert.deepEqual([p.top.active(), rows(p)], [true, "abc"], "nothing hidden before rows with its label were read");
    landAll();
    assert.equal(rows(p), "a");
    assert.equal(p.top.counts(ROWS)("desk", "client", "birch"), 1);
    assert.equal(p.top.choose("desk", "client", "birch"), true);
    assert.equal(rows(p), "b");
    for (const [e, c, o] of [["desk", "client", "gone"], ["desk", "other", "all"], ["who", "client", "all"]] as const) assert.equal(p.top.choose(e, c, o), false);
    p.top.showAll();
    assert.deepEqual([p.top.active(), rows(p)], [false, "abc"]);
    const again = page({ answers: p.answers, store: p.store });
    await tick();
    assert.equal(again.top.active(), false, "after a reload too");
  });
  test("another window's choice in another control is kept", async () => {
    const two = { desk: { controls: [tabs(), tabs({ kind: "menu", id: "more" })] } };
    const p = page({ answers: two });
    const other = page({ answers: two, store: p.store });
    await tick();
    p.top.choose("desk", "client", "acorn");
    other.top.choose("desk", "more", "birch");
    assert.deepEqual(JSON.parse(p.store.m.get(LIST_TOP_CHOICE_KEY)!), { desk: { client: "acorn", more: "birch" } });
    assert.equal(other.top.places()[0]!.choices.client, "all", "this window's own list doesn't move");
  });
  test("choosing never changes the pairs asked, a control its `when` hides included", async () => {
    const p = page({ answers: { desk: { controls: [tabs(), { ...tabs({ kind: "menu", id: "tag", options: [{ id: "all", label: "All" }, opt("x", "tag")] }), when: { control: "client", option: "acorn" } }] } } });
    await tick();
    assert.equal(ask.labelsAsk(), "desk:client,desk:tag");
    p.top.choose("desk", "client", "acorn");
    assert.equal(ask.labelsAsk(), "desk:client,desk:tag");
    assert.equal(p.top.places()[0]!.lines.length, 2);
  });
});

describe("a trouble extension", () => {
  const filtering = async (p: ReturnType<typeof page>) => {
    await tick();
    landAll();
    p.top.choose("desk", "client", "acorn");
    assert.equal(rows(p), "a");
  };
  test("slow: controls and filter stay, marked as old after 3 misses; asked ever more slowly, never given up; back at once", async () => {
    const p = page();
    await filtering(p);
    p.answers.desk = HANG;
    p.setSessions([...ROWS]);
    await p.advance(TOP_ASK_MIN_MS + SLOT_TIMEOUT_MS);
    assert.deepEqual([p.calls.length, p.top.places()[0]!.stale, rows(p)], [2, false, "a"]);
    await p.advance(10_000 + 20_000 + SLOT_TIMEOUT_MS);
    assert.deepEqual([p.calls.length, p.top.places()[0]!.stale, rows(p)], [4, true, "a"]);
    await p.advance(3_600_000);
    const n = p.calls.length;
    assert.ok(n < 20, "with back-off");
    p.answers.desk = { controls: [tabs()] };
    await p.advance(TOP_BACKOFF_MAX_MS);
    assert.deepEqual([p.calls.length, p.top.places()[0]!.stale, rows(p)], [n + 1, false, "a"]);
  });
  test("an HTTP error, or no connection, is slow too", async () => {
    for (const bad of [new Response("no", { status: 500 }), new Error("refused")]) {
      const p = page();
      await filtering(p);
      p.answers.desk = bad;
      p.setSessions([...ROWS]);
      await p.advance(600_000);
      assert.deepEqual([drawn(p), rows(p)], [["desk"], "a"]);
    }
  });
  test("malformed: the last good answer stands twice, the third takes controls and filter; a good one brings them back", async () => {
    for (const bad of [{ nope: 1 }, new Response("not json"), new Response(`"${"x".repeat(70_000)}"`)]) {
      const p = page();
      await filtering(p);
      p.answers.desk = bad;
      p.setSessions([...ROWS]);
      await p.advance(TOP_ASK_MIN_MS * 2);
      assert.deepEqual([p.calls.length, rows(p)], [3, "a"]);
      await p.advance(TOP_ASK_MIN_MS * 2);
      assert.deepEqual([drawn(p), rows(p), p.top.active()], [[], "abc", false]);
      p.answers.desk = { controls: [tabs()] };
      await p.advance(TOP_BACKOFF_MAX_MS);
      assert.deepEqual([drawn(p), rows(p)], [["desk"], "a"], "with what was chosen");
    }
  });
  test("stopped, removed, hidden by the person, or nothing to show: gone at once, filter and all", async () => {
    const gone: [string, (p: ReturnType<typeof page>) => void | Promise<void>][] = [
      ["stopped", (p) => void p.setExtensions([ext("desk", { status: "down" })])],
      ["removed", (p) => void p.setExtensions([])],
      ["hidden", (p) => p.policy.setOff("desk", true)],
      ["204", async (p) => {
        p.answers.desk = null;
        p.setSessions([...ROWS]);
        await p.advance(TOP_ASK_MIN_MS);
      }],
    ];
    for (const [name, go] of gone) {
      const p = page();
      await filtering(p);
      await go(p);
      await tick();
      assert.deepEqual([drawn(p), rows(p), p.top.active(), p.store.m.has(LIST_TOP_KEY)], [[], "abc", false, false], name);
      // Its pairs stay asked while it is installed and not hidden: coming back costs no list read.
      assert.equal(ask.labelsAsk(), name === "removed" || name === "hidden" ? null : "desk:client", name);
      assert.equal(p.store.m.has(LIST_TOP_CHOICE_KEY), name !== "removed", name);
    }
  });
  test("stopped and back: nothing old is drawn, it answers for itself", async () => {
    const first = page({ answers: { desk: { controls: [{ kind: "status", text: "Old" }] } } });
    await tick();
    const p = page({ store: first.store, answers: { desk: { controls: [{ kind: "status", text: "New" }] } } });
    await tick();
    p.setExtensions([ext("desk", { status: "down" })]);
    await tick();
    p.answers.desk = HANG;
    p.setExtensions([ext("desk")]);
    await tick();
    assert.deepEqual(drawn(p), []);
  });
  test("a health check that only timed out leaves it in place", async () => {
    const p = page();
    await filtering(p);
    p.setExtensions([ext("desk", { status: "down", slow: true })]);
    await tick();
    assert.equal(rows(p), "a");
  });
});

describe("several extensions", () => {
  const list = [ext("one"), ext("two"), ext("three")];
  const three = { one: { controls: [tabs()] }, two: { controls: [tabs()] }, three: { controls: [tabs({ default: "acorn" })] } };
  test("the first two that have something; the third draws, filters and asks for nothing until one gives way", async () => {
    const p = page({ extensions: list, answers: { ...three } });
    await tick();
    assert.deepEqual([drawn(p), p.top.waiting(), p.top.active()], [["one", "two"], [{ id: "three", title: "THREE" }], false]);
    assert.equal(ask.labelsAsk(), "one:client,two:client");
    p.policy.setOff("one", true);
    await tick();
    assert.deepEqual([drawn(p), p.top.active()], [["two", "three"], true]);
    const none = page({ extensions: list, answers: { ...three, two: { controls: [] } } });
    await tick();
    assert.deepEqual(drawn(none), ["one", "three"], "nothing to show takes no room");
  });
  test("one still waited for keeps its room for its first 2 s", async () => {
    const p = page({ extensions: list, answers: { ...three, one: HANG } });
    await tick();
    assert.deepEqual(drawn(p), ["two"]);
    await p.advance(SLOT_TIMEOUT_MS);
    assert.deepEqual(drawn(p), ["two", "three"]);
  });
  test("one that is silent doesn't hold back another's options, nor drop the pairs last time's load read", async () => {
    ask.setTopLabelsAsk(["two:tag"]);
    const p = page({ extensions: list.slice(0, 2), answers: { one: { controls: [tabs({ default: "acorn" })] }, two: HANG } });
    await tick();
    assert.equal(ask.labelsAsk(), "one:client,two:tag");
    assert.deepEqual([p.top.places()[0]!.choices, p.top.choose("one", "client", "birch")], [{ client: "acorn" }, true]);
    await p.advance(SLOT_TIMEOUT_MS);
    assert.equal(ask.labelsAsk(), "one:client", "known now: nothing names the other");
  });
  test("16 pairs for the page, the owner's first: what is over stays visible, refused", async () => {
    ask.setLabelsAsk("team:owner");
    const many = (n: number) => ({ controls: [{ kind: "menu", id: "client", label: "M", options: [{ id: "all", label: "All" }, ...Array.from({ length: n }, (_, i) => opt(`k${i}`, `k${i}`))] }] });
    const p = page({ extensions: list, answers: { one: many(10), two: many(10), three: many(10) } });
    await tick();
    assert.equal(ask.labelsAsk()!.split(",").length, 16);
    const refused = (i: number) => {
      const c = p.top.places()[i]!.lines[0]![0]!;
      return c.kind === "menu" ? c.options.filter((o) => o.refused).map((o) => o.id) : [];
    };
    assert.deepEqual([refused(0), refused(1)], [[], ["k5", "k6", "k7", "k8", "k9"]]);
    assert.equal(p.top.choose("two", "client", "k9"), false);
    assert.equal(p.top.choose("two", "client", "k4"), true);
  });
});

describe("remembered in this browser", () => {
  test("the next load draws and filters before the extension list is there, and nothing moves when it comes", async () => {
    const first = page();
    await tick();
    first.top.choose("desk", "client", "acorn");
    const pairs = ask.labelsAsk();
    landAll();
    const p = page({ store: first.store, extensions: undefined, answers: { desk: HANG } });
    assert.deepEqual([drawn(p), rows(p)], [["desk"], "a"]);
    const seen: string[] = [];
    cleanups.push(solid.createRoot((d) => (solid.createEffect(() => seen.push(`${drawn(p)}:${rows(p)}`)), d)));
    p.setExtensions([ext("desk")]);
    await tick();
    assert.deepEqual(new Set(seen), new Set(["desk:a"]), "never without it in between");
    assert.equal(ask.labelsAsk(), pairs);
  });
  test("gone meanwhile: forgotten, with its filter; tampered memory is checked again", async () => {
    const first = page();
    await tick();
    first.top.choose("desk", "client", "acorn");
    landAll();
    const p = page({ store: first.store, extensions: undefined });
    p.setExtensions([]);
    await tick();
    assert.deepEqual([drawn(p), rows(p), p.store.m.size], [[], "abc", 0]);
    for (const bad of ["{", "[1]", JSON.stringify([{ id: "desk", title: "D", raw: "{" }]), JSON.stringify([{ id: "desk", title: "D", raw: '{"controls":[{"kind":"tabs"}]}' }])])
      assert.deepEqual(drawn(page({ store: memory({ [LIST_TOP_KEY]: bad, [LIST_TOP_CHOICE_KEY]: bad }), extensions: undefined })), []);
  });
});

describe("the person menu up here", () => {
  const withPeople = { desk: { controls: [tabs(), { kind: "people", when: { control: "client", option: "acorn" } }] } };
  test("Lee is chosen: no filter while `when` hides the menu; hiding the place puts the person back on Everyone", async () => {
    const p = page({ declaration: people, person: "lee", answers: withPeople });
    await tick();
    assert.deepEqual([p.top.peopleAtTop(), p.top.active(), p.person()], [true, false, "lee"]);
    p.top.choose("desk", "client", "acorn");
    assert.equal(p.person(), "lee");
    p.policy.setOff("desk", true);
    await tick();
    assert.deepEqual([p.top.peopleAtTop(), p.person()], [false, null]);
  });
  test("the next load has its people from the first draw, before either answer is there", async () => {
    const first = page({ declaration: people, person: "lee", answers: { desk: { controls: [{ kind: "people" }] } } });
    await tick();
    landAll();
    const p = page({ store: first.store, extensions: undefined, sessions: undefined, person: "lee", expected: true });
    const c = p.top.places()[0]!.lines[0]![0]!;
    assert.ok(c.kind === "people" && c.declaration.people[0]!.id === "lee" && c.person === "lee");
    assert.deepEqual([p.top.peopleAtTop(), p.top.active()], [true, true]);
    p.setExtensions([ext("desk")]);
    await tick();
    // The list place gives up on it, never heard on this page: the menu up here stays, with Lee.
    p.mute();
    p.setExpected(false);
    await tick();
    assert.deepEqual([p.top.peopleAtTop(), p.person()], [true, "lee"]);
    p.setDeclaration(people);
    await tick();
    assert.equal(p.person(), "lee");
  });
  test("with the released list place beside it: menu and person stay through a slow health check and until its people are heard again", async () => {
    const { createListPlace, LIST_OFF_KEY, PERSON_FILTER_KEY } = await import("./list-place");
    const store = memory({ [PERSON_FILTER_KEY]: "lee" });
    (globalThis as { localStorage?: unknown }).localStorage = store;
    cleanups.push(() => delete (globalThis as { localStorage?: unknown }).localStorage);
    const both = ext("desk", { offers: { screens: ["list", "list-top"] } });
    const [extensions, setExtensions] = solid.createSignal<ExtensionInfo[] | undefined>([both]);
    /** The `list` answers held back, oldest first. */
    let hold = false;
    const held: ((r: Response) => void)[] = [];
    const named = () => new Response(JSON.stringify({ people: people.people, ownerKey: "owner" }));
    const fetch = async (url: string) => {
      if (!url.endsWith("/list")) return new Response(JSON.stringify({ controls: [{ kind: "people" }] }));
      return hold ? new Promise<Response>((ok) => held.push(ok)) : named();
    };
    const made = solid.createRoot((dispose) => {
      cleanups.push(dispose);
      const page = { sessions: () => ROWS, extensions, fetch };
      const listPlace = createListPlace({ ...page, policy: createSlotPolicy(store, LIST_OFF_KEY) });
      return { listPlace, top: createListTop({ ...page, listPlace, store, visible: () => true, policy: createSlotPolicy(store, LIST_TOP_OFF_KEY) }) };
    });
    const now = async () => (await tick(), [made.top.peopleAtTop(), made.top.active(), made.listPlace.chosenPerson()]);
    const lee = [true, true, "lee"];
    assert.deepEqual(await now(), lee);
    const slowAndBack = async () => {
      hold = true;
      setExtensions([{ ...both, status: "down", slow: true }]);
      assert.deepEqual(await now(), lee, "slow");
      setExtensions([both]);
      assert.deepEqual([await now(), made.listPlace.declaration()], [lee, null], "back, its people not heard yet");
    };
    await slowAndBack();
    held.pop()!(named());
    assert.deepEqual(await now(), lee);
    assert.ok(made.listPlace.declaration());
    await slowAndBack();
    held.pop()!(new Response(null, { status: 204 }));
    assert.deepEqual(await now(), [false, false, null], "it names no people any more");
  });
  test("slow for the list place, it stays; Show All clears the person up here, never one in the foot", async () => {
    const p = page({ declaration: people, person: "lee", answers: { desk: { controls: [{ kind: "people" }] } } });
    await tick();
    p.mute();
    p.setDeclaration(null);
    assert.deepEqual([p.top.peopleAtTop(), p.top.active(), p.person()], [true, true, "lee"]);
    assert.equal(ask.labelsAsk(), "desk:owner", "its label is still read");
    p.top.showAll();
    assert.deepEqual([p.person(), p.top.active()], [null, false]);
    const foot = page({ declaration: { ...people, extension: "other" }, person: "lee", answers: withPeople });
    await tick();
    foot.top.showAll();
    assert.deepEqual([foot.top.peopleAtTop(), foot.person()], [false, "lee"]);
  });
  test("an extension with only the released list keeps its remembered person at every step of a load", async () => {
    const p = page({ declaration: people, person: "lee", extensions: undefined, sessions: undefined, answers: {} });
    p.setExtensions([ext("desk", { offers: { screens: ["list"] } })]);
    p.setSessions([...ROWS]);
    p.setDeclaration(null);
    p.setDeclaration(people);
    await tick();
    assert.equal(p.person(), "lee");
  });
});
