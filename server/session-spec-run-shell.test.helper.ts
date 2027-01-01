// A piece of work whose chat writes as a real one often does: the list, the promises, the division and the reports
// all by shell commands, so not one change is on the chat's record. What the tab says of it must come from the draft, and what
// a reopened chat says from what its work's record kept of it (§app.subagents-pane/spec-tab-work, -kept).
import assert from "node:assert/strict";
import { chmodSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readBranch } from "./harness/pi/reader";
import { PROFILE } from "./harness/state-kinds";
import { stateView } from "./harness/state-view";
import { THREAD_PROFILE } from "./merge-queue/thread";
import type { Landed } from "./session-spec-run-acts.test.helper";
import { bash, call, DRAFT_TOOL, git, LiveChat, nothingPrivate, pid, says, SECRET_PATH, Tab, type Target, text, until } from "./session-spec-run.test.helper";
import { full, Reviewed, reviewed, rv } from "./session-spec-review-work.test.helper";

const NEW_TIDE = "A trip's page shows the tide at its start and at its end.", TITLE = "The tide is shown twice";
/** Each promise the draft changes, as the draft itself has it. */
const ROWS: Record<string, { chip: string; title: string }> = {
  tide: { chip: "Changed", title: TITLE }, wind: { chip: "Changed", title: "Wind stops a trip" }, moor: { chip: "Changed", title: "Moorings are counted" },
  gull: { chip: "Removed", title: "Gulls are counted" }, tender: { chip: "New", title: "A tender brings you ashore" },
};
const N = Object.keys(ROWS).length;
/** In the first wording, then gone from the draft without ever being official: shown, never counted as changed. */
const GONE = { skiff: { chip: "Reverted", title: "A skiff can be rented" } };
const rowsOf = async (tab: Tab) => Object.fromEntries(await tab.root.locator("article[data-promise][data-state]:not(.spec-read)").evaluateAll((els) => els.map((el) => [el.getAttribute("data-promise")!.split("/").at(-1)!,
  { chip: el.querySelector(".spec-id .chip")?.textContent ?? "", title: el.querySelector(".spec-toggle")?.textContent ?? "" }]))) as typeof ROWS;
const states = async (tab: Tab) => [...new Set(await tab.root.locator("article[data-promise] .spec-state").allInnerTexts())].map((s) => s.trim()).filter(Boolean);
/** What one row says once it is opened, in one of its views. */
async function wording(tab: Tab, name: string, view?: string) {
  const row = tab.row(name), toggle = row.locator(".spec-toggle");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await until(`${name} is read`, async () => !!(await row.locator(".spec-history").count()));
  if (view) await row.getByRole("button", { name: view, exact: true }).click();
  const words = row.locator(".spec-words").first(), side = async (tag: string) => (await words.locator(tag).allInnerTexts()).join(" ");
  return { all: ((await words.allInnerTexts())[0] ?? "").replace(/\s+/g, " ").trim(), gone: await side("del"), come: await side("ins"), row: await text(row) };
}

