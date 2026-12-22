// Run: pnpm test -- src/lib/settings-kit-accounts.test.ts
// Settings → Accounts on the Settings kit: its one immediate form (src/lib/settings-forms/accounts.ts) and the live
// factory the screen and these tests share (src/lib/accounts-screen.tsx: the editors, declared action bindings, row
// handlers and timers), driven over a stand-in server of the screen's routes. The kit's own SSR graph compiles the
// factory and its JSX once (cached by content); the tests call the same bindings and form methods the buttons and rows
// call.
//
// Request invariants the screen keeps (one read per route on open; a write sends its own request, not the whole
// screen's reads; a pick stores this browser's choice only):
// - ProviderKeys.tsx on mount: GET /api/settings/accounts/keys and GET /api/settings/accounts/antigravity; choosing a
//   tab sends nothing (localStorage);
// - AccountsSettings.tsx (Claude seen): GET /api/claude/accounts; ClaudeCliStatusLine: GET /api/settings/claude-status;
//   a login's Use/Rename is one PATCH, Up/Down one PUT /api/claude/accounts/order (no read back on success; a failed
//   `run` reads the accounts again); pool keeper/order/pin/return are one PUT/PATCH/POST then GET /api/claude/accounts;
//   Add Login and Sign In Again POST /flow then GET accounts; Finish Sign-In POSTs /flow/code
//   then GET accounts; Cancel DELETEs /flow (its answer is the accounts info, no GET); a take-back POSTs then reads the
//   accounts again (takeBacksEnded);
// - OpenAiAccount.tsx on first open: GET /api/settings/accounts/openai and GET /api/insights/usage; start POSTs
//   /login; code/browser/finishing poll GET /login every 2 s; answer POSTs /login/answer; a finished sign-in reads the
//   account again (and usage until it lands, plus loadModels/readAccountSetup); Cancel DELETEs /login; Sign Out DELETEs
//   the account (+ loadModels/readAccountSetup);
// - AntigravityAccount.tsx on open: GET /api/settings/accounts/antigravity (the panel's own read already got it);
//   Check Again POSTs /check then loadModels; while the server says checking the section reads again every 2 s;
// - KeyRow: Show POSTs /reveal (30 s), Test POSTs /test, Remove DELETEs, Save PUTs (then loadModels/readAccountSetup),
//   a never-checked key in use POSTs /test once on row open; Fireworks' line reads GET
//   /api/settings/models/check/fireworks (2 s while checking, 30 s idle; again after a key save/remove).
// Time (R6): 0.5-0.9 s warm; about 2.7 s on a fresh tree, where the first run compiles the screen's TSX for Solid's
// SSR build (cached under .cache/settings-kit-ssr by content); the stand-in routes themselves are milliseconds.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { after, afterEach, test } from "node:test";
import { createComponent } from "solid-js";
import { renderToString } from "solid-js/web";
import type { AntigravityInfo } from "../../shared/antigravity";
import type {
  ClaudeAccountsInfo,
  ClaudeLoginFlowState,
  ClaudeLoginRow,
  ClaudePoolInfo,
  FireworksCheckStatus,
  OpenAiAccountInfo,
  OpenAiLoginFlow,
  ProviderKeyRow,
  ProviderKeysInfo,
  ProviderKeyWrite,
  UsageProvider,
} from "../../shared/protocol";
import type { AccountPart, AccountsLive } from "./settings-forms/accounts";
import { createAccountsLive, makeAccountsForm } from "./settings-forms/accounts";
import { ACCOUNTS_FORM } from "./accounts-form-spec";
import { compileSsr } from "./settings-kit/r1.test.helper";
import { actionLook } from "./settings-kit/actions";
import { announcement, unannounce } from "./ui-state";
import { takeBackError } from "./take-back";
import { plainCells } from "./settings-kit/cells";
import type { AccountsEditorCtx, AccountsOverrides, AccountsScreen } from "./accounts-screen";
import { PAGE } from "./settings-pages/accounts";
import type { EditorProps, PartBinding } from "../../shared/settings-kit";
import { TEST_SLICES } from "./accounts-slices.test.helper";

type Transport = import("../../shared/settings-kit").Transport;

const graph = (await import(pathToFileURL(compileSsr(fileURLToPath(new URL("./accounts-screen.tsx", import.meta.url)))).href)) as {
  createAccountsScreen: (forms: readonly unknown[], t: Transport, cells: typeof plainCells, live: AccountsLive, o?: AccountsOverrides) => AccountsScreen;
};
const createAccountsScreen = graph.createAccountsScreen;
const rowsGraph = (await import(pathToFileURL(compileSsr(fileURLToPath(new URL("./accounts-claude-rows.tsx", import.meta.url)))).href)) as {
  pinPart: (edit: EditorProps<any>, live: AccountsLive, l: ClaudeLoginRow, name: string) => PartBinding<string | null>;
  accountOrderPart: (edit: EditorProps<any>, live: AccountsLive, id: "accounts.claude-order" | "accounts.pool-order") => PartBinding<string[]>;
  loginOrderPart: (edit: EditorProps<any>, live: AccountsLive, id: "accounts.claude-order" | "accounts.pool-order", account: string) => PartBinding<string[]>;
  makeClaudeRows: (ctx: AccountsEditorCtx, edit: EditorProps<any>) => { PinSelect: (p: { l: ClaudeLoginRow; name: string }) => unknown };
};
const reorderGraph = (await import(pathToFileURL(compileSsr(fileURLToPath(new URL("../components/form/reorder.tsx", import.meta.url)))).href)) as {
  reorderBy: <T>(field: PartBinding<T[]>, index: number, by: -1 | 1) => T[] | null;
};
const ACCOUNT_IDS = ["accounts.tab", "accounts.claude-logins", "accounts.claude-order", "accounts.pool-keeper", "accounts.pool-order", "accounts.pool-logins", "accounts.api-keys"] as const;
const editorProps = (form: ReturnType<typeof makeAccountsForm>): EditorProps<any> =>
  ({ fields: Object.fromEntries(ACCOUNT_IDS.map((id) => [id, form.field(id)])), part: (id: string, spec: unknown) => (form.part as Function)(id, spec), copy: (PAGE.sections[0].items[0] as { copy: unknown }).copy }) as unknown as EditorProps<any>;

// This browser's storage for accounts.tab.
const stored = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, String(v)),
  removeItem: (k: string) => void stored.delete(k),
};

// The app's direct api reads (readAccountSetup, cli status on real loadModels, etc.) go through global fetch: answer
// them harmlessly so a stand-in test never reaches the network.
const realFetch = globalThis.fetch;
let setupReads = 0;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url.includes("/api/settings/accounts/setup")) {
    setupReads++;
    return Response.json({ connected: "yes", claude: { program: true, signedIn: true } });
  }
  return Response.json({});
}) as typeof fetch;
after(() => {
  globalThis.fetch = realFetch;
});

const NOW = 1_760_000_000_000;
const DAY = 86_400_000;
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
});
const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));
async function waitFor(cond: () => boolean, ms = 600): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("waitFor: condition not met in time");
    await tick(2);
  }
}

const ident = (email: string, extra: Record<string, unknown> = {}) => ({ accountUuid: `u-${email}`, email, orgName: "Acme", planLabel: "Max 20x", ...extra });
const lrow = (id: string, over: Partial<ClaudeLoginRow> = {}): ClaudeLoginRow => ({
  id,
  identity: ident(`${id}@example.com`),
  enabled: true,
  standing: { state: "ready" },
  signedIn: true,
  addedAt: NOW - 30 * DAY,
  ...over,
});
const K = (provider: string, name: string, tab: ProviderKeyRow["tab"], over: Partial<ProviderKeyRow> = {}): ProviderKeyRow => ({
  provider,
  name,
  tab,
  saved: false,
  source: "none",
  envSet: false,
  status: "nokey",
  checkable: true,
  providerEnabled: true,
  ...over,
});

interface Init {
  claude: ClaudeAccountsInfo;
  keys: ProviderKeysInfo;
  openai: OpenAiAccountInfo;
  anti: AntigravityInfo;
  usage: UsageProvider | undefined;
  fireworks: FireworksCheckStatus | undefined;
  loginPoll: (OpenAiLoginFlow | null)[];
}
function baseClaude(): ClaudeAccountsInfo {
  return {
    device: { id: "self", label: "Workstation" },
    logins: [lrow("default", { identity: ident("own@example.com", { accountUuid: "u-own" }) }), lrow("l-1", { label: "Work" }), lrow("l-2")],
    elsewhere: [],
    flow: null,
  };
}
function basePool(): ClaudePoolInfo {
  return {
    self: "self",
    keeper: { id: null, label: "", up: true },
    devices: [
      { id: "self", label: "This device", self: true, up: true, logins: [] },
      { id: "d-laptop", label: "Laptop", self: false, up: true, logins: ["p-2"] },
    ],
    logins: [
      {
        id: "p-free",
        label: "Free One",
        identity: ident("a@example.com", { accountUuid: "u-a" }),
        addedAt: NOW - 10 * DAY,
        enabled: true,
        holder: { device: "self", label: "This device", free: true, stuck: false, since: NOW - DAY },
        pin: null,
        standing: { state: "ready" },
      },
      {
        id: "p-2",
        identity: ident("a@example.com", { accountUuid: "u-a" }),
        addedAt: NOW - 9 * DAY,
        enabled: true,
        holder: { device: "d-laptop", label: "Laptop", free: false, stuck: false, since: NOW - DAY },
        pin: null,
        standing: { state: "ready" },
      },
    ],
  };
}
function baseKeys(): ProviderKeysInfo {
  return {
    rows: [
      K("anthropic", "Anthropic", "claude", { saved: true, last4: "abcd", source: "saved", status: "connected", lastCheck: { at: NOW - 60_000, result: "accepted" }, envName: "ANTHROPIC_API_KEY" }),
      K("openai", "OpenAI", "openai", { envName: "OPENAI_API_KEY" }),
      K("ollama-cloud", "Ollama Cloud", "ollama-cloud", { saved: true, last4: "o123", source: "saved", status: "saved", checkable: false }),
      K("deepseek", "DeepSeek", "deepseek", { saved: true, last4: "d123", source: "saved", status: "connected", lastCheck: { at: NOW - 60_000, result: "accepted" } }),
      K("zai", "Z.ai", "zai", { saved: true, last4: "z123", source: "saved", status: "refused", checkable: false }),
      K("fireworks", "Fireworks", "fireworks"),
    ],
    others: [
      { id: "groq", name: "Groq" },
      { id: "together", name: "Together" },
    ],
    revealAllowed: true,
    meshSharesLogins: false,
    signIns: { claude: true, openai: false },
  };
}

