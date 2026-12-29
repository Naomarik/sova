// Run: pnpm test -- src/lib/settings-kit-facts-actions.test.ts
// The one makers of a FactBinding and an ActionBinding (src/lib/settings-kit/facts.ts, actions.ts),
// DOM-free over plain cells, and PageView drawing a page's fact and button items through the kit's
// FactRow and ButtonRow (src/components/form/page.tsx, rendered with Solid's SSR build).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ConfirmAnswer, ConfirmOptionAsk, FactBinding, Page, SaveOutcome, Transport } from "../../shared/settings-kit";
import { action as declareAction, setting as declareSetting } from "../../shared/settings/declare";
import { SETTINGS } from "../../shared/settings/index";
import { clearActionConfirms, clearActionErrors, createAction, createActionPart } from "./settings-kit/actions";
import { plainCells } from "./settings-kit/cells";
import { createFact } from "./settings-kit/facts";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const { PageView, endVisit, FACT_ROW_DRAWER, BUTTON_ITEM_DRAWER } = await importSsr(new URL("./settings-kit/page-rows.test.helper.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const FACT_DRAWER = { fact: FACT_ROW_DRAWER, button: BUTTON_ITEM_DRAWER };

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const okTransport: Transport = async () => Response.json({});
const qs = (q: import("../../shared/settings-kit").ConfirmQuestion): string => (typeof q === "string" ? q : q.join("\n"));

// A fact's options are required, and `failed` with them: the kit has no failure words of its own (no kit default).
// @ts-expect-error a fact needs its screen's options
export const factWithoutOptions = createFact(SETTINGS["general.version"], async () => null, okTransport, plainCells);
// @ts-expect-error and its options must say what a failed read says
export const factWithoutWords = createFact(SETTINGS["general.version"], async () => null, okTransport, plainCells, {});

test("createFact: reads through the transport at once, loading until the answer, text or error, reload again", async () => {
  const version = SETTINGS["general.version"];
  let answer: string | null = "v0.42.1 · abc1234";
  let fail: Error | null = null;
  let paths = 0;
  const t: Transport = async (path) => {
    paths++;
    assert.equal(path, "/api/probe/version");
    return Response.json({});
  };
  const read = async (tr: Transport) => {
    await tr("/api/probe/version");
    if (fail) throw fail;
    return answer;
  };
  const fact = createFact(version, read, t, plainCells, { failed: "Couldn't read the version." });
  assert.equal(fact.decl, version);
  assert.equal(fact.loading(), true, "starts loading as it is made");
  await fact.reload();
  assert.equal(paths, 2, "the first read and the reload both went over the transport");
  assert.equal(fact.loading(), false);
  assert.equal(fact.text(), "v0.42.1 · abc1234");
  assert.equal(fact.error(), null);
  answer = null;
  await fact.reload();
  assert.equal(fact.text(), null, "nothing to say is null");
  assert.equal(fact.error(), null);
  fail = new Error("The server isn't reachable.");
  await fact.reload();
  assert.equal(fact.loading(), false);
  assert.equal(fact.error(), "Couldn't read the version.", "the screen's words, never the server's");
  assert.equal(fact.reason(), "The server isn't reachable.");
  fail = null;
  answer = "v0.43.0 · def5678";
  await fact.reload();
  assert.equal(fact.error(), null, "a later good read clears the error");
  assert.equal(fact.text(), "v0.43.0 · def5678");
});

test("createFact: a read that answers after a newer reload is ignored", async () => {
  const pending: ((s: string | null) => void)[] = [];
  const read = () => new Promise<string | null>((resolve) => pending.push(resolve));
  const fact = createFact(SETTINGS["general.version"], read, okTransport, plainCells, { failed: "Couldn't read the version." });
  const second = fact.reload();
  const third = fact.reload();
  assert.equal(pending.length, 3, "the first read and two reloads");
  pending[2]!("newer");
  await third;
  pending[1]!("middle");
  await second;
  pending[0]!("older");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(fact.text(), "newer", "only the newest read lands");
  assert.equal(fact.loading(), false);
});

test("createAction: asks the declaration's own question first; declined runs nothing, accepted runs over the transport and returns its outcome", async () => {
  const decl = SETTINGS["general.move-chats"];
  const runs: string[] = [];
  let outcome: SaveOutcome = { status: "saved", notes: ["Moved."] };
  const action = createAction(decl, async (t) => {
    await t("/api/settings/chats-folder/move");
    runs.push("ran");
    return outcome;
  }, okTransport, plainCells);
  const asked: string[] = [];
  const declined = await action.press(async (q) => {
    asked.push(qs(q));
    return false;
  });
  assert.deepEqual(asked, [decl.confirm], "the declaration's words, as given");
  assert.deepEqual(declined, { status: "skipped", why: "clean" });
  assert.equal(runs.length, 0, "a declined press runs nothing");
  assert.equal(action.error(), null);
  assert.equal(action.disabled(), null);

  const accepted = await action.press(async () => true);
  assert.deepEqual(accepted, { status: "saved", notes: ["Moved."] });
  assert.equal(runs.length, 1);
  assert.equal(action.error(), null);

  outcome = { status: "refused", message: "Chats didn't move.", partial: false, http: 409 };
  const refused = await action.press(async () => true);
  assert.deepEqual(refused, outcome);
  assert.deepEqual(action.error(), { message: "Chats didn't move.", partial: false });
  outcome = { status: "saved", notes: [] };
  await action.press(async () => true);
  assert.equal(action.error(), null, "the next press clears the error");
});

test("createAction: an action with no question runs without asking; a throw is a failure in its words; busy skips; disabled says why", async () => {
  const decl = SETTINGS["general.check-now"];
  let asked = 0;
  const check = createAction(decl, async () => ({ status: "failed", message: "Couldn't check for updates", partial: false }), okTransport, plainCells, {
    disabled: () => "Updates are off on this computer.",
  });
  assert.equal(check.disabled(), "Updates are off on this computer.");
  const failed = await check.press(async () => {
    asked++;
    return true;
  });
  assert.equal(asked, 0, "no question on this declaration: ask is never called");
  assert.deepEqual(failed, { status: "failed", message: "Couldn't check for updates", partial: false });
  assert.deepEqual(check.error(), { message: "Couldn't check for updates", partial: false });

  const thrower = createAction(decl, async () => {
    throw new Error("disk full.");
  }, okTransport, plainCells);
  const out = await thrower.press(async () => true);
  assert.deepEqual(out, { status: "failed", message: "disk full", partial: false });
  assert.deepEqual(thrower.error(), { message: "disk full", partial: false });

  let release!: () => void;
  const slow = createAction(decl, async () => {
    await new Promise<void>((resolve) => (release = resolve));
    return { status: "saved", notes: [] };
  }, okTransport, plainCells);
  const first = slow.press(async () => true);
  await Promise.resolve();
  assert.equal(slow.running(), true);
  assert.deepEqual(await slow.press(async () => true), { status: "skipped", why: "busy" });
  release();
  assert.deepEqual(await first, { status: "saved", notes: [] });
  assert.equal(slow.running(), false);
});

test("item 1: Public links' Turn On acts once with no confirm step: the banner's words are the question", async () => {
  const decl = SETTINGS["public-links.turn-on"];
  assert.equal((decl as { confirm?: string }).confirm, undefined, "no confirm step on the declaration");
  let calls = 0;
  const t: Transport = async (path, init) => {
    calls++;
    assert.equal(path, "/api/public-links/turn-on");
    assert.equal(init?.method, "POST");
    return Response.json({ ok: true });
  };
  const action = createAction(decl, async (tr) => {
    await tr("/api/public-links/turn-on", { method: "POST" });
    return { status: "saved", notes: [] };
  }, t, plainCells);
  let asked = 0;
  const out = await action.press(async () => {
    asked++;
    return true;
  });
  assert.deepEqual(out, { status: "saved", notes: [] });
  assert.equal(asked, 0, "one press asks nothing: the banner above Turn On already states the question");
  assert.equal(calls, 1, "one press sends the request once");
});

test("createAction: a confirmBy declaration needs the screen's question builder; the built words are asked", async () => {
  const decl = SETTINGS["accounts.remove-login"];
  assert.throws(
    () => createAction(decl, async () => ({ status: "saved", notes: [] }), okTransport, plainCells),
    /accounts\.remove-login's question is built by src\/lib\/claude-pool\.ts#removeLoginQuestion: pass question\(\)/,
  );
  const asked: string[] = [];
  const action = createAction(decl, async () => ({ status: "saved", notes: [] }), okTransport, plainCells, {
    question: () => "Remove the login “Laptop”? Its saved sign-in is deleted.",
  });
  const declined = await action.press(async (q) => {
    asked.push(qs(q));
    return false;
  });
  assert.deepEqual(asked, ["Remove the login “Laptop”? Its saved sign-in is deleted."]);
  assert.deepEqual(declined, { status: "skipped", why: "clean" });
});

test("item 122: outreach.reconnect's confirmBy builder asks only a blocked sender, and null acts without asking; outreach.unlink carries its typed-word gate", async () => {
  const decl = SETTINGS["outreach.reconnect"];
  assert.deepEqual((decl as { confirmBy?: unknown }).confirmBy, { module: "src/lib/outreach.ts", name: "blockedReconnectQuestion" });
  assert.deepEqual((SETTINGS["outreach.unlink"] as { confirmGate?: unknown }).confirmGate, { label: "Type UNLINK to confirm", word: "UNLINK", field: "confirm" });
  const mod = (await import("./outreach")) as unknown as {
    blockedReconnectQuestion?: (info: unknown) => readonly string[] | null;
    BLOCKED_RECONNECT_QUESTION: { title: string; body: string };
  };
  const { blockedReconnectQuestion, BLOCKED_RECONNECT_QUESTION } = mod;
  assert.equal(typeof blockedReconnectQuestion, "function", "src/lib/outreach.ts exports blockedReconnectQuestion");
  const info = (state: string) => ({ selected: "local", sender: { state }, unit: undefined });
  const lines = [BLOCKED_RECONNECT_QUESTION.title, BLOCKED_RECONNECT_QUESTION.body];
  assert.deepEqual(blockedReconnectQuestion!(info("blocked")), lines, "a blocked sender asks the warning lines");
  for (const state of ["down", "replaced", "open", "off", "unpaired"]) assert.equal(blockedReconnectQuestion!(info(state)), null, `${state}: no question`);
  // A blocked sender asks the builder's lines; null runs straight through with no confirm opened and nothing asked.
  const ran: string[] = [];
  const run = async () => (ran.push("run"), { status: "saved" as const, notes: [] });
  const blocked = createAction(decl, run, okTransport, plainCells, { question: () => blockedReconnectQuestion!(info("blocked")) });
  const asked: string[] = [];
  const declined = await blocked.press(async (q) => (asked.push(qs(q)), false));
  assert.deepEqual(asked, [`${BLOCKED_RECONNECT_QUESTION.title}\n${BLOCKED_RECONNECT_QUESTION.body}`]);
  assert.deepEqual(declined, { status: "skipped", why: "clean" });
  assert.deepEqual(ran, []);
  const plain = createAction(decl, run, okTransport, plainCells, { question: () => blockedReconnectQuestion!(info("down")) });
  let asks = 0;
  const out = await plain.press(async () => {
    asks++;
    return false;
  });
  assert.deepEqual(out, { status: "saved", notes: [] });
  assert.equal(asks, 0, "null: the builder asks nothing");
  assert.equal(plain.asking(), null, "no confirm opened");
  assert.deepEqual(ran, ["run"], "the press ran straight through");
});

test("Extensions' four confirmBy declarations ask the shared builders' own words (item 55)", async () => {
  const { reviewTitle, removeQuestion } = await import("../../shared/extension-questions");
  const TITLE = "Stand-in";
  const fill = (words: string) => words.replace("{title}", TITLE);
  for (const [id, mode] of [
    ["extensions.add", "install"],
    ["extensions.approve", "approve"],
    ["extensions.choose-folder", "folder"],
  ] as const) {
    const decl = SETTINGS[id];
    assert.deepEqual(decl.confirmBy, { module: "shared/extension-questions.ts", name: "reviewTitle" }, id);
    const built = reviewTitle(mode, TITLE);
    assert.equal(built, fill(decl.confirm!), `${id}: the declared question is the builder's words`);
    const asked: string[] = [];
    // The screen's question is the builder's output, not a literal: the words asked equal what the builder built.
    const action = createAction(decl, async () => ({ status: "saved", notes: [] }), okTransport, plainCells, { question: () => reviewTitle(mode, TITLE) });
    assert.deepEqual(await action.press(async (q) => (asked.push(qs(q)), false)), { status: "skipped", why: "clean" });
    assert.deepEqual(asked, [built], `${id}: the question asked is the builder's own output`);
  }
  const remove = SETTINGS["extensions.remove"];
  assert.deepEqual(remove.confirmBy, { module: "shared/extension-questions.ts", name: "removeQuestion" });
  const built = removeQuestion(TITLE);
  assert.equal(built, fill(remove.confirm!));
  const asked: string[] = [];
  const action = createAction(remove, async () => ({ status: "saved", notes: [] }), okTransport, plainCells, { question: () => removeQuestion(TITLE) });
  await action.press(async (q) => (asked.push(qs(q)), false));
  assert.deepEqual(asked, [built]);
});

test("createAction: a confirm's options are offered with their declared defaults and the run gets each value (a plain boolean means the defaults)", async () => {
  const probe = declareAction({
    id: "extensions.probe-confirm",
    label: "Probe",
    confirm: "Do it?",
    confirmOptions: [
      { key: "delete-data", label: "Also delete its data" },
      { key: "keep-copy", label: "Keep a copy", default: true },
    ],
    effects: [{ context: "extensions", when: "at-once", by: ["server/app.ts"] }],
  });
  const runs: Record<string, boolean | string>[] = [];
  const binding = createAction(probe, async (_t, chosen) => (runs.push({ ...chosen }), { status: "saved", notes: [] }), okTransport, plainCells);
  let askedQ = "";
  let askedOptions: readonly ConfirmOptionAsk[] = [];
  const out = await binding.press(async (q, options) => {
    askedQ = qs(q);
    askedOptions = options;
    return true;
  });
  assert.equal(askedQ, "Do it?");
  assert.deepEqual(
    askedOptions,
    [
      { key: "delete-data", label: "Also delete its data", default: false },
      { key: "keep-copy", label: "Keep a copy", default: true },
    ],
    "each option is offered with a boolean default: off unless declared on",
  );
  assert.deepEqual(out, { status: "saved", notes: [] });
  assert.deepEqual(runs[0], { "delete-data": false, "keep-copy": true }, "a plain yes leaves each option at its default");
  await binding.press(async () => ({ yes: true, options: { "delete-data": true } }));
  assert.deepEqual(runs[1], { "delete-data": true, "keep-copy": true }, "chosen values reach the run; a key left out is its default");
  await binding.press(async () => ({ yes: true, options: { "delete-data": false, "keep-copy": false } }));
  assert.deepEqual(runs[2], { "delete-data": false, "keep-copy": false });
  const before = runs.length;
  assert.deepEqual(await binding.press(async () => ({ yes: false, options: { "delete-data": true } })), { status: "skipped", why: "clean" }, "no: nothing runs");
  assert.equal(runs.length, before);
});

test("desk 2 (a/b): a visit's end clears only the actions the page was given; another page's action and one never given keep their errors", async () => {
  const decl = SETTINGS["general.move-chats"];
  const make = () => createAction(decl, async () => ({ status: "refused", message: "Chats didn't move.", partial: false }), okTransport, plainCells);
  const mine = make();
  const theirs = make();
  const unowned = make();
  for (const a of [mine, theirs, unowned]) assert.equal((await a.press(async () => true)).status, "refused");
  endVisit([], [mine]);
  assert.equal(mine.error(), null, "the page's own action is cleared");
  assert.equal(theirs.error()?.message, "Chats didn't move.", "another page's action keeps its error");
  assert.equal(unowned.error()?.message, "Chats didn't move.", "an action never given to the page keeps its error");
  endVisit([], [theirs]);
  assert.equal(theirs.error(), null, "that page's own visit clears its action");
  assert.equal(unowned.error()?.message, "Chats didn't move.");
});

test("item 92: a visit's end clears an action's error; the next confirm opens clean and asks its question", async () => {
  const decl = SETTINGS["general.move-chats"];
  let asked = 0;
  const action = createAction(decl, async () => ({ status: "refused", message: "Chats didn't move.", partial: false }), okTransport, plainCells);
  assert.equal((await action.press(async () => (asked++, true))).status, "refused");
  assert.deepEqual(action.error(), { message: "Chats didn't move.", partial: false });
  endVisit([], [action]);
  assert.equal(action.error(), null, "the visit's end clears the action's error");
  asked = 0;
  assert.deepEqual(await action.press(async () => (asked++, false)), { status: "skipped", why: "clean" });
  assert.equal(asked, 1, "the next confirm opens clean and asks its question");
  assert.equal(action.error(), null);
});

const page: Page<"general"> = {
  screen: "general",
  sections: [
    {
      id: "probe",
      title: "Probe",
      items: [
        { fact: "general.chats-folder", hint: "Where chats live." },
        { button: "general.check-now", hint: "Asks Sova about updates now." },
      ],
    },
  ],
};

test("PageView draws a page's fact and button items through the kit's rows, with their words and marks", async () => {
  const factDecl = SETTINGS["general.chats-folder"];
  const fact = createFact(factDecl, async () => "~/sova/chats", okTransport, plainCells, { failed: "Couldn't read the chats folder." });
  await fact.reload();
  const action = createAction(SETTINGS["general.check-now"], async () => ({ status: "saved", notes: [] }), okTransport, plainCells);
  const out = html(() =>
    PageView({
      page,
      forms: [],
      words: { readFailed: "Couldn't read the settings." },
      facts: { "general.chats-folder": fact }, rowDrawers: FACT_DRAWER,
      actions: { "general.check-now": action },
    }),
  );
  assert.match(out, /data-section="probe"/);
  assert.match(out, /data-item="general\.chats-folder"/);
  assert.match(out, /<span class="field-label">Chats folder<\/span>/);
  assert.match(out, /<span class="fact-value">~\/sova\/chats<\/span>/);
  assert.match(out, /Where chats live\./);
  assert.match(out, /<div class="field row-button" data-row="general\.check-now" data-item="general\.check-now"[^>]*>[\s\S]*?<button[^>]*type="button"[^>]*class="button"[^>]*>Check Now<\/button>/);
  assert.match(out, /Asks Sova about updates now\./);
  assert.doesNotMatch(out, /Reading…|field-error/);
});

test("PageView: a fact still reading says Reading…, a failed one says its screen's words (never the server's), and an unbound fact or button throws", async () => {
  let release!: (s: string | null) => void;
  let pending = new Promise<string | null>((resolve) => (release = resolve));
  const fact = createFact(SETTINGS["general.chats-folder"], () => pending, okTransport, plainCells, { failed: "Couldn't read the chats folder." });
  const action = createAction(SETTINGS["general.check-now"], async () => ({ status: "saved", notes: [] }), okTransport, plainCells);
  const loading = html(() =>
    PageView({ page, forms: [], words: { readFailed: "x" }, facts: { "general.chats-folder": fact }, rowDrawers: FACT_DRAWER, actions: { "general.check-now": action } }),
  );
  assert.match(loading, /Reading…/);
  release("~/sova/chats");
  await new Promise((r) => setTimeout(r, 0));
  pending = Promise.resolve("~/sova/chats");
  const loaded = html(() =>
    PageView({ page, forms: [], words: { readFailed: "x" }, facts: { "general.chats-folder": fact }, rowDrawers: FACT_DRAWER, actions: { "general.check-now": action } }),
  );
  assert.match(loaded, /<span class="fact-value">~\/sova\/chats<\/span>/);

  const SERVER = "ENOENT: /srv/state/chats-folder.json";
  const throws = async (): Promise<string | null> => {
    throw new Error(SERVER);
  };
  const drawn = (f: ReturnType<typeof createFact>) =>
    html(() => PageView({ page, forms: [], words: { readFailed: "x" }, facts: { "general.chats-folder": f }, rowDrawers: FACT_DRAWER, actions: { "general.check-now": action } }));
  const own = createFact(SETTINGS["general.chats-folder"], throws, okTransport, plainCells, { failed: "Couldn't read the chats folder." });
  await own.reload();
  assert.match(drawn(own), /<span class="field-error" role="alert">Couldn't read the chats folder\.<\/span>/);
  assert.equal(own.reason(), SERVER, "the server's text is kept for a log");
  const other = createFact(SETTINGS["general.chats-folder"], throws, okTransport, plainCells, { failed: "The chats folder couldn't be read." });
  await other.reload();
  assert.match(drawn(other), /<span class="field-error" role="alert">The chats folder couldn't be read\.<\/span>/, "each fact says its own screen's words");
  for (const f of [own, other]) assert.doesNotMatch(drawn(f), /ENOENT/, "the server's text is never drawn");
  assert.throws(
    () => html(() => PageView({ page, forms: [], words: { readFailed: "x" }, actions: { "general.check-now": action } })),
    /general's page draws the fact general\.chats-folder, which the screen doesn't bind/,
  );
  assert.throws(
    () => html(() => PageView({ page, forms: [], words: { readFailed: "x" }, facts: { "general.chats-folder": fact }, rowDrawers: FACT_DRAWER })),
    /general's page draws the button general\.check-now, which the screen doesn't bind/,
  );
  assert.throws(
    () => html(() => PageView({ page, forms: [], words: { readFailed: "x" }, facts: { "general.chats-folder": fact }, actions: { "general.check-now": action } })),
    /PageView needs rowDrawers\.fact for general\.chats-folder/,
  );
});

test("item 11: a fact's or button's visibleWhen is transitive: it is hidden while the declaration its condition names is itself hidden", async () => {
  const { createForm } = await import("./settings-kit/form");
  const { knowDeclarations } = await import("./settings-kit/declarations");
  const toggle = declareSetting<boolean>({
    id: "general.probe-toggle",
    kind: "switch",
    label: "Probe toggle",
    words: ["probe"],
    default: false,
    store: "updates",
    key: "probeToggle",
    save: "staged",
    followers: [{ context: "updates", when: "next-check", by: ["server/updates/manager.ts"] }],
  });
  const mode = declareSetting<"all" | "one">({
    id: "general.probe-mode",
    kind: "choice",
    label: "Probe mode",
    words: ["probe"],
    choices: ["all", "one"],
    default: "all",
    store: "updates",
    key: "probeMode",
    save: "staged",
    visibleWhen: { setting: "general.probe-toggle", equals: true, because: "Turn on Probe toggle first." },
    followers: [{ context: "updates", when: "next-check", by: ["server/updates/manager.ts"] }],
  });
  knowDeclarations({ "general.probe-toggle": toggle, "general.probe-mode": mode });
  const form = createForm(
    {
      screen: "general",
      label: "Probe",
      save: "staged",
      settings: ["general.probe-toggle", "general.probe-mode"],
      read: async () => ({ values: { "general.probe-toggle": false, "general.probe-mode": "all" } }),
      write: async () => ({ ok: false, outcome: "failed", message: "x", partial: false }),
    } as never,
    okTransport,
    plainCells,
  );
  await form.load();
  // The condition's value holds ("all"), but general.probe-mode is hidden (the toggle is off): hidden too.
  const decl = declareAction({
    id: "general.probe-transitive",
    label: "Probe",
    visibleWhen: { setting: "general.probe-mode", equals: "all", because: "Choose All at once first." },
    effects: [{ context: "new-chats", when: "at-once", by: ["server/app.ts"] }],
  });
  knowDeclarations({ "general.probe-transitive": decl });
  const bound = createAction(decl, async () => ({ status: "saved", notes: [] }), okTransport, plainCells);
  const probePage: Page<"general"> = { screen: "general", sections: [{ id: "probe", items: [{ button: "general.probe-transitive" as never }] }] };
  const draw = (f: typeof form) =>
    html(() => PageView({ page: probePage, forms: [f], words: { readFailed: "x" }, actions: { "general.probe-transitive": bound } as never, rowDrawers: FACT_DRAWER }));
  assert.doesNotMatch(draw(form), /general\.probe-transitive/, "hidden while the declaration its condition names is hidden");
  form.field("general.probe-toggle" as never).pick(true as never);
  assert.match(draw(form), /data-item="general\.probe-transitive"/);
});

test("the render check loads a screen's facts (R1Parts.facts), so a page that draws a fact renders it with its mark", async () => {
  const { loadR1Screen } = await import("./settings-kit/r1.test.helper");
  const screen = await loadR1Screen("memory", {
    component: new URL("./settings-kit/r1-facts.test.helper.tsx", import.meta.url),
    words: "FACT_WORDS",
    facts: "FACT_FACTS",
  });
  assert.ok(screen.facts?.["memory.how-it-works"], "the facts export isn't loaded");
  for (let i = 0; i < 50 && screen.facts["memory.how-it-works"]!.loading(); i++) await new Promise((r) => setTimeout(r, 1));
  const factPage: Page<"memory"> = { screen: "memory", sections: [{ id: "how", title: "How memory works", items: [{ fact: "memory.how-it-works" }] }] };
  const out = html(() => screen.PageView({ page: factPage, forms: [], words: screen.words, facts: screen.facts, rowDrawers: FACT_DRAWER }));
  assert.match(out, /data-item="memory\.how-it-works"/);
  assert.match(out, /<span class="fact-value">Kept per chat, in layers\.<\/span>/);
});

test("a fact can read a field's draft: an unsaved pick shows its own price, the saved one the server's", async () => {
  const { bindForTest } = await import("./settings-kit/testing.test.helper");
  const field = await bindForTest("organizations.assistant-model", { stored: { model: "zai/glm-5.3" } });
  const PRICES: Record<string, string> = { "zai/glm-5.3": "$0.60 in, $2.20 out per 1M tokens", "openai/gpt-5.2": "$1.25 in, $10 out per 1M tokens" };
  const priceOfPick = (): string | undefined => {
    if (!field.dirty()) return undefined;
    const pick = field.value() as { model?: string } | null | undefined;
    return pick?.model ? PRICES[pick.model] : undefined;
  };
  // The server prices only what is saved.
  const fact = createFact(SETTINGS["memory.how-it-works"], async () => "Its price shows once saved.", okTransport, plainCells, { draft: priceOfPick, failed: "Couldn't read the price." });
  await fact.reload();
  assert.equal(fact.text(), "Its price shows once saved.", "with no edit, the server's line");
  field.pick({ model: "openai/gpt-5.2" } as never);
  assert.equal(field.dirty(), true);
  assert.equal(fact.text(), "$1.25 in, $10 out per 1M tokens", "an unsaved pick shows its own price");
  assert.equal(fact.loading(), false);
  assert.equal(fact.error(), null);
  field.form.discard();
  assert.equal(fact.text(), "Its price shows once saved.", "discarded, the server's line again");
});

test("the render check loads a screen's buttons (R1Parts.actions), so a page that draws a button renders it with its mark", async () => {
  const { loadR1Screen } = await import("./settings-kit/r1.test.helper");
  const component = new URL("./settings-kit/r1-facts.test.helper.tsx", import.meta.url);
  const screen = await loadR1Screen("general", { component, words: "FACT_WORDS", actions: "FACT_ACTIONS" });
  assert.ok(screen.actions?.["general.check-now"], "the actions export isn't loaded");
  await assert.rejects(() => loadR1Screen("general", { component, words: "FACT_WORDS", actions: "NO_SUCH_ACTIONS" }), /exports no actions "NO_SUCH_ACTIONS"/);
  const buttonPage: Page<"general"> = { screen: "general", sections: [{ id: "updates", title: "Updates", items: [{ button: "general.check-now" }] }] };
  const out = html(() => screen.PageView({ page: buttonPage, forms: [], words: screen.words, actions: screen.actions, rowDrawers: FACT_DRAWER }));
  assert.match(out, /<div class="field row-button" data-row="general\.check-now" data-item="general\.check-now"[^>]*>[\s\S]*?<button[^>]*>Check Now<\/button>/);
});

test("a fact says nothing of its own while its page's read failed: the banner says the screen's own words only, never the server's or the fact's text (items 58, 118)", async () => {
  const { elementsOf, failingFacts, rawOutsideBanner, R1_FACT_RAW, R1_READ_FAILED, formsOver } = await import("./settings-kit/r1.test.helper");
  const { FORMS } = await import("./settings-forms/index");
  const forms = formsOver(FORMS.alignment, { read: "fail" });
  for (const f of forms) await f.load();
  const fact = createFact(SETTINGS["memory.how-it-works"], async () => "Kept per chat, in layers.", okTransport, plainCells, { failed: "Couldn't read how memory works." });
  await fact.reload();
  const factPage: Page<"memory"> = { screen: "memory", sections: [{ id: "how", title: "How memory works", items: [{ fact: "memory.how-it-works" }] }] };
  const draw = (facts: Record<string, FactBinding>) => html(() => PageView({ page: factPage, forms, words: { readFailed: "Couldn't read the memory settings." }, facts, rowDrawers: FACT_DRAWER }));
  const ok = draw({ "memory.how-it-works": fact });
  const failing = draw(failingFacts({ "memory.how-it-works": fact }));
  assert.match(failing, /data-item="frame:memory#load-error"/, "the page's read failed");
  assert.deepEqual(rawOutsideBanner(failing, "memory", [R1_FACT_RAW, R1_READ_FAILED]), []);
  for (const out of [ok, failing]) {
    const row = elementsOf(out, "memory.how-it-works")[0]!;
    assert.doesNotMatch(row, /field-error|Kept per chat|aria-busy/, "the fact row is quiet");
  }
});

test("item 101: createAction fills a declared confirm's {…} template from plain data: a missing key throws, extra keys are ignored, a confirmBy declaration ignores values", async () => {
  const decl = SETTINGS["keyboard.delete-set"];
  assert.match(decl.confirm!, /\{the set and the keys you chose in it\}/);
  let ran = 0;
  const filled = createAction(decl, async () => (ran++, { status: "saved", notes: [] }), okTransport, plainCells, {
    values: { "the set and the keys you chose in it": "Default goes", "a key no template names": "ignored" },
  });
  const asked: string[] = [];
  assert.deepEqual(await filled.press(async (q) => (asked.push(qs(q)), false)), { status: "skipped", why: "clean" });
  assert.deepEqual(asked, ["Default goes away. Your other sets stay."], "the declaration's own words with the value filled");
  assert.equal(ran, 0, "declined runs nothing");
  assert.deepEqual(await filled.press(async (q) => (asked.push(qs(q)), true)), { status: "saved", notes: [] });
  assert.equal(ran, 1);
  // A missing key throws when the binding is made, naming the action and placeholder.
  assert.throws(
    () => createAction(decl, async () => ({ status: "saved", notes: [] }), okTransport, plainCells),
    /settings kit: keyboard\.delete-set's confirm needs a value for \{the set and the keys you chose in it\}: pass values/,
  );
  // One of two placeholders missing: the missing one is named.
  const two = declareAction({ id: "general.probe-fill", label: "Probe", confirm: "First {a}, second {b}.", effects: [{ context: "new-chats", when: "at-once", by: ["server/app.ts"] }] });
  assert.throws(() => createAction(two, async () => ({ status: "saved", notes: [] }), okTransport, plainCells, { values: { a: "A" } }), /\{b\}/);
  const ok = createAction(two, async () => ({ status: "saved", notes: [] }), okTransport, plainCells, { values: { a: "A", b: "B", extra: "ignored" } });
  let twoQ = "";
  await ok.press(async (q) => ((twoQ = qs(q)), false));
  assert.equal(twoQ, "First A, second B.");
  // A confirmBy declaration's words come from question(); values are ignored.
  const by = createAction(SETTINGS["extensions.add"], async () => ({ status: "saved", notes: [] }), okTransport, plainCells, { question: () => "Add X?", values: { title: "ignored" } });
  let byQ = "";
  await by.press(async (q) => ((byQ = qs(q)), false));
  assert.equal(byQ, "Add X?");
});

test("item 110: a typed-word gate asks with its label/word/field; only the exact word (case-sensitive, untrimmed) runs; the typed field reaches run; asking()/typed() clear on open, answer, cancel and the visit's end", async () => {
  const gated = declareAction({
    id: "general.probe-gate",
    label: "Unlink Number",
    confirm: "Unlinking logs this device out. Type UNLINK to confirm.",
    confirmGate: { label: "Type UNLINK to confirm", word: "UNLINK", field: "confirm" },
    effects: [{ context: "new-chats", when: "at-once", by: ["server/app.ts"] }],
  });
  const runs: Record<string, boolean | string>[] = [];
  const binding = createAction(gated, async (_t, chosen) => (runs.push({ ...chosen }), { status: "saved", notes: [] }), okTransport, plainCells);
  assert.equal(binding.asking(), null);
  assert.equal(binding.typed(), "");
  // Opening with a held ask: asking() carries the question and gate; the typed text resets on open; a second press is busy.
  binding.input("stale");
  let resolve!: (a: ConfirmAnswer) => void;
  let seenGate: unknown;
  let typedWhenAsked: string | undefined;
  const first = binding.press(async (q, _options, gate) => {
    seenGate = gate;
    typedWhenAsked = binding.typed();
    assert.equal(qs(q), gated.confirm);
    return new Promise<ConfirmAnswer>((r) => (resolve = r));
  });
  assert.equal(binding.asking()?.question, gated.confirm);
  assert.deepEqual(binding.asking()?.gate, gated.confirmGate);
  assert.deepEqual(seenGate, gated.confirmGate);
  assert.equal(typedWhenAsked, "", "the typed text clears on open");
  assert.deepEqual(await binding.press(async () => true), { status: "skipped", why: "busy" }, "a second press while asking is busy");
  binding.input("UNLINK");
  assert.equal(binding.typed(), "UNLINK");
  resolve({ yes: true, options: {}, typed: "UNLINK" });
  assert.deepEqual(await first, { status: "saved", notes: [] });
  assert.equal(binding.asking(), null, "the answer closes the confirm");
  assert.equal(binding.typed(), "", "the typed text clears on the answer");
  assert.deepEqual(runs, [{ confirm: "UNLINK" }], "the typed word reaches the run under the gate's field");
  // Wrong case, an extra space, empty and a suffix all refuse: the run doesn't happen.
  for (const typed of ["unlink", "UNLINK ", " UNLINK", "", "UNLINK!"]) {
    assert.deepEqual(await binding.press(async () => ({ yes: true, options: {}, typed })), { status: "skipped", why: "invalid" }, `"${typed}" must not run`);
  }
  assert.equal(runs.length, 1, "no refused gate word ran");
  assert.equal(binding.asking(), null);
  assert.equal(binding.typed(), "");
  // A cancel clears asking and typed.
  const cancelled = binding.press(async () => {
    binding.input("UNL");
    return false;
  });
  assert.ok(binding.asking() !== null);
  assert.deepEqual(await cancelled, { status: "skipped", why: "clean" });
  assert.equal(binding.asking(), null);
  assert.equal(binding.typed(), "");
  // The visit's end clears an open confirm and its typed text (item 92's endVisit).
  void binding.press(() => new Promise<ConfirmAnswer>(() => {}));
  assert.ok(binding.asking());
  binding.input("UNLINK");
  endVisit([], [binding]);
  assert.equal(binding.asking(), null, "the visit's end closes the confirm");
  assert.equal(binding.typed(), "", "the visit's end clears the typed text");
});

test("item 52: createActionPart makes a part of a declared action or composite setting from its declared words: its mark, label, question, press, refusal and busy; a key the declaration doesn't list throws", async () => {
  const calls: string[] = [];
  const transport: Transport = async (path) => {
    calls.push(path);
    return Response.json({});
  };
  const base = declareAction({
    id: "general.check-now",
    label: "Check Now",
    effects: [{ context: "page", when: "at-once", by: ["src/x.ts"] }],
    parts: [{ key: "cancel", label: "Cancel" }, { key: "retry", label: "Try Again", confirm: "Try again? {what}" }],
  });
  const settingBase = declareSetting<Record<string, unknown>>({
    id: "decisions.parts-probe",
    kind: "composite",
    label: "Probe",
    default: {},
    store: "decisions",
    key: "parts-probe",
    save: "staged",
    followers: [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] as const,
    parts: [{ key: "entry", label: "Use These Settings" }],
  });
  // A part of an action and a part of a composite setting: the mark is <base id>#<key>, the words the declaration's.
  const cancel = createActionPart(base, "cancel", async (t) => {
    await t("/api/cancel");
    return { status: "saved", notes: [] };
  }, transport, plainCells, { busy: "Canceling…", disabled: () => null });
  assert.equal(cancel.decl.id, "general.check-now#cancel");
  assert.equal(cancel.decl.label, "Cancel");
  assert.equal(cancel.decl.of, base);
  assert.equal(cancel.decl.confirm, undefined);
  assert.equal(cancel.running(), false);
  assert.equal(cancel.error(), null);
  assert.equal(cancel.asking(), null);
  const entry = createActionPart(settingBase, "entry", async () => ({ status: "saved", notes: [] }), transport, plainCells);
  assert.equal(entry.decl.id, "decisions.parts-probe#entry");
  assert.equal(entry.decl.label, "Use These Settings");
  assert.equal(entry.decl.of, settingBase);
  // A key the declaration doesn't list can't be bound.
  assert.throws(() => createActionPart(base, "nope", async () => ({ status: "saved", notes: [] }), transport, plainCells), /general\.check-now#nope is not a declared part of general\.check-now: declare it in its parts/);
  assert.throws(() => createActionPart(settingBase, "revert", async () => ({ status: "saved", notes: [] }), transport, plainCells), /decisions\.parts-probe#revert is not a declared part/);
  // A part with no question runs without asking.
  let asked = 0;
  assert.deepEqual(await cancel.press(async () => {
    asked++;
    return true;
  }), { status: "saved", notes: [] });
  assert.equal(asked, 0, "no question, no ask");
  assert.deepEqual(calls, ["/api/cancel"]);
  // A part with its own question: asked as declared (its {…} filled from values), open while the answer waits, declined sends nothing.
  const retry = createActionPart(base, "retry", async (t) => {
    await t("/api/retry");
    return { status: "saved", notes: [] };
  }, transport, plainCells, { values: { what: "the check" } });
  let seen: string | null = null;
  const declined = retry.press(async (q) => {
    seen = qs(q);
    assert.equal(qs(retry.asking()!.question), "Try again? the check", "asking() holds the open confirm");
    return false;
  });
  assert.deepEqual(await declined, { status: "skipped", why: "clean" });
  assert.equal(seen, "Try again? the check");
  assert.equal(retry.asking(), null, "the answer closes the confirm");
  assert.deepEqual(calls, ["/api/cancel"], "declined runs nothing");
  assert.deepEqual(await retry.press(async () => true), { status: "saved", notes: [] });
  assert.deepEqual(calls, ["/api/cancel", "/api/retry"]);
  // A missing template value throws when the binding is made; a refusal lands on error() and clears at the visit's end or a good run; a throw is a failure in its words.
  assert.throws(() => createActionPart(base, "retry", async () => ({ status: "saved", notes: [] }), transport, plainCells), /general\.check-now#retry's confirm needs a value for \{what\}: pass values/);
  const refusing = createActionPart(base, "cancel", async () => ({ status: "refused", message: "Nothing was canceled.", partial: false }), transport, plainCells);
  assert.deepEqual(await refusing.press(async () => true), { status: "refused", message: "Nothing was canceled.", partial: false });
  assert.deepEqual(refusing.error(), { message: "Nothing was canceled.", partial: false });
  clearActionErrors([refusing]);
  assert.equal(refusing.error(), null, "a visit's end clears the part's refusal");
  const throwing = createActionPart(base, "cancel", async () => {
    throw new Error("The server isn't reachable.");
  }, transport, plainCells);
  assert.deepEqual(await throwing.press(async () => true), { status: "failed", message: "The server isn't reachable", partial: false });
  assert.equal(throwing.error()?.message, "The server isn't reachable");
  // Busy skips a second press while one runs; disabled says why; the visit's end closes an open confirm.
  let release!: () => void;
  const hung = new Promise<void>((r) => (release = r));
  let runs = 0;
  const running = createActionPart(base, "cancel", async () => {
    runs++;
    await hung;
    return { status: "saved", notes: [] };
  }, transport, plainCells, { busy: "Canceling…", disabled: () => "Already canceled." });
  assert.equal(running.disabled(), "Already canceled.");
  const first = running.press(async () => true);
  assert.equal(running.running(), true);
  assert.deepEqual(await running.press(async () => true), { status: "skipped", why: "busy" });
  release();
  assert.deepEqual(await first, { status: "saved", notes: [] });
  assert.equal(runs, 1);
  void retry.press(() => new Promise<ConfirmAnswer>(() => {}));
  assert.ok(retry.asking());
  clearActionConfirms([retry]);
  assert.equal(retry.asking(), null, "the visit's end closes the part's open confirm");
});
