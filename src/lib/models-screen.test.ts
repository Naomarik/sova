// Run: pnpm test -- src/lib/models-screen.test.ts
// Settings → Models through its one live factory and the real screen (Kit's PageView over ModelsSettings' own views,
// editors, words, actions and row drawers): desk 6 M1 (both check statuses cleared on open: a failed re-read shows
// today's load-error words and Try Again, never the last visit's status), M2 (a policy read failure draws the policy
// banner alone — no search, no false count/empty — and the screen recovers on Try Again; limits-only keeps its own
// banner), S2 (addition #16's account words drawn on the groups, silent when their reads failed), and S4 (rendering
// ModelsPanel wires PageView's editors — dropping editors throws — with views and forms).
// Time (R6): 1-3 s fresh at load 30-70 (under the 5 s ceiling); cause: importing Kit's PageView and the screen's
// component through the shared SSR compiler (r1.test.helper compileSsr, cached on disk by content) plus the plain
// live factory, plain cells and a fake server.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL, fileURLToPath } from "node:url";
import type { ClaudeAccountsInfo, FireworksCheckStatus, ModelCheckStatus, ModelInfo, ProviderKeysInfo } from "../../shared/protocol";
import type { ProviderLimitsInfo } from "../../shared/provider-limits";
import type { Transport } from "../../shared/settings-kit";
import { createModelsLive } from "./models-live";
import { instructionSpec, modelOffSpec, providerOffSpec } from "./models-parts";
import { modelsLiveState, resetModelsState } from "./models-state";
import { PAGE } from "./settings-pages/models";
import { plainCells } from "./settings-kit/cells";
import { compileSsr, loadR1Screen } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

const { renderToString } = (await import("solid-js/web")) as { renderToString: (f: () => unknown) => string };
const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const NOW = 1_700_000_000_000;
const MODEL: ModelInfo = { ref: "ollama-cloud/known", provider: "ollama-cloud", id: "known", favorite: false, thinkingLevels: ["off"] };
const POLICY = { disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] };
// Fireworks is named by the limits file, so its group is listed even while its check status is unknown/failed.
const LIMITS: ProviderLimitsInfo = { limits: { zai: 5, "ollama-cloud": 10, fireworks: 3 }, defaults: { zai: 5, "ollama-cloud": 10 }, stored: false, lowered: {}, min: 1, max: 999, file: "/home/proof/limits.json" };
const CHECK = (over: Partial<ModelCheckStatus> = {}): ModelCheckStatus => ({ provider: "ollama-cloud", enabled: true, checking: false, newModels: [], ...over });
const FW = (over: Partial<FireworksCheckStatus> = {}): FireworksCheckStatus => ({ provider: "fireworks", enabled: true, checking: false, hasKey: true, models: [], ...over });
const KEYS: ProviderKeysInfo = {
  rows: [
    { provider: "zai", name: "Z.ai", tab: "zai", saved: true, source: "saved", envSet: false, status: "refused", checkable: true, providerEnabled: true },
    { provider: "ollama-cloud", name: "Ollama Cloud", tab: "ollama-cloud", saved: false, source: "none", envSet: false, status: "nokey", checkable: true, providerEnabled: true },
  ],
  others: [],
  revealAllowed: false,
  meshSharesLogins: false,
  signIns: { claude: true, openai: false },
};
const CLAUDE: ClaudeAccountsInfo = {
  device: { id: "local", label: "This device" },
  logins: [{ id: "default", identity: { email: "proof@example.com" }, enabled: true, standing: { state: "ready" }, signedIn: true }],
  elsewhere: [],
  flow: null,
};