interface Req {
  path: string;
  method: string;
  body?: unknown;
}
interface Server {
  s: Init;
  t: Transport;
  reqs: Req[];
  /** Per-test overrides; null: fall through to the stand-in's own answer. */
  custom: ((path: string, method: string, body: unknown) => Response | Promise<Response> | null) | null;
}
function makeServer(init: Partial<Init> = {}): Server {
  const s: Init = {
    claude: baseClaude(),
    keys: baseKeys(),
    openai: { signedIn: false, codexAppSignedIn: false, meshSharesLogins: false, apiKeysOnly: false, flow: null },
    anti: { enabled: true, status: { state: "signed-in", version: "1.2.3", plan: "Google AI Pro", checkedAt: NOW - 60_000 }, usage: null, checking: false },
    usage: undefined,
    fireworks: undefined,
    loginPoll: [],
    ...init,
  };
  const out: Server = { s, t: null as unknown as Transport, reqs: [], custom: null };
  const json = (b: unknown, status = 200) => Response.json(b as object, { status });
  const t: Transport = async (path, req) => {
    const method = req?.method ?? "GET";
    const body = req?.body ? (JSON.parse(String(req.body)) as Record<string, unknown>) : undefined;
    out.reqs.push({ path, method, ...(body !== undefined ? { body } : {}) });
    if (out.custom) {
      const answer = await out.custom(path, method, body);
      if (answer) return answer;
    }
    const u = new URL(path, "http://localhost");
    const p = u.pathname;
    const parts = p.split("/").filter(Boolean);
    // Claude accounts & pool
    if (p === "/api/claude/accounts" && method === "GET") return json(s.claude);
    if (p === "/api/claude/accounts/order" && method === "PUT") {
      const order = body?.order as string[];
      const map = new Map(s.claude.logins.map((l) => [l.id, l]));
      s.claude = { ...s.claude, logins: order.map((id) => map.get(id)).filter((l): l is ClaudeLoginRow => !!l) };
      return json(s.claude);
    }
    if (parts[0] === "api" && parts[1] === "claude" && parts[2] === "accounts" && parts[3] && method === "PATCH") {
      const id = decodeURIComponent(parts[3]!);
      s.claude = { ...s.claude, logins: s.claude.logins.map((l) => (l.id === id ? { ...l, ...(body?.enabled !== undefined ? { enabled: body.enabled as boolean } : {}), ...(body?.label !== undefined ? { label: (body.label as string | null) ?? undefined } : {}) } : l)) };
      return json(s.claude);
    }
    if (parts[0] === "api" && parts[1] === "claude" && parts[2] === "accounts" && parts[3] === "flow") {
      if (method === "POST") {
        const next: ClaudeLoginFlowState = { state: "waiting", url: "https://console.anthropic.com/oauth?code=xyz" };
        s.claude = { ...s.claude, flow: next };
        return json(next);
      }
      if (method === "DELETE") {
        s.claude = { ...s.claude, flow: null };
        return json(s.claude);
      }
    }
    if (p === "/api/claude/accounts/flow/code" && method === "POST") {
      const done: ClaudeLoginFlowState = { state: "done", login: lrow("l-3", { label: "Added" }), sharedAccount: false };
      s.claude = { ...s.claude, flow: done };
      return json(done);
    }
    if (parts[0] === "api" && parts[1] === "claude" && parts[2] === "accounts" && parts[3] && parts[4] === "clear" && method === "POST") {
      const id = decodeURIComponent(parts[3]!);
      s.claude = { ...s.claude, logins: s.claude.logins.map((l) => (l.id === id ? { ...l, standing: { state: "ready" } } : l)) };
      return json(s.claude);
    }
    if (parts[0] === "api" && parts[1] === "claude" && parts[2] === "accounts" && parts[3] && parts[4] === "take-back" && method === "POST") return json({ ok: true });
    if (parts[0] === "api" && parts[1] === "claude" && parts[2] === "accounts" && parts[3] && parts.length === 4 && method === "DELETE") {
      const id = decodeURIComponent(parts[3]!);
      s.claude = { ...s.claude, logins: s.claude.logins.filter((l) => l.id !== id) };
      return json(s.claude);
    }
    if (p === "/api/claude/pool/keeper" && method === "PUT") {
      const id = String(body?.device ?? "");
      const d = s.claude.pool?.devices.find((x) => x.id === id);
      if (s.claude.pool) s.claude = { ...s.claude, pool: { ...s.claude.pool, keeper: { id: id || null, label: d?.label ?? "", up: d?.up ?? true } } };
      return json(s.claude.pool!);
    }
    if (p === "/api/claude/pool/order" && method === "PUT") return json(s.claude.pool!);
    if (parts[0] === "api" && parts[1] === "claude" && parts[2] === "pool" && parts[3] && parts[4] === "return" && method === "POST") return json(s.claude.pool!);
    if (parts[0] === "api" && parts[1] === "claude" && parts[2] === "pool" && parts[3] && parts.length === 4 && method === "PATCH") {
      const id = decodeURIComponent(parts[3]!);
      if (s.claude.pool) s.claude = { ...s.claude, pool: { ...s.claude.pool, logins: s.claude.pool.logins.map((l) => (l.id === id ? { ...l, pin: (body?.pin as string | null) ?? null } : l)) } };
      return json(s.claude.pool!);
    }
    // Keys
    if (p === "/api/settings/accounts/keys" && method === "GET") return json(s.keys);
    if (parts[0] === "api" && parts[1] === "settings" && parts[2] === "accounts" && parts[3] === "keys" && parts[4]) {
      const provider = decodeURIComponent(parts[4]!);
      const row = s.keys.rows.find((r) => r.provider === provider) ?? K(provider, provider, "other");
      if (parts[5] === "test" && method === "POST") {
        const next = { ...row, lastCheck: { at: Date.now(), result: "accepted" as const } };
        s.keys = { ...s.keys, rows: s.keys.rows.map((r) => (r.provider === provider ? next : r)) };
        return json(next);
      }
      if (parts[5] === "reveal" && method === "POST") return json({ key: `sk-${provider}-secret` });
      if (method === "PUT") {
        const key = String(body?.key ?? "");
        const saved: ProviderKeyWrite = { saved: true, row: { ...row, saved: true, last4: key.slice(-4), source: "saved", status: "connected" } };
        s.keys = { ...s.keys, rows: s.keys.rows.map((r) => (r.provider === provider ? saved.row : r)) };
        return json(saved);
      }
      if (method === "DELETE") {
        const removed: ProviderKeyWrite = { saved: false, row: { ...row, saved: false, last4: undefined, source: "none", status: "nokey" } };
        s.keys = { ...s.keys, rows: s.keys.rows.map((r) => (r.provider === provider ? removed.row : r)) };
        return json(removed);
      }
    }
    // OpenAI
    if (p === "/api/settings/accounts/openai" && method === "GET") return json(s.openai);
    if (p === "/api/settings/accounts/openai" && method === "DELETE") {
      s.openai = { ...s.openai, signedIn: false, email: undefined, flow: null };
      return json(s.openai);
    }
    if (p === "/api/settings/accounts/openai/login" && method === "POST") return json({ state: "code", userCode: "ABCD-EFGH", url: "https://auth.openai.com/codex", expiresAt: NOW + 900_000 });
    if (p === "/api/settings/accounts/openai/login" && method === "GET") {
      const next = s.loginPoll.length ? s.loginPoll.shift()! : s.openai.flow;
      return json(next);
    }
    if (p === "/api/settings/accounts/openai/login/answer" && method === "POST") return json({ state: "done", email: "me@example.com" });
    if (p === "/api/settings/accounts/openai/login" && method === "DELETE") {
      s.openai = { ...s.openai, flow: null };
      return json(s.openai);
    }
    // Antigravity, usage, fireworks, claude-status
    if (p === "/api/settings/accounts/antigravity" && method === "GET") return json(s.anti);
    if (p === "/api/settings/accounts/antigravity/check" && method === "POST") return json(s.anti);
    if (p === "/api/insights/usage") return json({ providers: s.usage ? [s.usage] : [] });
    if (p === "/api/settings/models/check/fireworks") {
      return json(
        s.fireworks ?? {
          provider: "fireworks",
          enabled: true,
          checking: false,
          hasKey: true,
          checkedAt: NOW - 60_000,
          models: [{ ref: "fireworks/fw1", name: "FW1", state: "usable" as const }],
        },
      );
    }
    if (p === "/api/settings/claude-status") return json({ version: "2.0.1", models: 4 });
    return json({ error: `no stand-in route for ${method} ${p}` }, 404);
  };
  out.t = t;
  return out;
}

interface Setup {
  srv: Server;
  form: ReturnType<typeof makeAccountsForm>;
  sc: AccountsScreen;
  live: AccountsLive;
  reloads: () => number;
  ctx: () => AccountsEditorCtx;
}
async function setup(o: { init?: Partial<Init>; open?: AccountPart; timing?: AccountsOverrides["timing"] } = {}): Promise<Setup> {
  stored.clear();
  setupReads = 0;
  const srv = makeServer(o.init);
  const live = createAccountsLive(plainCells);
  const form = makeAccountsForm(srv.t, plainCells, live);
  let reloads = 0;
  let ctx!: AccountsEditorCtx;
  const sc = createAccountsScreen([form], srv.t, plainCells, live, {
    slices: TEST_SLICES,
    timing: { pollMs: 8, usageTryMs: 6, usageTries: 3, antiRereadMs: 8, revealMs: 25, copyMs: 10, fireworksPollMs: 8, fireworksIdleMs: 15, ...(o.timing ?? {}) },
    reloadModels: async () => {
      reloads++;
    },
    editor: (_p: EditorProps<any>, c: AccountsEditorCtx) => {
      ctx = c;
      return null!;
    },
  });
  const initial = o.open ?? "claude";
  live.opened.set(new Set([initial]));
  sc.state.setOpen(initial);
  await form.load();
  await tick(3);
  cleanups.push(() => sc.state.reset());
  return { srv, form, sc, live, reloads: () => reloads, ctx: () => ctx };
}
const count = (srv: Server, method: string, path: string) => srv.reqs.filter((r) => r.method === method && r.path === path).length;
const writes = (srv: Server) => srv.reqs.filter((r) => r.method !== "GET");

