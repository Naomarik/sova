// Run: pnpm test -- src/lib/accounts-read-failed.test.ts
// D6: the screen's failed read drives the real Accounts page (form + own reads + panel drawn through PageView): one
// banner in the screen's words with no raw server text, Try Again reads exactly the failed endpoint(s) once (never a
// healthy one again), and the folds' statuses come back. Five GET-failure cases: keys only, Claude accounts only,
// Antigravity only, OpenAI only (its part open), and all three opening reads at once. Fails red when readAccounts
// swallows a failed fetch (no banner can appear).
// Time (R6): about 2.5–3.5 s fresh: the universal DOM compiler compiles PageView + the screen's panel once for the
// mount (cached nowhere between runs); the five cases themselves are milliseconds.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AntigravityInfo } from "../../shared/antigravity";
import type { ClaudeAccountsInfo, OpenAiAccountInfo, ProviderKeysInfo } from "../../shared/protocol";
import type { Transport } from "../../shared/settings-kit";
import { click, createTestDom, createUniversalCompiler, findAll, installTestDom, makeNode, textOf, type DomNode } from "./test-dom-shim.test.helper";

const NOW = 1_760_000_000_000;
const KEYS = "/api/settings/accounts/keys";
const CLAUDE = "/api/claude/accounts";
const ANTI = "/api/settings/accounts/antigravity";
const OPENAI = "/api/settings/accounts/openai";

const keysInfo = (): ProviderKeysInfo => ({
  rows: [
    { provider: "anthropic", name: "Anthropic", tab: "claude", saved: true, last4: "abcd", source: "saved", envSet: false, status: "connected", checkable: true, providerEnabled: true, lastCheck: { at: NOW, result: "accepted" } },
    { provider: "openai", name: "OpenAI", tab: "openai", saved: false, source: "none", envSet: false, status: "nokey", checkable: true, providerEnabled: true },
  ],
  others: [],
  revealAllowed: true,
  meshSharesLogins: false,
  signIns: { claude: true, openai: false },
});
const claudeInfo = (): ClaudeAccountsInfo => ({
  device: { id: "self", label: "Workstation" },
  logins: [{ id: "default", identity: { accountUuid: "u-own", email: "own@example.com", orgName: "Home", planLabel: "Pro" }, enabled: true, standing: { state: "ready" }, signedIn: true, addedAt: NOW }],
  elsewhere: [],
  flow: null,
});
const antiInfo = (): AntigravityInfo => ({ enabled: true, status: { state: "signed-in", version: "1.2.3", checkedAt: NOW }, usage: null, checking: false });
const openaiInfo = (): OpenAiAccountInfo => ({ signedIn: false, codexAppSignedIn: false, meshSharesLogins: false, apiKeysOnly: false, flow: null });

type Failure = "keys" | "claude" | "anti" | "openai" | "all";
interface Call {
  method: string;
  path: string;
}

/** The stand-in server: each named endpoint fails its first GET (500, with raw server text the banner must never
 * show), then answers healthy on Try Again. */
function server(fail: Failure): { t: Transport; calls: Call[] } {
  const calls: Call[] = [];
  const tripped = new Set<string>();
  const failsNow = (what: string): boolean => {
    if (!(fail === what || fail === "all")) return false;
    if (tripped.has(what)) return false;
    tripped.add(what);
    return true;
  };
  const raw = (what: string) => Response.json({ error: `RAW_SERVER_${what}_500` }, { status: 500 });
  const t: Transport = async (path, req) => {
    const method = req?.method ?? "GET";
    const p = new URL(path, "http://localhost").pathname;
    calls.push({ method, path: p });
    if (method === "GET") {
      if (p === KEYS) return failsNow("keys") ? raw("KEYS") : Response.json(keysInfo());
      if (p === CLAUDE) return failsNow("claude") ? raw("CLAUDE") : Response.json(claudeInfo());
      if (p === ANTI) return failsNow("anti") ? raw("ANTI") : Response.json(antiInfo());
      if (p === OPENAI) return failsNow("openai") ? raw("OPENAI") : Response.json(openaiInfo());
      if (p === "/api/settings/accounts/setup") return Response.json({ connected: "yes", claude: { program: true, signedIn: true } });
      if (p === "/api/insights/usage") return Response.json({ providers: [] });
      if (p === "/api/settings/models/check/fireworks") return Response.json({ provider: "fireworks", enabled: true, checking: false, hasKey: false, checkedAt: null, models: [] });
      if (p === "/api/settings/claude-status") return Response.json({ version: "2.0.1", models: 1 });
    }
    return Response.json({});
  };
  return { t, calls };
}

const tick = async () => {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
};
async function until(ok: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 500; i++) {
    if (ok()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`timed out waiting until ${what}`);
}

