/**
 * Receiver contract for pi-config/extensions/usage-status/index.ts: the usage view acts on
 * accounts.claude-logins and accounts.claude-order — the footer shows the reading of the login in use
 * (the first usable login in this device's order, read through firstReadyLogin), and the /usage screen
 * names each added login from the registry (its saved email). One footer and one screen object are held
 * across two saves.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

// Before index.ts and fetch.ts load: the agent dir they resolve from the environment, as a chat process does.
const AGENT = realpathSync(mkdtempSync(join(tmpdir(), "sova-recv-usage-index-")));
const previous = { PI_CODING_AGENT_DIR: process.env.PI_CODING_AGENT_DIR, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, SOVA_DEVICE_ID: process.env.SOVA_DEVICE_ID };
process.env.PI_CODING_AGENT_DIR = AGENT;
process.env.CLAUDE_CONFIG_DIR = join(AGENT, "claude");
delete process.env.SOVA_DEVICE_ID;
const { default: usageStatus } = await import("../../pi-config/extensions/usage-status/index.ts");
const accounts = await import("../../pi-config/extensions/claude-code/accounts.ts");
const { DEFAULT_LOGIN_ID, writeAccounts } = accounts;
after(() => {
  for (const [name, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  rmSync(AGENT, { recursive: true, force: true });
});

const A = "l-0000000a";
const B = "l-0000000b";
const login = (id: string, addedAt: number, over: Record<string, unknown> = {}) => ({
  id,
  addedAt,
  enabled: true,
  device: "local",
  identity: { accountUuid: `acct-${id}`, email: `${id}@example.com` },
  ...over,
});
const saveAccounts = (logins: Record<string, unknown>[], order: string[]) =>
  writeAccounts(AGENT, { version: 1, logins: logins as never, devices: { local: { order } } });

const now0 = Date.now();
const reading = (pct: number) => ({ data: { state: "ok", fiveHour: { pct } }, fetchedAt: now0, nextFetchAt: now0 + 10_000_000 });
const saveCache = (accountsInCache: Record<string, unknown>) => {
  mkdirSync(join(AGENT, "cache"), { recursive: true });
  writeFileSync(
    join(AGENT, "cache", "usage-status.json"),
    JSON.stringify({
      schemaVersion: 3,
      fetchedAt: now0,
      nextFetchAt: now0 + 10_000_000,
      claude: { state: "ok", fiveHour: { pct: 10 } },
      claudeAccounts: accountsInCache,
      ollama: { state: "nokey" },
      openai: { state: "nologin" },
      zai: { state: "nokey" },
      deepseek: { state: "nokey" },
      errors: {},
    }),
  );
};

/** One extension instance with a fake pi and a TUI context whose footer and /usage overlay are captured. */
function open() {
  const handlers = new Map<string, ((event: any, ctx: any) => any)[]>();
  const commands = new Map<string, any>();
  usageStatus({
    on: (event: string, handler: (event: any, ctx: any) => any) => {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event)!.push(handler);
    },
    registerCommand: (name: string, command: any) => commands.set(name, command),
  } as never);
  const theme = { fg: (_color: string, text: string) => text, bold: (text: string) => text };
  const footerData = { getGitBranch: () => null, getAvailableProviderCount: () => 1, getExtensionStatuses: () => new Map(), onBranchChange: () => () => {} };
  let renderWait: (() => void) | undefined;
  const tui = {
    terminal: { rows: 40, columns: 120 },
    requestRender: () => {
      renderWait?.();
      renderWait = undefined;
    },
  };
  let footer: { render(width: number): string[] } | undefined;
  let component: { render(width: number): string[] } | undefined;
  const ctx: any = {
    mode: "tui",
    cwd: AGENT,
    hasUI: true,
    isProjectTrusted: () => false,
    thinkingLevel: "off",
    sessionManager: { getEntries: () => [], getSessionName: () => undefined, getBranch: () => [] },
    getContextUsage: () => ({ percent: 10, contextWindow: 100_000 }),
    ui: {
      setFooter: (factory: any) => {
        footer = factory ? factory(tui, theme, footerData) : undefined;
      },
      notify: () => {},
      custom: async (factory: any) => {
        component = factory(tui, theme, {}, () => {});
        return null;
      },
    },
  };
  const fire = async (event: string, payload: Record<string, unknown> = {}) => {
    for (const handler of handlers.get(event) ?? []) await handler({ type: event, ...payload }, ctx);
  };
  const waitRender = () =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("the footer was never rendered")), 1_000);
      renderWait = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  const start = async () => {
    const rendered = waitRender();
    await fire("session_start");
    await rendered;
    return rendered;
  };
  return {
    fire,
    waitRender,
    start,
    footerText: () => footer!.render(300).join("\n"),
    usage: async () => {
      await commands.get("usage").handler("", ctx);
      return { component: component!, render: () => component!.render(200).join("\n") };
    },
  };
}