test("a save with no live form answers the written values: saving accounts.tab openai reads back openai, not the stale claude", async () => {
  stored.clear();
  const json = (b: unknown) => Response.json(b as object);
  const minimal: Transport = async (path, req) => {
    const p = new URL(path, "http://localhost").pathname;
    if (req?.method && req.method !== "GET") return json({ error: `unexpected write ${req.method} ${p}` });
    if (p === "/api/settings/accounts/keys") return json({ rows: [], others: [], revealAllowed: true, meshSharesLogins: false, signIns: { claude: false, openai: false } });
    if (p === "/api/claude/accounts") return json({ device: { id: "self", label: "Workstation" }, logins: [], elsewhere: [], flow: null });
    if (p === "/api/settings/accounts/antigravity") return json({ enabled: false, status: null, usage: null, checking: false });
    if (p === "/api/settings/accounts/openai") return json({ signedIn: false, codexAppSignedIn: false, meshSharesLogins: false, apiKeysOnly: false, flow: null });
    return json({ error: `no stand-in route for ${p}` });
  };
  const fresh = await ACCOUNTS_FORM.read(minimal);
  assert.equal(fresh.values["accounts.tab"], "claude", "nothing stored yet: the read is Claude");
  const out = await ACCOUNTS_FORM.write(minimal, { ...fresh.values, "accounts.tab": "openai" }, fresh);
  assert.equal(out.ok, true, "the tab pick saves");
  if (!out.ok) return;
  const answer = await out.read;
  assert.equal(answer.values["accounts.tab"], "openai", "the save's answer is the written value");
  assert.equal(stored.get("sova.settings.accountsTab"), "openai", "the browser store holds it");
});

test("a save with no live form answers a landed accounts.pool-keeper", async () => {
  stored.clear();
  const sent: { method: string; path: string; body: unknown }[] = [];
  const json = (b: unknown) => Response.json(b as object);
  const minimal: Transport = async (path, req) => {
    const p = new URL(path, "http://localhost").pathname;
    const method = req?.method ?? "GET";
    if (method !== "GET") sent.push({ method, path: p, body: req?.body ? JSON.parse(String(req.body)) : undefined });
    if (p === "/api/claude/pool/keeper" && method === "PUT") return json({ ok: true });
    if (p === "/api/settings/accounts/keys") return json({ rows: [], others: [], revealAllowed: true, meshSharesLogins: false, signIns: { claude: false, openai: false } });
    if (p === "/api/claude/accounts") return json({ device: { id: "self", label: "Workstation" }, logins: [], elsewhere: [], flow: null });
    if (p === "/api/settings/accounts/antigravity") return json({ enabled: false, status: null, usage: null, checking: false });
    if (p === "/api/settings/accounts/openai") return json({ signedIn: false, codexAppSignedIn: false, meshSharesLogins: false, apiKeysOnly: false, flow: null });
    return json({});
  };
  const fresh = await ACCOUNTS_FORM.read(minimal);
  assert.equal(fresh.values["accounts.pool-keeper"], null, "nothing chosen yet: the read is none");
  const out = await ACCOUNTS_FORM.write(minimal, { ...fresh.values, "accounts.pool-keeper": "d-laptop" }, fresh);
  assert.equal(out.ok, true, "the keeper saves");
  if (!out.ok) return;
  const answer = await out.read;
  assert.equal(answer.values["accounts.pool-keeper"], "d-laptop", "the save's answer has the landed keeper");
  assert.deepEqual(sent, [{ method: "PUT", path: "/api/claude/pool/keeper", body: { device: "d-laptop" } }], "the one keeper write is sent");
});

test("B2: a typed key is discarded on a part switch (no key PUT, box empty on return), a failed key's form error clears, and the tab saves alone", async () => {
  const { srv, form, sc } = await setup({ open: "claude" });
  const keyPart = form.part("accounts.api-keys", {
    key: "anthropic",
    label: "Paste the Anthropic key",
    kind: "text",
    secret: true,
    read: (whole: Record<string, unknown> | undefined) => String((whole ?? {}).anthropic ?? ""),
    toValue: (whole: Record<string, unknown> | undefined, v: string) => ({ ...(whole ?? {}), anthropic: v }),
  });
  srv.reqs.length = 0;
  keyPart.input("sk-ant-unsaved-key");
  sc.state.setOpen("deepseek");
  await waitFor(() => stored.get("sova.settings.accountsTab") === "deepseek");
  assert.equal(writes(srv).length, 0, "the part switch sends no key PUT (nor any write)");
  assert.equal(keyPart.text(), "", "the typed key draft is discarded");
  assert.equal(form.field("accounts.tab").value(), "deepseek", "the tab saved alone");
  sc.state.setOpen("claude");
  await tick(5);
  assert.equal(keyPart.text(), "", "the box is empty when you return");
  // A failed Save Key leaves its error and form failure; a part switch clears both and never retries the PUT.
  srv.custom = (path, method) => (method === "PUT" && path.endsWith("/keys/anthropic") ? Response.json({ error: "The server isn't reachable." }, { status: 500 }) : null);
  keyPart.input("sk-ant-bad-key");
  const failed = await form.save();
  assert.equal(failed.status, "failed");
  assert.equal(form.error()?.message, "The server isn't reachable.");
  assert.equal(sc.state.ui.keyError[0]()["anthropic"], "The server isn't reachable.");
  srv.reqs.length = 0;
  sc.state.setOpen("deepseek");
  await tick(10);
  assert.equal(form.error(), null, "the form's failed-save error clears on the switch");
  assert.deepEqual(sc.state.ui.keyError[0](), {}, "the key row's error clears on the switch");
  assert.equal(writes(srv).length, 0, "the switch does not retry the failed PUT");
  assert.equal(keyPart.text(), "", "the failed draft is discarded on the switch");
});

test("B2: a write carrying accounts.tab and a typed key saves the tab alone and never sends the key", async () => {
  stored.clear();
  const sent: { method: string; path: string; body: unknown }[] = [];
  const json = (b: unknown) => Response.json(b as object);
  const minimal: Transport = async (path, req) => {
    const p = new URL(path, "http://localhost").pathname;
    const method = req?.method ?? "GET";
    if (method !== "GET") sent.push({ method, path: p, body: req?.body ? JSON.parse(String(req.body)) : undefined });
    if (p === "/api/settings/accounts/keys") return json({ rows: [], others: [], revealAllowed: true, meshSharesLogins: false, signIns: { claude: false, openai: false } });
    if (p === "/api/claude/accounts") return json({ device: { id: "self", label: "Workstation" }, logins: [], elsewhere: [], flow: null });
    if (p === "/api/settings/accounts/antigravity") return json({ enabled: false, status: null, usage: null, checking: false });
    if (p === "/api/settings/accounts/openai") return json({ signedIn: false, codexAppSignedIn: false, meshSharesLogins: false, apiKeysOnly: false, flow: null });
    return json({});
  };
  const fresh = await ACCOUNTS_FORM.read(minimal);
  const out = await ACCOUNTS_FORM.write(minimal, { ...fresh.values, "accounts.tab": "openai", "accounts.api-keys": { anthropic: "sk-half-key" } }, fresh);
  assert.equal(out.ok, true);
  if (!out.ok) return;
  const answer = await out.read;
  assert.equal(answer.values["accounts.tab"], "openai", "the tab is written");
  assert.deepEqual(answer.values["accounts.api-keys"], {}, "the typed key is never read back or sent");
  assert.deepEqual(sent, [], "the tab saves alone: no key PUT is sent");
});

test("a login's row: folded, its name, chips, facts and Use switch; its buttons once it is open; two accounts' Login 1 are spoken apart", async () => {
  const claude = baseClaude();
  claude.pool = basePool();
  const { form, live, sc, ctx } = await setup({ open: "claude", init: { claude } });
  const props = editorProps(form);
  sc.editors.accounts!(props);
  const rows = rowsGraph.makeClaudeRows(ctx(), props) as unknown as { LoginRow: unknown };
  const l = { ...live.claude.get()!.pool!.logins[0]!, label: undefined } as unknown as ClaudeLoginRow;
  const draw = () => renderToString((() => createComponent(rows.LoginRow as never, { l, groupLogins: [l], pooled: true, index: 0, count: 1 } as never)) as never).replace(/ data-hk="[^"]*"/g, "");
  const toggle = (html: string) => /<button[^>]*class="form-row-label open-row-toggle"[^>]*>([^<]*)</.exec(html)!;
  const folded = draw();
  assert.equal(toggle(folded)[1], "Login 1", "the row shows the login's name");
  assert.match(toggle(folded)[0], /aria-label="Login 1 of a@example\.com"/, "its button is spoken with the account");
  assert.match(folded, /data-item="accounts\.claude-logins#standing"/);
  assert.match(folded, /role="switch"/, "Use is there without opening the row");
  assert.doesNotMatch(folded, /data-local="Rename Login"|accounts\.remove-login/, "folded, no buttons");
  sc.state.ui.openLogins[1](new Set([l.id]));
  assert.match(draw(), /data-local="Rename Login"[\s\S]*accounts\.remove-login/, "open, Rename and Remove");
});

