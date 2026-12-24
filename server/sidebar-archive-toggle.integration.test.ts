// The Archive opens and closes from its heading when Folders is empty (§app.session-list/regions-top-and-archive), in a
// real Chrome: the app's own build, every request answered here (no server, no network). The list is a project-only
// setup: one standalone project with 2 open sessions, 3 archived sessions, nothing for Folders. The Archive starts
// closed, one click on its heading opens it (a date section shows), the next closes it, and a list refresh leaves it
// closed. The list is read as the server answers it: the page's first read (scope=open) leaves archived rows out and counts
// them in a header. With every chat archived that read holds no row at all, and the sidebar still says Folders · 0 over a
// closed Archive; "0 sessions" stands only when there are none. Chrome or Chromium must be installed (as the tour tests: nothing is downloaded).
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { after, before, test } from "node:test";
import type { Browser, Page, WebSocketRoute } from "playwright-core";
import type { ProjectSummary } from "../shared/projects";
import type { MeshInfo, SessionSummary } from "../shared/protocol";
import { ARCHIVED_COUNT_HEADER, ARCHIVED_GLANCE_HEADER, archivedGlance, inOpenScope, LIST_VERSION_HEADER } from "../src/lib/summary-diff";
import { launchTourBrowser } from "./tours/browser";
import { builtApp } from "./built-app.test.helper";

const ORIGIN = "http://sova.test";
/** This tree's app, built once for every file that serves it (built-app.test.helper.ts). */
const dist = await builtApp();
let browser: Browser;

before(async () => {
  browser = await launchTourBrowser();
});
after(async () => {
  await browser?.close();
});

const T0 = Date.parse("2026-10-20T12:00:00.000Z");
const iso = (minAgo: number) => new Date(T0 - minAgo * 60_000).toISOString();
const SOLO = "/w/projects/solo";

function row(id: string, cwd: string, minAgo: number, extra: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id,
    path: `/w/sessions/${id}.jsonl`,
    cwd,
    title: `Task ${id}`,
    createdAt: iso(minAgo + 60),
    lastActiveAt: iso(minAgo),
    model: "mock/m1",
    context: { tokens: 1, window: 100_000 },
    live: null,
    origin: "web",
    archived: false,
    busy: false,
    ...extra,
  } as SessionSummary;
}

const projects = [{ id: "prj_solo", name: "Solo", root: SOLO, origin: "folder", createdAt: iso(9999), space: { kind: "standalone" } } as unknown as ProjectSummary];
const sessions: SessionSummary[] = [
  ...[0, 1].map((i) => row(`solo-${i}`, SOLO, 20 + i, { project: { projectId: "prj_solo", projectName: "Solo", kind: "coding" } } as Partial<SessionSummary>)),
  ...[0, 1, 2].map((i) => row(`old-${i}`, "/w/old/notes", 60 * 24 * 40 + i, { archived: true })),
];

const CONTENT: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".webmanifest": "application/manifest+json" };

/** How many times the page read the session list. */
let listReads = 0;

interface Setup {
  /** This computer's sessions; a test changes `rows` to change what the next read answers. */
  store?: { rows: SessionSummary[]; version?: number };
  /** One connected peer's sessions: the mesh is on. */
  peer?: SessionSummary[];
  /** The host menu's stored choice. */
  host?: string;
  /** The session feed speaks rows, at version 1 of epoch "e1" (a read answers at the store's, 1 unless it says): its sockets land here, for the test to send frames on. */
  feed?: WebSocketRoute[];
  /** An extension on the list: what it answers for `list` (people, Kim chosen in the person menu) or `list-top`. */
  ext?: { place: "list" | "list-top"; answer: unknown };
  width?: number;
  waitFor?: string;
}

