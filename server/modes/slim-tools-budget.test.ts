// Run: pnpm test server/modes/slim-tools-budget.test.ts. Slim tools' size budget: a default chat with the setting on
// (Delegate with align, spec and vis, Adversarial review on, Visuals on) carries at most SLIM_TOOLS_BUDGET tokens of
// tool declarations and system prompt in its first request, counted as the A/B campaign counts them
// (playbooks/ab-cycle/scripts/tokens.mjs): characters / 3 of each tool as JSON {name, description, parameters}, plus
// characters / 3 of the system prompt's sections without the skills listing (reported beside, never added), plus
// WEB_ACCESS_TOKENS for the web-access extension's four tools, which a real chat carries and this process doesn't load.
// Read from a real chat in this process (the modes recorder's harness: the chat manager, the real pi runtime, a
// scripted model) with the extensions a default install links beside subagents (worktrees, show-changes, wake-nudge);
// lookbook and background_job, which a chat in its own process gets from the server (server/chat-handle.ts
// servedToolsFor), are added from that declaration. A throwaway agent dir (harness.fixture); ~/.pi is never read.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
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

type Decl = { name: string; description?: string; parameters?: unknown };
type SystemMessage = { role: string; toolsAdded?: Decl[]; toolsRemoved?: { name: string }[]; sections?: Record<string, string | null> };

/** The first request of a default chat on the given Slim tools value: its tools and its system prompt by section. */
async function firstRequest(slimTools: "off" | "fold"): Promise<{ tools: Map<string, Decl>; sections: Record<string, string> }> {
  const sova = join(h.agentDir, "sova");
  mkdirSync(sova, { recursive: true });
  writeFileSync(join(sova, "settings.json"), JSON.stringify({ version: 1, alignment: { review: true }, experimental: { slimTools } }));
  writeFileSync(join(h.agentDir, "mode-align.json"), JSON.stringify({ version: 1, style: "pm", visuals: true, eagerness: "careful" }));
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
    for (const [k, v] of Object.entries(m.sections ?? {})) {
      if (v === null) delete sections[k];
      else sections[k] = v;
    }
  }
  for (const t of servedToolsFor("/budget.jsonl", "budget", () => undefined)) if (SERVED_ONLY.has(t.name) && !tools.has(t.name)) tools.set(t.name, t);
  return { tools, sections };
}

/** The campaign's count of one request. */
function count({ tools, sections }: Awaited<ReturnType<typeof firstRequest>>) {
  const toolChars = [...tools.values()].reduce((n, t) => n + JSON.stringify({ name: t.name, description: t.description ?? "", parameters: t.parameters ?? {} }).length, 0);
  const systemChars = Object.entries(sections).reduce((n, [k, v]) => n + (k === "skills" ? 0 : v.length), 0);
  const tokens = { tools: Math.round(toolChars / 3), system: Math.round(systemChars / 3) };
  return { ...tokens, total: tokens.tools + tokens.system + WEB_ACCESS_TOKENS };
}

test(`a default chat with Slim tools on carries at most ${SLIM_TOOLS_BUDGET} tokens by the campaign's count`, async () => {
  const fold = await firstRequest("fold");
  assert.ok(fold.tools.has("agent_ops") && fold.tools.has("team_ops") && !fold.tools.has("agent_spawn"), "the chat is on fold");
  console.log(`Slim tools budget: fold declares ${[...fold.tools.keys()].join(", ")}`);
  for (const name of ["align", "spec", "vis_guide", "vis_check", "worktree", "show_changes", "project_verbs", "wake_nudge", "background_job", "lookbook", "record_tour", "show_tour"]) assert.ok(fold.tools.has(name), `a default chat declares ${name}`);
  const mode = fold.sections.mode ?? "";
  for (const header of ["# Mode: delegate", "# Minor mode: align", "# Minor mode: spec", "# Minor mode: vis"]) assert.ok(mode.includes(header), header);
  // The hand-off words no trim may take: a finished worker wakes the chat, the shared folder, the review steps.
  assert.match(JSON.stringify([...fold.tools.values()]), /a settled worker wakes you/);
  assert.match(mode, /every worker has SOVA_SHARED_DIR set/);
  assert.match(fold.tools.get("align")!.description ?? "", /Decide by one rule, at two points/);
  const n = count(fold);
  const off = count(await firstRequest("off"));
  console.log(`Slim tools budget: fold tools ${n.tools} + system ${n.system} + web ${WEB_ACCESS_TOKENS} = ${n.total} of ${SLIM_TOOLS_BUDGET} (off: ${off.total})`);
  assert.ok(n.total <= SLIM_TOOLS_BUDGET, `fold carries ${n.total} tokens (tools ${n.tools}, system ${n.system}, web ${WEB_ACCESS_TOKENS}), over the ${SLIM_TOOLS_BUDGET} budget`);
  assert.ok(off.total > n.total, "off, today's tools, carries more");
});
