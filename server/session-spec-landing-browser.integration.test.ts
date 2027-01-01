// A branch lands while its chat is idle and the Spec tab is open (§app.subagents-pane/spec-tab, "Reading the tab"): the
// tab says Landed with no press of Refresh. A real merge queue on a throwaway server (no checks configured) lands a real
// branch with a real spec draft; the Land comes from another page, as from another window. Nothing the open page reads
// is canned. Chrome or Chromium must be installed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, utimesSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { comparePromise } from "./spec-comparison";
import { ReviewedCode } from "./session-spec-code";
import {
  MANIFEST, SPEC_HISTORY, assistant, call, git, gitIdentity, isoAgo, NOW, repo, result, seen, sessionText, specHarness, stateEntry, until, user, write, type Opened,
} from "./session-spec-tab-browser.test.helper";

const ID = "20000000-0000-7000-8000-000000000001", OTHER = "20000000-0000-7000-8000-000000000002";
const BRANCH = "feat/cart-total";
const TITLES: Record<string, string> = { total: "The cart shows its total", empty: "An empty cart says so", gift: "Gift cards at checkout" };
const OLD = (name: string) => `The ${name} rule as it was.`;
const NEW = (name: string) => `The ${name} rule as it is now.`;
const PROMISE = "§app.cart/total";
const CLAIM = ".sova/spec/claims/app/cart.md";
const DRAFT_TOOL = resolve(import.meta.dirname, "../pi-config/extensions/spec/core/sova-spec-draft.mjs");
let chat = "";
let unfinished = "";
let shop = "";
let tree = "";

const h = specHarness({
  env: { SOVA_PROJECT_NO_SYSTEMD: "1" },
  async write({ agentDir, work }) {
    shop = join(work, "shop");
    repo(shop, {
      ".gitignore": ".sova/spec/drafts/\n",
      ".sova/project.json": JSON.stringify({ version: 1, merge: { target: "master", push: false, checks: "none" } }),
      ".sova/spec/manifest.json": MANIFEST,
      [CLAIM]: `# §app/cart — Cart\n\n${Object.entries(TITLES).map(([n, t]) => `## §app.cart/${n} — ${t}\n\n${OLD(n)}\n`).join("\n")}`,
      ".sova/spec/claims/app/cart.json": `${JSON.stringify({ "§app/cart": { kind: "surface" }, ...Object.fromEntries(Object.keys(TITLES).map((n) => [`§app.cart/${n}`, { kind: "behavior", authority: "accepted", evidence: "verified", code: [`src/${n}.ts`], requires: [] }])) }, null, 2)}\n`,
      ...Object.fromEntries(Object.keys(TITLES).map((n) => [`src/${n}.ts`, "export const v = 1;\n"])),
    });
    shop = realpathSync(shop);
    const base = git(shop, ["rev-parse", "HEAD"]).trim();
    const marks: Record<string, object> = {};
    const saved = (id: string) => ({ id, entries: [user(isoAgo(60), "Put the cart rules right.")], trees: [] as object[] });
    const landing = saved(ID), others = saved(OTHER);
    /** One branch as a chat leaves it: a commit, a draft made with the project's own tool, its recorded change. */
    const branch = async ({ id: session, entries, trees }: ReturnType<typeof saved>, name: string, on: string, o: { commit: string; noted: boolean; marked: boolean; reviewed?: boolean }, at: number) => {
      const made = join(work, "trees", name);
      git(shop, ["worktree", "add", "-q", "-b", on, made]);
      const path = realpathSync(made), id = `§app.cart/${name}`, draft = `cart-${name}`;
      write(join(path, `src/${name}.ts`), "export const v = 2;\n");
      git(path, ["add", "-A"]);
      git(path, [...gitIdentity, "commit", "-q", "-m", o.commit]);
      const tool = (...args: string[]) => execFileSync(process.execPath, [DRAFT_TOOL, ...args, "--root", path, "--write", "--json"], { encoding: "utf8", stdio: "pipe" });
      tool("new", draft);
      const file = join(path, `.sova/spec/drafts/${draft}/spec/claims/app/cart.md`);
      const review = async (on: string | undefined, outcome: string, at: number) => {
        const v = (await comparePromise(path, on, id))!, files = [`src/${name}.ts`], callId = `review-${name}-${outcome}`;
        entries.push(
          call(isoAgo(at), callId, "spec_review", { id, outcome, ...(on ? { draft: on } : {}) }), result(isoAgo(at), callId, "spec_review", "Saved."),
          stateEntry(isoAgo(at), SPEC_HISTORY, { kind: "review", root: path, ...(on ? { draft: on } : {}), id, title: v.title, revision: v.revision, callId, outcome, reason: "Read the code.", files, digest: await new ReviewedCode().digest(path, files), at: NOW - at * 60_000 }),
        );
      };
      // First the official words were found out of date; the draft then settles it.
      if (o.reviewed) await review(undefined, "stale", at + 1);
      write(file, readFileSync(file, "utf8").replace(OLD(name), NEW(name)));
      if (o.noted) tool("evidence", draft, "--id", id, "--by", "the chat", "--verification", "Read its code.", "--note");
      const v = (await comparePromise(path, draft, id))!;
      assert.equal(v.change, "rewritten");
      entries.push(
        call(isoAgo(at), `edit-${name}`, "edit", { path: file, edits: [{ oldText: OLD(name), newText: NEW(name) }] }), result(isoAgo(at), `edit-${name}`, "edit", "Edited."),
        stateEntry(isoAgo(at), SPEC_HISTORY, { kind: "change", root: path, draft, id, title: v.title, revision: v.revision, callId: `edit-${name}`, change: v.change, before: v.before, after: v.after, pin: v.pin, at: NOW - at * 60_000 }),
      );
      if (o.reviewed) await review(draft, "updated", at - 1);
      trees.push({ path, branch: on, base, baseBranch: "master", status: "active", session, how: "created", at: NOW + trees.length });
      if (o.marked) marks[`${session}\n${path}`] = { branch: on, commit: git(path, ["rev-parse", "HEAD"]).trim(), at: Date.now(), explicit: true };
      return path;
    };
    tree = await branch(landing, "total", BRANCH, { commit: "Tax in the cart total", noted: true, marked: true, reviewed: true }, 50);
    // Another chat's: the queue writes to a chat whose marked branch can't land, and the landing chat must stay idle.
    // Marked done, but a file was left uncommitted, so it can't land; and one still being worked on.
    const held = await branch(others, "empty", "feat/empty-cart", { commit: "Say an empty cart is empty", noted: true, marked: true }, 40);
    write(join(held, "src/empty.ts"), "export const v = 3;\n");
    await branch(others, "gift", "feat/gift-cards", { commit: "WIP gift cards", noted: true, marked: false }, 30);
    const save = ({ id, entries, trees }: ReturnType<typeof saved>) => {
      entries.splice(1, 0, stateEntry(isoAgo(59), "worktrees", { version: 1, trees }));
      entries.push(assistant(isoAgo(20), "The cart rules are written."));
      const path = join(realpathSync(agentDir), "sessions", `${id}.jsonl`);
      write(path, sessionText(id, shop, entries));
      const old = new Date(Date.now() - 3_600_000);
      utimesSync(path, old, old);
      return path;
    };
    chat = save(landing);
    unfinished = save(others);
    // The chat's done marks, as `worktree done` leaves them.
    write(join(agentDir, "sova", "ready-to-land.json"), JSON.stringify({ v: 1, trees: marks }));
    return { projects: [{ root: shop, name: "Shop" }] };
  },
});

