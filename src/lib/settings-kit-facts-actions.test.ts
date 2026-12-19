// Run: pnpm test -- src/lib/settings-kit-facts-actions.test.ts
// The one makers of a FactBinding and an ActionBinding (src/lib/settings-kit/facts.ts, actions.ts),
// DOM-free over plain cells, and PageView drawing a page's fact and button items through the kit's
// FactRow and ButtonRow (src/components/form/page.tsx, rendered with Solid's SSR build).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page, SaveOutcome, Transport } from "../../shared/settings-kit";
import { SETTINGS } from "../../shared/settings/index";
import { createAction } from "./settings-kit/actions";
import { plainCells } from "./settings-kit/cells";
import { createFact } from "./settings-kit/facts";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const { PageView } = await importSsr(new URL("../components/form/page.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const okTransport: Transport = async () => Response.json({});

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
  const fact = createFact(version, read, t, plainCells);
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
  assert.equal(fact.error(), "The server isn't reachable.");
  fail = null;
  answer = "v0.43.0 · def5678";
  await fact.reload();
  assert.equal(fact.error(), null, "a later good read clears the error");
  assert.equal(fact.text(), "v0.43.0 · def5678");
});

test("createFact: a read that answers after a newer reload is ignored", async () => {
  const pending: ((s: string | null) => void)[] = [];
  const read = () => new Promise<string | null>((resolve) => pending.push(resolve));
  const fact = createFact(SETTINGS["general.version"], read, okTransport, plainCells);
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
    asked.push(q);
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
    asked.push(q);
    return false;
  });
  assert.deepEqual(asked, ["Remove the login “Laptop”? Its saved sign-in is deleted."]);
  assert.deepEqual(declined, { status: "skipped", why: "clean" });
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
  const fact = createFact(factDecl, async () => "~/sova/chats", okTransport, plainCells);
  await fact.reload();
  const action = createAction(SETTINGS["general.check-now"], async () => ({ status: "saved", notes: [] }), okTransport, plainCells);
  const out = html(() =>
    PageView({
      page,
      forms: [],
      words: { readFailed: "Couldn't read the settings." },
      facts: { "general.chats-folder": fact },
      actions: { "general.check-now": action },
    }),
  );
  assert.match(out, /data-section="probe"/);
  assert.match(out, /data-item="general\.chats-folder"/);
  assert.match(out, /<span class="field-label">Chats folder<\/span>/);
  assert.match(out, /<span class="fact-value">~\/sova\/chats<\/span>/);
  assert.match(out, /Where chats live\./);
  assert.match(out, /<button[^>]*type="button"[^>]*class="button"[^>]*data-item="general\.check-now"[^>]*>Check Now<\/button>/);
  assert.match(out, /Asks Sova about updates now\./);
  assert.doesNotMatch(out, /Reading…|field-error/);
});

test("PageView: a fact still reading says Reading…, a failed one says why, and an unbound fact or button throws", async () => {
  let release!: (s: string | null) => void;
  let pending = new Promise<string | null>((resolve) => (release = resolve));
  const fact = createFact(SETTINGS["general.chats-folder"], () => pending, okTransport, plainCells);
  const action = createAction(SETTINGS["general.check-now"], async () => ({ status: "saved", notes: [] }), okTransport, plainCells);
  const loading = html(() =>
    PageView({ page, forms: [], words: { readFailed: "x" }, facts: { "general.chats-folder": fact }, actions: { "general.check-now": action } }),
  );
  assert.match(loading, /Reading…/);
  release("~/sova/chats");
  await new Promise((r) => setTimeout(r, 0));
  pending = Promise.resolve("~/sova/chats");
  const loaded = html(() =>
    PageView({ page, forms: [], words: { readFailed: "x" }, facts: { "general.chats-folder": fact }, actions: { "general.check-now": action } }),
  );
  assert.match(loaded, /<span class="fact-value">~\/sova\/chats<\/span>/);

  const broken = createFact(SETTINGS["general.chats-folder"], async () => {
    throw new Error("Couldn't read the chats folder.");
  }, okTransport, plainCells);
  await broken.reload();
  const failedOut = html(() =>
    PageView({ page, forms: [], words: { readFailed: "x" }, facts: { "general.chats-folder": broken }, actions: { "general.check-now": action } }),
  );
  assert.match(failedOut, /<span class="field-error" role="alert">Couldn't read the chats folder\.<\/span>/);
  assert.throws(
    () => html(() => PageView({ page, forms: [], words: { readFailed: "x" }, actions: { "general.check-now": action } })),
    /general's page draws the fact general\.chats-folder, which the screen doesn't bind/,
  );
  assert.throws(
    () => html(() => PageView({ page, forms: [], words: { readFailed: "x" }, facts: { "general.chats-folder": fact } })),
    /general's page draws the button general\.check-now, which the screen doesn't bind/,
  );
});
