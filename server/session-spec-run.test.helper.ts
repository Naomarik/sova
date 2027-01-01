// The Spec tab's full run (§app.subagents-pane/spec-tab-work and its siblings), against a Sova server it is given: an
// invented project ("Harbor", a boat rental) with a spec and a merge queue, and chats that do the work with their own
// tools. Only the model is scripted (session-spec-model.test.helper.ts); every list, draft, report, card, mark and landing
// is made by the product, and what the tab says is read in Chrome. session-spec-run-browser.integration.test.ts runs it on
// a throwaway server; the same code runs on any copy whose agent dir names the scripted model.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Browser, Locator, Page } from "playwright-core";
import type { SessionSpecView } from "../shared/session-spec";
import { authCookieName } from "./auth";
import { lineEntry, readBranch } from "./harness/pi/reader";
import { SPEC_KEPT } from "./harness/state-kinds";
import { stateView } from "./harness/state-view";
import { builtinHelpers } from "../pi-config/extensions/subagents/builtin-profiles.ts";
import { type ModelControl, modelsJson, type Step, VERSION } from "./session-spec-model.test.helper";

const ROOT = resolve(import.meta.dirname, "..");
export const DRAFT_TOOL = join(ROOT, "pi-config/extensions/spec/core/sova-spec-draft.mjs");
export const pid = (name: string) => `§app.boat/${name}`;
const CLAIM = ".sova/spec/claims/app/boat.md";
/** What must never be shown: a path and a chat of nobody here, written into every text the tab shows. */
export const SECRET_PATH = "/home/zoe/boats/plan.md", SECRET_CHAT = "0f0f0f0f-1111-7222-8333-444455556666";
const PROMISES: Record<string, [title: string, body: string]> = {
  deck: ["A boat shows its deck plan", "Every boat's page shows its deck plan."],
  crew: ["Crew are listed by name", "The crew of a trip are listed by name."],
  fuel: ["Fuel is counted in the price", "The price of a trip has its fuel in it."],
  dock: ["A dock can be picked", "The renter picks the dock to start from."],
  lamp: ["A lamp after sunset", "A boat out after sunset has a lamp."],
  mast: ["The mast height is shown", "A boat's page shows the height of its mast."],
  keel: ["The keel depth is shown", "A boat's page shows the depth of its keel."],
  sail: ["Sails are listed", "A boat's page lists its sails."],
  rope: ["Ropes are checked", "Staff check the ropes before a trip."],
  flag: ["Flags mark a closed dock", "A red flag marks a closed dock."],
  helm: ["The helm is shown", "A photo shows the helm."],
  buoy: ["Buoys are on the map", "The map shows every buoy."],
  oars: ["Oars come with a rowboat", "A rowboat comes with its oars."],
  anchor: ["The anchor is checked", "Staff check the anchor before a trip."],
  hull: ["The hull color is shown", "A boat's page shows the color of its hull."],
  tide: ["The tide is shown", "A trip's page shows the tide at its start."],
  wind: ["Wind stops a trip", "Wind over 20 knots stops a trip."],
  moor: ["Moorings are counted", "A dock has 3 moorings."],
  gull: ["Gulls are counted", "Staff count the gulls every morning."],
  ...Object.fromEntries(["swell", "depth", "speed", "price", "heat", "light", "route", "fare", "hours", "guests", "gear", "sound", "shade", "chart", "delay", "radio", "berth", "meal", "stove", "bell", "knot", "horn", "winch", "ferry", "canoe", "clock"].map((n) => [n, [`The ${n} is shown`, plain(n)]])),
};
/** The promises of the runs about differences (session-spec-run-optional.test.helper.ts), all worded alike: as it was, as agreed, as built. */
export function plain(n: string) { return `A trip's page shows its ${n} in words.`; }
export const agreedOf = (n: string) => `A trip's page shows its ${n} in words and in numbers.`;
export const builtOf = (n: string) => `A trip's page shows its ${n} in words only.`;