async function open({ store = { rows: sessions }, peer, host, feed, ext, width = 1280, waitFor: ready = ".sidebar-archive > summary" }: Setup = {}): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width, height: 800 } });
  await ctx.addInitScript(({ h, person }) => {
    sessionStorage.setItem("sova:launched", "1");
    if (h) localStorage.setItem("sova:host-filter", h);
    if (person) localStorage.setItem("sova:person-filter", person);
    // Every empty-list title the page showed, a passing one too.
    const said: string[] = ((window as unknown as { emptySaid: string[] }).emptySaid = []);
    new MutationObserver(() => {
      for (const el of document.querySelectorAll(".sidebar-list .empty-title")) if (el.textContent && said.at(-1) !== el.textContent) said.push(el.textContent);
    }).observe(document, { childList: true, subtree: true, characterData: true });
  }, { h: host, person: ext?.place === "list" ? "kim" : undefined });
  const page = await ctx.newPage();
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.routeWebSocket(/.*/, (ws) => {
    if (!feed || !ws.url().includes("feed=sessions")) return;
    feed.push(ws);
    ws.send(JSON.stringify({ type: "rows_hello", epoch: "e1", version: 1 }));
  });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) return route.abort();
    const p = url.pathname;
    if (p === "/api/sessions") {
      listReads++;
      if (url.searchParams.get("scope") !== "open") return route.fulfill(json(store.rows));
      const left = archivedGlance(store.rows);
      const headers = { [ARCHIVED_COUNT_HEADER]: String(left.archive), [ARCHIVED_GLANCE_HEADER]: `${left.main},${left.folders}`, ...(feed && { [LIST_VERSION_HEADER]: `e1:${store.version ?? 1}` }) };
      return route.fulfill({ ...json(store.rows.filter(inOpenScope)), headers });
    }
    if (p === "/api/sessions/archive") {
      const { path, archived } = route.request().postDataJSON() as { path: string; archived: boolean };
      store.rows = store.rows.map((s) => (s.path === path ? { ...s, archived } : s));
      return route.fulfill(json(store.rows.find((s) => s.path === path)));
    }
    if (p === "/api/sessions/dir") return route.fulfill(json({ sessionsDir: "/w/sessions", home: "/w" }));
    if (ext && p === "/api/extensions") return route.fulfill(json([{ id: "people", title: "People", status: "ok", page: false, offers: { screens: [ext.place] } }]));
    if (ext && p === `/ext/people/api/screens/${ext.place}`) return route.fulfill(json(ext.answer));
    if (peer && p === "/api/mesh") {
      const mesh = { enabled: true, self: { id: "here", label: "Here", hostname: "here" }, peers: [{ id: "far", label: "Far", state: "up" }], sync: [], frontDoor: null };
      return route.fulfill(json(mesh as unknown as MeshInfo));
    }
    if (peer && p === "/api/mesh/sessions") return route.fulfill(json({ peers: [{ id: "far", label: "Far", state: "up", sessions: peer }] }));
    if (p === "/api/projects") return route.fulfill(json({ projects }));
    if (p === "/api/orgs") return route.fulfill(json({ operator: { name: "Operator" }, orgs: [] }));
    if (p === "/api/overseer/attention") return route.fulfill(json({ generatedAt: T0, counts: { act: 0, decide: 0, fyi: 0 }, items: [] }));
    if (p === "/api/overseer") return route.fulfill(json({ history: [], badge: { act: 0, decide: 0 }, unread: 0, proactivity: "badge", busy: false }));
    if (p === "/api/session-groups") return route.fulfill(json([]));
    if (p === "/api/schedules") return route.fulfill(json({ schedules: [] }));
    if (p === "/api/settings") return route.fulfill(json({ experimental: {}, alignment: { review: false } }));
    if (p.startsWith("/api/") || p.startsWith("/ws") || p === "/sw.js") return route.fulfill(json({}, 404));
    const file = normalize(join(dist, p === "/" ? "index.html" : p));
    if (file.startsWith(dist) && existsSync(file) && statSync(file).isFile()) {
      const ext = /\.[a-z0-9]+$/.exec(file)?.[0] ?? "";
      return route.fulfill({ status: 200, contentType: CONTENT[ext] ?? "application/octet-stream", body: readFileSync(file) });
    }
    return route.fulfill({ status: 200, contentType: "text/html", body: readFileSync(join(dist, "index.html")) });
  });
  await page.goto(`${ORIGIN}/`);
  await page.locator(ready).first().waitFor({ timeout: 20_000 });
  return page;
}

const archiveOpen = (page: Page) => page.evaluate(() => document.querySelector<HTMLDetailsElement>("details.sidebar-archive")!.open);

/** Long enough for the sidebar to put back an `open` it holds (it did within 300 ms). */
const SETTLE_MS = 600;

