// Real-server browser harness for the session Spec tab (session-spec-tab-browser.integration.test.ts).
//
// One throwaway Sova server (server/testing/hermetic-server.ts) serving this tree's built frontend, with real
// session files, a real project spec, real drafts and real session state written under its scratch root. Chrome
// signs in as Sova's own page does (the install's cookie). Nothing in the page's API calls is canned: the wire is
// readSessionSpec's own answer over the server's own route. Only a network fault a saved file cannot produce
// (a failed request, Try Again) is injected on the page's side, and that one test says so.
// Chrome or Chromium must be installed (as the tour tests: nothing is downloaded).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, before } from "node:test";
import type { Browser, BrowserContext, Locator, Page } from "playwright-core";
import type { SessionSpecView } from "../shared/session-spec";
import { authCookieName } from "./auth";
import { builtApp } from "./built-app.test.helper";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";
import { ReviewedCode } from "./session-spec-code";
import { comparePromise, passages } from "./spec-comparison";
import { launchTourBrowser } from "./tours/browser";

/** This tree's frontend, built once for every file that serves it (built-app.test.helper.ts). Only read. */
const APP = await builtApp();

export const T0 = Date.parse("2026-12-15T12:00:00.000Z");
/** An ISO instant `minAgo` minutes before T0. */
export const isoAgo = (minAgo: number) => new Date(T0 - minAgo * 60_000).toISOString();
const msAgo = (minAgo: number) => T0 - minAgo * 60_000;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

// ---------------------------------------------------------------- the project's spec and drafts

const MANIFEST = JSON.stringify({ formatVersion: 2, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, claims: "records live beside each claim file, in claims/**/*.json" }, null, 2) + "\n";

type Claim = { id: string; title: string; body: string };
const cartDoc = (claims: Claim[]) =>
  "# §app/cart — Cart\n\n" + claims.map((c) => `## ${c.id} — ${c.title}\n\n${c.body}\n`).join("\n");
const cartRecords = (claims: Claim[], extra: Record<string, string[]> = {}) =>
  JSON.stringify(
    Object.fromEntries(
      claims.map((c) => [c.id, { kind: "behavior", authority: "accepted", evidence: "verified", code: extra[c.id] ?? [`src/cart/${c.id.split("/")[1]}.ts`], requires: [] }]),
    ),
    null,
    2,
  ) + "\n";

const T = {
  total: "The cart shows the total of its lines, tax included, and updates it when a line changes.",
  totalV2: "The cart shows the total of its lines, tax included, and updates it when a line changes or is removed.",
  totalFix: "The cart shows the total of its lines, tax included, and updates it whenever a line changes.",
  totalWt: "The cart shows the total of its lines, tax included, and recalculates it on every change.",
  empty: "An empty cart says it is empty and offers a link back to the catalogue.",
  tax: "Tax appears on the summary before payment.",
  giftBase: "Gift cards apply at checkout.",
  giftProposed: "Gift cards apply at checkout and show their balance.",
  giftCurrent: "Gift cards apply at checkout and show their remaining balance.",
  promo: "A promo code shows its own line.",
  shipping: "Shipping is free over fifty dollars.",
  refund: "Refunds return to the original payment method.",
  warranty: "Every item carries a one-year warranty.",
  pickup: "Pickup orders show a ready time.",
  discount: "A discount code shows as its own line under the subtotal.",
};
const C = {
  total: { id: "§app.cart/total", title: "The cart shows its total" },
  empty: { id: "§app.cart/empty", title: "An empty cart says so" },
  tax: { id: "§app.cart/tax", title: "Tax is shown before payment" },
  gift: { id: "§app.cart/gift", title: "Gift cards at checkout" },
  promo: { id: "§app.cart/promo", title: "Promo codes" },
  shipping: { id: "§app.cart/shipping", title: "Free shipping" },
  refund: { id: "§app.cart/refund", title: "Refunds" },
  warranty: { id: "§app.cart/warranty", title: "Warranty" },
  pickup: { id: "§app.cart/pickup", title: "Pickup orders" },
  discount: { id: "§app.cart/discount", title: "Discount codes" },
} as const;
const claim = (c: { id: string; title: string }, body: string): Claim => ({ ...c, body });

/** The shop's committed official spec: the baseline every draft of it starts from. */
const SHOP_OFFICIAL: Claim[] = [
  claim(C.total, T.total),
  claim(C.empty, T.empty),
  claim(C.tax, T.tax),
  claim(C.gift, T.giftCurrent),
  claim(C.promo, T.promo),
  claim(C.shipping, T.shipping),
  claim(C.refund, T.refund),
  claim(C.warranty, T.warranty),
  claim(C.pickup, T.pickup),
];
const shopOfficialMd = cartDoc(SHOP_OFFICIAL);
const shopOfficialJson = cartRecords(SHOP_OFFICIAL);
const shopOfficial = passages(shopOfficialMd);
const P = (id: string) => shopOfficial.get(id)!;

const invoiceOld = "Invoices show their total.";
const invoiceNew = "Invoices show their total, tax included, and update when a line changes.";
const invoiceDue = "An invoice says when payment is due.";
const BILLING_H1 = "# §billing/invoice — Invoices";
const billingDoc = (total: string, due: string) =>
  `${BILLING_H1}\n\n## §billing.invoice/total — Invoices show their total\n\n${total}\n\n## §billing.invoice/due — Payment due date\n\n${due}\n`;
const billingRecords =
  JSON.stringify({
    "§billing.invoice/total": { kind: "behavior", authority: "accepted", evidence: "verified", code: ["src/billing/total.ts"], requires: [] },
    "§billing.invoice/due": { kind: "behavior", authority: "accepted", evidence: "verified", code: ["src/billing/due.ts"], requires: [] },
  }, null, 2) + "\n";

const TODO = "# §notes/todo — A note is done when checked\n\nA note is done when its checkbox is checked.\n";
const TODO_JSON = JSON.stringify({ "§notes/todo": { kind: "behavior", code: ["notes.ts"] } }, null, 2) + "\n";

function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
function git(cwd: string, args: string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", env: GIT_ENV, stdio: ["ignore", "pipe", "pipe"] });
}
const gitIdentity = ["-c", "user.email=fixture@example.invalid", "-c", "user.name=Fixture"];

/** A committed repository with the given files; its working tree is clean at `master`. */
function repo(root: string, files: Record<string, string>): void {
  mkdirSync(root, { recursive: true });
  for (const [rel, text] of Object.entries(files)) write(join(root, rel), text);
  git(root, ["init", "-q", "-b", "master"]);
  git(root, ["add", "-A"]);
  git(root, [...gitIdentity, "commit", "-q", "-m", "init"]);
}