export async function byShell(t: Target): Promise<Landed> {
  const chat = await LiveChat.start(t, t.project, ["spec", "align"]), work = new Reviewed(chat, "by-shell", Object.keys(ROWS), ["the tide at both ends", "the wind stops a trip", "no gulls"]);
  await work.start();
  const tab = await Tab.open(t, chat.path);
  await chat.say("Write down what we agreed.", [work.shellWrites({ "agreed.md": work.list() }), says("The list is written.")]);
  await tab.sentenceIs("What you agreed is written: 3 lines. No promise is written yet.");

  // ---- the promises: one recorded once and then changed again, the rest never seen by an edit tool
  await chat.say("Write the promises.", [
    work.edit("Wind over 20 knots stops a trip.", "Wind over 25 knots stops a trip."),
    work.shellEdits({
      tide: { title: TITLE, body: NEW_TIDE }, wind: { title: "Wind stops a trip", body: "Wind over 30 knots stops a trip, and the renter is told." },
      // As many bytes as before: a size alone tells nothing.
      moor: { title: "Moorings are counted", body: "A dock has 4 moorings." },
      gull: null, tender: { title: ROWS.tender!.title, body: "A tender brings you ashore where there is no dock." },
      skiff: { title: GONE.skiff.title, body: "A skiff can be rented by the hour." },
    }),
    work.draftTool("first-wording"),
    work.shellEdits({ tide: { title: TITLE, body: `${NEW_TIDE.slice(0, -1)}, in meters.` }, skiff: null }), says("The promises are written."),
  ]);
  await tab.sentenceIs(`${N} promises written.`);
  assert.deepEqual(await rowsOf(tab), { ...ROWS, ...GONE }, "each promise the draft changes, with the draft's own title, new, changed or removed");
  assert.deepEqual(await states(tab), ["Needs checking"]);
  assert.match(await text(tab.row("skiff")), /Removed since first written/, "a promise that was agreed and went is seen");
  assert.doesNotMatch(await text(tab.row("skiff")), /Needs checking/);
  assert.match((await tab.steps()).promises!, /^done: 5 promises · first wording saved$/);
  assert.match(await text(tab.row("tide")), /Reworded since first written/);
  assert.doesNotMatch(await text(tab.row("tide")), /\bBy /, "nobody is named as having made it");

  // ---- the wording: the draft's own, whatever was recorded last
  let w = await wording(tab, "wind", "As It Is Now");
  assert.equal(w.all, "Wind over 30 knots stops a trip, and the renter is told.");
  w = await wording(tab, "wind", "Since the Draft Began");
  assert.deepEqual([/20/.test(w.gone), /30/.test(w.come), /25/.test(w.gone + w.come)], [true, true, false], `from the draft's start to now: ${w.all}`);
  w = await wording(tab, "tide", "Since First Written");
  assert.match(w.come, /in meters/);
  w = await wording(tab, "moor", "Since the Draft Began");
  assert.deepEqual([w.gone.trim(), w.come.trim()], ["3", "4"]);
  w = await wording(tab, "tender");
  assert.match(w.row, /New promise\. No earlier wording\./);
  assert.equal(w.all, "A tender brings you ashore where there is no dock.", "a new promise reads as itself");
  assert.match((await wording(tab, "gull")).row, /Promise removed\./);
  await tab.shot("13-by-shell");
  t.log?.("promises written only by shell: all of them, with the draft's own words");

  // ---- reports, division and check, by shell too
  const report = (name: string, met: Record<string, string>) => `# Report: ${name}\n\n${Object.entries(met).map(([n, m]) => `## ${pid(n)}\n\n- **Part**: all of it.\n- **Built**: src/${n}.ts\n- **Met**: ${m}\n- **Not checked**: a phone.\n`).join("\n")}`;
  await chat.say("Build it.", [
    work.code(["tide", "wind", "moor"], "Built"), bash(`cd ${JSON.stringify(work.tree)} && echo 'export const v = 1;' > src/tender.ts && git add src && git -c user.name=Fixture -c user.email=fixture@example.invalid commit -q -m Tender`),
    work.shellWrites({
      "reports/division.md": `# Division\n\n${Object.keys(ROWS).map((n) => `- ${pid(n)} — ${n === "gull" ? "gull-clear" : "Trips builder"}`).join("\n")}\n`,
      "reports/Trips-builder.md": report("Trips builder", { tide: "Yes. Looked at in a browser, at 390 wide.", wind: "yes, on phones", tender: "yes" }),
      "reports/Counts-builder.md": report("Counts builder", { moor: "Yes." }),
      // As a real worker wrote one: no section of its own for the promise it names, and a yes that is about something else.
      "reports/gull-clear.md": `# Report: gull-clear (${pid("gull")})\n\n## What changed\n\nThe count is gone, see ${SECRET_PATH}. ${pid("moor")} is not mine.\n\n## What I ran\n\n- **Met**: yes\n- \`make 2>/dev/null\`\n`,
    }), says("Built."),
  ]);
  const tide = tab.row("tide");
  await until("the reports are on the rows", async () => /Trips builder/.test(await text(tide)));
  await tab.sentenceIs(`${N} promises written.`);
  for (const n of ["tide", "wind", "moor", "gull"]) assert.match(await text(tab.row(n)), /No result recorded/, `${n}: a report's own words are never a result`);
  await chat.say("Say what is met.", [rv({ op: "result", results: [{ id: full("tide"), result: "met" }, { id: full("wind"), result: "met", part: "on phones" }, { id: full("moor"), result: "met" }, { id: full("tender"), result: "met" }] }), says("Four have a result.")]);
  await tab.sentenceIs(`${N} promises, 4 with a result.`);
  assert.equal((await tab.steps()).built, `todo: 3 of ${N} promises recorded as met`, "a part is no whole");
  assert.match(await text(tab.row("wind")), /Part met/);
  // The report without a section for its promise: on its row by name, never met, and whole in the opened row.
  const gull = tab.row("gull");
  assert.match(await text(gull), /gull-clear.*No result recorded/);
  assert.doesNotMatch(await text(tab.row("moor")), /gull-clear/, "a promise it names further down isn't its own");
  if ((await gull.locator(".spec-toggle").getAttribute("aria-expanded")) !== "true") await gull.locator(".spec-toggle").click();
  await until("its report is read whole", async () => /The count is gone, see \[private\]\..*make 2>\/dev\/null/s.test(await gull.innerText()));
  await gull.locator(".spec-toggle").click();
  assert.match(await text(await tab.unfold("team")), /gull-clear 1 promise · No result recorded/);
  const rita = await work.worker("Rita", { review: true });
  await work.rest(rita, [...Object.keys(ROWS), "A1", "A2", "A3", "journey"]);
  await rita.ends();
  await tab.sentenceIs("Reviewed: everything matches what you agreed.");
  assert.deepEqual(await states(tab), ["Matches"]);
  await chat.say("Finish it.", [rv({ op: "write_open" }), ...work.notes(["tide", "wind", "moor", "tender", "gull"]), work.done(), says("Marked done.")]);
  await until("it is marked", async () => (await tab.dots()).includes("marked done"));

  // ---- landed by the queue, then cleaned up
  await work.land(tab.page, "and the renter is told");
  await tab.sentenceIs("Landed. The promises are official.", 40_000);
  assert.deepEqual([await rowsOf(tab), await states(tab)], [{ ...ROWS, ...GONE }, ["Landed"]], "each of them landed, recorded or not");
  await nothingPrivate(chat);
  await tab.shot("14-by-shell-landed");
  const dots = await tab.dots();
  work.remove();
  await tab.sentenceIs("Landed. The promises are official. What you agreed is kept with this chat.", 60_000);
  assert.deepEqual(await tab.dots(), dots, "each dot as before the clean-up");
  await tab.close();
  t.log?.("and landed: every one, its worktree there and gone");
  return { path: chat.path, tree: work.tree, branch: work.branch, commit: git(t.project, "rev-parse", "--short=7", "master"), dots };
}

