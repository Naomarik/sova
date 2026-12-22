// Run: pnpm test -- src/lib/settings-kit-general-actions.test.ts
// Settings → General's own actions and parts through its one live factory (GeneralSettings.tsx screenOver) over a
// stand-in transport: Restart Sova, Upgrade and Go Back on Kit 65+101's confirm (today's lines, own button words,
// Read Their Notes as a confirm action, Cancel sending nothing), the built-in Release Notes as a fact disclosure
// (Kit 87), Done as Kit 82's per-placement label, Update from on Kit 47's composite choice with its branch and release
// parts, a failed action's reason surviving a re-read, per-item reset at the visit's end (Kit 92), and the open's
// reads (one GET per server-backed form: /api/settings, /api/settings/context-approval, /api/settings/agent-cpu and
// /api/updates; browser prefs stay in this browser).
// Time (R6): 0.6-1.2 s fresh on a quiet machine: the screen's TSX compiled for Solid's SSR build (cached by content in
// .cache/settings-kit-ssr) and a few string renders; the stand-in routes are in-process.
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import type { AgentCpuState } from "../../shared/agent-cpu";
import type { ChatsFolderInfo, ChatsFolderMove } from "../../shared/chats-folder";
import type { UpdateCheckResult, UpdateJob, UpdateNotes, UpdateRelease, UpdatesRunning, UpdatesSettings, UpdatesState, UpdateTarget } from "../../shared/protocol";
import type { FormBinding, FormSpec, Transport } from "../../shared/settings-kit";
import { markdownViewer, closeMarkdown } from "./markdown-viewer";
import { noteChatsFolder } from "./chats-folder";
import { noteAgentCpu } from "./general-state";
import { PAGE } from "./settings-pages/general";
import { AGENT_CPU_FORM, BROWSER_FORM, CHAT_HOMES_FORM, CONTEXT_FORM, GENERAL_FORM_OPTIONS, UPDATES_FORM } from "./settings-forms/general";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { goBackConfirm } from "./updates";
import { setUpdatesState } from "./updates";
import { restartConfirmText, upgradeConfirmText } from "./restart";
import { announcement, dismissToast, toasts, unannounce } from "./ui-state";

const { compileSsr } = await import("./settings-kit/r1.test.helper");
const helperUrl = new URL("../components/GeneralSettings.r1.test.helper.tsx", import.meta.url);
const helper = (await import(pathToFileURL(compileSsr(fileURLToPath(helperUrl))).href)) as {
  listReleases: (t: Transport) => Promise<void>;
  screenOver: typeof import("../components/GeneralSettings").screenOver;
  generalUiSetters: typeof import("../components/GeneralSettings").generalUiSetters;
  openGeneral: typeof import("../components/GeneralSettings").openGeneral;
  PageView: typeof import("../components/form/page").PageView;
  endVisit: typeof import("../components/form/page").endVisit;
  GENERAL_EDITORS: typeof import("../components/GeneralSettings").GENERAL_EDITORS;
  GENERAL_ROW_DRAWERS: typeof import("../components/GeneralSettings").GENERAL_ROW_DRAWERS;
  GENERAL_WORDS: typeof import("./settings-forms/general").GENERAL_WORDS;
};
const { renderToString } = await import("solid-js/web");

// A stand-in localStorage for this browser's four keys (the browser form).
const items = new Map<string, string>();
(globalThis as { localStorage?: Storage }).localStorage = {
  get length() {
    return items.size;
  },
  clear: () => items.clear(),
  getItem: (k) => items.get(k) ?? null,
  key: (i) => [...items.keys()][i] ?? null,
  removeItem: (k) => void items.delete(k),
  setItem: (k, v) => void items.set(k, String(v)),
};

const ISO = "2026-12-01T10:00:00Z";
const HEAD = "a".repeat(40);
const SHA = "b".repeat(40);
const ISO_LATER = "2026-12-01T12:00:00Z";

const running = (o: Partial<UpdatesRunning> = {}): UpdatesRunning => ({
  head: HEAD,
  startedHead: HEAD,
  version: null,
  baseVersion: "v0.3.2",
  pastBase: 86,
  branch: "master",
  kind: "developer",
  canUpgrade: true,
  whyNot: null,
  startedAt: ISO,
  canRestart: true,
  restartWhyNot: null,
  restartUnit: { manager: "systemd", name: "sova-runtime.service" },
  diskAhead: { commits: 2, dirty: false },
  ...o,
});
const SETTINGS: UpdatesSettings = { source: { kind: "stable" }, autoCheck: true, autoUpgrade: false };
const updates = (o: Partial<UpdatesState> = {}): UpdatesState => ({
  settings: SETTINGS,
  running: running(),
  lastCheck: null,
  checking: false,
  checksOff: false,
  nextCheckAt: null,
  job: null,
  available: false,
  autoRefusal: null,
  notesAvailable: false,
  releases: null,
  ...o,
});
const target = (o: Partial<UpdateTarget> = {}): UpdateTarget => ({
  sha: SHA,
  label: "v0.19.0",
  version: "v0.19.0",
  count: 4,
  subject: "Release v0.19.0",
  notes: null,
  notesUrl: "https://example.com/notes",
  ...o,
});
const checked = (result: UpdateCheckResult, o: Partial<UpdatesState> = {}): UpdatesState => {
  const settings = o.settings ?? SETTINGS;
  return updates({ available: true, lastCheck: { at: "2026-12-01T11:00:00Z", ok: true, source: settings.source, head: HEAD, result }, ...o });
};
const job = (o: Partial<UpdateJob> = {}): UpdateJob => ({
  id: "j1",
  kind: "developer",
  from: { sha: HEAD, label: "master" },
  to: { sha: SHA, label: "v0.19.0" },
  auto: false,
  startedAt: ISO,
  step: "downloading",
  state: "running",
  detail: null,
  logPath: "/tmp/updates/j1.log",
  endedAt: null,
  ...o,
});
const folder = (o: Partial<ChatsFolderInfo> = {}): ChatsFolderInfo => ({ path: "/home/u/chats", source: "marker", exists: true, ...o });
const move = (o: Partial<ChatsFolderMove> = {}): ChatsFolderMove => ({
  id: "m1",
  from: "/home/u/chats",
  to: "/home/u/new-chats",
  phase: "copying",
  startedAt: ISO,
  chats: 2,
  files: 14,
  bytes: 1000,
  copiedFiles: 7,
  copiedBytes: 500,
  ...o,
});
const release = (tag: string, o: Partial<UpdateRelease> = {}): UpdateRelease => ({ tag, sha: SHA, date: "2026-10-14", newest: false, running: false, older: false, withdrawn: null, notesUrl: null, ...o });
const CPU: AgentCpuState = { available: true, why: null, cores: 8, maxCores: null, inForce: null };
const AVAILABLE = checked({ state: "available", target: target() });
const BACK = checked(
  { state: "back", target: target({ label: "v0.18.2", version: "v0.18.2", count: null, subject: null, notesUrl: null }), leaving: ["v0.19.0", "v0.18.3"], predates: false, message: "" },
  { available: false, notesAvailable: true, running: running({ kind: "installer", version: "v0.19.0", branch: null, pastBase: 0, diskAhead: null }) },
);

