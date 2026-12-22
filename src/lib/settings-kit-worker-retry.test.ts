// Run: pnpm test -- src/lib/settings-kit-worker-retry.test.ts
// Item 173: two getter-freezing bugs in the worker row (model-worker.tsx) and the same audit over the kit's drawers.
// (a) liveFailed tested `live[0].error === true`, but a failed resource's error is the Error object: the row's own
// live read failure never drew or cleared its couldn't-check banner. (b) the rows spread `...props` into
// ModelRowShell, freezing the optionsFailed / retryOptions getters PageView's drawer passes, so a page offer's
// couldn't-check banner never appeared or cleared on Check Again; the fold drawer spread `...props`, freezing its
// reactive where words. All fixed (mergeProps/getters); each DOM test through the shim.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DelegateOptions, WorkerChoice } from "../../shared/protocol";
import type { ModelRefPick } from "../../shared/settings-kit";
import type { ModelPick } from "../../shared/powers";
import type { OfferRead, PartSpec, RowCopy } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import "./settings-kit/all-declarations.test.helper";
import { createTestDom, createUniversalCompiler, findAll, installTestDom, makeNode, mouseClick, textOf as domText, type DomNode } from "./test-dom-shim.test.helper";

const PH = "profiles.helpers" as const;
type Doc = { planning?: WorkerChoice; chat?: ModelRefPick; pick?: ModelPick };
const PLANNING_PART: PartSpec<Doc, WorkerChoice> = {
  key: "planning",
  label: "Planning",
  kind: "model",
  read: (whole) => whole?.planning ?? { backend: "claude-code", model: "", effort: "" },
  toValue: (whole, planning) => ({ ...(whole ?? {}), planning }),
};
const CHAT_PART: PartSpec<Doc, ModelRefPick> = {
  key: "chat",
  label: "This chat model",
  kind: "model",
  read: (whole) => whole?.chat ?? { model: null, thinking: null },
  toValue: (whole, chat) => ({ ...(whole ?? {}), chat }),
};
const PICK_PART: PartSpec<Doc, ModelPick> = {
  key: "pick",
  label: "Power",
  kind: "model",
  read: (whole) => whole?.pick ?? { model: "openai/gpt-5.2" },
  toValue: (whole, pick) => ({ ...(whole ?? {}), pick }),
};
const noTransport = async () => new Response("{}");

async function partsForm(init: Doc) {
  const state = { doc: init };
  const form = createForm(
    {
      screen: "profiles",
      label: "Profiles",
      save: "staged",
      settings: [PH],
      read: async () => ({ values: { [PH]: state.doc } as never }),
      write: async (_t: unknown, next: unknown) => {
        state.doc = (next as Record<typeof PH, Doc>)[PH];
        return { ok: true, read: { values: { [PH]: state.doc } as never } };
      },
    } as never,
    noTransport as never,
    plainCells,
  );
  await form.load();
  return {
    doc: state.doc,
    planning: form.part(PH, PLANNING_PART as unknown as PartSpec<unknown[], WorkerChoice>),
    chat: form.part(PH, CHAT_PART as unknown as PartSpec<unknown[], ModelRefPick>),
    pick: form.part(PH, PICK_PART as unknown as PartSpec<unknown[], ModelPick>),
  };
}

const BACKENDS = [
  { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high"] },
  { id: "pi" as const, label: "pi", efforts: ["off", "low", "high"] },
];
const OPTIONS: DelegateOptions = {
  backends: [
    { id: "claude-code", label: "Claude Code", models: [{ id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low", "medium", "high"] }] },
    { id: "pi", label: "pi", models: [{ id: "zai/glm-5.3", name: "zai/glm-5.3", efforts: ["off", "low", "high"] }] },
  ],
};
const UNCHECKED = { title: "Couldn't check the models.", body: "The list may be out of date.", retry: "Check Again" };
const tick = async () => {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
};
async function until(ok: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (ok()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`timed out waiting until ${what}`);
}
const realFetch = globalThis.fetch;

/** A fetch stub for the kit's catalogue reads: delegate options (fails while `optionsFail()`), backends, models, policy. */
function mockFetch(optionsFail: () => boolean) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
    if (url === "/api/settings/delegate/options") {
      if (optionsFail()) return Response.json({ error: "The delegate options couldn't be read." }, { status: 500 });
      return Response.json(OPTIONS);
    }
    if (url === "/api/settings/delegate") return Response.json({ backends: BACKENDS });
    if (url === "/api/models") return Response.json([]);
    if (url === "/api/settings/models") return Response.json({ disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] });
    return Response.json({});
  }) as typeof fetch;
}

function mount() {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const root = makeNode(doc, "root");
  doc.setRoot(root);
  const solidUrl = new URL("./solid.js", import.meta.resolve("solid-js")).href;
  const fixtureUrl = compiler.compile(new URL("./settings-kit/model-drawer-fixture.test.helper.tsx", import.meta.url).pathname);
  return Promise.all([import(fixtureUrl), import(compiler.shimUrl), import(solidUrl) as Promise<typeof import("solid-js")>]).then(([fixture, shim, solid]) => ({
    doc,
    root,
    fixture,
    shim,
    solid,
    cleanup: () => {
      restore();
      compiler.dispose();
    },
  }));
}

const bannerOf = (root: DomNode, mark: string) => findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === mark);
const buttonNamed = (root: DomNode, text: string) => findAll(root, (n) => n.kind === "el" && n.tag === "button" && domText(n).trim() === text)[0];