test("accounts.claude-order and accounts.claude-logins: the footer shows the reading of the login in use, and follows the next save on the same footer", async () => {
  saveCache({ [A]: reading(40), [B]: reading(80) });
  // Save A: A first, B second, both on; Claude's own login reads 10%.
  saveAccounts([login(A, 1), login(B, 2)], [A, DEFAULT_LOGIN_ID, B]);

  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  try {
    const view = open();
    await view.start();
    assert.match(view.footerText(), /5h 40%/, "the footer shows the reading of A, the login in use");
    assert.doesNotMatch(view.footerText(), /5h 80%/);

    // Save B: the order puts B first. The same footer re-reads the registry after its 2 s cache and shows B.
    saveAccounts([login(A, 1), login(B, 2)], [B, DEFAULT_LOGIN_ID, A]);
    clock += 2_001;
    assert.match(view.footerText(), /5h 80%/, "the held footer followed the saved order");

    // Save C: the Use switch turns B off and A stays on: A is in use again.
    saveAccounts([login(A, 1), login(B, 2, { enabled: false })], [B, DEFAULT_LOGIN_ID, A]);
    clock += 2_001;
    assert.match(view.footerText(), /5h 40%/, "a disabled login is not the one in use");

    // Save D: every added login off: Claude Code's own login (the shared claude reading, 10%) is shown.
    saveAccounts([login(A, 1, { enabled: false }), login(B, 2, { enabled: false })], [B, DEFAULT_LOGIN_ID, A]);
    clock += 2_001;
    assert.match(view.footerText(), /5h 10%/);

    await view.fire("session_shutdown");
  } finally {
    Date.now = realNow;
  }
});

test("accounts.claude-logins: the /usage screen names each added login from the saved registry, re-read on the held screen", async () => {
  saveCache({ [A]: reading(40), [B]: reading(80) });
  saveAccounts([login(A, 1), login(B, 2)], [A, DEFAULT_LOGIN_ID, B]);
  const view = open();
  await view.start();
  const screen = await view.usage();
  const first = screen.render();
  assert.match(first, /Claude · l-0000000a@example\.com/);
  assert.match(first, /Claude · l-0000000b@example\.com/);
  assert.ok(first.indexOf("l-0000000a@example.com") < first.indexOf("l-0000000b@example.com"), "listed in the order the cache holds (as the fetch wrote it)");

  // Save B: A is renamed. The same open screen renders the new name with no reload.
  saveAccounts([login(A, 1, { identity: { accountUuid: "acct-a", email: "renamed@example.com" } }), login(B, 2)], [A, DEFAULT_LOGIN_ID, B]);
  const renamed = screen.render();
  assert.match(renamed, /Claude · renamed@example\.com/);
  assert.doesNotMatch(renamed, /l-0000000a@example\.com/);

  // Save C: A leaves the registry while a stale cache still lists it: the screen no longer names it by the old email.
  saveAccounts([login(B, 2)], [DEFAULT_LOGIN_ID, B]);
  const gone = screen.render();
  assert.doesNotMatch(gone, /renamed@example\.com/);
  assert.match(gone, /Claude · l-0000000b@example\.com/);
  await view.fire("session_shutdown");
});
