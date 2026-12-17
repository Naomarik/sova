// Run: pnpm test shared/fireworks.test.ts. The one rule that names Fireworks' models (§app.fireworks-provider/names).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fireworksModelName, namedModel, providerWord } from "./fireworks";

const name = (slug: string, kind = "models") => fireworksModelName(`accounts/fireworks/${kind}/${slug}`);

test("a model's name reads as its maker writes it, with its version, speed and region", () => {
  const expected: Record<string, string> = {
    "glm-5p3": "GLM 5.3",
    "glm-5p3-us": "GLM 5.3 (US)",
    "glm-5p3-fast": "GLM 5.3 Fast",
    "glm-5p3-us-fast": "GLM 5.3 Fast (US)",
    "glm-5p3-flash-us": "GLM 5.3 Flash (US)",
    "glm-fast-latest": "GLM Fast Latest",
    "deepseek-v4p1-flash-1214-us": "DeepSeek V4.1 Flash 1214 (US)",
    "kimi-k3p1-pro": "Kimi K3.1 Pro",
    "minimax-m4": "MiniMax M4",
    "qwen3p8-2p4t-a95b": "Qwen3.8 2.4T A95B",
    "nemotron-lightning-3p5-30b-a3b": "Nemotron Lightning 3.5 30B A3B",
    "nemotron-3-ultra-nvfp4": "Nemotron 3 Ultra NVFP4",
    "gpt-oss-120b": "GPT OSS 120B",
    "ultramarine-1-flash-us": "Ultramarine 1 Flash (US)",
  };
  for (const [slug, want] of Object.entries(expected)) assert.equal(name(slug), want, slug);
});

test("a ref and an id, a model and a router, read the same; anything else has no name here", () => {
  assert.equal(fireworksModelName("fireworks/accounts/fireworks/routers/kimi-k3-us"), "Kimi K3 (US)");
  assert.equal(fireworksModelName("fireworks-ai/accounts/fireworks/routers/kimi-k3-us"), "Kimi K3 (US)", "a price table key");
  assert.equal(name("kimi-k3-us", "routers"), "Kimi K3 (US)");
  for (const other of ["", "glm-5.3", "zai/glm-5.3", "fireworks/auto", "accounts/fireworks/models/", "accounts/fireworks/deployments/x", "ollama-cloud/accounts/fireworks/models/glm-5p3"])
    assert.equal(fireworksModelName(other), null, other);
});

test("a sentence names Fireworks and its models in words, and leaves every other provider's names as they are", () => {
  assert.deepEqual(["fireworks", "zai", "claude-code-cli", ""].map(providerWord), ["Fireworks", "zai", "claude-code-cli", ""]);
  assert.deepEqual(["fireworks/accounts/fireworks/routers/glm-5p3-us", "zai/glm-5.3"].map(namedModel), ["GLM 5.3 (US)", "zai/glm-5.3"]);
});

test("no two different ids read the same: every part is kept, in whatever order the parts come", () => {
  const parts = ["glm", "5p3", "1214", "flash", "fast", "spot", "latest", "us"];
  const seen = new Map<string, string>();
  let slugs: string[] = [""];
  for (let length = 1; length <= 4; length++) {
    slugs = slugs.flatMap((s) => parts.map((p) => (s ? `${s}-${p}` : p)));
    for (const slug of slugs) {
      const n = name(slug)!;
      assert.equal(seen.get(n), undefined, `${slug} and ${seen.get(n)} both read ${n}`);
      seen.set(n, slug);
    }
  }
});
