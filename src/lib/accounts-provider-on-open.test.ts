// Run: pnpm test -- src/lib/accounts-provider-on-open.test.ts
// The exclusivity proof for the on-open one-of group `accounts-provider` (scripts/on-open-groups.json), on Kit 68's
// folded groups (exclusive accounts.tab): on open exactly one provider part's editor is mounted; the others mount
// only after the user opens them. The real panel (src/lib/accounts-parts.tsx, folded groups drawn by GROUP_DRAWER) is
// rendered with the screen's own form and open-part state (the real factory's setOpenPart, src/lib/accounts-screen.tsx);
// the group drawn open is the one whose accounts.tab value the form holds, its body is mounted, and no other part's
// editor is drawn. Switching to another part moves the open fold to it. The size guard's on-open group marker depends
// on this.
// Time (R6): about 0.6 s fresh alone (SSR compile of the panel and factory, cached by content); 2.3 s in a 35-file
// fresh batch at load.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createComponent } from "solid-js";
import { renderToString } from "solid-js/web";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { EditorProps, Transport } from "../../shared/settings-kit";
import { ACCOUNT_PARTS, type AccountPart } from "./settings-forms/accounts";
import { createAccountsLive, makeAccountsForm } from "./settings-forms/accounts";
import { plainCells } from "./settings-kit/cells";
import { compileSsr } from "./settings-kit/r1.test.helper";
import { TEST_SLICES } from "./accounts-slices.test.helper";
import type { AccountsEditorCtx, AccountsScreen } from "./accounts-screen";
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { AccountsParts } = (await importSsr(new URL("./accounts-parts.tsx", import.meta.url), (s: string) => import.meta.resolve(s))) as {
  AccountsParts: (p: { props: EditorProps<any>; ctx: AccountsEditorCtx; body: (part: AccountPart) => string }) => unknown;
};
const graph = (await import(pathToFileURL(compileSsr(fileURLToPath(new URL("./accounts-screen.tsx", import.meta.url)))).href)) as {
  createAccountsScreen: (forms: readonly unknown[], t: Transport, cells: typeof plainCells, live: ReturnType<typeof createAccountsLive>, o?: Record<string, unknown>) => AccountsScreen;
};
const createAccountsScreen = graph.createAccountsScreen;

const NOW = 1_760_000_000_000;
const stored = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, String(v)) };
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  if (String(input).includes("/api/settings/accounts/setup")) return Response.json({ connected: "yes", claude: { program: true, signedIn: true } });
  return Response.json({});
}) as typeof fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
const json = (b: unknown) => Response.json(b as object);
const t: Transport = async (path) => {
  const p = new URL(path, "http://localhost").pathname;
  if (p === "/api/settings/accounts/keys") {
    return json({
      rows: [{ provider: "anthropic", name: "Anthropic", tab: "claude", saved: true, last4: "abcd", source: "saved", envSet: false, status: "connected", checkable: true, providerEnabled: true, lastCheck: { at: NOW, result: "accepted" } }],
      others: [],
      revealAllowed: false,
      meshSharesLogins: false,
      signIns: { claude: true, openai: false },
    });
  }
  if (p === "/api/claude/accounts") return json({ device: { id: "self", label: "Workstation" }, logins: [], elsewhere: [], flow: null });
  if (p === "/api/settings/accounts/antigravity") return json({ enabled: true, status: null, usage: null, checking: false });
  if (p === "/api/settings/accounts/openai") return json({ signedIn: false, codexAppSignedIn: false, meshSharesLogins: false, apiKeysOnly: false, flow: null });
  if (p === "/api/settings/models/check/fireworks") return json({ provider: "fireworks", enabled: true, checking: false, hasKey: false, checkedAt: null, models: [] });
  if (p === "/api/settings/claude-status") return json({ version: "2.0.1", models: 1 });
  if (p === "/api/insights/usage") return json({ providers: [] });
  return json({});
};

const IDS = ["accounts.tab", "accounts.claude-logins", "accounts.claude-order", "accounts.pool-keeper", "accounts.pool-order", "accounts.pool-logins", "accounts.api-keys"] as const;
const LABELS: Record<AccountPart, string> = {
  claude: "Claude",
  openai: "OpenAI",
  antigravity: "Antigravity",
  "ollama-cloud": "Ollama Cloud",
  deepseek: "DeepSeek",
  zai: "Z.ai",
  fireworks: "Fireworks",
  other: "Other provider",
};