/** The first landing starts a chat of the queue's own (the merge thread). A server stopped in the middle of that start leaves
 * its process with no chat open, and the next server waits 65 s for it before any worker starts, in every chat: Sova's own
 * fault, there on master too, and not what this file is about. So the restart here comes once that chat has answered. */
export async function queueChatIsOpen(t: Target, was: Landed) {
  const homes = dirname(dirname(dirname(was.path)));
  await until("the queue's own chat has answered", async () => {
    for (const id of readdirSync(homes)) {
      const dir = join(homes, id, "sessions");
      for (const file of existsSync(dir) ? readdirSync(dir) : []) {
        const branch = await readBranch(join(dir, file));
        if (stateView(branch).latest(PROFILE)?.data.profile?.id === THREAD_PROFILE && branch.some((h) => h.kind === "assistant")) return true;
      }
    }
    return false;
  }, 60_000);
}

/** Opened again after the server was started anew. */
export async function byShellReopened(t: Target, was: Landed) {
  const chat = new LiveChat(t, was.path), before = readFileSync(was.path, "utf8"), tab = await Tab.open(t, was.path);
  await tab.sentenceIs("Landed. The promises are official. What you agreed is kept with this chat.");
  assert.deepEqual([await rowsOf(tab), await states(tab)], [ROWS, ["Landed"]], "the same promises, each landed");
  assert.deepEqual(await tab.dots(), was.dots, "each dot as before the clean-up, restarted and opened again");
  // Its wording went with the draft; what was recorded of one is not what landed.
  assert.match((await wording(tab, "tide")).row, /Wording unavailable\./);
  const wind = await wording(tab, "wind");
  assert.doesNotMatch(wind.all, /25 knots/, "never an older text as the promise's own");
  await nothingPrivate(chat);
  await tab.shot("15-by-shell-reopened");
  await tab.close();
  assert.equal(readFileSync(was.path, "utf8"), before, "reopening and reading wrote nothing");
  t.log?.("and opened again after a restart: the same rows");
}

