// Settings → Memory (§chat.memory/summarizer), its routes, the Overseer's switch (§chat.memory/overseer) and the
// summarizer's call (usage purpose, fallback, policy). Files only under a temp agent dir; no CLI runs.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { after, describe, test } from "node:test";
import { Hono } from "hono";
import type { MemorySettings, ModelPolicy, WorkerChoice } from "../../shared/protocol";
import type { DelegateSources } from "../delegate";

const agentDir = mkdtempSync(join(tmpdir(), "sova-memory-settings-"));
process.env.PI_CODING_AGENT_DIR = agentDir;
after(() => rmSync(agentDir, { recursive: true, force: true }));

const settings = await import("./settings");
const { registerMemoryRoutes } = await import("./routes");
const { summarize, summaryClaudeArgs } = await import("./summarizer");
const { currentUsageContext } = await import("../../pi-config/extensions/llm-inflight/attribution.ts");

const EMPTY: ModelPolicy = { disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] };
const sources: DelegateSources = {
  piModels: async () => [{ ref: "zai/glm-5.3", id: "glm-5.3", provider: "zai", thinkingLevels: ["off", "low", "medium", "high"] }],
  policy: () => EMPTY,
};
const haiku: WorkerChoice = { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" };
const glm: WorkerChoice = { backend: "pi", model: "zai/glm-5.3", effort: "low" };

describe("the settings file (mode-memory.json)", () => {
  test("missing or corrupt: Haiku 5.5 at low effort, no fallback, UniiChat at 128 KB, zoomable at 32 KB", () => {
    assert.equal(settings.memoryFile(), join(agentDir, "mode-memory.json"));
    assert.deepEqual(settings.loadMemorySettings(), { version: 1, summarizer: { primary: haiku, fallback: null }, sizes: { uniichat: 128, zoomable: 32 } });
    assert.deepEqual(settings.defaultMemoryChoice(), { type: "uniichat", size: 128 });
    const f = join(agentDir, "corrupt.json");
    writeFileSync(f, "{ nope");
    assert.deepEqual(settings.loadMemorySettings(f), settings.memoryDefaults());
    assert.ok(!existsSync(settings.memoryFile()), "reading never writes");
  });

  test("a PUT body is strict; a stored file is read tolerantly", () => {
    assert.match((settings.parseMemorySettings({ version: 2 }) as { error: string }).error, /version: 1/);
    assert.match((settings.parseMemorySettings({ version: 1, summarizer: { primary: { backend: "nope" } } }) as { error: string }).error, /^summarizer\.primary:/);
    assert.match((settings.parseMemorySettings({ version: 1, summarizer: { primary: haiku }, default: { type: "nope" } }) as { error: string }).error, /^default:/);
    assert.match((settings.parseMemorySettings({ version: 1, summarizer: { primary: haiku }, sizes: { uniichat: 600 } }) as { error: string }).error, /^sizes\.uniichat:? must be/);
    assert.match((settings.parseMemorySettings({ version: 1, summarizer: { primary: haiku }, sizes: { other: 64 } }) as { error: string }).error, /^sizes: other/);
    const f = join(agentDir, "tolerant.json");
    writeFileSync(f, JSON.stringify({ version: 1, summarizer: { primary: { backend: "nope" }, fallback: glm }, sizes: { uniichat: 7 }, default: { type: "zoomable", size: 9999 } }));
    assert.deepEqual(
      settings.loadMemorySettings(f),
      { version: 1, summarizer: { primary: haiku, fallback: glm }, sizes: { uniichat: 128, zoomable: 32 }, default: { type: "zoomable" } },
      "a bad slot reads as its default",
    );
  });

  test("a chat's size is Settings' for its type: a record's own size is ignored; a patch is a type only", () => {
    const f = join(agentDir, "sizes.json");
    settings.saveMemorySettings({ ...settings.memoryDefaults(), sizes: { uniichat: 64, zoomable: 16 } }, f);
    assert.deepEqual(settings.choiceOf({ type: "zoomable" }, f), { type: "zoomable", size: 16 });
    assert.deepEqual(settings.choiceOf({ type: "uniichat", size: 256 }, f), { type: "uniichat", size: 64 }, "an older record's size");
    assert.deepEqual(settings.choiceOf(null, f), { type: "uniichat", size: 64 }, "no record: the default type");
    assert.deepEqual(settings.parseMemoryPatch({ type: "zoomable", size: 600 }), { type: "zoomable" }, "a size is ignored, never refused");
    assert.deepEqual(settings.parseMemoryPatch({ size: 64 }), {});
    assert.ok("error" in settings.parseMemoryPatch({ type: "nope" }));
    assert.ok("error" in settings.parseMemoryPatch({}));
  });

  test("an older default's size moves into sizes once, before Save as default rewrites the default", () => {
    const f = join(agentDir, "legacy.json");
    writeFileSync(f, JSON.stringify({ version: 1, summarizer: { primary: haiku, fallback: null }, default: { type: "zoomable", size: 64 } }));
    assert.deepEqual(settings.defaultMemoryChoice(f), { type: "zoomable", size: 64 }, "read as zoomable's size");
    settings.saveDefaultMemoryType("uniichat", f);
    assert.deepEqual(JSON.parse(readFileSync(f, "utf8")), {
      version: 1,
      summarizer: { primary: haiku, fallback: null },
      sizes: { uniichat: 128, zoomable: 64 },
      default: { type: "uniichat" },
    });
    assert.deepEqual(settings.choiceOf({ type: "zoomable" }, f), { type: "zoomable", size: 64 }, "the size outlives the rewrite");
    writeFileSync(f, JSON.stringify({ version: 1, summarizer: { primary: haiku, fallback: null }, sizes: { zoomable: 128 }, default: { type: "zoomable", size: 64 } }));
    assert.equal(settings.loadMemorySettings(f).sizes?.zoomable, 128, "a size sizes already names wins");
  });
});

describe("the routes", () => {
  const overseerCalls: string[] = [];
  const app = new Hono();
  registerMemoryRoutes(app, {
    resolvePath: (raw) => (raw && raw.endsWith(".jsonl") && raw.startsWith(agentDir) ? raw : null),
    held: () => undefined,
    overseer: () => ({
      memoryStatus: async () => ({ state: "ready", messages: 0, background: 0 }),
      memorySettingsChanged: async (turnedOn: boolean) => (overseerCalls.push(turnedOn ? "on" : "changed", "switched"), null),
    }),
    readBranch: async () => [],
    sources,
  });
  const req = (method: string, path: string, body?: unknown) =>
    app.request(path, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });

  test("GET /api/settings/memory: the file, its defaults, the backends and the types", async () => {
    const info = await (await req("GET", "/api/settings/memory")).json();
    assert.equal(info.file, settings.memoryFile());
    assert.deepEqual(info.defaults.summarizer.primary, haiku);
    assert.deepEqual(info.backends.map((b: { id: string }) => b.id), ["pi", "claude-code"]);
    assert.deepEqual(info.types.map((t: { id: string }) => t.id), ["uniichat", "zoomable"]);
  });

  test("PUT /api/settings/memory saves the summarizer and sizes, and keeps a stored default and sizes it wasn't sent", async () => {
    settings.saveDefaultMemoryType("zoomable");
    const body: MemorySettings = { version: 1, summarizer: { primary: glm, fallback: haiku }, sizes: { uniichat: 256 } };
    const r = await req("PUT", "/api/settings/memory", body);
    assert.equal(r.status, 200);
    const out = await r.json();
    assert.deepEqual(out.warnings, []);
    const saved = JSON.parse(readFileSync(settings.memoryFile(), "utf8"));
    assert.deepEqual(saved, { version: 1, summarizer: { primary: glm, fallback: haiku }, sizes: { uniichat: 256, zoomable: 32 }, default: { type: "zoomable" } });
    assert.equal((await req("PUT", "/api/settings/memory", { version: 1, summarizer: { primary: glm, fallback: haiku } })).status, 200);
    assert.equal(settings.loadMemorySettings().sizes?.uniichat, 256, "a PUT without sizes keeps them");
    assert.equal((await req("PUT", "/api/settings/memory", { ...body, sizes: { zoomable: 4 } })).status, 400, "under 8 KB");
    assert.equal((await req("PUT", "/api/settings/memory", { version: 1 })).status, 400);
    // No background job on an Antigravity model (agy is never asked for a bare one-off answer), in either slot.
    const agy: WorkerChoice = { backend: "pi", model: "antigravity-cli/gemini-4-neon", effort: "low" };
    for (const summarizer of [{ primary: agy, fallback: haiku }, { primary: glm, fallback: agy }]) {
      const refused = await req("PUT", "/api/settings/memory", { version: 1, summarizer });
      assert.equal(refused.status, 400, JSON.stringify(summarizer));
      assert.match((await refused.json()).error, /Antigravity models don't take background jobs/);
    }
    assert.deepEqual(settings.loadMemorySettings().summarizer, { primary: glm, fallback: haiku }, "a refused save changes nothing");
    assert.equal((await app.request("/api/settings/memory", { method: "PUT", body: "nope" })).status, 400);
  });

  test("the Overseer's switch: on by default (UniiChat, never the chats' saved default, at Settings' size), kept in overseer.json, told to its held chat, 400 on a bad body", async () => {
    const { readOverseerSettings } = await import("../overseer-store");
    // A Zoomable default saved for ordinary chats (an earlier test saves one) never reaches the Overseer.
    settings.saveDefaultMemoryType("zoomable");
    assert.equal(readOverseerSettings().memory, undefined, "no saved choice");
    const dflt = await (await req("GET", "/api/overseer/memory")).json();
    assert.deepEqual([dflt.on, dflt.type, dflt.size], [true, "uniichat", 256], "Settings' UniiChat size");
    assert.deepEqual(dflt.status, { state: "ready", messages: 0, background: 0 }, "on: its held chat's status");
    // Switched off: the setting in force was on, so nothing turns on.
    const off = await (await req("PUT", "/api/overseer/memory", { on: false })).json();
    assert.deepEqual([off.on, off.type, off.size, off.status.state], [false, "uniichat", 256, "off"]);
    assert.deepEqual(overseerCalls.splice(0), ["changed", "switched"]);
    assert.deepEqual(readOverseerSettings().memory, { on: false, type: "uniichat" }, "an explicit off is saved, no size written");
    assert.equal((await (await req("GET", "/api/overseer/memory")).json()).on, false, "and stays off");
    // A type change while off writes the choice and keeps it off.
    const zoom = await (await req("PUT", "/api/overseer/memory", { type: "zoomable" })).json();
    assert.deepEqual([zoom.on, zoom.type, zoom.size], [false, "zoomable", 32], "Settings' zoomable size");
    const on = await (await req("PUT", "/api/overseer/memory", { on: true, type: "uniichat" })).json();
    assert.deepEqual([on.on, on.type, on.size], [true, "uniichat", 256]);
    assert.deepEqual(overseerCalls.splice(0), ["changed", "switched", "on", "switched"], "off to on is the turned-on edge");
    assert.deepEqual(readOverseerSettings().memory, { on: true, type: "uniichat" });
    for (const bad of [{ on: "yes" }, { type: "nope" }, []]) assert.equal((await req("PUT", "/api/overseer/memory", bad)).status, 400, JSON.stringify(bad));
    assert.deepEqual(readOverseerSettings().memory, { on: true, type: "uniichat" }, "a refused write changes nothing");
  });

  test("the Overseer's size is Settings': GET resolves it, a PUT's size is ignored, an older stored size is kept unread", async () => {
    const { readOverseerSettings, writeOverseerSettings } = await import("../overseer-store");
    writeOverseerSettings({ ...readOverseerSettings(), memory: { on: true, type: "zoomable", size: 128 } });
    settings.saveMemorySettings({ ...settings.loadMemorySettings(), sizes: { uniichat: 64, zoomable: 16 } });
    const got = await (await req("GET", "/api/overseer/memory")).json();
    assert.deepEqual([got.type, got.size], ["zoomable", 16], "not overseer.json's 128");
    const r = await req("PUT", "/api/overseer/memory", { size: 256 });
    assert.equal(r.status, 200, "an older client's size pick isn't refused");
    assert.deepEqual([(await r.json()).size], [16]);
    const put = await (await req("PUT", "/api/overseer/memory", { type: "uniichat", size: 8 })).json();
    assert.deepEqual([put.type, put.size], ["uniichat", 64]);
    assert.deepEqual(readOverseerSettings().memory, { on: true, type: "uniichat", size: 128 }, "the old size is kept, never written anew");
  });

  test("a settings save keeps the stored switch, whatever memory its body carries", async () => {
    const { readOverseerSettings, writeOverseerSettings } = await import("../overseer-store");
    const { saveOverseerSettings } = await import("../overseer");
    writeOverseerSettings({ ...readOverseerSettings(), memory: { on: false, type: "zoomable", size: 32 } });
    const body = { ...readOverseerSettings(), memory: { on: true, type: "uniichat", size: 128 }, proactivity: "off" };
    const out = await saveOverseerSettings(body);
    assert.ok(!("error" in out), JSON.stringify(out));
    assert.equal(readOverseerSettings().proactivity, "off");
    assert.deepEqual(readOverseerSettings().memory, { on: false, type: "zoomable", size: 32 });
  });

  test("the Overseer's settings refuse an Antigravity model and keep the one saved (the Overseer never runs on agy)", async () => {
    const { readOverseerSettings } = await import("../overseer-store");
    const { saveOverseerSettings } = await import("../overseer");
    const before = readOverseerSettings().model;
    for (const model of ["antigravity-cli/gemini-4-neon", " antigravity-cli/claude-sonnet-5-5 "]) {
      const out = await saveOverseerSettings({ ...readOverseerSettings(), model });
      assert.ok("error" in out && /doesn't run on Antigravity models/.test(out.error), `${model}: ${JSON.stringify(out)}`);
    }
    assert.equal(readOverseerSettings().model, before);
  });

  test("the outline and open: 400 on a bad path or id/n, 404 when it isn't a session", async () => {
    assert.equal((await req("GET", "/api/memory")).status, 400);
    assert.equal((await req("GET", "/api/memory?path=/etc/x.jsonl")).status, 400);
    assert.equal((await req("GET", `/api/memory?path=${encodeURIComponent(join(agentDir, "nameless.jsonl"))}`)).status, 404);
    const p = encodeURIComponent(join(agentDir, "x.jsonl"));
    for (const q of ["id=1&n=2", "id=0&n=3", "id=-1&n=1", "id=0&n=0"]) assert.equal((await req("GET", `/api/memory/open?path=${p}&${q}`)).status, 400, q);
  });
});

describe("the summarizer's call", () => {
  /** What a fake `claude` saw at spawn time: its argv, and the system prompt file it names (text, mode). */
  interface Seen {
    args: string[];
    file?: string;
    text?: string;
    mode?: number;
  }
  /** A fake `claude` that answers `result`, recording the usage context it ran in (and what it saw). */
  function fakeClaude(result: string, contexts: unknown[], seen: Seen[] = []) {
    return ((_bin: string, args: string[]) => {
      contexts.push(currentUsageContext());
      const at = args.indexOf("--system-prompt-file");
      const file = at >= 0 ? args[at + 1] : undefined;
      seen.push({ args: [...args], ...(file ? { file, text: readFileSync(file, "utf8"), mode: statSync(file).mode & 0o777 } : {}) });
      const child = new EventEmitter() as EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; kill: () => void };
      child.stdin = new PassThrough();
      child.stdout = new PassThrough();
      child.stderr = new PassThrough();
      child.kill = () => {};
      child.stdin.on("finish", () => {
        child.stdout.end(JSON.stringify({ type: "result", is_error: false, result, usage: { input_tokens: 10, output_tokens: 5 } }));
        setImmediate(() => child.emit("close", 0));
      });
      child.stdin.resume();
      return child;
    }) as unknown as typeof import("node:child_process").spawn;
  }
  const call = { system: "guide", prompt: "summarize message 3", sessionId: "s-1", cwd: "/w" };

  test("runs as the chat's own spend with purpose \"memory\", on the primary", async () => {
    const contexts: unknown[] = [];
    const out = await summarize(call, { settings: () => settings.memoryDefaults(), denied: () => null, spawn: fakeClaude("A line.", contexts), agentDir: () => agentDir });
    assert.deepEqual(out, { text: "A line.", model: "claude-haiku-5-5" });
    assert.deepEqual(contexts, [{ owner: "s-1", cwd: "/w", purpose: "memory", kind: "oneshot" }]);
  });

  test("a policy-denied primary falls to the fallback; both denied throws the last reason", async () => {
    const contexts: unknown[] = [];
    const both: MemorySettings = { version: 1, summarizer: { primary: glm, fallback: haiku } };
    const out = await summarize(call, { settings: () => both, denied: (c) => (c.backend === "pi" ? "zai is turned off" : null), spawn: fakeClaude("B.", contexts), agentDir: () => agentDir });
    assert.equal(out.model, "claude-haiku-5-5");
    await assert.rejects(summarize(call, { settings: () => both, denied: () => "turned off", spawn: fakeClaude("x", []), agentDir: () => agentDir }), /turned off/);
  });

  test("the argv: no tools, no settings sources, no session, the effort, and no system prompt text", () => {
    const a = summaryClaudeArgs(haiku);
    assert.equal(a[a.indexOf("--tools") + 1], "");
    assert.equal(a[a.indexOf("--setting-sources") + 1], "");
    assert.ok(a.includes("--no-session-persistence"));
    assert.equal(a[a.indexOf("--effort") + 1], "low");
    assert.ok(!a.includes("--system-prompt") && !a.includes("--append-system-prompt") && !a.includes("--append-system-prompt-file"));
  });

  test("the system prompt goes in a private file that replaces Claude Code's own, removed after the call; no big argument", async () => {
    const seen: Seen[] = [];
    const system = `guide\n${"0+1|a summarized line of the chat. ".repeat(6500)}`; // ~200 KB
    assert.ok(Buffer.byteLength(system) > 200_000);
    const out = await summarize({ ...call, system }, { settings: () => settings.memoryDefaults(), denied: () => null, spawn: fakeClaude("A line.", [], seen), agentDir: () => agentDir });
    assert.equal(out.text, "A line.");
    const [s] = seen;
    assert.ok(s && s.file, "--system-prompt-file names a file");
    assert.equal(s.text, system, "the file holds the call's system prompt, whole");
    assert.equal(s.mode, 0o600, "readable by its owner only");
    assert.ok(!s.args.includes("--system-prompt") && !s.args.includes("--append-system-prompt-file"), "replace, never append");
    assert.ok(s.args.every((x) => Buffer.byteLength(x) <= 64 * 1024), "no argument over 64 KiB");
    assert.equal(existsSync(s.file!), false, "the file is removed after the call");
  });

  test("an argument over 64 KiB fails too-large without starting claude", async () => {
    const { claudeRun } = await import("../decide-llm");
    const { DecisionError } = await import("../decide");
    let spawned = 0;
    const spawn = ((..._a: unknown[]) => {
      spawned++;
      throw new Error("must not spawn");
    }) as unknown as typeof import("node:child_process").spawn;
    const fail = (f: import("../../shared/protocol").DecisionFailure, m: string) => new DecisionError(f, m);
    await assert.rejects(claudeRun(["-p", "--system-prompt", "x".repeat(100_000)], "q", { spawn, agentDir: () => agentDir }, 5_000, fail), (err: unknown) => err instanceof DecisionError && err.failure === "too-large" && /argument too large/.test(err.message));
    assert.equal(spawned, 0);
  });
});
