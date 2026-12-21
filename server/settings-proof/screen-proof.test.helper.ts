/**
 * One screen's proof as a test file runs it: every setting and button of the screen with a binding, proven in
 * every place it names (engine.test.helper.ts), in this process on the scratch agent dir the test file made
 * first (server/testing/scratch-agent-dir.ts). Test code only.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Context, Screen, Setting } from "../../shared/settings";
import type { ProofEnv } from "./engine.test.helper";
import type { ProofHook } from "./proof-files.test.helper";
import type { StoreFiles } from "./store-io.test.helper";
import { PARTS } from "./parts.test.helper";
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import { pathWithoutClaude } from "../testing/path-without-claude";

/** Hooks and this run's fresh nonce proveScreenWithHooks hands proveScreen for the call it wraps, keyed by screen and part. */
const stagedHooks = new Map<string, { hooks: readonly ProofHook[]; nonce: string }>();


/**
 * Prove a screen's bound settings and buttons. With `part`, a setting PARTS lists is proven only at that part's
 * contexts (its followers there and their places; its confirmation in part 0), once the whole binding's coverage is
 * checked, so no follower is left out of every part; any other setting or button of the screen is proven in part 0.
 * With `world`, what the screen's settings act on is made first, once (a project, its queue), and the store files it
 * names (a project's folder and key) are known before any setting's store is cleared.
 * With `only`, only those ids are proven (a screen that must split by setting because its settings have one context
 * each; its test must assert the parts' union is every proven setting of the screen, so none goes unproven).
 */
export async function proveScreen(
  screen: Screen,
  part?: number,
  world?: (env: ProofEnv) => Promise<Partial<StoreFiles>>,
  opts?: { only?: readonly string[] },
): Promise<void> {
  // A claude-code pick's checks would run the runner's stand-in `claude`; with none on PATH they answer
  // without a spawn (the unit tier starts no program).
  process.env.PATH = pathWithoutClaude();
  mkdirSync(join(scratchAgentDir, "sessions", "live"), { recursive: true });
  await import("../testing/in-process-chats");
  // The screen's part numbers: PARTS' entries for the screen have that many parts; an unsplit screen is part 0.
  const p = part ?? 0;
  const screenParts = Object.entries(PARTS).filter(([id]) => id.startsWith(`${screen}.`));
  const partsCount = screenParts.length === 0 ? 1 : Math.max(...screenParts.map(([, parts]) => parts.length));
  if (!Number.isInteger(p) || p < 0 || p >= partsCount)
    throw new Error(`proveScreen: ${screen}: part ${p} is not in PARTS (the screen has ${partsCount} part${partsCount === 1 ? "" : "s"})`);
  const staged = stagedHooks.get(`${screen}:${p}`);
  const hooks = staged?.hooks ?? [];
  const nonce = staged?.nonce ?? "";
  for (const hook of hooks) {
    if (!Number.isInteger(hook.part) || hook.part < 0 || hook.part >= partsCount)
      throw new Error(`proveScreen: ${screen}: hook ${JSON.stringify(hook.name)} is for part ${hook.part}, not in PARTS (the screen has ${partsCount} part${partsCount === 1 ? "" : "s"})`);
    if (!hook.name || typeof hook.observe !== "function") throw new Error(`proveScreen: ${screen}: hook at part ${hook.part} needs a name and an observe function`);
  }
  const split = screenParts.length > 0;
  let registered = 0;
  const { SETTINGS, isSetting, isAction } = await import("../../shared/settings");
  const { coverageOf, proveSetting, proveAction, isPending, isActionBinding } = await import("./engine.test.helper");
  const { SERVER_BINDINGS } = await import("./bindings.test.helper");
  const { proofEnv } = await import("./harness.test.helper");
  const { disposeAllChats } = await import("../chat-manager");
  const env = await proofEnv(scratchAgentDir);
  if (world) Object.assign(env.files, await world(env));
  after(async () => {
    await disposeAllChats();
    dropScratchAgentDir();
  });
  for (const decl of Object.values(SETTINGS)) {
    if (!decl.id.startsWith(`${screen}.`)) continue;
    if (opts?.only && !opts.only.includes(decl.id)) continue;
    const b = (SERVER_BINDINGS as Record<string, Parameters<typeof isPending>[0]>)[decl.id];
    if (!b || isPending(b)) continue;
    const parts = PARTS[decl.id];
    if (part !== undefined && !parts && p !== 0) continue;
    if (isSetting(decl) && !isActionBinding(b) && parts && part !== undefined) {
      const ctxs = parts[p] ?? [];
      if (ctxs.length === 0) continue;
      registered++;
      test(`${decl.id} is followed everywhere it says, at ${ctxs.join(", ")}`, async () => {
        assert.deepEqual(coverageOf(decl, b), [], "the whole binding covers every follower");
        const { confirm, ...rest } = b;
        // Its confirmation is part 0's.
        const narrowed = { ...decl, followers: decl.followers.filter((f) => ctxs.includes(f.context)), ...(part === 0 ? {} : { confirm: undefined }) } as unknown as Setting<unknown>;
        const places = Object.fromEntries(Object.entries(b.places).filter(([c]) => ctxs.includes(c as Context)));
        assert.deepEqual(await proveSetting(narrowed, { ...rest, ...(part === 0 && confirm ? { confirm } : {}), places }, env), []);
      });
    } else if (isSetting(decl) && !isActionBinding(b)) {
      registered++;
      test(`${decl.id} is followed everywhere it says`, async () => {
        assert.deepEqual(await proveSetting(decl, b, env), []);
      });
    } else if (isAction(decl) && isActionBinding(b)) {
      if (parts) {
        const ctxs = parts[p] ?? [];
        if (ctxs.length === 0) continue;
        registered++;
        test(`${decl.id} does what it says where it says, and refuses what it must`, async () => {
          assert.deepEqual(await proveAction(decl, b, env), []);
        });
      } else {
        if (split) throw new Error(`proveScreen: ${screen}: button ${decl.id} is not named in any PARTS part`);
        if (part !== undefined && p !== 0) continue;
        registered++;
        test(`${decl.id} does what it says where it says, and refuses what it must`, async () => {
          assert.deepEqual(await proveAction(decl, b, env), []);
        });
      }
    }
  }
  for (const hook of hooks) {
    if (hook.part !== p) continue;
    registered++;
    test(hook.name, async () => {
      assert.deepEqual(await hook.observe(nonce), nonce);
    });
  }
  if (registered === 0) throw new Error(`proveScreen: ${screen}: part ${p} registered no proofs`);
}

/**
 * One generated proof file's call: proveScreen plus the world module's declared proof hooks for that screen part.
 * The hooks and this run's fresh nonce are staged for proveScreen so each hook's test registers, observes the real
 * result with that nonce and counts toward the part's registered proofs; a screen with no hooks uses the same call
 * with an empty list. Test code only.
 */
export async function proveScreenWithHooks(
  screen: Screen,
  part: number | undefined,
  world: ((env: ProofEnv) => Promise<Partial<StoreFiles>>) | undefined,
  hooks?: readonly ProofHook[],
  nonce?: string,
): Promise<void> {
  const key = `${screen}:${part ?? 0}`;
  if (hooks?.length) {
    if (!nonce) throw new Error(`proveScreenWithHooks: ${screen}: hooks need this run's fresh nonce`);
    stagedHooks.set(key, { hooks, nonce });
  }
  try {
    await proveScreen(screen, part, world);
  } finally {
    stagedHooks.delete(key);
  }
}