function fakeServer() {
  const s = {
    calls: [] as { method: string; path: string }[],
    policyFail: null as { status: number; error: string } | null,
    limitsFail: null as { status: number; error: string } | null,
    instructions: {} as Record<string, { main?: string; subagents?: string }>,
    instructionsFail: null as { status: number; error: string } | null,
    modelsFail: null as { status: number; error: string } | null,
    checkFail: null as { status: number; error: string } | null,
    fireworksGetFail: null as { status: number; error: string } | null,
    keysFail: null as { status: number; error: string } | null,
    claudeFail: null as { status: number; error: string } | null,
    fireworksGet: FW(),
    check: CHECK(),
    models: [MODEL],
  };
  const json = (body: unknown, status = 200) => Response.json(body, { status });
  const t: Transport = async (path, req) => {
    const method = req?.method ?? "GET";
    s.calls.push({ method, path });
    const body = req?.body ? (JSON.parse(String(req.body)) as unknown) : undefined;
    if (path === "/api/settings/models") {
      if (method === "PUT") return json(body);
      return s.policyFail ? json({ error: s.policyFail.error }, s.policyFail.status) : json(POLICY);
    }
    if (path === "/api/settings/provider-limits") {
      if (method === "PUT") return json(LIMITS);
      return s.limitsFail ? json({ error: s.limitsFail.error }, s.limitsFail.status) : json(LIMITS);
    }
    if (path === "/api/settings/model-instructions") {
      return s.instructionsFail ? json({ error: s.instructionsFail.error }, s.instructionsFail.status) : json({ models: s.instructions });
    }
    if (path === "/api/models") return s.modelsFail ? json({ error: s.modelsFail.error }, s.modelsFail.status) : json(s.models);
    if (path === "/api/settings/models/check") return s.checkFail ? json({ error: s.checkFail.error }, s.checkFail.status) : json(s.check);
    if (path === "/api/settings/models/check/fireworks") {
      if (method === "POST") return json(s.fireworksGet);
      return s.fireworksGetFail ? json({ error: s.fireworksGetFail.error }, s.fireworksGetFail.status) : json(s.fireworksGet);
    }
    if (path === "/api/settings/accounts/keys") return s.keysFail ? json({ error: s.keysFail.error }, s.keysFail.status) : json(KEYS);
    if (path === "/api/claude/accounts") return s.claudeFail ? json({ error: s.claudeFail.error }, s.claudeFail.status) : json(CLAUDE);
    return json({ error: "no route" }, 404);
  };
  return { s, t };
}

const PART_ARGS = {
  component: new URL("../components/ModelsSettings.tsx", import.meta.url),
  helper: new URL("./models-r1.test.helper.tsx", import.meta.url),
  words: "MODELS_WORDS",
  views: "MODELS_VIEWS",
  editors: "MODELS_EDITORS",
  actions: "MODELS_ACTIONS",
  options: "MODELS_FORM_OPTIONS",
  rowDrawers: "MODELS_ROW_DRAWERS",
  states: "MODELS_STATES",
} as const;
const loaded = await loadR1Screen("models", PART_ARGS as never);
const ModelsModule = (await import(pathToFileURL(compileSsr(fileURLToPath(PART_ARGS.component))).href)) as {
  ModelsPanel: (props: Record<string, never>) => unknown;
  MODELS_WORDS: unknown;
  modelsWords(failed: () => readonly string[]): unknown;
  MODELS_VIEWS: Record<string, unknown>;
  MODELS_EDITORS: Record<string, unknown>;
  MODELS_ACTIONS: Record<string, unknown>;
  MODELS_ROW_DRAWERS: unknown;
};

function makeLive(t: Transport) {
  return createModelsLive({ transport: t, cells: plainCells, join: () => {}, now: () => NOW, setTimer: () => 0, clearTimer: () => {} });
}

function render(live: ReturnType<typeof makeLive>): string {
  return html(() =>
    (loaded.PageView as unknown as (p: Record<string, unknown>) => unknown)({
      page: PAGE,
      forms: [live.policyForm, live.limitsForm, live.instructionsForm],
      words: ModelsModule.modelsWords(() => [live.policyForm, live.limitsForm, live.instructionsForm].filter((f) => f.loadError() !== null).map((f) => f.label)),
      views: loaded.views,
      editors: loaded.editors,
      actions: loaded.actions,
      rowDrawers: loaded.rowDrawers,
    }),
  );
}