test("PinSelect is a kit choice row over accounts.pool-logins: same options and words as today, one write per pick", async () => {
  const claude = baseClaude();
  claude.pool = basePool();
  const { srv, form, live, sc, ctx } = await setup({ open: "claude", init: { claude } });
  const props = editorProps(form);
  sc.editors.accounts!(props);
  const rows = rowsGraph.makeClaudeRows(ctx(), props);
  const poolLogin = live.claude.get()!.pool!.logins[0]! as unknown as ClaudeLoginRow;
  const html = renderToString((() => createComponent(rows.PinSelect as never, { l: poolLogin, name: "Free One" } as never)) as never).replace(/ data-hk="[^"]*"/g, "");
  assert.match(html, /<span data-item="accounts\.pool-logins" aria-labelledby="pool-pin-title-p-free">/);
  assert.match(html, /Always give to/);
  assert.match(html, /<div class="field form-row row-select"/);
  assert.match(html, /<label class="field-label" for="[^"]+">Always give Free One of a@example\.com to<\/label>/);
  const options = [...html.matchAll(/<option\b[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]);
  assert.deepEqual(options, ["No pin", "Pin to This device", "Pin to Laptop"], "the same options and words as today's select");
  const binding = rowsGraph.pinPart(props, live, poolLogin, "Free One");
  assert.deepEqual(binding.decl.choices, [null, "self", "d-laptop"], "the part holds no pin and the pool's devices");
  srv.reqs.length = 0;
  binding.pick("d-laptop");
  await waitFor(() => count(srv, "PATCH", "/api/claude/pool/p-free") === 1);
  await tick(5);
  assert.equal(writes(srv).length, 1, "one write per pick");
  assert.deepEqual(writes(srv)[0]!.body, { pin: "d-laptop" });
  assert.equal(count(srv, "GET", "/api/claude/accounts"), 1, "old act read the accounts again after the pool change");
  srv.reqs.length = 0;
  binding.pick(null);
  await waitFor(() => count(srv, "PATCH", "/api/claude/pool/p-free") === 1);
  await tick(5);
  assert.equal(writes(srv).length, 1, "one write per pick");
  assert.deepEqual(writes(srv)[0]!.body, { pin: null });
});

test("Kit 123: the order list parts move accounts and logins and save the moved order as today", async () => {
  const claude = baseClaude();
  const { srv, form, live } = await setup({ open: "claude", init: { claude } });
  const props = editorProps(form);
  // Account order: l-1 and l-2 are two accounts; moving account 1 down puts l-2 before l-1.
  srv.reqs.length = 0;
  const accounts = rowsGraph.accountOrderPart(props, live, "accounts.claude-order");
  assert.equal((accounts.value() as string[]).length, 2, "the two local accounts");
  const initialAccounts = [...(accounts.value() as string[])];
  assert.deepEqual(reorderGraph.reorderBy(accounts, 0, 1), [initialAccounts[1], initialAccounts[0]]);
  await waitFor(() => count(srv, "PUT", "/api/claude/accounts/order") === 1);
  await tick(5);
  assert.equal(writes(srv).length, 1, "one write per move");
  assert.deepEqual(writes(srv)[0]!.body, { order: ["l-2", "l-1", "default"] }, "the same PUT body as today");
  // Login order within one account: two logins of the same account swap.
  const same = baseClaude();
  same.logins = [
    same.logins[0]!,
    { ...same.logins[1]!, identity: ident("work@example.com", { accountUuid: "u-same" }) },
    { ...same.logins[2]!, identity: ident("work@example.com", { accountUuid: "u-same" }) },
  ];
  const one = await setup({ open: "claude", init: { claude: same } });
  const sameProps = editorProps(one.form);
  one.srv.reqs.length = 0;
  const logins = rowsGraph.loginOrderPart(sameProps, one.live, "accounts.claude-order", "u-same");
  assert.deepEqual(logins.value(), ["l-1", "l-2"], "the account's logins in order");
  assert.deepEqual(reorderGraph.reorderBy(logins, 1, -1), ["l-2", "l-1"]);
  await waitFor(() => count(one.srv, "PUT", "/api/claude/accounts/order") === 1);
  await tick(5);
  assert.equal(writes(one.srv).length, 1, "one write per move");
  assert.deepEqual(writes(one.srv)[0]!.body, { order: ["l-2", "l-1", "default"] }, "the same PUT body as today");
  // Pool order: two pool logins of one account swap in the pool's order.
  const pooled = baseClaude();
  pooled.pool = basePool();
  const two = await setup({ open: "claude", init: { claude: pooled } });
  const poolProps = editorProps(two.form);
  two.srv.reqs.length = 0;
  const pool = rowsGraph.loginOrderPart(poolProps, two.live, "accounts.pool-order", "u-a");
  assert.deepEqual(pool.value(), ["p-free", "p-2"], "the pool's logins in order");
  assert.deepEqual(reorderGraph.reorderBy(pool, 1, -1), ["p-2", "p-free"]);
  await waitFor(() => count(two.srv, "PUT", "/api/claude/pool/order") === 1);
  await tick(5);
  assert.equal(writes(two.srv).length, 1, "one write per move");
  assert.deepEqual(writes(two.srv)[0]!.body, { order: ["p-2", "p-free"] }, "the same pool order body as today");
});

test("opening Claude reads keys, the Claude accounts, Antigravity and the CLI once; OpenAI adds its account and usage; Antigravity reads again; another part reads nothing new", async () => {
  const { srv, sc, live } = await setup({
    open: "claude",
    init: { usage: { id: "openai", state: "ok", windows: [], plan: "plus", auth: { kind: "oauth", source: "pi" } } },
  });
  assert.equal(count(srv, "GET", "/api/settings/accounts/keys"), 1, "keys once");
  assert.equal(count(srv, "GET", "/api/claude/accounts"), 1, "Claude accounts once");
  assert.equal(count(srv, "GET", "/api/settings/accounts/antigravity"), 1, "Antigravity's switch read once");
  assert.equal(count(srv, "GET", "/api/settings/claude-status"), 1, "the CLI line read once");
  assert.equal(count(srv, "GET", "/api/settings/accounts/openai"), 0, "OpenAI not read yet");
  assert.equal(count(srv, "GET", "/api/insights/usage"), 0, "usage not read yet");
  const before = srv.reqs.length;
  sc.state.setOpen("openai");
  await waitFor(() => live.openai.get() !== null && sc.state.ui.usage[0]() !== undefined);
  assert.equal(count(srv, "GET", "/api/settings/accounts/openai"), 1);
  assert.equal(count(srv, "GET", "/api/insights/usage"), 1);
  assert.equal(count(srv, "GET", "/api/settings/accounts/keys"), 1, "keys not read again");
  assert.equal(count(srv, "GET", "/api/claude/accounts"), 1, "Claude accounts not read again");
  assert.equal(count(srv, "GET", "/api/settings/accounts/antigravity"), 1, "Antigravity not read again yet");
  sc.state.setOpen("antigravity");
  await waitFor(() => count(srv, "GET", "/api/settings/accounts/antigravity") === 2);
  await tick(10);
  const afterAnti = srv.reqs.length;
  sc.state.setOpen("deepseek");
  await tick(10);
  assert.equal(srv.reqs.length, afterAnti, `opening a key part sends nothing: ${JSON.stringify(srv.reqs.slice(afterAnti))}`);
  assert.ok(afterAnti > before);
});

test("choosing a part writes accounts.tab in this browser through the kit field with no Provider row and no request; switching parts clears the key row's temporary state while a sign-in survives folding", async () => {
  const { srv, form, sc } = await setup({ open: "claude" });
  sc.state.setOpen("openai");
  await waitFor(() => count(srv, "GET", "/api/settings/accounts/openai") === 1);
  assert.equal(stored.get("sova.settings.accountsTab"), "openai");
  assert.equal(form.field("accounts.tab").value(), "openai");
  const afterOpenai = srv.reqs.length;
  sc.state.setOpen("claude");
  await waitFor(() => stored.get("sova.settings.accountsTab") === "claude");
  await tick(5);
  assert.equal(srv.reqs.length, afterOpenai, "a tab pick saves to localStorage only");
  sc.state.setOpen("openai");
  await tick(5);
  sc.state.ui.keyShown[1]({ anthropic: "sk-shown" });
  sc.state.ui.keyReplacing[1]({ anthropic: true });
  sc.state.ui.keyRefused[1]({ anthropic: "Refused." });
  sc.state.ui.claudeFlow[1]({ state: "waiting", url: "https://example" });
  sc.state.setOpen("claude");
  assert.deepEqual(sc.state.ui.keyShown[0](), {}, "a shown key hides when its part closes (ACC-006)");
  assert.deepEqual(sc.state.ui.keyReplacing[0](), {});
  assert.deepEqual(sc.state.ui.keyRefused[0](), {});
  assert.deepEqual(sc.state.ui.claudeFlow[0](), { state: "waiting", url: "https://example" }, "a sign-in stays alive across parts (Kit 68)");
  sc.state.setOpen(null);
  assert.deepEqual(sc.state.ui.claudeFlow[0](), { state: "waiting", url: "https://example" }, "folding a part drops no sign-in");
});

// D4 + D3: accounts.tab is stored only when the person picks a tab; a link asks without storing and the Antigravity-off
// snap opens Claude without storing. The first open uses the stored or asked tab without rewriting the store; a click
// while the screen is still reading still remembers the part.
test("D4/D3: a link-asked part and a non-remembering open never write accounts.tab; a user's open still stores it", async () => {
  stored.clear();
  stored.set("sova.settings.accountsTab", "deepseek");
  const timing = { pollMs: 8, usageTryMs: 6, usageTries: 2, antiRereadMs: 8, revealMs: 25, copyMs: 10, fireworksPollMs: 8, fireworksIdleMs: 15 };
  const srv = makeServer();
  const live = createAccountsLive(plainCells);
  const form = makeAccountsForm(srv.t, plainCells, live);
  const sc = createAccountsScreen([form], srv.t, plainCells, live, { slices: TEST_SLICES, timing, reloadModels: async () => undefined });
  try {
    live.opened.set(new Set(["deepseek"]));
    sc.state.setOpen("deepseek", false);
    await form.load();
    assert.equal(stored.get("sova.settings.accountsTab"), "deepseek");
    assert.equal(form.field("accounts.tab").value(), "deepseek");
    // A link while Accounts is open opens its part and leaves the stored preference alone.
    sc.state.request("antigravity");
    await tick(10);
    assert.equal(sc.state.openPart(), "antigravity", "the link's part opened");
    assert.equal(sc.state.scrollTo(), "antigravity", "and asked to scroll there");
    assert.equal(stored.get("sova.settings.accountsTab"), "deepseek", "a link while open does not overwrite the stored accounts.tab");
    // The Antigravity-off snap opens Claude without storing.
    sc.state.setOpen("claude", false);
    await tick(10);
    assert.equal(stored.get("sova.settings.accountsTab"), "deepseek", "the Antigravity-off snap does not rewrite the stored accounts.tab");
    // A user opening a part through the fold still remembers it.
    sc.state.setOpen("openai");
    await waitFor(() => stored.get("sova.settings.accountsTab") === "openai");
    assert.equal(form.field("accounts.tab").value(), "openai");
  } finally {
    sc.state.reset();
  }
  // A stored Antigravity with its switch off: the first open and the Claude snap leave stored antigravity in place.
  stored.set("sova.settings.accountsTab", "antigravity");
  const off = makeServer({ anti: { enabled: false, status: null, usage: null, checking: false } });
  const live2 = createAccountsLive(plainCells);
  const form2 = makeAccountsForm(off.t, plainCells, live2);
  const sc2 = createAccountsScreen([form2], off.t, plainCells, live2, { slices: TEST_SLICES, timing, reloadModels: async () => undefined });
  try {
    live2.opened.set(new Set(["antigravity"]));
    sc2.state.setOpen("antigravity", false);
    await form2.load();
    assert.equal(stored.get("sova.settings.accountsTab"), "antigravity", "the first open does not rewrite the stored antigravity");
    sc2.state.setOpen("claude", false);
    await tick(10);
    assert.equal(sc2.state.openPart(), "claude");
    assert.equal(stored.get("sova.settings.accountsTab"), "antigravity", "the switch-off snap leaves the stored antigravity in place");
    assert.equal(form2.field("accounts.tab").value(), "antigravity", "the form field still reads the stored preference");
  } finally {
    sc2.state.reset();
  }
  // A click made while the screen is still reading still remembers the part (the tabs are usable while loading).
  stored.clear();
  const srv3 = makeServer();
  const live3 = createAccountsLive(plainCells);
  const form3 = makeAccountsForm(srv3.t, plainCells, live3);
  const sc3 = createAccountsScreen([form3], srv3.t, plainCells, live3, { slices: TEST_SLICES, timing, reloadModels: async () => undefined });
  sc3.state.setOpen("openai");
  assert.equal(stored.get("sova.settings.accountsTab"), "openai", "an open before the read landed still remembers the part");
  sc3.state.reset();
});

// R1: opening a provider fold while the screen is still reading must not repeat the initial reads (the tabs are
// usable while loading and keep keys / Claude / Antigravity at one read each). Reads are coalesced per endpoint.
test("R1: opening a part while the screen is still reading coalesces per endpoint: a key part adds no reads, and OpenAI adds only its own", async () => {
  const timing = { pollMs: 8, usageTryMs: 6, usageTries: 2, antiRereadMs: 8, revealMs: 25, copyMs: 10, fireworksPollMs: 8, fireworksIdleMs: 15 };
  const gated = (srv: Server) => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const held = new Set(["/api/settings/accounts/keys", "/api/claude/accounts", "/api/settings/accounts/antigravity"]);
    const t: Transport = async (path, req) => {
      const p = new URL(path, "http://localhost").pathname;
      if ((req?.method ?? "GET") === "GET" && held.has(p)) await gate;
      return srv.t(path, req);
    };
    return { t, release };
  };
  // A key part opened while keys / Claude / Antigravity are in flight joins the same reads: each endpoint once.
  stored.clear();
  {
    const srv = makeServer();
    const { t, release } = gated(srv);
    const live = createAccountsLive(plainCells);
    const form = makeAccountsForm(t, plainCells, live);
    const sc = createAccountsScreen([form], t, plainCells, live, { slices: TEST_SLICES, timing, reloadModels: async () => undefined });
    try {
      live.opened.set(new Set(["claude"]));
      sc.state.setOpen("claude", false);
      const first = form.load();
      await tick();
      sc.state.setOpen("deepseek");
      await tick();
      release();
      await first;
      await waitFor(() => form.loaded() && live.keys.get() !== null && live.claude.get() !== null && live.anti.get() !== null);
      await tick(20);
      assert.equal(count(srv, "GET", "/api/settings/accounts/keys"), 1, "opening DeepSeek while reading sends no second keys read");
      assert.equal(count(srv, "GET", "/api/claude/accounts"), 1, "opening DeepSeek while reading sends no second Claude accounts read");
      assert.equal(count(srv, "GET", "/api/settings/accounts/antigravity"), 1, "opening DeepSeek while reading sends no second Antigravity read");
      assert.equal(count(srv, "GET", "/api/settings/accounts/openai"), 0, "a key part starts no OpenAI read");
    } finally {
      sc.state.reset();
    }
  }
  // Opening OpenAI while keys / Claude / Antigravity are in flight adds only the OpenAI read, once.
  stored.clear();
  {
    const srv = makeServer();
    const { t, release } = gated(srv);
    const live = createAccountsLive(plainCells);
    const form = makeAccountsForm(t, plainCells, live);
    const sc = createAccountsScreen([form], t, plainCells, live, { slices: TEST_SLICES, timing, reloadModels: async () => undefined });
    try {
      live.opened.set(new Set(["claude"]));
      sc.state.setOpen("claude", false);
      const first = form.load();
      await tick();
      sc.state.setOpen("openai");
      await tick();
      release();
      await first;
      await waitFor(() => form.loaded() && live.keys.get() !== null && live.claude.get() !== null && live.anti.get() !== null && live.openai.get() !== null);
      await waitFor(() => count(srv, "GET", "/api/insights/usage") >= 1);
      await tick(20);
      assert.equal(count(srv, "GET", "/api/settings/accounts/keys"), 1, "opening OpenAI while reading sends one keys read");
      assert.equal(count(srv, "GET", "/api/claude/accounts"), 1, "one Claude accounts read");
      assert.equal(count(srv, "GET", "/api/settings/accounts/antigravity"), 1, "one Antigravity read");
      assert.equal(count(srv, "GET", "/api/settings/accounts/openai"), 1, "one OpenAI read");
      assert.equal(count(srv, "GET", "/api/insights/usage"), 1, "one usage read");
    } finally {
      sc.state.reset();
    }
  }
});

