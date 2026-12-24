// Run: pnpm test -- src/lib/session-ext-tab.browser.test.ts (Solid's reactive build).
// An extension's tab in the session pane (ext-contract-v1.27, §app.extensions/session-tab): the answer's rules, who is
// asked and when, what a miss, `{}`, Hide, a mute and an extension that goes do to a tab; and the door that opens the
// pane on one (lib/open-extension-tab).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const solid = await import("solid-js");
const { createSessionExtTabs, createSessionTabPlace, SESSION_TAB_ANSWER_MAX_BYTES, validateSessionTabAnswer } = await import("./session-ext-tab");
const { createSlotPolicy, MUTE_AFTER } = await import("./reply-slot");
const door = await import("./open-extension-tab");
const { noteReadAgain, noteReadAgainGap, READ_AGAIN_SETTLE_MS } = await import("./read-again");
type ExtensionInfo = import("../../shared/protocol").ExtensionInfo;

const ext = (id: string, over: Partial<ExtensionInfo> = {}): ExtensionInfo => ({ id, title: `${id} title`, status: "ok", offers: { screens: ["session-tab"] }, ...over });
const reply = (body: unknown, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const tick = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};

describe("the answer", () => {
  const read = (raw: unknown, icon?: string) => validateSessionTabAnswer(raw, { id: "notes", title: "Notes Demo", ...(icon ? { icon } : {}) });

  test("a tab is the answer itself; an absent icon is the extension's own, an absent route its home", () => {
    assert.deepEqual(read({ label: "Notes", icon: "file", route: "session" }), { tab: { id: "ext:notes", extension: "notes", title: "Notes Demo", label: "Notes", icon: "file", route: "session" }, bad: false });
    assert.deepEqual(read({ label: "Notes" }, "wrench").tab, { id: "ext:notes", extension: "notes", title: "Notes Demo", label: "Notes", icon: "wrench", route: null });
    assert.equal(read({ label: "x".repeat(24) }).bad, false);
  });

  test("{} is no tab and no fault; every broken rule, and New Session's own shape, is one", () => {
    assert.deepEqual(read({}), { tab: null, bad: false });
    for (const raw of [null, [], "Notes", { route: "x" }, { label: "" }, { label: " Notes" }, { label: "x".repeat(25) }, { label: "<b>x</b>" }, { label: "A", icon: "../x" }, { label: "A", route: "#/x" }, { label: "A", route: "//evil.test?x" }, { tab: { label: "A" } }])
      assert.deepEqual(read(raw), { tab: null, bad: true }, JSON.stringify(raw));
  });
});

/** One pane's lane over a stand-in fetch: each question is held until the test answers it. */
function pane(start: { extensions?: ExtensionInfo[]; session?: string | null; local?: boolean; timeoutMs?: number }) {
  const asked: { id: string; url: string; answer(r: Response): void }[] = [];
  const kept = new Map<string, string>();
  const policy = createSlotPolicy({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) }, "test.session-tab.off");
  const [extensions, setExtensions] = solid.createSignal<ExtensionInfo[] | undefined>(start.extensions);
  const [session, setSession] = solid.createSignal<string | null>(start.session === undefined ? "s1" : start.session);
  const warned: string[] = [];
  let lane!: ReturnType<typeof createSessionExtTabs>;
  const dispose = solid.createRoot((d) => {
    lane = createSessionExtTabs({
      session,
      local: () => start.local ?? true,
      extensions,
      policy,
      timeoutMs: start.timeoutMs ?? 60_000,
      warn: (m) => warned.push(m),
      fetch: (url) => new Promise((answer) => asked.push({ id: url.split("/")[2]!, url, answer })),
    });
    return d;
  });
  return {
    asked, policy, warned, setExtensions, setSession, dispose, lane,
    labels: () => lane.tabs().map((t) => t.label),
    /** Answers the newest question to `id`. */
    async say(id: string, body: unknown, status = 200) {
      [...asked].reverse().find((a) => a.id === id)!.answer(reply(body, status));
      await tick();
    },
  };
}