// ---------------------------------------------------------------- the size of real work

/** A § id has no digits. */
const fleet = (n: number) => `rule-${String.fromCharCode(97 + Math.floor((n - 1) / 26), 97 + ((n - 1) % 26))}`;
const RULES = 45, CHANGED = 38;
/** A promise as long as Sova's own longest: many paragraphs and a table, about 12 KB. */
const LONG = (o: { fee: string; rule: string }) => [
  ...Array.from({ length: 18 }, (_, i) => `Rule ${i + 1}. ${"The harbor keeps the boat, its papers and its keys together, and says who has them. ".repeat(4).trim()}`),
  o.rule, `| Season | Fee | Paid by |\n|---|---|---|\n| Spring | 10 | the renter |\n| Summer | ${o.fee} | the renter, before the trip starts |\n| Winter | none | nobody |`,
  ...Array.from({ length: 16 }, (_, i) => `Note ${i + 1}. ${"A boat that comes back late is looked over the same day, and the next renter is told. ".repeat(3).trim()}`),
].join("\n\n");
const TITLES = (n: number) => (n === 1 ? "What a season costs" : `Rule ${n} of the fleet`);

/** Work as large as it really gets: a writer of its own changes 40 promises by shell, 12 workers report, one promise is as
 * long as our longest, the chat is compacted and rewound. With End review off, where the chat's own review speaks and the mark
 * waits for none: a review team for as many is session-spec-review-large's. */
