// Run: pnpm test -- src/lib/general-move-dialog.browser.test.ts (Solid's reactive build).
// Settings → General's Move chats dialog unit DOM case (Solid's universal renderer over the shared unit DOM shim in
// src/lib/test-dom-shim.test.helper.ts — plain nodes, focus, no browser or layout; a shim unit test under
// --conditions=browser, never real-browser or Chrome coverage): Change… mounts the real
// MoveDialog and FolderPicker with the chats folder's parent already set, so the picker asks for that parent
// (as on master), never Home with no path. Before the dialog state is set before opening it, setDialogOpen
// mounts FolderPicker while dialogFolder is still "", and FolderPicker reads props.start once.
// Time (R6): ~2-3 s fresh (babel-preset-solid compiles the screen/picker/kit graph once per run; the test is milliseconds).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");
import { byMark, createTestDom, createUniversalCompiler, findAll, installTestDom, textOf, type DomNode, type TestDom } from "./test-dom-shim.test.helper";
import type { FormBinding, FormSpec } from "../../shared/settings-kit";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const doc: TestDom = createTestDom();
const restoreDom = installTestDom(doc);
const compiler = createUniversalCompiler(ROOT);
const stored = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, String(v)),
  removeItem: (k: string) => void stored.delete(k),
};
const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
  restoreDom();
  compiler.dispose();
  delete (globalThis as Record<string, unknown>).localStorage;
});

const solid = await import("solid-js");
const shimMod = (await import(compiler.shimUrl)) as {
  insert: (parent: DomNode, accessor: () => unknown) => void;
};
const { createForm } = await import("./settings-kit/form");
const { plainCells } = await import("./settings-kit/cells");
const { pageTransport } = await import("./settings-kit/solid");
const { noteChatsFolder } = await import("./chats-folder");
const { declOf } = await import("../../shared/settings/index");
const { UPDATES_FORM, BROWSER_FORM, CHAT_HOMES_FORM, CONTEXT_FORM, AGENT_CPU_FORM, GENERAL_FORM_OPTIONS } = await import("./settings-forms/general");
await import("./settings-kit/all-declarations.test.helper");
const { screenOver } = await import(pathToFileURL(compiler.compile(join(ROOT, "src/components/GeneralSettings.tsx"))).href) as {
  screenOver: typeof import("../components/GeneralSettings").screenOver;
};

const SPECS = [UPDATES_FORM, BROWSER_FORM, CHAT_HOMES_FORM, CONTEXT_FORM, AGENT_CPU_FORM];
const defaultsOf = (spec: (typeof SPECS)[number]): Record<string, unknown> =>
  Object.fromEntries((spec.settings as readonly string[]).map((id) => [id, (declOf(id) as { default: unknown }).default]));
const forms: FormBinding<any>[] = SPECS.map((spec) => {
  const fake = {
    ...spec,
    read: async () => ({ values: defaultsOf(spec) }),
    write: async () => ({ ok: true as const, read: { values: defaultsOf(spec) } }),
  } as unknown as FormSpec<any>;
  return createForm(fake, async () => new Response("{}"), plainCells, GENERAL_FORM_OPTIONS(spec, () => []));
});

const tick = async (ms = 0) => {
  await new Promise((r) => setTimeout(r, ms));
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};
const until = async (what: string, cond: () => boolean, ms = 3000): Promise<void> => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return;
    await tick(2);
  }
  assert.fail(`${what}: never happened`);
};

test("Change… opens the folder picker at the chats folder's parent, not Home", { timeout: 20_000 }, async () => {
  await Promise.all(forms.map((f) => f.load()));
  noteChatsFolder({ path: "/home/u/chats", source: "marker", exists: true });
  const asked: (string | null)[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("/api/folders")) {
      const path = new URL(url, "http://localhost").searchParams.get("path");
      asked.push(path);
      const at = path ?? "/home/u";
      return Response.json({ path: at, parent: at === "/" ? null : "/", entries: [], truncated: false });
    }
    if (url.startsWith("/api/chats-folder/preview")) {
      const path = new URL(url, "http://localhost").searchParams.get("path") ?? "";
      return Response.json({ target: path, chats: 0, files: 0, bytes: 0, free: null });
    }
    if (url.startsWith("/api/chats-folder")) return Response.json({ path: "/home/u/chats", source: "marker", exists: true });
    if (url.startsWith("/api/sessions/dir")) return Response.json({ home: "/home/u", sessionsDir: "/home/u/.pi/agent/sessions" });
    return Response.json({ error: "no route" }, { status: 404 });
  }) as typeof fetch;

  const screen = screenOver(forms, pageTransport);
  const root: DomNode = { kind: "el", tag: "root", props: {}, children: [], parent: null, id: "", value: "" };
  doc.setRoot(root);
  doc.activeElement = null;
  const dispose = solid.createRoot((d) => {
    shimMod.insert(root, () => screen.views["chats-folder"]!());
    return d;
  });
  try {
    await screen.actions.changeAct.press(async () => true);
    await until("FolderPicker reads its folder", () => asked.length > 0);
    await tick(10);
    assert.deepEqual(asked.slice(0, 1), ["/home/u"], "the picker's first read is the chats folder's parent (/home/u)");
    assert.equal(asked.includes(null), false, "the picker never starts at Home (no folder asked)");
    const dialog = byMark(root, "general.move-chats#escape")[0];
    assert.ok(dialog, "the Move chats dialog is mounted inside its Portal");
    const picker = findAll(dialog!, (n) => n.kind === "el" && String(n.props?.class ?? "").split(/\s+/).includes("folder-picker"))[0];
    assert.ok(picker, "the FolderPicker's DOM is mounted inside the dialog's Portal");
    const current = findAll(picker!, (n) => n.kind === "el" && String(n.props?.class ?? "").split(/\s+/).includes("folder-crumb-current"))[0];
    assert.ok(current, "the picker shows its current folder");
    assert.equal(current!.props?.title, "/home/u", "the picker's folder shows the chats folder's parent");
    assert.match(textOf(picker!), /Use This Folder/, "the picker's controls are in the mounted DOM");
  } finally {
    dispose();
  }
});