const until = async (cond: () => boolean): Promise<void> => {
  for (let i = 0; i < 500 && !cond(); i++) await new Promise((r) => setTimeout(r, 1));
  assert.ok(cond(), "the condition came true");
};

test("M1: both check statuses clear on open — a failed Fireworks/Ollama re-read shows today's load-error words and Try Again, never the last visit's status", async () => {
  resetModelsState();
  const { s, t } = fakeServer();
  s.fireworksGet = FW({ checkedAt: NOW - 60_000, models: [] });
  s.check = CHECK({ last: { at: NOW - 60_000, ok: true, added: [], retired: [], key: { result: "accepted" } } });
  const live = makeLive(t);
  await live.open();
  const first = render(live);
  assert.match(first, /This key can use no models/, "first visit draws the Fireworks status line");
  assert.match(first, /data-item="models\.check-fireworks"/, "first visit draws Fireworks' Check Now");
  assert.match(first, /data-item="models\.ollama-check"/, "first visit draws Ollama Cloud's check row");
  assert.match(first, /class="models-account">Key refused</, "first visit draws Accounts' account words (addition #16)");
  assert.match(first, /class="models-account">Ready</, "first visit draws Claude Code's account word");

  live.close();
  s.fireworksGetFail = { status: 500, error: "fw down raw" };
  s.checkFail = { status: 500, error: "ollama down raw" };
  s.keysFail = { status: 500, error: "keys down raw" };
  s.claudeFail = { status: 500, error: "claude down raw" };
  await live.open();
  assert.equal(modelsLiveState.fireworks(), null, "the last visit's Fireworks status is gone");
  assert.equal(modelsLiveState.fireworksLoadError(), "fw down raw");
  assert.equal(modelsLiveState.check(), null, "the last visit's Ollama check is gone");
  const second = render(live);
  assert.match(second, /Couldn't load Fireworks' last check: fw down raw\./, "today's load-error line");
  assert.match(second, /data-item="models\.check-fireworks#try-again"/, "Try Again replaces Check Now");
  assert.match(second, />Try Again</);
  assert.ok(!second.includes("This key can use no models"), "no stale Fireworks status line");
  assert.ok(!second.includes('data-item="models.check-fireworks"'), "no Check Now over a failed load");
  assert.ok(!second.includes('data-item="models.ollama-check"'), "no Ollama check row when its read failed");
  assert.match(second, /Claude Code workers/, "the Claude Code group still draws its count/note");
  assert.ok(!second.includes('class="models-account"'), "no stale account words when Accounts' reads failed");
});