export async function largeWork(t: Target) {
  const review = (on: boolean) => call(t, "PUT", "/api/settings/end-review", { on });
  await review(false);
  try { await largeUnreviewed(t); } finally { await review(true); }
}
async function largeUnreviewed(t: Target) {
  const base = join(t.project, ".sova/spec/claims/app/fleet"), ids = Array.from({ length: RULES }, (_, i) => i + 1);
  writeFileSync(`${base}.md`, `# §app/fleet — The fleet\n\n${ids.map((n) => `## §app.fleet/${fleet(n)} — ${TITLES(n)}\n\n${n === 1 ? LONG({ fee: "20", rule: "A boat is paid for on the day." }) : `Boat ${n} leaves at 9.`}\n`).join("\n")}`);
  writeFileSync(`${base}.json`, `${JSON.stringify({ "§app/fleet": { kind: "surface" }, ...Object.fromEntries(ids.map((n) => [`§app.fleet/${fleet(n)}`, { kind: "behavior", authority: "accepted", evidence: "verified", code: ["src/deck.ts"], requires: [] }])) }, null, 2)}\n`);
  git(t.project, "add", "-A");
  git(t.project, "commit", "-q", "-m", "The fleet");

  const chat = await LiveChat.start(t, t.project, ["spec", "align"]), work = new Reviewed(chat, "fleet", [], ["the fleet leaves at 10", "a boat can be swapped", "a season costs 25"]);
  await work.start();
  await chat.say("Write down what we agreed.", [work.shellWrites({ "agreed.md": work.list() }), says("The list is written.")]);
  // A writer of its own, as the chat's spec writer is: the chat itself never touches a promise.
  const changes = Object.fromEntries([...Array.from({ length: CHANGED }, (_, i) => i + 1).map((n) => [fleet(n), { title: TITLES(n), body: n === 1 ? LONG({ fee: "25", rule: "A boat is paid for a week ahead." }) : `Boat ${n} leaves at 10.` }]),
    [fleet(CHANGED + 1), null], ["fnew", { title: "A boat can be swapped", body: "The renter can swap a boat on the day." }]]) as Record<string, { title: string; body: string } | null>;
  await t.model.script("writer", [work.shellEdits(changes, "fleet"), work.draftTool("first-wording"), says("All of them are written.")]);
  await chat.say("Have it written.", [{ call: "agent_ops", args: { op: "spawn", agents: [{ name: "Spec writer", prompt: "Write the promises. [[run writer]]", cwd: work.tree }] } }, says("A writer is at it.")]);
  await until("the writer is done", () => /All of them are written/.test(chat.text()), 60_000).catch(async (e: Error) => {
    throw new Error(`${e.message}\nlast: ${JSON.stringify(chat.lines().slice(-6)).slice(0, 5000)}\nmodel: ${JSON.stringify(await t.model.state("[[run writer]]"))}`);
  });
  const tab = await Tab.open(t, chat.path), row = (n: string) => tab.root.locator(`article[data-promise="§app.fleet/${n}"]`).first();
  await tab.sentenceIs("40 promises written.");
  const filters = async () => (await tab.root.locator(".spec-filter").allInnerTexts()).map((f) => f.replace(/\s+/g, " ").trim());
  assert.deepEqual(await filters(), ["All 40", "New 1", "Changed 38", "Removed 1"]);
  assert.equal(await tab.root.locator("article[data-promise]").count(), 25);
  await tab.root.getByRole("button", { name: "Show 15 More" }).click();
  assert.equal(await tab.root.locator("article[data-promise]").count(), 40);
  assert.doesNotMatch(await text(row(fleet(2))), /\bBy /, "its writer isn't on record");

  // ---- 12 reports on the long one
  const who = "ABCDEFGHIJKL".split("").map((l) => `Builder ${l}`);
  await chat.say("Build it.", [work.code(["deck", "fnew"], "The fleet"), work.shellWrites(Object.fromEntries(who.map((name, i) => [`reports/${name.replace(" ", "-")}.md`,
    `# Report: ${name}\n\n## §app.fleet/${fleet(1)}\n\n**Part**: ${name}'s share.\n**Built**: src/deck.ts\n**Met**: Yes. Looked at on the page.\n\n${[2, 3, 4].map((k) => `## §app.fleet/${fleet(1 + i * 3 + k - 1)}\n\n**Met**: yes\n`).join("\n")}`]))), rv({ op: "result", results: Array.from({ length: 36 }, (_, i) => ({ id: `§app.fleet/${fleet(i + 2)}`, result: "met" as const })) }), says("Built by 12.")]);
  await tab.sentenceIs("40 promises, 36 with a result.");
  const long = row(fleet(1));
  assert.match(await text(long.locator('[data-fact="who"]')), /^Builder-A, Builder-B and 10 more$/, "nobody here was given them, so each goes by its file's name");
  assert.match(await text(long), /No result recorded/);
  await long.locator(".spec-toggle").click();
  await until("each of the 12 is read", async () => (await long.locator("[data-row-report]").count()) === 12 && !(await long.locator('[aria-busy="true"]').count()));

  // ---- the long one: its changes are found, its table is one, and all of it can be read
  const words = long.locator(".spec-words").first(), view = async (name: string) => { await long.getByRole("button", { name, exact: true }).click(); };
  await view("Since the Draft Began");
  assert.doesNotMatch(await words.innerText(), /\|\s*---|^\s*\|/m, "no raw pipes");
  const marks = [(await words.locator("del").allInnerTexts()).join(" "), (await words.locator("ins").allInnerTexts()).join(" ")];
  assert.ok(/20/.test(marks[0]!) && /25/.test(marks[1]!) && /week ahead/.test(marks[1]!), `the fee and the rule are marked: ${marks}`);
  const folds = words.getByRole("button", { name: /^\d+ unchanged paragraphs$/ });
  assert.deepEqual(await folds.allInnerTexts().then((all) => all.map((f) => f.trim())), ["18 unchanged paragraphs", "16 unchanged paragraphs"]);
  await folds.first().click();
  assert.match(await words.innerText(), /Rule 18\./);
  for (const width of [1440, 390]) {
    await tab.page.setViewportSize({ width, height: 900 });
    assert.ok(await tab.page.locator(".spec-scroll").evaluate((el) => el.scrollWidth <= el.clientWidth), `nothing scrolls sideways at ${width}`);
    await words.scrollIntoViewIfNeeded();
    await tab.shot(`16-long-promise-${width}`);
  }
  await tab.page.setViewportSize({ width: 1440, height: 1000 });
  await view("As It Is Now");
  assert.equal(await words.getByRole("button").count(), 0, "as it is now is whole");
  assert.match(await words.innerText(), /Rule 9\.[\s\S]*Summer[\s\S]*25[\s\S]*Note 16\./);

  // ---- reviewed, though never recorded as changed; then changed once more
  const k = 2, first = `§app.fleet/${fleet(k)}`;
  await chat.say("Compare one.", [rv({ op: "begin", id: first, draft: work.draft }), reviewed(first)[1]!, says("It fits.")]);
  await until("it reads Matches", async () => /Matches/.test(await text(row(fleet(k)).locator(".spec-state"))));
  await chat.say("Ten past, rather.", [work.shellEdits({ [fleet(k)]: { title: TITLES(k), body: `Boat ${k} leaves at 10:10.` } }, "fleet"), says("Ten past.")]);
  await until("its words changed since", async () => (await text(row(fleet(k)).locator(".spec-state"))) === "Words changed since its check");

  // ---- compacted, then a turn taken back: the draft still says what there is
  const act = (body: object) => call(t, "POST", `/api/chat/action?path=${encodeURIComponent(chat.path)}&wait=20000`, body);
  await chat.say(`Read this again. ${"The harbor is long and the boats are many. ".repeat(2500)}`, [says("Read it.")]);
  await act({ type: "compact" });
  await until("it is compacted", () => /"type":"compaction"/.test(chat.text()), 60_000);
  const last = await chat.say("One thing more.", [work.shellEdits({ [fleet(40)]: { title: TITLES(40), body: "Boat 40 stays in." } }, "fleet"), says("Forty stays in.")]);
  await tab.sentenceIs("41 promises, 36 with a result.");
  await act({ type: "rewind", entryId: last });
  await until("the turn is off the branch", async () => !(await tab.page.locator(".entry").allInnerTexts()).join(" ").includes("Forty stays in."));
  await tab.sentenceIs("41 promises, 36 with a result.");
  assert.equal(await text(row(fleet(k)).locator(".spec-state")), "Words changed since its check", "what was reviewed stays on record");
  assert.equal(await tab.section("agreed").count(), 1);
  assert.ok((await nothingPrivate(chat)) > 40);
  await tab.close();

  // ---- landed and cleaned up: 41 rows, still
  await chat.say("Finish it.", [bash(`cd ${JSON.stringify(work.tree)} && for id in $(node -e 'for (const m of require("node:fs").readFileSync(".sova/spec/drafts/rules/spec/claims/app/fleet.md", "utf8").matchAll(/^## (§\\S+)[^\\n]*\\n\\n([^\\n]*)/gm)) if (!/leaves at 9\\./.test(m[2])) console.log(m[1])') '§app.fleet/${fleet(CHANGED + 1)}'; do node ${JSON.stringify(DRAFT_TOOL)} evidence rules --id "$id" --by "the chat" --verification "Read its code." --note --root . --write > /dev/null || exit 1; done`),
    work.done(), says("Marked done.")]);
  const again = await Tab.open(t, chat.path);
  await work.land(again.page, "Boat 40 stays in.", ".sova/spec/claims/app/fleet.md");
  await again.sentenceIs("Landed. The promises are official.", 40_000);
  const dots = await again.dots();
  work.remove();
  await again.sentenceIs("Landed. The promises are official. What you agreed is kept with this chat.", 60_000);
  assert.deepEqual(await again.dots(), dots, "each dot as before the clean-up");
  assert.equal(await again.meta("promises"), "41");
  await again.close();
  t.log?.("40 promises by a writer of its own, 12 reports, a 12 KB promise, a compaction and a rewind: all there, landed and kept");
}

/** Shell edits over several turns, one turn taken back, then the draft goes: what its record kept of each turn is one whole. */
export async function keptInPieces(t: Target) {
  const chat = await LiveChat.start(t, t.project, ["spec"]), work = new Reviewed(chat, "in-pieces", [], ["a wharf has a map"]);
  await work.start();
  await chat.say("Write down what we agreed.", [work.shellWrites({ "agreed.md": work.list() }), says("The list is written.")]);
  const put = (n: string, title: string, body: string) => work.shellEdits({ [n]: { title, body } });
  await chat.say("One.", [put("helm", "The helm is shown", "Two photos show the helm."), says("One is written.")]);
  await chat.say("Two.", [put("anchor", "The anchor is checked", "Staff check the anchor and its rope before a trip."), work.shellEdits({ hull: null }), says("Two is written.")]);
  await chat.say("Three, a new one.", [put("wharf", "A wharf has a map", "Each wharf has a map of its boats."), says("Three is written.")]);
  const back = await chat.say("Four, and one put back.", [put("oars", "Oars come with a rowboat", "A rowboat comes with 2 oars."), put("helm", "The helm is shown", "A photo shows the helm."), says("Four is written.")]);
  const rows = async () => { const v = await chat.view(); return v.groups.flatMap((g) => g.rows).filter((r) => r.drafts.length).map((r) => [r.id.split("/")[1], r.drafts[0]!.change]).sort(); };
  const now = [["anchor", "rewritten"], ["hull", "removed"], ["oars", "rewritten"], ["wharf", "added"]];
  assert.deepEqual(await rows(), now, "with the draft there");
  // What the record kept stays through a turn taken back, and a turn that moved nothing adds nothing to it.
  const held = () => work.of("snapshot").flatMap((x) => (x.rows ? [x.rows.map((r) => r.id.split("/")[1]).sort().join()] : []));
  await until("the last turn is kept", () => held().at(-1) === now.map(([n]) => n).join());
  const kept = held().length, all = work.record().length;
  assert.ok(kept >= 4, `each turn that changed a promise was kept: ${held().join(" | ")}`);
  await call(t, "POST", `/api/chat/action?path=${encodeURIComponent(chat.path)}&wait=20000`, { type: "rewind", entryId: back });
  await chat.say("Go on.", [bash("true"), says("Going on.")]);
  await chat.say("And on.", [bash("true"), says("Still going.")]);
  assert.equal(work.record().length, all);
  assert.deepEqual(await rows(), now, "after the rewind too");
  const there = await Tab.open(t, chat.path), ticked = await there.ticked();
  await there.close();
  work.remove();
  assert.deepEqual(await rows(), now, "and once the draft is gone, from its record");
  const tab = await Tab.open(t, chat.path);
  await tab.sentenceIs("No landing is on record. What you agreed is kept with this chat.");
  assert.equal(await tab.meta("promises"), "4");
  assert.deepEqual(await tab.ticked(), ticked, "each ticked step as before the clean-up");
  assert.equal(await text(tab.row("wharf").locator(".spec-toggle")), "A wharf has a map");
  assert.match((await wording(tab, "anchor")).row, /Wording unavailable\./);
  await tab.close();
  t.log?.("kept turn by turn, through a rewind: whole once the draft is gone");
}

/** A draft that can't be read counts like one that is gone, promise by promise: old words never stand as the words now. */
export async function unreadable(t: Target) {
  const chat = await LiveChat.start(t, t.project, ["spec"]), work = new Reviewed(chat, "unread", [], ["two photos of the helm"]);
  await work.start();
  await chat.say("Write down what we agreed.", [work.shellWrites({ "agreed.md": work.list() }), says("The list is written.")]);
  await chat.say("Write two.", [work.edit("A photo shows the helm.", "Two photos show the helm."), work.edit("Staff check the ropes before a trip.", "Staff check every rope before a trip."),
    work.shellEdits({ rope: { title: "Ropes are checked", body: "Staff check every rope twice before a trip." } }), says("Two are written.")]);
  const words = async (n: string) => { const v = await chat.view(), r = v.groups.flatMap((g) => g.rows).find((x) => x.id === pid(n)); return r && JSON.stringify(await call(t, "GET", `/api/sessions/spec?path=${encodeURIComponent(chat.path)}&detail=${r.key}`)); };
  assert.match((await words("rope"))!, /every rope twice/);
  // A second claim file, changed by shell too: what becomes of one file says nothing of the other.
  await chat.say("And one elsewhere.", [work.shellWrites({ "spec/claims/app/pier.md": `# §app/pier — Piers\n\n## §app.pier/ramp — A pier has a ramp\n\nEach pier has a ramp.\n`,
    "spec/claims/app/pier.json": JSON.stringify({ "§app/pier": { kind: "surface" }, "§app.pier/ramp": { kind: "behavior", authority: "accepted", evidence: "verified", code: ["src/deck.ts"], requires: [] } }) }), says("Written elsewhere.")]);
  await until("the turn is kept", () => work.of("snapshot").some((x) => x.rows?.some((r) => r.id === "§app.pier/ramp")));
  const spec = join(work.dir, "spec"), ramp = (tab: Tab) => tab.root.locator('article[data-promise="§app.pier/ramp"]');
  for (const [what, path] of [["one file", join(spec, "claims/app/boat.md")], ["the whole draft", spec]] as const) {
    const mode = statSync(path).mode;
    chmodSync(path, 0);
    try {
      const tab = await Tab.open(t, chat.path), helm = await wording(tab, "helm"), rope = await wording(tab, "rope");
      t.log?.(`  ${what} can't be read: ${await tab.sentence()} | helm: ${helm.row.slice(0, 260)} | rope: ${rope.row.slice(0, 260)} | ramp: ${(await ramp(tab).allInnerTexts()).join(" ").replace(/\s+/g, " ").slice(0, 160) || "no row"} | gaps: ${(await tab.root.locator(".spec-gaps, .spec-unread").allInnerTexts()).join(" ")}`);
      assert.match(helm.row, /Two photos show the helm\./, `${what}: the version on record is the last one kept`);
      assert.match(rope.row, /Wording unavailable\./, `${what}: the version on record is older than what was kept`);
      assert.doesNotMatch(rope.all, /every rope before/);
      assert.equal(await ramp(tab).count(), 1, `${what}: its row stays`);
      assert.doesNotMatch(await tab.sentence(), /all checked|^0 |No promise is written/, "nothing is said that isn't so");
      await tab.close();
    } finally { chmodSync(path, mode); }
  }
}