const realFetch = globalThis.fetch;
globalThis.fetch = (async () => Response.json({})) as typeof fetch;

const doc = createTestDom();
const restoreDom = installTestDom(doc);
const compiler = createUniversalCompiler(process.cwd());
const fixtureUrl = compiler.compile(new URL("./accounts-read-failed-fixture.test.helper.tsx", import.meta.url).pathname);
const solidUrl = new URL("./solid.js", import.meta.resolve("solid-js")).href;
const [fixture, shim, solid] = await Promise.all([import(fixtureUrl), import(compiler.shimUrl), import(solidUrl) as Promise<typeof import("solid-js")>]);

const CASES: { fail: Failure; failedPaths: string[]; open?: "openai" }[] = [
  { fail: "keys", failedPaths: [KEYS] },
  { fail: "claude", failedPaths: [CLAUDE] },
  { fail: "anti", failedPaths: [ANTI] },
  { fail: "openai", failedPaths: [OPENAI], open: "openai" },
  { fail: "all", failedPaths: [KEYS, CLAUDE, ANTI] },
];

test("D6: a failed read draws one banner in the screen's words with no raw text; Try Again reads only the failed endpoint(s) once and the folds' statuses return", async () => {
  try {
    for (const c of CASES) {
      const { t, calls } = server(c.fail);
      const app = fixture.buildAccountsPage(t);
      app.live.opened.set(new Set(c.open ? ["claude", "openai"] : ["claude"]));
      app.screen.state.setOpen(c.open ?? "claude", false);
      const root = makeNode(doc, "root");
      doc.setRoot(root);
      const dispose = shim.render(() => solid.createComponent(fixture.AccountsPage, { app }), root);
      try {
        await app.form.load();
        await until(() => app.form.loadError() !== null, `${c.fail}: the read fails`);
        await tick();
        // One banner, in the screen's words, with no raw server text anywhere in the page.
        const banners = findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === "frame:accounts#load-error");
        assert.equal(banners.length, 1, `${c.fail}: exactly one failed-read banner; root text: ${textOf(root).slice(0, 400)}`);
        const banner = banners[0]!;
        const bannerText = textOf(banner);
        assert.ok(bannerText.includes("Couldn't load this computer's API keys."), `${c.fail}: the banner says the screen's title, saw "${bannerText}"`);
        assert.ok(bannerText.includes("Nothing was changed."), `${c.fail}: the banner says Nothing was changed., saw "${bannerText}"`);
        assert.ok(!textOf(root).includes("RAW_SERVER_"), `${c.fail}: no raw server text is drawn anywhere`);
        const tryAgain = findAll(banner, (n) => n.kind === "el" && n.tag === "button" && textOf(n).trim() === "Try Again");
        assert.equal(tryAgain.length, 1, `${c.fail}: the banner draws one Try Again button`);
        // The folds stay drawn and enabled while the read failed; no status mark is drawn from defaults.
        const summaries = findAll(root, (n) => n.kind === "el" && /(?:^|\s)fold-summary(?:\s|$)/.test(String(n.props?.class ?? "")) && n.tag === "button");
        assert.ok(summaries.length >= 7, `${c.fail}: the folds stay drawn while the read failed (saw ${summaries.length})`);
        assert.deepEqual(summaries.filter((n) => n.disabled === true || n.props?.disabled === true), [], `${c.fail}: no fold summary is disabled`);
        assert.equal(findAll(root, (n) => n.kind === "el" && /(?:^|\s)accounts-part-mark(?:\s|$)/.test(String(n.props?.class ?? ""))).length, 0, `${c.fail}: no status mark before a successful read`);
        // Try Again: exactly the failed endpoints are read once more; no healthy one is read again.
        calls.length = 0;
        click(tryAgain[0]!);
        await until(() => app.form.loaded() && app.form.loadError() === null, `${c.fail}: Try Again's read succeeds`);
        await tick();
        assert.deepEqual(calls.map((r) => `${r.method} ${r.path}`), c.failedPaths.map((p) => `GET ${p}`), `${c.fail}: Try Again sends exactly the failed read(s) once`);
        assert.equal(findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === "frame:accounts#load-error").length, 0, `${c.fail}: the banner goes once the read succeeds`);
        const marks = findAll(root, (n) => n.kind === "el" && /(?:^|\s)accounts-part-mark(?:\s|$)/.test(String(n.props?.class ?? "")));
        assert.equal(marks.length, 8, `${c.fail}: all eight folds' statuses are drawn after the read succeeds`);
        assert.ok(marks.some((m) => m.props?.["aria-label"] === "Claude: Signed in"), `${c.fail}: the restored status marks show the live words`);
      } finally {
        dispose();
      }
    }
  } finally {
    restoreDom();
    compiler.dispose();
    globalThis.fetch = realFetch;
  }
});
