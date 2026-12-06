// A researched answer: the Claude helper's argv (only WebSearch and WebFetch), its envelope, OpenAI's
// streamed answer, and the one fallback, Claude → OpenAI (a stand-in spawn and fetch; no model runs).
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { accountIdOf, claudeAnswerText, CODEX_RESPONSES_URL, depthAnswer, depthClaudeArgs, openAiAnswer, pickOpenAiModel } from "./depth";

test("the Claude helper may use only WebSearch and WebFetch, none of the user's settings, and keeps no session", () => {
  const a = depthClaudeArgs();
  const after = (flag: string) => a[a.indexOf(flag) + 1];
  assert.equal(after("--tools"), "WebSearch,WebFetch");
  assert.equal(after("--allowedTools"), "WebSearch,WebFetch");
  assert.equal(after("--setting-sources"), "");
  assert.equal(after("--model"), "sonnet");
  for (const flag of ["-p", "--strict-mcp-config", "--no-session-persistence"]) assert.ok(a.includes(flag), flag);
  assert.ok(!a.includes("--dangerously-skip-permissions"));
});

test("Claude's envelope gives its answer or its error", () => {
  assert.equal(claudeAnswerText(JSON.stringify({ is_error: false, result: " The answer. " })), "The answer.");
  assert.throws(() => claudeAnswerText(JSON.stringify({ is_error: true, result: "Claude AI usage limit reached" })), /usage limit/);
  assert.throws(() => claudeAnswerText("not json"), /envelope/);
});

const stream = (events: unknown[]) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
const message = { type: "message", content: [{ type: "output_text", text: "Answer [1].", annotations: [{ type: "url_citation", url: "https://a.example/x?utm_source=openai", title: "A" }, { type: "url_citation", url: "https://a.example/x?utm_source=openai", title: "A" }] }] };

test("OpenAI's streamed answer gives its text and its cited links, each once", () => {
  assert.deepEqual(openAiAnswer(stream([{ type: "response.output_item.done", item: { type: "web_search_call" } }, { type: "response.output_item.done", item: message }])), {
    text: "Answer [1].",
    sources: [{ title: "A", url: "https://a.example/x" }],
  });
  assert.equal(openAiAnswer(stream([{ type: "response.completed", response: { output: [message] } }])).text, "Answer [1].");
  assert.throws(() => openAiAnswer(stream([{ type: "response.failed", response: { error: { message: "quota" } } }])), /quota/);
  assert.throws(() => openAiAnswer(""), /no answer/);
});

test("the ChatGPT account id is read from the login's token; the search model is pi's pick", () => {
  const jwt = `x.${Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "acct-1" } })).toString("base64url")}.y`;
  assert.equal(accountIdOf(jwt), "acct-1");
  assert.equal(accountIdOf("garbage"), undefined);
  assert.equal(pickOpenAiModel(["gpt-6.1", "gpt-6.2-pro", "gpt-6.2-terra", "gpt-6.10"]), "gpt-6.2-terra");
  assert.equal(pickOpenAiModel(["gpt-6.2-pro", "gpt-6.9", "gpt-6.10"]), "gpt-6.10");
});

/** A stand-in `claude`: prints `stdout` and exits, or never answers (`hang`), recording kills. */
function claude(stdout: string | "hang") {
  const kills: string[] = [];
  const spawn = (() => {
    const child = new EventEmitter() as EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; kill: (s: string) => void; pid: number };
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.pid = 1;
    child.kill = (s) => {
      kills.push(s);
      setImmediate(() => child.emit("close", null));
    };
    child.stdin.on("finish", () => {
      if (stdout === "hang") return;
      child.stdout.end(stdout);
      setImmediate(() => child.emit("close", 0));
    });
    return child;
  }) as unknown as typeof import("node:child_process").spawn;
  return { spawn, kills };
}

const openAi = (calls: string[]) =>
  (async (url: string) => {
    calls.push(String(url));
    return new Response(stream([{ type: "response.output_item.done", item: message }]));
  }) as unknown as typeof fetch;

test("Claude answers when it can; OpenAI only when Claude fails or runs out of its share of time, once", async () => {
  const signal = new AbortController().signal;
  const auth = async () => ({ token: "t", model: "gpt-x" });
  const fetched: string[] = [];

  const ok = await depthAnswer("q", signal, 20_000, { claude: { claudeBin: "claude", spawn: claude(JSON.stringify({ result: "From Claude." })).spawn }, openaiAuth: auth, fetch: openAi(fetched) });
  assert.deepEqual(ok, { text: "From Claude.", by: "Claude Code Sonnet" });
  assert.deepEqual(fetched, []);

  const limited = await depthAnswer("q", signal, 20_000, { claude: { claudeBin: "claude", spawn: claude(JSON.stringify({ is_error: true, result: "usage limit reached" })).spawn }, openaiAuth: auth, fetch: openAi(fetched) });
  assert.equal(limited.by, "OpenAI gpt-x");
  assert.match(limited.fellBack ?? "", /usage limit/);
  assert.match(limited.text, /^Answer \[1\]\.\n\nSources:\n- A: https:\/\/a\.example\/x$/);
  assert.deepEqual(fetched, [CODEX_RESPONSES_URL]);

  const hung = claude("hang");
  const slow = await depthAnswer("q", signal, 2_500, { claude: { claudeBin: "claude", spawn: hung.spawn }, openaiAuth: auth, fetch: openAi([]) }, 1_500);
  assert.equal(slow.by, "OpenAI gpt-x");
  assert.deepEqual(hung.kills, ["SIGKILL"], "the hung helper was killed");

  await assert.rejects(
    depthAnswer("q", signal, 20_000, { claude: { claudeBin: "claude", spawn: claude(JSON.stringify({ is_error: true, result: "not logged in" })).spawn }, openaiAuth: async () => null }),
    /Claude Code failed \(.*not logged in.*\), then OpenAI failed \(there is no OpenAI \(ChatGPT\) login on this machine\)/,
  );
});

test("Stop kills the Claude helper and asks nobody else", async () => {
  const hung = claude("hang");
  const stop = new AbortController();
  const fetched: string[] = [];
  const p = depthAnswer("q", stop.signal, 60_000, { claude: { claudeBin: "claude", spawn: hung.spawn }, openaiAuth: async () => ({ token: "t", model: "m" }), fetch: openAi(fetched) });
  setTimeout(() => stop.abort(new Error("stopped by the user")), 20);
  await assert.rejects(p, /stopped by the user/);
  assert.deepEqual(hung.kills, ["SIGKILL"]);
  assert.deepEqual(fetched, []);
});