describe("who is asked", () => {
  test("each running extension that names the place, once, with the session's id; nobody else", async () => {
    const p = pane({ extensions: [ext("a"), ext("down", { status: "down" }), ext("nopage", { page: false }), ext("changed", { changed: true }), ext("other", { offers: { screens: ["new-session"] } }), ext("none", { offers: undefined }), ext("b")] });
    await tick();
    assert.deepEqual(p.asked.map((a) => a.url), ["/ext/a/api/screens/session-tab?session=s1", "/ext/b/api/screens/session-tab?session=s1"]);
    // A poll that changes nothing asks nothing.
    p.setExtensions([ext("a"), ext("b")]);
    await tick();
    assert.equal(p.asked.length, 2);
    p.dispose();
  });

  test("never about a session on another computer, nor without one", async () => {
    for (const start of [{ local: false }, { session: null }]) {
      const p = pane({ extensions: [ext("a")], ...start });
      await tick();
      assert.equal(p.asked.length, 0);
      assert.equal(p.lane.ask("a"), false);
      assert.equal(p.lane.pending("ext:a"), false, "so a kept choice falls back at once");
      p.dispose();
    }
  });

  test("tabs join in the order they answer, and an extension that comes up while the pane is open joins last", async () => {
    const p = pane({ extensions: [ext("a"), ext("b")] });
    await tick();
    assert.deepEqual(p.labels(), [], "nothing waits: no tab until an answer");
    assert.equal(p.lane.pending("ext:a"), true);
    await p.say("b", { label: "B" });
    assert.deepEqual(p.labels(), ["B"]);
    await p.say("a", { label: "A" });
    assert.deepEqual(p.labels(), ["B", "A"], "a late answer never moves a tab already there");
    p.setExtensions([ext("c"), ext("a"), ext("b")]);
    await tick();
    await p.say("c", { label: "C" });
    assert.deepEqual(p.labels(), ["B", "A", "C"]);
    p.dispose();
  });

  test("another session: its own tabs only, and an answer about the last one counts for nothing", async () => {
    const p = pane({ extensions: [ext("a"), ext("b")] });
    await tick();
    await p.say("a", { label: "A one" });
    const late = p.asked.find((x) => x.id === "b")!;
    p.setSession("s2");
    await tick();
    assert.deepEqual(p.labels(), []);
    late.answer(reply({ label: "B one" }));
    await tick();
    assert.deepEqual(p.labels(), []);
    assert.match(p.asked.at(-1)!.url, /session=s2$/);
    await p.say("a", { label: "A two" });
    assert.deepEqual(p.labels(), ["A two"]);
    assert.deepEqual(p.warned, []);
    p.dispose();
  });
});

test("a newer approved version is asked again, and its tab says which one it is of, answer or no answer; the same version never is", async () => {
  const p = pane({ extensions: [ext("a", { version: "v1" }), ext("b", { version: "v1" })] });
  await tick();
  for (const id of ["a", "b"]) await p.say(id, { label: `${id} one` });
  const held = p.lane.tabs();
  p.setExtensions([ext("a", { version: "v1" }), ext("b", { version: "v1" })]);
  await tick();
  assert.equal(p.asked.length, 2);
  assert.equal(p.lane.tabs(), held);
  // Approved between two polls: it never read Changed here.
  p.setExtensions([ext("a", { version: "v2" }), ext("b", { version: "v1" })]);
  await tick();
  assert.deepEqual(p.asked.map((x) => x.id), ["a", "b", "a"]);
  assert.deepEqual(p.labels(), ["a one", "b one"], "until it answers");
  assert.equal(p.lane.tabs()[0]!.version, "v1", "and its page is still the old one's");
  await p.say("a", { label: "a two" });
  assert.deepEqual(p.lane.tabs().map((t) => [t.label, t.version]), [["a two", "v2"], ["b one", "v1"]]);
  // Its program is started again meanwhile, then answers nonsense: the tab stays, of the new version.
  p.setExtensions([ext("a", { version: "v3", status: "down" }), ext("b", { version: "v1" })]);
  await tick();
  assert.equal(p.asked.length, 3);
  p.setExtensions([ext("a", { version: "v3" }), ext("b", { version: "v1" })]);
  await tick();
  await p.say("a", "nonsense");
  assert.deepEqual(p.lane.tabs().map((t) => [t.label, t.version]), [["a two", "v3"], ["b one", "v1"]]);
  p.dispose();
});

test("in development mode a save changes nothing here and each reload is another version; the switch itself is none", async () => {
  const dev = (rev: number, version: string) => ext("a", { version, dev: { rev } });
  const p = pane({ extensions: [ext("a", { version: "v1" })] });
  const steps: [string, ExtensionInfo, boolean][] = [
    ["turned on", dev(100, "v1"), false],
    ["saved", dev(100, "v2"), false],
    ["reloaded", dev(200, "v2"), true],
    ["saved again", dev(200, "v3"), false],
    ["reloaded again, nothing saved since", dev(300, "v3"), true],
    ["turned off, nothing saved since", ext("a", { version: "v3" }), false],
    ["turned on again", dev(400, "v3"), false],
    ["saved", dev(400, "v4"), false],
    ["turned off with a save no reload showed", ext("a", { version: "v4" }), true],
    ["approved", ext("a", { version: "v5" }), true],
  ];
  await tick();
  await p.say("a", { label: "A" });
  for (const [what, info, another] of steps) {
    const [asked, version] = [p.asked.length, p.lane.tabs()[0]!.version];
    p.setExtensions([info]);
    await tick();
    assert.equal(p.asked.length - asked, another ? 1 : 0, what);
    if (another) await p.say("a", { label: "A" });
    assert.equal(p.lane.tabs()[0]!.version !== version, another, what);
  }
  p.dispose();
});

