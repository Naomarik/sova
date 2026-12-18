/**
 * Settings → Keyboard, proven (shared/settings/keyboard.ts) at the page: the keys saved through the page's own
 * src/lib/keyboard-sets.ts (saveKeyboardSets, which PUTs /api/settings/keybindings; pickSet, this browser's pick), its
 * requests reaching the real app in-process (the page's relative fetch routed to the proof's request), this browser's
 * storage the proof's stand-in. The place is the key table the page puts in force (src/commands/keys.ts, as
 * src/lib/keyboard-sets.ts putInForce sets it): the chord New Session fires on now, and the table this browser
 * remembers for its next page (sova:keyboard-keys, a mirror of the keys). Page modules are imported when a place
 * first acts.
 */
import type { ProofEnv, SettingBinding } from "../engine.test.helper";

/** The page's relative requests to the app (the proof's in-process request); any other goes out as it would. */
let reach: ProofEnv | undefined;
function routePageRequests(env: ProofEnv): void {
  if (reach) return void (reach = env);
  reach = env;
  const real = globalThis.fetch;
  globalThis.fetch = Object.assign(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      return url.startsWith("/") ? reach!.request(url, init) : real(input, init);
    },
    { preconnect: () => {} },
  ) as typeof fetch;
}

const ROW = "session.new";
type KSet = { id: string; name: string; defaults: Record<string, unknown>; overrides: Record<string, string | null> };
const set = (id: string, name: string, overrides: KSet["overrides"] = {}): KSet => ({ id, name, defaults: {}, overrides });

/** New Session's default chord on this system, read once the page has loaded (what a set with no override fires on). */
let defaultChord: string | null = null;
const page = async (env: ProofEnv) => {
  routePageRequests(env);
  const sets = await import("../../../src/lib/keyboard-sets");
  const keys = await import("../../../src/commands/keys");
  defaultChord = keys.defaultChordOf(keys.keyRow(ROW));
  return { sets, keys };
};
/** The page with the server's sets loaded, so a save has a revision to go from. */
async function loaded(env: ProofEnv) {
  const p = await page(env);
  await p.sets.loadKeyboardSets();
  return p;
}
/** Save the sets as Settings → Keyboard does: the whole document, through the page's own save. */
async function saveSets(env: ProofEnv, sets: KSet[]): Promise<Response> {
  const p = await loaded(env);
  try {
    await p.sets.saveKeyboardSets({ sets } as never);
    return new Response("{}");
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), { status: 409 });
  }
}

/** What the page has in force now: New Session's chord, and the table remembered for the next page. */
async function inForce(env: ProofEnv): Promise<{ fires: string | null; remembered: string | null }> {
  const { keys, sets } = await page(env);
  const raw = localStorage.getItem(sets.REMEMBERED_KEY);
  const table = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  const remembered = table ? (await import("../../../src/lib/key-bindings")).chordForSystem(table[ROW] as never, (await import("../../../src/lib/type-anywhere")).keyPlatform.mac) : null;
  return { fires: keys.effectiveChord(ROW), remembered };
}
const OTHER_PAGE = { pending: "another open page, which puts the keys in force when it comes back: the page's modules load once per process here" } as const;

/**
 * Recording a key for New Session in the set in force, as Settings → Keyboard does: the key judged (judgeRecording),
 * the question it asks built from that judgement (recordingQuestion, which the screen shows), and on yes the key saved
 * there (Use It Here: the others lose it), on no nothing sent. `kind`: a key another action has (its default), or a key
 * the browser keeps or one that moves the caret, that no action has (the first such key of a fixed list, as the
 * judging finds it on this system).
 */
async function recordStep(answer: boolean, env: ProofEnv, kind: "clash" | "warning"): Promise<{ asked: string | null; sent: boolean; built: string | null }> {
  const p = await loaded(env);
  const edits = await import("../../../src/lib/keyboard-edits");
  const doc = p.sets.keyboardSets()!;
  const inForce = p.sets.activeSet(doc);
  const current = p.sets.chordIn(inForce, p.keys.keyRow(ROW));
  const other = p.sets.REBINDABLE.find((r) => r.id !== ROW && p.sets.chordIn(inForce, r));
  const tries = kind === "clash" ? [p.sets.chordIn(inForce, other!)!] : ["Alt+D", "Alt+ArrowLeft", "Alt+ArrowRight", "Ctrl+ArrowLeft", "Ctrl+ArrowRight"];
  for (const chord of tries) {
    const rec = edits.judgeRecording(inForce, ROW, chord);
    if (kind === "clash" ? rec.kind !== "clash" : rec.kind !== "ok" || !rec.warn) continue;
    const built = edits.recordingQuestion(rec, inForce, current);
    // The screen shows the question it built, above its buttons.
    const asked = built;
    if (!answer) return { asked, sent: false, built };
    await p.sets.saveKeyboardSets(edits.setKey(doc, inForce.id, ROW, chord));
    return { asked, sent: true, built };
  }
  throw new Error(`no ${kind} key found to record`);
}

const TWO = [set("default", "Default"), set("laptop", "Laptop", { [ROW]: "Alt+Y" })];

export const KEYBOARD_BINDINGS = {
  "keyboard.sets": {
    // The first set in force (no pick): its key for New Session decides.
    prepare: async (env) => {
      const p = await loaded(env);
      p.sets.forgetPick();
      await saveSets(env, [set("default", "Default")]);
    },
    values: [[set("default", "Default", { [ROW]: "Alt+Y" })], [set("default", "Default", { [ROW]: "Alt+U" })], [set("default", "Default", { [ROW]: null })]],
    save: (v: KSet[], env) => saveSets(env, v),
    places: {
      page: {
        seam: "src/lib/keyboard-sets.ts saveKeyboardSets → putInForce: the key table in force (src/commands/keys.ts effectiveChord) and the one remembered",
        observe: inForce,
        expect: (v: KSet[]) => {
          const o = v[0]!.overrides;
          const fires = ROW in o ? o[ROW]! : defaultChord;
          return { fires, remembered: fires };
        },
        opened: OTHER_PAGE,
      },
    },
    confirm: {
      seam: "src/lib/keyboard-edits.ts judgeRecording → recordingQuestion: what Settings → Keyboard asks before saving a judged key",
      cases: [
        { what: "a key another action has", step: (answer, env) => recordStep(answer, env, "clash") },
        { what: "a key the browser keeps", step: (answer, env) => recordStep(answer, env, "warning") },
      ],
    },
  },
  "keyboard.set": {
    // Two sets, Laptop's New Session on Alt+Y: which one this browser picks decides.
    prepare: async (env) => {
      const p = await loaded(env);
      p.sets.forgetPick();
      await saveSets(env, TWO);
    },
    values: [{ id: "laptop", name: "Laptop" }, { id: "default", name: "Default" }],
    save: async (v: { id: string; name: string } | null, env) => {
      const p = await loaded(env);
      return p.sets.pickSet(v!.id) ? new Response("{}") : new Response(JSON.stringify({ error: "no such set" }), { status: 404 });
    },
    places: {
      page: {
        seam: "src/lib/keyboard-sets.ts pickSet → putInForce: the key table in force (src/commands/keys.ts effectiveChord) and the one remembered",
        observe: inForce,
        expect: (v: { id: string } | null) => {
          const fires = v?.id === "laptop" ? "Alt+Y" : defaultChord;
          return { fires, remembered: fires };
        },
        opened: OTHER_PAGE,
      },
    },
  },
} satisfies Record<string, SettingBinding>;
