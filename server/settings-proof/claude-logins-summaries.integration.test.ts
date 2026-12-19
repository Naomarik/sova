// Run: pnpm test:int server/settings-proof/claude-logins-summaries.integration.test.ts
// Settings → Accounts' Claude logins and this device's login order, proven where a summary made with the Claude Code
// CLI takes its login (pi-config/extensions/topic-outline/summarizers/claude-cli.ts, which calls spawn directly): real
// chats the chat manager opens in this process with this tree's pi-config extensions linked into the scratch agent dir,
// a Claude Code summary line saved as Settings → Summaries saves it, and the outline's run at once after each turn. Its
// `claude` is the runner's stand-in (scripts/fake-claude.mjs, first on PATH in this tier), which records each one-shot
// (`claude -p`) run with the login directory it ran in: an added login's id, or Claude Code's own directory
// (CLAUDE_CONFIG_DIR here, signed in). This is the real one-shot summaries witness, in its own integration file so it
// can sit in the triggered Chat processes group; the everyday claude-logins.integration.test.ts keeps its two cases
// (the open chat and the researched answer), and search's unit proof is receiver-claude-logins-places.test.ts.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { after, before, test } from "node:test";
import { linkPiConfigExtensions } from "../testing/agent-dir";
import type { ProofEnv, SettingBinding } from "./engine.test.helper";

for (const k of Object.keys(process.env)) if (/_API_KEY$|_AUTH_TOKEN$/.test(k)) delete process.env[k];
const agentDir = scratchAgentDir;
const signedIn = (dir: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "fake", refreshToken: "fake", expiresAt: Date.now() + 8 * 3600_000 } }));
};
// Claude Code's own login: a directory of the test's, signed in, so a process on it answers too (by this name).
const OWN_DIR = join(agentDir, "own-claude");
signedIn(OWN_DIR);
process.env.CLAUDE_CONFIG_DIR = OWN_DIR;
// A one-shot (`claude -p` with a JSON envelope: a summary) answers, and each run is recorded with the login it ran on
// (scripts/fake-claude.mjs FAKE_CLAUDE_ONESHOT, FAKE_CLAUDE_RECORD).
const RECORD = join(agentDir, "claude-record.jsonl");
process.env.FAKE_CLAUDE_ONESHOT = "1";
process.env.FAKE_CLAUDE_RECORD = RECORD;
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
linkPiConfigExtensions(agentDir);
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ retry: { enabled: false } }));
const cwd = join(agentDir, "proof-cwd");
mkdirSync(cwd, { recursive: true });

await import("../testing/in-process-chats"); // chats open in this process (the server hosts none)
const cm = await import("../chat-manager");
const { SETTINGS } = await import("../../shared/settings");
const { proveOnePlace } = await import("./engine.test.helper");
const { ACCOUNTS_BINDINGS } = await import("./bindings/accounts.test.helper");
const { proofEnv, json } = await import("./harness.test.helper");
const env = await proofEnv(agentDir);
before(async () => {
  await cm.warmChatRuntime();
});
after(async () => {
  await cm.disposeAllChats();
  dropScratchAgentDir();
});

const MODEL = "claude-opus-5-5";
const A = "l-0000000a";
const B = "l-0000000b";
/** The login a process ran on, from the directory its answer names: an added login's id, or `default` (Claude Code's own). */
const loginOf = (dir: string): string => (dir === basename(OWN_DIR) ? "default" : dir);