test("an extension that asks to be read again is asked again, about this session only", async () => {
  const p = pane({ extensions: [ext("a"), ext("b")] });
  await tick();
  for (const id of ["a", "b"]) await p.say(id, { label: id });
  noteReadAgain({ type: "extension_read_again", extension: "a", place: "session-tab", session: "another" });
  noteReadAgain({ type: "extension_read_again", extension: "b", place: "session-tab", session: "s1" });
  await new Promise((r) => setTimeout(r, READ_AGAIN_SETTLE_MS + 50));
  assert.deepEqual(p.asked.map((x) => x.id), ["a", "b", "b"]);
  await p.say("b", {});
  assert.deepEqual(p.labels(), ["a"]);
  p.dispose();
});

test("after the page was cut off, each running extension is asked once: a request lost meanwhile isn't", async () => {
  const p = pane({ extensions: [ext("a"), ext("b"), ext("down", { status: "down" })] });
  await tick();
  for (const id of ["a", "b"]) await p.say(id, { label: id });
  noteReadAgainGap();
  await tick();
  assert.deepEqual(p.asked.map((x) => x.id), ["a", "b", "a", "b"]);
  await p.say("a", { label: "a new" });
  assert.deepEqual(p.labels(), ["a new", "b"]);
  p.dispose();
  noteReadAgainGap();
  assert.equal(p.asked.length, 4, "a closed pane asks nothing");
});

describe("where the session works", () => {
  type Row = { cwd: string; project?: { projectId: string; projectName: string } };
  type Projects = { id: string; name: string; root: string }[];
  /** What the tab's page would be told, in order, over a project list each read of which the test answers. */
  const place = (first?: Row) => {
    const reads: { answer(p: Projects): void; fail(): void }[] = [];
    const told: string[] = [];
    const [row, setRow] = solid.createSignal(first);
    const dispose = solid.createRoot((d) => {
      const at = createSessionTabPlace(row as never, () => new Promise((answer, reject) => reads.push({ answer, fail: () => reject(new Error("no")) })));
      solid.createEffect(() => void told.push(`${at().folder} ${at().project}`));
      return d;
    });
    return { reads, told, setRow, dispose };
  };
  const shop = { id: "prj_1", name: "Shop", root: "/w/shop" };

  test("a project list that never answers, or can't be read, holds nothing back; one that does adds the project", async () => {
    const p = place({ cwd: "/w/shop/deep" });
    assert.deepEqual(p.told, ["/w/shop/deep null"], "at once");
    await tick();
    assert.equal(p.told.length, 1);
    p.reads[0]!.answer([shop]);
    await tick();
    assert.deepEqual(p.told, ["/w/shop/deep null", "/w/shop/deep /w/shop"]);
    p.dispose();
    const q = place({ cwd: "/w/shop" });
    q.reads[0]!.fail();
    await tick();
    assert.deepEqual(q.told, ["/w/shop null"]);
    q.dispose();
  });

  test("a session that joins the list late, then moves: each told once it is known; a list refresh that changes nothing says nothing", async () => {
    const p = place();
    assert.deepEqual([p.told, p.reads.length], [["null null"], 0]);
    p.setRow({ cwd: "/w/shop" });
    p.reads[0]!.answer([shop]);
    await tick();
    p.setRow({ cwd: "/w/shop" });
    await tick();
    assert.deepEqual([p.told, p.reads.length], [["null null", "/w/shop null", "/w/shop /w/shop"], 1]);
    // A worktree outside the root, whose project only the row knows, registered since the list was read.
    p.setRow({ cwd: "/w/other", project: { projectId: "prj_2", projectName: "Other" } });
    p.reads.at(-1)!.answer([shop, { id: "prj_2", name: "Other", root: "/repos/other" }]);
    await tick();
    assert.equal(p.told.at(-1), "/w/other /repos/other");
    p.dispose();
  });
});