test("per-item reset on part switch: open confirms, action errors and the rename box close when switching away and back; sign-ins stay; reset clears them too", async () => {
  const { srv, sc } = await setup({ open: "claude" });
  const never = () => new Promise<never>(() => {});
  void sc.state.bindings.login("l-1", false).remove.press(never);
  assert.notEqual(sc.state.bindings.login("l-1", false).remove.asking(), null, "the Remove Login confirm is open");
  void sc.state.bindings.key("anthropic").remove.press(never);
  assert.notEqual(sc.state.bindings.key("anthropic").remove.asking(), null, "the Remove Key confirm is open");
  sc.state.ui.renaming[1]("l-1");
  sc.state.ui.actionError[1]("That didn't work.");
  sc.state.ui.antiError[1]("Couldn't check.");
  sc.state.ui.keyError[1]({ anthropic: "The key was refused." });
  sc.state.ui.claudeFlow[1]({ state: "waiting", url: "https://example" });
  sc.state.setOpen("openai");
  await waitFor(() => count(srv, "GET", "/api/settings/accounts/openai") === 1);
  sc.state.setOpen("claude");
  assert.equal(sc.state.bindings.login("l-1", false).remove.asking(), null, "the Remove Login confirm closed across the switch");
  assert.equal(sc.state.bindings.key("anthropic").remove.asking(), null, "the Remove Key confirm closed across the switch");
  assert.equal(sc.state.ui.renaming[0](), null, "the rename box closed across the switch");
  assert.equal(sc.state.ui.actionError[0](), null, "the action error cleared across the switch");
  assert.equal(sc.state.ui.antiError[0](), null, "the Antigravity error cleared across the switch");
  assert.deepEqual(sc.state.ui.keyError[0](), {}, "the key row's error cleared across the switch");
  assert.deepEqual(sc.state.ui.claudeFlow[0](), { state: "waiting", url: "https://example" }, "a sign-in stays alive across parts (Kit 68)");
  void sc.state.bindings.login("l-1", false).remove.press(never);
  sc.state.ui.renaming[1]("l-1");
  sc.state.reset();
  assert.equal(sc.state.bindings.login("l-1", false).remove.asking(), null, "leaving the screen closes its confirm");
  assert.equal(sc.state.ui.renaming[0](), null, "leaving the screen closes the rename box");
});

test("a Claude login's Use switch is one PATCH with {enabled} and no read back; Up/Down is one PUT order with default last; a refused toggle says why and reads the accounts again", async () => {
  const { srv, form, live, sc } = await setup({ open: "claude" });
  const logins = live.claude.get()!.logins;
  form.field("accounts.claude-logins").pick(logins.map((l) => (l.id === "l-1" ? { ...l, enabled: false } : l)));
  const out0 = await form.save();
  assert.deepEqual(writes(srv).map((r) => `${r.method} ${r.path} ${JSON.stringify(r.body)}`), ['PATCH /api/claude/accounts/l-1 {"enabled":false}']);
  assert.equal(live.claude.get()!.logins.find((l) => l.id === "l-1")!.enabled, false, `the answer updated the list (${out0.status}, ${JSON.stringify(srv.reqs.at(-1))}, ${form.error()?.message})`);
  srv.reqs.length = 0;
  form.field("accounts.claude-order").pick({ order: ["l-2", "l-1", "default"] });
  await form.save();
  assert.deepEqual(writes(srv).map((r) => `${r.method} ${r.path} ${JSON.stringify(r.body)}`), ['PUT /api/claude/accounts/order {"order":["l-2","l-1","default"]}']);
  srv.reqs.length = 0;
  srv.custom = (path, method) => (method === "PATCH" ? Response.json({ error: "The Claude accounts file is busy." }, { status: 500 }) : null);
  const beforeRead = count(srv, "GET", "/api/claude/accounts");
  form.field("accounts.claude-logins").pick((form.field("accounts.claude-logins").value() as ClaudeLoginRow[]).map((l) => (l.id === "l-1" ? { ...l, enabled: true } : l)));
  const out = await form.save();
  assert.equal(out.status, "failed");
  assert.equal(form.error()?.message, "The Claude accounts file is busy.", "the reason is the server's sentence");
  assert.equal(count(srv, "GET", "/api/claude/accounts"), beforeRead + 1, "old `run` read the accounts again after a failure");
  assert.equal(sc.state.ui.actionError[0](), null);
});

