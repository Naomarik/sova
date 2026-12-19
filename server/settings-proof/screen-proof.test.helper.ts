/**
 * One screen's proof as a test file runs it: every setting and button of the screen with a binding, proven in
 * every place it names (engine.test.helper.ts), in this process on the scratch agent dir the test file made
 * first (server/testing/scratch-agent-dir.ts). Test code only.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, test as nodeTest } from "node:test";
import type { Context, Screen, Setting } from "../../shared/settings";
import type { ProofEnv } from "./engine.test.helper";
import type { StoreFiles } from "./store-io.test.helper";
import { PARTS } from "./parts.test.helper";
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import { pathWithoutClaude } from "../testing/path-without-claude";

/** Per screen, the proofs and button proofs proveScreen registered at run time in this process. */
const proofRegistrations = new Map<string, { proofs: number; actions: number }>();
let registering: { screen: string; part: number | undefined; counts: { proofs: number; actions: number } } | null = null;
/** The test registrar: counts each proof registered (buttons: the action proofs) before handing it to node:test. */
const test = (name: string, fn: () => void | Promise<void>): void => {
  if (registering) {
    registering.counts.proofs++;
    if (name.includes("does what it says where it says, and refuses what it must")) registering.counts.actions++;
  }
  nodeTest(name, fn);
};

/**
 * Prove a screen's bound settings and buttons. With `part`, a setting PARTS lists is proven only at that part's
 * contexts (its followers there and their places; its confirmation in part 0), once the whole binding's coverage is
 * checked, so no follower is left out of every part; any other setting or button of the screen is proven in part 0.
 * With `world`, what the screen's settings act on is made first, once (a project, its queue), and the store files it
 * names (a project's folder and key) are known before any setting's store is cleared.
 */
export async function proveScreen(screen: Screen, part?: number, world?: (env: ProofEnv) => Promise<Partial<StoreFiles>>): Promise<void> {
  // A claude-code pick's checks would run the runner's stand-in `claude`; with none on PATH they answer
  // without a spawn (the unit tier starts no program).
  process.env.PATH = pathWithoutClaude();
  mkdirSync(join(scratchAgentDir, "sessions", "live"), { recursive: true });
  await import("../testing/in-process-chats");
  const { SETTINGS, isSetting, isAction } = await import("../../shared/settings");
  const { coverageOf, proveSetting, proveAction, isPending, isActionBinding } = await import("./engine.test.helper");
  const { SERVER_BINDINGS } = await import("./bindings.test.helper");
  const { proofEnv } = await import("./harness.test.helper");
  const { disposeAllChats } = await import("../chat-manager");
  const env = await proofEnv(scratchAgentDir);
  if (world) Object.assign(env.files, await world(env));
  // A part > 0 that names no split part of the screen has nothing to prove: refuse it rather than register no
  // tests silently (a screen with no PARTS entry is proven whole by its unsplit call).
  if (part !== undefined && part > 0 && !Object.keys(PARTS).some((id) => id.startsWith(`${screen}.`)))
    throw new Error(`proveScreen: ${screen}: part ${part} has no PARTS entry for ${screen}`);
  const counts = { proofs: 0, actions: 0 };
  registering = { screen, part, counts };
  after(async () => {
    await disposeAllChats();
    dropScratchAgentDir();
  });
  for (const decl of Object.values(SETTINGS)) {
    if (!decl.id.startsWith(`${screen}.`)) continue;
    const b = (SERVER_BINDINGS as Record<string, Parameters<typeof isPending>[0]>)[decl.id];
    if (!b || isPending(b)) continue;
    const parts = PARTS[decl.id];
    if (part !== undefined && !parts && part !== 0) continue;
    if (isSetting(decl) && !isActionBinding(b) && parts && part !== undefined) {
      const ctxs = parts[part] ?? [];
      test(`${decl.id} is followed everywhere it says, at ${ctxs.join(", ")}`, async () => {
        assert.deepEqual(coverageOf(decl, b), [], "the whole binding covers every follower");
        const { confirm, ...rest } = b;
        // Its confirmation is part 0's.
        const narrowed = { ...decl, followers: decl.followers.filter((f) => ctxs.includes(f.context)), ...(part === 0 ? {} : { confirm: undefined }) } as unknown as Setting<unknown>;
        const places = Object.fromEntries(Object.entries(b.places).filter(([c]) => ctxs.includes(c as Context)));
        assert.deepEqual(await proveSetting(narrowed, { ...rest, ...(part === 0 && confirm ? { confirm } : {}), places }, env), []);
      });
    } else if (isSetting(decl) && !isActionBinding(b))
      test(`${decl.id} is followed everywhere it says`, async () => {
        assert.deepEqual(await proveSetting(decl, b, env), []);
      });
    else if (isAction(decl) && isActionBinding(b) && (part === undefined || part === 0))
      test(`${decl.id} does what it says where it says, and refuses what it must`, async () => {
        assert.deepEqual(await proveAction(decl, b, env), []);
      });
  }
  registering = null;
  const total = proofRegistrations.get(screen) ?? { proofs: 0, actions: 0 };
  total.proofs += counts.proofs;
  total.actions += counts.actions;
  proofRegistrations.set(screen, total);
  // The per-screen registry count: a screen with bound actions must register at least one button proof at run
  // time in its part 0 (or unsplit) call; a call that selects none registers nothing and fails naming the screen.
  const only = (arguments as unknown as [unknown, unknown, unknown, { only?: readonly string[] } | undefined])[3]?.only;
  const bindings = SERVER_BINDINGS as Record<string, Parameters<typeof isPending>[0] | undefined>;
  const selected = Object.values(SETTINGS).filter(
    (d) => d.id.startsWith(`${screen}.`) && isAction(d) && !(only && !only.includes(d.id)) && bindings[d.id] !== undefined && !isPending(bindings[d.id]!),
  );
  if ((part === undefined || part === 0) && selected.length > 0 && counts.actions === 0)
    throw new Error(`proveScreen: ${screen}: no button proof was registered at run time (${selected.length} bound action${selected.length === 1 ? "" : "s"})`);
}