test("with Folders at 0 the Archive starts closed and its heading opens and closes it, through a list refresh", async () => {
  const page = await open();
  try {
    assert.equal((await page.locator(".sidebar-folders > summary .sidebar-region-count").textContent())?.trim(), "· 0", "nothing in Folders");
    assert.equal((await page.locator(".sidebar-archive > summary .sidebar-region-count").textContent())?.trim(), "· 3");
    await page.waitForTimeout(SETTLE_MS);
    assert.equal(await archiveOpen(page), false, "closed on load");

    const head = page.locator(".sidebar-archive > summary");
    await head.click();
    await page.locator(".sidebar-archive .archive-date > summary").first().waitFor({ state: "visible", timeout: 10_000 });
    await page.waitForTimeout(SETTLE_MS);
    assert.equal(await archiveOpen(page), true, "open after one click");

    await head.click();
    await page.waitForTimeout(SETTLE_MS);
    assert.equal(await archiveOpen(page), false, "closed after the next click");

    const before = listReads;
    await page.evaluate(() => window.dispatchEvent(new Event("sova:list-refresh")));
    await assert.doesNotReject(waitFor(() => listReads > before), "the refresh read the list again");
    await page.waitForTimeout(SETTLE_MS);
    assert.equal(await archiveOpen(page), false, "still closed after a list refresh");
  } finally {
    await page.context().close();
  }
});

const archivedOnly = () => sessions.filter((s) => s.archived);
const countOf = async (page: Page, region: string) => (await page.locator(`.sidebar-${region} > summary .sidebar-region-count`).textContent())?.trim();
const emptyTitles = (page: Page) => page.locator(".sidebar-list .empty-title").allTextContents();

/** The sidebar with every chat of this computer archived: both regions, the Archive closed, no word of an empty list. */
async function assertArchivedOnly(page: Page, when: string, archived = 3) {
  await page.waitForTimeout(SETTLE_MS);
  assert.deepEqual(await emptyTitles(page), [], `${when}: no "0 sessions" screen`);
  assert.equal(await countOf(page, "folders"), "· 0", when);
  assert.equal((await page.locator(".sidebar-folders .sidebar-region-note").textContent())?.trim(), "No sessions outside your projects. The archive below has the rest.", when);
  assert.equal(await countOf(page, "archive"), `· ${archived}`, when);
  assert.equal(await archiveOpen(page), false, `${when}: the Archive is closed`);
  assert.equal((await page.locator("#session-count").textContent())?.trim(), `${archived} sessions`, `${when}: the spoken count`);
}

const refreshList = async (page: Page) => {
  const before = listReads;
  await page.evaluate(() => window.dispatchEvent(new Event("sova:list-refresh")));
  await waitFor(() => listReads > before);
};

for (const width of [1280, 390])
  test(`with only archived sessions the list says Folders · 0 over a closed Archive, never 0 sessions (${width} px)`, async () => {
    const page = await open({ store: { rows: archivedOnly() }, width });
    try {
      await assertArchivedOnly(page, "on load");

      // The rows land while the Archive opens: neither region is taken down for it, so the heading keeps the focus.
      await page.evaluate(() => {
        for (const d of document.querySelectorAll(".sidebar-folders, .sidebar-archive")) d.setAttribute("data-same", "");
      });
      const head = page.locator(".sidebar-archive > summary");
      await head.focus();
      await page.keyboard.press("Enter");
      await page.locator(".sidebar-archive .archive-date > summary").first().waitFor({ state: "visible", timeout: 10_000 });
      await page.waitForTimeout(SETTLE_MS);
      assert.equal(await archiveOpen(page), true, "one press opens it");
      assert.deepEqual(await emptyTitles(page), []);
      assert.equal(await page.locator(".sidebar-folders[data-same], .sidebar-archive[data-same]").count(), 2, "the regions stay the nodes they were");
      assert.equal(await head.evaluate((el) => el === document.activeElement), true, "the heading keeps the focus");

      await head.click();
      await assertArchivedOnly(page, "closed again");
      await refreshList(page);
      await assertArchivedOnly(page, "after a refresh");
    } finally {
      await page.context().close();
    }
  });

test("with only archived sessions a search says 0 matches of them, and the folded pane keeps a door to both regions", async () => {
  const page = await open({ store: { rows: archivedOnly() } });
  try {
    await page.locator("#session-search").fill("zzz");
    await waitForAsync(async () => (await emptyTitles(page)).join("|") === "0 of 3 match “zzz”.");
    await page.locator("#session-search").fill("");
    await refreshList(page);
    await assertArchivedOnly(page, "after a search");

    await page.getByRole("button", { name: "Collapse sessions pane" }).click();
    const doors = page.locator(".spine-region");
    await doors.first().waitFor();
    assert.deepEqual(await doors.locator(".spine-count").allTextContents(), ["0", "3"], "Folders and the Archive");
    await doors.first().click();
    await assertArchivedOnly(page, "through the Folders door");
  } finally {
    await page.context().close();
  }
});

