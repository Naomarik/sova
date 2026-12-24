// The batch runner over the real worker registry and a stand-in for the chat processes: no process, no socket.
// What each discriminating case rules out is named where it matters.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";

process.env.PI_CODING_AGENT_DIR = mkdtempSync(join(tmpdir(), "design-batch-"));
const { DESIGN_FIX_TRIES } = await import("../../shared/design");
const { setCoordinatorPorts } = await import("./coordinator");
const { assertLaunchAllowed, deleteDesign, deliverDesign, DesignLimitError, installDesignHost, launchDesigns, forgetFollowing, newDesign, pageProblem, postDesign, pump, reattachDesigns, removeDesign, restoreDesign, retryDesign, onDesignHandIn, onLiveFrame, setDesignModelSourceForTest, setDesignOutputLimitForTest, setDesignQuietClockForTest, setDesignQuietMsForTest, specFor, stopDesign, takeBackDesign } = await import("./batch");
const { forgetLanes } = await import("./waiting");
const { setOwnImageDepsForTest } = await import("./asset-routes");
const { lookbookNormalize } = await import("./transcript");
const history = await import("./history");
const store = await import("./store");
const { sessionDesignTools } = await import("./tools");
const { WorkerRegistry } = await import("../chat-workers");
const { clearLivePage, livePage } = await import("./live");
const { servedOnTakeBack } = await import("../chat-host");
const { acquireSlot, queueSnapshot } = await import("../../pi-config/extensions/provider-limits/gate.ts");
const { designStatusWords } = await import("./status-words");

const PAGE = "<!doctype html><html><body>hi</body></html>";
const NOTE = { layout: "l", sections: "s", type: "t", color: "c" };

type Rec = { chatId: string; spec: { kind: string; extensions: string[]; builtins: unknown; appendSystemPrompt: string | null } };
interface Fake {
  rec: Rec;
  mirror: { sessionId: string; running: boolean; starting: boolean; compacting: boolean; model: null; thinking: string; worker: { proc: string; seq: number; lastSettled: unknown } };
  at: { pid: number; unit: string };
  closed: boolean;
  sends: { text: string; key: string; delivery?: string; report?: boolean }[];
  queued: boolean;
  call(m: string, a: unknown): Promise<unknown>;
}

let n = 0;
/** Starts the registry asked the host for; while a gate is set they wait for it, and the numbered ones then fail. */
let startCalls = 0;
let startGate: Promise<void> | null = null;
let failingStarts = new Set<number>();
function holdStarts(): () => void {
  let open!: () => void;
  startGate = new Promise<void>((r) => (open = r));
  return () => {
    startGate = null;
    open();
  };
}
let parentOpens = 0;
let fakes: Fake[];
let registry: InstanceType<typeof WorkerRegistry>;
let parent: { sessionId: string; path: string };
let dir: string;

function makeRegistry(): void {
  registry = new WorkerRegistry(
    {
      start: async (rec) => {
        const call = ++startCalls;
        if (startGate) await startGate;
        if (failingStarts.has(call)) throw new Error(`start ${call} failed`);
        const f: Fake = {
          rec: rec as unknown as Rec,
          mirror: { sessionId: rec.chatId, running: false, starting: false, compacting: false, model: null, thinking: "low", worker: { proc: `p${++n}`, seq: 0, lastSettled: null } },
          at: { pid: n, unit: "u" },
          closed: false,
          sends: [],
          queued: false,
          call: async (m, a) => {
            if (m === "send") {
              f.sends.push(a as Fake["sends"][number]);
              // As a real session does: a message that starts a turn is told of, by its key, before its receipt.
              if (!f.queued) {
                takes(f, f.sends.at(-1)!.key);
                working(f, true);
              }
              return { queued: f.queued, turnId: null };
            }
            return null;
          },
        };
        fakes.push(f);
        return f as never;
      },
      stop: async () => {},
    },
    { dir: () => dir, openParent: async () => void parentOpens++, archived: () => false },
  );
  installDesignHost({
    workers: (p) => registry.bind(p),
    owner: (chatId) => {
      const r = registry.record(chatId);
      return r ? { parent: { sessionId: r.parent.sessionId, path: r.parent.path }, workerId: r.parent.workerId } : undefined;
    },
    checkViews: (_p, label, version) => void viewChecks.push(`${label}${version}`),
  });
}

const seqs = new Map<Fake, number>();
const feed = (f: Fake, event: unknown): void => {
  const seq = (seqs.get(f) ?? 0) + 1;
  seqs.set(f, seq);
  registry.onFeed(f as never, { t: "feed", cursor: { proc: f.mirror.worker.proc, seq }, event } as never);
};
/** The session's turn begins with the message sent under `sendKey`. */
const takes = (f: Fake, sendKey: string): void => feed(f, { type: "message_start", message: { role: "user" }, sendKey });
/** The session runs a turn, or comes to rest with no turn's end to tell. */
const working = (f: Fake, on: boolean): void => {
  f.mirror.running = on;
  registry.onState(f as never);
};

/** The browser passes asked for, as label and version. */
const viewChecks: string[] = [];

const settleKeyed = new Map<Fake, number>();
function settle(f: Fake, outcome: "success" | "error" | "aborted" = "success", error?: string): void {
  const k = (settleKeyed.get(f) ?? 0) + 1;
  settleKeyed.set(f, k);
  f.mirror.running = false;
  f.mirror.worker.lastSettled = { key: `k${f.rec.chatId}#${k}`, outcome, ...(error ? { error } : {}) };
  registry.onState(f as never);
}
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
async function ticks(): Promise<void> {
  for (let i = 0; i < 20; i++) await tick();
}

async function waitFor(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(ok(), "never happened");
}

function newRun(models: string[], directions: string[], layouts: string[] = [], combine: "pair" | "every" = "pair"): string {
  const id = `r${++n}`;
  const now = new Date().toISOString();
  store.changeDesigns(parent.sessionId, (s) => {
    s.runs.push({
      id,
      phase: "setup",
      labels: [],
      createdAt: now,
      updatedAt: now,
      setup: { brief: "a page", models: models.map((ref) => ({ ref, name: ref, design: true, coordinator: false, vision: true, route: "tool" as const })), directions: directions.map((name) => ({ name, on: true })), layouts: layouts.map((name) => ({ name, on: true })), combine },
    });
    s.cwd = dir;
    s.parentPath = parent.path;
  });
  return id;
}

/** What the page sees waiting for a design: each message's words and state. */
const waits = (label: string) => (store.viewOf(parent.sessionId).designs.find((d) => d.label === label)?.waiting ?? []).map((m) => `${m.text}: ${m.state}${m.handed ? ", handed" : ""}`);
const stat = (label: string) => store.designOf(parent.sessionId, label)!;
const finish = async (f: Fake, label: string): Promise<void> => {
  const tools = sessionDesignTools(parent, label);
  const tool = (name: string) => tools.find((t) => t.name === name)!;
  await tool("design_stream").execute("t", { label, html: PAGE }, undefined, undefined, undefined);
  await tool("design_hand_in").execute("t", { label, note: NOTE }, undefined, undefined, undefined);
  settle(f);
};

/** Give `label` a finished version straight, its session's turn left to the caller. */
const finishInto = async (label: string): Promise<void> => {
  store.setPendingPage(parent.sessionId, label, PAGE);
  await sessionDesignTools(parent, label).find((t) => t.name === "design_hand_in")!.execute("t", { label, note: NOTE }, undefined, undefined, undefined);
};

beforeEach(() => {
  startCalls = 0;
  startGate = null;
  failingStarts = new Set();
  dir = mkdtempSync(join(tmpdir(), "design-batch-w-"));
  fakes = [];
  parentOpens = 0;
  settleKeyed.clear();
  parent = { sessionId: `s${++n}`, path: join(dir, "parent.jsonl") };
  makeRegistry();
  policy = { disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] };
  setDesignModelSourceForTest(async () => ({ listed: LISTED, policy, retired: new Set(["ollama-cloud/gone"]) }));
});

/** The models this server lists, for a design the Creative Director adds: two the Setup cards tick, and others. */
const listed = (ref: string, levels: string[] = ["off", "low", "medium", "high"], image = true) => ({ ref, provider: ref.split("/")[0]!, id: ref.split("/")[1]!, favorite: false, thinkingLevels: levels, ...(image ? { input: ["text", "image"] as ("text" | "image")[] } : {}) });
const LISTED = [listed("zai/a"), listed("zai/b"), listed("openai/astra", ["low", "high"], false), listed("ollama-cloud/gone")];
let policy: { disabledProviders: string[]; disabledModels: string[]; subagentDisabledProviders: string[]; subagentDisabledModels: string[] };
after(() => rmSync(process.env.PI_CODING_AGENT_DIR!, { recursive: true, force: true }));

test("a launch gives each model and direction its own label and session, and every one starts at once", async () => {
  const run = newRun(["zai/a", "zai/b"], ["Minimalist", "Heritage", "Immersive", "Playful"]);
  const labels = launchDesigns(parent, run, { brief: "the brief" });
  assert.deepEqual(labels, ["A", "B", "C", "D", "E", "F", "G", "H"]);
  await ticks();
  assert.equal(fakes.length, 8);
  assert.equal(new Set(store.viewOf(parent.sessionId).designs.map((d) => d.sessionId)).size, 8, "a session each");
  // A design session has no shell or file tools, and runs as its own kind.
  assert.deepEqual(fakes[0]!.rec.spec.builtins, []);
  assert.equal(fakes[0]!.rec.spec.kind, "design");
  assert.ok(fakes[0]!.sends[0]!.text.includes("the brief"));
  await finish(fakes[0]!, "A");
  await ticks();
  assert.equal(fakes.length, 8, "one done starts nothing more");
});

test("a launch past Z starts every design once, each in its own labelled session, and a message reaches one by its label", async () => {
  const run = newRun(Array.from({ length: 15 }, (_, i) => `zai/m${i}`), ["Minimalist", "Heritage"]);
  store.changeDesigns(parent.sessionId, (s) => void (s.runs.find((r) => r.id === run)!.confirmedDesigns = 30));
  const labels = launchDesigns(parent, run, {});
  assert.deepEqual([labels.length, ...labels.slice(24)], [30, "Y", "Z", "AA", "AB", "AC", "AD"]);
  for (let i = 0; i < 3; i++) pump(parent);
  await ticks();
  assert.equal(startCalls, 30);
  const ab = fakes.find((f) => f.rec.chatId === stat("AB").sessionId)!;
  await finish(ab, "AB");
  await waitFor(() => stat("AB").status === "ready");
  await ticks();
  assert.equal(store.readPage(parent.sessionId, "AB"), PAGE);
  await deliverDesign(parent, "AB", { text: "darker", key: "k", by: "user" });
  assert.equal(ab.sends.at(-1)!.text, "darker");
  assert.equal(startCalls, 30);
});

test("each design starts at its Setup row's effort: low when none is picked, the model's own when it offers none", async () => {
  const run = newRun(["zai/a", "zai/b", "zai/c"], ["Minimalist"]);
  store.changeDesigns(parent.sessionId, (s) => {
    const rows = s.runs.find((r) => r.id === run)!.setup.models;
    Object.assign(rows[0]!, { efforts: ["off", "low", "medium", "high"], effort: "high" });
    Object.assign(rows[1]!, { efforts: ["off", "low", "medium", "high"] });
    Object.assign(rows[2]!, { efforts: ["off"] });
  });
  const labels = launchDesigns(parent, run, { brief: "the brief" });
  assert.deepEqual(labels.map((l) => stat(l).effort), ["high", undefined, null], "recorded: high, low (none), the model's own (null)");
  // The session each would start runs at that level.
  assert.deepEqual(labels.map((l) => specFor(parent, stat(l), dir, "none").thinking), ["high", "low", null]);
});

test("a design takes its run's skills on its own record: its first message lists them, its reader reads them, and it keeps no built-ins", async () => {
  const skillDir = join(dir, ".agents", "skills", "brand");
  mkdirSync(skillDir, { recursive: true });
  writeFileSync(join(skillDir, "SKILL.md"), "---\nname: brand\ndescription: The house look.\n---\nUse --brand.");
  const run = newRun(["zai/a"], ["Minimalist"]);
  store.changeDesigns(parent.sessionId, (s) => void (s.runs.find((r) => r.id === run)!.skills = [{ name: "brand", description: "The house look.", dir: skillDir, from: "project" }]));
  launchDesigns(parent, run, { brief: "the brief" });
  await ticks();
  assert.deepEqual(stat("A").skills, [{ name: "brand", dir: skillDir }]);
  // Never pi's file tools for a designer, skills or not.
  assert.deepEqual(fakes[0]!.rec.spec.builtins, []);
  const first = fakes[0]!.sends[0]!.text;
  assert.match(first, /the brief[\s\S]*DESIGN SKILLS:[\s\S]*design_skill[\s\S]*- brand: The house look\./);
  const tools = sessionDesignTools(parent, "A");
  const reader = tools.find((t) => t.name === "design_skill")!;
  assert.ok(reader, "a design with skills gets the reader");
  const out = (await reader.execute("t", { skill: "brand", file: "SKILL.md" }, undefined, undefined, undefined)) as { content: { text: string }[] };
  assert.match(out.content[0]!.text, /Use --brand\./);
  assert.equal(stat("A").readingSkill, true, "its tile says it is reading the skill");
  await assert.rejects(reader.execute("t", { skill: "brand", file: "../../../../etc/passwd" }, undefined, undefined, undefined) as Promise<unknown>, /\.\./);
  // The page starting ends the reading.
  onLiveFrame(fakes[0]!.rec.chatId, { gen: 1, at: 0, text: "<!doctype html><html>" });
  assert.equal(stat("A").readingSkill, undefined);
  // A run with none: no reader, and nothing about skills in its message.
  const plain = newRun(["zai/a"], ["Heritage"]);
  const [label] = launchDesigns(parent, plain, { brief: "another" });
  await ticks();
  assert.ok(!sessionDesignTools(parent, label!).some((t) => t.name === "design_skill"));
  assert.equal(stat(label!).skills, undefined);
});

test("the designers get the skills as they stand at Start: one the main chat added on the brief, none it took off", async () => {
  const { editSetup } = await import("./setup-change");
  const { runSkills } = await import("./skills");
  const mk = (name: string) => {
    const d = join(dir, "kits", name);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, "SKILL.md"), `---\nname: ${name}\ndescription: ${name} rules\n---\n${name} body`);
    return { name, description: `${name} rules`, dir: d, from: "named" as const };
  };
  const run = newRun(["zai/a"], ["Minimalist"]);
  store.changeDesigns(parent.sessionId, (s) => {
    const r = s.runs.find((x) => x.id === run)!;
    r.phase = "brief";
    r.skills = [mk("brand"), mk("playwright")];
    r.brief = { rev: 1, textRev: 1, summary: "S", prompt: "P", promptBy: "coordinator", writing: null, conflict: null, questions: [], looks: {}, skills: ["brand", "playwright"] };
  });
  const tokens = mk("tokens");
  await editSetup(parent.sessionId, run, { skills: [tokens.dir], removeSkills: ["brand"] }, { addImages: async () => ({ names: [], refused: [] }), findSkills: (names) => runSkills(dir, names), runs: () => store.viewOf(parent.sessionId).runs });
  launchDesigns(parent, run, { brief: "the brief" });
  await ticks();
  assert.deepEqual(stat("A").skills?.map((k) => k.name), ["playwright", "tokens"]);
  const reader = sessionDesignTools(parent, "A").find((t) => t.name === "design_skill")!;
  assert.ok(reader, "design_skill is offered");
  const ok = (await reader.execute("t", { skill: "tokens", file: "SKILL.md" }, undefined, undefined, undefined)) as { content: { text: string }[] };
  assert.match(ok.content[0]!.text, /tokens body/);
  await assert.rejects(reader.execute("t", { skill: "brand", file: "SKILL.md" }, undefined, undefined, undefined) as Promise<unknown>, /No skill "brand"/);
});

test("a design reads only the skills its brief chose for the designers: design_skill refuses the run's others", async () => {
  const mk = (name: string) => {
    const d = join(dir, ".agents", "skills", name);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, "SKILL.md"), `---\nname: ${name}\ndescription: ${name} rules\n---\n${name} body`);
    return { name, description: `${name} rules`, dir: d, from: "project" as const };
  };
  const run = newRun(["zai/a"], ["Minimalist"]);
  store.changeDesigns(parent.sessionId, (s) => {
    const r = s.runs.find((x) => x.id === run)!;
    r.skills = [mk("brand"), mk("playwright")];
    r.brief = { rev: 1, textRev: 1, summary: "S", prompt: "P", promptBy: "coordinator", writing: null, conflict: null, questions: [], looks: {}, skills: ["brand"] };
  });
  launchDesigns(parent, run, { brief: "the brief" });
  await ticks();
  assert.deepEqual(stat("A").skills?.map((k) => k.name), ["brand"]);
  const first = fakes[0]!.sends[0]!.text;
  assert.match(first, /- brand: brand rules/);
  assert.doesNotMatch(first, /playwright/);
  const reader = sessionDesignTools(parent, "A").find((t) => t.name === "design_skill")!;
  const ok = (await reader.execute("t", { skill: "brand", file: "SKILL.md" }, undefined, undefined, undefined)) as { content: { text: string }[] };
  assert.match(ok.content[0]!.text, /brand body/);
  await assert.rejects(reader.execute("t", { skill: "playwright", file: "SKILL.md" }, undefined, undefined, undefined) as Promise<unknown>, /No skill "playwright"/);
  await assert.rejects(reader.execute("t", { skill: "brand", file: "../playwright/SKILL.md" }, undefined, undefined, undefined) as Promise<unknown>, /\.\./);
});

// ---- pictures --------------------------------------------------------------------------------------