/** The provider summaries the folded groups draw, in order: name and whether its summary button says open. */
const summaries = (html: string): { name: string; open: boolean }[] =>
  [...html.matchAll(/<button type="button" class="fold-summary group-fold" aria-expanded="(true|false)"[^>]*>[\s\S]*?<span class="fold-summary-text">([^<]*)<\/span>/g)].map((m) => ({ name: m[2]!, open: m[1] === "true" }));

/** The fold summaries' full open tags and names (attributes kept, so disabled and data-fold are checked on the real tag). */
const summaryTags = (html: string): { attrs: string; name: string }[] =>
  [...html.matchAll(/<button(\s[^>]*)>[\s\S]*?<span class="fold-summary-text">([^<]*)<\/span>/g)].map((m) => ({ attrs: m[1]!, name: m[2]! }));

/**
 * Accounts' own check for R1 item 171 (Kit's exclusiveFoldProblems maps over the tags that exist, so zero tags is zero
 * problems): every expected provider's exclusive fold summary must be present AND enabled while the page reads, in
 * order, never hidden and never disabled. One problem line each.
 */
const foldSummaryProblems = (html: string, parts: readonly AccountPart[]): string[] => {
  const tags = summaryTags(html);
  const problems: string[] = [];
  const names = tags.map((t) => t.name);
  const expected = parts.map((part) => LABELS[part]);
  for (const name of expected) {
    const tag = tags.find((t) => t.name === name);
    if (!tag) {
      problems.push(`${name}'s exclusive fold summary isn't drawn while the page reads`);
      continue;
    }
    if (!/\sdata-fold="exclusive"/.test(tag.attrs)) problems.push(`${name}'s fold summary isn't marked data-fold="exclusive"`);
    if (/\sdisabled(?:=""|\s|\/|$)/.test(tag.attrs)) problems.push(`${name}'s exclusive fold summary is disabled while the page reads`);
    if (/\shidden(?:\s|=|\/|$)/.test(tag.attrs)) problems.push(`${name}'s exclusive fold summary is hidden (hidden attribute) while the page reads`);
    if (/\saria-hidden="true"/.test(tag.attrs)) problems.push(`${name}'s exclusive fold summary is aria-hidden while the page reads`);
    if (/\sstyle="[^"]*display\s*:\s*none/i.test(tag.attrs)) problems.push(`${name}'s exclusive fold summary is display:none while the page reads`);
  }
  if (expected.length && names.join("|") !== expected.join("|")) problems.push(`fold summaries are ${JSON.stringify(names)}, expected ${JSON.stringify(expected)} in order`);
  return problems;
};