test("archiving the last open chat leaves Folders · 0 over the Archive", async () => {
  const page = await open({ store: { rows: [row("last", "/w/notes", 5), ...archivedOnly()] }, waitFor: ".sidebar-list a.session-row" });
  try {
    await page.locator(".sidebar-list a.session-row").first().click({ button: "right" });
    const before = listReads;
    await page.getByRole("menuitem", { name: /^Archive/ }).click();
    await waitFor(() => listReads > before);
    await assertArchivedOnly(page, "after archiving", 4);
  } finally {
    await page.context().close();
  }
});

/** Puts the keyboard focus on the Folders heading and records every empty screen built from here on. */
const watchFolders = (page: Page) =>
  page.evaluate(() => {
    document.querySelector(".sidebar-folders")!.setAttribute("data-same", "");
    document.querySelector<HTMLElement>(".sidebar-folders > summary")!.focus();
    // From the records, not the page: a node built and removed in one task is in them alone.
    const built: string[] = ((window as unknown as { emptyBuilt: string[] }).emptyBuilt = []);
    new MutationObserver((records) => {
      for (const n of records.flatMap((r) => [...r.addedNodes])) if (n instanceof Element && (n.matches(".empty") || n.querySelector(".empty"))) built.push(n.textContent ?? "");
    }).observe(document.querySelector(".sidebar-list")!, { childList: true, subtree: true });
  });

/** Since `watchFolders`: no empty screen was built, and Folders is the same node with its heading focused. */
async function assertFoldersHeld(page: Page, when: string) {
  assert.deepEqual(await page.evaluate(() => (window as unknown as { emptyBuilt: string[] }).emptyBuilt), [], `${when}: no empty screen, not for a moment`);
  assert.equal(await page.locator(".sidebar-folders[data-same]").count(), 1, `${when}: Folders is the node it was`);
  assert.equal(await page.locator(".sidebar-folders > summary").evaluate((el) => el === document.activeElement), true, `${when}: its heading keeps the focus`);
}

/** One live update: the only chat, archived or not, at the version after `from`. */
const sendUpdate = (feed: WebSocketRoute[], only: SessionSummary, from: number, archived: boolean) => {
  const frame = { type: "rows", epoch: "e1", from, to: from + 1, upsert: [{ ...only, archived }], remove: [], archived: archived ? 1 : 0, glance: archived ? [1, 1] : [0, 0] };
  for (const ws of feed) ws.send(JSON.stringify(frame));
};

test("the only chat unarchived and archived again by live updates: no empty screen is ever built, and the Folders heading keeps the focus", async () => {
  const only = row("only", "/w/notes", 5, { archived: true });
  const feed: WebSocketRoute[] = [];
  const page = await open({ store: { rows: [only] }, feed });
  try {
    await assertArchivedOnly(page, "on load", 1);
    const reads = listReads;
    await watchFolders(page);
    const update = async (from: number, archived: boolean) => {
      sendUpdate(feed, only, from, archived);
      await page.locator(".sidebar-folders > summary .sidebar-region-count", { hasText: archived ? "· 0" : "· 1" }).waitFor({ timeout: 10_000 });
      await page.waitForTimeout(SETTLE_MS);
      await assertFoldersHeld(page, archived ? "archived" : "unarchived");
    };
    await update(1, false);
    assert.equal(await page.locator(".sidebar-archive").count(), 0, "nothing archived any more");
    await update(2, true);
    await assertArchivedOnly(page, "archived again", 1);
    assert.equal(listReads, reads, "the updates alone moved the list, no read");
  } finally {
    await page.context().close();
  }
});