test("M2: a policy read failure draws the policy banner alone (no search, no count/empty) and recovers on Try Again; limits-only keeps its own banner", async () => {
  // Policy and limits both failed (the desk's outage).
  resetModelsState();
  const all = fakeServer();
  all.s.policyFail = { status: 503, error: "EACCES /secret/places/models.file" };
  all.s.limitsFail = { status: 503, error: "EACCES /secret/places/limits.file" };
  const liveAll = makeLive(all.t);
  await liveAll.open();
  const both = render(liveAll);
  assert.equal((both.match(/data-item="frame:models#load-error"/g) ?? []).length, 1, "exactly one page banner");
  assert.match(both, /Couldn't read the model policy/, "today's policy title");
  // Kit 151: the policy read covers the limits read, so only the policy sentence shows (master SettingsDialog.tsx:813-827).
  assert.match(both, /The list below may not match the server\. Nothing was changed\./);
  assert.ok(!both.includes("The At once fields are off until they load"), "the covered limits sentence is not joined");
  assert.equal((both.match(/Nothing was changed\./g) ?? []).length, 1, "one unchanged sentence, never doubled");
  assert.ok(!both.includes("EACCES"), "no raw server text");
  assert.ok(!both.includes('data-item="frame:models#search"'), "no search box under the policy banner");
  assert.ok(!both.includes('data-item="models.list#count"'), "no false count status");
  assert.ok(!both.includes("0 models"), "no false zero count or empty line");
  assert.ok(!both.includes('data-item="models.list#columns"'), "no At once/column head under the policy banner");
  assert.ok(!both.includes('data-item="models.request-limits"'), "no limits editor under the policy banner");

  // Policy only failed: the policy banner and its single sentence, no search/count.
  resetModelsState();
  const one = fakeServer();
  one.s.policyFail = { status: 503, error: "policy unavailable raw" };
  const live = makeLive(one.t);
  await live.open();
  const failed = render(live);
  assert.match(failed, /Couldn't read the model policy/);
  assert.match(failed, /The list below may not match the server\. Nothing was changed\./);
  assert.ok(!failed.includes("The At once fields are off until they load"), "the limits sentence isn't joined when limits read fine");
  assert.ok(!failed.includes("policy unavailable raw"), "no raw server text");
  assert.ok(!failed.includes('data-item="frame:models#search"'), "no search box");
  assert.ok(!failed.includes('data-item="models.list#count"'), "no false count");

  // Recovery without a remount: heal, press Kit's failed-read Try Again (load on failed forms), re-render the same
  // live screen — the banner goes and the search box, count and editor return.
  one.s.policyFail = null;
  for (const f of [live.policyForm, live.limitsForm]) if (f.loadError() !== null) void f.load();
  await until(
    () =>
      live.policyForm.loaded() &&
      live.limitsForm.loaded() &&
      modelsLiveState.models() !== null &&
      modelsLiveState.check() !== null &&
      modelsLiveState.fireworks() !== null,
  );
  const recovered = render(live);
  assert.ok(!recovered.includes('data-item="frame:models#load-error"'), "the banner cleared");
  assert.match(recovered, /data-item="frame:models#search"/, "the search box is back");
  assert.match(recovered, /1 model with credentials on this machine\./, "the count is back");
  assert.match(recovered, /data-item="models.list#columns"/, "the list is back");

  // Limits only failed: its own banner, the policy list still drawn (master SettingsDialog.tsx:1022-1033).
  resetModelsState();
  const lim = fakeServer();
  lim.s.limitsFail = { status: 503, error: "limits unavailable raw" };
  const liveLim = makeLive(lim.t);
  await liveLim.open();
  const limitsOnly = render(liveLim);
  assert.equal((limitsOnly.match(/data-item="frame:models#load-error"/g) ?? []).length, 1, "one page banner");
  assert.match(limitsOnly, /Couldn't load the request limits\./);
  assert.match(limitsOnly, /The At once fields are off until they load\. Nothing was changed\./);
  assert.ok(!limitsOnly.includes("Couldn't read the model policy"), "the policy title is not used when only the limits read failed");
  assert.ok(!limitsOnly.includes("The list below may not match the server"), "the policy sentence is not shown");
  assert.ok(!limitsOnly.includes("limits unavailable raw"), "no raw server text");
  assert.match(limitsOnly, /data-item="frame:models#search"/, "the search box stays when only the limits read failed");
  assert.match(limitsOnly, /1 model with credentials on this machine\./, "the count stays");
  assert.match(limitsOnly, /data-item="models.list#columns"/, "the list stays");
});

test("S2 addition #16: the account words are drawn on the groups from the two reads (and only then)", async () => {
  resetModelsState();
  const { t } = fakeServer();
  const live = makeLive(t);
  await live.open();
  const out = render(live);
  assert.match(out, /class="models-account">Ready</, "Claude Code's ready word");
  assert.match(out, /class="models-account">Key refused</, "Z.ai's key chip word");
  assert.match(out, /class="models-account">No key</, "the no-key provider's word");
  // With the two reads failed the words are absent (silent), never a broken or stale word.
  live.close();
  resetModelsState();
  const failed = fakeServer();
  failed.s.keysFail = { status: 500, error: "keys down" };
  failed.s.claudeFail = { status: 500, error: "claude down" };
  const live2 = makeLive(failed.t);
  await live2.open();
  const silent = render(live2);
  assert.ok(!silent.includes('class="models-account"'), "no account words when the reads failed");
  assert.ok(!silent.includes("keys down") && !silent.includes("claude down"), "no raw read error drawn");
});

test("the search is a view-only local control (data-local and its why): filtering writes nothing, changes no draft and dirties no form", async () => {
  resetModelsState();
  const { s, t } = fakeServer();
  const live = makeLive(t);
  await live.open();
  const before = render(live);
  assert.match(before, /<input[^>]*data-local="Search models and providers"/, "the search input carries its data-local local-control name");
  assert.match(before, /1 model with credentials on this machine\./);
  const policySaved = live.policyForm.field("models.providers-off" as never).saved();
  const limitsSaved = live.limitsForm.field("models.request-limits" as never).saved();
  s.calls.length = 0;
  live.source.setQuery("known");
  const filtered = render(live);
  assert.match(filtered, /1 of 1 model match\./, "the query narrows the view's count");
  assert.match(filtered, /<input[^>]*value="known"/, "the input shows the view's query");
  assert.equal(s.calls.length, 0, "filtering sends no request (no write, no read)");
  assert.equal(live.policyForm.dirty(), false, "the policy draft is not dirty");
  assert.equal(live.limitsForm.dirty(), false, "the limits draft is not dirty");
  assert.deepEqual(live.policyForm.field("models.providers-off" as never).value(), policySaved, "no policy value changed");
  assert.deepEqual(live.limitsForm.field("models.request-limits" as never).value(), limitsSaved, "no limits value changed");
  assert.equal(live.policyForm.error(), null);
  assert.equal(live.limitsForm.error(), null);
  assert.equal(live.policyForm.saving(), false);
  assert.equal(live.limitsForm.saving(), false);
  live.source.setQuery("");
  assert.match(render(live), /1 model with credentials on this machine\./);
});

/** What a person reads in one marked element, tags out. */
const wordsOf = (out: string, open: RegExp): string => {
  const at = out.search(open);
  assert.ok(at >= 0, `${open} is drawn`);
  return out.slice(at, out.indexOf("</li>", at)).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
};

test("Instructions: a model's row has the button and says which texts it has, closed and with its model or provider off; provider rows and Claude Code have none", async () => {
  resetModelsState();
  const { s, t } = fakeServer();
  s.instructions = { "ollama-cloud/known": { main: "Answer in Dutch.", subagents: "Report files first." } };
  const live = makeLive(t);
  await live.open();
  live.source.toggleProvider("ollama-cloud");
  const row = () => wordsOf(render(live), /<li class="models-row models-model-row"/);
  const closed = render(live);
  assert.equal((closed.match(/data-item="models\.instructions#open"/g) ?? []).length, 1, "1 model listed, 1 button: none on a provider's row or Claude Code's");
  assert.match(closed, /aria-label="Instructions for ollama-cloud\/known" aria-expanded="false"/);
  assert.match(row(), /Main chat Subagents Instructions/);
  assert.ok(!closed.includes("<textarea"), "closed, no box is drawn");

  // Off, for everyone or for subagents: the button and the texts stay.
  live.policyForm.part("models.providers-off" as never, providerOffSpec("ollama-cloud") as never).pick(false);
  live.source.toggleInstructions("ollama-cloud/known");
  const off = render(live);
  assert.match(off, /Off · 1 model/);
  assert.match(off, /aria-expanded="true" aria-controls="models-instructions-ollama-cloud%2Fknown"/);
  const boxes = off.match(/<textarea[^>]*>/g) ?? [];
  assert.equal(boxes.length, 2);
  assert.ok(!boxes.some((b) => /\sdisabled/.test(b)), "a model that is off keeps its boxes usable");

  // White space alone is no text: the mark goes with the text.
  live.instructionsForm.part("models.instructions" as never, instructionSpec("ollama-cloud/known", "main") as never).input("  \n ");
  live.source.toggleInstructions("ollama-cloud/known");
  assert.match(row(), /known Subagents Changed Instructions/, "closed with an unsaved change, the row says so");
});

test("Instructions: a model id with a space keeps its button on its boxes, and each box on its hint, its sentence and its count", async () => {
  resetModelsState();
  const { s, t } = fakeServer();
  const ref = "ollama-cloud/my model";
  s.models = [{ ...MODEL, ref, id: "my model" }];
  const live = makeLive(t);
  await live.open();
  live.source.toggleProvider("ollama-cloud");
  live.source.toggleInstructions(ref);
  live.instructionsForm.part("models.instructions" as never, instructionSpec(ref, "main") as never).input("x".repeat(8_001));
  const out = render(live);
  const named = (tag: string, attr: string): string[] => {
    const ids = new RegExp(`${attr}="([^"]*)"`).exec(tag)?.[1]?.split(/\s+/) ?? [];
    return ids.map((id) => {
      const at = out.indexOf(`id="${id}"`);
      assert.ok(at >= 0, `${attr} names ${id}, which is drawn`);
      return out.slice(at, at + 400).replace(/^[^>]*>/, "").replace(/<[^>]*>/g, "");
    });
  };
  assert.equal(named(/<button[^>]*aria-label="Instructions for ollama-cloud\/my model"[^>]*>/.exec(out)![0], "aria-controls").length, 1);
  const said = named(/<textarea[^>]*>/.exec(out)![0], "aria-describedby").join("\n");
  assert.match(said, /Added last to what your own chats on this model are told/);
  assert.match(said, /ollama-cloud\/my model's Main chat instructions can be at most 8,000 characters\./);
  assert.match(said, /8,001 \/ 8,000/);
});

test("Instructions: a Fireworks model's button, boxes, group and sentence say the name its row and switches do, two alike told apart; every other model's say provider/id, and ids on the page keep the full one", async () => {
  resetModelsState();
  const { s, t } = fakeServer();
  const PLAIN = "ollama-cloud/known";
  const at = (id: string) => `fireworks/accounts/fireworks/${id}`;
  const names: [ref: string, name: string][] = [
    [at("routers/glm-5p3-flash-us"), "GLM 5.3 Flash (US)"],
    [at("models/glm-5p3"), "GLM 5.3 · models/glm-5p3"],
    [at("routers/glm-5p3"), "GLM 5.3 · routers/glm-5p3"],
    [PLAIN, PLAIN],
  ];
  s.models = names.map(([ref]) => ({ ...MODEL, ref, provider: ref.split("/")[0]!, id: ref.slice(ref.indexOf("/") + 1) }));
  const live = makeLive(t);
  await live.open();
  for (const p of ["fireworks", "ollama-cloud"]) live.source.toggleProvider(p);
  for (const [ref] of names) live.source.toggleInstructions(ref);
  // Drawn once, as the page is before anyone types: the boxes are the screen's own bindings.
  render(live);
  for (const [ref] of names) live.instructionsForm.part("models.instructions" as never, instructionSpec(ref, "main") as never).input("x".repeat(8_001));
  const out = render(live);
  for (const [ref, name] of names) {
    const row = out.split('<li class="models-row models-model-row"').find((r) => r.includes(`title="${ref}"`))!;
    assert.ok(row, `${ref}'s row is drawn, its full id in the title`);
    assert.ok(row.includes(`Enable ${name}<`), `its switch says ${name}`);
    assert.equal(row.split(`aria-label="Instructions for ${name}"`).length - 1, 2, `the button and the group say ${name}`);
    const text = row.replace(/<[^>]*>/g, "");
    for (const which of ["Main chat", "Subagents"]) assert.ok(text.includes(`${which} instructions for ${name}`), `the ${which} box says ${name}`);
    assert.ok(text.includes(`${name}'s Main chat instructions can be at most 8,000 characters.`), `the sentence says ${name}`);
    assert.ok(row.includes(`id="models-instructions-${encodeURIComponent(ref)}"`));
    if (name !== ref) assert.ok(!text.includes("accounts/") && !/aria-label="[^"]*accounts\//.test(row), "no long id is read or shown");
  }
});

test("Instructions: open boxes and typed text outlive a search that hides their row", async () => {
  resetModelsState();
  const { t } = fakeServer();
  const live = makeLive(t);
  await live.open();
  live.source.toggleProvider("ollama-cloud");
  live.source.toggleInstructions("ollama-cloud/known");
  const main = live.instructionsForm.part("models.instructions" as never, instructionSpec("ollama-cloud/known", "main") as never);
  main.input("Answer in Dutch.");
  live.source.setQuery("nothing-by-this-name");
  assert.ok(!render(live).includes("<textarea"), "the search hides the row");
  assert.equal(live.instructionsForm.dirty(), true);
  live.source.setQuery("");
  const back = render(live);
  assert.equal((back.match(/<textarea/g) ?? []).length, 2, "still open");
  assert.match(back, /<textarea[^>]*value="Answer in Dutch\."/);
});

test("Instructions that can't be read: their banner, their boxes off, and the switches and limits still drawn, usable and saved", async () => {
  resetModelsState();
  const { s, t } = fakeServer();
  s.instructionsFail = { status: 409, error: "raw words about a file" };
  const live = makeLive(t);
  await live.open();
  live.source.toggleProvider("ollama-cloud");
  live.source.toggleInstructions("ollama-cloud/known");
  const out = render(live);
  assert.match(out, /Couldn't load the model instructions\./);
  assert.match(out, /The Instructions boxes are off until they load\. Nothing was changed\./);
  assert.ok(!out.includes("raw words"), "no raw server text");
  assert.ok((out.match(/<textarea[^>]*>/g) ?? []).every((b) => /\sdisabled/.test(b)), "nothing can be typed over a file that wasn't read");
  const known = live.policyForm.part("models.models-off" as never, modelOffSpec("ollama-cloud/known", "known") as never);
  assert.equal(known.disabled(), null);
  known.pick(false);
  s.calls.length = 0;
  assert.equal((await live.policyForm.save()).status, "saved");
  assert.deepEqual(s.calls.map((c) => `${c.method} ${c.path}`), ["GET /api/settings/models", "PUT /api/settings/models"]);

  // The limits too: the one banner names what failed, never the policy, which was read.
  s.limitsFail = { status: 500, error: "limits raw" };
  live.close();
  const two = makeLive(t);
  await two.open();
  const both = render(two);
  assert.match(both, /Couldn't load the request limits and the model instructions\./);
  assert.ok(!both.includes("Couldn't read the model policy"));
  assert.equal((both.match(/The At once fields and the Instructions boxes are off until they load\. Nothing was changed\./g) ?? []).length, 1, "said once");
  assert.equal((both.match(/Nothing was changed/g) ?? []).length, 1, "and nothing beside it");
});

test("S4 wiring: rendering ModelsPanel hands PageView its forms, words, views and editors (dropping editors throws)", () => {
  resetModelsState();
  const out = html(() => ModelsModule.ModelsPanel({}));
  assert.match(out, /data-item="frame:models#form"/, "PageView drew the page");
  assert.match(out, /data-item="frame:models#intro"/, "the page and its words reached PageView");
  assert.match(out, /What may be used, here and in the terminal/, "the screen's intro words");
  assert.match(out, /data-item="frame:models#search"/, "the screen's search view reached PageView");
  assert.match(out, /class="editor-host" data-editor="providers"/, "the screen's providers editor reached PageView (a missing editors prop throws here)");
  assert.match(out, /data-item="frame:models#loading"/, "its forms are the live screen's forms (reading now)");
});
