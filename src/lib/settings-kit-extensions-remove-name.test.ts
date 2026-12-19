// Run: pnpm test -- src/lib/settings-kit-extensions-remove-name.test.ts
// Settings → Extensions: every card's Remove and its confirm's Remove are named "Remove <title>" for assistive tech
// (Kit item 82 ButtonRowProps.name), while the visible label stays "Remove"; a test of the rendered screen over the
// screen's own live factory with two extensions (Notes, Tasks), Notes' confirm open.
// Time (R6): the first run in a fresh checkout compiles the screen's TSX for Solid's SSR build (shared kit compile);
// later runs reuse .cache/settings-kit-ssr by content hash.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compileSsr, loadR1Screen } from "./settings-kit/r1.test.helper";
import { createExtensionsLive } from "./extensions-screen";
import { installedInfo, rowOf } from "./extensions-states.test.helper";
import { EXTENSIONS_FORM } from "./settings-forms/extensions";
import { PAGE } from "./settings-pages/extensions";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";

const { renderToString } = await import("solid-js/web");
const componentUrl = new URL("./extensions-r1.test.helper.tsx", import.meta.url);
const loaded = await loadR1Screen("extensions", {
  component: componentUrl,
  words: "EXTENSIONS_WORDS",
  views: "EXTENSIONS_VIEWS",
  editors: "EXTENSIONS_EDITORS",
  states: "EXTENSIONS_STATES",
});
type HelperModule = {
  makeExtensionsViews(source: ReturnType<typeof createExtensionsLive>["source"]): Readonly<Record<string, () => unknown>>;
  makeExtensionsEditors(source: ReturnType<typeof createExtensionsLive>["source"]): Readonly<Record<string, unknown>>;
};
const helper = (await import(pathToFileURL(compileSsr(fileURLToPath(componentUrl))).href)) as HelperModule;

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

test("each card's Remove and the confirm's Remove are named Remove <title>, with the visible label Remove", async () => {
  const notes = rowOf("running", { key: "notes", id: "notes", title: "Notes", on: true, linkTrust: false });
  const tasks = rowOf("running", { key: "tasks", id: "tasks", title: "Tasks", folder: "/home/me/extensions/tasks", on: true, linkTrust: false });
  const info = installedInfo([notes, tasks]);
  const transport = async (path: string, init?: { method?: string }): Promise<Response> =>
    !init?.method && path === "/api/extensions/installed" ? Response.json(info) : new Response("no route", { status: 404 });
  const live = createExtensionsLive({
    transport,
    cells: plainCells,
    fetchInstalled: async () => info,
    updates: async () => null,
    every: () => () => {},
    announce: () => {},
    openGeneralServer: () => {},
  });
  live.noteAnswer(info);
  const form = createForm(EXTENSIONS_FORM, transport, plainCells);
  await form.load();
  const removing = live.source.pressRemove(notes);
  assert.equal(live.source.rowUi("notes").confirm, true, "Notes' Remove confirm is open");
  const out = html(() =>
    loaded.PageView({
      page: PAGE,
      forms: [form],
      words: loaded.words,
      views: helper.makeExtensionsViews(live.source),
      editors: helper.makeExtensionsEditors(live.source),
    }),
  );
  const button = (mark: string): string => {
    const at = out.indexOf(`data-item="${mark}"`);
    assert.ok(at >= 0, `a ${mark} button is drawn`);
    const after = out.slice(out.lastIndexOf("<", at));
    const hit = /^<[^>]*>[\s\S]*?(<button\b[^>]*>)/.exec(after)?.[1];
    assert.ok(hit, `a ${mark} button is drawn`);
    return hit!;
  };
  const textAfter = (mark: string): string => {
    const at = out.indexOf(`data-item="${mark}"`);
    assert.ok(at >= 0, `a ${mark} button is drawn`);
    const after = out.slice(out.lastIndexOf("<", at));
    const hit = /<button\b[^>]*>([\s\S]*?)<\/button>/.exec(after)?.[1] ?? "";
    return hit.replace(/<[^>]*>/g, "").trim();
  };
  const cardRemove = [...out.matchAll(/<div\b[^>]*data-item="extensions\.remove"[^>]*>[\s\S]*?(<button\b[^>]*>)([\s\S]*?)<\/button>/g)]
    .map((m) => {
      const tag = m[1]!;
      return { tag, label: m[2]!.replace(/<[^>]*>/g, "").trim() };
    });
  assert.equal(cardRemove.length, 2, "one Remove per card");
  for (const [i, title] of ["Notes", "Tasks"].entries()) {
    const { tag, label } = cardRemove[i]!;
    assert.match(tag, new RegExp(`\\saria-label="Remove ${title}"`), `card ${title}'s Remove is named Remove ${title}`);
    assert.equal(label, "Remove", `card ${title}'s visible label stays Remove`);
  }
  const confirm = button("extensions.remove#confirm-button");
  assert.match(confirm, /\saria-label="Remove Notes"/, "the confirm's Remove is named Remove Notes");
  assert.equal(textAfter("extensions.remove#confirm-button"), "Remove", "the confirm's visible label stays Remove");
  live.source.replyConfirm("notes", false);
  await removing;
  live.dispose();
});