interface DraftTree {
  name: string;
  /** Files of the draft's baseline, relative to its spec directory (manifest.json, claims/...). */
  base: Record<string, string>;
  /** Files of the draft's proposal, relative to its spec directory. */
  spec: Record<string, string>;
}
function writeDraft(root: string, d: DraftTree): void {
  const dir = join(root, ".sova/spec/drafts", d.name);
  for (const [rel, text] of Object.entries(d.base)) write(join(dir, "base", rel), text);
  for (const [rel, text] of Object.entries(d.spec)) write(join(dir, "spec", rel), text);
  const files: Record<string, string> = {};
  for (const [rel, text] of Object.entries(d.base)) files[rel] = sha(text);
  write(join(dir, "draft.json"), JSON.stringify({
    format: "sova-spec-draft/1", name: d.name, createdAt: isoAgo(240),
    base: { specExisted: true, claimsRoot: "claims", files }, evidence: [], promotions: [],
  }));
}
function draftOf(base: Claim[], spec: Claim[], name: string, records: (claims: Claim[]) => string, baseRecords: (claims: Claim[]) => string = records): DraftTree {
  const baseMd = cartDoc(base), specMd = cartDoc(spec);
  return {
    name,
    base: { "manifest.json": MANIFEST, "claims/app/cart.md": baseMd, "claims/app/cart.json": baseRecords(base) },
    spec: { "manifest.json": MANIFEST, "claims/app/cart.md": specMd, "claims/app/cart.json": records(spec) },
  };
}

// ---------------------------------------------------------------- session files (pi's on-disk shapes)

type Entry = { at?: string; raw?: Record<string, unknown>; message?: Record<string, unknown> };

function sessionText(id: string, cwd: string, entries: Entry[], extraLines: string[] = []): string {
  const lines = [JSON.stringify({ type: "session", version: 3, id, timestamp: isoAgo(120), cwd })];
  let parent: string | null = null;
  entries.forEach((e, i) => {
    const entryId = `e${i + 1}`;
    const body = e.raw ?? { type: "message", message: e.message };
    lines.push(JSON.stringify({ ...body, id: entryId, parentId: parent, ...(e.at !== undefined ? { timestamp: e.at } : {}) }));
    parent = entryId;
  });
  return [...lines, ...extraLines].join("\n") + "\n";
}

const user = (at: string, text: string): Entry => ({ at, message: { role: "user", content: [{ type: "text", text }] } });
const assistant = (at: string, text: string): Entry => ({ at, message: { role: "assistant", content: [{ type: "text", text }] } });
const call = (at: string, id: string, name: string, args: unknown): Entry => ({
  at, message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }] },
});
const result = (at: string, callId: string, toolName: string, text: string, isError = false): Entry => ({
  at, message: {
    role: "toolResult", toolCallId: callId, toolName, content: [{ type: "text", text }], ...(isError ? { isError: true } : {}),
  },
});
const stateEntry = (at: string, customType: string, data: unknown): Entry => ({ at, raw: { type: "custom", customType, data } });
const complete = (at: string, workerId: string, name: string, sessionRef: string, summary: string): Entry => ({
  at,
  raw: {
    type: "custom_message", customType: "subagent-complete", display: true,
    content: `### ${workerId} (${name}) — done\nSession: ${sessionRef}\nModel: mock/m1\n\n${summary}`,
  },
});

const wholeAnswer = (id: string, title: string, text: string) =>
  JSON.stringify({ command: "read", id, status: "done", exit: 0, items: [{ id, title, text, fragment: { start: 0, end: text.length, total: text.length, complete: true } }] });
const partialAnswer = (id: string, title: string, text: string) => {
  const cut = text.slice(0, Math.max(8, Math.floor(text.length / 3)));
  return JSON.stringify({
    command: "read", id, status: "more", exit: 1, next: "m1",
    items: [{ id, title, text: cut, fragment: { start: 0, end: cut.length, total: text.length, complete: false } }],
  });
};
const whereAnswer = (lines: { id: string; title: string }[]) => JSON.stringify({ command: "where", lines });
const CUT_ANSWER = "[cut at 120 bytes: narrow the query, or page with cursor]";
const NO_SPEC = "This project has no spec here.";
const SPEC_HISTORY = "sova-spec-history";
const WORKER_MARK = "subagents-worker-session";

// ---------------------------------------------------------------- the fixture and its ids

export interface Fixture {
  roots: { shop: string; cartWt: string; billing: string; notes: string };
  projects: { shop: string; billing: string };
  ids: {
    parent: string; worker1: string; worker2: string; worker3Missing: string; tree: string; billing: string;
    empty: string; outside: string; reopen: string; refresh: string; gone: string; failing: string; matches: string;
  };
  paths: {
    parent: string; worker1: string; worker2: string; worker3Missing: string; tree: string; billing: string;
    empty: string; outside: string; reopen: string; refresh: string; gone: string; failing: string; matches: string;
  };
  /** The key of the parent tab's row for §app.cart/total in the shop root (needed for detail URLs). */
  key?: string;
  /** The parent tab's first view, read from the real route once the server is up. */
  parentView?: SessionSpecView;
}

export interface Opened {
  page: Page;
  ctx: BrowserContext;
  /** Every API request the page made, in order: "METHOD /path?query". */
  requests: string[];
  /** Paths passed to the spec route (view and detail reads) in order. */
  specReads: { path: string; detail?: string }[];
  errors: string[];
}

export interface SpecHarness {
  s: HermeticServer;
  browser: Browser;
  fx: Fixture;
  /** Read one of the server's own API routes with the install's token. */
  api<T = unknown>(path: string): Promise<T>;
  /** Open the app on `path`'s chat at `width` and open Session detail. */
  open(width: number, o?: { path?: string; height?: number; touch?: boolean; setup?: (page: Page) => Promise<void>; hash?: string }): Promise<Opened>;
  /** Open the Spec tab and wait for the first read to settle (ok, not-read, or error). */
  openSpec(o: Opened): Promise<void>;
  /** Click Refresh and wait for its read to land. */
  refresh(o: Opened): Promise<void>;
  /** Save a screenshot under .cache/pane-ui (when SESSION_SPEC_SHOTS is set) or the given directory. */
  shot(page: Page, name: string): Promise<void>;
  close(o: Opened): Promise<void>;
}

/** A test file's own world instead of the shared fixture: what it writes before the server boots, and the project
    folders to register once it answers. */
export interface OwnFixture {
  env?: Record<string, string>;
  write(dirs: { scratch: string; agentDir: string; work: string }): Promise<{ projects: { root: string; name: string }[] }>;
}