test("the only chat unarchived while a list read runs that then fails: the waiting update lands with no empty screen built", async () => {
  const only = row("only", "/w/notes", 5, { archived: true });
  const feed: WebSocketRoute[] = [];
  const store: Setup["store"] = { rows: [only] };
  const page = await open({ store, feed });
  try {
    await assertArchivedOnly(page, "on load", 1);
    let fail!: () => void;
    const failed = new Promise<void>((r) => (fail = r));
    let held = 0;
    await page.route(/\/api\/sessions(\?|$)/, async (route) => {
      if (held++) return route.fallback();
      await failed;
      return route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
    });
    await watchFolders(page);
    await page.evaluate(() => window.dispatchEvent(new Event("sova:list-refresh")));
    await waitFor(() => held > 0);
    sendUpdate(feed, only, 1, false);
    store.rows = [{ ...only, archived: false }];
    store.version = 2;
    await page.waitForTimeout(SETTLE_MS);
    assert.equal(await countOf(page, "folders"), "· 0", "the update waits for the read");
    fail();
    await page.locator(".sidebar-folders > summary .sidebar-region-count", { hasText: "· 1" }).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(SETTLE_MS);
    await assertFoldersHeld(page, "the read failed");
    assert.equal(await page.locator(".sidebar-archive").count(), 0, "nothing archived any more");
  } finally {
    await page.context().close();
  }
});

const owned = (s: SessionSummary, owner: string): SessionSummary => ({ ...s, labels: { people: { owner } } });
/** 3 archived chats, the first one Kim's; `open` of Lee's not archived. */
const ownedRows = (open: number) => [...Array.from({ length: open }, (_, i) => owned(row(`lee-${i}`, "/w/notes", 5 + i), "lee")), ...archivedOnly().map((s, i) => owned(s, i ? "lee" : "kim"))];
/** The two ways an extension narrows the list to Kim's chats: its people, with Kim chosen in the person menu, and a filter of its own. */
const KIMS: { what: string; ext: NonNullable<Setup["ext"]>; spoken: Record<"none" | "two" | "read", string> }[] = [
  {
    what: "a person chosen",
    ext: { place: "list", answer: { people: [{ id: "kim", name: "Kim Ortega", initials: "KO" }, { id: "lee", name: "Lee Varga", initials: "LV" }], ownerKey: "owner" } },
    spoken: { none: "0 of 0 sessions", two: "0 of 2 sessions", read: "1 of 5 sessions" },
  },
  {
    what: "an extension's filter",
    ext: { place: "list-top", answer: { controls: [{ kind: "tabs", id: "view", label: "Whose sessions", default: "mine", options: [{ id: "mine", label: "Mine", show: { label: { key: "owner" }, is: ["kim"] } }, { id: "team", label: "Team" }] }] } },
    spoken: { none: "0 sessions. This filter applies to archived sessions too.", two: "0 sessions. 2 hidden by this filter.", read: "1 session. 2 hidden, and 2 archived." },
  },
];
for (const { what, ext, spoken } of KIMS) {
  const spokenIs = (page: Page, want: string) => waitForAsync(async () => (await page.locator("#session-count").textContent())?.trim() === want);

  test(`with ${what} and only archived sessions, nobody says how many match before they are read`, async () => {
    const page = await open({ store: { rows: ownedRows(0) }, ext });
    try {
      await spokenIs(page, spoken.none);
      await page.waitForTimeout(SETTLE_MS);
      assert.deepEqual(await emptyTitles(page), [], "neither 0 sessions nor 0 of 3");
      assert.equal(await countOf(page, "folders"), "· 0");
      assert.equal(await archiveOpen(page), false);
    } finally {
      await page.context().close();
    }
  });

  test(`with ${what} and none of the open sessions passing, the list and the spoken count leave out the archived ones not read yet`, async () => {
    const page = await open({ store: { rows: ownedRows(2) }, ext });
    try {
      await spokenIs(page, spoken.two);
      assert.deepEqual(await emptyTitles(page), ["0 of 2 sessions match this filter."]);
      // Read, one archived chat passes: the count takes them in, and the list no longer says none match.
      await page.locator(".sidebar-archive > summary").click();
      await spokenIs(page, spoken.read);
      assert.deepEqual(await emptyTitles(page), []);
      assert.equal(await countOf(page, "archive"), "· 1");
    } finally {
      await page.context().close();
    }
  });
}

/** The spoken count and the list's own line, once the spoken one reads `want`: the same two numbers. */
async function assertNoneMatch(page: Page, n: number) {
  await waitForAsync(async () => (await page.locator("#session-count").textContent())?.trim() === `0 of ${n} sessions`);
  await page.waitForTimeout(SETTLE_MS);
  assert.equal((await page.locator("#session-count").textContent())?.trim(), `0 of ${n} sessions`, "spoken");
  assert.deepEqual(await emptyTitles(page), [`0 of ${n} sessions match this filter.`], "on screen");
}