test("a failed Clear says why under the lists, survives a re-read, and closing the visit clears it (ACC-013, Kit 92)", async () => {
  const claude = baseClaude();
  claude.logins = claude.logins.map((l) => (l.id === "l-2" ? { ...l, standing: { state: "limited", until: NOW + 3_600_000, window: "five_hour" } } : l));
  const { srv, form, sc } = await setup({ open: "claude", init: { claude } });
  srv.custom = (path, method) => (method === "POST" && path.endsWith("/clear") ? Response.json({ error: "The accounts file is busy." }, { status: 500 }) : null);
  const ask = async () => true as const;
  await sc.state.bindings.login("l-2", false).clear.press(ask);
  assert.equal(sc.state.ui.actionError[0](), "The accounts file is busy.", "the red line under the lists");
  const reads = count(srv, "GET", "/api/claude/accounts");
  assert.ok(reads >= 1, "the lists were read again");
  await form.load();
  assert.equal(sc.state.ui.actionError[0](), "The accounts file is busy.", "the reason survives a re-read");
  await sc.state.closeVisit();
  assert.equal(sc.state.ui.actionError[0](), null, "the visit's end clears it");
});

test("one question, and Cancel sends nothing: Remove Login (local and pooled), Remove Key and Sign Out of OpenAI ask in today's words; yes sends the one write", async () => {
  const claude = baseClaude();
  claude.logins[1] = { ...claude.logins[1]!, label: "Work" };
  claude.pool = basePool();
  claude.usedBy = { "l-1": ["Project Acme"], "p-2": ["Project Acme"] };
  const { srv, sc } = await setup({ open: "claude", init: { claude } });
  const asks: string[] = [];
  const no = async (q: unknown) => {
    asks.push(typeof q === "string" ? q : (q as string[]).join(" "));
    return false;
  };
  const local = sc.state.bindings.login("l-1", false).remove;
  assert.deepEqual(await local.press(no), { status: "skipped", why: "clean" });
  assert.match(asks.at(-1)!, /Used by Project Acme: they go back to No preference\. Sova signs Work out of Claude Code and deletes its directory\./);
  assert.equal(writes(srv).length, 0, "Cancel sends nothing");
  const pooled = sc.state.bindings.login("p-2", true).remove;
  await pooled.press(no);
  assert.match(asks.at(-1)!, /leaves the pool on every device: the device that has it stops its Claude processes on it and deletes its copy\. Transcripts stay\./);
  assert.equal(writes(srv).length, 0);
  const keyRemove = sc.state.bindings.key("deepseek").remove;
  await keyRemove.press(no);
  assert.match(asks.at(-1)!, /^Remove the DeepSeek key from this computer\? DeepSeek's models leave the model menu until a key is saved again\.$/);
  assert.equal(writes(srv).length, 0);
  const out = sc.state.bindings.openaiSignOut;
  await out.press(no);
  assert.match(asks.at(-1)!, /^Sova signs OpenAI out on this device\. Chats on ChatGPT models stop until you sign in again\./);
  assert.equal(writes(srv).length, 0);
  // The yes answers send today's one write each.
  let asked = 0;
  await local.press(async () => (asked++, true));
  assert.equal(asked, 1);
  assert.deepEqual(writes(srv).map((r) => `${r.method} ${r.path}`), ["DELETE /api/claude/accounts/l-1"]);
  srv.reqs.length = 0;
  await keyRemove.press(async () => true);
  assert.deepEqual(writes(srv).map((r) => `${r.method} ${r.path}`), ["DELETE /api/settings/accounts/keys/deepseek"]);
});

test("pool actions: keeper and order PUT then read the accounts again, a pin PATCHes then reads, a Return POSTs then reads (old `act`)", async () => {
  const claude = baseClaude();
  claude.pool = basePool();
  const { srv, form, live, sc } = await setup({ open: "claude", init: { claude } });
  const pool = () => live.claude.get()!.pool!;
  form.field("accounts.pool-keeper").pick("d-laptop");
  const ok0 = await form.save();
  assert.deepEqual(writes(srv).map((r) => `${r.method} ${r.path} ${JSON.stringify(r.body)}`), ['PUT /api/claude/pool/keeper {"device":"d-laptop"}']);
  assert.equal(count(srv, "GET", "/api/claude/accounts"), 2, `old act read the accounts again after the keeper change (${ok0.status}, ${JSON.stringify(srv.reqs.map(r=>r.method+" "+r.path))})`);
  assert.equal(pool().keeper.id, "d-laptop");
  srv.reqs.length = 0;
  form.field("accounts.pool-order").pick(["p-2", "p-free"]);
  await form.save();
  assert.deepEqual(writes(srv).map((r) => `${r.method} ${r.path} ${JSON.stringify(r.body)}`), ['PUT /api/claude/pool/order {"order":["p-2","p-free"]}']);
  assert.equal(count(srv, "GET", "/api/claude/accounts"), 1);
  srv.reqs.length = 0;
  const pin = form.part("accounts.pool-logins", {
    key: "p-2",
    label: "Always give Free One to",
    kind: "text",
    read: (whole: Record<string, { pin?: string | null }> | undefined) => whole?.["p-2"]?.pin ?? "",
    toValue: (whole: Record<string, { pin?: string | null }> | undefined, v: string) => ({ ...(whole ?? {}), "p-2": { ...(whole?.["p-2"] ?? {}), pin: v || null } }),
  });
  pin.input("d-laptop");
  await form.save();
  assert.deepEqual(writes(srv).map((r) => `${r.method} ${r.path} ${JSON.stringify(r.body)}`), ['PATCH /api/claude/pool/p-2 {"pin":"d-laptop"}']);
  assert.equal(count(srv, "GET", "/api/claude/accounts"), 1);
  srv.reqs.length = 0;
  await sc.state.bindings.login("p-2", true).ret.press(async () => true);
  assert.deepEqual(writes(srv).map((r) => `${r.method} ${r.path}`), ["POST /api/claude/pool/p-2/return"]);
  assert.equal(count(srv, "GET", "/api/claude/accounts"), 1);
});

test("add-login and Sign In Again: start POSTs the flow then reads the accounts; Finish Sign-In POSTs the code then reads; a refused code shows its reason; Cancel DELETEs the flow with no read back", async () => {
  const { srv, sc } = await setup({ open: "claude" });
  srv.reqs.length = 0;
  await sc.state.bindings.addLogin.press(async () => true);
  assert.deepEqual(writes(srv).map((r) => `${r.method} ${r.path}`), ["POST /api/claude/accounts/flow"]);
  assert.equal(count(srv, "GET", "/api/claude/accounts"), 1, "startFlow read the accounts again");
  assert.equal(sc.state.ui.claudeFlow[0]()?.state, "waiting");
  srv.reqs.length = 0;
  sc.state.ui.claudeCode[1]("123456");
  // A refused code keeps the step waiting, the server's answer carries its reason under the box.
  srv.custom = (path, method) => (method === "POST" && path.endsWith("/flow/code") ? Response.json({ state: "waiting", url: "https://console.anthropic.com/oauth?code=xyz", error: "That code was already used." }) : null);
  await sc.state.bindings.addLogin.press(async () => true);
  assert.deepEqual(writes(srv).map((r) => `${r.method} ${r.path} ${JSON.stringify(r.body)}`), ['POST /api/claude/accounts/flow/code {"code":"123456"}']);
  assert.equal(count(srv, "GET", "/api/claude/accounts"), 1);
  assert.equal((sc.state.ui.claudeFlow[0]() as { error?: string }).error, "That code was already used.");
  srv.custom = null;
  srv.reqs.length = 0;
  await sc.state.bindings.addLoginCancel.press(async () => true);
  assert.deepEqual(srv.reqs.map((r) => `${r.method} ${r.path}`), ["DELETE /api/claude/accounts/flow"], "cancel sends DELETE only (its answer is the accounts info)");
  assert.equal(sc.state.ui.claudeFlow[0](), null);
  srv.reqs.length = 0;
  await sc.state.bindings.login("l-1", false).signInAgain.press(async () => true);
  assert.deepEqual(writes(srv).map((r) => `${r.method} ${r.path} ${JSON.stringify(r.body)}`), ['POST /api/claude/accounts/flow {"login":"l-1"}']);
  assert.equal(count(srv, "GET", "/api/claude/accounts"), 1);
  assert.equal(sc.state.ui.flowTarget[0](), "l-1");
});

test("OpenAI sign-in: start POSTs /login; the code step polls GET /login; the browser step keeps its reason when refused and finish POSTs the address; done reads the account again and retries usage; Cancel DELETEs and stops polling (ACC-090..096)", async () => {
  const srv = makeServer({
    openai: { signedIn: false, codexAppSignedIn: false, meshSharesLogins: false, apiKeysOnly: false, flow: null },
    usage: { id: "openai", state: "ok", windows: [], plan: "plus", auth: { kind: "oauth", source: "pi" } },
  });
  srv.s.loginPoll = [
    { state: "code", userCode: "ABCD-EFGH", url: "https://auth.openai.com/codex", expiresAt: NOW + 900_000 },
    { state: "browser", url: "https://auth.openai.com/authorize?x=1", expiresAt: NOW + 900_000, refused: "Code sign-in is unavailable." },
  ];
  const live = createAccountsLive(plainCells);
  const form = makeAccountsForm(srv.t, plainCells, live);
  let reloads = 0;
  const sc = createAccountsScreen([form], srv.t, plainCells, live, {
    slices: TEST_SLICES,
    timing: { pollMs: 8, usageTryMs: 6, usageTries: 2, antiRereadMs: 8, revealMs: 25, copyMs: 10, fireworksPollMs: 8, fireworksIdleMs: 15 },
    reloadModels: async () => {
      reloads++;
    },
  });
  live.opened.set(new Set(["openai"]));
  sc.state.setOpen("openai");
  await form.load();
  await tick(3);
  cleanups.push(() => sc.state.reset());
  srv.reqs.length = 0;
  await sc.state.bindings.openaiSignIn.press(async () => true);
  assert.equal(count(srv, "POST", "/api/settings/accounts/openai/login"), 1);
  await waitFor(() => sc.state.ui.openaiFlow[0]()?.state === "browser");
  assert.ok(count(srv, "GET", "/api/settings/accounts/openai/login") >= 2, "polled until the step moved on");
  const browser = sc.state.ui.openaiFlow[0]() as Extract<OpenAiLoginFlow, { state: "browser" }>;
  assert.equal(browser.refused, "Code sign-in is unavailable.", "the optional reason line");
  srv.reqs.length = 0;
  // A refused address keeps the browser step with its reason; no settle yet.
  srv.custom = (path, method) => (method === "POST" && path.endsWith("/login/answer") ? Response.json({ error: "That address isn't a callback." }, { status: 400 }) : null);
  sc.state.ui.openaiAnswer[1]("http://localhost:1455/nope");
  await sc.state.bindings.openaiSignIn.press(async () => true);
  assert.equal(count(srv, "POST", "/api/settings/accounts/openai/login/answer"), 1);
  const still = sc.state.ui.openaiFlow[0]() as Extract<OpenAiLoginFlow, { state: "browser" }>;
  assert.equal(still.state, "browser");
  assert.equal(still.error, "That address isn't a callback.");
  assert.equal(srv.reqs.filter((r) => r.method === "GET" && r.path === "/api/settings/accounts/openai").length, 0, "no settle while refused");
  // A good address lands: done reads the account again, reloads models, reads setup and retries usage until it is ok.
  srv.custom = null;
  srv.s.loginPoll = [];
  srv.s.usage = { id: "openai", state: "ok", windows: [], plan: "plus", auth: { kind: "oauth", source: "pi" } };
  sc.state.ui.openaiAnswer[1]("http://localhost:1455/auth/callback?code=abc");
  await sc.state.bindings.openaiSignIn.press(async () => true);
  assert.equal(sc.state.ui.openaiFlow[0]()?.state, "done");
  await waitFor(() => count(srv, "GET", "/api/settings/accounts/openai") === 1 && count(srv, "GET", "/api/insights/usage") >= 1);
  await tick(20);
  assert.equal(sc.state.ui.usage[0]()?.plan, "plus");
  assert.ok(reloads >= 1, "the model list was read again after done");
  assert.ok(setupReads >= 1, "account setup was read again after done");
  // Cancel stops the poll and sends DELETE /login with no read back.
  srv.reqs.length = 0;
  srv.s.loginPoll = [];
  sc.state.ui.openaiFlow[1]({ state: "code", userCode: "WXYZ", url: "https://auth.openai.com/codex", expiresAt: NOW + 900_000 });
  await sc.state.bindings.openaiCancel.press(async () => true);
  assert.deepEqual(srv.reqs.filter((r) => r.method !== "GET").map((r) => `${r.method} ${r.path}`), ["DELETE /api/settings/accounts/openai/login"]);
  const polls = count(srv, "GET", "/api/settings/accounts/openai/login");
  await tick(30);
  assert.equal(count(srv, "GET", "/api/settings/accounts/openai/login"), polls, "nothing polls after cancel");
});

test("take-back: a press announces, POSTs take-back and reads the accounts again; a second press while it waits does nothing; a refusal stays on its row", async () => {
  const claude = baseClaude();
  const moved = { id: "h-1", email: "m@example.com", plan: "Pro", peer: "peer1", peerLabel: "Desk", at: NOW - 5 * DAY, group: "g" };
  claude.handedOver = [moved];
  const { srv, sc } = await setup({ open: "claude", init: { claude } });
  let release!: (r: Response) => void;
  const held = new Promise<Response>((r) => (release = r));
  srv.custom = (path, method) => (method === "POST" && path.endsWith("/take-back") ? held : null);
  srv.reqs.length = 0;
  const b = sc.state.bindings.takeBack("h-1");
  const first = b.press(async () => true);
  await waitFor(() => count(srv, "POST", "/api/claude/accounts/h-1/take-back") === 1);
  assert.equal(announcement(), "Taking m@example.com back from Desk.");
  unannounce(announcement()!);
  // A second press while it waits is skipped as busy: one request on the wire.
  const second = await b.press(async () => true);
  assert.deepEqual(second, { status: "skipped", why: "busy" });
  assert.equal(count(srv, "POST", "/api/claude/accounts/h-1/take-back"), 1);
  release(Response.json({ ok: true }));
  await first;
  await tick(2);
  assert.equal(announcement(), "m@example.com is back on this computer.");
  unannounce(announcement()!);
  assert.ok(count(srv, "GET", "/api/claude/accounts") >= 1, "the take-backs' end read the accounts again");
});

test("take-back refusal stays on its row and reads the accounts again", async () => {
  const claude = baseClaude();
  const moved = { id: "h-2", email: "n@example.com", plan: "Pro", peer: "peer1", peerLabel: "Desk", at: NOW - 5 * DAY, group: "g" };
  claude.handedOver = [moved];
  const { srv, sc } = await setup({ open: "claude", init: { claude } });
  srv.custom = (path, method) => (method === "POST" && path.endsWith("/take-back") ? Response.json({ error: "Desk can't be reached." }, { status: 409 }) : null);
  srv.reqs.length = 0;
  await sc.state.bindings.takeBack("h-2").press(async () => true);
  assert.equal(takeBackError(moved), "Desk can't be reached.");
  assert.equal(count(srv, "GET", "/api/claude/accounts"), 1);
});

test("while Remove Key asks, Replace and Test are hidden and Cancel sends nothing; a Claude login action running locks the form's Claude rows (ACC-014)", async () => {
  const { srv, form, sc } = await setup({ open: "claude" });
  let answer!: (yes: boolean) => void;
  const reply = new Promise<boolean>((r) => (answer = r));
  const keyTest = sc.state.bindings.key("deepseek").test;
  assert.equal(actionLook(keyTest).hidden(), false);
  const pressing = sc.state.bindings.key("deepseek").remove.press(() => reply);
  await waitFor(() => sc.state.bindings.key("deepseek").remove.asking() !== null);
  assert.equal(actionLook(keyTest).hidden(), true, "Test hides while Remove Key's question is open");
  assert.equal(writes(srv).length, 0, "asking asks once and sends nothing yet");
  answer(false);
  await pressing;
  assert.equal(actionLook(keyTest).hidden(), false, "back after Cancel");
  assert.equal(writes(srv).length, 0);
  // A Claude login action running locks the screen's form rows (old `busy`, ACC-014).
  const claude = baseClaude();
  claude.logins = claude.logins.map((l) => (l.id === "l-2" ? { ...l, standing: { state: "limited", until: NOW + 3_600_000, window: "five_hour" } } : l));
  const second = await setup({ open: "claude", init: { claude } });
  let release!: (r: Response) => void;
  const held = new Promise<Response>((r) => (release = r));
  second.srv.custom = (path, method) => (method === "POST" && path.endsWith("/clear") ? held : null);
  assert.equal(second.form.field("accounts.claude-logins").disabled(), null);
  const clear = second.sc.state.bindings.login("l-2", false).clear.press(async () => true);
  await waitFor(() => second.form.field("accounts.claude-logins").disabled() !== null);
  assert.match(second.form.field("accounts.claude-logins").disabled() ?? "", /One action is running\./);
  release(Response.json(second.srv.s.claude));
  await clear;
  assert.equal(second.form.field("accounts.claude-logins").disabled(), null);
});

test("an OpenAI sign-in another tab started shows its step when the part opens and polls it; closing cancels it (ACC-096)", async () => {
  const flow: OpenAiLoginFlow = { state: "code", userCode: "ZZZZ", url: "https://auth.openai.com/codex", expiresAt: NOW + 900_000 };
  const { srv, sc } = await setup({ open: "openai", init: { openai: { signedIn: false, codexAppSignedIn: false, meshSharesLogins: false, apiKeysOnly: false, flow } } });
  assert.deepEqual(sc.state.ui.openaiFlow[0](), flow, "the running sign-in is adopted on open");
  await waitFor(() => count(srv, "GET", "/api/settings/accounts/openai/login") >= 1);
  srv.s.loginPoll = [];
  srv.s.openai = { ...srv.s.openai, flow: null };
  await sc.state.closeVisit();
  assert.equal(sc.state.ui.openaiFlow[0](), null);
});

test("ACC-054: closing Settings mid-sign-in cancels the Claude and OpenAI sign-ins", async () => {
  const { srv, sc } = await setup({ open: "claude" });
  sc.state.ui.claudeFlow[1]({ state: "waiting", url: "https://console.anthropic.com/oauth" });
  sc.state.ui.openaiFlow[1]({ state: "code", userCode: "ABCD", url: "https://auth.openai.com/codex", expiresAt: NOW + 60_000 });
  srv.reqs.length = 0;
  await sc.state.closeVisit();
  assert.deepEqual(srv.reqs.map((r) => `${r.method} ${r.path}`).sort(), ["DELETE /api/claude/accounts/flow", "DELETE /api/settings/accounts/openai/login"]);
  assert.equal(sc.state.ui.claudeFlow[0](), null);
  assert.equal(sc.state.ui.openaiFlow[0](), null);
});

test("Kit 52/127: the Claude and OpenAI sign-in Cancels are the declared parts accounts.add-login#cancel and accounts.openai-sign-in#cancel: they DELETE the flow and close it", async () => {
  const { srv, sc } = await setup({ open: "claude" });
  await sc.state.bindings.addLogin.press(async () => true);
  assert.equal(sc.state.ui.claudeFlow[0]()?.state, "waiting");
  const claudeCancel = sc.state.bindings.addLoginCancel;
  assert.equal(claudeCancel.decl.id, "accounts.add-login#cancel");
  assert.equal(claudeCancel.decl.label, "Cancel");
  srv.reqs.length = 0;
  await claudeCancel.press(async () => true);
  assert.deepEqual(srv.reqs.map((r) => `${r.method} ${r.path}`), ["DELETE /api/claude/accounts/flow"]);
  assert.equal(sc.state.ui.claudeFlow[0](), null);

  const openai = await setup({ open: "openai" });
  await openai.sc.state.bindings.openaiSignIn.press(async () => true);
  openai.srv.s.loginPoll = [];
  openai.sc.state.ui.openaiFlow[1]({ state: "code", userCode: "ABCD", url: "https://auth.openai.com/codex", expiresAt: NOW + 900_000 });
  const openaiCancel = openai.sc.state.bindings.openaiCancel;
  assert.equal(openaiCancel.decl.id, "accounts.openai-sign-in#cancel");
  assert.equal(openaiCancel.decl.label, "Cancel");
  openai.srv.reqs.length = 0;
  await openaiCancel.press(async () => true);
  assert.deepEqual(openai.srv.reqs.filter((r) => r.method !== "GET").map((r) => `${r.method} ${r.path}`), ["DELETE /api/settings/accounts/openai/login"]);
  assert.equal(openai.sc.state.ui.openaiFlow[0](), null);
});

test("ACC-060: Enter in the paste box saves a key through the form (one PUT), and the paste stays when refused", async () => {
  const { srv, form, sc, live } = await setup({ open: "deepseek" });
  const part = form.part("accounts.api-keys", {
    key: "deepseek",
    label: "Paste the DeepSeek key",
    kind: "text",
    secret: true,
    read: (whole: Record<string, unknown> | undefined) => String((whole ?? {}).deepseek ?? ""),
    toValue: (whole: Record<string, unknown> | undefined, v: string) => ({ ...(whole ?? {}), deepseek: v }),
  });
  srv.reqs.length = 0;
  part.input("sk-deepseek-one");
  const saved = await form.save();
  assert.equal(saved.status, "saved");
  assert.deepEqual(writes(srv).map((r) => `${r.method} ${r.path} ${JSON.stringify(r.body)}`), ['PUT /api/settings/accounts/keys/deepseek {"key":"sk-deepseek-one"}']);
  assert.equal(live.keys.get()!.rows.find((r) => r.provider === "deepseek")!.last4, "-one", JSON.stringify({ keys: live.keys.get()!.rows.find((r) => r.provider === "deepseek"), last: srv.reqs.at(-1), err: form.error() }));
  assert.equal(part.text(), "", "a saved key clears the box");
  // Refused: the paste stays in the box, the chip reads Key refused, and the reason stays on the row's own line.
  srv.reqs.length = 0;
  srv.custom = (path, method, body) => {
    if (method !== "PUT" || !path.endsWith("/keys/deepseek")) return null;
    const row = K("deepseek", "DeepSeek", "deepseek", { saved: true, last4: "d123", source: "saved", status: "refused" });
    return Response.json({ saved: false, refused: "That key was refused.", row });
  };
  part.input("sk-deepseek-bad");
  const refused = await form.save();
  assert.equal(refused.status, "refused");
  await tick(2);
  assert.equal(part.text(), "sk-deepseek-bad", "a refused paste stays in the box");
  assert.equal(sc.state.ui.keyRefused[0]()["deepseek"], "That key was refused.");
  assert.equal(form.error(), null, "the row's refused line says it, not the kit box's failed line");
  assert.equal(form.dirty(), true, "the unsaved paste is still the draft");
});

test("ACC-073: a key in use never checked is checked once when its row opens, and not again after its check", async () => {
  const keys = baseKeys();
  keys.rows = keys.rows.map((r) => (r.provider === "deepseek" ? { ...r, checkable: true, lastCheck: undefined } : r));
  const { srv, sc, live } = await setup({ open: "deepseek", init: { keys } });
  await waitFor(() => count(srv, "POST", "/api/settings/accounts/keys/deepseek/test") === 1);
  assert.ok(live.keys.get()!.rows.find((r) => r.provider === "deepseek")!.lastCheck, "the check's answer landed");
  sc.state.setOpen("claude");
  await tick(5);
  sc.state.setOpen("deepseek");
  await tick(10);
  assert.equal(count(srv, "POST", "/api/settings/accounts/keys/deepseek/test"), 1, "not checked again once its check stands");
});

test("a key's Show reveals for 30 seconds (here revealMs) then hides, Hide hides at once, Copy copies, a failed copy says so, and switching parts hides a shown key", async () => {
  const keys = baseKeys();
  const { srv, sc } = await setup({ open: "claude", init: { keys } });
  let written = "";
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { writeText: async (t: string) => void (written = t) } } });
  srv.reqs.length = 0;
  await sc.state.keyRow.show("anthropic");
  assert.deepEqual(srv.reqs.map((r) => `${r.method} ${r.path}`), ["POST /api/settings/accounts/keys/anthropic/reveal"]);
  assert.equal(sc.state.ui.keyShown[0]()["anthropic"], "sk-anthropic-secret");
  await sc.state.keyRow.copy("anthropic");
  assert.equal(written, "sk-anthropic-secret");
  assert.equal(sc.state.ui.keyCopied[0]()["anthropic"], true);
  await tick(15);
  assert.equal(sc.state.ui.keyCopied[0]()["anthropic"], false, "Copied for a moment");
  await tick(20);
  assert.equal(sc.state.ui.keyShown[0]()["anthropic"], null, "hidden after its time");
  await sc.state.keyRow.show("anthropic");
  sc.state.keyRow.hide("anthropic");
  assert.equal(sc.state.ui.keyShown[0]()["anthropic"], null, "Hide hides at once");
  await sc.state.keyRow.show("anthropic");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { writeText: async () => { throw new Error("denied"); } } } });
  await sc.state.keyRow.copy("anthropic");
  assert.equal(sc.state.ui.keyCopyFailed[0]()["anthropic"], "Couldn't copy the key. Select it in the field and copy it instead.");
  sc.state.setOpen("openai");
  assert.deepEqual(sc.state.ui.keyShown[0](), {}, "switching parts hides a shown key");
});