test("accounts-provider: on open exactly one provider part's editor is mounted; the others mount only after the user opens them", async () => {
  stored.clear();
  const live = createAccountsLive(plainCells);
  const form = makeAccountsForm(t, plainCells, live);
  let ctx!: AccountsEditorCtx;
  const sc = createAccountsScreen([form], t, plainCells, live, {
    slices: TEST_SLICES,
    timing: { pollMs: 8, usageTryMs: 6, usageTries: 2, antiRereadMs: 8, revealMs: 25, copyMs: 10, fireworksPollMs: 8, fireworksIdleMs: 5000 },
    reloadModels: async () => undefined,
    editor: (_p: EditorProps<any>, c: AccountsEditorCtx) => {
      ctx = c;
      return null!;
    },
  });
  const props = { fields: Object.fromEntries(IDS.map((id) => [id, form.field(id)])), part: (id: string, spec: unknown) => (form.part as Function)(id, spec), copy: { replace: "Replace", "open-mesh": "Open Mesh", cancel: "Cancel" } } as unknown as EditorProps<any>;
  sc.editors.accounts!(props);
  const renderPanel = (body: (part: AccountPart) => string): string => renderToString((() => createComponent(AccountsParts as never, { props, ctx, body } as never)) as never);
  try {
    live.anti.set({ enabled: true, status: null, usage: null, checking: false });
    live.opened.set(new Set(["claude"]));
    await form.load();
    // Nothing stored in this browser and no link asked: on open Claude's part is the one value accounts.tab holds.
    sc.state.setOpen("claude");
    assert.equal(form.field("accounts.tab").value(), "claude", "on open accounts.tab holds Claude");
    const mountedOnOpen: AccountPart[] = [];
    const openHtml = renderPanel((part) => {
      mountedOnOpen.push(part);
      return `[editor:${part}]`;
    });
    assert.deepEqual(mountedOnOpen, ["claude"], "on open exactly one member is mounted (Claude); no other part's editor mounts before the user opens it");
    assert.ok(openHtml.includes("[editor:claude]"), "Claude's body is drawn inside its part");
    for (const other of ACCOUNT_PARTS) if (other !== "claude") assert.ok(!openHtml.includes(`[editor:${other}]`), `on open ${other}'s editor is not drawn`);
    assert.deepEqual(summaries(openHtml).map((s) => s.name), ACCOUNT_PARTS.map((part) => LABELS[part]), "the panel draws a summary for every provider, in order");
    assert.deepEqual(summaries(openHtml).filter((s) => s.open).map((s) => s.name), ["Claude"], "only Claude's summary is expanded on open");
    assert.ok(!/data-fold-group="providers-openai"[\s\S]*?<div class="accounts-part-body"/.test(openHtml.replace(/<fieldset[^>]*data-fold-group="providers-claude"[\s\S]*?<\/fieldset>/, "")), "a closed, never-opened part draws no body");

    for (const a of ACCOUNT_PARTS) {
      if (a === "claude") continue;
      // The person opens part a through the screen's own open-part switch: it picks accounts.tab, the exclusive field.
      sc.state.setOpen(a);
      await new Promise((r) => setTimeout(r, 2));
      assert.equal(form.field("accounts.tab").value(), a, `opening ${a} picks accounts.tab`);
      const mounts: AccountPart[] = [];
      const out = renderPanel((part) => {
        mounts.push(part);
        return `[editor:${part}]`;
      });
      assert.deepEqual(mounts, [a], `${a} opened: ${a}'s editor mounts and no other part's editor mounts`);
      assert.ok(out.includes(`[editor:${a}]`), `${a}: its body is drawn inside its part`);
      for (const other of ACCOUNT_PARTS) if (other !== a) assert.ok(!out.includes(`[editor:${other}]`), `${a} opened: ${other}'s editor is not drawn before it is opened`);
      assert.deepEqual(summaries(out).filter((s) => s.open).map((s) => s.name), [LABELS[a]], `${a} opened: only its summary is expanded`);
      // Open another part: the one open before closes in the field, so the exclusive group keeps one member open.
      const next = ACCOUNT_PARTS[(ACCOUNT_PARTS.indexOf(a) + 1) % ACCOUNT_PARTS.length]!;
      sc.state.setOpen(next);
      await new Promise((r) => setTimeout(r, 2));
      assert.equal(form.field("accounts.tab").value(), next, `opening ${next} after ${a} picks ${next}`);
      const mountsNext: AccountPart[] = [];
      renderPanel((part) => {
        mountsNext.push(part);
        return `[editor:${part}]`;
      });
      assert.deepEqual(mountsNext, [next], `opened ${next} after ${a}: only ${next}'s editor mounts on open`);
    }
  } finally {
    sc.state.reset();
  }
});