interface Call {
  path: string;
  method: string;
  body: unknown;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** A stand-in transport: records every request; the route handler answers the screen's routes. */
function standIn(answer: (path: string, method: string, body: unknown) => Response | Promise<Response> | undefined) {
  const calls: Call[] = [];
  const t: Transport = async (path, init) => {
    let body: unknown;
    try {
      body = init?.body ? JSON.parse(String(init.body)) : undefined;
    } catch {
      body = init?.body;
    }
    const method = init?.method ?? "GET";
    calls.push({ path, method, body });
    return (await answer(path, method, body)) ?? json({ error: `no route ${method} ${path}` }, 404);
  };
  return { calls, t };
}

/** The screen's ordinary reads, as the in-process server answers them (browser prefs stay in localStorage). */
function baseRoutes(o: { updates: () => UpdatesState; notes?: () => Response | Promise<Response>; restart?: () => Response | Promise<Response>; check?: () => Response | Promise<Response>; apply?: (body: unknown) => Response | Promise<Response> }) {
  return (path: string, method: string, body: unknown): Response | Promise<Response> | undefined => {
    if (path === "/api/updates" && method === "GET") return json(o.updates());
    if (path === "/api/settings" && method === "GET") return json({ storage: { chatHomes: true } });
    if (path === "/api/settings/context-approval" && method === "GET") return json({ allowWithoutAsking: true });
    if (path === "/api/settings/agent-cpu" && method === "GET") return json(CPU);
    if (path === "/api/updates/notes" && method === "GET") return o.notes?.() ?? json({ error: "no notes route" }, 404);
    if (path === "/api/updates/restart" && method === "POST") return o.restart?.() ?? json({ scheduled: true }, 202);
    if (path === "/api/updates/check" && method === "POST") return o.check?.() ?? json(o.updates());
    if (path === "/api/updates/apply" && method === "POST") return o.apply?.(body) ?? json(o.updates());
    return undefined;
  };
}

const SPECS: readonly FormSpec<any>[] = [UPDATES_FORM, BROWSER_FORM, CHAT_HOMES_FORM, CONTEXT_FORM, AGENT_CPU_FORM];
function formsOver(t: Transport): FormBinding<any>[] {
  return SPECS.map((spec) => createForm(spec, t, plainCells, GENERAL_FORM_OPTIONS(spec, () => [])));
}
const formOf = (forms: readonly FormBinding<any>[], label: string) => forms.find((f) => f.label === label)!;

function render(forms: readonly FormBinding<any>[], screen: ReturnType<typeof helper.screenOver>): string {
  return renderToString(
    (() =>
      helper.PageView({
        page: PAGE as never,
        forms,
        words: helper.GENERAL_WORDS as never,
        views: screen.views,
        editors: helper.GENERAL_EDITORS,
        rowDrawers: helper.GENERAL_ROW_DRAWERS,
        actions: Object.fromEntries(Object.values(screen.actions).map((a) => [a.decl.id, a])),
      })) as never,
  )
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
}

/** A marked element's text, by data-item (the element's own tag through its matching close). */
function textAt(out: string, mark: string): string {
  const needle = `data-item="${mark}"`;
  const at = out.indexOf(needle);
  assert.ok(at >= 0, `no element marked ${mark}`);
  const start = out.lastIndexOf("<", at);
  const tag = /^<([a-zA-Z][\w-]*)/.exec(out.slice(start))![1]!;
  const openRe = new RegExp(`<${tag}(?=[\\s>])`, "g");
  const close = `</${tag}>`;
  let depth = 0;
  let k = start;
  for (;;) {
    openRe.lastIndex = k;
    const o = openRe.exec(out);
    const c = out.indexOf(close, k);
    if (c < 0) break;
    if (o && o.index < c) {
      depth++;
      k = o.index + 1;
      continue;
    }
    depth--;
    k = c + close.length;
    if (depth === 0) return out.slice(start, c).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  }
  return out.slice(start).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

/** The opener button's own words inside the row marked data-item="<mark>" (Kit 125: the row root carries the mark,
 * around the opener and its inline confirm; the root's hidden why line is not the button's words). */
function buttonAt(out: string, mark: string): string {
  const at = out.indexOf(`data-item="${mark}"`);
  assert.ok(at >= 0, `no element marked ${mark}`);
  const m = /<button\b[^>]*>([\s\S]*?)<\/button>/.exec(out.slice(at));
  assert.ok(m, `no button inside ${mark}`);
  return m[1]!.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

/** A marked confirm group's accessible name (role="group" on the element carrying the mark, Kit 131). */
function groupLabelAt(out: string, mark: string): string | undefined {
  const at = out.indexOf(`data-item="${mark}"`);
  assert.ok(at >= 0, `no element marked ${mark}`);
  const start = out.lastIndexOf("<", at);
  const tag = out.slice(start, out.indexOf(">", at));
  assert.ok(/role="group"/.test(tag), `${mark} is a confirm group`);
  return /aria-label="([^"]*)"/.exec(tag)?.[1];
}

/** The first input tag inside the element started by data-item="<mark>". */
function inputAt(out: string, mark: string): string {
  const at = out.indexOf(`data-item="${mark}"`);
  assert.ok(at >= 0, `no element marked ${mark}`);
  const m = /<input\b[^>]*>/.exec(out.slice(at));
  assert.ok(m, `no input inside ${mark}`);
  return m[0];
}

/** A row's own why line text, by its id (entities decoded). */
function whyAt(out: string, id: string): string {
  const m = new RegExp(`<span[^>]*id="${id}"[^>]*>([^<]*)</span>`).exec(out);
  assert.ok(m, `no line #${id}`);
  return m[1]!.replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
}

function reset(): void {
  const s = helper.generalUiSetters;
  s.stopRestartWait(false);
  s.setRestartPhase("idle");
  s.setRestartLate(false);
  s.setListing(false);
  s.setListError(null);
  s.setReadingNotes(false);
  s.setDialogOpen(null);
  s.setDialogPicking(true);
  s.setDialogFolder("");
  s.setDialogPreview(null);
  s.setDialogPreviewError(null);
  s.setDialogStarted(false);
  s.setDialogSending(false);
  s.setPendingUpgrade(null);
  setUpdatesState(null);
  noteChatsFolder(null);
  noteAgentCpu(null);
  closeMarkdown();
  for (const t of [...toasts()]) dismissToast(t.id);
  if (announcement()) unannounce(announcement());
  items.clear();
}

/** Stubs the fetch the screen's own api calls use (health, updates refresh, notes, chats folder) for one test. */
async function withFetch<T>(handler: (url: string, init?: RequestInit) => Response | Promise<Response>, run: () => Promise<T>): Promise<T> {
  const old = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
    return handler(url, init);
  }) as typeof fetch;
  try {
    return await run();
  } finally {
    globalThis.fetch = old;
  }
}

