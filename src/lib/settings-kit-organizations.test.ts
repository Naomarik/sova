// Settings → Hand-off defaults (tab id organizations) on the Settings kit: its one staged form over two routes
// (src/lib/settings-forms/organizations.ts) driven through createForm over a fake server of the two, its page
// (src/lib/settings-pages/organizations.ts) string-rendered by the kit's PageView (src/components/form/page.tsx) for
// its sections, hints and the photo limits' wait, and the Project Assistant's warning and price
// (src/lib/organizations-assistant.ts). Every parity item of the screen is checked by the generated R1 render test
// (src/lib/settings-kit-r1-organizations.test.ts); each setting's edges and save by R2's (settings-r2-organizations).
// R6: over 2 s cold (2.9 s under load): the cause is Solid's SSR compile of the screen's module tree on a fresh checkout;
// later runs reuse .cache/settings-kit-ssr by content hash (1.2 s).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MB, type BatonSettings } from "../../shared/baton";
import type { FactBinding, FormBinding, Transport } from "../../shared/settings-kit";
import { ORGANIZATIONS } from "../../shared/settings/organizations";
import type { ModelInfo } from "../../shared/protocol";
import { cacheModelPolicy, EMPTY_POLICY } from "./model-policy";
import { loadModels } from "./models";
import { assistantWarning, PRICE_READ_FAILED, priceDraft, readAssistantPrice, UNSAVED_PRICE } from "./organizations-assistant";
import { ORGANIZATIONS_FORM } from "./settings-forms/organizations";
import { PAGE } from "./settings-pages/organizations";
import { plainCells } from "./settings-kit/cells";
import { createFact, type FactHandle } from "./settings-kit/facts";
import { createForm } from "./settings-kit/form";
import { compileSsr, elementsOf, loadR1Screen, textOf } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

const { renderToString } = await import("solid-js/web");
const { PageView, words, views, rowDrawers } = await loadR1Screen("organizations", {
  component: new URL("../components/BatonSettings.tsx", import.meta.url),
  words: "ORGANIZATIONS_WORDS",
  views: "ORGANIZATIONS_VIEWS",
  rowDrawers: "ORGANIZATIONS_ROW_DRAWERS",
});

type Fail = { route: "baton" | "assistant"; status: number; error: string };
/** The two routes: the hand-off settings (whole) and the Project Assistant's default; `fail` refuses one route's write. */
function server(init: Partial<BatonSettings> = {}) {
  const s = {
    file: { messagesMax: 60, photos: { enabled: true, perMessage: 4, maxBytes: 5 * MB, perConversation: 40 }, files: { maxBytes: 25 * MB }, ...init } as BatonSettings,
    assistant: (init.assistant ?? null) as BatonSettings["assistant"],
    puts: [] as string[],
    fail: null as Fail | null,
  };
  const t: Transport = async (path, req) => {
    const route = path === "/api/baton/settings" ? "baton" : path === "/api/settings/project-assistant" ? "assistant" : null;
    if (!route) return new Response("no route", { status: 404 });
    if (req?.method === "PUT") {
      const body = JSON.parse(String(req.body));
      s.puts.push(`${route} ${JSON.stringify(body)}`);
      if (s.fail?.route === route) return Response.json({ error: s.fail.error }, { status: s.fail.status });
      if (route === "baton") s.file = { ...body };
      else s.assistant = body.assistant ? { ...body.assistant, price: { input: 3, output: 15 } } : null;
      if (route === "assistant") return Response.json({ assistant: s.assistant });
    }
    return Response.json({ ...s.file, assistant: s.assistant });
  };
  return { s, t };
}

async function loaded(init?: Partial<BatonSettings>) {
  const { s, t } = server(init);
  const form = createForm(ORGANIZATIONS_FORM, t, plainCells);
  await form.load();
  return { s, t, form };
}