// D1 + D7 (R1 item 171's Accounts check): the folds are drawn and usable while the screen reads, and each provider's
// exclusive summary is present AND not disabled; the live status marks wait for the read (Kit 176 statusRead).
test("accounts folds: every provider's exclusive summary is drawn and enabled while the page reads (R1 item 171's Accounts check), and Antigravity only with its switch on", async () => {
  stored.clear();
  const live = createAccountsLive(plainCells);
  live.anti.set({ enabled: true, status: null, usage: null, checking: false });
  const form = makeAccountsForm(t, plainCells, live);
  let ctx!: AccountsEditorCtx;
  const sc = createAccountsScreen([form], t, plainCells, live, {
    slices: TEST_SLICES,
    timing: { pollMs: 8, usageTryMs: 6, usageTries: 2, antiRereadMs: 8, revealMs: 25, copyMs: 10, fireworksPollMs: 8, fireworksIdleMs: 5000 },
    reloadModels: async () => undefined,
    editor: (_p: EditorProps<any>, c: AccountsEditorCtx) => {
      ctx = c;
      return null!;
    },
  });
  const props = { fields: Object.fromEntries(IDS.map((id) => [id, form.field(id)])), part: (id: string, spec: unknown) => (form.part as Function)(id, spec), copy: { replace: "Replace", "open-mesh": "Open Mesh", cancel: "Cancel" } } as unknown as EditorProps<any>;
  sc.editors.accounts!(props);
  const renderPanel = (body: (part: AccountPart) => string): string => renderToString((() => createComponent(AccountsParts as never, { props, ctx, body } as never)) as never);
  try {
    live.opened.set(new Set(["claude"]));
    sc.state.setOpen("claude", false);
    // The page has not read yet (form.load() not called): the folds are drawn and usable.
    assert.equal(form.loaded(), false, "the form is still reading");
    const readingHtml = renderPanel((part) => `[editor:${part}]`);
    assert.deepEqual(foldSummaryProblems(readingHtml, ACCOUNT_PARTS), [], "every provider's exclusive summary is present and enabled while the page reads");
    assert.equal(summaries(readingHtml).filter((s) => s.open).map((s) => s.name).join(","), "Claude", "Claude's fold is open while reading");
    assert.ok(readingHtml.includes("[editor:claude]"), "the open part's body is drawn while reading (the screen is usable)");
    assert.ok(!readingHtml.includes("accounts-part-mark"), "no live status mark is drawn before the read (Kit 176 statusRead)");
    // The check itself is not vacuous: a missing summary, a disabled summary, a hidden one and a display:none one are each problems.
    assert.ok(foldSummaryProblems("", ACCOUNT_PARTS).some((p) => p.includes("Claude's exclusive fold summary isn't drawn")), "the check names a missing fold");
    const disabled = readingHtml.replace(/data-fold="exclusive"/, 'data-fold="exclusive" disabled');
    assert.ok(foldSummaryProblems(disabled, ACCOUNT_PARTS).some((p) => p.includes("is disabled")), "the check names a disabled fold");
    const openaiSpanAt = readingHtml.indexOf('<span class="fold-summary-text">OpenAI</span>');
    const openaiButtonAt = readingHtml.lastIndexOf("<button", openaiSpanAt);
    const withOpenaiTag = (extra: string): string => readingHtml.slice(0, openaiButtonAt + 7) + extra + readingHtml.slice(openaiButtonAt + 7);
    assert.ok(foldSummaryProblems(withOpenaiTag(" hidden"), ACCOUNT_PARTS).some((p) => p.includes("OpenAI") && p.includes("hidden")), "the check names a hidden summary");
    assert.ok(foldSummaryProblems(withOpenaiTag(' style="display: none"'), ACCOUNT_PARTS).some((p) => p.includes("OpenAI") && p.includes("display:none")), "the check names a display:none summary");
    assert.ok(foldSummaryProblems(withOpenaiTag(' aria-hidden="true"'), ACCOUNT_PARTS).some((p) => p.includes("OpenAI") && p.includes("aria-hidden")), "the check names an aria-hidden summary");
    // Antigravity is listed only while Experimental's Antigravity switch is on (ACC-001): unread or off, no fold and no mark.
    live.anti.set(null);
    const unread = renderPanel((part) => `[editor:${part}]`);
    assert.deepEqual(summaries(unread).map((s) => s.name), ACCOUNT_PARTS.filter((p) => p !== "antigravity").map((p) => LABELS[p]), "Antigravity isn't drawn while its switch is unread");
    live.anti.set({ enabled: false, status: { state: "signed-in", version: "1.2.3", checkedAt: NOW }, usage: null, checking: false });
    const off = renderPanel((part) => `[editor:${part}]`);
    assert.deepEqual(summaries(off).map((s) => s.name), ACCOUNT_PARTS.filter((p) => p !== "antigravity").map((p) => LABELS[p]), "Antigravity isn't drawn when its switch is off");
    assert.ok(!off.includes("Antigravity"), "no Antigravity name or stale Signed in mark is drawn when the switch is off");
    live.anti.set({ enabled: true, status: { state: "signed-in", version: "1.2.3", checkedAt: NOW }, usage: null, checking: false });
    assert.deepEqual(foldSummaryProblems(renderPanel(() => ""), ACCOUNT_PARTS), [], "with the switch on, all eight summaries are present and enabled while reading");
    // After the read lands, every fold keeps its summary enabled and now draws its status mark once.
    await form.load();
    assert.equal(form.loaded(), true, "the read landed");
    const readHtml = renderPanel((part) => `[editor:${part}]`);
    assert.deepEqual(foldSummaryProblems(readHtml, ACCOUNT_PARTS), [], "summaries stay present and enabled after the read");
    assert.equal((readHtml.match(/class="accounts-part-mark"/g) ?? []).length, ACCOUNT_PARTS.length, "one status mark per fold once the read lands");
  } finally {
    sc.state.reset();
  }
});