test("item 173 (a): a worker row whose live read fails shows its couldn't-check banner, and Check Again clears it when the read recovers", async () => {
  let fail = true;
  mockFetch(() => fail);
  const fx = await mount();
  try {
    const { planning } = await partsForm({ planning: { backend: "pi", model: "zai/glm-5.3", effort: "low" } });
    const mark = "profiles.helpers#planning#options-unchecked";
    const dispose = fx.shim.render(() => fx.solid.createComponent(fx.fixture.WorkerRowMount, { field: planning, copy: { picker: "worker", unchecked: UNCHECKED } as RowCopy<any> }), fx.root);
    await until(() => bannerOf(fx.root, mark).length > 0, "the live read's failure draws the row's own couldn't-check banner");
    assert.equal(domText(bannerOf(fx.root, mark)[0]!).includes(UNCHECKED.title), true, "the banner says the row's words");
    fail = false;
    const check = buttonNamed(fx.root, "Check Again");
    assert.ok(check, "the banner offers Check Again");
    mouseClick(fx.doc, check!);
    await until(() => bannerOf(fx.root, mark).length === 0, "the recovered live read clears the banner after Check Again");
    dispose();
  } finally {
    globalThis.fetch = realFetch;
    fx.cleanup();
  }
});

test("item 173 (b): a worker row's page offer that fails shows the banner and clears through Check Again (the drawer's getters stay reactive)", async () => {
  mockFetch(() => false);
  const fx = await mount();
  try {
    const { planning } = await partsForm({ planning: { backend: "pi", model: "zai/glm-5.3", effort: "low" } });
    const [failed, setFailed] = fx.solid.createSignal(false);
    const offer: OfferRead = { failed: () => failed(), retry: () => setFailed(false) };
    const mark = "profiles.helpers#planning#options-unchecked";
    const dispose = fx.shim.render(
      () => fx.solid.createComponent(fx.fixture.WorkerRowMount, { field: planning, copy: { picker: "worker", unchecked: UNCHECKED } as RowCopy<any>, offer }),
      fx.root,
    );
    await tick();
    await tick();
    assert.equal(bannerOf(fx.root, mark).length, 0, "no banner while the page offer works");
    setFailed(true);
    await until(() => bannerOf(fx.root, mark).length === 1, "a failing page offer shows the couldn't-check banner");
    mouseClick(fx.doc, buttonNamed(fx.root, "Check Again")!);
    await until(() => bannerOf(fx.root, mark).length === 0, "Check Again runs the offer's retry and the banner clears");
    assert.equal(failed(), false, "retry ran once and the read recovered");
    dispose();
  } finally {
    globalThis.fetch = realFetch;
    fx.cleanup();
  }
});

test("item 173 audit: the ref and pick row drawers keep the page offer's getters reactive too (banner shows when it fails, clears on Check Again)", async () => {
  mockFetch(() => false);
  for (const which of ["ref", "pick"] as const) {
    const fx = await mount();
    try {
      const { chat, pick } = await partsForm({ chat: { model: "openai/gpt-5.2", thinking: "high" }, pick: { model: "openai/gpt-5.2", thinking: "high" } });
      const [failed, setFailed] = fx.solid.createSignal(false);
      const offer: OfferRead = { failed: () => failed(), retry: () => setFailed(false) };
      const mark = `profiles.helpers#${which === "ref" ? "chat" : "pick"}#options-unchecked`;
      const mountProps = { field: which === "ref" ? chat : pick, copy: { picker: which, unchecked: UNCHECKED } as RowCopy<any>, offer };
      const dispose = fx.shim.render(
        () => fx.solid.createComponent(which === "ref" ? fx.fixture.RefRowMount : fx.fixture.PickRowMount, mountProps),
        fx.root,
      );
      await tick();
      await tick();
      assert.equal(bannerOf(fx.root, mark).length, 0, `${which} row: no banner while the offer works`);
      setFailed(true);
      await until(() => bannerOf(fx.root, mark).length === 1, `${which} row: a failing offer shows the banner`);
      mouseClick(fx.doc, buttonNamed(fx.root, "Check Again")!);
      await until(() => bannerOf(fx.root, mark).length === 0, `${which} row: Check Again clears the banner`);
      dispose();
    } finally {
      globalThis.fetch = realFetch;
      fx.cleanup();
    }
  }
});

test("item 173 audit: the fold drawer keeps its reactive where words (a later where update redraws the fold's title)", async () => {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const root = makeNode(doc, "root");
  doc.setRoot(root);
  try {
    const solidUrl = new URL("./solid.js", import.meta.resolve("solid-js")).href;
    const fixtureUrl = compiler.compile(new URL("./settings-kit/model-drawer-fixture.test.helper.tsx", import.meta.url).pathname);
    const [fixture, shim, solid] = await Promise.all([import(fixtureUrl), import(compiler.shimUrl), import(solidUrl) as Promise<typeof import("solid-js")>]);
    const [where, setWhere] = solid.createSignal("This computer");
    const dispose = shim.render(
      () => solid.createComponent(fixture.FoldWhereMount, { get where() { return where(); } }),
      root,
    );
    await tick();
    const scope = () => findAll(root, (n) => n.kind === "el" && String(n.props?.class ?? "").includes("settings-scope"))[0];
    assert.ok(scope(), "the folded section's head is drawn");
    assert.match(domText(scope()!), /This computer/);
    setWhere("Project file");
    await tick();
    await tick();
    assert.match(domText(scope()!), /Project file/, "the fold's where words follow the getter");
    dispose();
  } finally {
    restore();
    compiler.dispose();
  }
});