test("one form: sizes read and written in bytes, typed in MB; only the route that changed is written", async () => {
  const { s, form } = await loaded({ assistant: { model: "zai/glm-5.3", thinking: "high", price: { input: 1, output: 2 } } });
  assert.equal(form.field("organizations.photo-mb").text(), "5", "5 MB typed as 5");
  assert.deepEqual(form.field("organizations.assistant-model").value(), { model: "zai/glm-5.3", thinking: "high" }, "the pick without its price");
  form.field("organizations.photo-mb").input("7");
  form.field("organizations.messages-max").input("45");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.puts, [`baton {"messagesMax":45,"photos":{"enabled":true,"perMessage":4,"maxBytes":${7 * MB},"perConversation":40},"files":{"maxBytes":${25 * MB}}}`]);
  for (const read of ["saved", "value"] as const)
    assert.deepEqual(form.field("organizations.assistant-model")[read](), { model: "zai/glm-5.3", thinking: "high" }, `a limits-only save keeps the default (${read})`);
  s.puts.length = 0;
  form.field("organizations.assistant-model").pick({ model: "zai/glm-5.3", thinking: "low" });
  await form.save();
  assert.deepEqual(s.puts, ['assistant {"assistant":{"model":"zai/glm-5.3","thinking":"low"}}'], "the default alone: its own route, never the hand-off file");
  assert.ok(!form.dirty());
  s.puts.length = 0;
  form.field("organizations.assistant-model").pick(null);
  await form.save();
  assert.deepEqual(s.puts, ['assistant {"assistant":null}'], "clearing the default sends null");
});

test("a refusal keeps the edits in the server's words; the limits landing and the default not is a partial save", async () => {
  const { s, form } = await loaded();
  s.fail = { route: "assistant", status: 400, error: "Unknown thinking level." };
  form.field("organizations.file-mb").input("10");
  form.field("organizations.assistant-model").pick({ model: "zai/glm-5.3", thinking: "high" });
  const out = await form.save();
  assert.deepEqual(out, { status: "refused", message: "Unknown thinking level.", setting: "organizations.assistant-model", partial: true, http: 400 });
  assert.equal(s.file.files.maxBytes, 10 * MB, "the limits landed");
  assert.ok(!form.field("organizations.file-mb").dirty() && form.field("organizations.assistant-model").dirty(), "what landed is no longer an edit; the default is");
  s.fail = { route: "baton", status: 500, error: "disk full" };
  form.field("organizations.messages-max").input("70");
  const alone = await form.save();
  assert.equal(alone.status, "failed");
  assert.deepEqual(s.puts.slice(-1), ['baton {"messagesMax":70,"photos":{"enabled":true,"perMessage":4,"maxBytes":5242880,"perConversation":40},"files":{"maxBytes":10485760}}'], "the default isn't sent after the limits failed");
  assert.equal(form.error()?.partial, false, "nothing was written: not partial");
});

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
/** The price fact as the screen makes it (src/components/BatonSettings.tsx), over the test's server and form. */
const priceOf = (t: Transport, form: FormBinding<any>): FactBinding =>
  createFact(ORGANIZATIONS["organizations.assistant-price"], readAssistantPrice, t, plainCells, {
    draft: priceDraft(form.field("organizations.assistant-model")),
    failed: PRICE_READ_FAILED,
  });
const render = (form: FormBinding<any>, price: FactBinding) =>
  html(() => PageView({ page: PAGE, forms: [form], words, views, rowDrawers, facts: { "organizations.assistant-price": price } } as never));