test("with a person and a peer chosen, both counts take in this computer's archived sessions not read yet", async () => {
  // The peer's one session is Lee's; the 3 archived here are left out by the host filter, whoever's they are.
  const page = await open({ store: { rows: ownedRows(0) }, ext: KIMS[0]!.ext, peer: [owned(row("far-0", "/w/far", 5), "lee")], host: "far", waitFor: ".app-sidebar" });
  try {
    await assertNoneMatch(page, 4);
  } finally {
    await page.context().close();
  }
});

for (const { whose, kims } of [{ whose: "one of them theirs", kims: 1 }, { whose: "none of them theirs", kims: 0 }])
  test(`with a person chosen and only archived sessions, 0 of 0 is spoken until the Archive is read, then the real numbers (${whose})`, async () => {
    const page = await open({ store: { rows: archivedOnly().map((s, i) => owned(s, i < kims ? "kim" : "lee")) }, ext: KIMS[0]!.ext });
    const spoken = async () => (await page.locator("#session-count").textContent())?.trim();
    try {
      await waitForAsync(async () => (await spoken()) === "0 of 0 sessions");
      await page.waitForTimeout(SETTLE_MS);
      assert.equal(await spoken(), "0 of 0 sessions");
      assert.deepEqual(await emptyTitles(page), [], "nothing on screen says how many match");
      await page.locator(".sidebar-archive > summary").click();
      if (kims) {
        await waitForAsync(async () => (await spoken()) === "1 of 3 sessions");
        await page.waitForTimeout(SETTLE_MS);
        assert.equal(await spoken(), "1 of 3 sessions");
        assert.deepEqual(await emptyTitles(page), [], "one matches");
        assert.equal(await countOf(page, "archive"), "· 1");
      } else await assertNoneMatch(page, 3);
    } finally {
      await page.context().close();
    }
  });

test("with no session at all the list says 0 sessions, with no Folders and no Archive", async () => {
  const page = await open({ store: { rows: [] }, waitFor: ".sidebar-list .empty-title" });
  try {
    for (const when of ["on load", "after a refresh"]) {
      await page.waitForTimeout(SETTLE_MS);
      assert.match((await emptyTitles(page)).join("|"), /^0 sessions in ~?\/.*sessions\.$/, when);
      assert.equal(await page.locator(".sidebar-folders, .sidebar-archive").count(), 0, when);
      if (when === "on load") await refreshList(page);
    }
  } finally {
    await page.context().close();
  }
});

test("filtered to this computer, archived sessions not read yet pass: no word of an empty list", async () => {
  const page = await open({ store: { rows: archivedOnly() }, peer: [row("far-0", "/w/far", 5)], host: ":self" });
  try {
    await page.waitForTimeout(SETTLE_MS);
    assert.deepEqual(await emptyTitles(page), [], "3 archived sessions pass the filter");
    assert.equal(await countOf(page, "archive"), "· 3");
    assert.equal((await page.locator("#session-count").textContent())?.trim(), "3 of 4 sessions");
  } finally {
    await page.context().close();
  }
});

test("filtered to a peer with no sessions, archived sessions not read yet here are left out by the filter, never 0 sessions on disk", async () => {
  const page = await open({ store: { rows: archivedOnly() }, peer: [], host: "far", waitFor: ".sidebar-list .empty-title" });
  try {
    const left = ["0 of 3 sessions match this filter."];
    await waitForAsync(async () => (await emptyTitles(page)).join("|") === left[0]);
    await refreshList(page);
    await page.waitForTimeout(SETTLE_MS);
    assert.deepEqual(await emptyTitles(page), left, "after a refresh");
    assert.equal(await page.locator(".sidebar-archive").count(), 0, "the peer has none archived");
    assert.equal((await page.locator("#session-count").textContent())?.trim(), "0 of 3 sessions");
    const said = await page.evaluate(() => (window as unknown as { emptySaid: string[] }).emptySaid);
    assert.deepEqual(said.filter((t) => t.startsWith("0 sessions")), [], "not for a moment either");
  } finally {
    await page.context().close();
  }
});

async function waitForAsync(ok: () => Promise<boolean>, ms = 10_000) {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function waitFor(ok: () => boolean, ms = 10_000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 50));
  }
}