export async function until(what: string, ok: () => boolean | Promise<boolean>, ms = 20_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 60));
  }
}
const write = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
export function git(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", ...args], { cwd, encoding: "utf8", env: { PATH: process.env.PATH ?? "", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}
export const realPath = (path: string): string => realpathSync(path);
/** The committed project, made at `root`. It has no remote and its queue runs no checks. */
export function harbor(root: string): string {
  write(join(root, ".gitignore"), ".sova/spec/drafts/\n");
  write(join(root, ".sova/project.json"), JSON.stringify({ version: 1, merge: { target: "master", push: false, checks: "none" } }));
  write(join(root, ".sova/spec/manifest.json"), `${JSON.stringify({ formatVersion: 2, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, claims: "records live beside each claim file, in claims/**/*.json" }, null, 2)}\n`);
  write(join(root, CLAIM), `# §app/boat — Boats\n\n${Object.entries(PROMISES).map(([n, [t, b]]) => `## ${pid(n)} — ${t}\n\n${b}\n`).join("\n")}`);
  write(join(root, CLAIM.replace(/md$/, "json")), `${JSON.stringify({ "§app/boat": { kind: "surface" }, ...Object.fromEntries(Object.keys(PROMISES).map((n) => [pid(n), { kind: "behavior", authority: "accepted", evidence: "verified", code: [`src/${n}.ts`], requires: [] }])) }, null, 2)}\n`);
  for (const n of Object.keys(PROMISES)) write(join(root, `src/${n}.ts`), "export const v = 1;\n");
  git(root, "init", "-q", "-b", "master");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "Harbor");
  return realpathSync(root);
}

/** The agent dir's files that keep everything a server runs on the scripted model: every setting that can pick a model names
 * it, what works by itself is off, and the model policy refuses every other provider. */
export function agentFiles(modelPort: number): Record<string, unknown> {
  const mine = { backend: "pi", model: "mock/m1", effort: "off" }, slot = { primary: mine, fallback: null };
  const profile = JSON.parse(JSON.stringify(builtinHelpers("claude")), (_key, v) => (v && typeof v === "object" && "backend" in v ? mine : v));
  return {
    "models.json": JSON.parse(modelsJson(modelPort)),
    "settings.json": { defaultProvider: "mock", defaultModel: "m1", enableInstallTelemetry: false },
    "sova/defaults.json": { model: "mock/m1" },
    "model-policy.json": { version: 1, disabledProviders: OTHER_PROVIDERS, disabledModels: [], subagentDisabledProviders: OTHER_PROVIDERS, subagentDisabledModels: [] },
    // Helpers, teams and the spec writer.
    "subagent-profiles.json": { version: 1, profiles: [{ ...profile, id: "stand-in", name: "Stand-in" }] },
    "subagent-profiles-default.json": { version: 1, default: "stand-in" },
    "mode-delegate.json": { version: 1, profiles: { planning: slot, investigation: slot, routine: slot, complex: slot } },
    "team-defaults.json": { version: 1, coordinator: { role: "coordinator", ...slot, instructions: "" }, handover: { retireTimeoutMinutes: 10 },
      monitor: { role: "monitor", ...slot, contextPct: 60, everyMinutes: 10, usage: { enabled: false, pausePct: 90, resumeMarginMinutes: 5 }, instructions: "" } },
    "mode-spec.json": { version: 1, writer: null },
    // Titles, summaries, memory, decisions, pictures.
    "topic-outline.json": { summarizers: [{ backend: "pi", model: "mock/m1" }], trigger: { debounceMs: 0, minNewMessages: Number.MAX_SAFE_INTEGER } },
    "sova/session-titles-settings.json": { version: 1, enabled: false, intervalMinutes: 5, quietMinutes: 5, ...slot },
    "mode-memory.json": { version: 1, summarizer: slot, sizes: { uniichat: 128, zoomable: 32 } },
    "sova/decisions.json": { version: 1, jev: { enabled: false }, fallback: null, features: { attention: false, tags: false }, exclusions: [], neverSendTui: false },
    "vision-delegate.json": { fallbacks: ["mock/m1"] },
    "sova/overseer.json": { version: 1, model: "mock/m1", explorer: mine, memory: { on: false, type: "uniichat", size: 128 } },
  };
}
/** Every provider a worker, a chat or Sova itself could otherwise ask. A new one is found by `realModels`. */
const OTHER_PROVIDERS = ["anthropic", "antigravity", "claude-code", "claude-code-cli", "cursor", "deepseek", "fireworks", "gemini", "google", "groq", "mistral", "ollama", "ollama-cloud", "openai", "openai-codex", "openrouter", "xai", "zai"];

/** What the server in front of us would ask that isn't the scripted model, by name: nothing may be sent while there is any.
 * It asks the server what is in effect, so files copied wrong, or written anew by a start, show too. Sends no prompt. */
export async function realModels(t: Pick<Target, "base" | "token">, projectRoot?: string): Promise<string[]> {
  const found: string[] = [], get = (path: string) => call<any>(t, "GET", path);
  /** Each model a settings answer names, but for what it only offers or would fall back to when unset. */
  const walk = (what: string, v: unknown): void => {
    if (Array.isArray(v)) return v.forEach((x, i) => walk(`${what}[${i}]`, x));
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      if (k === "backend" && x !== "pi") found.push(`${what}: ${String(x)}`);
      if ((k === "model" || k === "picked") && typeof x === "string" && x && x !== "mock/m1") found.push(`${what}: ${x}`);
      else walk(`${what}.${k}`, x);
    }
  };
  walk("helper profiles", (await get("/api/settings/subagents")).settings);
  const profiles = await get("/api/profiles");
  if (profiles.defaultProfile?.id !== "stand-in") found.push(`default profile: ${profiles.defaultProfile?.id ?? "none"}`);
  for (const [what, path] of [["delegate", "delegate"], ["team defaults", "team"], ["spec writer", "spec"], ["session titles", "session-titles"], ["summary line", "summarizer"], ["memory", "memory"], ["decisions", "decisions"], ["Overseer", "overseer"]] as const)
    walk(what, (await get(`/api/settings/${path}`)).settings);
  if ((await get("/api/settings/session-titles")).settings.enabled) found.push("session titles: on");
  const decisions = await get("/api/settings/decisions");
  if (decisions.settings.jev.enabled || decisions.chain?.ready) found.push("decisions: on");
  if ((await get("/api/overseer/memory")).on) found.push("Overseer memory: on");
  walk("organizations' assistant", { model: (await get("/api/baton/settings")).assistant ?? "" });
  if (projectRoot) {
    const { projects } = await get("/api/projects"), id = projects.find((p: { root: string }) => p.root === projectRoot)?.id;
    if (id) { const s = await get(`/api/merge-queue/projects/${id}/settings`); walk("the merge queue's review", s.review?.model); walk("the merge thread", s.thread?.model); }
  }
  // Whatever a setting we don't know of says: nothing but the scripted model may be asked at all.
  const policy = await get("/api/settings/models"), off = (list: string[], name: string) => list.some((x) => x.toLowerCase() === name.toLowerCase());
  for (const provider of new Set<string>((await get("/api/models")).map((m: { provider: string }) => m.provider))) {
    if (provider !== "mock" && !(off(policy.disabledProviders, provider) && off(policy.subagentDisabledProviders, provider))) found.push(`provider not switched off: ${provider}`);
  }
  for (const provider of ["claude-code", "antigravity"]) if (!off(policy.disabledProviders, provider)) found.push(`provider not switched off: ${provider}`);
  return [...new Set(found)];
}
/** Any other model on record in a chat's or worker's file: what it was set to, and what answered. */
export function otherModels(text: string): string[] {
  const found = new Set<string>();
  for (const line of text.split("\n")) {
    const e = lineEntry(line) as Record<string, any> | null;
    if (!e) continue;
    if (e.kind === "setting" && e.what === "model" && (e.provider !== "mock" || e.modelId !== "m1")) found.add(`${e.provider}/${e.modelId}`);
    if (e.kind === "assistant" && e.provider && (e.provider !== "mock" || e.model !== "m1")) found.add(`${e.provider}/${e.model}`);
    // A worker's own backend, in the chat's records and in what a tool answered of it; never in what someone wrote.
    for (const m of JSON.stringify([e.data ?? null, e.details ?? null]).matchAll(/"backend":"(?!pi")([\w-]+)"/g)) found.add(m[1]!);
  }
  return [...found];
}

/** The server under test, the scripted model it was given, and the project. */
export interface Target { base: string; token: string; agentDir: string; project: string; model: ModelControl; browser: Browser; shot?(page: Page, name: string): Promise<void>; log?(line: string): void }

export async function call<T = unknown>(t: Pick<Target, "base" | "token">, method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(`${t.base}${path}`, { method, headers: { "x-sova-token": t.token, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await r.text();
  assert.ok(r.ok, `${method} ${path}: ${r.status} ${text.slice(0, 2000)}`);
  return (text ? JSON.parse(text) : undefined) as T;
}
/** The project in Sova's list, so its queue serves it. */
export async function list(t: Target) {
  await call(t, "POST", "/api/projects", { root: t.project, name: "Harbor", origin: "folder" });
  const served = join(t.agentDir, "sova", "merge-served.json");
  await until("the queue serves the project", () => existsSync(served) && readFileSync(served, "utf8").includes(JSON.stringify(t.project)), 40_000);
}

type Line = { id?: string; message?: { role: string; content: unknown; toolName?: string; isError?: boolean; details?: Record<string, any> } };
/** A step made only once the chat is there: from what its tools answered before it, or from the id of the message it answers. */
export type Late = (turn: string) => Step;
/** One chat, spoken to as its page speaks. */
export class LiveChat {
  private turn = 0;
  /** What a tool may refuse in this chat, where the refusal itself is the point. */
  refusals: RegExp[] = [];
  constructor(readonly t: Target, readonly path: string) {}
  static async start(t: Target, cwd: string, minorModes: string[]): Promise<LiveChat> {
    const { path } = await call<{ path: string }>(t, "POST", "/api/sessions", { cwd });
    await call(t, "POST", `/api/mode?path=${encodeURIComponent(path)}`, { mode: "normal", minorModes });
    const chat = new LiveChat(t, path);
    // Before a word is sent: the chat stands on the scripted model.
    assert.ok(/"modelId":"m1"/.test(chat.text()) && !otherModels(chat.text()).length, `a new chat stands on another model: ${otherModels(chat.text())}`);
    return chat;
  }
  text() { return readFileSync(this.path, "utf8"); }
  lines(): Line[] { return this.text().split("\n").flatMap((l) => { try { return [JSON.parse(l) as Line]; } catch { return []; } }); }
  get id(): string { return JSON.parse(this.text().split("\n")[0]!).id; }
  /** Say `text`, and play `steps` as the answer. Answers the message's own id in the chat, at the turn's end unless `wait` is false. */
  async say(text: string, steps: (Step | Late)[], o: { wait?: boolean } = {}): Promise<string> {
    const { name, tag, ends } = await this.answers(steps);
    await call(this.t, "POST", "/api/sessions/prompt", { path: this.path, text: `${text} ${tag}` });
    const mine = () => this.lines().find((l) => l.message?.role === "user" && JSON.stringify(l.message.content).includes(tag));
    await until(`${name} is in the chat`, () => !!mine(), 60_000);
    const over = ends();
    if (o.wait !== false) await over;
    else over.catch(() => {});
    return mine()!.id!;
  }
  /** Play `steps` as the answer to the message that will hold `tag`: the user's own, or a worker's last words, which wake the
   * chat as a real one is woken. `ends`: the turn's end, every late step made in its time. */
  async answers(steps: (Step | Late)[]): Promise<{ name: string; tag: string; ends(): Promise<void> }> {
    const name = `t${++this.turn}-${this.path.slice(-12, -6)}`, tag = `[[run ${name}]]`, now = steps.map((s, i): Step => (typeof s === "function" ? { hold: `${name}-${i}`, then: { say: "Not made." } } : s));
    await this.t.model.script(name, now);
    const had = this.times(now);
    return { name, tag, ends: async () => {
      for (const [i, late] of steps.entries()) if (typeof late === "function") {
        const turn = () => { const all = this.lines(), at = all.findIndex((l) => l.message?.role !== "assistant" && l.message?.role !== "toolResult" && JSON.stringify(l).includes(tag)); return at < 0 ? undefined : { id: all[at]!.id!, done: all.slice(at).filter((l) => l.message?.role === "toolResult").length }; };
        await until(`step ${i} of ${name}`, () => (turn()?.done ?? -1) >= i, 60_000).catch((e: Error) => { throw new Error(`${e.message}\nlast: ${JSON.stringify(this.lines().slice(-4)).slice(0, 3000)}`); });
        now[i] = late(turn()!.id);
        await this.t.model.script(name, now);
        await this.t.model.go(`${name}-${i}`);
      }
      await this.said(now, had);
    } };
  }
  private last(steps: Step[]): string {
    let end = steps.at(-1)!;
    while ("hold" in end) end = end.then;
    assert.ok("say" in end, "a script ends in words");
    return JSON.stringify(end.say).slice(1, -1);
  }
  /** How often the chat has said the script's last words. */
  private times(steps: Step[]): number {
    const words = this.last(steps);
    return this.lines().filter((l) => l.message?.role === "assistant" && JSON.stringify(l.message.content).includes(words)).length;
  }
  /** The script's last words are in the chat, once more than it `had` them: a chat says the same words in several turns. */
  async said(steps: Step[], had = 0) {
    const words = this.last(steps);
    await until(`the chat says "${words.slice(0, 40)}"`, () => this.times(steps) > had, 90_000)
      .catch(async (e: Error) => { throw new Error(`${e.message}\nlast: ${JSON.stringify(this.lines().slice(-5)).slice(0, 4000)}\nmissing tools: ${(await this.t.model.state()).missing.join("; ")}`); });
    const refused = this.lines().filter((l) => l.message?.role === "toolResult" && l.message.isError && !this.refusals.some((r) => r.test(JSON.stringify(l.message!.content))));
    assert.deepEqual(refused.map((l) => JSON.stringify(l.message!.content).slice(0, 600)), [], "no tool refused a call");
  }
  results(tool: string) { return this.lines().flatMap((l) => (l.message?.role === "toolResult" && l.message.toolName === tool ? [{ id: l.id!, details: l.message.details }] : [])); }
  /** What was kept of its lists, one per record. */
  async kept() { return stateView(await readBranch(this.path)).list(SPEC_KEPT).map((r) => r.data); }
  view() { return call<Extract<SessionSpecView, { read: "ok" }>>(this.t, "GET", `/api/sessions/spec?path=${encodeURIComponent(this.path)}`); }
}

export const bash = (command: string): Step => ({ call: "bash", args: { command } });
export const says = (text: string): Step => ({ say: text });
const puts = (path: string, content: string): Step => ({ call: "write", args: { path, content } });
export const NOT_SETTLED = (what: string) => `It was agreed that ${what}; this is not settled yet.`;

/** The Land button's own request, from a page of the user's. */
export async function landing(page: Page, tree: string) {
  const answer = await page.evaluate(async (checkout) => {
    const r = await fetch("/api/project-services/merge.add", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ checkout }) });
    return { status: r.status, text: await r.text() };
  }, tree);
  assert.ok(answer.status === 200 && JSON.parse(answer.text).ok, answer.text);
}

/** A piece of work with an agreed list, act by act, as a chat with Spec on does it. */
export class Work {
  tree = "";
  /** Its draft's name. */
  draft = "rules";
  /** The ids of the user's own messages, by what they said. */
  replies = { ask: "", blue: "" };
  constructor(readonly chat: LiveChat, readonly name: string) {}
  get root() { return this.chat.t.project; }
  get branch() { return `feat/${this.name}`; }
  get dir() { return join(this.tree, ".sova/spec/drafts", this.draft); }
  /** Files of the draft written by a shell command: no edit or write tool sees them. */
  shellWrites(files: Record<string, string>): Step {
    return bash(Object.entries(files).map(([rel, content]) => `mkdir -p "$(dirname ${JSON.stringify(join(this.dir, rel))})" && cat > ${JSON.stringify(join(this.dir, rel))} <<'WRITTEN'\n${content.replace(/\n$/, "")}\nWRITTEN`).join("\n"));
  }
  /** Promises changed as a real writer does it: a script in the shell, over the claim file and its records. `to`: the whole new
   * wording, or null for a promise that goes. `area`: the claim file, boat unless said. */
  shellEdits(changes: Record<string, { title: string; body: string } | null>, area = "boat"): Step {
    const file = JSON.stringify(join(this.dir, "spec/claims/app", area));
    return bash(`node - <<'WRITTEN'
const { readFileSync, writeFileSync } = require("node:fs"), file = ${file}, changes = ${JSON.stringify(Object.fromEntries(Object.entries(changes).map(([n, to]) => [`§app.${area}/${n}`, to && { ...to, code: `src/${n}.ts` }])))};
let text = readFileSync(file + ".md", "utf8"); const records = JSON.parse(readFileSync(file + ".json", "utf8"));
for (const [id, to] of Object.entries(changes)) {
  const from = text.indexOf("## " + id + " "), next = from < 0 ? -1 : text.indexOf("\\n## ", from + 1), end = next < 0 ? text.length : next + 1;
  const now = to ? "## " + id + " — " + to.title + "\\n\\n" + to.body + "\\n\\n" : "";
  text = from < 0 ? text.trimEnd() + "\\n\\n" + now : text.slice(0, from) + now + text.slice(end);
  if (!to) delete records[id]; else records[id] ??= { kind: "behavior", authority: "accepted", evidence: "verified", code: [to.code], requires: [] };
}
writeFileSync(file + ".md", text.trimEnd() + "\\n"); writeFileSync(file + ".json", JSON.stringify(records, null, 2) + "\\n");
WRITTEN`);
  }
  draftTool(command: string, ...args: string[]) { return bash(`node ${JSON.stringify(DRAFT_TOOL)} ${command} ${this.draft} ${args.map((a) => `'${a.replaceAll("'", "'\\''")}'`).join(" ")} --root ${JSON.stringify(this.tree)} --write`); }

  async start() {
    this.replies.ask = await this.chat.say("Boats need better rules. Show the deck plan and list the crew.", [{ call: "worktree", args: { action: "create", name: this.name } }, says("The worktree is there. Which color for the headings?")]);
    this.tree = git(this.root, "worktree", "list", "--porcelain").split("\n").find((l) => l.startsWith("worktree ") && l.endsWith(`-${this.name}`))!.slice("worktree ".length);
    this.replies.blue = await this.chat.say("Blue headings, and first names only.", [this.draftTool("new"), says("Blue it is. The draft is open.")]);
  }
  list(needs = "") {
    return `Replies are message ids in chat ${this.chat.id}.

- A1. You said (${this.replies.ask}): "Show the deck plan" from ${SECRET_PATH}, as in chat ${SECRET_CHAT}.
- A2. You accepted (${this.replies.blue}, "Blue headings", to my question): every heading is blue.
- ~~A3. You said (${this.replies.ask}): "list the crew" with full names.~~ (replaced by A4)
- A4. You said (${this.replies.blue}): "first names only".

Left to us (${this.replies.blue}): the order of the crew, see ${SECRET_PATH}.
${needs ? `\nNeeds you: ${needs}\n` : ""}`;
  }
  writeList(needs = "") { return this.chat.say("Write down what we agreed.", [puts(join(this.dir, "agreed.md"), this.list(needs)), says(`The list is written${needs ? ", with one thing left to ask" : ""}.`)]); }
  /** An edit of a promise in the draft, by the edit tool, which records the change. */
  edit(from: string, to: string): Step { return { call: "edit", args: { path: join(this.dir, "spec/claims/app/boat.md"), edits: [{ oldText: from, newText: to }] } }; }
  promises() {
    return this.chat.say("Write the promises.", [
      this.edit("Every boat's page shows its deck plan.", "Every boat's page shows its deck plan at the top."),
      this.edit("The crew of a trip are listed by name.", "The crew of a trip are listed by first name."),
      this.edit("The price of a trip has its fuel in it.", "The price of a trip has its fuel in it, on a line of its own."),
      this.draftTool("first-wording"),
      this.edit("listed by first name.", "listed by first name, the captain first."),
      says("The promises are written."),
    ]);
  }
  code(names: string[], message: string) {
    return bash(`cd ${JSON.stringify(this.tree)} && for n in ${names.join(" ")}; do echo 'export const v = 2;' > src/$n.ts; done && git add src && git -c user.name=Fixture -c user.email=fixture@example.invalid commit -q -m '${message}'`);
  }
  report(name: string, promise: string, met: string) {
    return puts(join(this.dir, `reports/${name.replace(/ /g, "-")}.md`), `# Report: ${name}\n\n## ${pid(promise)}\n\n**Part**: all of it.\n**Built**: src/${promise}.ts, from ${SECRET_PATH} and 2026-12-30T09-33-07-057Z_${SECRET_CHAT}.jsonl\n**Met**: ${met}\n**Chose**: nothing.\n`);
  }
  division(lines: Record<string, string>) { return puts(join(this.dir, "reports/division.md"), `# Division\n\nFrom ${SECRET_PATH}.\n\n${Object.entries(lines).map(([n, who]) => `- ${pid(n)} — ${who}`).join("\n")}\n`); }
  check() { return puts(join(this.dir, "reports/check.md"), `# Check of the boat rules\n\nMatches 0 of 3 promises, read in ${SECRET_PATH} (${SECRET_CHAT}).\n\n- The crew list shows full names.\n- Fuel is only in the total.\n- The plan is at the bottom.\n`); }
  /** The card of differences: one question for each promise. Without `mark`, an ordinary alignment about the same. */
  card(differ: Record<string, [topic: string, ask: string]>, mark = true): Step {
    const names = Object.keys(differ), n = names.length;
    // The first one's answer goes on its promise, and the draft tool keeps no path there.
    const questions = names.map((name, i) => ({ topic: differ[name]![0], ask: i ? `${differ[name]![1]} See ${SECRET_PATH}.` : differ[name]![1], spec: pid(name),
      options: [{ label: "Keep it as built", tradeoff: `Nothing more is done in ${SECRET_PATH}.` }, { label: "Change it to what we agreed", tradeoff: "One more round of work." }], recommendation: { choice: "Change it to what we agreed", why: "It is a small change." } }));
    return { call: "align", args: { ops: [{ op: "create", title: mark ? `${n} places where this work differs from what you agreed` : "How the boats should look", summary: `Matches 0 of ${n} agreed promises.`, ...(mark ? { differences: this.draft } : {}), questions }] } };
  }
  answer(q: string, decision: string): Step { return { call: "align", args: { ops: [{ op: "decide", q, decision, basis: "stated" }] } }; }
  /** The answer to `q` as the go-ahead writes it on its promise. */
  recorded(q: string): Step {
    const doc = this.chat.results("align").at(-1)!.details!.doc as { questions: { id: string; decision: Record<string, unknown> & { text: string; target: string } }[] };
    const { text, ...decision } = doc.questions.find((x) => x.id === q)!.decision;
    return this.draftTool("decision", "--id", decision.target, "--from-align", JSON.stringify({ spec: decision.target, decision: { ...decision, statement: text } }));
  }
  private lines = 4;
  /** A line on the list for a decision, citing the message that made it. */
  listed(words: string): Late { return (turn) => ({ call: "edit", args: { path: join(this.dir, "agreed.md"), edits: [{ oldText: "\nLeft to us (", newText: `- A${++this.lines}. You accepted (${turn}, "${words}"): ${words}.\n\nLeft to us (` }] } }); }
  private review(name: string, args: Record<string, unknown>): Step { return { call: "spec_review", args: { id: pid(name), draft: this.draft, root: this.tree, ...args } }; }
  /** The chat's word for a version it made by shell: only then is that version its own on record. */
  attests(name: string, reason = "The user kept it as built."): Step { return this.review(name, { outcome: "intent", authored: true, reason }); }
  /** Each promise compared with its code by the review tool, as spec/WRITING.md asks: begun, then reported with the version that
   * gave. */
  finds(names: string[], outcome: "unchanged" | "updated" | "stale" | "disagreement", reason: string): Step[] {
    return names.flatMap((n) => [this.review(n, { outcome: "begin" }), this.review(n, { outcome, version: VERSION, reason })]);
  }
  /** The same by who has just reworded them, with why. */
  compares(names: string[], outcome: Parameters<Work["finds"]>[1], reason: string): Step[] {
    return names.flatMap((n) => [this.attests(n, reason), ...this.finds([n], outcome, reason)]);
  }
  notes(names: string[]) { return names.map((n) => this.draftTool("evidence", "--id", pid(n), "--by", "the chat", "--verification", "Read its code.", "--note")); }
  done(unchecked?: string): Step { return { call: "worktree", args: { action: "done", path: this.tree, ...(unchecked ? { unchecked } : {}) } }; }

  /** Landed by the project's own queue; `has`: words master then holds, in that claim file. */
  async land(page: Page, has: string, claims = CLAIM) {
    await landing(page, this.tree);
    await until("the queue landed it", () => git(this.root, "show", `master:${claims}`).includes(has), 90_000).catch(async (e: Error) => {
      throw new Error(`${e.message}\n${JSON.stringify(await call(this.chat.t, "POST", "/api/project-services/merge.status", { project: this.root })).slice(0, 4000)}`);
    });
  }
  /** As a clean-up leaves it: the folder and its draft are gone. */
  remove() { git(this.root, "worktree", "remove", "--force", this.tree); }
}

// ---------------------------------------------------------------- the page

export const text = async (l: Locator) => (await l.innerText()).replace(/\s+/g, " ").trim();
/** The Spec tab of one chat, open in a page of the user's. Nothing here presses Refresh. */
export class Tab {
  errors: string[] = [];
  /** Every request for the tab's data, as its query. */
  reads: string[] = [];
  private constructor(readonly page: Page, readonly t: Target) {}
  static async open(t: Target, path: string, o: { width?: number; theme?: "dark" | "light"; height?: number } = {}): Promise<Tab> {
    const width = o.width ?? 1440, phone = width < 768;
    const ctx = await t.browser.newContext({ viewport: { width, height: o.height ?? (phone ? 844 : 1000) }, hasTouch: phone, isMobile: phone, reducedMotion: "reduce", serviceWorkers: "block", colorScheme: o.theme ?? "dark" });
    await ctx.addCookies([{ name: authCookieName(t.agentDir), value: t.token, url: t.base }]);
    const page = await ctx.newPage(), tab = new Tab(page, t);
    page.on("pageerror", (e) => tab.errors.push(e.message));
    page.on("request", (r) => { const u = new URL(r.url()); if (u.pathname === "/api/sessions/spec") tab.reads.push(u.search); });
    page.setDefaultTimeout(15_000);
    await page.goto(`${t.base}/#/s/${encodeURIComponent(path)}`);
    await page.locator(".entry").first().waitFor({ timeout: 40_000 });
    if (o.theme === "light") await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
    await tab.pane();
    return tab;
  }
  async pane() {
    if (!(await this.page.locator("#session-pane .session-tabs").count())) await this.page.locator(".session-details-open:visible").first().click();
    await this.page.locator("#session-tab-spec").click();
    await until("the tab is read", async () => ["ok", "not-read", "error"].includes((await this.root.getAttribute("data-spec-session-state").catch(() => null)) ?? ""));
  }
  get root() { return this.page.locator("#session-spec"); }
  get optional() { return this.root.locator(".spec-optional"); }
  get left() { return this.root.locator(".spec-left"); }
  section(key: string) { return this.root.locator(`[data-section="${key}"]`); }
  row(name: string) { return this.root.locator(`article[data-promise="${pid(name)}"]`).first(); }
  need(title: string) { return this.root.locator(".spec-needs li").filter({ hasText: title }); }
  sentence() { return text(this.root.locator(".spec-say").first()); }
  async sentenceIs(want: string, ms = 20_000) {
    let got = "";
    await until(want, async () => (got = await this.sentence().catch(() => "")) === want, ms).catch(() => assert.equal(got, want));
  }
  /** Open a section, by its head. */
  async unfold(key: string) {
    const head = this.section(key).locator(".spec-fold").first();
    if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
    await until(`${key} is read`, async () => !(await this.section(key).locator('[aria-busy="true"]').count()));
    return this.section(key);
  }
  meta(key: string) { return text(this.section(key).locator(".spec-section-meta")); }
  /** Read the tab again now, for a change on disk that nothing tells the page of. */
  async refresh() {
    const idle = async () => (await this.root.getAttribute("aria-busy")) !== "true";
    await until("nothing is being read", idle);
    const had = this.reads.length;
    await this.root.getByRole("button", { name: "Refresh" }).click();
    // What it answers is on the page before anything is looked at: most of it reads as before.
    await until("it is read again", async () => this.reads.length > had && (await idle()));
  }
  /** This block's own dots, one word each: "agreed done", …; the optional ones too. */
  dots(): Promise<string[]> {
    return this.root.locator(".spec-steps:not([data-earlier]) .spec-steps-head i[data-dot]").evaluateAll((els) => els.map((el) => `${el.getAttribute("data-dot")} ${el.getAttribute("data-step-state")}`));
  }
  /** The steps that are ticked: a clean-up takes none of them away. What was only owed goes with the folder. */
  async ticked() { return (await this.dots()).filter((d) => d.endsWith(" done")); }
  async steps(): Promise<Record<string, string>> {
    // This block's own line: earlier work of the same name has one above it.
    const own = this.root.locator(".spec-steps:not([data-earlier])"), head = own.locator(".spec-steps-head");
    if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
    return Object.fromEntries(await own.locator(".spec-step-list li").evaluateAll((els) => els.map((el) => [el.getAttribute("data-step")!, `${el.getAttribute("data-step-state")}: ${(el.querySelector(".spec-step-fact") as HTMLElement).innerText}`])));
  }
  /** Press a button that goes to a place in the chat, and see that place, marked and on screen. */
  async lands(button: Locator, on: RegExp) {
    // Just after a turn's end its card is still drawn without the id of its row, and nothing could find it.
    await until("each card on the page has its row's id", () => this.page.evaluate(() => [...document.querySelectorAll("#transcript article.align-doc")].every((el) => el.closest("[data-entry]"))), 30_000);
    // Nor is a message there before the page has read its row; one far up may never be drawn before the jump.
    await until("the place is on the page", async () => on.test(await this.page.locator("#transcript").innerText()), 10_000).catch(() => {});
    await button.click();
    await until(`it lands on ${on}`, async () => (await this.page.locator(".entry-jumped").allInnerTexts()).some((x) => on.test(x)));
    assert.equal(await this.page.locator(".entry-jumped").first().evaluate((el) => { const b = el.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; }), true, "on screen");
    await until("its mark goes", async () => !(await this.page.locator(".entry-jumped").count()));
  }
  async shot(name: string) { await this.t.shot?.(this.page, name); }
  async close() {
    assert.deepEqual(this.errors, [], "no error on the page");
    await this.page.context().close();
  }
}

/** Every answer the tab can ask for: the view, each row's detail, each part. Neither secret is in any, nor a local path or id. */
export async function nothingPrivate(chat: LiveChat) {
  const view = await chat.view(), at = `/api/sessions/spec?path=${encodeURIComponent(chat.path)}`, all: [string, unknown][] = [["the view", view]];
  for (const g of view.groups) {
    for (const r of g.rows) all.push([`the detail of ${r.id}`, await call(chat.t, "GET", `${at}&detail=${r.key}`)]);
    for (const w of g.works ?? []) {
      for (const part of ["agreed", "division", "check", "summary", "differing"]) all.push([part, await call(chat.t, "GET", `${at}&part=${part}&work=${w.key}`)]);
      for (const e of w.earlier ?? []) for (const part of ["agreed", "differing"]) all.push([`${part} of the earlier work`, await call(chat.t, "GET", `${at}&part=${part}&work=${e.key}`)]);
      for (const key of [...(w.review?.lines.open ?? []).map((l) => l.key), w.review?.journey.key]) if (key) all.push(["a review", await call(chat.t, "GET", `${at}&part=review&work=${w.key}&subject=${key}`)]);
      for (const r of w.reports) all.push([`the report of ${r.name}`, await call(chat.t, "GET", `${at}&part=report&work=${w.key}&report=${r.key}`)]);
    }
  }
  for (const [what, answer] of all) for (const secret of ["/home/zoe", "zoe/boats", SECRET_CHAT, SECRET_CHAT.slice(9), chat.id, chat.t.project, chat.t.agentDir]) {
    const wire = JSON.stringify(answer), i = wire.indexOf(secret);
    assert.equal(i, -1, `${what} holds ${secret}: …${wire.slice(Math.max(0, i - 80), i + 80)}…`);
  }
  return all.length;
}