test("the sections are J's, in order; the intro and every hint are today's, each box's range included", async () => {
  const { t, form } = await loaded();
  const out = render(form, priceOf(t, form));
  assert.deepEqual([...out.matchAll(/data-section="([^"]+)"/g)].map((m) => m[1]), ["messages-and-files", "photos", "project-assistant"]);
  assert.deepEqual([...out.matchAll(/<h3 class="form-title"[^>]*>([^<]+)</g)].map((m) => m[1]), ["Messages and files", "Photos", "Project Assistant"]);
  for (const words of [
    "How many messages a hand-off session takes in, from everyone, before it comes back to you. A session can set its own when you start it, and you can extend one that reaches its limit.",
    "New sessions only; sessions already started keep theirs.",
    "1–25. Applies to gathering sessions that take files, from the next upload.",
    "Applies to every gathering session on this host, from its next message.",
    "1–8",
    "1–10",
    "1–200",
    "Every organization uses it unless it picks its own.",
  ]) {
    assert.ok(out.includes(words), words);
  }
  assert.ok(!/Session message limit|Allow photos|Longest edge|For chats you hand to someone else|Stored in/.test(out), "none of J's sample words");
});

test("photos off: the three limits wait with the declared reason, their values kept; the message limit and file box don't", async () => {
  const { t, form } = await loaded({ photos: { enabled: false, perMessage: 6, maxBytes: 8 * MB, perConversation: 90 } });
  const out = render(form, priceOf(t, form));
  for (const [id, value] of [["organizations.photos-per-message", "6"], ["organizations.photo-mb", "8"], ["organizations.photos-per-conversation", "90"]] as const) {
    const box = new RegExp(`<input[^>]*id="setting-${id.replace(".", "\\.")}"[^>]*>`).exec(out)?.[0] ?? "";
    assert.match(box, /\sdisabled/, `${id} waits`);
    assert.match(box, new RegExp(`value="${value}"`), `${id} keeps ${value}`);
  }
  assert.equal(out.split("Turn on People can send photos first.").length - 1, 3, "each says why");
  for (const id of ["organizations.messages-max", "organizations.file-mb"]) {
    assert.doesNotMatch(new RegExp(`<input[^>]*id="setting-${id.replace(".", "\\.")}"[^>]*>`).exec(out)?.[0] ?? "x disabled", /\sdisabled/, `${id} is free`);
  }
});

test("the default's warning: today's three sentences in today's order, none without a list or a pick", async () => {
  const model = (ref: string, input: ModelInfo["input"]): ModelInfo => ({ ref, provider: ref.split("/")[0]!, id: ref.split("/")[1]!, favorite: false, thinkingLevels: ["off"], input }) as ModelInfo;
  assert.equal(assistantWarning("zai/glm-5.3"), null, "no list read yet: nothing said");
  await loadModels(async () => [model("anthropic/claude-opus-5-5", ["text", "image"]), model("zai/glm-5.3", ["text"]), model("zai/glm-off", ["text"])]);
  // Off and blind at once: off is said, the first in today's order.
  cacheModelPolicy({ ...EMPTY_POLICY, disabledModels: ["anthropic/claude-opus-5-5", "zai/glm-off"] });
  assert.equal(assistantWarning(null), null);
  assert.equal(assistantWarning("x/gone"), "This host can't run this model: organizations that follow it aren't ready.");
  assert.equal(assistantWarning("anthropic/claude-opus-5-5"), "Settings → Models turned this model off: organizations that follow it aren't ready.");
  assert.equal(assistantWarning("zai/glm-off"), "Settings → Models turned this model off: organizations that follow it aren't ready.");
  assert.equal(assistantWarning("zai/glm-5.3"), "This model can't see photos: owners who follow it won't get an attach button.");
  cacheModelPolicy(EMPTY_POLICY);
  assert.equal(assistantWarning("anthropic/claude-opus-5-5"), null, "on and seeing: nothing said");
});

test("the default's price: the saved pick's line from the route; a changed pick says it shows once saved", async () => {
  const { t, form } = await loaded({ assistant: { model: "zai/glm-5.3", price: { input: 1, output: 2 } } });
  const price = priceOf(t, form);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(price.text(), "$1 in / $2 out per million tokens");
  form.field("organizations.assistant-model").pick({ model: "zai/glm-5.3", thinking: "high" });
  assert.equal(price.text(), UNSAVED_PRICE);
  assert.ok(render(form, price).includes(UNSAVED_PRICE), "drawn in the fact's row");
  form.discard();
  assert.equal(price.text(), "$1 in / $2 out per million tokens");
  const none = await loaded();
  assert.equal(await readAssistantPrice(none.t), null, "no default: no price line");
});

// ── The screen's own views and facts in each state ──────────────────────────
// The warning view and the price fact are the component's own (ORGANIZATIONS_VIEWS, ORGANIZATIONS_FACTS), over its own
// form (baton-settings-draft.ts organizationsForm) and the model list and Models policy they read, all from one SSR
// graph, with a fake server behind fetch (the page's transport). Each state is put through that form, and its words
// must be inside their marks. The price read again after a save is the component's effect, which an SSR render doesn't
// run: src/lib/organizations-price-open.browser.test.ts proves it.

/** The screen's module graph with the singletons its views and facts read, compiled once for Solid's SSR build. */
async function ownScreen() {
  const ROOT = fileURLToPath(new URL("../..", import.meta.url));
  const dir = join(ROOT, ".cache", "settings-kit-ssr");
  mkdirSync(dir, { recursive: true });
  const rel = (url: string) => {
    const r = relative(dir, fileURLToPath(new URL(url, import.meta.url)));
    return JSON.stringify(r.startsWith(".") ? r : `./${r}`);
  };
  const text = [
    `export { PageView } from ${rel("../components/form/page.tsx")};`,
    `export * as screen from ${rel("../components/BatonSettings.tsx")};`,
    `export { organizationsForm } from ${rel("./baton-settings-draft.ts")};`,
    `export { loadModels } from ${rel("./models.ts")};`,
    `export { cacheModelPolicy, EMPTY_POLICY } from ${rel("./model-policy.ts")};`,
    `export { chooseProvider } from ${rel("../components/form/model-row.tsx")};`,
    "",
  ].join("\n");
  const entry = join(dir, `entry-organizations-own-${createHash("sha1").update(text).digest("hex").slice(0, 8)}.tsx`);
  writeFileSync(entry, text);
  return (await import(pathToFileURL(compileSsr(entry)).href)) as {
    PageView: (props: unknown) => unknown;
    screen: { ORGANIZATIONS_WORDS: unknown; ORGANIZATIONS_VIEWS: unknown; ORGANIZATIONS_FACTS: { "organizations.assistant-price": FactHandle }; ORGANIZATIONS_ROW_DRAWERS: unknown };
    organizationsForm: FormBinding<any>;
    loadModels: typeof loadModels;
    cacheModelPolicy: typeof cacheModelPolicy;
    EMPTY_POLICY: typeof EMPTY_POLICY;
    chooseProvider: (field: unknown, provider: string) => string | null;
  };
}

test("the screen's own warning and price say each state's words inside their marks: a blind pick, one the list lacks, one Models turned off, a changed pick, after a save", async () => {
  const own = await ownScreen();
  const { s, t } = server({ assistant: { model: "anthropic/claude-opus-5-5", price: { input: 5, output: 25 } } });
  const realFetch = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) => t(String(input), init)) as typeof fetch;
  try {
    const model = (ref: string, input: ModelInfo["input"]): ModelInfo => ({ ref, provider: ref.split("/")[0]!, id: ref.split("/")[1]!, favorite: false, thinkingLevels: ["off"], input }) as ModelInfo;
    await own.loadModels(async () => [model("anthropic/claude-opus-5-5", ["text", "image"]), model("zai/glm-5.3", ["text"]), model("zai/glm-off", ["text", "image"])]);
    own.cacheModelPolicy({ ...own.EMPTY_POLICY, disabledModels: ["zai/glm-off"] });
    const form = own.organizationsForm;
    const price = own.screen.ORGANIZATIONS_FACTS["organizations.assistant-price"];
    await form.load();
    await price.reload();
    const draw = () =>
      html(() => own.PageView({ page: PAGE, forms: [form], words: own.screen.ORGANIZATIONS_WORDS, views: own.screen.ORGANIZATIONS_VIEWS, rowDrawers: own.screen.ORGANIZATIONS_ROW_DRAWERS, facts: own.screen.ORGANIZATIONS_FACTS }));
    const said = (mark: string) => elementsOf(draw(), mark).map(textOf).join(" ").replace(/\s+/g, " ").trim();
    const WARNING = "organizations.assistant-model#warning";
    const PRICE = "organizations.assistant-price";
    const pickModel = (ref: string) => form.field("organizations.assistant-model").pick({ model: ref } as never);

    assert.equal(said(WARNING), "", "the saved default sees photos and is on: no warning");
    assert.match(said(PRICE), /\$5 in \/ \$25 out per million tokens/, "the saved default's price");

    pickModel("zai/glm-5.3");
    assert.match(said(WARNING), /This model can't see photos: owners who follow it won't get an attach button\./, "a blind pick (ORG-021)");
    assert.match(said(PRICE), /Its price shows once saved\./, "a changed pick (ORG-018)");
    assert.doesNotMatch(said(PRICE), /\$5 in/, "never the saved pick's price beside it");

    pickModel("x/gone");
    assert.match(said(WARNING), /This host can't run this model: organizations that follow it aren't ready\./, "a pick the list lacks (ORG-019)");

    pickModel("zai/glm-off");
    assert.match(said(WARNING), /Settings → Models turned this model off: organizations that follow it aren't ready\./, "a pick Models turned off (ORG-020)");

    pickModel("zai/glm-5.3");
    assert.deepEqual(await form.save(), { status: "saved", notes: [] });
    assert.equal(s.assistant?.model, "zai/glm-5.3");
    assert.match(said(WARNING), /This model can't see photos/, "after the save the saved blind pick still warns");
    assert.doesNotMatch(said(PRICE), /Its price shows once saved\./, "after the save the pick is no draft");
    await price.reload(); // the component's effect on the saved pick (proven in organizations-price-open.browser.test.ts)
    assert.match(said(PRICE), /\$3 in \/ \$15 out per million tokens/, "after the save, the saved pick's price");
  } finally {
    globalThis.fetch = realFetch;
    own.cacheModelPolicy(own.EMPTY_POLICY);
  }
});

test("changing only the Provider stages nothing: Save Changes keeps the saved default (desk 2 B5)", async () => {
  const own = await ownScreen();
  const { s, t } = server({ assistant: { model: "anthropic/claude-opus-5-5", thinking: "high", price: { input: 5, output: 25 } } });
  const realFetch = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) => t(String(input), init)) as typeof fetch;
  try {
    const model = (ref: string): ModelInfo => ({ ref, provider: ref.split("/")[0]!, id: ref.split("/")[1]!, favorite: false, thinkingLevels: ["off", "high"], input: ["text", "image"] }) as ModelInfo;
    await own.loadModels(async () => [model("anthropic/claude-opus-5-5"), model("zai/glm-5.3")]);
    const form = own.organizationsForm;
    await form.load();
    const field = form.field("organizations.assistant-model");
    assert.equal(own.chooseProvider(field, "zai"), "zai", "the row browses the other provider's models");
    assert.deepEqual(field.value(), { model: "anthropic/claude-opus-5-5", thinking: "high" }, "the value stays as saved");
    assert.ok(!field.dirty() && !form.dirty(), "a provider alone is no edit");
    form.field("organizations.messages-max").input("70");
    assert.deepEqual(await form.save(), { status: "saved", notes: [] });
    assert.ok(!s.puts.some((p) => p.startsWith("assistant ")), `the default's route isn't written: ${JSON.stringify(s.puts)}`);
    assert.equal(s.assistant?.model, "anthropic/claude-opus-5-5", "the saved default is kept");
    assert.equal(own.chooseProvider(field, "anthropic"), null, "the saved model's own provider: nothing to browse");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a failed price read says the screen's words in the price row, never the server's text (Kit item 58)", async () => {
  const own = await ownScreen();
  const realFetch = globalThis.fetch;
  const RAW = "EACCES: permission denied, open '/srv/sova/baton-settings.json'";
  globalThis.fetch = (async () => Response.json({ error: RAW }, { status: 500 })) as typeof fetch;
  try {
    const price = own.screen.ORGANIZATIONS_FACTS["organizations.assistant-price"];
    await price.reload();
    const out = html(() => own.PageView({ page: PAGE, forms: [own.organizationsForm], words: own.screen.ORGANIZATIONS_WORDS, views: own.screen.ORGANIZATIONS_VIEWS, rowDrawers: own.screen.ORGANIZATIONS_ROW_DRAWERS, facts: own.screen.ORGANIZATIONS_FACTS }));
    const row = elementsOf(out, "organizations.assistant-price").map(textOf).join(" ");
    assert.match(row, new RegExp(PRICE_READ_FAILED.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "the row says the screen's words");
    assert.ok(!out.includes("EACCES") && !out.includes("/srv/sova"), "the server's own text is never drawn");
  } finally {
    globalThis.fetch = realFetch;
  }
});
