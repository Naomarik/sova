// Run: pnpm test -- src/lib/accounts-provider-on-open.test.ts
// The exclusivity proof for the on-open one-of group `accounts-provider` (scripts/on-open-groups.json): at most one
// provider part's editor is mounted at a time. The real panel (src/lib/accounts-parts.tsx) is rendered with the
// screen's own open-part state (the real factory's setOpenPart, src/lib/accounts-screen.tsx) and the screen's tab
// field binding: the rendered output's real `<details open>` attribute is only on the open part, and only its body
// is mounted. Opening B from A closes A (its details is closed and its body gone); closing the open part leaves no
// details open and mounts no body. The size guard's on-open group marker depends on this.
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
  if (p === "/api/settings/accounts/antigravity") return json({ enabled: false, status: null, usage: null, checking: false });
  if (p === "/api/settings/accounts/openai") return json({ signedIn: false, codexAppSignedIn: false, meshSharesLogins: false, apiKeysOnly: false, flow: null });
  if (p === "/api/settings/models/check/fireworks") return json({ provider: "fireworks", enabled: true, checking: false, hasKey: false, checkedAt: null, models: [] });
  if (p === "/api/settings/claude-status") return json({ version: "2.0.1", models: 1 });
  if (p === "/api/insights/usage") return json({ providers: [] });
  return json({});
};

const IDS = ["accounts.tab", "accounts.claude-logins", "accounts.claude-order", "accounts.pool-keeper", "accounts.pool-order", "accounts.pool-logins", "accounts.api-keys"] as const;

/** The open `<details>` parts in the panel's real HTML output. */
const openParts = (html: string): string[] => [...html.matchAll(/<details[^>]*data-part="([^"]+)"[^>]*>/g)].filter((m) => /\sopen(?:\s|>|=)/.test(m[0])).map((m) => m[1]!);
const summaryNames = (html: string): string[] => [...html.matchAll(/<summary[^>]*>[\s\S]*?<span class="accounts-part-name">([^<]*)<\/span>/g)].map((m) => m[1]!);

test("accounts-provider: the real setOpenPart and rendered summaries open only one part at a time; opening another closes the one before", async () => {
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
    live.opened.set(new Set(["claude"]));
    await form.load();
    for (const a of ACCOUNT_PARTS) {
      for (const b of ACCOUNT_PARTS) {
        if (a === b) continue;
        sc.state.setOpen(a);
        await new Promise((r) => setTimeout(r, 2));
        const mounts: AccountPart[] = [];
        const out = renderPanel((part) => {
          mounts.push(part);
          return `[editor:${part}]`;
        });
        assert.deepEqual(openParts(out), [a], `${a} open: only ${a}'s <details> is open`);
        assert.deepEqual(mounts, [a], `${a} open: only ${a}'s editor is mounted`);
        assert.ok(out.includes(`[editor:${a}]`), `${a}: its body is drawn inside its part`);
        for (const other of ACCOUNT_PARTS) if (other !== a) assert.ok(!out.includes(`[editor:${other}]`), `${a} open: ${other}'s editor is not drawn`);
        assert.deepEqual(summaryNames(out), ACCOUNT_PARTS.map((p) => (p === "claude" ? "Claude" : p === "openai" ? "OpenAI" : p === "antigravity" ? "Antigravity" : p === "ollama-cloud" ? "Ollama Cloud" : p === "deepseek" ? "DeepSeek" : p === "zai" ? "Z.ai" : p === "fireworks" ? "Fireworks" : "Other provider")), "the panel draws its own summaries for every provider");

        // The person opens part B: the screen's own setOpenPart closes A and opens B (one part open at a time).
        sc.state.setOpen(b);
        await new Promise((r) => setTimeout(r, 2));
        assert.equal(sc.state.openPart(), b, `switching to ${b}: ${a} is closed`);
        mounts.length = 0;
        const next = renderPanel((part) => {
          mounts.push(part);
          return `[editor:${part}]`;
        });
        assert.deepEqual(openParts(next), [b], `switched ${a} -> ${b}: only ${b}'s <details> is open`);
        assert.deepEqual(mounts, [b], `switched ${a} -> ${b}: only ${b}'s editor is mounted`);
        assert.ok(next.includes(`[editor:${b}]`), `${b}: its body is drawn`);
        assert.ok(!next.includes(`[editor:${a}]`), `${a}'s editor is unmounted after switching to ${b}`);
      }
    }
    // Opening the part that is already open closes it (the summary's own toggle): no details open, no body mounted.
    sc.state.setOpen("claude");
    await new Promise((r) => setTimeout(r, 2));
    sc.state.setOpen(sc.state.openPart() === "claude" ? null : "claude");
    const mounts: AccountPart[] = [];
    const closed = renderPanel((part) => {
      mounts.push(part);
      return `[editor:${part}]`;
    });
    assert.deepEqual(openParts(closed), [], "no part is open after closing the open one");
    assert.deepEqual(mounts, [], "no part's editor is mounted after closing it");
  } finally {
    sc.state.reset();
  }
});
