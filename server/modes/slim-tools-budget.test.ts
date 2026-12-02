// Run: pnpm test server/modes/slim-tools-budget.test.ts. Slim tools' size budget: a default chat with the setting on
// (Delegate with align, spec and vis, Adversarial review on, Visuals on) carries at most SLIM_TOOLS_BUDGET tokens of
// tool declarations and system prompt in its first request, counted as the A/B campaign counts them
// (playbooks/ab-cycle/scripts/tokens.mjs over a copy's GET /api/sessions/context-view, server/context-tab.ts):
// characters / 3 of each tool as JSON {name, description, parameters}, plus characters / 3 of the mode text and the
// prompt's other sections (preamble, tool list, rules, docs, working folder; the instruction files and the skills
// listing are reported beside, never added), plus WEB_ACCESS_TOKENS for the web-access extension's four tools, which a
// real chat carries and this process doesn't load. Each count rounded as tokens.mjs rounds it.
// Read from a real chat in this process (the modes recorder's harness: the chat manager, the real pi runtime, a
// scripted model) with the extensions a default install links beside subagents (worktrees, show-changes, wake-nudge);
// lookbook and background_job, which a chat in its own process gets from the server (server/chat-handle.ts
// servedToolsFor), are added from that declaration, with the tool-list line and guidelines pi adds for them. Set up as
// the campaign's copies are (its helper profiles and spec writer on its test model), with the paths that differ by
// checkout (the working folder, the chats' code the mode text points into, the pi docs' package folder) counted at the
// campaign copy's lengths. At fbf084e08 it gave the campaign's own measure exactly (20,217). A throwaway agent dir
// (harness.fixture); ~/.pi is never read.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";

const h = await import("./tests/harness.fixture");
const { servedToolsFor } = await import("../chat-handle");

/** A default install's extensions beside subagents, which the harness links on its own. */
const DEFAULT_EXTENSIONS = ["worktrees", "show-changes", "wake-nudge.ts"].map((name) => join(h.REPO, "pi-config/extensions", name));
/** The served tools a chat in its own process declares that this process doesn't register (Create's sova_settings aside). */
const SERVED_ONLY = new Set(["lookbook", "background_job"]);

after(async () => {
  await h.cm.disposeAllChats();
});