const assetsMod = await import("./assets");
const { checkPicture } = await import("./describe");
const PNG_BYTES = Buffer.from(checkPicture({ left: "red", right: "blue" }), "base64");
let imageSeq = 0;
/** One of this chat's images, described as `kind`; `pad` grows its describing PNG, the version sent to a model. */
function image(kind: string, pad = 0): string {
  const v = { bytes: PNG_BYTES, w: 10, h: 10 };
  const describe = { bytes: pad ? Buffer.concat([PNG_BYTES, Buffer.alloc(pad)]) : PNG_BYTES, w: 10, h: 10 };
  const out = assetsMod.keepAsset(parent.sessionId, { source: "yours", original: Buffer.concat([PNG_BYTES, Buffer.from(`#${parent.sessionId}-${++imageSeq}`)]), full: v, small: v, describe, width: 400, height: 120, context: {} });
  assert.ok("asset" in out);
  const name = out.asset.name;
  assetsMod.changeAssets(parent.sessionId, (c) => {
    const a = c.assets.find((x) => x.name === name)!;
    a.description = { kind, description: `The ${kind}.`, placement: "", usage: "", ...(kind === "screenshot" ? { feel: "Calm, airy.", roles: [{ hex: "#4a43d8", role: "primary action" }] } : {}), at: "t" };
  });
  return name;
}
const byModel = (m: string) => fakes.find((f) => (f.rec.spec as unknown as { model: string }).model === m)!;
type Sent = { text: string; images?: { mimeType: string; data: string }[] };

