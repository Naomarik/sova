/**
 * Receiver contract for pi-config/extensions/vision-delegate/index.ts: describing an image for a model
 * that cannot see reads the model policy (models.providers-off, models.models-off) at each delegation
 * and must not send the image to a model or provider the user turned off: it falls to the next
 * candidate, or refuses when none is allowed. One extension instance is held across two saves.
 */
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

// Before any pi-config reader loads: model-policy/policy.ts and usage-status/fetch.ts fix their agent-dir
// files at import from this environment, as a chat process does at its start.
const AGENT = realpathSync(mkdtempSync(join(tmpdir(), "sova-recv-vision-")));
const previous = { PI_CODING_AGENT_DIR: process.env.PI_CODING_AGENT_DIR, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR };
process.env.PI_CODING_AGENT_DIR = AGENT;
process.env.CLAUDE_CONFIG_DIR = join(AGENT, "claude");
const { default: visionDelegate } = await import("../../pi-config/extensions/vision-delegate/index.ts");
after(() => {
  if (previous.PI_CODING_AGENT_DIR === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previous.PI_CODING_AGENT_DIR;
  if (previous.CLAUDE_CONFIG_DIR === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = previous.CLAUDE_CONFIG_DIR;
  rmSync(AGENT, { recursive: true, force: true });
});

const policyFile = join(AGENT, "model-policy.json");
let saves = 0;
const writePolicy = (policy: Record<string, unknown>) => {
  writeFileSync(policyFile, JSON.stringify({ version: 1, disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [], ...policy }));
  // readPolicy caches by mtime: a distinct mtime per save, as two saves a person makes are.
  const at = new Date(Date.now() + 5_000 * ++saves);
  utimesSync(policyFile, at, at);
};

writeFileSync(join(AGENT, "vision-delegate.json"), JSON.stringify({ fallbacks: ["seer/eye", "other/lens"], contextChars: 100 }));

interface Request {
  model: { provider: string; id: string };
}
function harness() {
  const catalog = [
    { provider: "seer", id: "eye", name: "Eye", input: ["text", "image"] },
    { provider: "other", id: "lens", name: "Lens", input: ["text", "image"] },
    { provider: "blind", id: "ear", name: "Ear", input: ["text"] },
  ];
  const tools = new Map<string, any>();
  const handlers = new Map<string, any>();
  const requests: Request[] = [];
  const notices: string[] = [];
  const active = { tools: ["read"] as string[] };
  const ctx: any = {
    cwd: AGENT,
    mode: "tui",
    hasUI: true,
    model: catalog[2],
    sessionManager: { getBranch: () => [] },
    modelRegistry: {
      find: (provider: string, id: string) => catalog.find((m) => m.provider === provider && m.id === id),
      complete: async (model: { provider: string; id: string }) => {
        requests.push({ model });
        return { content: [{ type: "text", text: "a red error dialog" }] };
      },
    },
    ui: { notify: (...a: unknown[]) => notices.push(a.map(String).join(" ")) },
  };
  visionDelegate(
    {
      registerTool: (tool: any) => tools.set(tool.name, tool),
      on: (name: string, handler: any) => handlers.set(name, handler),
      getActiveTools: () => [...active.tools],
      setActiveTools: (names: string[]) => {
        active.tools = [...names];
      },
    } as never,
    { agentDir: AGENT },
  );
  const image = join(AGENT, "shot.png");
  writeFileSync(image, Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"));
  return {
    requests,
    notices,
    call: () => tools.get("look_at_image").execute("id", { path: image, question: "what does it say?" }, undefined, () => {}, ctx),
  };
}

test("models.providers-off and models.models-off: a turned-off vision model is skipped, every one off refuses, and the next save takes effect", async () => {
  const h = harness();

  // Save A: nothing off. The first fallback describes the image.
  writePolicy({});
  const allowed = await h.call();
  assert.equal(allowed.isError, undefined);
  assert.equal(allowed.details.model, "seer/eye");
  assert.match(allowed.content[0].text, /^\[via seer\/eye\]/);
  assert.deepEqual(h.requests.map((r) => `${r.model.provider}/${r.model.id}`), ["seer/eye"]);

  // Save B: seer/eye is turned off. The same extension falls to the next candidate and names the skip.
  writePolicy({ disabledModels: ["seer/eye"] });
  const next = await h.call();
  assert.equal(next.isError, undefined);
  assert.equal(next.details.model, "other/lens");
  assert.deepEqual(next.details.skipped, [{ ref: "seer/eye", reason: "turned off in Settings → Models" }]);
  assert.deepEqual(h.requests.map((r) => `${r.model.provider}/${r.model.id}`), ["seer/eye", "other/lens"]);

  // Save C: both the model and the other provider are turned off. Nothing may be sent; the refusal names both.
  writePolicy({ disabledProviders: ["other"], disabledModels: ["seer/eye"] });
  const refused = await h.call();
  assert.equal(refused.isError, true);
  assert.match(
    refused.content[0].text,
    /No vision model available\. Candidates: seer\/eye \(turned off in Settings → Models\), other\/lens \(turned off in Settings → Models\)/,
  );
  assert.equal(h.requests.length, 2, "no model was asked while both were turned off");

  // Save D: the provider rule alone turns seer's provider off, and other runs.
  writePolicy({ disabledProviders: ["seer"] });
  const providerOff = await h.call();
  assert.equal(providerOff.details.model, "other/lens");
  assert.deepEqual(providerOff.details.skipped, [{ ref: "seer/eye", reason: "turned off in Settings → Models" }]);

  // Save E: the provider rule turns seer's provider back on; seer/eye wins again.
  writePolicy({ disabledProviders: [] });
  const backOn = await h.call();
  assert.equal(backOn.details.model, "seer/eye");
  assert.deepEqual(h.requests.map((r) => `${r.model.provider}/${r.model.id}`), ["seer/eye", "other/lens", "other/lens", "seer/eye"]);
});