/** The login the newest answer in a session file names, once there is one after `from` answers. */
async function answered(path: string, from: number): Promise<string> {
  const end = Date.now() + 30_000;
  for (;;) {
    const said = existsSync(path) ? [...readFileSync(path, "utf8").matchAll(/Fake answer from login (\S+?)\./g)].map((m) => m[1]!) : [];
    if (said.length > from) return loginOf(said.at(-1)!);
    const refused = existsSync(path) && /Not logged in/.test(readFileSync(path, "utf8"));
    if (refused || Date.now() > end) throw new Error(`no answer naming a login in ${path}${refused ? " (a login answered not signed in)" : ""}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

type Chat = Awaited<ReturnType<typeof cm.acquireChat>>;
interface Held {
  chat: Chat;
  turns: number;
}
/** One turn of a held chat; the login its Claude process ran on. */
async function turnOn(h: Held): Promise<string> {
  await h.chat.acceptPrompt(`turn ${h.turns + 1}`, undefined, "server").turn;
  return answered(h.chat.path, h.turns++);
}

/** A new Sova chat on the Claude Code provider, made as the page makes one (POST /api/sessions, then its model) and held open: no Claude process yet. */
async function aChat(): Promise<Held> {
  const made = await env.request("/api/sessions", json("POST", { cwd }));
  assert.ok(made.ok, `a new chat: ${made.status} ${await made.clone().text()}`);
  const { path } = (await made.json()) as { path: string };
  const conf = await env.request("/api/sessions/configure", json("POST", { path, model: `claude-code-cli/${MODEL}` }));
  assert.ok(conf.ok, `its model: ${conf.status} ${await conf.clone().text()}`);
  return { chat: await cm.acquireChat(path), turns: 0 };
}

const done = async (h: Held): Promise<void> => void (await cm.disposeHeldChat(h.chat.path, "settings proof: observed"));

/** B signed in too (the binding's flow signs in only A), so either login answers when it is chosen. */
const withBSignedIn = (b: SettingBinding): SettingBinding => ({
  ...b,
  prepare: async (e: ProofEnv) => {
    signedIn(join(e.agentDir, "claude-accounts", B));
    await b.prepare?.(e);
  },
});

/** The login a Claude process takes for each value, as each binding's chip place says (the order's first usable, else its first). */
type Login = { id: string; enabled: boolean };
const firstOfLogins = (v: Login[]): string => v.find((l) => l.enabled)?.id ?? "default";
type Device = { order: string[]; defaultEnabled?: boolean };
const firstOfOrder = (v: Record<string, Device>): string => (v.local?.defaultEnabled !== false ? "default" : v.local!.order.filter((id) => id !== "default")[0]!);

const LOGINS = withBSignedIn(ACCOUNTS_BINDINGS["accounts.claude-logins"] as SettingBinding);
const ORDER = withBSignedIn(ACCOUNTS_BINDINGS["accounts.claude-order"] as SettingBinding);

/** The logins of the one-shot runs recorded since the last `forget`, in order. */
const oneShots = (): string[] =>
  existsSync(RECORD)
    ? readFileSync(RECORD, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { login?: string; oneshot?: string }).filter((r) => typeof r.oneshot === "string").map((r) => loginOf(r.login ?? ""))
    : [];
const forget = (): void => rmSync(RECORD, { force: true });

/**
 * A summary run of a chat's topic outline on a Claude Code summary line (pi-config/extensions/topic-outline's
 * summarizers/claude-cli.ts, its `claude -p` started on the first usable login at each run): the line saved as Settings →
 * Summaries saves it, the outline run at once after each turn (topic-outline.json's trigger).
 */
const LINE_MODEL = "claude-haiku-5-5";
async function claudeLine(e: ProofEnv): Promise<void> {
  const res = await e.request("/api/settings/summarizer", json("PUT", { primary: { backend: "claude-code", model: LINE_MODEL }, fallback: null }));
  if (!res.ok) throw new Error(`the summary line wasn't saved: ${res.status} ${await res.text()}`);
  writeFileSync(join(e.agentDir, "topic-outline.json"), JSON.stringify({ trigger: { debounceMs: 0, minNewMessages: 1 } }));
}
interface Outlined extends Held {
  statuses: string[];
}
/** A chat open with its outline's statuses taken as its page takes them. */
async function anOutlineChat(): Promise<Outlined> {
  const h = await aChat();
  const statuses: string[] = [];
  const take = (m: unknown) => {
    const r = (m as { type?: string; request?: { method?: string; statusKey?: string; statusText?: string } }).request;
    if ((m as { type?: string }).type === "ui_request" && r?.method === "setStatus" && r.statusKey === "topic-outline") statuses.push(r.statusText ?? "");
  };
  h.chat.attach({ send: take, sendRaw: (j: string) => take(JSON.parse(j)) } as never);
  return { ...h, statuses };
}
/** One turn, and the summary run after it to its end (the status after the one saying it outlines): the logins its one-shots ran on. */
async function summaryLogins(o: Outlined): Promise<string[]> {
  forget();
  const from = o.statuses.length;
  await turnOn(o);
  const end = Date.now() + 30_000;
  const outlining = () => o.statuses.slice(from).findIndex((x) => x.includes("outlining"));
  while (!(outlining() >= 0 && o.statuses.length > from + outlining() + 1)) {
    if (Date.now() > end) throw new Error(`no summary run ended: ${JSON.stringify(o.statuses.slice(from))}`);
    await new Promise((r) => setTimeout(r, 20));
  }
  return [...new Set(oneShots())];
}
const SUMMARY_SEAM = "pi-config/extensions/topic-outline/summarizers/claude-cli.ts (a chat's topic-outline summary run on a Claude Code line, its loginEnv at each run): the logins its `claude -p` runs on";
const summaryPlace = <T>(expect: (v: T) => string) => ({
  seam: SUMMARY_SEAM,
  observe: async () => {
    const o = await anOutlineChat();
    try {
      return await summaryLogins(o);
    } finally {
      await done(o);
    }
  },
  expect: (v: T) => [expect(v)],
  // A chat open before the save: its outline's next run takes the login afresh.
  opened: {
    take: anOutlineChat,
    observe: async (h: unknown) => {
      try {
        return await summaryLogins(h as Outlined);
      } finally {
        await done(h as Held);
      }
    },
  },
});
const withClaudeLine = (b: SettingBinding): SettingBinding => ({
  ...b,
  prepare: async (e: ProofEnv) => {
    await claudeLine(e);
    await b.prepare?.(e);
  },
});

test("accounts.claude-logins is taken by a summary made with the Claude Code CLI at each run", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-logins"], "summaries", "pi-config/extensions/topic-outline/summarizers/claude-cli.ts", withClaudeLine(LOGINS), summaryPlace(firstOfLogins), env);
  assert.deepEqual(fails, []);
});
test("accounts.claude-order is taken by a summary made with the Claude Code CLI at each run", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-order"], "summaries", "pi-config/extensions/topic-outline/summarizers/claude-cli.ts", withClaudeLine(ORDER), summaryPlace(firstOfOrder), env);
  assert.deepEqual(fails, []);
});
