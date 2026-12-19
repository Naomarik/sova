// Run: pnpm test -- server/settings-proof/self-test.test.ts
// The settings proof, tested with deliberately broken settings (al_1 a3): a proof that stays green when
// the link between a save and a place is broken proves nothing. Each mutant breaks that link the way
// history did, on real bindings (Settings → Organizations), and the proof must turn red for it:
// - disconnected: the place reads a copy the save never reached;
// - constant: the place acts on the default whatever is saved;
// - wrong polarity: a switch followed backwards (another value for a number: the one before);
// - wrong scope: the value lands on a neighbouring setting of the same store;
// - omitted: a place the declaration names that the binding doesn't prove, or the reverse;
// - an expectation that can't tell values apart;
// - cached at start: a thing made before the save keeps what it did then (a place-side mutant);
// - writes nothing: the save answers yes and keeps nothing (read back from the store, it holds the earlier value);
// and the known-red case: Slim tools at 0090cc094, saved and shown while the chat's start set the flag
// regardless (server/chat-manager.ts at that commit: `flags.slimTools` always on). That place is a
// stand-in written to behave as that commit did, not the old tree's code: a unit file can't check it out.
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { pathWithoutClaude } from "../testing/path-without-claude";

process.env.PATH = pathWithoutClaude();
mkdirSync(join(scratchAgentDir, "sessions", "live"), { recursive: true });
await import("../testing/in-process-chats");
const { SETTINGS, setting } = await import("../../shared/settings");
const { edgesOf, partsFailures, proveAction, proveOnePlace, proveSetting } = await import("./engine.test.helper");
type Binding = import("./engine.test.helper").SettingBinding;
type MutantKind = import("./engine.test.helper").MutantKind;
const { ORGANIZATIONS_BINDINGS: B } = await import("./bindings/organizations.test.helper");
const { DECISIONS_BINDINGS: D } = await import("./bindings/decisions.test.helper");
const { SUMMARIES_BINDINGS: SB } = await import("./bindings/summaries.test.helper");
const { proofEnv, json } = await import("./harness.test.helper");
const { disposeAllChats } = await import("../chat-manager");
const env = await proofEnv(scratchAgentDir);
after(async () => {
  await disposeAllChats();
  dropScratchAgentDir();
});

const S = SETTINGS;
/** A switch, a bounded number, and a switch followed through a chat's next message (the labeller's wiring). */
const SUBJECTS = [
  [S["organizations.photos"], B["organizations.photos"] as Binding],
  [S["organizations.messages-max"], B["organizations.messages-max"] as Binding],
  // A place driven through a production wiring module (the message labeller's), with a handle on an open chat.
  [S["decisions.message-labels"], D["decisions.message-labels"] as Binding],
] as const;

/** Photos' gathering-sessions path through server/baton-images.ts photosFor: the first of that place's paths (the run's
    prompt and the strip's line are proven beside it). Each check below narrows the place to that one path. */
const photosPlace = (b: Binding) => {
  const p = b.places["gathering-sessions"];
  return (Array.isArray(p) ? p[0] : p) as import("./engine.test.helper").PlaceProof<boolean, boolean>;
};

test("each subject is proven as it stands (so a red below is the mutant's)", async () => {
  for (const [d, b] of SUBJECTS) assert.deepEqual(await proveSetting(d, b, env), [], d.id);
});

test("a broken link between the save and the place turns the proof red, every way", async () => {
  // Each mutant on one subject, so every subject meets one and the file stays quick.
  const [photos, limit, labels] = SUBJECTS;
  const cases: [readonly [import("../../shared/settings").Setting<any>, Binding], MutantKind][] = [
    [limit, "disconnected"],
    [labels, "constant"],
    [photos, "wrong-polarity"],
    // Only where the promise is "from its next use": a new-sessions-only setting keeps its start value on purpose.
    [labels, "cached-at-start"],
  ];
  for (const [[d, b], kind] of cases) {
    const fails = await proveSetting(d, b, env, { kind });
    assert.ok(fails.length > 0, `${d.id} stayed green with the place ${kind}`);
    assert.ok(fails.some((f) => /expected|should/.test(f)), `${d.id} ${kind}: red for the outcome, not something else: ${fails[0]}`);
  }
  // Wrong scope: the per-message limit lands on the per-conversation one, its neighbour in the same file.
  const fails = await proveSetting(S["organizations.photos-per-message"], B["organizations.photos-per-message"] as Binding, env, {
    kind: "wrong-scope",
    sibling: S["organizations.photos-per-conversation"],
  });
  assert.ok(fails.length > 0, "the per-message limit stayed green when its value landed on the per-conversation one");
});