/** Register the server + Chrome hooks for the calling test file and return its harness. With `own`, `h.fx` is unset. */
export function specHarness(own?: OwnFixture): SpecHarness {
  const h = {} as SpecHarness;
  before(async () => {
    let projects: { root: string; name: string }[] = [];
    h.s = await startHermeticServer({
      env: { SOVA_DIST: APP, ...own?.env },
      prepare: async (dirs) => {
        if (own) ({ projects } = await own.write(dirs));
        else h.fx = await writeFixture(dirs);
      },
    });
    const json = async (method: string, path: string, body?: unknown) => {
      const r = await fetch(`${h.s.base}${path}`, {
        method,
        headers: { "x-sova-token": h.s.token, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      const text = await r.text();
      assert.ok(r.ok, `${method} ${path}: ${r.status} ${text}`);
      return JSON.parse(text);
    };
    if (own) {
      for (const p of projects) await json("POST", "/api/projects", { root: p.root, name: p.name, origin: "folder" });
      h.browser = await launchTourBrowser();
      return;
    }
    const shop = await json("POST", "/api/projects", { root: h.fx.roots.shop, name: "Shop", origin: "folder" });
    const billing = await json("POST", "/api/projects", { root: h.fx.roots.billing, name: "Billing", origin: "folder" });
    h.fx.projects = { shop: shop.project.id, billing: billing.project.id };
    h.fx.parentView = await (await fetch(`${h.s.base}/api/sessions/spec?path=${encodeURIComponent(h.fx.paths.parent)}`, { headers: { "x-sova-token": h.s.token } })).json();
    const view = h.fx.parentView as SessionSpecView;
    if (view.read === "ok") {
      const group = view.groups.find((g) => g.project === "Shop" && g.worktree === "shop");
      h.fx.key = group?.rows.find((r) => r.id === "§app.cart/total")?.key;
    }
    h.browser = await launchTourBrowser();
  }, { timeout: 240_000 });
  after(async () => {
    await h.browser?.close();
    const changed = await h.s?.stop();
    assert.deepEqual(changed ?? [], [], "the sentinel HOME changed");
  });
  h.api = async <T = unknown>(path: string): Promise<T> => {
    const r = await fetch(`${h.s.base}${path}`, { headers: { "x-sova-token": h.s.token } });
    assert.equal(r.status, 200, `GET ${path}: ${r.status} ${await r.clone().text()}`);
    return (await r.json()) as T;
  };
  h.open = async (width, o = {}) => {
    const phone = width < 768;
    const ctx = await h.browser.newContext({
      viewport: { width, height: o.height ?? (phone ? 844 : 1000) }, hasTouch: o.touch ?? phone, isMobile: o.touch ?? phone,
      reducedMotion: "reduce", serviceWorkers: "block",
    });
    await ctx.addCookies([{ name: authCookieName(h.s.agentDir), value: h.s.token, url: h.s.base }]);
    const page = await ctx.newPage();
    const requests: string[] = [];
    const specReads: { path: string; detail?: string }[] = [];
    const errors: string[] = [];
    page.on("request", (req) => {
      const u = new URL(req.url());
      if (!u.pathname.startsWith("/api/")) return;
      requests.push(`${req.method()} ${u.pathname}${u.search}`);
      if (u.pathname === "/api/sessions/spec") {
        assert.equal(req.method(), "GET", "the Spec tab only reads");
        specReads.push({ path: u.searchParams.get("path") ?? "", ...(u.searchParams.get("detail") ? { detail: u.searchParams.get("detail")! } : {}) });
      }
    });
    page.on("pageerror", (e) => errors.push(e.message));
    const path = o.path ?? h.fx.paths.parent;
    if (o.setup) await o.setup(page);
    await page.goto("about:blank");
    await page.goto(`${h.s.base}/${o.hash ?? `#/s/${encodeURIComponent(path)}`}`);
    assert.equal(await page.evaluate(() => innerWidth), width, "the viewport survived the load");
    page.setDefaultTimeout(10_000);
    // The chat is open before the pane is: the transcript's first row is the door's proof.
    await page.locator(".entry").first().waitFor({ timeout: 25_000 });
    await page.locator(".session-details-open:visible").first().click();
    await page.locator("#session-pane .session-tabs").waitFor({ timeout: 15_000 });
    return { page, ctx, requests, specReads, errors };
  };
  h.openSpec = async (o) => {
    await o.page.locator("#session-tab-spec").click();
    await until("the Spec read settles", async () => {
      const state = await o.page.locator("#session-spec").getAttribute("data-spec-session-state").catch(() => null);
      return state === "ok" || state === "not-read" || state === "error";
    }, 15_000);
  };
  h.refresh = async (o) => {
    const before = o.specReads.filter((r) => !r.detail).length;
    await o.page.locator('button[aria-label="Refresh Spec Use"]').click();
    await until("the refresh read lands", () => o.specReads.filter((r) => !r.detail).length > before, 15_000);
    await until("the tab is idle again", async () => (await o.page.locator('button[aria-label="Refresh Spec Use"]').getAttribute("aria-disabled")) !== "true", 15_000);
  };
  h.shot = async (page, name) => {
    // pane-ui inspects these by hand: always keep them under the worktree's gitignored .cache/pane-ui (or SESSION_SPEC_SHOTS).
    const dir = process.env.SESSION_SPEC_SHOTS || join(import.meta.dirname, "..", ".cache", "pane-ui");
    mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true });
  };
  h.close = async (o) => {
    await o.ctx.close();
  };
  return h;
}

async function writeFixture(dirs: { scratch: string; agentDir: string; work: string }): Promise<Fixture> {
  const shop = join(dirs.work, "shop");
  const cartWt = join(dirs.work, ".worktrees/shop-cart");
  const billing = join(dirs.work, "billing");
  const notes = join(dirs.work, "notes");

  // ---- Shop: committed official spec, real git worktree, drafts in the working tree
  repo(shop, {
    ".sova/spec/manifest.json": MANIFEST,
    ".sova/spec/claims/app/cart.md": shopOfficialMd,
    ".sova/spec/claims/app/cart.json": shopOfficialJson,
    "src/cart/total.ts": "export const total = 1;\n",
    "src/cart/empty.ts": "export const empty = 1;\n",
    "src/cart/tax.ts": "export const tax = 1;\n",
    "src/cart/gift.ts": "export const gift = 1;\n",
    "src/cart/discount.ts": "export const discount = 1;\n",
    "src/cart/promo.ts": "export const promo = 1;\n",
    "src/cart/shipping.ts": "export const shipping = 1;\n",
    "src/cart/refund.ts": "export const refund = 1;\n",
    "src/cart/warranty.ts": "export const warranty = 1;\n",
    "src/cart/pickup.ts": "export const pickup = 1;\n",
  });
  git(shop, ["worktree", "add", "-q", "-b", "feat/cart", cartWt]);
  const shopRoot = realpathSync(shop);
  const cartWtRoot = realpathSync(cartWt);

  const baseShop = SHOP_OFFICIAL;
  const withoutTax = baseShop.filter((c) => c.id !== C.tax.id);
  const v2Claims: Claim[] = [
    claim(C.total, T.totalV2),
    ...withoutTax.slice(1),
    claim(C.discount, T.discount),
  ];
  const fixClaims: Claim[] = baseShop.map((c) => (c.id === C.total.id ? claim(C.total, T.totalFix) : c));
  const fixRecords = (claims: Claim[]) => cartRecords(claims, { [C.empty.id]: ["src/cart/empty.ts", "src/cart/empty-view.ts"] });
  const conflictBase = baseShop.map((c) => (c.id === C.gift.id ? claim(C.gift, T.giftBase) : c));
  const conflictSpec = baseShop.map((c) => (c.id === C.gift.id ? claim(C.gift, T.giftProposed) : c));
  const wtClaims = baseShop.map((c) => (c.id === C.total.id ? claim(C.total, T.totalWt) : c));
  const goneClaims = baseShop.map((c) => (c.id === C.total.id ? claim(C.total, "The cart total was once phrased this way.") : c));

  writeDraft(shop, draftOf(baseShop, v2Claims, "cart-v2", cartRecords));
  writeDraft(shop, draftOf(baseShop, fixClaims, "cart-fix", fixRecords, cartRecords));
  writeDraft(shop, draftOf(conflictBase, conflictSpec, "cart-conflict", cartRecords));
  writeDraft(shop, draftOf(baseShop, goneClaims, "gone-draft", cartRecords));
  writeDraft(cartWt, draftOf(baseShop, wtClaims, "cart-wt", cartRecords));

  // ---- Billing: committed official spec already carries the proposed wording; its draft's baseline is older.
  repo(billing, {
    ".sova/spec/manifest.json": MANIFEST,
    ".sova/spec/claims/billing/invoice.md": billingDoc(invoiceNew, invoiceDue),
    ".sova/spec/claims/billing/invoice.json": billingRecords,
    "src/billing/total.ts": "export const invoiceTotal = 1;\n",
    "src/billing/due.ts": "export const due = 1;\n",
  });
  const billingRoot = realpathSync(billing);
  const oldInvoiceMd = billingDoc(invoiceOld, invoiceDue);
  writeDraft(billing, {
    name: "invoice-v1",
    base: { "manifest.json": MANIFEST, "claims/billing/invoice.md": oldInvoiceMd, "claims/billing/invoice.json": billingRecords },
    spec: { "manifest.json": MANIFEST, "claims/billing/invoice.md": billingDoc(invoiceNew, invoiceDue), "claims/billing/invoice.json": billingRecords },
  });

  // ---- Outside any registered project
  repo(notes, {
    ".sova/spec/manifest.json": MANIFEST,
    ".sova/spec/claims/notes/todo.md": TODO,
    ".sova/spec/claims/notes/todo.json": TODO_JSON,
    "notes.ts": "export const todo = 1;\n",
  });
  const notesRoot = realpathSync(notes);

  // ---- Comparisons and implementation digests (the real readers the server calls)
  const v2Total = (await comparePromise(shopRoot, "cart-v2", C.total.id))!;
  const v2Discount = (await comparePromise(shopRoot, "cart-v2", C.discount.id))!;
  const v2Tax = (await comparePromise(shopRoot, "cart-v2", C.tax.id))!;
  const fixTotal = (await comparePromise(shopRoot, "cart-fix", C.total.id))!;
  const fixEmpty = (await comparePromise(shopRoot, "cart-fix", C.empty.id))!;
  const conflictGift = (await comparePromise(shopRoot, "cart-conflict", C.gift.id))!;
  const goneTotal = (await comparePromise(shopRoot, "gone-draft", C.total.id))!;
  const wtTotal = (await comparePromise(cartWtRoot, "cart-wt", C.total.id))!;
  const invTotal = (await comparePromise(billingRoot, "invoice-v1", "§billing.invoice/total"))!;
  const invDue = (await comparePromise(billingRoot, undefined, "§billing.invoice/due"))!;
  assert.equal(v2Total.change, "rewritten");
  assert.equal(v2Discount.change, "added");
  assert.equal(v2Tax.change, "removed");
  assert.equal(v2Total.status, "pending");
  assert.equal(fixEmpty.change, "details");
  assert.equal(conflictGift.status, "conflict");
  assert.equal(invTotal.status, "current");
  assert.equal(wtTotal.change, "rewritten");

  // Review digests: a review is current only while the promise's revision AND the implementation content still match.
  write(join(shop, "src/cart/empty-view.ts"), "export const view = 1;\n");
  const digest = (root: string, files: string[]) => new ReviewedCode().digest(root, files);
  const dV2Total = await digest(shopRoot, ["src/cart/total.ts"]);
  const dV2Discount = await digest(shopRoot, ["src/cart/discount.ts"]);
  const dFixTotal = await digest(shopRoot, ["src/cart/total.ts"]);
  // The empty review is taken first, then the code moves: the earlier review stays in the history, and the promise is Needs checking again.
  const dFixEmptyBefore = await digest(shopRoot, ["src/cart/empty.ts"]);
  write(join(shop, "src/cart/empty.ts"), "export const empty = 2;\n");
  const dConflictGift = await digest(shopRoot, ["src/cart/gift.ts"]);
  const dWtTotal = await digest(cartWtRoot, ["src/cart/total.ts"]);
  const dInvTotal = await digest(billingRoot, ["src/billing/total.ts"]);
  const dInvDue = await digest(billingRoot, ["src/billing/due.ts"]);

  const ids = {
    parent: "10000000-0000-7000-8000-000000000001",
    worker1: "10000000-0000-7000-8000-000000000002",
    worker2: "10000000-0000-7000-8000-000000000003",
    worker3Missing: "10000000-0000-7000-8000-000000000009",
    tree: "10000000-0000-7000-8000-000000000004",
    billing: "10000000-0000-7000-8000-000000000005",
    empty: "10000000-0000-7000-8000-000000000006",
    outside: "10000000-0000-7000-8000-000000000007",
    reopen: "10000000-0000-7000-8000-000000000008",
    refresh: "10000000-0000-7000-8000-00000000000a",
    gone: "10000000-0000-7000-8000-00000000000b",
    failing: "10000000-0000-7000-8000-00000000000c",
    matches: "10000000-0000-7000-8000-00000000000d",
  };
  const sessDir = join(dirs.agentDir, "sessions");
  const sp = (id: string) => join(realpathSync(dirs.agentDir), "sessions", `${id}.jsonl`);
  const paths = {
    parent: sp(ids.parent), worker1: sp(ids.worker1), worker2: sp(ids.worker2), worker3Missing: sp(ids.worker3Missing),
    tree: sp(ids.tree), billing: sp(ids.billing), empty: sp(ids.empty), outside: sp(ids.outside),
    reopen: sp(ids.reopen), refresh: sp(ids.refresh), gone: sp(ids.gone), failing: sp(ids.failing), matches: sp(ids.matches),
  };

  const history = (atMin: number, ev: Record<string, unknown>) => stateEntry(isoAgo(atMin), SPEC_HISTORY, { ...ev, at: msAgo(atMin) });
  const editPair = (atMin: number, callId: string, rel: string, oldText: string, newText: string): Entry[] => [
    call(isoAgo(atMin), callId, "edit", { path: rel, edits: [{ oldText, newText }] }),
    result(isoAgo(atMin - 0), callId, "edit", "Edited."),
  ];
  const reviewPair = (atMin: number, callId: string, args: Record<string, unknown>): Entry[] => [
    call(isoAgo(atMin), callId, "spec_review", args),
    result(isoAgo(atMin - 0), callId, "spec_review", "Saved."),
  ];
  // ---- Parent: reads, a title-only search, draft changes, intents, reviews, and three worker refs (one missing)
  const parentEntries: Entry[] = [
    user(isoAgo(60), "Fix the cart total."),
    assistant(isoAgo(59), "Let me read the cart spec first."),
    call(isoAgo(50), "c-read-total", "spec", { op: "read", id: C.total.id, whole: true, noFrame: true }),
    result(isoAgo(49), "c-read-total", "spec", wholeAnswer(C.total.id, C.total.title, P(C.total.id))),
    call(isoAgo(48), "c-where", "spec", { op: "where", query: "discount code promo" }),
    result(isoAgo(47), "c-where", "spec", whereAnswer([{ id: C.discount.id, title: C.discount.title }, { id: C.promo.id, title: C.promo.title }])),
    call(isoAgo(46), "c-partial", "spec", { op: "read", id: C.empty.id, noFrame: true }),
    result(isoAgo(45), "c-partial", "spec", partialAnswer(C.empty.id, C.empty.title, P(C.empty.id))),
    call(isoAgo(44), "c-failed", "spec", { op: "read", id: C.tax.id, whole: true }),
    result(isoAgo(43), "c-failed", "spec", "Error: could not read that passage.", true),
    call(isoAgo(42), "c-unreadable", "spec", { op: "read", id: C.shipping.id, whole: true }),
    result(isoAgo(41), "c-unreadable", "spec", CUT_ANSWER),
    call(isoAgo(40), "c-nospec", "spec", { op: "read", id: C.refund.id }),
    result(isoAgo(39), "c-nospec", "spec", NO_SPEC),
    call(isoAgo(38), "c-missing", "spec", { op: "read", id: C.warranty.id }),
    // (no tool result for c-missing)
    ...editPair(36, "c-edit-v2-total", ".sova/spec/drafts/cart-v2/spec/claims/app/cart.md", T.total, T.totalV2),
    history(36, { kind: "change", root: shopRoot, draft: "cart-v2", id: C.total.id, title: v2Total.title, revision: v2Total.revision, callId: "c-edit-v2-total", change: v2Total.change, before: v2Total.before, after: v2Total.after, pin: v2Total.pin }),
    ...editPair(35, "c-edit-v2-discount", ".sova/spec/drafts/cart-v2/spec/claims/app/cart.md", C.tax.title, C.discount.title),
    history(35, { kind: "change", root: shopRoot, draft: "cart-v2", id: C.discount.id, title: v2Discount.title, revision: v2Discount.revision, callId: "c-edit-v2-discount", change: v2Discount.change, before: v2Discount.before, after: v2Discount.after, pin: v2Discount.pin }),
    ...editPair(34, "c-edit-v2-tax", ".sova/spec/drafts/cart-v2/spec/claims/app/cart.md", T.tax, ""),
    history(34, { kind: "change", root: shopRoot, draft: "cart-v2", id: C.tax.id, title: v2Tax.title, revision: v2Tax.revision, callId: "c-edit-v2-tax", change: v2Tax.change, before: v2Tax.before, after: v2Tax.after, pin: v2Tax.pin }),
    ...editPair(33, "c-edit-conflict-gift", ".sova/spec/drafts/cart-conflict/spec/claims/app/cart.md", T.giftBase, T.giftProposed),
    history(33, { kind: "change", root: shopRoot, draft: "cart-conflict", id: C.gift.id, title: conflictGift.title, revision: conflictGift.revision, callId: "c-edit-conflict-gift", change: conflictGift.change, before: conflictGift.before, after: conflictGift.after, pin: conflictGift.pin }),
    ...reviewPair(32, "c-intent-conflict-gift", { id: C.gift.id, draft: "cart-conflict", outcome: "intent", reason: "Cards should show the remaining balance at checkout." }),
    history(32, { kind: "intent", root: shopRoot, draft: "cart-conflict", id: C.gift.id, title: conflictGift.title, revision: conflictGift.revision, callId: "c-intent-conflict-gift", reason: "Cards should show the remaining balance at checkout." }),
    ...reviewPair(31, "c-review-conflict-gift", { id: C.gift.id, draft: "cart-conflict", outcome: "stale", files: ["src/cart/gift.ts"], reason: "The cart wording moved since this draft began; refresh before landing." }),
    history(32, { kind: "review", root: shopRoot, draft: "cart-conflict", id: C.gift.id, title: conflictGift.title, revision: conflictGift.revision, callId: "c-review-conflict-gift", outcome: "stale", reason: "The cart wording moved since this draft began; refresh before landing.", files: ["src/cart/gift.ts"], digest: dConflictGift }),
    ...reviewPair(30, "c-intent-v2-total", { id: C.total.id, draft: "cart-v2", outcome: "intent", reason: "The total now changes when a line is removed." }),
    history(30, { kind: "intent", root: shopRoot, draft: "cart-v2", id: C.total.id, title: C.total.title, revision: v2Total.revision, callId: "c-intent-v2-total", reason: "The total now changes when a line is removed." }),
    ...reviewPair(29, "c-review-v2-total", { id: C.total.id, draft: "cart-v2", outcome: "updated", files: ["src/cart/total.ts"], reason: "Compared the wording with the cart code; the new sentence matches what ships." }),
    history(29, { kind: "review", root: shopRoot, draft: "cart-v2", id: C.total.id, title: C.total.title, revision: v2Total.revision, callId: "c-review-v2-total", outcome: "updated", reason: "Compared the wording with the cart code; the new sentence matches what ships.", files: ["src/cart/total.ts"], digest: dV2Total }),
    ...reviewPair(28, "c-review-v2-discount", { id: C.discount.id, draft: "cart-v2", outcome: "unchanged", files: ["src/cart/discount.ts"], reason: "The discount line already behaved this way, so no further wording change is needed." }),
    history(28, { kind: "review", root: shopRoot, draft: "cart-v2", id: C.discount.id, title: C.discount.title, revision: v2Discount.revision, callId: "c-review-v2-discount", outcome: "unchanged", reason: "The discount line already behaved this way, so no further wording change is needed.", files: ["src/cart/discount.ts"], digest: dV2Discount }),
    // A later read of the changed promise's draft wording: the read must not hide the change, and events keep recorded order.
    call(isoAgo(26), "c-read-discount-after", "spec", { op: "read", id: C.discount.id, draft: "cart-v2", whole: true }),
    result(isoAgo(25), "c-read-discount-after", "spec", wholeAnswer(C.discount.id, C.discount.title, v2Discount.after!)),
    complete(isoAgo(24), "worker-1", "cart-fixer", paths.worker1, "Updated the cart draft."),
    complete(isoAgo(23), "worker-2", "pickup-helper", paths.worker2, "Read the pickup promise."),
    complete(isoAgo(22), "worker-3", "worktree-fixer", paths.tree, "Updated the worktree wording."),
    complete(isoAgo(21), "worker-4", "billing-helper", paths.billing, "Checked the invoice promises."),
    complete(isoAgo(20), "worker-5", "gone-worker", paths.worker3Missing, "Its record was removed."),
  ];
  write(paths.parent, sessionText(ids.parent, shopRoot, parentEntries));

  // ---- Worker 1: its own draft (cart-fix) on two promises, a current review and one invalidated by a code change
  const worker1Entries: Entry[] = [
    user(isoAgo(34), "Update the cart draft."),
    stateEntry(isoAgo(33), WORKER_MARK, { v: 1 }),
    call(isoAgo(32), "w1-read-total", "spec", { op: "read", id: C.total.id, whole: true, noFrame: true }),
    result(isoAgo(31), "w1-read-total", "spec", wholeAnswer(C.total.id, C.total.title, P(C.total.id))),
    ...editPair(29, "w1-edit-fix-total", ".sova/spec/drafts/cart-fix/spec/claims/app/cart.md", T.total, T.totalFix),
    history(29, { kind: "change", root: shopRoot, draft: "cart-fix", id: C.total.id, title: C.total.title, revision: fixTotal.revision, callId: "w1-edit-fix-total", change: fixTotal.change, before: fixTotal.before, after: fixTotal.after, pin: fixTotal.pin }),
    ...editPair(28, "w1-edit-fix-empty", ".sova/spec/drafts/cart-fix/spec/claims/app/cart.json", `"code": [\n      "src/cart/empty.ts"\n    ]`, `"code": [\n      "src/cart/empty.ts",\n      "src/cart/empty-view.ts"\n    ]`),
    history(28, { kind: "change", root: shopRoot, draft: "cart-fix", id: C.empty.id, title: C.empty.title, revision: fixEmpty.revision, callId: "w1-edit-fix-empty", change: fixEmpty.change, before: fixEmpty.before, after: fixEmpty.after, pin: fixEmpty.pin }),
    ...reviewPair(27, "w1-intent-fix-total", { id: C.total.id, draft: "cart-fix", outcome: "intent", reason: "Tightened the update sentence for the worker's fix." }),
    history(27, { kind: "intent", root: shopRoot, draft: "cart-fix", id: C.total.id, title: C.total.title, revision: fixTotal.revision, callId: "w1-intent-fix-total", reason: "Tightened the update sentence for the worker's fix." }),
    ...reviewPair(26, "w1-review-fix-total", { id: C.total.id, draft: "cart-fix", outcome: "updated", files: ["src/cart/total.ts"], reason: "Checked the tightened wording against the cart total code." }),
    history(26, { kind: "review", root: shopRoot, draft: "cart-fix", id: C.total.id, title: C.total.title, revision: fixTotal.revision, callId: "w1-review-fix-total", outcome: "updated", reason: "Checked the tightened wording against the cart total code.", files: ["src/cart/total.ts"], digest: dFixTotal }),
    ...reviewPair(25, "w1-review-fix-empty", { id: C.empty.id, draft: "cart-fix", outcome: "updated", files: ["src/cart/empty.ts"], reason: "Confirmed the supporting module change." }),
    history(25, { kind: "review", root: shopRoot, draft: "cart-fix", id: C.empty.id, title: C.empty.title, revision: fixEmpty.revision, callId: "w1-review-fix-empty", outcome: "updated", reason: "Confirmed the supporting module change.", files: ["src/cart/empty.ts"], digest: dFixEmptyBefore }),
  ];
  write(paths.worker1, sessionText(ids.worker1, shopRoot, worker1Entries));

  // ---- Worker 2: read one promise only, so the parent's tab has its row and a sibling's tab never does
  const worker2Entries: Entry[] = [
    user(isoAgo(23), "Check pickup orders."),
    stateEntry(isoAgo(22), WORKER_MARK, { v: 1 }),
    call(isoAgo(21), "w2-read-pickup", "spec", { op: "read", id: C.pickup.id, whole: true }),
    result(isoAgo(20), "w2-read-pickup", "spec", wholeAnswer(C.pickup.id, C.pickup.title, P(C.pickup.id))),
  ];
  write(paths.worker2, sessionText(ids.worker2, shopRoot, worker2Entries));

  // ---- A session in the linked worktree: the same § id has its own history there
  const treeEntries: Entry[] = [
    user(isoAgo(20), "Update the cart wording on the worktree."),
    stateEntry(isoAgo(20), WORKER_MARK, { v: 1 }),
    call(isoAgo(19), "t-read-total", "spec", { op: "read", id: C.total.id, whole: true, noFrame: true }),
    result(isoAgo(18), "t-read-total", "spec", wholeAnswer(C.total.id, C.total.title, P(C.total.id))),
    ...editPair(16, "t-edit-wt-total", ".sova/spec/drafts/cart-wt/spec/claims/app/cart.md", T.total, T.totalWt),
    history(16, { kind: "change", root: cartWtRoot, draft: "cart-wt", id: C.total.id, title: C.total.title, revision: wtTotal.revision, callId: "t-edit-wt-total", change: wtTotal.change, before: wtTotal.before, after: wtTotal.after, pin: wtTotal.pin }),
    ...reviewPair(15, "t-intent-wt-total", { id: C.total.id, draft: "cart-wt", outcome: "intent", reason: "Recalculating on every change describes the worktree behavior." }),
    history(15, { kind: "intent", root: cartWtRoot, draft: "cart-wt", id: C.total.id, title: C.total.title, revision: wtTotal.revision, callId: "t-intent-wt-total", reason: "Recalculating on every change describes the worktree behavior." }),
    ...reviewPair(14, "t-review-wt-total", { id: C.total.id, draft: "cart-wt", outcome: "unchanged", files: ["src/cart/total.ts"], reason: "The proposed wording already matches the implemented behavior." }),
    history(14, { kind: "review", root: cartWtRoot, draft: "cart-wt", id: C.total.id, title: C.total.title, revision: wtTotal.revision, callId: "t-review-wt-total", outcome: "unchanged", reason: "The proposed wording already matches the implemented behavior.", files: ["src/cart/total.ts"], digest: dWtTotal }),
  ];
  write(paths.tree, sessionText(ids.tree, cartWtRoot, treeEntries));

  // ---- Billing: its own project, an already-current draft, and an official promise reviewed with no wording change
  const billingEntries: Entry[] = [
    user(isoAgo(18), "Check the invoice totals."),
    stateEntry(isoAgo(18), WORKER_MARK, { v: 1 }),
    call(isoAgo(17), "b-read-total", "spec", { op: "read", id: "§billing.invoice/total", whole: true }),
    result(isoAgo(16), "b-read-total", "spec", wholeAnswer("§billing.invoice/total", "Invoices show their total", passages(billingDoc(invoiceNew, invoiceDue)).get("§billing.invoice/total")!)),
    call(isoAgo(15), "b-read-due", "spec", { op: "read", id: "§billing.invoice/due", whole: true }),
    result(isoAgo(14), "b-read-due", "spec", wholeAnswer("§billing.invoice/due", "Payment due date", passages(billingDoc(invoiceNew, invoiceDue)).get("§billing.invoice/due")!)),
    ...editPair(13, "b-edit-inv-total", ".sova/spec/drafts/invoice-v1/spec/claims/billing/invoice.md", invoiceOld, invoiceNew),
    history(13, { kind: "change", root: billingRoot, draft: "invoice-v1", id: "§billing.invoice/total", title: invTotal.title, revision: invTotal.revision, callId: "b-edit-inv-total", change: invTotal.change, before: invTotal.before, after: invTotal.after, pin: invTotal.pin }),
    ...reviewPair(12, "b-intent-inv-total", { id: "§billing.invoice/total", draft: "invoice-v1", outcome: "intent", reason: "Invoices now show tax with the total." }),
    history(12, { kind: "intent", root: billingRoot, draft: "invoice-v1", id: "§billing.invoice/total", title: invTotal.title, revision: invTotal.revision, callId: "b-intent-inv-total", reason: "Invoices now show tax with the total." }),
    ...reviewPair(11, "b-review-inv-total", { id: "§billing.invoice/total", draft: "invoice-v1", outcome: "unchanged", files: ["src/billing/total.ts"], reason: "No further wording change needed after comparing with the invoice code." }),
    history(11, { kind: "review", root: billingRoot, draft: "invoice-v1", id: "§billing.invoice/total", title: invTotal.title, revision: invTotal.revision, callId: "b-review-inv-total", outcome: "unchanged", reason: "No further wording change needed after comparing with the invoice code.", files: ["src/billing/total.ts"], digest: dInvTotal }),
    ...reviewPair(10, "b-review-due", { id: "§billing.invoice/due", outcome: "unchanged", files: ["src/billing/due.ts"], reason: "The invoice due wording matches what ships." }),
    history(10, { kind: "review", root: billingRoot, id: "§billing.invoice/due", title: invDue.title, revision: invDue.revision, callId: "b-review-due", outcome: "unchanged", reason: "The invoice due wording matches what ships.", files: ["src/billing/due.ts"], digest: dInvDue }),
  ];
  write(paths.billing, sessionText(ids.billing, billingRoot, billingEntries));

  // ---- Empty: only chat, no spec activity, and a draft exists in its shared checkout that is not its work
  write(paths.empty, sessionText(ids.empty, shopRoot, [
    user(isoAgo(15), "Just chatting about the cart."),
    assistant(isoAgo(14), "Sure, happy to help."),
  ]));

  // ---- Outside any project: known activity, no project link
  const todoText = passages(TODO).get("§notes/todo")!;
  write(paths.outside, sessionText(ids.outside, notesRoot, [
    user(isoAgo(12), "Check the notes promise."),
    call(isoAgo(11), "o-read-todo", "spec", { op: "read", id: "§notes/todo", whole: true }),
    result(isoAgo(10), "o-read-todo", "spec", wholeAnswer("§notes/todo", "A note is done when checked", todoText)),
  ]));

  // ---- Reopened after the draft was cleaned up: known ids stay, the stored wording never gives way to today's text
  write(paths.reopen, sessionText(ids.reopen, shopRoot, [
    user(isoAgo(11), "Read the total."),
    call(isoAgo(10), "r-read-total", "spec", { op: "read", id: C.total.id, whole: true }),
    result(isoAgo(9), "r-read-total", "spec", wholeAnswer(C.total.id, C.total.title, P(C.total.id))),
    ...editPair(8, "r-edit-gone", ".sova/spec/drafts/gone-draft/spec/claims/app/cart.md", T.total, goneClaims[0]!.body),
    history(8, { kind: "change", root: shopRoot, draft: "gone-draft", id: C.total.id, title: goneTotal.title, revision: goneTotal.revision, callId: "r-edit-gone", change: goneTotal.change, before: goneTotal.before, after: goneTotal.after, pin: goneTotal.pin }),
    ...reviewPair(7, "r-intent-gone", { id: C.total.id, draft: "gone-draft", outcome: "intent", reason: "This wording was agreed before the draft was cleaned up." }),
    history(7, { kind: "intent", root: shopRoot, draft: "gone-draft", id: C.total.id, title: C.total.title, revision: goneTotal.revision, callId: "r-intent-gone", reason: "This wording was agreed before the draft was cleaned up." }),
  ]));
  // Draft cleanup, after the change was recorded.
  rmSync(join(shopRoot, ".sova/spec/drafts/gone-draft"), { recursive: true, force: true });

  // ---- Refresh: one read now; the test appends more entries later
  const refreshEntries: Entry[] = [
    user(isoAgo(9), "Read the total."),
    call(isoAgo(8), "f-read-total", "spec", { op: "read", id: C.total.id, whole: true }),
    result(isoAgo(7), "f-read-total", "spec", wholeAnswer(C.total.id, C.total.title, P(C.total.id))),
  ];
  write(paths.refresh, sessionText(ids.refresh, shopRoot, refreshEntries));

  // ---- Only title-only search matches: the search group has nothing else to show, so it opens expanded.
  write(paths.matches, sessionText(ids.matches, shopRoot, [
    user(isoAgo(6), "Find the promo code promise."),
    call(isoAgo(5), "m-where", "spec", { op: "where", query: "promo code" }),
    result(isoAgo(4), "m-where", "spec", whereAnswer([{ id: C.promo.id, title: C.promo.title }, { id: C.refund.id, title: C.refund.title }])),
  ]));

  // ---- A damaged merge history for Billing: its landing state is not read, never guessed.
  const billingMq = join(realpathSync(dirs.agentDir), "sova", "merge-queue", sha(billingRoot).slice(0, 16));
  write(join(billingMq, "history", "2026-12.jsonl"), "not a history row\n");

  // ---- Not-read (the test removes its file while its chat is open) and failing (the test injects one failed request)
  for (const [id, path] of [[ids.gone, paths.gone], [ids.failing, paths.failing]] as const) {
    write(path, sessionText(id, shopRoot, [
      user(isoAgo(6), "Read the total."),
      call(isoAgo(5), "x-read-total", "spec", { op: "read", id: C.total.id, whole: true }),
      result(isoAgo(4), "x-read-total", "spec", wholeAnswer(C.total.id, C.total.title, P(C.total.id))),
    ]));
  }

  // ---- The queue's own landing record: cart-v2 landed for this chat, with both changed promises' pins.
  const LANDED_SHA = "a41c9e2f5b6d7c8e9f0a1b2c3d4e5f60718293a4";
  const mqDir = join(realpathSync(dirs.agentDir), "sova", "merge-queue", sha(shopRoot).slice(0, 16));
  write(join(mqDir, "history", "2026-12.jsonl"), JSON.stringify({
    id: "mq_fixture1", finalAt: isoAgo(20), branch: "feat/cart", target: "master", commit: LANDED_SHA, state: "landed",
    entry: {
      id: "mq_fixture1", project: "", target: "master", branch: "feat/cart", worktree: shopRoot, session: ids.parent,
      commit: LANDED_SHA, approval: { by: "operator", at: isoAgo(22), commit: LANDED_SHA }, state: "landed",
      runs: ["mr_1"], picks: [], landed: { sha: LANDED_SHA, at: isoAgo(20) },
    },
  }) + "\n");
  write(join(mqDir, "runs", "mr_1", "docs-landed.json"), JSON.stringify({
    commit: LANDED_SHA,
    drafts: { "cart-v2": { hash: sha("cart-v2"), promotions: [], pins: { [C.total.id]: v2Total.pin!, [C.discount.id]: v2Discount.pin! } } },
  }));

  return {
    roots: { shop: shopRoot, cartWt: cartWtRoot, billing: billingRoot, notes: notesRoot },
    projects: { shop: "", billing: "" },
    ids,
    paths,
  };
}

// ---------------------------------------------------------------- page helpers

export async function until(what: string, ok: () => boolean | Promise<boolean>, ms = 10_000): Promise<void> {
  const t0 = Date.now();
  while (!(await ok())) {
    if (Date.now() - t0 >= ms) assert.fail(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** The words as laid out and read, whitespace collapsed. */
export const seen = async (l: { innerText(): Promise<string> }) => (await l.innerText()).replace(/\s+/g, " ").trim();
/** The words as written (chips may transform; innerText would read them so). */
export const words = async (l: { textContent(): Promise<string | null> }) => ((await l.textContent()) ?? "").replace(/\s+/g, " ").trim();
export const focused = (l: Locator) => l.evaluate((el) => el === document.activeElement);

/** Nothing in the pane or the tab scrolls sideways. */
export async function noSideScroll(page: Page): Promise<void> {
  const r = await page.evaluate(() => {
    const over: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("#session-tabpanel *")) {
      if (!el.getClientRects().length || el.closest(".visually-hidden")) continue;
      const b = el.getBoundingClientRect();
      if (b.width > 0 && b.right > innerWidth + 1) over.push(`${el.tagName.toLowerCase()}.${el.className}: right ${Math.round(b.right)}`);
    }
    return { doc: document.documentElement.scrollWidth <= innerWidth + 1, over: over.slice(0, 5) };
  });
  assert.equal(r.doc, true, "the document doesn't scroll sideways");
  assert.deepEqual(r.over, [], "nothing in the pane reaches past the window");
}

/** Every visible control in the Spec tab can be pressed over at least the app's tap minimum in height: the area that
    answers a press is measured, not the box, since a row's button covers its whole head. */
export async function controlsTall(page: Page, what: string): Promise<void> {
  const r = await page.evaluate(() => {
    const min = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tap-min"));
    const short: string[] = [];
    let n = 0;
    for (const el of document.querySelectorAll<HTMLElement>("#session-tabpanel :is(button, a[href], select, input)")) {
      if (!el.getClientRects().length) continue;
      n++;
      el.scrollIntoView({ block: "center" });
      const b = el.getBoundingClientRect(), x = b.left + Math.min(b.width / 2, 24), mid = b.top + b.height / 2;
      const mine = (y: number) => { const hit = document.elementFromPoint(x, y); return !!hit && el.contains(hit); };
      let top = mid, bottom = mid;
      while (mid - top < min && mine(top - 1)) top--;
      while (bottom - mid < min && mine(bottom + 1)) bottom++;
      if (bottom - top < min - 1.5) short.push(`${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 40) ?? el.tagName}: ${Math.round(bottom - top)}px`);
    }
    return { min, short, n };
  });
  assert.ok(r.n > 0, `${what}: controls found`);
  assert.deepEqual(r.short, [], `${what}: every control at least ${r.min}px tall to press`);
}

/** The append a later turn makes to a saved session file: new entries chained onto the branch's leaf. */
export function appendSession(path: string, entries: Entry[]): void {
  const current = readFileSync(path, "utf8").trim().split("\n");
  let parent = "e0";
  for (let i = current.length - 1; i >= 0; i--) {
    try {
      const j = JSON.parse(current[i]!);
      if (typeof j.id === "string") { parent = j.id; break; }
    } catch { /* skip */ }
  }
  const lines = entries.map((e, i) => {
    const id = `x-${Date.now()}-${i}`;
    const body = e.raw ?? { type: "message", message: e.message };
    const line = JSON.stringify({ ...body, id, parentId: parent, ...(e.at !== undefined ? { timestamp: e.at } : {}) });
    parent = id;
    return line;
  });
  writeFileSync(path, current.join("\n") + "\n" + lines.join("\n") + "\n");
}

export { wholeAnswer, partialAnswer, whereAnswer, user, assistant, call, result, stateEntry, complete, sessionText, write, repo, git, gitIdentity, MANIFEST, SPEC_HISTORY, WORKER_MARK, T, C, P, T0 as NOW };
export type { Entry };