/** The most a default chat with Slim tools on may carry, by the campaign's count. Raise it only on the user's word. */
const SLIM_TOOLS_BUDGET = 20_000;
/** web_search, fetch_content, get_search_content and source_check in a real default chat's context view. */
const WEB_ACCESS_TOKENS = 2_700;
/** The campaign's test model, which its copies' subagent profile gives every helper and the spec writer (the mode text names them). */
const CAMPAIGN_MODEL = { primary: { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash:1017", effort: "high" }, fallback: null };
/** The lengths of the campaign copy's paths, which differ by checkout: its working folder (<worktrees>/sova-ab-slim-tools-fold),
    its chats' code (<copy>/.agent/sova/chats/code/<commit>), where the mode text points for the vis syntax, and its
    dependencies (<copy>/.agent/sova/chats/code/deps/<hash>), whose node_modules the pi docs section names three times. */
const CAMPAIGN_CWD_CHARS = 57;
const CAMPAIGN_CODE_CHARS = 121;
const CAMPAIGN_DEPS_CHARS = 102;

type Decl = { name: string; description?: string; parameters?: unknown; promptSnippet?: string; promptGuidelines?: string[] };
type SystemMessage = { role: string; toolsAdded?: Decl[]; toolsRemoved?: { name: string }[]; sections?: Record<string, string | null> };

/** The first request of a default chat on the given Slim tools value: its tools and its system prompt by section. */
async function firstRequest(slimTools: "off" | "fold"): Promise<{ tools: Map<string, Decl>; sections: Record<string, string> }> {
  const sova = join(h.agentDir, "sova");
  mkdirSync(sova, { recursive: true });
  writeFileSync(join(sova, "settings.json"), JSON.stringify({ version: 1, alignment: { review: true }, experimental: { slimTools } }));
  writeFileSync(join(h.agentDir, "mode-align.json"), JSON.stringify({ version: 1, style: "pm", visuals: true, eagerness: "careful" }));
  const delegate = Object.fromEntries(["planning", "investigation", "routine", "complex"].map((p) => [p, CAMPAIGN_MODEL]));
  const bench = { id: "bench", name: "Bench", delegate, teams: null, members: null, specWriter: CAMPAIGN_MODEL, reviewer: CAMPAIGN_MODEL };
  writeFileSync(join(h.agentDir, "subagent-profiles.json"), JSON.stringify({ version: 1, profiles: [bench] }));
  writeFileSync(join(h.agentDir, "subagent-profiles-default.json"), JSON.stringify({ version: 1, default: "bench" }));
  // Offered, as in the campaign's copies, so the mode text routes to it.
  const models = JSON.parse(readFileSync(join(h.agentDir, "models.json"), "utf8"));
  const [provider, id] = [CAMPAIGN_MODEL.primary.model.split("/")[0]!, CAMPAIGN_MODEL.primary.model.slice(CAMPAIGN_MODEL.primary.model.indexOf("/") + 1)];
  models.providers[provider] = { ...models.providers.scripted, compat: {}, models: [{ id, reasoning: true, contextWindow: 100_000, maxTokens: 1000 }] };
  writeFileSync(join(h.agentDir, "models.json"), JSON.stringify(models));
  h.beginCase(`budget-${slimTools}`);
  const messages = await h.withExtensions(DEFAULT_EXTENSIONS, async () => {
    const r = await h.Recorded.open(h.sessionFile(h.workspace(`budget-${slimTools}`, { git: true }), []));
    await r.step("open", () => undefined);
    await r.switch({ mode: "delegate", minorModes: ["align", "spec", "vis"] });
    await r.prompt("one");
    const sent = (r.model.calls.at(-1)!.context as { messages: SystemMessage[] }).messages;
    await r.dispose();
    return sent;
  });
  const tools = new Map<string, Decl>();
  const sections: Record<string, string> = {};
  for (const m of messages) {
    if (m.role !== "system") continue;
    for (const t of m.toolsRemoved ?? []) tools.delete(t.name);
    for (const t of m.toolsAdded ?? []) tools.set(t.name, t);
    // Each section as the context view shows it: pi's frame (`<name>` … `</name>`) left off (server/harness/pi/session.ts splitSystemPrompt).
    for (const [k, v] of Object.entries(m.sections ?? {})) {
      if (v === null) delete sections[k];
      else sections[k] = v.startsWith(`<${k}>\n`) && v.endsWith(`\n</${k}>`) ? v.slice(k.length + 3, -(k.length + 4)) : v;
    }
  }
  // What pi adds to the prompt for a tool a chat in its own process declares: its tool-list line and its guidelines.
  for (const t of servedToolsFor("/budget.jsonl", "budget", () => undefined) as Decl[]) {
    if (!SERVED_ONLY.has(t.name) || tools.has(t.name)) continue;
    tools.set(t.name, t);
    if (t.promptSnippet) sections.tools = `${sections.tools ?? ""}\n- ${t.name}: ${t.promptSnippet}`;
    for (const g of t.promptGuidelines ?? []) sections.rules = `${sections.rules ?? ""}\n- ${g}`;
  }
  if (sections.cwd) sections.cwd = "x".repeat(CAMPAIGN_CWD_CHARS);
  if (sections.docs) sections.docs = sections.docs.replace(/\/[^\s;:]*?(?=\/node_modules\/\.pnpm\/)/g, "x".repeat(CAMPAIGN_DEPS_CHARS));
  if (sections.mode) sections.mode = sections.mode.replaceAll(h.REPO, "x".repeat(CAMPAIGN_CODE_CHARS));
  return { tools, sections };
}

/** The sections the context view lists on their own, which tokens.mjs leaves out (server/context-tab.ts LISTED, less the mode). */
const BESIDE = new Set(["project_context", "skills"]);

/** The campaign's count of one request (tokens.mjs: total = round((tool chars + system chars) / 3), plus the web constant). */
function count({ tools, sections }: Awaited<ReturnType<typeof firstRequest>>) {
  const toolChars = [...tools.values()].reduce((n, t) => n + JSON.stringify({ name: t.name, description: t.description ?? "", parameters: t.parameters ?? {} }).length, 0);
  const systemChars = Object.entries(sections).reduce((n, [k, v]) => n + (BESIDE.has(k) ? 0 : v.length), 0);
  const by = Object.fromEntries(Object.entries(sections).filter(([k]) => !BESIDE.has(k)).map(([k, v]) => [k, Math.round(v.length / 3)]));
  return { tools: Math.round(toolChars / 3), system: Math.round(systemChars / 3), by, total: Math.round((toolChars + systemChars) / 3) + WEB_ACCESS_TOKENS };
}

test(`a default chat with Slim tools on carries at most ${SLIM_TOOLS_BUDGET} tokens by the campaign's count`, async () => {
  const fold = await firstRequest("fold");
  assert.ok(fold.tools.has("agent_ops") && fold.tools.has("team_ops") && !fold.tools.has("agent_spawn"), "the chat is on fold");
  console.log(`Slim tools budget: fold declares ${[...fold.tools.keys()].join(", ")}`);
  for (const name of ["align", "spec", "vis_guide", "vis_check", "worktree", "show_changes", "project_verbs", "wake_nudge", "background_job", "lookbook", "record_tour", "show_tour"]) assert.ok(fold.tools.has(name), `a default chat declares ${name}`);
  const mode = fold.sections.mode ?? "";
  for (const header of ["# Mode: delegate", "# Minor mode: align", "# Minor mode: spec", "# Minor mode: vis"]) assert.ok(mode.includes(header), header);
  // The hand-off words no trim may take: a finished worker wakes the chat, the shared folder, the lighter worker's root
  // cause, the review steps.
  assert.match(JSON.stringify([...fold.tools.values()]), /a settled worker wakes you/);
  assert.match(mode, /every worker has SOVA_SHARED_DIR set/);
  assert.match(mode, /When a lighter worker \(an Investigation worker you sent on a bug report or a question\) already investigated/);
  assert.match(fold.tools.get("align")!.description ?? "", /Decide by one rule, at two points/);
  const n = count(fold);
  const off = count(await firstRequest("off"));
  console.log(`Slim tools budget: fold tools ${n.tools} + system ${n.system} (${JSON.stringify(n.by)}) + web ${WEB_ACCESS_TOKENS} = ${n.total} of ${SLIM_TOOLS_BUDGET} (off: ${off.total})`);
  assert.ok(n.total <= SLIM_TOOLS_BUDGET, `fold carries ${n.total} tokens (tools ${n.tools}, system ${n.system}, web ${WEB_ACCESS_TOKENS}), over the ${SLIM_TOOLS_BUDGET} budget`);
  assert.ok(off.total > n.total, "off, today's tools, carries more");
});