describe("what takes a tab away", () => {
  const withTab = async () => {
    const p = pane({ extensions: [ext("a")] });
    await tick();
    await p.say("a", { label: "A", route: "one" });
    assert.deepEqual(p.labels(), ["A"]);
    return p;
  };

  test("a miss on a later question keeps it, a new answer renames it in place, {} takes it", async () => {
    const p = await withTab();
    p.lane.ask("a");
    await p.say("a", { label: "<b>" });
    assert.deepEqual(p.labels(), ["A"]);
    p.lane.ask("a");
    await p.say("a", { label: "A 2" });
    assert.deepEqual(p.labels(), ["A 2"]);
    p.lane.ask("a");
    await p.say("a", {});
    assert.deepEqual(p.labels(), []);
    assert.equal(p.lane.pending("ext:a"), false);
    p.dispose();
  });

  test("gone from the list, Changed, no page, or no longer naming the place: out; back only with a new answer", async () => {
    for (const next of [[], [ext("a", { changed: true })], [ext("a", { page: false })], [ext("a", { offers: { screens: ["card"] } })]] as ExtensionInfo[][]) {
      const p = await withTab();
      p.setExtensions(next);
      await tick();
      assert.deepEqual(p.labels(), [], JSON.stringify(next));
      p.setExtensions([ext("a")]);
      await tick();
      assert.deepEqual(p.labels(), []);
      assert.equal(p.asked.length, 2, "asked again");
      await p.say("a", { label: "A" });
      assert.deepEqual(p.labels(), ["A"]);
      p.dispose();
    }
  });

  test("a program that only stops answering leaves an open tab as it is", async () => {
    const p = await withTab();
    p.setExtensions([ext("a", { status: "down" })]);
    await tick();
    assert.deepEqual(p.labels(), ["A"]);
    assert.equal(p.lane.ask("a"), false, "it isn't asked while down");
    p.dispose();
  });

  test("Hide in Session Pane: out at once and not asked; Show asks again", async () => {
    const p = await withTab();
    p.policy.setOff("a", true);
    await tick();
    assert.deepEqual(p.labels(), []);
    assert.equal(p.lane.ask("a"), false);
    assert.equal(p.asked.length, 1);
    p.policy.setOff("a", false);
    await tick();
    assert.equal(p.asked.length, 2);
    await p.say("a", { label: "A" });
    assert.deepEqual(p.labels(), ["A"]);
    p.dispose();
  });

  test("three misses in a row, each kind of them, mute it: its tab goes and it isn't asked", async () => {
    const p = await withTab();
    const misses: [unknown, number][] = [["not json", 200], [{ error: "no" }, 500], [{ label: "Big", pad: "x".repeat(SESSION_TAB_ANSWER_MAX_BYTES) }, 200]];
    assert.equal(misses.length, MUTE_AFTER);
    for (const [body, status] of misses) {
      assert.deepEqual(p.labels(), ["A"]);
      assert.equal(p.lane.ask("a"), true);
      await p.say("a", body, status);
    }
    assert.equal(p.policy.isMuted("a"), true);
    assert.deepEqual(p.labels(), []);
    assert.equal(p.lane.ask("a"), false);
    p.dispose();
  });

  test("no answer in time is a miss, and the wait for it ends", async () => {
    const p = pane({ extensions: [ext("slow")], timeoutMs: 20 });
    await tick();
    assert.equal(p.lane.pending("ext:slow"), true);
    for (let i = 0; i < 200 && p.lane.pending("ext:slow"); i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(p.lane.pending("ext:slow"), false);
    assert.deepEqual(p.labels(), []);
    assert.equal(p.warned.length, 1);
    await p.say("slow", { label: "Too late" });
    assert.deepEqual(p.labels(), [], "an answer after the limit is dropped");
    p.dispose();
  });

  test("closing the pane while a question is out counts against nobody", async () => {
    const p = pane({ extensions: [ext("a")] });
    await tick();
    p.dispose();
    await p.say("a", "not json");
    assert.deepEqual(p.warned, []);
  });
});

describe("openExtensionTab", () => {
  test("opens the pane of the chat on screen, or the one named, on that tab, with its route", () => {
    const opened: string[] = [];
    let current: string | null = "/s/one.jsonl";
    door.openExtensionTab("notes", "x");
    assert.equal(door.extensionTabOpening(), null, "before App says how, nothing");
    const off = door.setExtensionTabHost({ current: () => current, detailsAt: (path, tab) => void opened.push(`${path} ${tab}`) });
    door.openExtensionTab("notes", "row/7");
    assert.deepEqual(door.extensionTabOpening(), { path: "/s/one.jsonl", extension: "notes", route: "row/7" });
    door.openExtensionTab("notes", null, "/s/two.jsonl");
    assert.deepEqual(door.extensionTabOpening(), { path: "/s/two.jsonl", extension: "notes", route: null });
    door.openExtensionTab("notes", "x y?<b>");
    assert.equal(door.extensionTabOpening()?.route, null, "a route outside the page's alphabet is no route");
    door.extensionTabTaken();
    current = null;
    door.openExtensionTab("notes");
    assert.equal(door.extensionTabOpening(), null, "no chat on screen: nothing");
    assert.deepEqual(opened, ["/s/one.jsonl ext:notes", "/s/two.jsonl ext:notes", "/s/one.jsonl ext:notes"]);
    off();
  });
});