test("storage: a save that answers yes and keeps nothing, one that erases its neighbour, and a refusal that writes are red", async () => {
  const { readKey, removeKey, writeKey } = await import("./store-io.test.helper");
  const [, [d, b]] = SUBJECTS;
  // Answers 200 and writes nothing: read back through its owner, the store holds the earlier value.
  const nothing = await proveSetting(d, b, env, { kind: "writes-nothing" });
  assert.ok(nothing.some((f) => f.startsWith(`${d.id}: saving `) && f.includes("was answered yes, and baton read back through its owner holds")), JSON.stringify(nothing));
  // Keeps its own key and drops every other one of its store: the neighbour seeded beside it is gone.
  const erasing: Binding = {
    ...b,
    save: async (v, e) => {
      const r = await b.save(v, e);
      const own = readKey(e.files, d.store, d.key);
      removeKey(e.files, d.store, "");
      if (own.found) writeKey(e.files, d.store, d.key, own.value);
      return r;
    },
  };
  const erased = await proveSetting(d, erasing, env);
  assert.ok(erased.some((f) => f.startsWith(`${d.id}: saving `) && f.includes(", kept beside it in baton: it held ")), JSON.stringify(erased));
  // Refused, and wrote anyway: the store's bytes changed.
  const leaky: Binding = {
    ...b,
    save: async (v, e) => {
      const r = await b.save(v, e);
      if (!r.ok) writeKey(e.files, d.store, "proofLeak", true);
      return r;
    },
  };
  const leaked = await proveSetting(d, leaky, env);
  assert.ok(leaked.some((f) => /: refusing .* changed baton's file; a refused or declined save must leave it byte for byte/.test(f)), JSON.stringify(leaked));
  // And the subject as it stands still passes, so each red above is its breakage's.
  assert.deepEqual(await proveSetting(d, b, env), []);
});

test("a place that keeps the value it had when it started, where the promise is from its next use, is red", async () => {
  // Photos are followed by every session from its next message: a session that took the switch once,
  // at its start, and kept it is the stale cache this catches.
  const d = S["organizations.photos"];
  const b = B["organizations.photos"] as Binding;
  const p = photosPlace(b);
  const stale = { take: async (e: typeof env) => p.observe(e), observe: async (h: unknown) => h as boolean };
  const fails = await proveSetting(d, { ...b, places: { ...b.places, "gathering-sessions": { ...p, opened: stale } } }, env);
  assert.ok(fails.some((f) => /should follow it to/.test(f)), `a stale session passed: ${JSON.stringify(fails)}`);
});

test("a place the declaration names but the binding doesn't prove, or the reverse, is red", async () => {
  const d = S["organizations.photos"];
  const b = B["organizations.photos"] as Binding;
  const none = await proveSetting(d, { ...b, places: {} }, env);
  assert.ok(none.some((f) => f.startsWith("organizations.photos: gathering-sessions (") && f.includes("must follow it, and nothing proves it does")), JSON.stringify(none));
  const extra = await proveSetting(d, { ...b, places: { ...b.places, overseer: b.places["gathering-sessions"] } }, env);
  assert.deepEqual(extra, ["organizations.photos: proven in overseer, which its declaration doesn't name"]);
});

test("a context two followers share is proven once per follower: one proven, one not, is red", async () => {
  // Label your messages: in open chats both the labeller (server/message-labeller.ts) and the recorder of
  // presses and landings (server/message-labels.ts) follow it. A proof of the first doesn't cover the second.
  const d = S["decisions.message-labels"];
  const b = D["decisions.message-labels"] as Binding;
  type Proof = import("./engine.test.helper").PlaceProof<boolean>;
  const entries = b.places["open-chats"] as readonly Proof[];
  const proven = entries.filter((e) => e.seam.startsWith("server/message-labeller.ts"));
  assert.equal(proven.length, 1);
  const one = await proveSetting(d, { ...b, places: { ...b.places, "open-chats": proven } }, env);
  assert.deepEqual(one, ["decisions.message-labels: open-chats (server/message-labels.ts) must follow it, and nothing proves it does (a proof must name server/message-labels.ts)"]);
  // A proof whose seam names none of the context's modules covers nobody, even beside proofs that do.
  const stray = { ...proven[0]!, seam: "server/somewhere-else.ts f" };
  const off = await proveSetting(d, { ...b, places: { ...b.places, "open-chats": [...entries, stray] } }, env);
  assert.ok(off.some((f) => f.startsWith("decisions.message-labels × open-chats: proven at server/somewhere-else.ts f, which names no module")), JSON.stringify(off));
  // A follower waiting by name must be one of the context's.
  const wrong = await proveSetting(d, { ...b, places: { ...b.places, "open-chats": [...proven, { pending: "x", by: "server/usage-routes.ts" }] } }, env);
  assert.ok(wrong.includes("decisions.message-labels × open-chats: pending for server/usage-routes.ts, which no follower there names"), JSON.stringify(wrong));
  // A follower that names no module would be served by its neighbour's proof: refused.
  const bare = { ...d, followers: d.followers.map((f, i) => (i === 0 ? { ...f, by: undefined } : f)) } as unknown as typeof d;
  const noBy = await proveSetting(bare, b, env);
  assert.ok(noBy.some((f) => f.startsWith("decisions.message-labels: open-chats (") && f.endsWith("names no module that acts on it (by), so no proof can be told to be its own")), JSON.stringify(noBy));
});

test("two start paths sharing an intermediate: a proof at the intermediate proves neither", async () => {
  // As a new chat's two start paths (cold, warm-up) both reach one shared module: the bug may be in which
  // value each caller hands it, so each path's proof must name its own call site.
  const twoPaths = setting<boolean>({
    id: "experimental.two-paths",
    kind: "switch",
    label: "Two paths",
    default: false,
    store: "web",
    key: "experimental.twoPaths",
    save: "staged",
    followers: [
      { context: "new-chats", when: "next-new-chat", by: ["server/cold-start.ts", "server/shared-start.ts"] },
      { context: "new-chats", when: "next-new-chat", by: ["server/warm-start.ts", "server/shared-start.ts"] },
    ],
  });
  const at = (seam: string) => ({ seam, observe: async () => true, expect: (v: boolean) => v, opened: { none: "a stand-in" } });
  const shared = await proveSetting(twoPaths, { save: async () => new Response("{}"), places: { "new-chats": at("server/shared-start.ts startWith") } }, env);
  assert.ok(shared.some((f) => f.includes("(server/cold-start.ts, server/shared-start.ts) must follow it")), JSON.stringify(shared));
  assert.ok(shared.some((f) => f.includes("(server/warm-start.ts, server/shared-start.ts) must follow it")), JSON.stringify(shared));
  assert.ok(shared.some((f) => f.includes("proven at server/shared-start.ts startWith, which names no module")), JSON.stringify(shared));
  // Each at its own call site: covered (what's left is the stand-ins' outcome, not coverage).
  const own = await proveSetting(twoPaths, { save: async () => new Response("{}"), places: { "new-chats": [at("server/cold-start.ts start"), at("server/warm-start.ts take")] } }, env);
  assert.ok(!own.some((f) => /must follow it|names no module/.test(f)), JSON.stringify(own));
});

test("two followers of one place at different moments each judge their own path: one at once, one from the next load", async () => {
  // As Themes' window (painted at once) and its next page (painted before its first frame): a page loaded before the save
  // keeps what it wore, the window follows. Each path's handle is judged by its own follower's moment only.
  const twoMoments = setting<boolean>({
    id: "experimental.two-moments",
    kind: "switch",
    label: "Two moments",
    default: false,
    store: "browser-row-hover-card",
    key: "",
    save: "immediate",
    followers: [
      { context: "page", when: "at-once", by: ["src/lib/window.ts"] },
      { context: "page", when: "next-reload", by: ["src/lib/next-page.ts"] },
    ],
  });
  let saved = false;
  const live = async () => saved;
  const binding: Binding = {
    save: async (v: boolean) => ((saved = v), new Response("{}")),
    places: {
      page: [
        { seam: "src/lib/window.ts paint", observe: live, expect: (v: boolean) => v, opened: { take: live, observe: live } },
        { seam: "src/lib/next-page.ts prepaint", observe: live, expect: (v: boolean) => v, opened: { take: live, observe: async (h: unknown) => h as boolean } },
      ],
    },
  };
  assert.deepEqual(await proveSetting(twoMoments, binding, env), []);
  // The next page's handle following the save is red: it keeps what it was loaded with.
  const [win, next] = binding.places.page as import("./engine.test.helper").PlaceProof<boolean>[];
  const follows = await proveSetting(twoMoments, { ...binding, places: { page: [win!, { ...next!, opened: { take: live, observe: live } }] } }, env);
  assert.ok(follows.some((f) => /src\/lib\/next-page\.ts prepaint\): one made before saving true should keep false, got true/.test(f)), JSON.stringify(follows));
});

test("a place that follows from its next pass is looked at either side of one: following at once, never, or with no pass driven, is red", async () => {
  // As the pool agent's: a save is written at once, and a place reads what the agent's last pass made of it.
  const nextPass = setting<boolean>({
    id: "experimental.next-pass",
    kind: "switch",
    label: "Next pass",
    default: false,
    store: "web",
    key: "experimental.nextPass",
    save: "immediate",
    followers: [{ context: "accounts", when: "next-pass", by: ["server/agent.ts"] }],
  });
  let saved = false;
  let passed = false;
  const pass = { name: "the agent's pass", run: async () => void (passed = saved) };
  const place = { seam: "server/agent.ts tick", observe: async () => passed, expect: (v: boolean) => v, opened: { none: "a stand-in" } };
  const save = async (v: boolean) => (typeof v !== "boolean" ? new Response("not a switch", { status: 400 }) : ((saved = v), new Response("{}")));
  // The store is never written here: what the proof removes as "nothing stored" is the stand-in's default.
  const prepare = async () => void ((saved = false), (passed = false));
  const run = (p: import("./engine.test.helper").PlaceProof<boolean>) => proveSetting(nextPass, { save, prepare, places: { accounts: p } }, env);
  assert.deepEqual(await run({ ...place, step: pass }), []);
  // Already following at the save: red before the pass.
  const atOnce = await run({ ...place, observe: async () => saved, step: pass });
  assert.ok(atOnce.some((f) => /after saving true, before the agent's pass: expected false, got true/.test(f)), JSON.stringify(atOnce));
  // Never following: red after it.
  const never = await run({ ...place, step: { ...pass, run: async () => {} } });
  assert.ok(never.some((f) => /after saving true, after the agent's pass: expected true, got false/.test(f)), JSON.stringify(never));
  // No pass driven: refused before anything runs, as is a pass driven where the promise is at once.
  assert.deepEqual(await run(place), ["experimental.next-pass × accounts (server/agent.ts tick): follows it from its next pass, and its proof drives no pass (step), so a place that follows at once, or never, would pass"]);
  const atOnceDecl = { ...nextPass, followers: [{ ...nextPass.followers[0]!, when: "at-once" }] } as typeof nextPass;
  assert.deepEqual(await proveSetting(atOnceDecl, { save, prepare, places: { accounts: { ...place, step: pass } } }, env), [
    "experimental.next-pass × accounts (server/agent.ts tick): its proof drives the agent's pass (step), and no follower it proves waits for one, so a place promised at once would pass while it lags",
  ]);
});

test("a question a function builds is asked in exactly its words, case by case; a changed sentence, a seam not naming the function, or no words built, is red", async () => {
  // The keys' declaration (its question built by src/lib/keyboard-edits.ts recordingQuestion), on a stand-in place.
  // Under an id of its own: its save is a stand-in that keeps nothing in the keys' store, so nothing is read back.
  const d = { ...S["keyboard.sets"], id: "self-test.keys-stand-in" } as typeof S["keyboard.sets"];
  let now: unknown = d.default;
  const place = { seam: "src/lib/keyboard-sets.ts stand-in", observe: async () => now, expect: (v: unknown) => v, opened: { none: "a stand-in" } };
  const QUESTION = "Alt+Y is New Chat's key. Use it here, and New Chat loses its key.";
  const step = (asked: string, built: string | null) => async (answer: boolean) => (answer && (now = ["recorded"]), { asked, sent: answer, built });
  const bound = (confirm: Binding["confirm"]): Binding => ({ values: [["one"], ["two"]], save: async (v) => ((now = v), new Response("{}")), places: { page: place }, confirm });
  const seam = "src/lib/keyboard-edits.ts recordingQuestion";
  // Two cases, each accepted saves its own key: the next starts from the last good value again.
  assert.deepEqual(await proveSetting(d, bound({ seam, cases: [{ what: "a clash", step: step(QUESTION, QUESTION) }, { what: "a warning", step: step("Alt+D moves to the address bar.", "Alt+D moves to the address bar.") }] }), env), []);
  const changed = await proveSetting(d, bound({ seam, cases: [{ what: "a clash", step: step(`${QUESTION} Sure?`, QUESTION) }] }), env);
  assert.ok(changed.some((f) => /a clash\): asked .* not the words recordingQuestion built/.test(f)), JSON.stringify(changed));
  const elsewhere = await proveSetting(d, bound({ seam: "src/components/KeyboardSettings.tsx dialog", cases: [{ what: "a clash", step: step(QUESTION, QUESTION) }] }), env);
  assert.ok(elsewhere.some((f) => /built by src\/lib\/keyboard-edits\.ts recordingQuestion, and the confirmation's seam doesn't name that module/.test(f)), JSON.stringify(elsewhere));
  const unbuilt = await proveSetting(d, bound({ seam, cases: [{ what: "a clash", step: step(QUESTION, null) }] }), env);
  assert.ok(unbuilt.some((f) => /recordingQuestion built no question for this case/.test(f)), JSON.stringify(unbuilt));
});

test("a setting kept in the browser is saved by the page's own call: no generated malformed value is sent", async () => {
  const pageOnly = setting<boolean>({ id: "experimental.page-only", kind: "switch", label: "Page only", default: false, store: "browser-show-summaries", key: "", save: "immediate", followers: [{ context: "page", when: "at-once", by: ["src/lib/page-only.ts"] }] });
  let saved = false;
  const sent: unknown[] = [];
  const fails = await proveSetting(pageOnly, {
    save: async (v: boolean) => (sent.push(v), (saved = v), new Response("{}")),
    places: { page: { seam: "src/lib/page-only.ts read", observe: async () => saved, expect: (v: boolean) => v, opened: { none: "a stand-in" } } },
  }, env);
  assert.deepEqual(fails, []);
  assert.ok(!sent.includes("yes"), `a generated malformed value was saved: ${JSON.stringify(sent)}`);
});

test("a button whose press reaches nothing, or whose proof can't tell before from after, is red", async () => {
  // Shorten Long Titles, pressed through a route that answers and does nothing: the long title stays.
  const d = S["summaries.shorten-titles"];
  const b = SB["summaries.shorten-titles"] as import("./engine.test.helper").ActionBinding;
  const dead = await proveAction(d, b, env, async () => new Response("{}"));
  assert.ok(dead.some((f) => /after the press: expected "Proof Titled Session"/.test(f)), JSON.stringify(dead));
  const p = b.places.titles as import("./engine.test.helper").EffectProof;
  const same = await proveAction(d, { ...b, places: { titles: { ...p, after: p.before } } }, env);
  assert.ok(same.some((f) => /before and after are the same/.test(f)), JSON.stringify(same));
  // Proven as one effect in a test file of its own (proveOneEffect): the same rule, at that effect only; a module no
  // effect there names is refused before anything runs.
  const { proveOneEffect } = await import("./engine.test.helper");
  const by = d.effects.find((f) => f.context === "titles")!.by![0]!;
  assert.deepEqual(await proveOneEffect(d, "titles", by, b, p, env), []);
  assert.ok((await proveOneEffect(d, "titles", by, { ...b, press: async () => new Response("{}") }, p, env)).some((f) => /after the press/.test(f)));
  assert.deepEqual(await proveOneEffect(d, "titles", "server/elsewhere.ts", b, p, env), ["summaries.shorten-titles × titles: no one effect there names server/elsewhere.ts"]);
});

test("a button that asks first is proven asking in its words, sending nothing when declined and the press when accepted", async () => {
  const { action } = await import("../../shared/settings");
  const { pendingPlaces } = await import("./engine.test.helper");
  type ActionBinding = import("./engine.test.helper").ActionBinding;
  const d = S["summaries.shorten-titles"];
  const b = SB["summaries.shorten-titles"] as ActionBinding;
  // The same button, declared as asking first (a stand-in: today's asks nothing).
  const asking = action({ id: d.id, label: d.label, words: d.words, effects: d.effects, confirm: "Shorten {count} long titles?" });
  /** A screen's step: asks `asked`, and presses when `sends` says so for the answer given. */
  const screen = (asked: string | null, sends: (answer: boolean) => boolean): ActionBinding => ({
    ...b,
    confirm: { seam: "src/lib/stand-in.ts confirmShorten", step: async (answer, env) => (sends(answer) ? (await b.press(env), { asked, sent: true }) : { asked, sent: false }) },
  });
  assert.deepEqual(await proveAction(asking, screen("Shorten 3 long titles?", (a) => a), env), []);
  const silent = await proveAction(asking, screen(null, (a) => a), env);
  assert.ok(silent.some((f) => /asked nothing first/.test(f)), JSON.stringify(silent));
  const reworded = await proveAction(asking, screen("Shorten titles now?", (a) => a), env);
  assert.ok(reworded.some((f) => /asked "Shorten titles now\?", not "Shorten \{count\} long titles\?"/.test(f)), JSON.stringify(reworded));
  const ignoresNo = await proveAction(asking, screen("Shorten 3 long titles?", () => true), env);
  assert.ok(ignoresNo.some((f) => /declined: the press was sent/.test(f)), JSON.stringify(ignoresNo));
  assert.ok(ignoresNo.some((f) => /after a declined confirmation: expected/.test(f)), JSON.stringify(ignoresNo));
  // Bound exactly when declared: missing on one that asks, present on one that doesn't; pending is counted.
  assert.ok((await proveAction(asking, b, env)).some((f) => /asks first .*nothing proves it does/.test(f)));
  assert.ok((await proveAction(d, screen("Shorten 3 long titles?", (a) => a), env)).some((f) => /says it asks nothing first/.test(f)));
  const waits = { ...b, confirm: { pending: "its dialog lives in the component" } };
  assert.deepEqual(pendingPlaces(d.id, waits), [`${d.id} × confirm`]);
});

test("a setting that asks before a change is proven asking, nothing saved when declined; one that stops asking is red", async () => {
  const d = S["organizations.photos"];
  const b = B["organizations.photos"] as Binding;
  // The switch, declared as asking first (a stand-in: today's asks nothing).
  const asking = setting<boolean>({ ...(d as unknown as Parameters<typeof setting<boolean>>[0]), confirm: "Stop {who} sending photos?" });
  /** A screen's step: asks `asked`, and saves the default (the proof ends on the other value) when `saves` says so. */
  const screen = (asked: string | null, saves: (answer: boolean) => boolean): Binding => ({
    ...b,
    confirm: { seam: "src/lib/stand-in.ts confirmPhotosOff", step: async (answer, e) => (saves(answer) ? (await b.save(d.default, e), { asked, sent: true }) : { asked, sent: false }) },
  });
  assert.deepEqual(await proveSetting(asking, screen("Stop people sending photos?", (a) => a), env), []);
  const silent = await proveSetting(asking, screen(null, (a) => a), env);
  assert.ok(silent.some((f) => /the change asked nothing first/.test(f)), JSON.stringify(silent));
  const ignoresNo = await proveSetting(asking, screen("Stop people sending photos?", () => true), env);
  assert.ok(ignoresNo.some((f) => /declined: the save was sent/.test(f)), JSON.stringify(ignoresNo));
  assert.ok(ignoresNo.some((f) => /after a declined confirmation: expected/.test(f)), JSON.stringify(ignoresNo));
  assert.ok((await proveSetting(asking, b, env)).some((f) => /asks first .*nothing proves it does/.test(f)));
});

test("a button on a setting's part is proven by the save's route or a value the binding tries; missing, stray, a route the saves never send, or a value never tried, is red", async () => {
  const d = S["organizations.photos"];
  const b = B["organizations.photos"] as Binding;
  const bound = (parts: Binding["parts"]): Binding => ({ ...b, parts });
  // Which buttons a binding must list: exactly its setting's ("<id>#<part>"), a pending one waiting.
  const parts = ["organizations.photos#save", "organizations.photos#reset", "organizations.messages-max#save"];
  const save = { by: "save", route: "PUT /api/baton/settings", note: "" } as const;
  assert.deepEqual(partsFailures(d.id, bound({ save, reset: { pending: "later" } }), parts), []);
  assert.match(partsFailures(d.id, bound({ save }), parts).join("\n"), /photos#reset: .*doesn't prove it/);
  assert.match(partsFailures(d.id, bound({ save, reset: { pending: "" }, extra: { pending: "" } }), parts).join("\n"), /photos#extra: .*no button/);
  // What each proves, as the proof runs.
  assert.deepEqual(await proveSetting(d, bound({ save, reset: { by: "value", value: d.default, route: "PUT /api/baton/settings", note: "" } }), env), []);
  const wrongRoute = await proveSetting(d, bound({ save: { ...save, route: "PUT /api/elsewhere" as const } }), env);
  assert.match(wrongRoute.join("\n"), /photos#save: proven as its save, and saving .* sent GET \/api\/baton\/settings, PUT \/api\/baton\/settings, not PUT \/api\/elsewhere/);
  assert.match((await proveSetting(d, bound({ reset: { by: "value", value: "never", route: "PUT /api/baton/settings", note: "" } }), env)).join("\n"), /photos#reset: proven by "never", a value its binding never tries/);
  // A value another part saves (Clear Override's, through its own route) isn't held to the save's route; every other value is.
  const cleared = (await proveSetting(d, bound({ save: { ...save, route: "PUT /api/elsewhere" as const }, reset: { by: "value", value: d.default, route: "PUT /api/baton/settings", note: "" } }), env)).join("\n");
  assert.match(cleared, new RegExp(`photos#save: proven as its save, and saving ${JSON.stringify(!d.default)} sent`));
  assert.doesNotMatch(cleared, new RegExp(`saving ${JSON.stringify(d.default)} sent`));
  // And that value must go through the button's own route.
  assert.match((await proveSetting(d, bound({ save, reset: { by: "value", value: d.default, route: "DELETE /api/baton/settings", note: "" } }), env)).join("\n"), new RegExp(`photos#reset: proven by saving ${JSON.stringify(d.default)}, and that save sent .*not its own DELETE /api/baton/settings`));
});

test("a key its owner can't do without is proven missing with the store's file gone: left out as a key, every later save is refused, red", async () => {
  const [d, b] = SUBJECTS[0];
  const { readKey, storeFile } = await import("./store-io.test.helper");
  const { existsSync } = await import("node:fs");
  // A stand-in owner that reads its file without the key as unreadable, and refuses to save over it (outreach.json's sender).
  const strict: Binding = {
    ...b,
    // What it needs first is saved through it, so its file holds the key.
    prepare: async (e) => void (await b.save(d.default, e)),
    save: async (v, e) => (existsSync(storeFile(e.files, d.store)) && !readKey(e.files, d.store, d.key).found ? new Response("can't be read: fix or remove it first", { status: 400 }) : b.save(v, e)),
  };
  assert.match((await proveSetting(d, strict, env)).join("\n"), /was refused \(400: can't be read/);
  assert.deepEqual(await proveSetting(d, { ...strict, missing: { noFile: "the stand-in owner" } }, env), []);
});

test("a place that follows saves only is restarted before it is looked at with nothing stored, and only then: one that ignores saves stays red", async () => {
  const [d, b] = SUBJECTS[0];
  type Place = import("./engine.test.helper").PlaceProof<boolean, boolean>;
  const p: Place = photosPlace(b);
  // A stand-in place that takes the switch when it is made and on each save's change event, never from its file
  // edited by hand (the share listener's promise): `held` is what it acts on, taken through the real place.
  let held: boolean | undefined;
  const make = async (e: typeof env) => void (held = await p.observe(e));
  const standIn = (followsSaves: boolean): Binding => ({
    ...b,
    // Made while the other value is saved, so a key removed by hand that it never sees leaves it on that one.
    prepare: async (e) => {
      await b.prepare?.(e);
      assert.ok((await b.save(!d.default, e)).ok);
      await make(e);
    },
    save: async (v, e) => {
      const res = await b.save(v, e);
      if (followsSaves) await make(e);
      return res;
    },
  });
  const restart = { why: "the stand-in follows saves only", run: make };
  const followsSavesOnlyOf = (): Place => ({ ...p, observe: async () => held! });
  const followsSavesOnly = followsSavesOnlyOf();
  // One place, its first module: the gathering sessions' (the other place has a rate limit of its own).
  // The engine's own rule, proven on the setting narrowed to that one follower (as proveOnePlace narrows it): a real
  // proof's restart must be reviewed (settings-proof/restart/<screen>.json), and proveOnePlace refuses this stand-in's.
  const one = { ...d, followers: d.followers.filter((f) => f.context === "gathering-sessions" && f.by?.includes("server/baton-images.ts")) } as unknown as typeof d;
  const prove = (x: Binding, place: Place) => proveSetting(one, { ...x, places: { "gathering-sessions": place } }, env);
  const unreviewed = await proveOnePlace(d, "gathering-sessions", "server/baton-images.ts", standIn(true), { ...followsSavesOnlyOf(), restart }, env);
  assert.match(unreviewed.join("\n"), /a restart not reviewed: list it in settings-proof\/restart\/<screen>.json/);
  // Without it, the key removed by hand isn't seen: red with nothing stored, and only there.
  const bare = await prove(standIn(true), followsSavesOnly);
  assert.ok(bare.length > 0 && bare.every((f) => /with nothing stored/.test(f)), `without a restart: ${JSON.stringify(bare)}`);
  assert.deepEqual(await prove(standIn(true), { ...followsSavesOnly, restart }), []);
  // A place that ignores saves isn't rescued by its restart: every save after the missing step is red.
  const deaf = await prove(standIn(false), { ...followsSavesOnly, restart });
  assert.ok(deaf.some((f) => /after saving/.test(f)), `a place ignoring saves passed with a restart: ${JSON.stringify(deaf)}`);
  // A restart that throws is red.
  const threw = await prove(standIn(true), { ...p, restart: { ...restart, run: () => Promise.reject(new Error("no start")) } });
  assert.ok(threw.some((f) => /its restart threw: no start/.test(f)), JSON.stringify(threw));
});

test("a switch is tried on and off: a default that is neither (absent: it follows something else) is the missing step's, never saved", () => {
  const d = S["organizations.photos"];
  assert.deepEqual(edgesOf(d), [!d.default, d.default]);
  assert.deepEqual(edgesOf({ ...d, default: null } as never), [true, false]);
});

test("a button that is a step of an action is proven by its press's route, a refusal, its confirmation or an effect of its own; missing, stray, or one that proves nothing, is red", async () => {
  type ActionBinding = import("./engine.test.helper").ActionBinding;
  type EffectProof = import("./engine.test.helper").EffectProof;
  const d = S["summaries.shorten-titles"];
  const b = SB["summaries.shorten-titles"] as ActionBinding;
  const bound = (parts: ActionBinding["parts"]): ActionBinding => ({ ...b, parts });
  // Which steps a binding must list: exactly its action's ("<id>#<part>"), a pending one waiting.
  const steps = ["summaries.shorten-titles#again", "summaries.shorten-titles#stop", "summaries.titles-on#save"];
  const again = { by: "press", route: "POST /api/sessions/shorten-titles", note: "" } as const;
  assert.deepEqual(partsFailures(d.id, bound({ again, stop: { pending: "later" } }), steps), []);
  assert.match(partsFailures(d.id, bound({ again }), steps).join("\n"), /shorten-titles#stop: .*doesn't prove it/);
  assert.match(partsFailures(d.id, bound({ again, stop: { pending: "" }, extra: { pending: "" } }), steps).join("\n"), /shorten-titles#extra: .*no button/);
  // A step with an effect of its own, pressed on a fresh thing: one that does the work passes, one that does nothing is red.
  const titles = b.places.titles as EffectProof;
  const own = { by: "effect", context: "titles", proof: titles, note: "" } as const;
  const refusal = { by: "refusal", what: "a dryRun that isn't true or false", note: "" } as const;
  assert.deepEqual(await proveAction(d, bound({ again, stop: { ...own, press: b.press }, no: refusal }), env), []);
  const dead = await proveAction(d, bound({ stop: { ...own, press: async () => new Response("{}") } }), env);
  assert.match(dead.join("\n"), /shorten-titles#stop × titles .* after the step: expected "Proof Titled Session"/);
  // What each proves, checked: a route the press never sends, a refusal it doesn't have, a confirmation it doesn't bind,
  // an effect at a place it doesn't name, at a seam naming no module of that place, or one that can't tell before from after.
  const wrongRoute = await proveAction(d, bound({ again: { ...again, route: "POST /api/elsewhere" as const } }), env);
  assert.match(wrongRoute.join("\n"), /shorten-titles#again: proven as its press, and pressing sent POST \/api\/sessions\/shorten-titles, not POST \/api\/elsewhere/);
  const unchecked = await proveAction(d, bound({
    no: { ...refusal, what: "something it never refuses" },
    yes: { by: "confirm", note: "" },
    off: { ...own, context: "overseer" as const, press: b.press },
    stray: { ...own, proof: { ...titles, seam: "server/somewhere-else.ts f" }, press: b.press },
    same: { ...own, proof: { ...titles, after: titles.before }, press: b.press },
  }), env);
  assert.deepEqual(unchecked, [
    'summaries.shorten-titles#no: proven by the refusal "something it never refuses", which its binding doesn\'t have',
    "summaries.shorten-titles#yes: proven as its confirmation's accepted press, and its confirmation isn't bound (make the part pending too)",
    "summaries.shorten-titles#off: proven in overseer, which its declaration doesn't name",
    "summaries.shorten-titles#stray × titles: proven at server/somewhere-else.ts f, which names no module that acts there (server/session-autotitle.ts)",
    `summaries.shorten-titles#same × titles (${titles.seam}): before and after are the same (${JSON.stringify(titles.before)}), so a step that does nothing would pass`,
  ]);
  // A press or refusal runs only at a proven place: with every place waiting, it proves nothing.
  const waiting = await proveAction(d, { ...bound({ again }), places: { titles: { pending: "later" } } }, env);
  assert.ok(waiting.includes("summaries.shorten-titles#again: proven by its press, which runs only at a proven place, and every place waits"), JSON.stringify(waiting));
});

test("an expectation that can't tell the values apart is refused before anything runs", async () => {
  const d = S["organizations.photos"];
  const b = B["organizations.photos"] as Binding;
  const p = photosPlace(b);
  const fails = await proveSetting(d, { ...b, places: { ...b.places, "gathering-sessions": { ...p, expect: () => true } } }, env);
  assert.equal(fails.length, 1);
  assert.match(fails[0]!, /every value tried is expected to come out the same/);
});

test("known red: Slim tools at 0090cc094, saved while the chat's start set the flag regardless", async () => {
  const slim = setting<boolean>({
    id: "experimental.slim-tools",
    kind: "switch",
    label: "Slim tools",
    default: false,
    store: "web",
    key: "experimental.slimTools",
    save: "staged",
    followers: [{ context: "new-chats", when: "next-new-chat", by: ["server/chat-manager.ts"] }],
  });
  const fails = await proveSetting(slim, {
    save: (v, e) => e.request("/api/settings", json("PUT", { experimental: { slimTools: v } })),
    places: {
      // server/chat-manager.ts at 0090cc094: `flags.slimTools` set for every main chat, the saved value unread.
      "new-chats": { seam: "server/chat-manager.ts (0090cc094) start flags", observe: async () => true, expect: (v: boolean) => v, opened: { none: "a stand-in" } },
    },
  }, env);
  assert.ok(fails.some((f) => /expected false, got true/.test(f)), `the dead switch passed: ${JSON.stringify(fails)}`);
});

test("a handle is taken only where something outlives the save under the value stored then: one never taken before any save is red", async () => {
  // As a merge queue step under the agents' limit: started while off, it holds nothing a save could reach.
  const held = setting<boolean>({
    id: "experimental.held",
    kind: "switch",
    label: "Held",
    default: false,
    store: "web",
    key: "experimental.held",
    save: "immediate",
    followers: [{ context: "merge-queue", when: "at-once", by: ["server/step.ts"] }],
  });
  const { NOTHING_OPEN } = await import("./engine.test.helper");
  let saved = false;
  const taken: boolean[] = [];
  const save = async (v: boolean) => (typeof v !== "boolean" ? new Response("not a switch", { status: 400 }) : ((saved = v), new Response("{}")));
  const prepare = async () => void ((saved = false), (taken.length = 0));
  const place = (take: () => Promise<unknown>) => ({ seam: "server/step.ts hold", observe: async () => saved, expect: (v: boolean) => v, opened: { take, observe: async () => saved } });
  const run = (take: () => Promise<unknown>) => proveSetting(held, { save, prepare, places: { "merge-queue": place(take) } }, env);
  // Open only while on: the saves made while it was on take a handle, the others none.
  assert.deepEqual(await run(async () => (taken.push(saved), saved ? "a step" : NOTHING_OPEN)), []);
  assert.ok(taken.includes(true) && taken.includes(false), JSON.stringify(taken));
  // Never open: red, whatever the place does.
  assert.deepEqual(await run(async () => NOTHING_OPEN), ["experimental.held (server/step.ts hold): its opened handle found nothing open before every save, so nothing proves what a thing made before a save does"]);
  // A handle that is taken still judges: one that keeps the earlier value where the moment is at once is red.
  const keeps = await proveSetting(held, { save, prepare, places: { "merge-queue": { ...place(async () => (saved ? saved : NOTHING_OPEN)), opened: { take: async () => (saved ? saved : NOTHING_OPEN), observe: async (h: unknown) => h as boolean } } } }, env);
  assert.ok(keeps.some((f) => /one made before saving false should follow it to false, got true/.test(f)), JSON.stringify(keeps));
  // The merge queue's next step is driven as a pass is: a proof that drives none is refused.
  const nextStep = { ...held, followers: [{ ...held.followers[0]!, when: "next-step" }] } as typeof held;
  assert.deepEqual(await proveSetting(nextStep, { save, prepare, places: { "merge-queue": { ...place(async () => NOTHING_OPEN), opened: { none: "a stand-in" } } } }, env), [
    "experimental.held × merge-queue (server/step.ts hold): follows it from its next step, and its proof drives no step (step), so a place that follows at once, or never, would pass",
  ]);
});