test("a failed key action says why on the row's action-failed line, survives a re-read, and the visit's end clears it (ACC-076)", async () => {
  const { srv, form, sc } = await setup({ open: "claude" });
  srv.custom = (path, method) => (method === "POST" && path.endsWith("/test") ? Response.json({ error: "Sova couldn't reach DeepSeek." }, { status: 500 }) : null);
  await sc.state.bindings.key("deepseek").test.press(async () => true);
  assert.equal(sc.state.ui.keyError[0]()["deepseek"], "Sova couldn't reach DeepSeek.");
  await form.load();
  assert.equal(sc.state.ui.keyError[0]()["deepseek"], "Sova couldn't reach DeepSeek.", "survives a re-read");
  await sc.state.closeVisit();
  assert.equal(sc.state.ui.keyError[0]()["deepseek"] ?? null, null);
});

test("Antigravity's Check Again POSTs the check and reloads models; while the server says checking the tab reads again until it ends; a press while checking does nothing (ACC-101)", async () => {
  const { srv, sc, live, reloads } = await setup({ open: "antigravity" });
  assert.equal(count(srv, "GET", "/api/settings/accounts/antigravity"), 2, "the panel's read and the section's own read");
  await tick(20);
  srv.reqs.length = 0;
  srv.s.anti = { enabled: true, status: { state: "signed-in", version: "1.2.3", checkedAt: NOW }, usage: null, checking: true };
  srv.custom = (path, method) => {
    if (method === "POST" && path.endsWith("/antigravity/check")) {
      srv.s.anti = { enabled: true, status: { state: "signed-in", version: "1.2.3", checkedAt: NOW + 1 }, usage: null, checking: true };
      return Response.json(srv.s.anti);
    }
    if (method === "GET" && path === "/api/settings/accounts/antigravity") {
      srv.s.anti = { ...srv.s.anti, checking: false };
      return Response.json(srv.s.anti);
    }
    return null;
  };
  await sc.state.bindings.antiCheck.press(async () => true);
  assert.equal(count(srv, "POST", "/api/settings/accounts/antigravity/check"), 1);
  assert.ok(reloads() >= 1, "Check Again read the model list again");
  // The server said a check runs: the tab reads again after its short wait and stops when it ends.
  await waitFor(() => count(srv, "GET", "/api/settings/accounts/antigravity") >= 1 && srv.s.anti.checking === false);
  const reads = count(srv, "GET", "/api/settings/accounts/antigravity");
  await tick(30);
  assert.equal(count(srv, "GET", "/api/settings/accounts/antigravity"), reads, "stops once the server's check ended");
  // A press while the server still says checking is off (the button is disabled), so nothing is sent.
  live.anti.set({ ...live.anti.get()!, checking: true });
  srv.reqs.length = 0;
  assert.notEqual(sc.state.bindings.antiCheck.disabled(), null);
});