test("Restart Sova asks once with today's lines; Cancel sends nothing; Restart Now posts once and waits for a new start time", async () => {
  reset();
  const state = updates({ running: running({ startedAt: ISO }) });
  const { calls, t } = standIn(baseRoutes({ updates: () => state, restart: () => json({ scheduled: true }, 202) }));
  const forms = formsOver(t);
  await Promise.all(forms.map((f) => f.load()));
  const screen = helper.screenOver(forms, t);
  const page = () => render(forms, screen);
  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.path}`).sort(),
    ["GET /api/settings", "GET /api/settings/agent-cpu", "GET /api/settings/context-approval", "GET /api/updates"],
    "open reads each of the four server-backed forms once; browser prefs stay in this browser",
  );
  assert.match(page(), /data-item="general\.restart"/);
  assert.equal(page().includes("Restart Now"), false, "no confirm before the button is pressed");
  assert.equal(page().includes('data-item="general.restart#action"'), true);

  let asked: unknown = null;
  const declined = await screen.actions.restartAct.press(async (q) => ((asked = q), false));
  assert.deepEqual(declined, { status: "skipped", why: "clean" });
  assert.deepEqual(asked, restartConfirmText(state.running), "today's restart lines, asked once");
  assert.equal(calls.filter((c) => c.path === "/api/updates/restart").length, 0, "Cancel sends nothing");
  assert.equal(screen.actions.restartAct.running(), false);
  assert.equal(screen.actions.restartAct.error(), null);

  let health = 0;
  const starts = ["2026-12-01T08:00:00Z", ISO_LATER];
  const refreshed = { ...state, running: { ...state.running, startedAt: ISO_LATER } };
  await withFetch(
    (url) => {
      if (url === "/api/health") return json({ startedAt: starts[Math.min(health++, starts.length - 1)] });
      if (url === "/api/updates") return json(refreshed);
      return Promise.reject(new Error(`unexpected fetch ${url}`));
    },
    async () => {
      const out = await screen.actions.restartAct.press(async () => true);
      assert.deepEqual(out, { status: "saved", notes: [] });
    },
  );
  const posts = calls.filter((c) => c.path === "/api/updates/restart");
  assert.equal(posts.length, 1, "one restart request after Restart Now");
  assert.equal(posts[0]!.method, "POST");
  assert.equal(health, 2, "one start read before asking and one wait read");
  assert.match(page(), /Restarted just now\. Runs master · aaaaaaa\./, "the returned service is announced");
  assert.equal(screen.actions.restartAct.error(), null);
});

test("a failed action's reason survives a re-read and clears when the visit ends; an open confirm clears too", async () => {
  reset();
  const state = updates();
  const { calls, t } = standIn(
    baseRoutes({
      updates: () => state,
      restart: () => json({ error: "the service didn't answer" }, 500),
      check: () => json({ error: "Couldn't check for updates" }, 500),
    }),
  );
  const forms = formsOver(t);
  await Promise.all(forms.map((f) => f.load()));
  const screen = helper.screenOver(forms, t);
  const page = () => render(forms, screen);

  await screen.actions.restartAct.press(async () => true);
  assert.equal(screen.actions.restartAct.error()?.message, "Couldn't restart Sova: the service didn't answer. Nothing was restarted.");
  assert.ok(textAt(page(), "general.restart#error").includes("Couldn't restart Sova: the service didn't answer. Nothing was restarted."));
  assert.ok(textAt(page(), "general.restart#error").includes("Nothing was restarted."), "GEN-042's words inside its mark");

  await formOf(forms, "Updates").load();
  assert.equal(screen.actions.restartAct.error()?.message, "Couldn't restart Sova: the service didn't answer. Nothing was restarted.", "the reason survives a re-read");
  assert.ok(page().includes("general.restart#error"), "and is still drawn");
  assert.equal(calls.filter((c) => c.path === "/api/updates" && c.method === "GET").length, 2, "the re-read ran");

  // An open confirm lives on the binding; the visit's end clears it (Kit 65 + 92), with the error.
  void screen.actions.restartAct.press(() => new Promise<never>(() => {}));
  assert.ok(screen.actions.restartAct.asking() !== null);
  assert.ok(page().includes('data-item="general.restart#confirm"'));
  helper.endVisit(forms, Object.values(screen.actions));
  assert.equal(screen.actions.restartAct.asking(), null, "an open confirm clears when the visit ends");
  assert.equal(screen.actions.restartAct.error(), null, "a failed action's reason clears when the visit ends");
  assert.equal(page().includes("Nothing was restarted."), false);

  await screen.actions.checkNow.press(async () => true);
  assert.equal(screen.actions.checkNow.error()?.message, "Couldn't check for updates. Nothing was changed.");
  assert.ok(textAt(page(), "general.check-now#error").includes("Nothing was changed."), "GEN-063's words inside its mark");
});

test("Upgrade and Go Back ask today's questions; only their own button posts; Read Their Notes reads the notes beside them", async () => {
  reset();
  const { calls, t } = standIn(baseRoutes({ updates: () => AVAILABLE, apply: () => json({ ...AVAILABLE, job: job({ state: "running" }) }) }));
  const forms = formsOver(t);
  await Promise.all(forms.map((f) => f.load()));
  const screen = helper.screenOver(forms, t);
  const page = () => render(forms, screen);
  assert.equal(buttonAt(page(), "general.upgrade"), "Upgrade to v0.19.0");

  let asked: unknown = null;
  assert.deepEqual(await screen.actions.upgradeAct.press(async (q) => ((asked = q), false)), { status: "skipped", why: "clean" });
  assert.deepEqual(asked, upgradeConfirmText("v0.19.0"), "today's upgrade paragraph, once");
  assert.equal(calls.filter((c) => c.path === "/api/updates/apply").length, 0, "Cancel sends nothing");

  assert.deepEqual(await screen.actions.upgradeAct.press(async () => true), { status: "saved", notes: [] });
  const applies = calls.filter((c) => c.path === "/api/updates/apply");
  assert.equal(applies.length, 1, "Upgrade Now sends one request");
  assert.deepEqual(applies[0], { path: "/api/updates/apply", method: "POST", body: { target: SHA, confirm: true } });
  await Promise.resolve();
  assert.equal(announcement(), "The upgrade started.");
  assert.ok(page().includes('data-item="general.upgrade#progress"'));
  assert.equal(screen.actions.upgradeAct.error(), null);

  // A refused upgrade: its reason with today's "Nothing was changed.", surviving a re-read.
  reset();
  const refused = standIn(baseRoutes({ updates: () => AVAILABLE, apply: () => json({ error: "The update on offer changed since this page loaded. Check again." }, 409) }));
  const forms2 = formsOver(refused.t);
  await Promise.all(forms2.map((f) => f.load()));
  const screen2 = helper.screenOver(forms2, refused.t);
  const page2 = () => render(forms2, screen2);
  await screen2.actions.upgradeAct.press(async () => true);
  assert.equal(screen2.actions.upgradeAct.error()?.message, "The update on offer changed since this page loaded. Check again. Nothing was changed.");
  assert.ok(textAt(page2(), "general.check-now#error").includes("Nothing was changed."));
  await formOf(forms2, "Updates").load();
  assert.equal(screen2.actions.upgradeAct.error()?.message, "The update on offer changed since this page loaded. Check again. Nothing was changed.", "survives a re-read");
  helper.endVisit(forms2, Object.values(screen2.actions));
  assert.equal(screen2.actions.upgradeAct.error(), null);

  // Go Back: its own question, Go Back Now / Cancel marks, and Read Their Notes beside them.
  reset();
  const back = standIn(
    baseRoutes({
      updates: () => BACK,
      notes: () => json({ title: "Release notes", subtitle: "v0.18.2", markdown: "# Notes", url: null } satisfies UpdateNotes),
      apply: () => json({ ...BACK, job: job({ back: true, state: "running" }) }),
    }),
  );
  const forms3 = formsOver(back.t);
  await Promise.all(forms3.map((f) => f.load()));
  const screen3 = helper.screenOver(forms3, back.t);
  const page3 = () => render(forms3, screen3);
  assert.equal(buttonAt(page3(), "general.upgrade"), "Go Back to v0.18.2");

  let askedBack: unknown = null;
  assert.deepEqual(await screen3.actions.upgradeAct.press(async (q) => ((askedBack = q), false)), { status: "skipped", why: "clean" });
  const expectedBack = goBackConfirm({ target: "v0.18.2", running: "v0.19.0", leaving: ["v0.19.0", "v0.18.3"], predates: false });
  assert.deepEqual(askedBack, expectedBack, "today's go-back paragraphs, once");
  assert.equal(back.calls.filter((c) => c.path === "/api/updates/apply").length, 0, "Cancel sends nothing");

  // Open the Go Back confirm (an ask that waits) and draw it: confirm-back / back-now marks, Read Their Notes inside.
  void screen3.actions.upgradeAct.press(() => new Promise<never>(() => {}));
  const open = page3();
  assert.ok(open.includes('data-item="general.upgrade#confirm-back"'));
  assert.ok(open.includes('data-item="general.upgrade#back-now"'));
  const readNotes = open.slice(open.indexOf('data-item="general.version#read-notes"'));
  assert.ok(readNotes.includes("Read Their Notes"));
  for (const line of expectedBack) assert.ok(open.includes(line.replace(/&/g, "&amp;").slice(0, 24)), "each go-back line is drawn");

  assert.deepEqual(await screen3.actions.readNotesAct.press(async () => true), { status: "saved", notes: [] });
  assert.equal(back.calls.filter((c) => c.path === "/api/updates/notes").length, 1, "the notes are read once");
  assert.equal(back.calls.filter((c) => c.path === "/api/updates/apply").length, 0, "reading notes sends nothing");
  assert.equal(markdownViewer()?.title, "Release notes");
  assert.equal(markdownViewer()?.markdown, "# Notes");
  assert.ok(screen3.actions.upgradeAct.asking() !== null, "the Go Back confirm stays open while the notes are read");
  helper.endVisit(forms3, Object.values(screen3.actions));

  // Go Back Now sends the press with goingBack.
  reset();
  const back2 = standIn(baseRoutes({ updates: () => BACK, apply: () => json({ ...BACK, job: job({ back: true, state: "running" }) }) }));
  const forms4 = formsOver(back2.t);
  await Promise.all(forms4.map((f) => f.load()));
  const screen4 = helper.screenOver(forms4, back2.t);
  assert.deepEqual(await screen4.actions.upgradeAct.press(async () => true), { status: "saved", notes: [] });
  const posts = back2.calls.filter((c) => c.path === "/api/updates/apply");
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0]!.body, { target: SHA, confirm: true, goingBack: true });
  await Promise.resolve();
  assert.equal(announcement(), "Going back started.");

  // A failed notes read says today's toast and opens nothing.
  reset();
  const noNotes = standIn(baseRoutes({ updates: () => BACK, notes: () => json({ error: "This copy has no release notes to show." }, 404) }));
  const forms5 = formsOver(noNotes.t);
  await Promise.all(forms5.map((f) => f.load()));
  const screen5 = helper.screenOver(forms5, noNotes.t);
  await screen5.actions.readNotesAct.press(async () => true);
  assert.equal(markdownViewer(), null);
  assert.equal(toasts().at(-1)?.text, "Couldn't read the release notes. This copy has no release notes to show.");
});

test("built-in Release Notes is a fact-part disclosure (Kit 87): offered only when notes are, reads once, names its disabled reason", async () => {
  reset();
  const state = updates({ notesAvailable: true });
  const { calls, t } = standIn(baseRoutes({ updates: () => state, notes: () => json({ title: "Release notes", markdown: "# Notes", url: null } satisfies UpdateNotes) }));
  const forms = formsOver(t);
  await Promise.all(forms.map((f) => f.load()));
  const screen = helper.screenOver(forms, t);
  const page = () => render(forms, screen);
  assert.ok(textAt(page(), "general.version#built-in-notes").includes("Release Notes"));
  assert.equal(screen.disclosure.label, "Release Notes");
  assert.equal(screen.disclosure.failed, "Couldn't read the release notes.");
  assert.equal(screen.disclosure.offered(), true);
  assert.equal(screen.disclosure.disabled(), null);
  const doc = await screen.disclosure.read();
  assert.equal(doc.title, "Release notes");
  assert.equal(calls.filter((c) => c.path === "/api/updates/notes").length, 1, "one notes read");

  setUpdatesState(updates({ notesAvailable: false }));
  assert.equal(page().includes('data-item="general.version#built-in-notes"'), false, "not offered when this copy has no notes");
  assert.equal(screen.disclosure.offered(), false);

  // GEN-062: disabled ONLY while the notes are being read, never for the check's own states.
  setUpdatesState(updates({ notesAvailable: true, checking: true }));
  assert.equal(screen.disclosure.disabled(), null, "enabled while a check runs");
  setUpdatesState(updates({ notesAvailable: true, checksOff: true }));
  assert.equal(screen.disclosure.disabled(), null, "enabled while checks are off on this server");
  setUpdatesState(updates({ notesAvailable: true, job: job({ state: "running" }) }));
  assert.equal(screen.disclosure.disabled(), null, "enabled while an upgrade runs");
  reset();
  let releaseNotes!: (r: Response) => void;
  const held = new Promise<Response>((r) => (releaseNotes = r));
  const readingStand = standIn(baseRoutes({ updates: () => updates({ notesAvailable: true, checking: true }), notes: () => held }));
  const readingForms = formsOver(readingStand.t);
  await Promise.all(readingForms.map((f) => f.load()));
  const readingScreen = helper.screenOver(readingForms, readingStand.t);
  const reading = readingScreen.disclosure.read();
  assert.equal(readingScreen.disclosure.disabled(), "Reading the release notes…", "disabled while its own read runs");
  releaseNotes(json({ title: "Release notes", markdown: "# Notes", url: null }));
  await reading;
  assert.equal(readingScreen.disclosure.disabled(), null, "enabled again once the notes are read");
});

test("Auto-upgrade (GEN-075) is off and unchecked while holding a release, and off with the copy's reason on a check-only copy", async () => {
  reset();
  const normal = standIn(baseRoutes({ updates: () => updates({ settings: { source: { kind: "stable" }, autoCheck: true, autoUpgrade: true } }) }));
  const forms = formsOver(normal.t);
  await Promise.all(forms.map((f) => f.load()));
  const screen = helper.screenOver(forms, normal.t);
  const page = () => render(forms, screen);
  let out = page();
  let input = inputAt(out, "general.auto-upgrade");
  assert.equal(/\sdisabled(?:=""|\s|>|\/)/.test(input), false, "normal copy: the switch is enabled");
  assert.match(input, /\schecked(?:=""|\s|>|\/)/, "normal copy: checked reflects the saved on value");
  assert.equal(out.includes("Off while you hold a release."), false, "normal copy: no hold note");

  // Held release: off and disabled with today's note, drawn unchecked even though the draft held it on.
  formOf(forms, "Updates").field("general.update-source").pick({ kind: "release", tag: "v0.18.2" } as never);
  out = page();
  input = inputAt(out, "general.auto-upgrade");
  assert.match(input, /\sdisabled(?:=""|\s|>|\/)/, "held release: the switch is disabled");
  assert.equal(/\schecked(?:=""|\s|>|\/)/.test(input), false, "held release: the switch is drawn unchecked");
  assert.equal(whyAt(out, "setting-general.auto-upgrade-why"), "Off while you hold a release.", "held release: today's note under the switch");
  assert.equal(out.includes("When a check finds an update"), false, "held release: today's hint is replaced by the note");

  // Check-only copy: off and disabled with the copy's own reason.
  reset();
  const whyNot = "This copy runs from a worktree, so it updates with git, not from here.";
  const checkOnly = standIn(baseRoutes({ updates: () => updates({ running: running({ canUpgrade: false, whyNot }) }) }));
  const forms2 = formsOver(checkOnly.t);
  await Promise.all(forms2.map((f) => f.load()));
  const screen2 = helper.screenOver(forms2, checkOnly.t);
  out = render(forms2, screen2);
  input = inputAt(out, "general.auto-upgrade");
  assert.match(input, /\sdisabled(?:=""|\s|>|\/)/, "check-only: the switch is disabled");
  assert.equal(whyAt(out, "setting-general.auto-upgrade-why"), whyNot, "check-only: the copy's reason under the switch");
  assert.equal(/\schecked(?:=""|\s|>|\/)/.test(input), false, "check-only: never checked");
});

test("Agents' CPU switch and cores box are both off while their save runs, with the saving reason (GEN-032)", async () => {
  reset();
  let releasePut!: (r: Response) => void;
  let held = new Promise<Response>((r) => (releasePut = r));
  const { calls, t } = standIn((path, method) => {
    if (path === "/api/updates" && method === "GET") return json(updates());
    if (path === "/api/settings" && method === "GET") return json({ storage: { chatHomes: true } });
    if (path === "/api/settings/context-approval" && method === "GET") return json({ allowWithoutAsking: true });
    if (path === "/api/settings/agent-cpu" && method === "GET") return json(CPU);
    if (path === "/api/settings/agent-cpu" && method === "PUT") return held;
    return undefined;
  });
  const forms = formsOver(t);
  await Promise.all(forms.map((f) => f.load()));
  const screen = helper.screenOver(forms, t);
  const page = () => render(forms, screen);
  const cpuForm = formOf(forms, "Agents' CPU");
  // Render before the save: the editor binds its parts first, so a save records the parts it wrote.
  page();
  cpuForm.field("general.agent-cpu" as never).input("4");
  for (let i = 0; i < 40 && !calls.some((c) => c.path === "/api/settings/agent-cpu" && c.method === "PUT"); i++) await new Promise((r) => setTimeout(r, 0));
  assert.equal(cpuForm.saving(), true, "the save is in flight");
  const whileSaving = page();
  for (const [what, mark] of [["switch", "general.agent-cpu#enabled"], ["cores box", "general.agent-cpu#cores"]] as const) {
    const tag = inputAt(whileSaving, mark);
    assert.match(tag, /\saria-disabled="true"/, `${what} is aria-disabled while the save runs`);
    assert.equal(/\sdisabled(?:=""|\s|>|\/)/.test(tag), false, `${what} keeps no native disabled (Kit 119 keeps focus)`);
  }
  assert.equal(whyAt(whileSaving, "setting-general.agent-cpu#enabled-why"), "Saving…", "switch says why it is off");
  assert.equal(whyAt(whileSaving, "setting-general.agent-cpu#cores-why"), "Saving…", "cores box says why it is off");
  releasePut(json({ ...CPU, maxCores: 4 }));
  await held;
  for (let i = 0; i < 40 && cpuForm.saving(); i++) await new Promise((r) => setTimeout(r, 0));
  const after = page();
  assert.doesNotMatch(inputAt(after, "general.agent-cpu#enabled"), /aria-disabled="true"|\sdisabled(?:=""|\s|>|\/)/, "switch is on again once the save lands");
  assert.doesNotMatch(inputAt(after, "general.agent-cpu#cores"), /aria-disabled="true"|\sdisabled(?:=""|\s|>|\/)/, "cores box is on again once the save lands");
  assert.equal(after.includes("Saving…"), false, "the saving reason is gone once the save lands");

  // A refused save is said once, on the editor's one #failed line (Kit item 94), never on each part row.
  reset();
  held = new Promise<Response>((r) => (releasePut = r));
  const failing = standIn((path, method) => {
    if (path === "/api/updates" && method === "GET") return json(updates());
    if (path === "/api/settings" && method === "GET") return json({ storage: { chatHomes: true } });
    if (path === "/api/settings/context-approval" && method === "GET") return json({ allowWithoutAsking: true });
    if (path === "/api/settings/agent-cpu" && method === "GET") return json(CPU);
    if (path === "/api/settings/agent-cpu" && method === "PUT") return held;
    return undefined;
  });
  const forms2 = formsOver(failing.t);
  await Promise.all(forms2.map((f) => f.load()));
  const screen2 = helper.screenOver(forms2, failing.t);
  const cpuForm2 = formOf(forms2, "Agents' CPU");
  // Render before the failed save too: only parts the editor bound are recorded as written, so without this the
  // "not repeated on the part" assertions below are vacuous (removing the wrapper's atOnce stays green).
  render(forms2, screen2);
  cpuForm2.field("general.agent-cpu" as never).input("4");
  for (let i = 0; i < 40 && !failing.calls.some((c) => c.path === "/api/settings/agent-cpu" && c.method === "PUT"); i++) await new Promise((r) => setTimeout(r, 0));
  releasePut(json({ error: "disk full" }, 500));
  await held;
  for (let i = 0; i < 40 && (cpuForm2.saving() || cpuForm2.field("general.agent-cpu" as never).atOnce()?.state !== "failed"); i++) await new Promise((r) => setTimeout(r, 0));
  const failedOut = render(forms2, screen2);
  assert.ok(failedOut.includes('data-item="general.agent-cpu#failed"'), "the failed save is said on general.agent-cpu#failed");
  assert.equal(failedOut.includes("#enabled#failed"), false, "not repeated on the switch part");
  assert.equal(failedOut.includes("#cores#failed"), false, "not repeated on the cores part");
  assert.ok(textAt(failedOut, "general.agent-cpu#failed").includes("disk full."), "the failure reason is drawn once");
});

test("today's Starting… busy text and the Upgrade and Go Back Cancel labels are held", async () => {
  const never = (): Promise<Response> => new Promise<Response>(() => {});
  // Upgrade: while the apply request is held, the trigger says Starting….
  reset();
  const up = standIn(baseRoutes({ updates: () => AVAILABLE, apply: never }));
  const forms = formsOver(up.t);
  await Promise.all(forms.map((f) => f.load()));
  const screen = helper.screenOver(forms, up.t);
  void screen.actions.upgradeAct.press(async () => true);
  for (let i = 0; i < 40 && !screen.actions.upgradeAct.running(); i++) await Promise.resolve();
  assert.equal(screen.actions.upgradeAct.running(), true, "the upgrade apply is in flight");
  assert.equal(buttonAt(render(forms, screen), "general.upgrade"), "Starting…", "Upgrade's trigger says Starting… while it starts");

  // Go Back: the same busy word while its apply request is held.
  reset();
  const back = standIn(baseRoutes({ updates: () => BACK, apply: never }));
  const forms2 = formsOver(back.t);
  await Promise.all(forms2.map((f) => f.load()));
  const screen2 = helper.screenOver(forms2, back.t);
  void screen2.actions.upgradeAct.press(async () => true);
  for (let i = 0; i < 40 && !screen2.actions.upgradeAct.running(); i++) await Promise.resolve();
  assert.equal(screen2.actions.upgradeAct.running(), true, "the going-back apply is in flight");
  assert.equal(buttonAt(render(forms2, screen2), "general.upgrade"), "Starting…", "Go Back's trigger says Starting… while it starts");

  // Upgrade's open confirm: today's question, Upgrade Now and Cancel; the cancel button is marked general.upgrade#cancel and says Cancel.
  reset();
  const up3 = standIn(baseRoutes({ updates: () => AVAILABLE }));
  const forms3 = formsOver(up3.t);
  await Promise.all(forms3.map((f) => f.load()));
  const screen3 = helper.screenOver(forms3, up3.t);
  void screen3.actions.upgradeAct.press(() => new Promise<never>(() => {}));
  assert.ok(screen3.actions.upgradeAct.asking() !== null, "the Upgrade confirm is open");
  const out3 = render(forms3, screen3);
  const upConfirm = textAt(out3, "general.upgrade#confirm");
  assert.ok(upConfirm.includes("Upgrade Now"), `the Upgrade confirm has Upgrade Now (got: ${upConfirm})`);
  assert.ok(upConfirm.includes("Cancel"), `the Upgrade confirm has Cancel (got: ${upConfirm})`);
  assert.equal(textAt(out3, "general.upgrade#cancel"), "Cancel", "the Upgrade confirm's cancel button says Cancel");
  helper.endVisit(forms3, Object.values(screen3.actions));

  // Go Back's open confirm: Go Back Now, Read Their Notes and Cancel; its cancel button is general.upgrade#cancel, saying Cancel.
  reset();
  const back3 = standIn(baseRoutes({ updates: () => BACK }));
  const forms4 = formsOver(back3.t);
  await Promise.all(forms4.map((f) => f.load()));
  const screen4 = helper.screenOver(forms4, back3.t);
  void screen4.actions.upgradeAct.press(() => new Promise<never>(() => {}));
  assert.ok(screen4.actions.upgradeAct.asking() !== null, "the Go Back confirm is open");
  const out4 = render(forms4, screen4);
  const backConfirm = textAt(out4, "general.upgrade#confirm-back");
  assert.ok(backConfirm.includes("Go Back Now"), `the Go Back confirm has Go Back Now (got: ${backConfirm})`);
  assert.ok(backConfirm.includes("Read Their Notes"), `the Go Back confirm has Read Their Notes (got: ${backConfirm})`);
  assert.ok(backConfirm.includes("Cancel"), `the Go Back confirm has Cancel (got: ${backConfirm})`);
  assert.equal(textAt(out4, "general.upgrade#cancel"), "Cancel", "the Go Back confirm's cancel button says Cancel");
  helper.endVisit(forms4, Object.values(screen4.actions));
});

test("Kit 131: today's confirm groups are named Confirm the restart, Confirm the upgrade and Confirm going back to v0.18.2, with Read Their Notes before Cancel in Go Back", async () => {
  // Restart Sova's open confirm: its group is named "Confirm the restart", not "Restart Sova?".
  reset();
  const restart = standIn(baseRoutes({ updates: () => updates({ running: running({ startedAt: ISO }) }) }));
  const f1 = formsOver(restart.t);
  await Promise.all(f1.map((f) => f.load()));
  const s1 = helper.screenOver(f1, restart.t);
  void s1.actions.restartAct.press(() => new Promise<never>(() => {}));
  assert.ok(s1.actions.restartAct.asking() !== null, "the Restart confirm is open");
  assert.equal(groupLabelAt(render(f1, s1), "general.restart#confirm"), "Confirm the restart");
  helper.endVisit(f1, Object.values(s1.actions));

  // Upgrade's open confirm: named "Confirm the upgrade", not "Upgrade to v0.19.0?".
  reset();
  const up = standIn(baseRoutes({ updates: () => AVAILABLE }));
  const f2 = formsOver(up.t);
  await Promise.all(f2.map((f) => f.load()));
  const s2 = helper.screenOver(f2, up.t);
  void s2.actions.upgradeAct.press(() => new Promise<never>(() => {}));
  assert.ok(s2.actions.upgradeAct.asking() !== null, "the Upgrade confirm is open");
  assert.equal(groupLabelAt(render(f2, s2), "general.upgrade#confirm"), "Confirm the upgrade");
  helper.endVisit(f2, Object.values(s2.actions));

  // Go Back's open confirm: named from the version it goes back to, and Read Their Notes sits before Cancel.
  reset();
  const back = standIn(baseRoutes({ updates: () => BACK }));
  const f3 = formsOver(back.t);
  await Promise.all(f3.map((f) => f.load()));
  const s3 = helper.screenOver(f3, back.t);
  void s3.actions.upgradeAct.press(() => new Promise<never>(() => {}));
  assert.ok(s3.actions.upgradeAct.asking() !== null, "the Go Back confirm is open");
  const out3 = render(f3, s3);
  assert.equal(groupLabelAt(out3, "general.upgrade#confirm-back"), "Confirm going back to v0.18.2");
  const nowAt = out3.indexOf('data-item="general.upgrade#back-now"');
  const notesAt = out3.indexOf('data-item="general.version#read-notes"');
  const cancelAt = out3.indexOf('data-item="general.upgrade#cancel"');
  assert.ok(nowAt >= 0 && notesAt >= 0 && cancelAt >= 0, "Go Back Now, Read Their Notes and Cancel are all drawn in the Go Back confirm");
  assert.ok(nowAt < notesAt && notesAt < cancelAt, `Read Their Notes comes before Cancel (Go Back Now ${nowAt}, Read Their Notes ${notesAt}, Cancel ${cancelAt})`);
  helper.endVisit(f3, Object.values(s3.actions));
});

test("leaving General or closing Settings resets its own temporary state: restart wait, move dialog, listing, listing error, pending upgrade, reading notes", async () => {
  reset();
  const state = updates({ running: running({ startedAt: ISO }), notesAvailable: true });
  const { calls, t } = standIn(baseRoutes({ updates: () => state, restart: () => json({ scheduled: true }, 202), notes: () => json({ title: "Release notes", markdown: "# Notes", url: null } satisfies UpdateNotes) }));
  const forms = formsOver(t);
  await Promise.all(forms.map((f) => f.load()));
  const screen = helper.screenOver(forms, t);
  const page = () => render(forms, screen);
  const ticks = async (n = 12) => {
    for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
  };
  let healthCalls = 0;
  let releaseHealth!: (r: Response) => void;
  const lateHealth = new Promise<Response>((r) => (releaseHealth = r));
  await withFetch(
    (url) => {
      if (url === "/api/health") return ++healthCalls === 1 ? json({ startedAt: ISO }) : lateHealth;
      if (url === "/api/updates") return json(state);
      if (url === "/api/settings") return json({ storage: { chatHomes: true } });
      if (url === "/api/settings/context-approval") return json({ allowWithoutAsking: true });
      if (url === "/api/settings/agent-cpu") return json(CPU);
      if (url === "/api/chats-folder") return json(folder());
      return json({ error: "no route" }, 404);
    },
    async () => {
      // 1. Restart wait: start it while the health read is held, then leave General and come back.
      void screen.actions.restartAct.press(async () => true);
      for (let i = 0; i < 80 && !(healthCalls >= 2 && screen.actions.restartAct.running()); i++) await ticks(1);
      assert.ok(page().includes("Sova is restarting. Waiting for it to answer…"), "the restart wait is drawn before leaving");
      assert.equal(buttonAt(page(), "general.restart"), "Restarting…", "the button says Restarting… while waiting");
      let stop = helper.openGeneral();
      await ticks();
      stop();
      stop = helper.openGeneral();
      await ticks();
      assert.equal(page().includes("Sova is restarting. Waiting for it to answer…"), false, "a new visit starts with no restart wait");
      assert.equal(buttonAt(page(), "general.restart"), "Restart Sova", "the button is Restart Sova again, not Restarting…");
      // The old visit's wait answers with a new start time: it must not revive the old visit.
      releaseHealth(json({ startedAt: ISO_LATER }));
      await ticks(20);
      assert.equal(page().includes("Sova is restarting. Waiting for it to answer…"), false, "the old wait does not resume");
      assert.equal(page().includes("Restarted just now."), false, "the old wait does not land on the new visit");
      stop();
      await ticks();

      // 2. Move dialog: open it, leave and come back, the dialog is closed.
      noteChatsFolder(folder());
      await screen.actions.changeAct.press(async () => true);
      assert.ok(page().includes('data-item="general.move-chats#confirm"'), "Change… opens the move dialog");
      stop = helper.openGeneral();
      await ticks();
      stop();
      stop = helper.openGeneral();
      await ticks();
      assert.equal(page().includes('data-item="general.move-chats#confirm"'), false, "the move dialog is closed at the new visit");

      // 3. Listing, listing error, pending upgrade, reading notes and a dialog error are cleared on leaving and reopening.
      const s = helper.generalUiSetters;
      formOf(forms, "Updates").field("general.update-source").pick({ kind: "release", tag: "" } as never);
      s.setListing(true);
      assert.ok(page().includes("Listing releases…"), "listing is drawn before leaving");
      s.setListError("the repository isn't reachable");
      s.setPendingUpgrade({ target: SHA, back: false });
      s.setReadingNotes(true);
      s.setDialogPreviewError("The folder can't be read.");
      assert.equal(screen.disclosure.disabled(), "Reading the release notes…", "reading notes is marked before leaving");
      stop();
      stop = helper.openGeneral();
      await ticks();
      const out = page();
      assert.equal(out.includes("Listing releases…"), false, "listing is cleared at the new visit");
      assert.equal(out.includes("the repository isn't reachable"), false, "the listing error is cleared at the new visit");
      assert.equal(screen.disclosure.disabled(), null, "the reading-notes flag is cleared at the new visit");
      const appliesBefore = calls.filter((c) => c.path === "/api/updates/apply").length;
      const outcome = await screen.actions.upgradeAct.press(async () => true);
      assert.equal(outcome.status, "failed", "a cleared pending upgrade does not act");
      assert.equal(screen.actions.upgradeAct.error()?.message, "There's no update on offer for what runs now. Check again.", "pressing Upgrade with no offer says so");
      assert.equal(calls.filter((c) => c.path === "/api/updates/apply").length, appliesBefore, "a stale pending upgrade from the old visit sends no apply");
      stop();
    },
  );
});

test("Done is the per-placement label on the move dialog's cancel-preview ButtonRow (Kit 82), and closes the finished dialog", async () => {
  reset();
  const { t } = standIn(baseRoutes({ updates: () => updates() }));
  const forms = formsOver(t);
  await Promise.all(forms.map((f) => f.load()));
  const doneFolder = folder({ move: move({ phase: "done", finishedAt: ISO }) });
  const s = helper.generalUiSetters;
  s.setDialogOpen("/home/u/new-chats");
  s.setDialogPicking(false);
  s.setDialogFolder("/home/u/new-chats");
  s.setDialogStarted(true);
  noteChatsFolder(doneFolder);
  const screen = helper.screenOver(forms, t);
  const page = () => render(forms, screen);
  assert.equal(buttonAt(page(), "general.move-chats#cancel-preview"), "Done", "the finished dialog's button says Done");
  assert.equal(page().includes(">Cancel</button>"), false, "not Cancel in the finished dialog");
  await screen.actions.cancelPreviewAct.press(async () => true);
  assert.equal(page().includes('data-item="general.move-chats#confirm"'), false, "Done closes the finished dialog");

  // Before the move starts the same part is Cancel.
  reset();
  noteChatsFolder(folder());
  s.setDialogOpen("/home/u/new-chats");
  s.setDialogPicking(false);
  s.setDialogFolder("/home/u/new-chats");
  const forms2 = formsOver(t);
  await Promise.all(forms2.map((f) => f.load()));
  const screen2 = helper.screenOver(forms2, t);
  const out = render(forms2, screen2);
  assert.equal(buttonAt(out, "general.move-chats#cancel-preview"), "Cancel", "before the move starts the same part says Cancel");
});

test("opening the move dialog again starts fresh (per-item reset): an old preview error and picking state are gone", async () => {
  reset();
  const { t } = standIn(baseRoutes({ updates: () => updates() }));
  const forms = formsOver(t);
  await Promise.all(forms.map((f) => f.load()));
  noteChatsFolder(folder({ path: "/home/u/chats" }));
  const screen = helper.screenOver(forms, t);
  const page = () => render(forms, screen);
  await screen.actions.changeAct.press(async () => true);
  assert.ok(page().includes('data-item="general.move-chats#confirm"'), "Change… opens the dialog");
  helper.generalUiSetters.setDialogPreviewError("The folder can't be read.");
  helper.generalUiSetters.setDialogPicking(false);
  assert.ok(page().includes("The folder can't be read."));
  await screen.actions.cancelPreviewAct.press(async () => true);
  assert.equal(page().includes('data-item="general.move-chats#confirm"'), false, "Cancel closes it");
  await screen.actions.changeAct.press(async () => true);
  const again = page();
  assert.ok(again.includes('data-item="general.move-chats#confirm"'));
  assert.equal(again.includes("The folder can't be read."), false, "the previous visit's preview error is gone");
  helper.endVisit(forms, Object.values(screen.actions));
});

test("Update from is a select over today's four options; Branch and Release parts stay editable and save through the form", async () => {
  reset();
  const served = updates({
    releases: {
      at: ISO,
      releases: [release("v0.19.0", { newest: true }), release("v0.18.2", { running: true, date: "2026-09-01" }), release("v0.17.0", { withdrawn: { why: "bad build", at: ISO }, date: "2026-08-01" })],
    },
  });
  const saveBodies: unknown[] = [];
  const { calls, t } = standIn(
    baseRoutes({
      updates: () => served,
      apply: () => json(served),
    }),
  );
  // The Updates form's PUT saves the whole policy.
  const recording: Transport = async (path, init) => {
    if (path === "/api/updates/settings" && init?.method === "PUT") {
      saveBodies.push(JSON.parse(String(init.body)));
      return json(served);
    }
    return t(path, init);
  };
  const forms = formsOver(recording);
  await Promise.all(forms.map((f) => f.load()));
  const screen = helper.screenOver(forms, recording);
  const page = () => render(forms, screen);
  const updatesForm = formOf(forms, "Updates");
  const source = updatesForm.field("general.update-source") as never as { pick(v: unknown): void; value(): unknown };

  const ready = page();
  for (const [key, label] of [["stable", "Stable releases"], ["master", "Latest changes (master)"], ["branch", "A branch"], ["release", "A specific release"]] as const) {
    const option = new RegExp(`<option[^>]*data-item="general\\.update-source#${key}"[^>]*>([^<]*)</option>`).exec(ready);
    assert.equal(option?.[1], label, `${key} is an option named "${label}"`);
    assert.equal(/\sselected/.test(option![0]), key === "stable", `only the saved source is selected (${key})`);
  }
  assert.ok(ready.includes("Always Sova's own repository. Changing it installs nothing."));

  source.pick({ kind: "branch", branch: "" });
  const branchOut = page();
  assert.ok(branchOut.includes('data-item="general.update-source#branch-name"'), "A branch reveals Branch");
  assert.ok(branchOut.includes('placeholder="feat/name"'));
  assert.equal(updatesForm.problem(), "Updates: Name the branch.");
  assert.equal(textAt(branchOut, "general.update-source#problems"), "Name the branch.", "a blank branch says so under its row");
  assert.equal((await updatesForm.save()).status, "skipped");
  source.pick({ kind: "branch", branch: "feat/x" });
  assert.deepEqual(await updatesForm.save(), { status: "saved", notes: [] });
  assert.deepEqual(saveBodies.at(-1), { source: { kind: "branch", branch: "feat/x" }, autoCheck: true, autoUpgrade: false });

  source.pick({ kind: "release", tag: "" });
  const releaseOut = page();
  assert.ok(releaseOut.includes("Choose a release"), "GEN-070's line while no release is chosen");
  assert.ok(releaseOut.includes("v0.19.0"), "the eligible releases are listed");
  assert.ok(releaseOut.includes("v0.18.2"));
  assert.equal(releaseOut.includes("v0.17.0"), false, "a withdrawn release isn't offered");
  source.pick({ kind: "release", tag: "v0.18.2" });
  assert.deepEqual(await updatesForm.save(), { status: "saved", notes: [] });
  assert.deepEqual(saveBodies.at(-1), { source: { kind: "release", tag: "v0.18.2" }, autoCheck: true, autoUpgrade: false }, "holding a release saves Upgrade automatically off");
  assert.equal(calls.filter((c) => c.path === "/api/updates/settings").length, 0, "saves went through the form's own transport");
});

test("General's Release list is Kit 67's choicesFrom view: live labels in order, withdrawn omitted, a stored tag outside draws #outside raw and selected, and the listing lines stay", async () => {
  reset();
  const live = [release("v0.19.0", { newest: true, date: null }), release("v0.18.2", { running: true, date: null }), release("v0.17.0", { withdrawn: { why: "bad build", at: ISO }, date: null })];
  const releases = { at: ISO, releases: live };
  const open = async (state: UpdatesState) => {
    reset();
    const { t } = standIn(baseRoutes({ updates: () => state }));
    const forms = formsOver(t);
    await Promise.all(forms.map((f) => f.load()));
    const screen = helper.screenOver(forms, t);
    const form = formOf(forms, "Updates");
    return { form, page: () => render(forms, screen), pick: (v: unknown) => (form.field("general.update-source") as never as { pick(v: unknown): void }).pick(v) };
  };

  const listed = await open(updates({ releases }));
  listed.pick({ kind: "release", tag: "" });
  const out = listed.page();
  const a = out.indexOf('data-item="general.update-source#tag#v0.19.0"');
  const b = out.indexOf('data-item="general.update-source#tag#v0.18.2"');
  assert.ok(a >= 0 && b > a, "the live releases are the dropdown's options, in the list's order");
  assert.ok(out.includes("v0.19.0 · newest"), "the label is releaseOptionLabel's");
  assert.ok(out.includes("v0.18.2 · runs now"), "the label carries runs now");
  assert.equal(out.includes("v0.17.0"), false, "a withdrawn release isn't offered");
  assert.equal(out.includes('data-item="general.update-source#tag#outside"'), false, "no empty outside option while no release is chosen");
  assert.ok(out.includes('data-item="general.update-source#listing"') && out.includes("Choose a release"), "GEN-070's line stays");

  const stored = await open(updates({ settings: { source: { kind: "release", tag: "v0.16.0" }, autoCheck: true, autoUpgrade: false }, releases }));
  const outsideOut = stored.page();
  const card = /<option[^>]*data-item="general\.update-source#tag#outside"[^>]*>[\s\S]*?<\/option>/.exec(outsideOut)?.[0] ?? "";
  assert.ok(card, "the stored tag outside the live list draws #outside");
  assert.match(card, /<option[^>]*\sselected/, "the outside tag is selected");
  assert.match(card, /v0\.16\.0/, "the outside tag is labelled by its raw text");
  assert.ok(outsideOut.includes('data-item="general.update-source#tag#v0.19.0"'), "the live options still draw beside the outside tag");

  const none = await open(updates({ releases: { at: ISO, releases: [] } }));
  none.pick({ kind: "release", tag: "" });
  assert.ok(none.page().includes('data-item="general.update-source#no-release"') && none.page().includes("No release this copy can install was found."), "the no-release line stays");
  const failed = await open(updates({ releases: { at: ISO, releases: [], error: "the repository isn't reachable" } }));
  failed.pick({ kind: "release", tag: "" });
  assert.ok(failed.page().includes('data-item="general.update-source#list-error"') && failed.page().includes("Couldn't list the releases. the repository isn't reachable"), "the list-error line stays");
});

test("opening General makes today's five reads, once each, and no browser-prefs request", async () => {
  reset();
  const seen: string[] = [];
  const answers: Record<string, unknown> = {
    "/api/updates": updates(),
    "/api/settings": { storage: { chatHomes: true } },
    "/api/settings/context-approval": { allowWithoutAsking: true },
    "/api/settings/agent-cpu": CPU,
    "/api/chats-folder": folder(),
  };
  let stop: (() => void) | null = null;
  await withFetch(
    (url) => {
      seen.push(url);
      if (url in answers) return json(answers[url]);
      return json({ error: "no route" }, 404);
    },
    async () => {
      stop = helper.openGeneral();
      for (let i = 0; i < 10 && seen.length < 5; i++) await new Promise((r) => setTimeout(r, 0));
    },
  );
  stop!();
  assert.deepEqual(seen.sort(), ["/api/chats-folder", "/api/settings", "/api/settings/agent-cpu", "/api/settings/context-approval", "/api/updates"], "today's open reads: one each");
});

test("the Updates block says what runs and its one state, and its heading carries the dot only while an update waits", async () => {
  const drawn = async (state: UpdatesState): Promise<string> => {
    reset();
    const { t } = standIn(baseRoutes({ updates: () => state }));
    const forms = formsOver(t);
    await Promise.all(forms.map((f) => f.load()));
    return render(forms, helper.screenOver(forms, t));
  };
  const headed = (out: string): string => out.slice(out.indexOf('data-item="frame:general#section-updates"'), out.indexOf('data-item="general.version#line"'));

  const waiting = await drawn(AVAILABLE);
  assert.match(textAt(waiting, "general.version"), /v0\.18|Sova|master/, "the version that runs is in the Updates block");
  assert.match(textAt(waiting, "general.check-now#status"), /^Update available: v0\.19\.0\s+Checked /, "the state first, then when it was checked");
  assert.ok(headed(waiting).includes('class="update-dot"') && headed(waiting).includes("update available"), "the heading's dot, and its words for a screen reader");

  const upgrading = await drawn({ ...AVAILABLE, job: job({ state: "running" }) });
  assert.match(textAt(upgrading, "general.check-now#status"), /^Upgrading to /, "an upgrade that runs is the state");
  assert.equal(upgrading.includes("Update available"), false, "the offer it took is no longer said");

  const quiet = await drawn(updates());
  assert.equal(headed(quiet).includes("update-dot"), false, "no dot with nothing to install");
  assert.match(textAt(quiet, "general.check-now#status"), /^Not checked yet\.$/);
});

test("the Release row says it is listing the releases, then why it couldn't, and asks only once", async () => {
  reset();
  let answer!: (r: Response) => void;
  const { calls, t } = standIn(baseRoutes({ updates: () => updates({ releases: null }) }));
  const held: Transport = (path, init) => (path === "/api/updates/releases" ? (calls.push({ path, method: "POST", body: undefined }), new Promise<Response>((r) => (answer = r))) : t(path, init));
  const forms = formsOver(held);
  await Promise.all(forms.map((f) => f.load()));
  const screen = helper.screenOver(forms, held);
  const row = () => textAt(render(forms, screen), "general.update-source#listing");
  formOf(forms, "Updates").field("general.update-source").pick({ kind: "release", tag: "" } as never);

  const asked = helper.listReleases(held);
  assert.match(row(), /Listing releases…/);
  void helper.listReleases(held);
  answer(json({ error: "The repository isn't reachable" }, 502));
  await asked;
  assert.match(row(), /Couldn't list the releases\. The repository isn't reachable\./);
  await helper.listReleases(held);
  assert.equal(calls.filter((c) => c.path === "/api/updates/releases").length, 1, "neither a second ask nor a failure lists again");
});