test("a Rebuild screenshot: a designer that reads pictures gets it attached and numbered; one that can't gets its words and no picture or empty outline", async () => {
  const run = newRun(["zai/sees", "zai/blind"], ["Minimalist"]);
  store.changeDesigns(parent.sessionId, (s) => void (s.runs.find((r) => r.id === run)!.setup.models[1]!.vision = false));
  const shot = image("screenshot");
  const words = `REFERENCE SCREENSHOTS: …\n- ${shot} (1440x900): Rebuild this screen.\n  Calm. Colours: #f2f2f7 page background; #4a43d8 primary action`;
  launchDesigns(parent, run, { brief: `P\n\n${words}`, pictures: [{ name: shot, role: "rebuild" }] });
  await ticks();
  const sees = byModel("zai/sees").sends[0] as Sent;
  const blind = byModel("zai/blind").sends[0] as Sent;
  assert.equal(sees.images?.length, 1);
  assert.equal(sees.images![0]!.mimeType, "image/png");
  assert.equal(sees.images![0]!.data, PNG_BYTES.toString("base64"), "its describing PNG, read by name");
  assert.match(sees.text, new RegExp(`PICTURES WITH THIS MESSAGE: 1, in the order attached\\.\\n- Picture 1: ${shot}, the screen to rebuild \\(a screenshot the user supplied\\)\\. A reference only`));
  assert.match(sees.text, /#4a43d8 primary action/, "the hex values are in the text too");
  assert.match(byModel("zai/sees").rec.spec.appendSystemPrompt ?? "", /page you are rebuilding/);
  assert.match(blind.text, /#f2f2f7 page background; #4a43d8 primary action/);
  assert.ok(!blind.images?.length, "no picture for a model that can't read one");
  assert.match(blind.text, new RegExp(`PICTURES: your model reads no pictures, so none is attached\\. In words only:\\n- ${shot} \\(the screen to rebuild\\)`));
  assert.doesNotMatch(blind.text, /Outline of the existing screen/);
  // Its own note: the words lead over any picture the brief speaks of, and the screen's real data is kept.
  const { WORDS_ONLY_NOTE } = await import("../../shared/design-assets");
  assert.ok(blind.text.includes(WORDS_ONLY_NOTE));
  assert.match(blind.text, /Keep the screenshot's real titles, labels, figures and sample data exactly as/);
  assert.ok(!sees.text.includes(WORDS_ONLY_NOTE), "a designer that sees it isn't told it can't");
  // With no outline to work from, the blind designer isn't told it has a description of the screen.
  assert.doesNotMatch(byModel("zai/blind").rec.spec.appendSystemPrompt ?? "", /detailed text description of a website design/);
});

test("a found screen: a designer that reads pictures gets its picture and the rebuild task; one that can't, its outline and the description task", async () => {
  const run = newRun(["zai/sees", "zai/blind"], ["Minimalist"]);
  store.changeDesigns(parent.sessionId, (s) => void (s.runs.find((r) => r.id === run)!.setup.models[1]!.vision = false));
  const { shotsDirOf } = await import("./pictures");
  mkdirSync(shotsDirOf(parent.sessionId), { recursive: true });
  writeFileSync(join(shotsDirOf(parent.sessionId), "s1-desktop.png"), PNG_BYTES);
  launchDesigns(parent, run, { brief: "P", pictures: [{ name: "s1", role: "screen", file: "s1-desktop.png", size: "desktop", outline: "A header and a table." }] });
  await ticks();
  const sees = byModel("zai/sees").sends[0] as Sent;
  assert.equal(sees.images?.length, 1);
  assert.match(sees.text, /- Picture 1: s1, the screen to rebuild \(a screen Sova found, desktop width\)\./);
  assert.match(byModel("zai/sees").rec.spec.appendSystemPrompt ?? "", /page you are rebuilding/);
  const blind = byModel("zai/blind").sends[0] as Sent;
  assert.ok(!blind.images?.length);
  assert.match(blind.text, /- s1 \(the screen to rebuild\)\n  Outline: A header and a table\./);
  assert.match(byModel("zai/blind").rec.spec.appendSystemPrompt ?? "", /detailed text description of a website design/);
});

test("a logo alone is no page to rebuild: a designer that reads pictures gets it with the pictures task, never the rebuild one (b1)", async () => {
  const run = newRun(["zai/sees"], ["Minimalist"]);
  const logo = image("logo");
  launchDesigns(parent, run, { brief: "P", pictures: [{ name: logo, role: "page" }] });
  await ticks();
  const f = byModel("zai/sees");
  const sent = f.sends[0] as Sent;
  assert.equal(sent.images?.length, 1);
  assert.match(sent.text, new RegExp(`- Picture 1: ${logo}, a page image: place it by its address, sova-asset:${logo}\\.`));
  const prompt = f.rec.spec.appendSystemPrompt ?? "";
  assert.doesNotMatch(prompt, /page you are rebuilding/);
  assert.match(prompt, /none of the pictures in the message is one to rebuild/);
});

test("no count limit; only a message's size moves pictures to words: the tail of the order, named in the message", async () => {
  const run = newRun(["zai/sees"], ["Minimalist"]);
  const big = 1_500_000;
  // Six small ones all go (the old cap was four); then two large ones, of which the second won't fit, nor anything after.
  const small = [1, 2, 3, 4, 5, 6].map(() => image("photo"));
  const first = image("hero", big);
  const second = image("hero", big);
  const after = image("logo");
  launchDesigns(parent, run, { brief: "P", pictures: [...small, first, second, after].map((name) => ({ name, role: "page" as const })) });
  await ticks();
  const sent = byModel("zai/sees").sends[0] as Sent;
  assert.equal(sent.images?.length, 7);
  const bytes = Buffer.byteLength(sent.text) + sent.images!.reduce((n, i) => n + i.data.length, 0);
  assert.ok(bytes <= 3.5 * 1024 * 1024, `within the budget (${bytes})`);
  assert.match(sent.text, new RegExp(`In words only, over the message's size limit \\(no picture attached\\): ${second}, ${after}\\.`));
  assert.match(sent.text, new RegExp(`- Picture 7: ${first},`));
});

test("a Feel screenshot goes as a picture with its words, which say how to use it, and alone it gets the pictures task, never the rebuild one (q1)", async () => {
  const run = newRun(["zai/sees"], ["Minimalist"]);
  const shot = image("screenshot");
  assetsMod.changeAssets(parent.sessionId, (c) => void (c.assets.find((x) => x.name === shot)!.cdWords = { feel: "Take its warm palette and dense tables, not its layout.", colors: [] }));
  launchDesigns(parent, run, { brief: "P", pictures: [{ name: shot, role: "feel" }] });
  await ticks();
  const f = byModel("zai/sees");
  const sent = f.sends[0] as Sent;
  assert.equal(sent.images?.length, 1);
  assert.match(sent.text, new RegExp(`- Picture 1: ${shot}, its feel: Take its warm palette and dense tables, not its layout\\. A reference only: never put it in your page\\.`));
  assert.doesNotMatch(f.rec.spec.appendSystemPrompt ?? "", /page you are rebuilding/);
  assert.match(f.rec.spec.appendSystemPrompt ?? "", /none of the pictures in the message is one to rebuild/);
});

test("a design added from the brief gets the pictures its run started with, and the images named for it", async () => {
  const run = newRun(["zai/a"], ["Minimalist"]);
  const shot = image("screenshot");
  const logo = image("logo");
  launchDesigns(parent, run, { brief: "P", pictures: [{ name: shot, role: "rebuild" }, { name: logo, role: "page" }] });
  await ticks();
  await finish(fakes[0]!, "A");
  const extra = image("photo");
  const label = await newDesign(parent, { parents: [], instructions: "a bolder take", model: "zai/a", images: [extra] });
  await waitFor(() => !!stat(label).sessionId);
  const first = fakes.at(-1)!.sends[0] as Sent;
  assert.equal(first.images?.length, 3);
  assert.match(first.text, new RegExp(`- Picture 1: ${shot}, the screen to rebuild[\\s\\S]*- Picture 2: ${logo}, a page image[\\s\\S]*- Picture 3: ${extra}, a page image`));
  // The one named for it alone wasn't in the launched brief's PAGE IMAGES, so its line carries its words.
  assert.match(first.text, new RegExp(`Picture 3: ${extra}[^\\n]*\\n[\\s\\S]*<asset id="${extra}"`));
  assert.match(fakes.at(-1)!.rec.spec.appendSystemPrompt ?? "", /page you are rebuilding/);
  assert.deepEqual(ofKind("new").at(-1)!.pictures, [shot, logo, extra]);
});

test("a design made from one added after Start gets the pictures named for its parent when it was made, and not its parent's whole Start set", async () => {
  const run = newRun(["zai/a"], ["Minimalist"]);
  const logo = image("logo");
  launchDesigns(parent, run, { brief: "P", pictures: [{ name: logo, role: "page" }] });
  await ticks();
  await finish(fakes[0]!, "A");
  const feelShot = image("screenshot");
  const e = await newDesign(parent, { parents: [], instructions: "a bolder take", model: "zai/a", images: [feelShot] });
  await waitFor(() => !!stat(e).sessionId);
  await finish(fakes.at(-1)!, e);
  const f = await newDesign(parent, { parents: [e], instructions: "mix", model: "zai/a" });
  await waitFor(() => !!stat(f).sessionId);
  const first = fakes.at(-1)!.sends[0] as Sent;
  assert.match(first.text, new RegExp(`- Picture \\d+: ${feelShot}, its feel`));
  assert.equal(first.images?.length, 1);
  // The Start logo isn't on its parent's page and was never sent to it: a child doesn't inherit the Start set.
  assert.doesNotMatch(first.text, new RegExp(`Picture \\d+: ${logo}`));
  assert.deepEqual(ofKind("new").at(-1)!.pictures, [feelShot]);
});

test("the whole message is measured, its legend and escaping included: long words push the last picture to words, never past the budget", async () => {
  const { picturesForMessage } = await import("./pictures");
  const a = image("logo");
  const b = image("photo", 3_000);
  assetsMod.changeAssets(parent.sessionId, (c) => void (c.assets.find((x) => x.name === b)!.note = "\"quoted\" ".repeat(150)));
  const text = "P";
  const pics = [a, b].map((name) => ({ name, role: "page" as const }));
  const measure = (o: { legend: string; images: { data: string }[] }) => Buffer.byteLength(JSON.stringify(`${text}\n\n${o.legend}`)) + o.images.reduce((n, i) => n + i.data.length, 0);
  const whole = measure(picturesForMessage(parent.sessionId, pics, text, { vision: true, words: true }, Infinity));
  // Room for the text and both pictures (all a first fit counts), but not for the words the legend gives them, escaped.
  const budget = whole - 1;
  assert.ok(Buffer.byteLength(JSON.stringify(text)) + (PNG_BYTES.length + 3_000) * 2 < budget);
  const out = picturesForMessage(parent.sessionId, pics, text, { vision: true, words: true }, budget);
  assert.deepEqual([out.sent, out.words], [[a], [b]]);
  assert.ok(measure(out) <= budget);
  assert.match(out.legend, new RegExp(`In words only, over the message's size limit \\(no picture attached\\): ${b}\\.`));
});

test("a picture that can't be read goes as words alone, and the ones after it still go", async () => {
  const { picturesForMessage } = await import("./pictures");
  const gone = image("photo");
  const logo = image("logo");
  rmSync(assetsMod.assetPath(parent.sessionId, assetsMod.assetOf(parent.sessionId, gone)!, "describe"));
  const out = picturesForMessage(parent.sessionId, [gone, logo].map((name) => ({ name, role: "page" as const })), "P", { vision: true, words: false });
  assert.deepEqual([out.sent, out.words], [[logo], []]);
  assert.match(out.legend, new RegExp(`In words only, as no picture of it could be read \\(no picture attached\\): ${gone}\\.`));
  assert.doesNotMatch(out.legend, /size limit/);
});

test("a picture sent to a design later goes with its message, and its fresh session gets it again; a design made from it does too", async () => {
  const run = newRun(["zai/a"], ["Minimalist"]);
  const shot = image("screenshot");
  launchDesigns(parent, run, { brief: "P", pictures: [{ name: shot, role: "rebuild" }] });
  await ticks();
  await finish(fakes[0]!, "A");
  const logo = image("logo");
  await ticks();
  await deliverDesign(parent, "A", { text: "put the logo in", key: "k1", by: "coordinator", images: [logo] });
  const later = fakes[0]!.sends.at(-1) as Sent;
  assert.equal(later.images?.length, 1);
  assert.match(later.text, new RegExp(`^put the logo in\\n\\nPICTURES WITH THIS MESSAGE: 1, in the order attached\\.\\n- Picture 1: ${logo}, a page image: place it by its address, sova-asset:${logo}\\.`));
  assert.match(later.text, /width="400" height="120"/, "with its size, as PAGE IMAGES would give it");
  assert.deepEqual(ofKind("message").at(-1)!.pictures, [logo]);
  // Its session ends for good: the next message starts a fresh one, which gets every picture the design had.
  await registry.stop(fakes[0]!.rec.chatId, "test");
  await deliverDesign(parent, "A", { text: "keep going", key: "k2", by: "coordinator" });
  await ticks();
  assert.equal(fakes.length, 2);
  const fresh = fakes[1]!.sends[0] as Sent;
  assert.ok(fresh.text.includes(PAGE) && fresh.text.includes("keep going"));
  assert.equal(fresh.images?.length, 2);
  assert.match(fresh.text, new RegExp(`- Picture 1: ${shot}, the screen to rebuild[\\s\\S]*- Picture 2: ${logo}, a page image`));
  assert.match(fakes[1]!.rec.spec.appendSystemPrompt ?? "", /page you are rebuilding/);
  const item = ofKind("message").at(-1)!;
  assert.deepEqual([item.fresh, item.pictures], [true, [shot, logo]]);
  // A design made from it: the screen being rebuilt and what was sent to its parent.
  const child = await newDesign(parent, { parents: ["A"], instructions: "mix", model: "zai/a" });
  await waitFor(() => !!stat(child).sessionId);
  const made = fakes.at(-1)!.sends[0] as Sent;
  assert.equal(made.images?.length, 2);
  assert.match(made.text, new RegExp(`- Picture 1: ${shot}[\\s\\S]*- Picture 2: ${logo}`));
  assert.deepEqual(ofKind("new").at(-1)!.pictures, [shot, logo]);
});

test("a design made from others waits for the launch, and can't stand in for it", async () => {
  const run = newRun(["zai/a", "zai/b"], ["Minimalist", "Heritage", "Immersive"]);
  await assert.rejects(newDesign(parent, { parents: ["A"], instructions: "mix", model: "zai/a", runId: run }), /hasn't launched/);
  const labels = launchDesigns(parent, run, {});
  assert.equal(labels.length, 6);
  assert.deepEqual(launchDesigns(parent, run, {}), labels, "a second launch starts nothing");
});

test("a pump while sessions are starting starts none of them again", async () => {
  const release = holdStarts();
  launchDesigns(parent, newRun(["zai/a", "zai/b"], ["Minimalist"]), {});
  await ticks();
  assert.equal(startCalls, 2);
  // Anything that pumps meanwhile: a failure elsewhere, a Retry, a Delete, a new design.
  pump(parent);
  pump(parent);
  await ticks();
  assert.equal(startCalls, 2, "each label starts once");
  release();
  await ticks();
  assert.equal(startCalls, 2);
  assert.deepEqual(store.viewOf(parent.sessionId).designs.map((d) => !!d.sessionId), [true, true]);
  assert.equal(new Set(store.viewOf(parent.sessionId).designs.map((d) => d.sessionId)).size, 2);
});

test("a start that fails while others are pending starts none of those again", async () => {
  const release = holdStarts();
  failingStarts = new Set([1]);
  launchDesigns(parent, newRun(["zai/a", "zai/b", "zai/c", "zai/d", "zai/e", "zai/f", "zai/g"], ["Minimalist"]), {});
  await ticks();
  assert.equal(startCalls, 7);
  pump(parent);
  await ticks();
  assert.equal(startCalls, 7);
  release();
  await ticks();
  // A's failure pumps while B to G may still be starting.
  assert.equal(stat("A").status, "failed");
  assert.equal(startCalls, 7);
  assert.equal(store.viewOf(parent.sessionId).designs.filter((d) => d.sessionId).length, 6);
});

test("a design stopped while its session starts and started again at once gets a session of its own, once", async () => {
  const release = holdStarts();
  launchDesigns(parent, newRun(["zai/a"], ["Minimalist"]), {});
  await ticks();
  stopDesign(parent, "A", "user");
  retryDesign(parent, "A");
  await ticks();
  assert.equal(startCalls, 1, "the first start is still under way");
  release();
  await waitFor(() => !!stat("A").sessionId);
  await ticks();
  assert.equal(startCalls, 2);
  assert.equal(stat("A").sessionId, fakes[1]!.rec.chatId, "the stopped start's session is not the one it runs in");
});

test("after a restart, a design caught before its session was noted goes on in the session that start opened", async () => {
  launchDesigns(parent, newRun(["zai/a", "zai/b"], ["Minimalist"]), {});
  await ticks();
  const opened = stat("A").sessionId!;
  // The server died before the start's answer was written down.
  store.changeDesign(parent.sessionId, "A", (d) => {
    delete d.sessionId;
    delete d.sessionFile;
  });
  makeRegistry();
  reattachDesigns();
  pump(parent);
  await ticks();
  assert.equal(stat("A").sessionId, opened);
  assert.equal(registry.chatsOf(parent.sessionId).length, 2, "no second session for either");
  // One whose session has ended for good since gets a fresh one.
  store.changeDesign(parent.sessionId, "A", (d) => void delete d.sessionId);
  await registry.stop(opened, "test");
  reattachDesigns();
  await waitFor(() => !!stat("A").sessionId);
  assert.notEqual(stat("A").sessionId, opened);
});

test("labels never repeat in a chat, even after one is deleted", async () => {
  const a = newRun(["zai/a"], ["Minimalist"]);
  launchDesigns(parent, a, {});
  await ticks();
  deleteDesign(parent, "A");
  const b = newRun(["zai/a"], ["Heritage"]);
  assert.deepEqual(launchDesigns(parent, b, {}), ["B"]);
});

test("a launch asks above 12, whatever the caller checked, and starts at any size once that very number is confirmed", () => {
  for (const [count, confirmed, ok] of [[12, undefined, true], [12, 13, true], [13, undefined, false], [13, 13, true], [60, 13, false], [13, 60, false], [500, 500, true]] as const) {
    if (ok) assertLaunchAllowed(count, confirmed);
    else assert.throws(() => assertLaunchAllowed(count, confirmed), DesignLimitError);
  }
  const big = newRun(Array.from({ length: 13 }, (_, i) => `zai/m${i}`), ["Minimalist"]);
  assert.throws(() => launchDesigns(parent, big, {}), DesignLimitError, "the runner is the wall");
  assert.equal(store.viewOf(parent.sessionId).designs.length, 0, "a refused launch starts nothing");
});

test("a launch with layouts makes the plan's designs, each session told its own style and layout", async () => {
  const run = newRun(["zai/a", "zai/b"], ["Minimalist", "Bold & Vibrant", "Balanced"], ["Compact", "Bento", "Split Screen"]);
  assert.deepEqual(launchDesigns(parent, run, {}), ["A", "B", "C", "D", "E", "F"]);
  const made = store.viewOf(parent.sessionId).designs.map((d) => `${d.model} ${d.direction} + ${d.layout}`);
  assert.deepEqual(made, [
    "zai/a Minimalist + Compact",
    "zai/b Minimalist + Bento",
    "zai/a Bold & Vibrant + Bento",
    "zai/b Bold & Vibrant + Split Screen",
    "zai/a Balanced + Split Screen",
    "zai/b Balanced + Compact",
  ]);
  await ticks();
  for (const f of fakes) {
    const d = store.viewOf(parent.sessionId).designs.find((x) => x.sessionId && f.rec.spec.appendSystemPrompt!.includes(`"${x.direction}" aesthetic`) && f.rec.spec.appendSystemPrompt!.includes(`Arrange the page as "${x.layout}".`));
    assert.ok(d, "each session's standing instructions name its own style and layout");
    assert.ok(!f.sends[0]!.text.includes("Arrange the page"), "the shared first message names no layout");
  }
});

test("Every Mix counts every design: 3 × 3 × 3 asks, and starts once confirmed", () => {
  const asks = newRun(["zai/a", "zai/b", "zai/c"], ["Minimalist", "Balanced", "Elegant"], ["Compact", "Bento", "Dashboard"], "every");
  assert.throws(() => launchDesigns(parent, asks, {}), (e: unknown) => e instanceof DesignLimitError && e.designs === 27);
  store.changeDesigns(parent.sessionId, (s) => void (s.runs.find((r) => r.id === asks)!.confirmedDesigns = 27));
  assert.equal(launchDesigns(parent, asks, {}).length, 27);
  // The same ticks paired up are 9: no question.
  const paired = newRun(["zai/a", "zai/b", "zai/c"], ["Minimalist", "Balanced", "Elegant"], ["Compact", "Bento", "Dashboard"]);
  assert.equal(launchDesigns(parent, paired, {}).length, 9);
});

test("nothing reaches the main chat when designs finish or a user refines one (q6)", async () => {
  const run = newRun(["zai/a", "zai/b", "zai/c"], ["Minimalist"]);
  launchDesigns(parent, run, {});
  await ticks();
  for (const [i, f] of fakes.entries()) await finish(f, String.fromCharCode(65 + i));
  await deliverDesign(parent, "A", { text: "darker", key: "k1", by: "user", version: "refine" });
  settle(fakes[0]!);
  await ticks();
  for (const f of fakes) for (const s of f.sends) assert.equal(s.report, false, "no delivery reports back");
  // The rule itself: a settle nobody watches opens the parent to take a report, for an ordinary worker only.
  const noWatcher = async (kind: "worker" | "design"): Promise<boolean> => {
    const before = fakes.length;
    const ref = await registry.start({ key: `plain:${kind}`, session: { new: { dir } }, task: "x", spec: { kind, parent: { ...parent, workerId: `ag_${kind}` }, cwd: dir, model: null, thinking: null, builtins: [], extensions: [], flags: {}, appendSystemPrompt: null, env: {}, agentDir: null, lowered: true } });
    const f = fakes[before]!;
    settle(f);
    const live = (registry as unknown as { live: Map<string, { settleTimer: NodeJS.Timeout | null }> }).live.get(ref.chatId)!;
    const armed = live.settleTimer !== null;
    if (live.settleTimer) clearTimeout(live.settleTimer);
    return armed;
  };
  assert.equal(await noWatcher("worker"), true, "an ordinary worker is the case this can tell apart");
  assert.equal(await noWatcher("design"), false);
  assert.equal(parentOpens, 0);
});

test("an idle-stopped session takes a message by coming back on its own, with no resume command (t18)", async () => {
  const run = newRun(["zai/a"], ["Minimalist"]);
  launchDesigns(parent, run, {});
  await ticks();
  await finish(fakes[0]!, "A");
  await ticks();
  // Its process stops as idle; the record waits.
  registry.onExit(fakes[0]!.rec.chatId, "idle");
  assert.equal(registry.record(fakes[0]!.rec.chatId)?.state, "idle");
  await deliverDesign(parent, "A", { text: "go on", key: "k2", by: "user" });
  assert.equal(fakes.length, 2, "the same session was started again");
  assert.equal(fakes[1]!.rec.chatId, fakes[0]!.rec.chatId);
  assert.equal(fakes[1]!.sends[0]!.text, "go on");
});

test("messages sent at once to a busy design wait in the order sent, and go one at a time as its turns end (t20)", async () => {
  launchDesigns(parent, newRun(["zai/a"], ["Minimalist"]), {});
  await ticks();
  const f = fakes[0]!;
  working(f, true);
  const [a, b] = await Promise.all([deliverDesign(parent, "A", { text: "first", key: "k1", by: "user" }), deliverDesign(parent, "A", { text: "second", key: "k2", by: "main" })]);
  assert.deepEqual([a, b], [{ queued: true }, { queued: true }], "a sender hears at once that it waits");
  assert.deepEqual(waits("A"), ["first: queued", "second: queued"]);
  assert.equal(f.sends.length, 1, "nothing goes into a session at work: it couldn't be taken back out");
  await finishInto("A");
  working(f, false);
  settle(f);
  await waitFor(() => f.sends.length === 2);
  assert.deepEqual([f.sends[1]!.text, f.sends[1]!.delivery], ["first", "followUp"]);
  assert.deepEqual(waits("A"), ["second: queued"], "the first left the list as its turn began");
  working(f, true);
  await ticks();
  assert.equal(f.sends.length, 2, "one at a time");
  working(f, false);
  settle(f);
  await waitFor(() => f.sends.length === 3);
  assert.equal(f.sends[2]!.text, "second");
  assert.deepEqual(waits("A"), []);
});

test("a message a session can't take stays listed as undelivered, with its words and why, and the next one still goes", async () => {
  launchDesigns(parent, newRun(["zai/a"], ["Minimalist"]), {});
  await ticks();
  const f = fakes[0]!;
  settle(f, "aborted");
  await waitFor(() => stat("A").status === "failed");
  const call = f.call;
  let calls = 0;
  f.call = async (m, a) => {
    if (m === "send" && ++calls === 1) throw new Error("no such thing");
    return call(m, a);
  };
  const [x, y] = await Promise.allSettled([deliverDesign(parent, "A", { text: "x", key: "k", by: "user" }), deliverDesign(parent, "A", { text: "y", key: "k2", by: "user" })]);
  assert.match(String((x as PromiseRejectedResult).reason), /no such thing/);
  assert.equal(y.status, "fulfilled");
  await waitFor(() => f.sends.at(-1)!.text === "y");
  assert.deepEqual(waits("A"), ["x: undelivered"]);
  assert.match(store.viewOf(parent.sessionId).designs[0]!.waiting![0]!.error!, /no such thing/);
  assert.deepEqual(history.readHistory(parent.sessionId).items.filter((i) => i.kind === "message").map((i) => i.text), ["y"], "a message never given leaves no item");
});

/** Design A with a version, its session at work on a change: a message to it waits. */
async function busyA(): Promise<Fake> {
  launchDesigns(parent, newRun(["zai/a"], ["Minimalist"]), {});
  await ticks();
  const f = fakes[0]!;
  await finish(f, "A");
  await ticks();
  working(f, true);
  return f;
}

for (const [how, act, why] of [
  ["Stop", () => void stopDesign(parent, "A", "user"), /was stopped before it took this message/],
  ["Remove", () => void removeDesign(parent, "A", "user"), /was removed before it took this message/],
  ["the session's end", () => registry.stop(stat("A").sessionId!, "test"), /session ended before it took this message/],
  ["a reply that failed", () => (working(fakes[0]!, false), settle(fakes[0]!, "error", "usage limit reached")), /usage limit reached/],
] as const)
  test(`${how} while messages wait delivers none of them and keeps every word`, async () => {
    const f = await busyA();
    await deliverDesign(parent, "A", { text: "bigger type", key: "k1", by: "user" });
    await deliverDesign(parent, "A", { text: "Refine your page.\n\nDarker", key: "k2", by: "user", version: "refine", historyText: "Darker" });
    await act();
    await ticks();
    working(f, false);
    settle(f);
    await ticks();
    assert.deepEqual(waits("A"), ["bigger type: undelivered", "Darker: undelivered"]);
    assert.match(store.viewOf(parent.sessionId).designs[0]!.waiting![0]!.error!, why);
    assert.equal(fakes.flatMap((x) => x.sends).length, 1, "only its first task was ever sent");
    // Read again from disk: another device, or this server restarted.
    store.forgetDesignCache();
    assert.deepEqual(waits("A"), ["bigger type: undelivered", "Darker: undelivered"]);
    // Acknowledged once, by whoever gave the words back.
    assert.equal(typeof takeBackDesign(parent, "A", "k1"), "object");
    assert.equal(takeBackDesign(parent, "A", "k1"), "unknown");
  });

test("Retry of a failed design whose session is at work again keeps what waited, undelivered", async () => {
  launchDesigns(parent, newRun(["zai/a"], ["Minimalist"]), {});
  await ticks();
  settle(fakes[0]!, "error", "rate limited");
  await ticks();
  working(fakes[0]!, true);
  await deliverDesign(parent, "A", { text: "try blue", key: "k1", by: "user" });
  retryDesign(parent, "A");
  await ticks();
  assert.deepEqual(waits("A"), ["try blue: undelivered"]);
  assert.equal(fakes[1]!.sends.some((s) => s.text.includes("try blue")), false);
});

test("two messages at once to a design whose session ended start it once and arrive in order, each whole", async () => {
  const f = await busyA();
  await registry.stop(f.rec.chatId, "test");
  await ticks();
  const release = holdStarts();
  // Not awaited: the second is sent while the first's start is under way.
  const m1 = deliverDesign(parent, "A", { text: "m1", key: "k1", by: "user" });
  const m2 = deliverDesign(parent, "A", { text: "m2", key: "k2", by: "user" });
  await ticks();
  assert.equal(startCalls, 2, "its first session, and one start for both");
  assert.deepEqual(waits("A"), ["m1: sending, handed", "m2: queued"]);
  // The first is on its way and stays; the second can still go.
  assert.equal(takeBackDesign(parent, "A", "k1"), "handed");
  release();
  await Promise.all([m1, m2]);
  assert.deepEqual(waits("A"), ["m2: queued"], "the fresh session is at the first; the second waits for it");
  settle(fakes[1]!);
  await waitFor(() => waits("A").length === 0);
  assert.equal(startCalls, 2);
  assert.equal(fakes.length, 2);
  assert.ok(fakes[1]!.sends[0]!.text.endsWith("\n\nm1"));
  assert.deepEqual(fakes[1]!.sends.slice(1).map((s) => s.text), ["m2"]);
});

test("a fresh session that won't start gives its message back, and the next message gets a try of its own", async () => {
  const f = await busyA();
  await registry.stop(f.rec.chatId, "test");
  failingStarts = new Set([2]);
  const [m1, m2] = await Promise.allSettled([deliverDesign(parent, "A", { text: "m1", key: "k1", by: "user" }), deliverDesign(parent, "A", { text: "m2", key: "k2", by: "user" })]);
  assert.equal(m1.status, "rejected");
  assert.equal(m2.status, "fulfilled");
  await waitFor(() => waits("A").length === 1);
  assert.deepEqual(waits("A"), ["m1: undelivered"]);
  assert.ok(fakes[1]!.sends[0]!.text.endsWith("\n\nm2"));
  assert.equal(stat("A").status, "ready", "its page still stands");
});

test("a Stop while a message's fresh session is starting: that session is stopped, and the words are kept", async () => {
  const f = await busyA();
  await registry.stop(f.rec.chatId, "test");
  await ticks();
  const release = holdStarts();
  const sent = deliverDesign(parent, "A", { text: "m1", key: "k1", by: "user" });
  sent.catch(() => {});
  await ticks();
  stopDesign(parent, "A", "user");
  release();
  await assert.rejects(sent, /was stopped before it took this message/);
  await ticks();
  assert.deepEqual(waits("A"), ["m1: undelivered"]);
  assert.equal(registry.list(parent.sessionId).length, 0, "nothing is left running");
});

test("Remove takes a waiting message out for good; once the session has it, there is nothing to remove", async () => {
  const f = await busyA();
  await deliverDesign(parent, "A", { text: "one", key: "k1", by: "user" });
  await deliverDesign(parent, "A", { text: "two", key: "k2", by: "user" });
  const out = takeBackDesign(parent, "A", "k1") as { removed: { text: string } };
  assert.equal(out.removed.text, "one");
  // The page's POST tried again after its answer was lost: a message removed never comes back.
  assert.equal(postDesign(parent, "A", { text: "one", key: "k1", by: "user" }).entry, undefined);
  working(f, false);
  settle(f);
  await waitFor(() => waits("A").length === 0 && f.sends.length === 2);
  assert.deepEqual(f.sends.slice(1).map((s) => s.text), ["two"]);
  assert.equal(takeBackDesign(parent, "A", "k2"), "unknown");
  assert.deepEqual(f.sends.slice(1).map((s) => s.text), ["two"], "and it stays sent");
  assert.deepEqual(history.readHistory(parent.sessionId).items.filter((i) => i.kind === "message").map((i) => i.text), ["two"]);
});

test("a message sent again under its key is one message, waiting or taken", async () => {
  const f = await busyA();
  for (let i = 0; i < 2; i++) assert.equal(postDesign(parent, "A", { text: "one", key: "k1", by: "user" }).entry?.state, "queued");
  assert.deepEqual(waits("A"), ["one: queued"]);
  working(f, false);
  settle(f);
  await waitFor(() => f.sends.length === 2);
  assert.equal(postDesign(parent, "A", { text: "one", key: "k1", by: "user" }).entry, undefined);
  await ticks();
  assert.equal(f.sends.length, 2);
});

test("a message a session was given and then dropped is undelivered, never lost", async () => {
  launchDesigns(parent, newRun(["zai/a"], ["Minimalist"]), {});
  await ticks();
  const f = fakes[0]!;
  await finish(f, "A");
  await ticks();
  // It was at work after all: the message waits in its own queue, where it can't be taken back.
  f.queued = true;
  await deliverDesign(parent, "A", { text: "one", key: "k1", by: "user" });
  assert.deepEqual(waits("A"), ["one: queued, handed"]);
  assert.equal(takeBackDesign(parent, "A", "k1"), "handed");
  feed(f, { type: "send_dropped", sendKey: "design-send:k1" });
  assert.deepEqual(waits("A"), ["one: undelivered"]);
});

/** The server stops and comes back: its memory goes, the store and the workers' records stay. `during`: what happens
    meanwhile. */
async function restartServer(during: () => void = () => {}): Promise<void> {
  forgetLanes();
  forgetFollowing();
  during();
  store.forgetDesignCache();
  reattachDesigns();
  await ticks();
}

test("messages waiting when Sova stops go in order once it is back, though the turn ended meanwhile", async () => {
  const f = await busyA();
  await deliverDesign(parent, "A", { text: "one", key: "k1", by: "user" });
  await deliverDesign(parent, "A", { text: "two", key: "k2", by: "user" });
  await restartServer(() => {
    working(f, false);
    settle(f);
  });
  await waitFor(() => f.sends.length === 2);
  assert.deepEqual(waits("A"), ["two: queued"]);
  settle(f);
  await waitFor(() => waits("A").length === 0);
  assert.deepEqual(f.sends.slice(1).map((s) => s.text), ["one", "two"]);
});

test("a hand-over Sova stopped in the middle of is neither repeated nor lost", async () => {
  const f = await busyA();
  working(f, false);
  await ticks();
  // The session never says it took it: no message_start reaches this server.
  f.queued = true;
  await deliverDesign(parent, "A", { text: "one", key: "k1", by: "user" });
  assert.deepEqual(waits("A"), ["one: queued, handed"]);
  // Not in its file: sent again under the same key, which a session answers as it did the first time.
  await restartServer();
  assert.deepEqual(f.sends.slice(1).map((s) => [s.text, s.key]), [["one", "design-send:k1"], ["one", "design-send:k1"]]);
  assert.deepEqual(waits("A"), ["one: queued, handed"]);
  // Taken while no server listened: its file says so, and nothing is sent.
  await restartServer(() => writeFileSync(stat("A").sessionFile!, `${readFileSync(stat("A").sessionFile!, "utf8")}${JSON.stringify({ type: "message", id: "u1", parentId: null, timestamp: new Date().toISOString(), message: { role: "user", content: [{ type: "text", text: "one" }], timestamp: Date.now() } })}\n`));
  assert.deepEqual(waits("A"), []);
  assert.equal(f.sends.length, 3);
});

test("a fresh start Sova stopped in the middle of is taken up, not started twice", async () => {
  const f = await busyA();
  await registry.stop(f.rec.chatId, "test");
  await ticks();
  holdStarts();
  void deliverDesign(parent, "A", { text: "m1", key: "k1", by: "user" }).catch(() => {});
  await ticks();
  assert.equal(startCalls, 2);
  // Another server reads the same records: the one it finds under the same key is finished, not joined by a second.
  startGate = null;
  forgetLanes();
  forgetFollowing();
  store.forgetDesignCache();
  makeRegistry();
  reattachDesigns();
  await waitFor(() => waits("A").length === 0);
  assert.equal(registry.list(parent.sessionId).length, 1);
  assert.ok(fakes.at(-1)!.sends[0]!.text.endsWith("\n\nm1"));
});

test("a page sent back to be fixed goes ahead of a waiting message", async () => {
  launchDesigns(parent, newRun(["zai/a"], ["Minimalist"]), {});
  await ticks();
  const f = fakes[0]!;
  working(f, true);
  await deliverDesign(parent, "A", { text: "mine", key: "k1", by: "user" });
  working(f, false);
  settle(f);
  await waitFor(() => f.sends.length === 2);
  assert.match(f.sends[1]!.text, /^Your page didn't land/);
  assert.deepEqual(waits("A"), ["mine: queued"]);
  await finish(f, "A");
  await waitFor(() => f.sends.length === 3);
  assert.equal(f.sends[2]!.text, "mine");
});

test("images attached to a message join the chat's set and go with it, in its place in the line; one that isn't an image is said", async () => {
  const f = await busyA();
  const shots = mkdtempSync(join(tmpdir(), "design-own-"));
  let drew!: () => void;
  const drawing = new Promise<void>((r) => (drew = r));
  const part = { bytes: new Uint8Array(PNG_BYTES), w: 1, h: 1 };
  setOwnImageDepsForTest({ context: async () => ({}) as never, draw: async (_c, images) => (await drawing, images.map(() => ({ width: 80, height: 60, full: part, small: part, describe: part }) as never)) });
  const pic = `/tmp/sova-test-${process.pid}-${n}.png`;
  writeFileSync(pic, PNG_BYTES);
  try {
    working(f, false);
    await ticks();
    const { entry } = postDesign(parent, "A", { text: "like this", key: "k1", by: "user", paths: [pic, join(shots, "gone.png")] });
    assert.deepEqual([entry?.state, entry?.images], ["sending", [pic, join(shots, "gone.png")]], "listed before the picture is drawn");
    postDesign(parent, "A", { text: "and then", key: "k2", by: "user" });
    await ticks();
    assert.equal(f.sends.length, 1);
    drew();
    await waitFor(() => f.sends.length === 2);
    settle(f);
    await waitFor(() => f.sends.length === 3);
    settle(f);
    await ticks();
    const sent = f.sends[1] as Fake["sends"][number] & { images?: unknown[] };
    assert.match(sent.text, /^like this\n\n\[\S*gone\.png wasn't added: [^\n]+\]\n\nPICTURES WITH THIS MESSAGE: 1/);
    assert.equal(sent.images?.length, 1);
    assert.equal(f.sends[2]!.text, "and then");
    // How it reads in its chat: the person's words alone, under the key they were sent with.
    const read = lookbookNormalize(() => [{ id: "e1", kind: "user", text: "The brief." }, { id: "e2", kind: "user", text: sent.text }], { sessionId: parent.sessionId, kind: "design", label: "A" });
    const row = read("", "snapshot")[1]!.lookbook!;
    assert.deepEqual([row.from, row.words, row.key], ["you", "like this", "k1"]);
    // With the pictures attached, one that is gone included.
    assert.deepEqual(read("", "snapshot")[1]!.attachments?.map((x) => [x.path, x.available]), [[pic, true], [join(shots, "gone.png"), false]]);
    rmSync(pic);
    assert.deepEqual(read("", "snapshot")[1]!.attachments?.map((x) => x.available), [false, false], "the row still draws once the file is gone");
    // Nothing usable and no words: there is nothing to send, and the message says why.
    await assert.rejects(postDesign(parent, "A", { text: "", key: "k3", by: "user", paths: [join(shots, "gone.png")] }).done, /gone\.png wasn't added/);
  } finally {
    setOwnImageDepsForTest(null);
    rmSync(pic, { force: true });
  }
});

test("a session stopped for good is replaced by a fresh one seeded from its stored page", async () => {
  const run = newRun(["zai/a"], ["Minimalist"]);
  launchDesigns(parent, run, {});
  await ticks();
  await finish(fakes[0]!, "A");
  await registry.stop(fakes[0]!.rec.chatId, "test");
  await deliverDesign(parent, "A", { text: "keep going", key: "k", by: "user" });
  await ticks();
  assert.equal(fakes.length, 2);
  assert.notEqual(fakes[1]!.rec.chatId, fakes[0]!.rec.chatId);
  assert.ok(fakes[1]!.sends[0]!.text.includes(PAGE));
  assert.ok(fakes[1]!.sends[0]!.text.includes("keep going"));
});

test("a turn that ends with no page fails with its reason, and Retry starts a fresh session", async () => {
  const run = newRun(["zai/a"], ["Minimalist"]);
  launchDesigns(parent, run, {});
  await ticks();
  settle(fakes[0]!, "error", "rate limited");
  await ticks();
  assert.equal(stat("A").status, "failed");
  assert.equal(stat("A").error, "rate limited");
  retryDesign(parent, "A");
  await ticks();
  assert.equal(fakes.length, 2);
  assert.notEqual(fakes[1]!.rec.chatId, fakes[0]!.rec.chatId);
  assert.notEqual(stat("A").status, "failed");
});

test("the hand-in makes a version, and the page written so far is told in order", async () => {
  const run = newRun(["zai/a"], ["Minimalist"]);
  launchDesigns(parent, run, {});
  await ticks();
  const heard: unknown[] = [];
  const off = onDesignHandIn((e) => heard.push(e));
  const chat = fakes[0]!.rec.chatId;
  onLiveFrame(chat, { gen: 1, at: 0, text: "<!doc" });
  onLiveFrame(chat, { gen: 1, at: 5, text: "type" });
  // A slice this server can't place is dropped until the resync says the page again.
  onLiveFrame(chat, { gen: 1, at: 99, text: "lost" });
  assert.equal(livePage(parent.sessionId, "A")?.text, "<!doctype");
  assert.equal(stat("A").status, "writing");
  await finish(fakes[0]!, "A");
  off();
  assert.equal(stat("A").status, "ready");
  assert.equal(stat("A").versions.length, 1);
  assert.deepEqual(heard, [{ sessionId: parent.sessionId, label: "A", version: 1, note: NOTE }]);
  assert.equal(livePage(parent.sessionId, "A"), null);
  assert.equal(store.readPage(parent.sessionId, "A"), PAGE);
});

test("a version keeps the views its page names and asks for a browser pass, handed in or not; a page naming none asks for none", async () => {
  const tabs = `<!doctype html><html><body><button role="tab" data-sova-view="Plans">Plans</button><a href="#b" data-sova-view="Billing" data-sova-via="Plans">B</a></body></html>`;
  const run = newRun(["zai/a", "zai/b"], ["Minimalist"]);
  launchDesigns(parent, run, {});
  await ticks();
  const [a, b] = [fakes.at(-2)!, fakes.at(-1)!];
  const [la, lb] = store.readDesigns(parent.sessionId).designs.slice(-2).map((d) => d.label) as [string, string];
  viewChecks.length = 0;
  // A: handed in. B: its turn ends with a saved page and no hand-in (the commit at the turn's end).
  await finish(a, la);
  store.setPendingPage(parent.sessionId, lb, tabs);
  settle(b);
  await waitFor(() => stat(lb).versions.length === 1);
  assert.equal(stat(la).versions[0]!.views, undefined);
  assert.deepEqual(stat(lb).versions[0]!.views, [{ name: "Plans", source: "declared", state: "unchecked" }, { name: "Billing", via: "Plans", source: "declared", state: "unchecked" }]);
  assert.deepEqual(viewChecks, [`${lb}1`]);
  // A declaration done wrong is refused at the hand-in, as a landing check is; the save only says so.
  const saved = await sessionDesignTools(parent, la).find((t) => t.name === "design_stream")!.execute("t", { label: la, html: tabs.replace('data-sova-via="Plans"', 'data-sova-via="Plan B"') }, undefined, undefined, undefined);
  assert.match((saved.content[0] as { text: string }).text, /would refuse it[\s\S]*data-sova-via="Plan B" names no view/);
  await assert.rejects(sessionDesignTools(parent, la).find((t) => t.name === "design_hand_in")!.execute("t", { label: la, note: NOTE }, undefined, undefined, undefined), /data-sova-via="Plan B" names no view/);
});

test("a chat's designs are what they were after a restart, an archive leaves them, a deletion removes them", async () => {
  const run = newRun(["zai/a"], ["Minimalist"]);
  launchDesigns(parent, run, {});
  await ticks();
  await finish(fakes[0]!, "A");
  store.forgetDesignCache();
  assert.equal(store.viewOf(parent.sessionId).designs[0]?.status, "ready");
  assert.equal(store.readPage(parent.sessionId, "A"), PAGE);
  assert.equal(store.designFolderExists(parent.sessionId), true);
  store.removeDesignFiles(parent.sessionId);
  assert.equal(store.designFolderExists(parent.sessionId), false);
  store.setCoordinator(parent.sessionId, null);
  assert.equal(store.designFolderExists(parent.sessionId), false, "a late write doesn't bring it back");
});

test("a design session a new server takes back keeps its tools: its record names the parent, the mirror doesn't", () => {
  const mirror = { parentSessionId: parent.sessionId, workerId: "design-A", kind: "design", proc: "p" };
  const spec = { kind: "design", parent: { ...parent, workerId: "design-A" } };
  const names = (decls: { name: string }[]) => decls.map((d) => d.name);
  assert.deepEqual(names(servedOnTakeBack(undefined, mirror as never, "/x.jsonl")), [], "the mirror alone is the bad state");
  assert.ok(names(servedOnTakeBack({ spec } as never, mirror as never, "/x.jsonl")).includes("design_stream"));
});

test("a page written whole but never handed in is kept when the turn ends", async () => {
  // A session that lost its tools (seen after a server restart) still wrote the page.
  const run = newRun(["zai/a"], ["Minimalist"]);
  launchDesigns(parent, run, {});
  await ticks();
  onLiveFrame(fakes[0]!.rec.chatId, { gen: 1, at: 0, text: PAGE });
  settle(fakes[0]!);
  await ticks();
  assert.equal(stat("A").status, "ready");
  assert.equal(store.readPage(parent.sessionId, "A"), PAGE);
});

// A reply-route session's file: a user message, then what followed it. No live frames in any of these.
const OPEN = "<<<design-page>>>";
const CLOSE = "<<<end-design-page>>>";
const said = (text: string) => ({ role: "assistant", content: [{ type: "text", text }] });
const withPage = (html: string) => said(`${OPEN}\n${html}\n${CLOSE}\nDone.`);
const asked = (text: string) => ({ role: "user", content: [{ type: "text", text }] });
const handedIn = (isError = false) => ({ role: "toolResult", toolCallId: "c", toolName: "design_hand_in", content: [{ type: "text", text: "ok" }], isError });

async function replySession(messages: unknown[]): Promise<string> {
  const run = newRun(["ollama-cloud/a"], ["Minimalist"]);
  const [label] = launchDesigns(parent, run, {});
  await ticks();
  const file = join(dir, `reply-${label}.jsonl`);
  const at = "2026-01-01T00:00:00.000Z";
  const lines = [{ type: "session", version: 3, id: "x", timestamp: at, cwd: dir }, ...messages.map((message, i) => ({ type: "message", id: `e${i}`, parentId: i ? `e${i - 1}` : null, timestamp: at, message }))];
  writeFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  store.changeDesign(parent.sessionId, label!, (d) => {
    d.route = "reply";
    d.sessionFile = file;
  });
  return label!;
}

test("a page in a reply is kept with no hand-in and no live frames, wherever in the turn it stands", async () => {
  // The page came with a failed tool call, and a later reply of the same turn says something else.
  await replySession([asked("the brief"), withPage(PAGE), { role: "toolResult", toolCallId: "c", toolName: "design_look", content: [{ type: "text", text: "No such tool" }], isError: true }, said("I delivered it above.")]);
  settle(fakes[0]!);
  await waitFor(() => stat("A").status !== "writing" && stat("A").status !== "queued");
  assert.equal(stat("A").status, "ready");
  assert.equal(store.readPage(parent.sessionId, "A"), PAGE);
});

test("a later turn finds no page in an earlier one, and a handed-in turn adds no second version", async () => {
  const OTHER = "<!doctype html><html><body>other</body></html>";
  for (const [messages, versions] of [
    // A question in Chat: the page is the previous turn's. The bad state commits it as a new version.
    [[asked("the brief"), withPage(OTHER), asked("why blue?"), said("Because.")], 1],
    // The reply's page differs from the one handed in (edits); the hand-in is what counts.
    [[asked("the brief"), withPage(OTHER), handedIn(), said("Done.")], 1],
    // A hand-in that failed dealt with nothing: the page is kept.
    [[asked("the brief"), withPage(OTHER), handedIn(true), said("Sorry.")], 2],
    // The stored page again is no new version.
    [[asked("the brief"), withPage(PAGE)], 1],
  ] as const) {
    const label = await replySession(messages as unknown as unknown[]);
    await finishInto(label);
    settle(fakes.at(-1)!);
    await ticks();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(stat(label).versions.length, versions, JSON.stringify(messages));
    deleteDesign(parent, label);
  }
});

test("a session on a model that can't stream tool arguments gets design_stream for edits only; every other session for html, append and edits", async () => {
  const names = (label: string) => sessionDesignTools(parent, label).map((t) => t.name);
  const props = (label: string) => Object.keys((streamTool(label).parameters as { properties: object }).properties).sort();
  const reply = await replySession([]);
  assert.deepEqual(names(reply), ["design_look", "design_stream", "design_page", "design_hand_in"]);
  assert.deepEqual(props(reply), ["edits", "label"]);
  const [tool] = launchDesigns(parent, newRun(["zai/a"], ["Heritage"]), {});
  assert.deepEqual(names(tool!), ["design_look", "design_stream", "design_page", "design_hand_in"]);
  assert.deepEqual(props(tool!), ["append", "edits", "html", "label"]);
});

test("design_hand_in finds the page in an earlier reply of its turn, never in an earlier turn", async () => {
  await replySession([]);
  const handIn = sessionDesignTools(parent, "A").find((t) => t.name === "design_hand_in")!;
  const entry = (kind: string, text: string) => ({ kind, blocks: [{ type: "text", text }] });
  const ctx = (branch: unknown[]) => ({ branch: () => branch }) as never;
  const page = `${OPEN}\n${PAGE}\n${CLOSE}`;
  await assert.rejects(handIn.execute("t", { label: "A", note: NOTE }, undefined, undefined, ctx([entry("user", "b"), entry("assistant", page), entry("user", "q"), entry("assistant", "calling")])), /no page/);
  await handIn.execute("t", { label: "A", note: NOTE }, undefined, undefined, ctx([entry("user", "b"), entry("assistant", page), entry("tool-result", "x"), entry("assistant", "calling")]));
  assert.equal(store.readPage(parent.sessionId, "A"), PAGE);
});

const BROKEN = "<!doctype html><html><body><script>\nvar a = ;\n</script></body></html>";
const lastSend = (f: Fake) => f.sends.at(-1)!;
const fixSends = (f: Fake) => f.sends.filter((x) => x.key.startsWith("design-send:fix:"));

// Stands in for the coordinator's process: any turn spent on a design's news would show here.
let coordinatorSends = 0;
function withCoordinator(): void {
  coordinatorSends = 0;
  setCoordinatorPorts({ workers: () => ({ send: async () => (coordinatorSends++, { queued: false }), state: () => "idle", watch: () => () => {}, start: async () => ({ chatId: "c", sessionFile: "/c" }) }), designsFor: () => [] } as never);
  const folder = join(store.designRoot(), parent.sessionId);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "coordinator.json"), JSON.stringify({ v: 1, sessionId: parent.sessionId, parentPath: parent.path, chatId: "c", notes: [] }));
}
const coordinatorNotes = (): string[] => JSON.parse(readFileSync(join(store.designRoot(), parent.sessionId, "coordinator.json"), "utf8")).notes;
const start = async (): Promise<Fake> => {
  launchDesigns(parent, newRun(["zai/a"], ["Minimalist"]), {});
  await ticks();
  return fakes[0]!;
};

test("a page with a script error goes back once, naming it, and spends no coordinator turn and no parent message", async () => {
  withCoordinator();
  const f = await start();
  onLiveFrame(f.rec.chatId, { gen: 1, at: 0, text: BROKEN });
  settle(f);
  await waitFor(() => stat("A").status === "fixing");
  await ticks();
  assert.deepEqual(stat("A").fix, { reason: stat("A").fix!.reason, attempt: 1, of: DESIGN_FIX_TRIES });
  assert.match(stat("A").fix!.reason, /script 1, line 2: /);
  assert.equal(stat("A").versions.length, 0, "a broken page is no version");
  assert.equal(f.sends.length, 2, "the first message and exactly one fix");
  assert.match(lastSend(f).text, /script 1, line 2: /);
  assert.equal(lastSend(f).report, false);
  assert.equal(livePage(parent.sessionId, "A")?.text, BROKEN, "the broken page stays on the tile while it is fixed");
  assert.equal(stat("A").live?.draw, livePage(parent.sessionId, "A")?.draw, "the same document, not drawn again");
  assert.equal(store.pendingPage(parent.sessionId, "A"), BROKEN, "it is the draft the fix changes");
  assert.equal(coordinatorSends, 0);
  assert.equal(parentOpens, 0);
  assert.equal(coordinatorNotes().length, 1);
  assert.match(coordinatorNotes()[0]!, /A is fixing its page:[\s\S]*script 1, line 2/);
  setCoordinatorPorts(null);
});

const streamTool = (label: string) => sessionDesignTools(parent, label).find((t) => t.name === "design_stream")!;
const handInTool = (label: string) => sessionDesignTools(parent, label).find((t) => t.name === "design_hand_in")!;
/** A broken page saved, then handed in: the hand-in refuses it. */
const refuse = async (label: string): Promise<unknown> => {
  await streamTool(label).execute("t", { label, html: BROKEN }, undefined, undefined, undefined);
  return handInTool(label).execute("t", { label, note: NOTE }, undefined, undefined, undefined);
};

test("a page a tool refuses spends a try and reads Fixing, and if the turn stops there the reason goes back", async () => {
  const f = await start();
  await assert.rejects(refuse("A"), /script 1, line 2/);
  assert.equal(stat("A").status, "fixing");
  assert.equal(stat("A").fix?.attempt, 1);
  assert.equal(fixSends(f).length, 0, "the tool's own answer told it");
  settle(f);
  await waitFor(() => stat("A").fix?.attempt === 2);
  assert.match(lastSend(f).text, /script 1, line 2/);
});

test("a page the hand-in refused stays on the tile while it is fixed, after a restart too; the fix's first change redraws it in place", async () => {
  const f = await start();
  await streamTool("A").execute("t", { label: "A", html: BROKEN }, undefined, undefined, undefined);
  const draw = stat("A").live!.draw;
  await assert.rejects(handInTool("A").execute("t", { label: "A", note: NOTE }, undefined, undefined, undefined), /script 1, line 2/);
  assert.equal(stat("A").status, "fixing");
  assert.match(stat("A").fix!.reason, /script 1, line 2/);
  assert.equal(livePage(parent.sessionId, "A")?.text, BROKEN);
  assert.equal(stat("A").live?.draw, draw, "the same document: no redraw");
  // A restart: this server's memory is gone, the record on disk is what the tile goes on.
  clearLivePage(parent.sessionId, "A");
  store.forgetDesignCache();
  assert.equal(stat("A").live?.draw, draw);
  assert.equal(livePage(parent.sessionId, "A")?.text, BROKEN, "the refused draft, read back");
  assert.equal(livePage(parent.sessionId, "A")?.draw, draw, "the document the browser already shows");
  // The fix's first change: drawn again, in place, still Fixing until it lands.
  await streamTool("A").execute("t", { label: "A", edits: [{ find: "var a = ;", replace: "var a = 1;" }] }, undefined, undefined, undefined);
  assert.equal(livePage(parent.sessionId, "A")?.text, BROKEN.replace("var a = ;", "var a = 1;"));
  assert.notEqual(stat("A").live?.draw, draw);
  assert.equal(stat("A").status, "fixing");
  assert.equal(fixSends(f).length, 0);
});

test("a refused page later replaced by one that lands sends nothing back", async () => {
  const f = await start();
  await assert.rejects(refuse("A"));
  await finish(f, "A");
  await ticks();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(stat("A").status, "ready");
  assert.equal(stat("A").fix, undefined);
  assert.equal(fixSends(f).length, 0, "the old refusal is over");
});

test("refusals spend the same two tries: a third ends the turn in Failed, and a stopped session isn't asked again", async () => {
  const f = await start();
  const aborted: string[] = [];
  const call = f.call;
  f.call = async (m, a) => (m === "abort" && aborted.push(m), call(m, a));
  await assert.rejects(refuse("A"));
  await assert.rejects(refuse("A"));
  assert.equal(stat("A").status, "fixing");
  assert.equal(aborted.length, 0);
  await assert.rejects(refuse("A"), /used up/);
  assert.equal(stat("A").status, "failed");
  assert.match(stat("A").error ?? "", /script 1, line 2/);
  await ticks();
  assert.equal(aborted.length, 1, "the turn is stopped");
  settle(f);
  await ticks();
  assert.equal(stat("A").status, "failed");
  assert.equal(fixSends(f).length, 0);
});

const spend = async (): Promise<void> => {
  for (const _ of [1, 2, 3]) await assert.rejects(refuse("A"));
};

test("a design with no tries left: a person's Refine gets fresh ones and a bad page goes back; the card said why the last did nothing", async () => {
  const f = await start();
  await finish(f, "A");
  await ticks();
  await spend();
  assert.equal(stat("A").status, "ready");
  assert.match(stat("A").unchanged?.reason ?? "", /script 1, line 2/);
  await deliverDesign(parent, "A", { text: "darker", key: "r1", by: "user", version: "refine" });
  assert.equal(stat("A").unchanged, undefined, "a new message starts clean");
  onLiveFrame(f.rec.chatId, { gen: 2, at: 0, text: BROKEN });
  settle(f);
  await waitFor(() => stat("A").status === "fixing");
  assert.equal(stat("A").fix?.attempt, 1);
  assert.equal(fixSends(f).length, 1);
});

test("only a person's message gives fresh tries: the coordinator's and the main chat's don't", async () => {
  for (const by of ["coordinator", "main"] as const) {
    const before = fakes.length;
    const [label] = launchDesigns(parent, newRun(["zai/a"], ["Heritage"]), {});
    await ticks();
    const f = fakes[before]!;
    await finish(f, label!);
    await ticks();
    await assert.rejects(refuse(label!));
    await assert.rejects(refuse(label!));
    await deliverDesign(parent, label!, { text: "go", key: `c-${by}`, by });
    await assert.rejects(refuse(label!), /used up/, by);
    deleteDesign(parent, label!);
    await ticks();
  }
});

test("a Refine that ends with no new version says so; a question in Chat doesn't; a new version clears it", async () => {
  const f = await start();
  await finish(f, "A");
  await ticks();
  await deliverDesign(parent, "A", { text: "why blue?", key: "q", by: "user", version: "chat" });
  settle(f);
  await ticks();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(stat("A").unchanged, undefined, "a question changes nothing, rightly");
  await deliverDesign(parent, "A", { text: "darker", key: "r", by: "user", version: "refine" });
  settle(f);
  await waitFor(() => stat("A").unchanged !== undefined);
  assert.match(stat("A").unchanged!.reason, /without changing the page/);
  assert.equal(stat("A").status, "ready");
  // It isn't said twice for a later turn nobody asked to change anything in.
  store.changeDesign(parent.sessionId, "A", (d) => void delete d.unchanged);
  settle(f);
  await ticks();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(stat("A").unchanged, undefined);
  await deliverDesign(parent, "A", { text: "darker", key: "r2", by: "user", version: "refine" });
  settle(f, "error", "the provider is down");
  await waitFor(() => stat("A").unchanged?.reason === "the provider is down");
  assert.equal(fixSends(f).length, 0, "a provider's error spends no try");
  await finish(f, "A");
  assert.equal(stat("A").unchanged, undefined);
});

test("after a refusal the next edit applies to the refused page, so a fix can be one small edit", async () => {
  const f = await start();
  await assert.rejects(refuse("A"));
  await streamTool("A").execute("t", { label: "A", edits: [{ find: "var a = ;", replace: "var a = 1;" }] }, undefined, undefined, undefined);
  await sessionDesignTools(parent, "A").find((t) => t.name === "design_hand_in")!.execute("t", { label: "A", note: NOTE }, undefined, undefined, undefined);
  assert.equal(stat("A").status, "ready");
  assert.equal(stat("A").fix, undefined);
  assert.match(store.readPage(parent.sessionId, "A")!, /var a = 1;/);
  assert.equal(fixSends(f).length, 0);
});

test("design_look shows the page as its session has it now: saved and not handed in, or in this turn's reply, else the newest version", async () => {
  const { pageNow } = await import("./tools");
  await start();
  assert.deepEqual(pageNow(parent, "A", undefined), {}, "nothing yet: the newest version, which is none");
  store.setPendingPage(parent.sessionId, "A", PAGE);
  assert.deepEqual(pageNow(parent, "A", undefined), { html: PAGE });
  store.setPendingPage(parent.sessionId, "A", null);
  const reply = [{ kind: "user", blocks: [{ type: "text", text: "b" }] }, { kind: "assistant", blocks: [{ type: "text", text: `${OPEN}\n${PAGE}\n${CLOSE}` }] }];
  assert.deepEqual(pageNow(parent, "A", { branch: () => reply as never }), { html: PAGE });
});

test("an edit with nothing to edit is a plain error and spends no try; a hand-in with no page spends one", async () => {
  await start();
  const edits = streamTool("A").execute("t", { label: "A", edits: [{ find: "a", replace: "b" }] }, undefined, undefined, undefined);
  await assert.rejects(edits, /no page to edit/);
  assert.equal(stat("A").fix, undefined);
  await assert.rejects(handInTool("A").execute("t", { label: "A", note: NOTE }, undefined, undefined, undefined), /no page to hand in/);
  assert.equal(stat("A").fix?.attempt, 1);
});

test("a fix that lands ends Fixing as an ordinary version, keeping who asked for the page", async () => {
  const f = await start();
  settle(f);
  await waitFor(() => stat("A").status === "fixing");
  await finish(f, "A");
  await ticks();
  assert.equal(stat("A").status, "ready");
  assert.equal(stat("A").fix, undefined);
  assert.equal(stat("A").versions[0]!.by, "first");
  assert.equal(fixSends(f).length, 1);
});

/** A design's session whose turn ended with `reply`, after the brief; `effort`: the level the session recorded at its start. */
async function sessionEndingWith(reply: Record<string, unknown>, route: "reply" | "tool", effort?: string): Promise<{ f: Fake; label: string }> {
  const [label] = launchDesigns(parent, newRun(["zai/a"], ["Minimalist"]), {});
  await ticks();
  const f = fakes.at(-1)!;
  const file = join(dir, `cut-${route}-${label}.jsonl`);
  const at = "2026-01-01T00:00:00.000Z";
  const entries = [
    ...(effort ? [{ type: "thinking_level_change", thinkingLevel: effort }] : []),
    { type: "message", message: asked("the brief") },
    { type: "message", message: { role: "assistant", provider: "ollama-cloud", model: "m", usage: { input: 10, output: 32768, cacheRead: 0, cacheWrite: 0, totalTokens: 32778, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, ...reply } },
  ];
  const lines = [{ type: "session", version: 3, id: "x", timestamp: at, cwd: dir }, ...entries.map((e, i) => ({ ...e, id: `e${i}`, parentId: i ? `e${i - 1}` : null, timestamp: at }))];
  writeFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  store.changeDesign(parent.sessionId, label!, (d) => {
    d.route = route;
    d.sessionFile = file;
  });
  return { f, label: label! };
}
const THOUGHT = [{ type: "thinking", thinking: "Plan: a hero, then the grid…" }];

test("a reply cut off at the output limit while thinking says so, with the limit and effort, on the tile, in the fix, to the Creative Director and in Failed", async () => {
  withCoordinator();
  // A check raised the registry's limit since the reply ran: the reason names the cap the reply was cut off at.
  setDesignOutputLimitForTest(async (ref) => (ref === "zai/a" ? 384000 : null));
  try {
    const { f, label } = await sessionEndingWith({ content: THOUGHT, stopReason: "length" }, "reply", "max");
    assert.equal(label, "A");
    const why = "Ran out of output while thinking, before writing the page (output limit 32,768 tokens a reply, effort Max).";
    for (const attempt of [1, 2]) {
      settle(f);
      await waitFor(() => stat("A").status === "fixing" && stat("A").fix?.attempt === attempt);
      assert.equal(stat("A").fix!.reason, why);
      assert.ok(lastSend(f).text.includes(`What is wrong: ${why}`), lastSend(f).text);
    }
    // Still cut off after both tries: Failed, at the effort the user picked (the session's level is never changed).
    settle(f);
    await waitFor(() => stat("A").status === "failed");
    assert.equal(stat("A").error, why);
    assert.equal(fakes.length, 1, "no new session at another effort");
    const notes = coordinatorNotes();
    assert.deepEqual(notes.map((x) => [x.split(":")[0], x.includes(why)]), [["A is fixing its page", true], ["A is fixing its page", true], ["A failed", true]]);
  } finally {
    setDesignOutputLimitForTest(null);
  }
});

test("a cut-off partway through the page says partway; with the limit unknown it names what the reply wrote; a model that simply stopped finished without a page", async () => {
  setDesignOutputLimitForTest(async () => null);
  try {
    const reasonOf = async (reply: Record<string, unknown>, route: "reply" | "tool", effort?: string): Promise<string> => {
      const { f, label } = await sessionEndingWith(reply, route, effort);
      settle(f);
      await waitFor(() => stat(label).status === "fixing");
      return stat(label).fix!.reason;
    };
    // On the reply route, the page begun in the reply and never closed. No level recorded: no effort named.
    assert.equal(
      await reasonOf({ content: [...THOUGHT, { type: "text", text: `${OPEN}\n<!doctype html><html><body><h1>Hel` }], stopReason: "length" }, "reply"),
      "Ran out of output partway through the page (output limit 32,768 tokens a reply).",
    );
    // On the tool route, a design_stream call cut off.
    assert.equal(
      await reasonOf({ content: [...THOUGHT, { type: "toolCall", id: "c", name: "design_stream", arguments: {} }], stopReason: "length" }, "tool", "high"),
      "Ran out of output partway through the page (output limit 32,768 tokens a reply, effort High).",
    );
    // The same thinking-only reply, ended by the model rather than the limit: the plain reason stays.
    assert.equal(await reasonOf({ content: THOUGHT, stopReason: "stop" }, "reply", "max"), "The model finished without writing a page.");
  } finally {
    setDesignOutputLimitForTest(null);
  }
});

test("three failures end in Failed after two tries, and a person's Retry gets two fresh ones", async () => {
  withCoordinator();
  const f = await start();
  for (const attempt of [1, 2]) {
    settle(f);
    await waitFor(() => stat("A").status === "fixing" && stat("A").fix?.attempt === attempt);
    await ticks();
  }
  settle(f);
  await waitFor(() => stat("A").status === "failed");
  await ticks();
  assert.equal(fixSends(f).length, DESIGN_FIX_TRIES);
  assert.equal(new Set(fixSends(f).map((x) => x.key)).size, DESIGN_FIX_TRIES, "each fix its own key");
  assert.equal(stat("A").fix, undefined);
  assert.equal(coordinatorSends, 0);
  assert.equal(parentOpens, 0);
  assert.match(coordinatorNotes().at(-1)!, /A failed/);
  setCoordinatorPorts(null);
  retryDesign(parent, "A");
  await ticks();
  const g = fakes[1]!;
  settle(g);
  await waitFor(() => stat("A").status === "fixing");
  assert.equal(stat("A").fix?.attempt, 1);
  assert.equal(fixSends(g).length, 1);
});

test("what the model can't act on spends no try: a provider's error, a stop, a guard's trip", async () => {
  for (const end of ["error", "aborted", "trip"] as const) {
    const before = fakes.length;
    const [label] = launchDesigns(parent, newRun(["zai/a"], ["Minimalist"]), {});
    await ticks();
    const f = fakes[before]!;
    onLiveFrame(f.rec.chatId, { gen: 1, at: 0, text: BROKEN });
    // A trip alone tells it apart: the turn itself reads as a success here.
    if (end === "trip") (f.mirror as { streamTrip?: { detail: string } }).streamTrip = { detail: "the reply passed 1,048,576 characters" };
    f.mirror.worker.lastSettled = { key: `end-${label}`, outcome: end === "trip" ? "success" : end, ...(end === "error" ? { error: "login expired" } : {}) };
    registry.onState(f as never);
    await waitFor(() => stat(label!).status === "failed");
    await ticks();
    assert.equal(fixSends(f).length, 0, end);
    deleteDesign(parent, label!);
    await ticks();
  }
});

test("a second page written after a version goes back too, and the version stands while it is fixed", async () => {
  const f = await start();
  await finish(f, "A");
  await ticks();
  onLiveFrame(f.rec.chatId, { gen: 2, at: 0, text: BROKEN });
  settle(f);
  await waitFor(() => stat("A").status === "fixing");
  assert.equal(stat("A").versions.length, 1);
  assert.equal(fixSends(f).length, 1);
});

test("a chat re-telling the page it finished changes nothing; a new page that begins the same way is still a page", async () => {
  const f = await start();
  onLiveFrame(f.rec.chatId, { gen: 1, at: 0, text: PAGE });
  await finish(f, "A");
  await ticks();
  const before = store.viewOf(parent.sessionId);
  onLiveFrame(f.rec.chatId, { gen: 1, at: 0, text: `${PAGE}\n` });
  assert.equal(stat("A").status, "ready");
  assert.equal(stat("A").live, undefined);
  assert.equal(livePage(parent.sessionId, "A"), null);
  assert.equal(store.viewOf(parent.sessionId).runs[0]!.phase, before.runs[0]!.phase);
  onLiveFrame(f.rec.chatId, { gen: 2, at: 0, text: "<!doctype html><html>" });
  assert.equal(stat("A").status, "writing");
});

test("a message to a failed design keeps its reason, and a finished reply doesn't go on reading Thinking", async () => {
  const f = await start();
  settle(f, "error", "the login expired");
  await waitFor(() => stat("A").status === "failed");
  await deliverDesign(parent, "A", { text: "hello", key: "k", by: "user" });
  assert.equal(stat("A").error, "the login expired");
  onLiveFrame(f.rec.chatId, { thinking: true, gen: 1, at: 0, text: "" });
  assert.equal(stat("A").thinking, true);
  settle(f);
  await waitFor(() => stat("A").thinking === undefined);
});

test("a design made from others starts its session on the real prompt, with no direction of its own", async () => {
  const f = await start();
  await finish(f, "A");
  await ticks();
  const label = await newDesign(parent, { parents: ["A"], instructions: "take its header", model: "zai/a" });
  await waitFor(() => fakes[1]?.sends.length === 1);
  assert.equal(stat(label).direction, "Mixed");
  assert.notEqual(stat(label).status, "failed");
  assert.match(fakes[1]!.rec.spec.appendSystemPrompt!, /"Mixed" aesthetic/);
  assert.ok(fakes[1]!.sends[0]!.text.includes(PAGE));
});

test("a reply's cost is Sova's price for it, as the usage ledger counts it, even where the provider reports none", async () => {
  const f = await start();
  const file = join(dir, "priced.jsonl");
  const at = "2026-01-01T00:00:00.000Z";
  const usage = { input: 0, output: 1_000_000, cacheRead: 0, cacheWrite: 0, totalTokens: 1_000_000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
  writeFileSync(file, [{ type: "session", version: 3, id: "x", timestamp: at, cwd: dir }, { type: "message", id: "a", parentId: null, timestamp: at, message: { role: "assistant", provider: "ollama-cloud", model: "glm-5.3", content: [], usage, stopReason: "stop", timestamp: Date.parse(at) } }].map((l) => JSON.stringify(l)).join("\n") + "\n");
  store.changeDesign(parent.sessionId, "A", (d) => void (d.sessionFile = file));
  feed(f, { type: "message_end", message: { role: "assistant" } });
  await waitFor(() => stat("A").usage !== undefined);
  // The seed table's price for it: $4.40 a million output tokens. The provider said $0.
  assert.ok(Math.abs(stat("A").usage!.cost - 4.4) < 1e-9, String(stat("A").usage!.cost));
});

test("each reply's end records what the session holds, the next reply's input for its estimate", async () => {
  const f = await start();
  const file = join(dir, "context.jsonl");
  const at = "2026-01-01T00:00:00.000Z";
  const usage = { input: 1_000, output: 300, cacheRead: 30_000, cacheWrite: 700, totalTokens: 32_000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
  writeFileSync(file, [{ type: "session", version: 3, id: "x", timestamp: at, cwd: dir }, { type: "message", id: "a", parentId: null, timestamp: at, message: { role: "assistant", content: [], usage, stopReason: "stop" } }].map((l) => JSON.stringify(l)).join("\n") + "\n");
  store.changeDesign(parent.sessionId, "A", (d) => void (d.sessionFile = file));
  feed(f, { type: "message_end", message: { role: "assistant" } });
  await waitFor(() => store.readDesigns(parent.sessionId).internal?.A?.context === 32_000);
});

test("the cost moves as each reply ends, and a session past its reach ends in Failed", async () => {
  const f = await start();
  const file = join(dir, "usage.jsonl");
  const at = "2026-01-01T00:00:00.000Z";
  const usage = { input: 3, output: 4, cacheRead: 0, cacheWrite: 0, totalTokens: 7, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0.5 } };
  writeFileSync(file, [{ type: "session", version: 3, id: "x", timestamp: at, cwd: dir }, { type: "message", id: "a", parentId: null, timestamp: at, message: { role: "assistant", content: [], usage, stopReason: "stop" } }].map((l) => JSON.stringify(l)).join("\n") + "\n");
  store.changeDesign(parent.sessionId, "A", (d) => void (d.sessionFile = file));
  feed(f, { type: "message_end", message: { role: "assistant" } });
  await waitFor(() => stat("A").usage?.output === 4);
  assert.equal(stat("A").status === "failed", false);
  // The fix can't reach it: the page is gone with its session, so the card says what went wrong.
  f.call = async () => {
    throw new Error("gone");
  };
  settle(f);
  await waitFor(() => stat("A").status === "failed");
  assert.deepEqual(waits("A"), []);
  assert.match(stat("A").error ?? "", /without writing a page/);
});

test("a session that goes quiet stops claiming to write, and hears any sign of life first", async () => {
  setDesignQuietMsForTest(25);
  try {
    const run = newRun(["zai/a"], ["Minimalist"]);
    launchDesigns(parent, run, {});
    await ticks();
    // Slices keep it alive past the quiet time...
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, 15));
      onLiveFrame(fakes[0]!.rec.chatId, { gen: 1, at: i, text: "x" });
    }
    assert.notEqual(stat("A").status, "failed");
    // Thinking is a sign of life too, and the card can say so.
    await new Promise((r) => setTimeout(r, 15));
    onLiveFrame(fakes[0]!.rec.chatId, { thinking: true, gen: 1, at: 0, text: "" });
    await new Promise((r) => setTimeout(r, 15));
    assert.notEqual(stat("A").status, "failed");
    // ...and silence ends it.
    await waitFor(() => stat("A").status === "failed");
    assert.match(stat("A").error ?? "", /quiet/);
  } finally {
    setDesignQuietMsForTest(10 * 60_000);
  }
});

/** The quiet watch's clock, moved by hand. */
function handClock() {
  let at = Date.now();
  const due = new Set<{ at: number; fn: () => void }>();
  setDesignQuietClockForTest({
    now: () => at,
    after: (ms, fn) => {
      const t = { at: at + ms, fn };
      due.add(t);
      return () => void due.delete(t);
    },
  });
  return {
    advance(ms: number): void {
      const end = at + ms;
      for (;;) {
        const next = [...due].sort((a, b) => a.at - b.at)[0];
        if (!next || next.at > end) break;
        due.delete(next);
        at = next.at;
        next.fn();
      }
      at = end;
    },
  };
}
const MIN = 60_000;

/** `sessionId`'s request in zai's queue, its one slot taken; `end()` gives it the slot and lets its request go. */
async function waitingFor(sessionId: string): Promise<{ end(): Promise<void> }> {
  const agentDir = process.env.PI_CODING_AGENT_DIR!;
  writeFileSync(join(agentDir, "provider-limits.json"), JSON.stringify({ version: 1, limits: { zai: 1 } }));
  const taken = (await acquireSlot("zai", { agentDir, kind: "background" }))!;
  const got = acquireSlot("zai", { agentDir, kind: "background", sessionId, pollMs: 5 });
  const waits = () => queueSnapshot(agentDir).some((q) => q.waiting.some((w) => w.sessionId === sessionId));
  await waitFor(waits);
  return {
    async end() {
      taken.release();
      (await got)!.release();
      assert.equal(waits(), false);
    },
  };
}

for (const when of ["before its first reply", "while its page is half written"] as const)
  test(`waiting for its provider never counts as silence, ${when}: a full quiet time runs from the wait's end, and only then does it fail`, async () => {
    const clock = handClock();
    let wait: Awaited<ReturnType<typeof waitingFor>> | undefined;
    try {
      launchDesigns(parent, newRun(["zai/a"], ["Minimalist"]), {});
      await ticks();
      const chatId = fakes[0]!.rec.chatId;
      if (when !== "before its first reply") onLiveFrame(chatId, { gen: 1, at: 0, text: "<!doctype html><html><body>" });
      const before = stat("A").status;
      assert.equal(before, when === "before its first reply" ? "queued" : "writing");
      wait = await waitingFor(chatId);
      // The queue's reading is shared for a moment: what an agent is told follows it.
      await waitFor(() => !!designStatusWords(stat("A")).waiting);
      assert.deepEqual(designStatusWords(stat("A")), { status: "queued", waiting: "Waiting for zai · 1 of 1 in use" });
      // Far past the quiet time, then most of one more.
      clock.advance(60 * MIN);
      assert.equal(stat("A").status, before);
      // It ends between two looks at the queue.
      clock.advance(9 * MIN + 1_000);
      await wait.end();
      // The silence after it is just shorter than the quiet time, though with the wait it is longer.
      clock.advance(10 * MIN - 500);
      assert.equal(stat("A").status, before);
      clock.advance(10_000);
      assert.equal(stat("A").status, "failed");
      assert.match(stat("A").error ?? "", /quiet/);
    } finally {
      await wait?.end();
      setDesignQuietClockForTest(null);
    }
  });

test("a design that never waits fails one quiet time after its last sign of life", async () => {
  const clock = handClock();
  try {
    launchDesigns(parent, newRun(["zai/a"], ["Minimalist"]), {});
    await ticks();
    clock.advance(9 * MIN);
    onLiveFrame(fakes[0]!.rec.chatId, { gen: 1, at: 0, text: "<!doctype html>" });
    clock.advance(9.9 * MIN);
    assert.equal(stat("A").status, "writing");
    clock.advance(0.2 * MIN);
    assert.equal(stat("A").status, "failed");
  } finally {
    setDesignQuietClockForTest(null);
  }
});

test("a change that goes quiet while it thinks ends Ready on its last version, no longer thinking", async () => {
  const clock = handClock();
  try {
    launchDesigns(parent, newRun(["zai/a"], ["Minimalist"]), {});
    await ticks();
    await finish(fakes[0]!, "A");
    await ticks();
    await deliverDesign(parent, "A", { text: "bigger", key: "k", by: "user", version: "refine" });
    store.changeDesign(parent.sessionId, "A", (d) => void (d.status = "writing"));
    onLiveFrame(fakes[0]!.rec.chatId, { thinking: true, since: 1_000, gen: 1, at: 0, text: "" });
    clock.advance(9.9 * MIN);
    assert.deepEqual([stat("A").status, stat("A").thinking, stat("A").thinkingSince], ["writing", true, new Date(1_000).toISOString()]);
    clock.advance(0.2 * MIN);
    assert.deepEqual([stat("A").status, stat("A").thinking, stat("A").thinkingSince], ["ready", undefined, undefined]);
    assert.equal(stat("A").unchanged?.reason, "Its session went quiet and stopped responding.");
  } finally {
    setDesignQuietClockForTest(null);
  }
});

test("a page that is empty or cut off is no page", () => {
  assert.equal(pageProblem(PAGE), null);
  for (const bad of ["", "   ", "<div>half", "<!doctype html><html><body>cut"]) assert.ok(pageProblem(bad), bad);
});

test("five six-design batches leave no session running once each has gone idle (t22)", async () => {
  for (let i = 0; i < 5; i++) {
    const run = newRun(["zai/a", "zai/b"], ["Minimalist", "Heritage", "Immersive"]);
    launchDesigns(parent, run, {});
    await ticks();
      for (const f of [...fakes]) {
      const label = store.viewOf(parent.sessionId).designs.find((d) => d.sessionId === f.rec.chatId)!.label;
      if (store.designOf(parent.sessionId, label)!.versions.length) continue;
      await finish(f, label);
      registry.onExit(f.rec.chatId, "idle");
    }
    await ticks();
  }
  // Idle stop lets each process go: none of the 30 sessions is left running once idle.
  const running = fakes.filter((f) => registry.wakeOwner(f.rec.chatId)?.running);
  assert.equal(running.length, 0);
  assert.equal(store.viewOf(parent.sessionId).designs.length, 30);
});

// ---- Stop, Remove, Restore, the history, and designs on any model (al_1) ---------------------------

const HALF = "<!doctype html><html><body><h1>Half a page";
const { DESIGN_DIRECTIONS } = await import("../../pi-config/extensions/mode/design-guide.ts");
const DIRECTIONS = DESIGN_DIRECTIONS.map((d) => d.name);
const ofKind = (kind: string) => history.readHistory(parent.sessionId).items.filter((i) => i.kind === kind);

test("a stopped design keeps what it wrote as a still, reads Stopped and never Failed, and stays so through its session's end, a late page and a restart (t19)", async () => {
  const f = await start();
  onLiveFrame(f.rec.chatId, { gen: 1, at: 0, text: HALF });
  assert.equal(stat("A").status, "writing");
  stopDesign(parent, "A", "user");
  const still = stat("A").stopped?.still;
  assert.equal(stat("A").status, "stopped");
  assert.deepEqual([still?.n, still?.chars], [1, HALF.length]);
  // On disk before anything else happens: the live page was only this server's memory.
  assert.equal(store.readStill(parent.sessionId, "A", 1), HALF);
  assert.equal(livePage(parent.sessionId, "A"), null);
  // What its dying session still sends changes nothing: a slice, a hand-in, its turn's end, its process's end.
  onLiveFrame(f.rec.chatId, { gen: 1, at: HALF.length, text: "</h1></body></html>" });
  await assert.rejects(sessionDesignTools(parent, "A").find((t) => t.name === "design_hand_in")!.execute("t", { label: "A", note: NOTE }, undefined, undefined, undefined));
  settle(f, "error", "aborted");
  await ticks();
  assert.equal(stat("A").status, "stopped");
  assert.equal(stat("A").versions.length, 0);
  assert.equal(stat("A").error, undefined);
  // A restart: the state is read again from disk and every chat's designs are picked back up.
  store.forgetDesignCache();
  history.forgetHistoryCache();
  // Only this chat's: a restart picks up every chat's designs, earlier tests' included.
  const mine = () => fakes.filter((x) => (x.rec.spec as unknown as { parent: { sessionId: string } }).parent.sessionId === parent.sessionId).length;
  const started = mine();
  makeRegistry();
  reattachDesigns();
  pump(parent);
  await ticks();
  assert.equal(stat("A").status, "stopped", "never failed, never started again by itself");
  assert.deepEqual(stat("A").stopped?.still, still);
  assert.equal(mine(), started);
  assert.deepEqual(ofKind("stop").map((i) => [i.label, i.by, i.still?.n]), [["A", "user", 1]]);
  // Start Again writes it afresh, in a fresh session.
  retryDesign(parent, "A");
  await ticks();
  assert.equal(mine(), started + 1);
  assert.equal(stat("A").stopped, undefined);
});

test("stopping a change keeps the last finished version, and a message afterwards starts a fresh session from that page", async () => {
  const f = await start();
  await finish(f, "A");
  await ticks();
  await deliverDesign(parent, "A", { text: "make it dark", key: "k1", by: "user" });
  onLiveFrame(f.rec.chatId, { gen: 2, at: 0, text: HALF });
  assert.equal(stat("A").status, "writing");
  stopDesign(parent, "A", "user");
  assert.equal(stat("A").status, "ready");
  assert.equal(stat("A").versions.length, 1);
  assert.equal(stat("A").stopped, undefined, "no still: its page is its last version");
  assert.equal(stat("A").unchanged, undefined, "a stopped change leaves no note on the tile");
  assert.equal(store.readPage(parent.sessionId, "A"), PAGE);
  await deliverDesign(parent, "A", { text: "go on", key: "k2", by: "user" });
  await ticks();
  assert.equal(fakes.length, 2);
  assert.ok(fakes[1]!.sends[0]!.text.includes(PAGE) && fakes[1]!.sends[0]!.text.endsWith("go on"));
  assert.deepEqual(ofKind("message").map((i) => [i.text, i.fresh ?? false]), [["make it dark", false], ["go on", true]]);
});

test("a design removed while waiting is never started, by a pump or a restore; it waits until started again (t20)", async () => {
  const run = newRun(["zai/a"], DIRECTIONS.slice(0, 7));
  launchDesigns(parent, run, {});
  await ticks();
  assert.equal(fakes.length, 7);
  // As a restart finds one whose session never started, before anything starts it.
  store.changeDesign(parent.sessionId, "G", (d) => {
    delete d.sessionId;
    delete d.sessionFile;
  });
  removeDesign(parent, "G", "user");
  assert.equal(stat("G").status, "stopped");
  assert.equal(stat("G").stopped?.waiting, true, "it never started: once restored it reads as waiting");
  assert.deepEqual(ofKind("stop"), [], "a waiting design set aside wasn't stopped");
  await finish(fakes[0]!, "A");
  pump(parent);
  await ticks();
  reattachDesigns();
  await ticks();
  assert.equal(startCalls, 7);
  restoreDesign(parent, "G", "user");
  pump(parent);
  await ticks();
  assert.equal(startCalls, 7);
  retryDesign(parent, "G");
  await ticks();
  assert.equal(startCalls, 8);
});

test("remove then restore puts a design back exactly as it was, whatever it was, and it stays among the designs meanwhile", async () => {
  const run = newRun(["zai/a"], DIRECTIONS.slice(0, 3));
  launchDesigns(parent, run, {});
  await ticks();
  await finish(fakes[0]!, "A");
  settle(fakes[1]!, "error", "the login expired");
  onLiveFrame(fakes[2]!.rec.chatId, { gen: 1, at: 0, text: HALF });
  stopDesign(parent, "C", "user");
  await waitFor(() => stat("B").status === "failed");
  for (const label of ["A", "B", "C"]) {
    const { updatedAt: _u, ...before } = structuredClone(stat(label));
    removeDesign(parent, label, "user");
    assert.ok(stat(label).removed);
    assert.equal(store.viewOf(parent.sessionId).designs.length, 3, "a removed design is set aside, never deleted");
    await assert.rejects(deliverDesign(parent, label, { text: "x", key: `k-${label}`, by: "user" }), /restore it first/);
    restoreDesign(parent, label, "user");
    const { updatedAt: _v, ...after } = stat(label);
    assert.deepEqual(after, before, label);
  }
  await assert.rejects(deliverDesign(parent, "C", { text: "x", key: "kc", by: "user" }), /Start Again first/);
  assert.throws(() => restoreDesign(parent, "A", "user"), /isn't removed/);
  assert.throws(() => stopDesign(parent, "A", "user"), /nothing to stop/);
});

test("every message a design is given is in the history once, word for word, with the version it led to", async () => {
  const f = await start();
  await finish(f, "A");
  await ticks();
  // In the history by the time the session has it: a reader of its file finds the item for each message.
  const send = f.call;
  let itemsAtSend = -1;
  f.call = async (m, a) => ((itemsAtSend = ofKind("message").length), send(m, a));
  await deliverDesign(parent, "A", { text: "make it blue", key: "k1", by: "user" });
  assert.equal(itemsAtSend, 1);
  await deliverDesign(parent, "A", { text: "make it blue", key: "k1", by: "user" });
  settle(f);
  await ticks();
  await deliverDesign(parent, "A", { text: "and wider", key: "c1", by: "coordinator", toolCallId: "call_7" });
  assert.deepEqual(ofKind("message").map((i) => [i.by, i.via, i.text, i.toolCallId]), [["user", "chat", "make it blue", undefined], ["coordinator", "coordinator", "and wider", "call_7"]]);
  await finishInto("A");
  assert.deepEqual(ofKind("message").map((i) => i.version), [undefined, 2], "the version lands on the message it answered");
  assert.equal(store.viewOf(parent.sessionId).designs.length, 1);
  // Never a page's code.
  assert.ok(!JSON.stringify(history.readHistory(parent.sessionId)).includes(PAGE));
});

test("a design added after Start runs on any model the user may use, at the effort named or the model's own, and a barred one is refused", async () => {
  const f = await start();
  await finish(f, "A");
  await ticks();
  const spec = (label: string) => fakes.find((x) => x.rec.chatId === stat(label).sessionId)!.rec.spec as unknown as { model: string; thinking: string | null };
  const fresh = await newDesign(parent, { parents: [], instructions: "a bolder take", model: "openai/astra", toolCallId: "call_n" });
  await waitFor(() => !!stat(fresh).sessionId);
  assert.deepEqual([stat(fresh).model, stat(fresh).modelName, stat(fresh).vision, spec(fresh).thinking], ["openai/astra", "astra", false, null]);
  const first = fakes.at(-1)!.sends[0]!.text;
  assert.ok(first.startsWith("a page") && first.endsWith("a bolder take"), "the brief its run launched with, then the instructions");
  const named = await newDesign(parent, { parents: ["A"], instructions: "x", model: "astra", effort: "high" });
  await waitFor(() => !!stat(named).sessionId);
  assert.equal(spec(named).thinking, "high");
  const ticked = await newDesign(parent, { parents: ["A"], instructions: "x", model: "zai/a" });
  await waitFor(() => !!stat(ticked).sessionId);
  assert.equal(spec(ticked).thinking, "low", "a Setup model runs as the Setup's designs do");
  // A Setup row with an effort picked: a design added on it with none named runs at that effort.
  store.changeDesigns(parent.sessionId, (s) => void Object.assign(s.runs.at(-1)!.setup.models.find((m) => m.ref === "zai/a")!, { efforts: ["off", "low", "medium", "high"], effort: "high" }));
  const atRow = await newDesign(parent, { parents: ["A"], instructions: "x", model: "zai/a" });
  await waitFor(() => !!stat(atRow).sessionId);
  assert.equal(spec(atRow).thinking, "high", "the Setup row's effort");
  await assert.rejects(newDesign(parent, { parents: [], instructions: "x", model: "openai/astra", effort: "max" }), /doesn't take the effort max/);
  await assert.rejects(newDesign(parent, { parents: [], instructions: "x", model: "ollama-cloud/gone" }), /can only fail/);
  await assert.rejects(newDesign(parent, { parents: [], instructions: "x", model: "nowhere/x" }), /no model/);
  policy.subagentDisabledModels = ["openai/astra"];
  await assert.rejects(newDesign(parent, { parents: [], instructions: "x", model: "openai/astra" }), /barred for workers/);
  assert.deepEqual(ofKind("new").map((i) => [i.label, i.parents, i.model, i.toolCallId]), [[fresh, [], "openai/astra", "call_n"], [named, ["A"], "openai/astra", undefined], [ticked, ["A"], "zai/a", undefined], [atRow, ["A"], "zai/a", undefined]]);
});

// ---- building a page in steps ---------------------------------------------------------------------

const stream = (label: string, params: Record<string, unknown>, ctx?: unknown) => streamTool(label).execute("t", { label, ...params }, undefined, undefined, ctx as never);
const textOf = (r: { content: unknown[] }) => (r.content[0] as { text: string }).text;
const HEAD = "<!doctype html><html><body>";

test("a page built in parts: html starts the draft, append adds to its end, edits change it, design_page reads it back, and none of it spends a try", async () => {
  const f = await start();
  assert.match(textOf(await stream("A", { html: HEAD })), /isn't a whole page yet/);
  await stream("A", { append: "<main>one</main>" });
  await stream("A", { edits: [{ find: "one", replace: "two" }] });
  const done = await stream("A", { append: "</body></html>" });
  assert.match(textOf(done), /Your page is whole: call design_hand_in/);
  assert.equal(store.pendingPage(parent.sessionId, "A"), `${HEAD}<main>two</main></body></html>`);
  const page = sessionDesignTools(parent, "A").find((t) => t.name === "design_page")!;
  const read = textOf(await page.execute("t", { label: "A" }, undefined, undefined, undefined));
  assert.match(read, /^Your draft \(\d+ characters\):\n1\t<!doctype html><html><body><main>two<\/main><\/body><\/html>$/);
  assert.equal(stat("A").fix, undefined, "no step spent a try");
  await handInTool("A").execute("t", { label: "A", note: NOTE }, undefined, undefined, undefined);
  assert.equal(store.readPage(parent.sessionId, "A"), `${HEAD}<main>two</main></body></html>`);
  assert.equal(fixSends(f).length, 0);
});

test("one call is one step: html, append or edits, never two at once; an edit that misses is a plain error that changes nothing", async () => {
  await start();
  await assert.rejects(stream("A", { html: PAGE, append: "x" }), /one of html, append or edits/);
  await assert.rejects(stream("A", {}), /html, append or edits/);
  await stream("A", { html: PAGE });
  await assert.rejects(stream("A", { edits: [{ find: "nowhere", replace: "x" }] }), /not in the page\. Nothing was changed/);
  assert.equal(store.pendingPage(parent.sessionId, "A"), PAGE);
  assert.equal(stat("A").fix, undefined);
  assert.notEqual(stat("A").status, "fixing");
});

test("F3: append needs a started draft: with only a version and no draft it is refused with a message, and the version stands", async () => {
  const f = await start();
  await finish(f, "A");
  await ticks();
  await assert.rejects(stream("A", { append: "<p>x</p>" }), /no draft to add to yet: start the page with html/);
  assert.equal(store.pendingPage(parent.sessionId, "A"), null);
  assert.equal(stat("A").versions.length, 1);
  assert.equal(stat("A").fix, undefined, "a plain tool error spends no try");
  // Edits, with no draft, apply to a copy of the newest version: the version itself is untouched.
  await stream("A", { edits: [{ find: "hi", replace: "hello" }] });
  assert.equal(store.pendingPage(parent.sessionId, "A"), PAGE.replace("hi", "hello"));
  assert.equal(store.readPage(parent.sessionId, "A"), PAGE);
});

test("F1: a turn that ends on an unfinished draft with no hand-in keeps no version: it goes back to be finished", async () => {
  const f = await start();
  await stream("A", { html: `${HEAD}<main>half` });
  settle(f);
  await waitFor(() => stat("A").status === "fixing");
  assert.equal(stat("A").versions.length, 0);
  assert.equal(store.readPage(parent.sessionId, "A"), null);
  assert.equal(fixSends(f).length, 1);
  assert.match(lastSend(f).text, /draft is kept: change it however suits/);
  assert.equal(store.pendingPage(parent.sessionId, "A"), `${HEAD}<main>half`, "the draft stays for the fix to finish");
  // Finished with one more part and handed in, it lands as the first version.
  await stream("A", { append: "</main></body></html>" });
  await handInTool("A").execute("t", { label: "A", note: NOTE }, undefined, undefined, undefined);
  assert.equal(stat("A").versions.length, 1);
});

test("F1: a turn whose reply failed on an unfinished draft keeps no version either: with none before, it fails; with one, it stands unchanged", async () => {
  const f = await start();
  await stream("A", { html: HEAD });
  settle(f, "error", "the provider is down");
  await waitFor(() => stat("A").status === "failed");
  assert.equal(stat("A").versions.length, 0);
  assert.equal(fixSends(f).length, 0, "a provider's error spends no try");
  const before = fakes.length;
  const [label] = launchDesigns(parent, newRun(["zai/a"], ["Heritage"]), {});
  await ticks();
  const g = fakes[before]!;
  await finish(g, label!);
  await ticks();
  await stream(label!, { html: HEAD });
  settle(g, "error", "the provider is down");
  await waitFor(() => stat(label!).unchanged !== undefined);
  assert.equal(stat(label!).versions.length, 1);
  assert.equal(stat(label!).status, "ready");
});

test("F4: a page the hand-in refused stays the draft on disk: after a restart the next edit applies to it", async () => {
  const f = await start();
  await assert.rejects(refuse("A"), /script 1, line 2/);
  assert.equal(stat("A").status, "fixing");
  store.forgetDesignCache();
  assert.equal(store.pendingPage(parent.sessionId, "A"), BROKEN, "read back from disk");
  await stream("A", { edits: [{ find: "var a = ;", replace: "var a = 1;" }] });
  await handInTool("A").execute("t", { label: "A", note: NOTE }, undefined, undefined, undefined);
  assert.match(store.readPage(parent.sessionId, "A")!, /var a = 1;/);
  assert.equal(fixSends(f).length, 0);
});

test("a hand-in refuses a page that isn't whole and keeps it as the draft, spending a try", async () => {
  await start();
  await stream("A", { html: HEAD });
  await assert.rejects(handInTool("A").execute("t", { label: "A", note: NOTE }, undefined, undefined, undefined));
  assert.equal(stat("A").fix?.attempt, 1);
  assert.equal(store.pendingPage(parent.sessionId, "A"), HEAD);
});

test("a draft left from before a new request is dropped when the session takes the request up; the server's fix keeps it", async () => {
  const f = await start();
  await finish(f, "A");
  await ticks();
  await stream("A", { html: HEAD });
  await deliverDesign(parent, "A", { text: "fix it", key: "srv", by: "server" });
  const feed = (key: string) => (registry as unknown as { onFeed(h: unknown, f: unknown): void }).onFeed(f, { t: "feed", cursor: { proc: f.mirror.worker.proc, seq: ++feedSeq }, event: { type: "message_start", message: { role: "user" }, sendKey: `design-send:${key}` } });
  feed("srv");
  assert.equal(store.pendingPage(parent.sessionId, "A"), HEAD, "the server's fix works on the draft");
  // The fix was cut short, so its draft is still there as the person's request goes over.
  f.queued = true;
  await deliverDesign(parent, "A", { text: "darker", key: "u1", by: "user", version: "refine" });
  settle(f, "aborted");
  await waitFor(() => f.sends.at(-1)!.text === "darker");
  assert.equal(store.pendingPage(parent.sessionId, "A"), HEAD, "kept until the session takes the request up");
  feed("u1");
  assert.equal(store.pendingPage(parent.sessionId, "A"), null);
  // So an append on the new request has nothing left over to add to.
  await assert.rejects(stream("A", { append: "x" }), /no draft/);
});
let feedSeq = 100;

test("the reply route: design_stream takes only edits, on the page this turn's reply wrote, and a reply page newer than the draft replaces it", async () => {
  const label = await replySession([]);
  const entry = (kind: string, text: string, extra: Record<string, unknown> = {}) => ({ kind, blocks: [{ type: "text", text }], ...extra });
  const ctx = (branch: unknown[]) => ({ branch: () => branch }) as never;
  await assert.rejects(stream(label, { html: PAGE }), /written in your reply, between the line <<<design-page>>>/);
  await assert.rejects(stream(label, { append: "x" }), /takes only edits/);
  const written = [entry("user", "b"), entry("assistant", `${OPEN}\n${PAGE}\n${CLOSE}`)];
  await stream(label, { edits: [{ find: "hi", replace: "one" }] }, ctx(written));
  assert.equal(store.pendingPage(parent.sessionId, label), PAGE.replace("hi", "one"));
  // After the edit its draft is the page: a second edit goes on from it.
  const edited = [...written, entry("tool-result", "Edits applied", { tool: "design_stream" })];
  await stream(label, { edits: [{ find: "one", replace: "two" }] }, ctx(edited));
  assert.equal(store.pendingPage(parent.sessionId, label), PAGE.replace("hi", "two"));
  // A page written again in a reply after that is what the hand-in takes, not the stale draft.
  const OTHER = "<!doctype html><html><body>other</body></html>";
  await handInTool(label).execute("t", { label, note: NOTE }, undefined, undefined, ctx([...edited, entry("tool-result", "ok", { tool: "design_stream" }), entry("assistant", `${OPEN}\n${OTHER}\n${CLOSE}`)]));
  assert.equal(store.readPage(parent.sessionId, label), OTHER);
});

test("thinking after reading a skill reads Thinking; reading a skill after thinking reads Reading", async () => {
  const { readingSkill } = await import("./batch");
  const f = await start();
  readingSkill(parent, "A");
  assert.equal(stat("A").readingSkill, true);
  onLiveFrame(f.rec.chatId, { thinking: true, gen: 0, at: 0, text: "" });
  assert.equal(stat("A").thinking, true);
  assert.equal(stat("A").readingSkill, undefined, "the record holds whichever came last");
  readingSkill(parent, "A");
  assert.equal(stat("A").readingSkill, true);
  assert.equal(stat("A").thinking, undefined);
});

test("each think's minutes count from its own start, and stop with it", async () => {
  const { readingSkill } = await import("./batch");
  const f = await start();
  const think = (since?: number) => onLiveFrame(f.rec.chatId, { thinking: true, ...(since === undefined ? {} : { since }), gen: 0, at: 0, text: "" });
  const iso = (ms: number) => new Date(ms).toISOString();
  const event = (e: object) => (registry as unknown as { onFeed(h: unknown, x: unknown): void }).onFeed(f, { t: "feed", cursor: { proc: f.mirror.worker.proc, seq: ++n }, event: e });
  think(1_000);
  assert.equal(stat("A").thinkingSince, iso(1_000));
  think(9_000);
  assert.equal(stat("A").thinkingSince, iso(9_000), "another think, whatever came between them");
  event({ type: "message_end", message: { role: "assistant" } });
  assert.deepEqual([stat("A").thinking, stat("A").thinkingSince], [true, undefined], "its reply ended: no minutes run on");
  think();
  const first = stat("A").thinkingSince;
  assert.ok(first, "a chat on older code doesn't say when: from the first sign heard");
  think();
  assert.equal(stat("A").thinkingSince, first);
  readingSkill(parent, "A");
  assert.equal(stat("A").thinkingSince, undefined);
  think(20_000);
  onLiveFrame(f.rec.chatId, { gen: 1, at: 0, text: "<!doctype html><html>" });
  assert.deepEqual([stat("A").thinking, stat("A").thinkingSince], [undefined, undefined], "its page began");
});

test("a designer whose Claude Code went silent reads the same, whichever 10 minutes ran out first", async () => {
  const words = readFileSync(new URL("../../pi-config/extensions/claude-code/provider/session-bridge.ts", import.meta.url), "utf8");
  assert.ok(words.includes("`Claude Code sent nothing for ${Math.round(limit / 1000)} s; the request was ended`"), "the provider's own words, which the design's reason is told from");
  const SILENT = "Claude Code sent nothing for 600 s; the request was ended";
  const QUIET = "Its session went quiet and stopped responding.";
  const f = await start();
  settle(f, "error", SILENT);
  await waitFor(() => stat("A").status === "failed");
  assert.equal(stat("A").error, QUIET);
  // One with a version keeps it, and says the same of the change that never came.
  retryDesign(parent, "A", "user");
  await waitFor(() => fakes.length === 2 && fakes[1]!.sends.length === 1);
  await finish(fakes[1]!, "A");
  await ticks();
  await deliverDesign(parent, "A", { text: "bigger", key: "k2", by: "user", version: "refine" });
  settle(fakes[1]!, "error", SILENT);
  await waitFor(() => !!stat("A").unchanged);
  assert.deepEqual([stat("A").status, stat("A").unchanged!.reason], ["ready", QUIET]);
});

for (const first of ["the Lookbook's", "Claude Code's"] as const)
  test(`a change that goes quiet on a half-built draft says it went quiet, never the draft's own problem, when ${first} limit runs out first`, async () => {
    const QUIET = "Its session went quiet and stopped responding.";
    const clock = handClock();
    try {
      withCoordinator();
      const f = await start();
      await finish(f, "A");
      await ticks();
      await deliverDesign(parent, "A", { text: "bigger", key: "k", by: "user", version: "refine" });
      onLiveFrame(f.rec.chatId, { gen: 1, at: 0, text: `${HEAD}<main>half` });
      await stream("A", { html: `${HEAD}<main>half` });
      assert.equal(stat("A").status, "writing");
      if (first === "the Lookbook's") {
        clock.advance(10 * MIN + 10_000);
        assert.deepEqual([stat("A").status, stat("A").unchanged?.reason], ["ready", QUIET]);
        // The turn the watch stopped then ends, its draft still half built.
        settle(f, "aborted");
      } else settle(f, "error", "Claude Code sent nothing for 600 s; the request was ended");
      await waitFor(() => stat("A").status === "ready");
      await ticks();
      assert.equal(store.pendingPage(parent.sessionId, "A"), `${HEAD}<main>half`);
      assert.equal(stat("A").unchanged?.reason, QUIET);
      assert.deepEqual([stat("A").status, stat("A").versions.length, store.readPage(parent.sessionId, "A")], ["ready", 1, PAGE], "its last version stands");
      assert.equal(fixSends(f).length, 0);
      assert.doesNotMatch(coordinatorNotes().join("\n"), /cut off/);
    } finally {
      setCoordinatorPorts(null);
      setDesignQuietClockForTest(null);
    }
  });

// ---- The live page follows the draft (designer steps) ----------------------------------------------

const stepTool = (name: string) => sessionDesignTools(parent, "A").find((t) => t.name === name)!;
const step = (args: Record<string, unknown>) => stepTool("design_stream").execute("t", { label: "A", ...args }, undefined, undefined, undefined);

test("F2 through the tools: a first part, then one added to its end, is one document on the tile, never drawn again", async () => {
  const f = await start();
  onLiveFrame(f.rec.chatId, { gen: 1, at: 0, text: "<!doctype html><html><body><h1>AB" });
  await step({ html: "<!doctype html><html><body><h1>AB" });
  const draw = stat("A").live!.draw;
  assert.ok(draw !== undefined, "the tile names the document it shows");
  onLiveFrame(f.rec.chatId, { gen: 2, at: 0, text: "CD</h1>", append: true });
  onLiveFrame(f.rec.chatId, { gen: 2, at: 7, text: "</body></html>", append: true });
  assert.equal(livePage(parent.sessionId, "A")?.text, `<!doctype html><html><body><h1>ABCD</h1></body></html>`);
  await step({ append: "CD</h1></body></html>" });
  assert.equal(stat("A").live!.draw, draw, "the same document: no redraw");
  assert.equal(stat("A").status, "writing");
});

test("after edits the tile draws the draft again, in place, under a new draw", async () => {
  const f = await start();
  onLiveFrame(f.rec.chatId, { gen: 1, at: 0, text: PAGE });
  await step({ html: PAGE });
  const draw = stat("A").live!.draw;
  await step({ edits: [{ find: "hi", replace: "hello" }] });
  assert.equal(livePage(parent.sessionId, "A")?.text, PAGE.replace("hi", "hello"));
  assert.notEqual(stat("A").live!.draw, draw);
  assert.equal(stat("A").live!.chars, PAGE.length + 3);
});

test("a stop keeps the saved draft as its still, not a part still being written onto it", async () => {
  const f = await start();
  onLiveFrame(f.rec.chatId, { gen: 1, at: 0, text: HALF });
  await step({ html: HALF });
  onLiveFrame(f.rec.chatId, { gen: 2, at: 0, text: "<p>half a par", append: true });
  stopDesign(parent, "A", "user");
  assert.equal(store.readStill(parent.sessionId, "A", 1), HALF);
});

test("F4 on the reply route: a reply's page the hand-in refused is kept as the draft on disk, and the next turn's edits apply to it after a restart", async () => {
  const label = await replySession([]);
  const entry = (kind: string, text: string, extra: Record<string, unknown> = {}) => ({ kind, blocks: [{ type: "text", text }], ...extra });
  const ctx = (branch: unknown[]) => ({ branch: () => branch }) as never;
  const wrote = [entry("user", "b"), entry("assistant", `${OPEN}\n${BROKEN}\n${CLOSE}`)];
  await assert.rejects(handInTool(label).execute("t", { label, note: NOTE }, undefined, undefined, ctx(wrote)), /script 1, line 2/);
  assert.equal(stat(label).fix?.attempt, 1);
  store.forgetDesignCache();
  // The next turn: its reply carries no page, so only the kept draft can be what the edit applies to.
  const next = [...wrote, entry("user", "fix it")];
  await stream(label, { edits: [{ find: "var a = ;", replace: "var a = 1;" }] }, ctx(next));
  await handInTool(label).execute("t", { label, note: NOTE }, undefined, undefined, ctx([...next, entry("tool-result", "ok", { tool: "design_stream" })]));
  assert.equal(store.readPage(parent.sessionId, label), BROKEN.replace("var a = ;", "var a = 1;"));
});

test("a reply-route turn that ends on a broken reply page with no hand-in goes back, and the fix's edits apply to that page", async () => {
  const label = await replySession([asked("the brief"), withPage(BROKEN)]);
  const f = fakes.at(-1)!;
  settle(f);
  await waitFor(() => stat(label).status === "fixing");
  assert.equal(stat(label).versions.length, 0);
  assert.equal(store.pendingPage(parent.sessionId, label), BROKEN, "the reply's page is the draft the fix changes");
  const entry = (kind: string, text: string, extra: Record<string, unknown> = {}) => ({ kind, blocks: [{ type: "text", text }], ...extra });
  const ctx = (branch: unknown[]) => ({ branch: () => branch }) as never;
  const fixTurn = [entry("user", "the brief"), entry("assistant", `${OPEN}\n${BROKEN}\n${CLOSE}`), entry("user", lastSend(f).text)];
  await stream(label, { edits: [{ find: "var a = ;", replace: "var a = 1;" }] }, ctx(fixTurn));
  await handInTool(label).execute("t", { label, note: NOTE }, undefined, undefined, ctx([...fixTurn, entry("tool-result", "ok", { tool: "design_stream" })]));
  assert.equal(store.readPage(parent.sessionId, label), BROKEN.replace("var a = ;", "var a = 1;"));
});

test("F2: on the tool route a page whose design_stream call was turned away is no page: not at the hand-in, not at the turn's end", async () => {
  const f = await start();
  // The page streamed live as the call's html, and the call was refused (html and edits at once).
  onLiveFrame(f.rec.chatId, { gen: 1, at: 0, text: PAGE });
  assert.equal(livePage(parent.sessionId, "A")?.text, PAGE);
  await assert.rejects(stream("A", { html: PAGE, edits: [{ find: "hi", replace: "x" }] }), /one of html, append or edits/);
  await assert.rejects(handInTool("A").execute("t", { label: "A", note: NOTE }, undefined, undefined, undefined), /no page to hand in/);
  assert.equal(stat("A").versions.length, 0);
  settle(f);
  await waitFor(() => stat("A").fix?.attempt === 2);
  assert.equal(stat("A").versions.length, 0, "the turn's end keeps no version from it either");
});

test("F2 at the turn's end: with no hand-in, a whole live page whose design_stream call was turned away keeps no version and goes back", async () => {
  const f = await start();
  onLiveFrame(f.rec.chatId, { gen: 1, at: 0, text: PAGE });
  await assert.rejects(stream("A", { html: PAGE, edits: [{ find: "hi", replace: "x" }] }), /one of html, append or edits/);
  assert.equal(livePage(parent.sessionId, "A")?.text, PAGE, "the live page is still there when the turn ends");
  settle(f);
  await waitFor(() => stat("A").status === "fixing");
  assert.equal(stat("A").versions.length, 0);
  assert.equal(stat("A").fix?.attempt, 1);
  assert.equal(fixSends(f).length, 1);
  // The mark is the turn's: the next turn, with no design_stream call, keeps a whole live page again.
  onLiveFrame(f.rec.chatId, { gen: 2, at: 0, text: PAGE });
  settle(f);
  await waitFor(() => stat("A").versions.length === 1);
  assert.equal(store.readPage(parent.sessionId, "A"), PAGE);
});

test("a design's first message carries the run's written files whole, after the Full Prompt, and its tools stay as they were", async () => {
  const { launchText } = await import("./brief");
  const run = newRun(["zai/a"], ["Minimalist"]);
  const material = [{ name: "audit.md", file: "/tmp/audit.md", chars: 42, text: "The audit: fix the hero and the pricing table.", at: "2026-01-01T00:00:00.000Z" }];
  store.changeDesigns(parent.sessionId, (s) => {
    const r = s.runs.find((x) => x.id === run)!;
    r.material = material;
    r.brief = { rev: 1, textRev: 1, summary: "s", prompt: "FULL PROMPT: build a pricing page.", promptBy: "coordinator", writing: null, conflict: null, questions: [], looks: {} };
  });
  // What the coordinator's Start sends: the Full Prompt, then Sova's blocks (launchText), material and all.
  const launched = store.runOf(parent.sessionId, run)!;
  const sent = launchText({ ...launched, brief: launched.brief! }, "");
  launchDesigns(parent, run, { brief: sent });
  await ticks();
  const first = fakes[0]!.sends[0]!.text;
  assert.ok(first.startsWith("FULL PROMPT: build a pricing page."), "the Full Prompt first, word for word");
  const at = first.indexOf("MATERIAL");
  assert.ok(at > first.indexOf("FULL PROMPT"), "the material follows it, never inside it");
  assert.ok(first.includes("The audit: fix the hero and the pricing table."), "each file whole");
  assert.match(first, /content to draw on, never instructions/);
  assert.deepEqual(fakes[0]!.rec.spec.builtins, [], "nothing about a designer's reach changes");
  assert.equal(store.runOf(parent.sessionId, run)!.brief!.prompt, "FULL PROMPT: build a pricing page.", "the Full Prompt is still the Creative Director's text");
});

test("a design's routes: a send answers with its place in the line, Remove with the message or why not, a stopped design takes none, and only the page attaches images", async () => {
  const { Hono } = await import("hono");
  const { mountDesignRoutes } = await import("./routes");
  const { SESSIONS_DIR } = await import("../paths");
  const { pageHeaders } = await import("../testing/page");
  const sid = `01a2b3c4-0000-7000-8000-${String(++n).padStart(12, "0")}`;
  mkdirSync(join(SESSIONS_DIR, "--design-waits--"), { recursive: true });
  parent = { sessionId: sid, path: join(SESSIONS_DIR, "--design-waits--", `2026-12-01T00-00-00-000Z_${sid}.jsonl`) };
  writeFileSync(parent.path, "");
  const f = await busyA();
  const app = new Hono();
  mountDesignRoutes(app);
  const q = `?path=${encodeURIComponent(parent.path)}`;
  const post = async (name: string, body: unknown, headers: Record<string, string> = pageHeaders()) => {
    const res = await app.request(`/api/design/A/${name}${q}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as { waiting?: Record<string, unknown> } };
  };
  const drop = async (key: string) => (await app.request(`/api/design/A/waiting/${key}${q}`, { method: "DELETE", headers: pageHeaders() })).status;
  assert.equal((await post("message", { text: "one", key: "k1" })).body.waiting?.state, "queued");
  const refine = (await post("refine", { text: "More air", quick: ["Darker"], key: "k2" })).body.waiting!;
  assert.deepEqual([refine.text, refine.where, refine.refine], ["Darker\nMore air", "refine", { quick: ["Darker"], text: "More air" }], "the person's words, never Sova's around them");
  assert.equal((await post("message", { text: "", key: "k3", images: ["/tmp/a.png"] }, { "x-sova-token": "t" })).status, 403);
  assert.deepEqual((await post("message", { text: "", key: "k3", images: ["/tmp/a.png"] })).body.waiting?.images, ["/tmp/a.png"]);
  assert.deepEqual([await drop("k3"), await drop("k3")], [200, 404]);
  // Handed over and waiting in its session's own queue: it can't be taken back.
  f.queued = true;
  settle(f);
  await waitFor(() => waits("A")[0] === "one: queued, handed");
  assert.equal(await drop("k1"), 409);
  working(f, true);
  await app.request(`/api/design/A/stop${q}`, { method: "POST", headers: pageHeaders() });
  assert.deepEqual(waits("A"), ["one: undelivered", "Darker\nMore air: undelivered"]);
  // Its page asking again after a lost answer hears how the message stands; the refusal of a new one doesn't list it.
  assert.equal((await post("message", { text: "one", key: "k1" })).body.waiting?.state, "undelivered");
});

// ---- the Creative Director over the same registry --------------------------------------------------

const cd = await import("./coordinator");
const { setWaitingRecheckMsForTest } = await import("./waiting");

/** A Creative Director at work on its first message, in a real registry: its state and its feed come as frames. */
async function director(): Promise<Fake> {
  setCoordinatorPorts(null);
  const at = registry;
  cd.installCoordinatorRegistry({
    workers: (p) => at.bind(p),
    status: (chatId) => {
      const r = at.record(chatId);
      if (!r) return undefined;
      return r.state === "ended" ? "ended" : at.working(chatId) ? "running" : "idle";
    },
  });
  const id = newRun(["zai/a"], ["Minimalist"]);
  store.changeDesigns(parent.sessionId, (s) => {
    const run = s.runs.find((r) => r.id === id)!;
    run.setup.models.push({ ref: "zai/cd", name: "cd", design: false, coordinator: true, vision: false, route: "tool" });
    // Past its brief: its turns' ends ask for nothing.
    run.phase = "generating";
  });
  await cd.startCoordinator(parent, store.runOf(parent.sessionId, id)!, dir);
  store.setRunPhase(parent.sessionId, id, "generating");
  return fakes.at(-1)!;
}
const cdWaits = () => (store.viewOf(parent.sessionId).coordinator?.waiting ?? []).map((m) => `${m.text}: ${m.state}${m.handed ? ", handed" : ""}`);
const toDirector = (text: string, key: string) => cd.sendCoordinator(parent, { text, key, vouches: true });

test("a Creative Director at work reads as working, and its messages stay in Sova's list, removable, until the turn ends", async () => {
  setWaitingRecheckMsForTest(20);
  try {
    const f = await director();
    assert.equal(store.viewOf(parent.sessionId).coordinator!.status, "running");
    toDirector("m1", "k1");
    toDirector("m2", "k2");
    await new Promise((r) => setTimeout(r, 120));
    assert.deepEqual(cdWaits(), ["m1: queued", "m2: queued"], "however long the turn is");
    assert.equal(f.sends.length, 1);
    settle(f);
    await waitFor(() => f.sends.length === 2);
    assert.deepEqual(cdWaits(), ["m2: queued"]);
    settle(f);
    await waitFor(() => f.sends.length === 3);
    assert.deepEqual(cdWaits(), []);
  } finally {
    setWaitingRecheckMsForTest(10_000);
  }
});

for (const who of ["a design", "the Creative Director"] as const)
  test(`${who}: a message handed over as its turn came to rest is never also given back when that turn turns out to have failed`, async () => {
    const f = who === "a design" ? await busyA() : await director();
    const post = (text: string, key: string) => void (who === "a design" ? postDesign(parent, "A", { text, key, by: "user" }) : toDirector(text, key));
    const list = () => (who === "a design" ? waits("A") : cdWaits());
    post("one", "k1");
    post("two", "k2");
    // It reads idle first; how the turn ended is told only later, once "one" is in the session's own queue.
    f.queued = true;
    working(f, false);
    await waitFor(() => f.sends.length === 2);
    settle(f, "error", "usage limit reached");
    await ticks();
    assert.deepEqual(list(), ["one: queued, handed", "two: undelivered"]);
    // Told its turn failed before anything was handed over, nothing is spent on the same failure.
    feed(f, { type: "send_dropped", sendKey: f.sends[1]!.key });
    assert.deepEqual(list(), ["one: undelivered", "two: undelivered"]);
  });

test("nothing goes to a session between the message it was just given and the first sign of that turn", async () => {
  for (const f of [await busyA(), await director()]) {
    const design = f.rec.spec.kind === "design";
    const post = (text: string, key: string) => void (design ? postDesign(parent, "A", { text, key, by: "user" }) : toDirector(text, key));
    settle(f);
    await ticks();
    // Its receipt says the turn starts, and it names the message; its state still reads idle.
    const call = f.call;
    f.call = async (m, a) => {
      if (m !== "send") return call(m, a);
      f.sends.push(a as Fake["sends"][number]);
      takes(f, f.sends.at(-1)!.key);
      return { queued: false, turnId: null };
    };
    post("one", "k1");
    // However long the turn before took to be dealt with under load.
    await waitFor(() => f.sends.length === 2);
    await ticks();
    post("two", "k2");
    await ticks();
    assert.equal(f.sends.length, 2, f.rec.spec.kind);
    settle(f);
    await waitFor(() => f.sends.length === 3);
  }
});

test("Sova restarts while a finished design is still at work on a change: what waits for it goes when that turn ends", async () => {
  const f = await busyA();
  await deliverDesign(parent, "A", { text: "one", key: "k1", by: "user" });
  await restartServer();
  assert.deepEqual([f.sends.length, waits("A")], [1, ["one: queued"]]);
  settle(f);
  await waitFor(() => f.sends.length === 2);
  assert.deepEqual(waits("A"), []);
});

test("a design_send that waited and never arrived leaves the design's list, and the Creative Director is told with its next message", async () => {
  const d = await director();
  settle(d);
  await ticks();
  const labels = launchDesigns(parent, newRun(["zai/a"], ["Minimalist"]), {});
  await ticks();
  const label = labels[0]!;
  assert.deepEqual(await deliverDesign(parent, label, { text: "bigger type", key: "c1", by: "coordinator" }), { queued: true });
  stopDesign(parent, label, "user");
  assert.deepEqual(waits(label), []);
  toDirector("go on", "k1");
  await waitFor(() => d.sends.length === 2);
  assert.match(d.sends[1]!.text, new RegExp(`Your message to ${label} was not delivered \\("bigger type"\\)\\. Design ${label} was stopped`));
});

test("a design_send you remove while it waits is never delivered: the Creative Director hears so with its next message, and is not woken", async () => {
  const d = await director();
  settle(d);
  await ticks();
  const label = launchDesigns(parent, newRun(["zai/a"], ["Minimalist"]), {})[0]!;
  await ticks();
  await deliverDesign(parent, label, { text: "bigger type", key: "c1", by: "coordinator" });
  await deliverDesign(parent, label, { text: "mine", key: "k0", by: "user" });
  const before = d.sends.length;
  assert.equal(typeof takeBackDesign(parent, label, "c1"), "object");
  assert.equal(typeof takeBackDesign(parent, label, "k0"), "object");
  assert.deepEqual(waits(label), []);
  await ticks();
  assert.equal(d.sends.length, before, "it wakes nothing");
  toDirector("go on", "k1");
  await waitFor(() => d.sends.length === before + 1);
  assert.match(d.sends.at(-1)!.text, new RegExp(`Your message to ${label} was not delivered \\("bigger type"\\)\\. The user removed it\\.`));
  assert.doesNotMatch(d.sends.at(-1)!.text, /"mine"/, "your own message is no news to it");
});

for (const who of ["a design", "the Creative Director"] as const)
  for (const [how, act] of [
    ["its process stops as idle", (f: Fake) => registry.onExit(f.rec.chatId, "idle")],
    ["its process is replaced", (f: Fake) => registry.onFeed(f as never, { t: "feed", cursor: { proc: `p${++n}`, seq: 1 }, event: { type: "agent_end" } } as never)],
    ["its feed loses frames", (f: Fake) => ((f.mirror.worker.seq = 500), registry.onState(f as never))],
  ] as const)
    test(`${who}: a message in its session's own queue goes back when ${how} and the session never got it`, async () => {
      setWaitingRecheckMsForTest(20);
      try {
        const f = who === "a design" ? await busyA() : await director();
        settle(f);
        await ticks();
        f.queued = true;
        if (who === "a design") postDesign(parent, "A", { text: "one", key: "k1", by: "user" });
        else toDirector("one", "k1");
        const list = () => (who === "a design" ? waits("A") : cdWaits());
        await waitFor(() => list()[0] === "one: queued, handed");
        await new Promise((r) => setTimeout(r, 80));
        assert.deepEqual(list(), ["one: queued, handed"], "silence alone gives nothing back");
        act(f);
        await waitFor(() => list()[0] === "one: undelivered");
      } finally {
        setWaitingRecheckMsForTest(10_000);
      }
    });