test("Fireworks' check polls while checking (re-arming each time), stops once the check ended, and a key save or remove reads it again; the US line draws (ACC-077..079)", async () => {
  const keys = baseKeys();
  keys.rows = keys.rows.map((r) => (r.provider === "fireworks" ? { ...r, saved: true, last4: "fw12", source: "saved", status: "connected" } : r));
  const fireworks: FireworksCheckStatus = {
    provider: "fireworks",
    enabled: true,
    checking: true,
    hasKey: true,
    checkedAt: NOW - 60_000,
    usOnly: true,
    models: [{ ref: "fireworks/fw1", name: "FW1", state: "refused", reason: "no access" }],
  };
  const { srv, form, sc, live, reloads } = await setup({ open: "fireworks", init: { keys, fireworks }, timing: { fireworksIdleMs: 5000 } });
  // While the server says checking, each read arms the next: a second GET arrives without another open.
  await waitFor(() => count(srv, "GET", "/api/settings/models/check/fireworks") >= 2, 1000);
  assert.equal(sc.state.ui.fireworks[0]().status?.usOnly, true);
  srv.s.fireworks = { ...fireworks, checking: false };
  await waitFor(() => sc.state.ui.fireworks[0]().status?.checking === false, 1000);
  const settled = count(srv, "GET", "/api/settings/models/check/fireworks");
  await tick(30);
  assert.equal(count(srv, "GET", "/api/settings/models/check/fireworks"), settled, "polling stops once the check ended (the idle wait is 5 s)");
  assert.ok(reloads() >= 1, "findings changed: the model list was read again");
  // A key save re-reads the Fireworks check at once (keyChanged), not waiting for the idle timer.
  srv.reqs.length = 0;
  const part = form.part("accounts.api-keys", {
    key: "fireworks",
    label: "Paste the Fireworks key",
    kind: "text",
    secret: true,
    read: (whole: Record<string, unknown> | undefined) => String((whole ?? {}).fireworks ?? ""),
    toValue: (whole: Record<string, unknown> | undefined, v: string) => ({ ...(whole ?? {}), fireworks: v }),
  });
  part.input("fw-new-key");
  await form.save();
  await waitFor(() => count(srv, "GET", "/api/settings/models/check/fireworks") === 1, 500);
  assert.ok(live.keys.get()!.rows.find((r) => r.provider === "fireworks")!.saved);
  // A key remove re-reads it too (keyChanged).
  srv.reqs.length = 0;
  await sc.state.bindings.key("fireworks").remove.press(async () => true);
  await waitFor(() => count(srv, "GET", "/api/settings/models/check/fireworks") >= 1, 500);
  assert.equal(live.keys.get()!.rows.find((r) => r.provider === "fireworks")!.saved, false);
});