/** Each block's chip, by branch: the word the chat's own worktree row has, from the server's own reading. */
const chips = (o: Opened) => o.page.locator("#session-spec .spec-work").evaluateAll((els) => Object.fromEntries(els.map((e) => [e.getAttribute("data-branch"), e.querySelector("[data-work]")?.textContent?.trim() ?? ""])));
const chipsAre = async (o: Opened, want: Record<string, string>) => {
  let got: Record<string, string> = {};
  await until("the chips", async () => JSON.stringify((got = await chips(o))) === JSON.stringify(want), 30_000).catch(() => assert.deepEqual(got, want));
};

test("a block's chip is the word its worktree has elsewhere", async () => {
  const o = await h.open(1440, { path: unfinished });
  await h.openSpec(o);
  await chipsAre(o, { "feat/empty-cart": "Marked done · can't land yet", "feat/gift-cards": "In progress" });
  await h.close(o);
});

test("a landing while the chat is idle and its Spec tab is open shows as Landed without Refresh", { timeout: 180_000 }, async () => {
  const other = await h.open(1440, { path: chat });
  const o = await h.open(1440, { path: chat });
  await h.openSpec(o);
  const row = o.page.locator(`#session-spec article[data-promise="${PROMISE}"]`);
  await row.waitFor();
  assert.equal(await row.getAttribute("data-state"), "matches", "not landed yet; the review before the draft is answered");
  assert.equal(await o.page.locator("#session-spec .spec-needs li").count(), 0);
  await chipsAre(o, { [BRANCH]: "Ready to land" });
  const saved = readFileSync(chat, "utf8");

  // Land, by the user, in another window.
  const answer = await other.page.evaluate(async (checkout) => {
    const r = await fetch("/api/project-services/merge.add", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ checkout }) });
    return { status: r.status, text: await r.text() };
  }, tree);
  assert.equal(answer.status, 200, answer.text);
  assert.equal(JSON.parse(answer.text).ok, true, answer.text);
  await until("the queue landed it", () => git(shop, ["show", "master:.sova/spec/claims/app/cart.md"]).includes(NEW("total")), 45_000).catch(async (err: Error) => {
    const q = await fetch(`${h.s.base}/api/project-services/merge.status`, { method: "POST", headers: { "content-type": "application/json", "x-sova-token": h.s.token }, body: JSON.stringify({ project: shop }) });
    throw new Error(`${err.message}\n${(await q.text()).slice(0, 4000)}\n${h.s.log().slice(-4000)}`);
  });
  // What the route answers now, on its own: the landing is on record.
  await until("the landing is on record", async () => JSON.stringify(await h.api(`/api/sessions/spec?path=${encodeURIComponent(chat)}`)).includes('"landed"'), 20_000);
  assert.equal(readFileSync(chat, "utf8").slice(saved.length), "", "the landing wrote nothing into the chat");

  await until("the open tab says Landed by itself", async () => (await row.getAttribute("data-state")) === "landed" && /landed/i.test(await seen(row)), 15_000);
  assert.equal(await o.page.locator("#session-spec .spec-needs li").count(), 0, "landing the new words doesn't bring the first review back");
  await chipsAre(o, { [BRANCH]: "Landed" });
  assert.equal(readFileSync(chat, "utf8").slice(saved.length), "", "and the chat was still idle");
  await h.shot(o.page, "spec-landed-while-idle");
  assert.deepEqual(o.errors, []);
  await h.close(o);
  await h.close(other);
});
