// A chat from before the end check was a review of each promise, opened and carried on by this version. Its files were made
// by that version itself (fixtures/spec-chat-before-review/chat.json says how), never from a real chat.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { projectKey } from "./merge-queue/store";
import { KEPT, OFFICIAL } from "./session-spec-review-jobs.test.helper";
import { Reviewed, rv } from "./session-spec-review-work.test.helper";
import { call, git, LiveChat, realPath, says, Tab, type Target, text, until } from "./session-spec-run.test.helper";

const FIXTURE = join(import.meta.dirname, "fixtures/spec-chat-before-review/chat.json");
interface Kept { chat: string; files: Record<string, string | { base64: string }> }
const kept = (): Kept => JSON.parse(readFileSync(FIXTURE, "utf8")) as Kept;
let chatAt = "";

/** Puts the old version's files where this server will look for them. Answers the project. */
export function oldFiles({ scratch: at }: { scratch: string }): string {
  const { chat, files } = kept(), scratch = realPath(at), project = join(scratch, "work/harbor"), key = projectKey(project), code = dirname(import.meta.dirname);
  for (const [name, content] of Object.entries(files)) {
    const path = join(scratch, name.replaceAll("{{QUEUE}}", key));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof content === "string" ? content.replaceAll("{{SCRATCH}}", scratch).replaceAll("{{CODE}}", code).replaceAll("{{QUEUE}}", key) : Buffer.from(content.base64, "base64"));
  }
  for (const pack of Object.keys(files).filter((f) => f.endsWith(".pack"))) git(scratch, "index-pack", join(scratch, pack));
  for (const dir of ["refs/heads", "objects/info"]) mkdirSync(join(project, ".git", dir), { recursive: true });
  for (const tree of [project, ...["landed", "marked", "building"].map((n) => join(scratch, `work/.worktrees/harbor-old-${n}`))]) git(tree, "checkout-index", "-a", "-f");
  chatAt = join(scratch, chat);
  // The note beside a chat's folder that says whose it is names the computer, so it is made here.
  const home = dirname(dirname(chatAt));
  writeFileSync(join(home, "home.json"), JSON.stringify({ v: 1, id: basename(home), stateRoot: join(scratch, "agent/sova"), layout: 1, createdAt: "2027-01-01T02:40:10.395Z" }));
  // A file just written looks like a chat somebody else has open.
  const then = new Date(Date.now() - 3_600_000);
  utimesSync(chatAt, then, then);
  return project;
}

/** One of the old chat's works. */
class Older extends Reviewed {
  constructor(chat: LiveChat, name: string, names: string[]) {
    super(chat, name, names);
    this.draft = name;
    this.beside = true;
    this.tree = join(dirname(chat.t.project), `.worktrees/harbor-${name}`);
  }
}

/** The chat as it goes on here. Its scripts are counted from far on: the old ones' names stand in its file. */
class Onward extends LiveChat {
  constructor(t: Target, path: string) { super(t, path); (this as unknown as { turn: number }).turn = 100; }
}
const KEEP = "Keep it as built", CHANGE = "Change it to what we agreed", UNKNOWN = "It isn't known whether this was applied.", NOT = "Not answered";

export async function oldChat(t: Target, restart: () => Promise<void>) {
  const was = readFileSync(chatAt, "utf8"), chat = new Onward(t, chatAt), landed = new Older(chat, "old-landed", ["route", "fare"]), marked = new Older(chat, "old-marked", ["bell", "knot"]), building = new Older(chat, "old-building", ["horn", "meal"]);
  const tab = await Tab.open(t, chatAt), MEAL = "feat/old-building The meal is shown The promise's words are out of date.", needs = [MEAL], block = "2 differences from what you agreed · optional";
  // The one that landed: every step it had, its answers, and nothing said about what nobody recorded.
  const first = { dots: "A● P● B● C● M● (D● F●) L●", sentence: OFFICIAL, chip: "Landed", needs, block, bar: null, rows: { route: "Landed", fare: "Landed" }, entries: { "The route": `Answered: ${KEEP} · ${UNKNOWN}`, "The fare": `Answered: ${CHANGE} · ${UNKNOWN}` } };
  await landed.shows(tab, "the old one that landed", first);
  // The one marked done: its mark stands, and its questions wait for nobody.
  const CHECKED = { rows: { bell: "Matches", knot: "Matches" }, sentence: "2 promises changed, all checked." };
  const second = { dots: "A● P● B● C● M● L○ (D○ F○)", ...CHECKED, chip: "Ready to land", needs, block, bar: null, entries: { "The bell": NOT, "The knot": NOT } };
  await marked.shows(tab, "the old one that was marked", second);
  // The one being built: the chat's own word on its promises is no review here, and out-of-date words still ask.
  await building.shows(tab, "the old one being built", { dots: "A● P● B○ C○ M○ L○", chip: "Not marked done", needs, bar: null, check: "None on record yet", rows: { horn: "Needs checking", meal: "Needs checking · Decision needed" }, results: { horn: "No result recorded" } });
  const section = (w: Older, key: string) => tab.root.locator(`.spec-work[data-worktree="${basename(w.tree)}"] [data-section="${key}"]`);
  const opened = async (w: Older, key: string) => { const at = section(w, key), head = at.locator(".spec-fold").first(); if ((await head.getAttribute("aria-expanded")) !== "true") await head.click(); await until(`${key} of ${w.name} is read`, async () => !(await at.locator('[aria-busy="true"]').count())); return text(at); };
  for (const w of [landed, marked]) {
    const check = await opened(w, "check");
    for (const has of ["The end check from before reviews were recorded. No result was recorded for each promise.", `Check of ${w.name}`, `The ${w.names[0]} has words only.`]) assert.ok(check.includes(has), `${w.name}'s end check says no "${has}": ${check}`);
    assert.doesNotMatch(check, /\d of \d+ (reviewed|agreed lines)/, "an old check is given counts");
    assert.match(await opened(w, "team"), /Ann 1 promise · No result recorded/, "an old report's own word is taken for a result");
  }
  for (const sign of await building.signed(tab, "horn")) assert.match(sign, /What was tried, and which wording was read, weren't recorded\./);
  await tab.lands(tab.need("The meal is shown").getByRole("button"), /meal's words are out of date|spec_review/i);
  // A card known only by its title is an ordinary one: the chat waits for its answer, and for no other.
  const row = async () => (await call<{ path: string; align?: { openQuestions: number; lead: { id: string } }; alignOpen?: { questions: number } }[]>(t, "GET", "/api/sessions")).find((s) => s.path === chatAt)!;
  const { align, alignOpen } = await row();
  assert.deepEqual([align?.openQuestions, align?.lead.id, alignOpen?.questions], [1, "al_3", 1]);
  await tab.shot("C5-old-chat");
  assert.equal(readFileSync(chatAt, "utf8"), was, "opening and reading it wrote to the chat");

  // The unfinished one goes on as new work does, and loses nothing it had.
  assert.equal(building.work, "", "an old draft has an identity before anything was recorded for it");
  await chat.say("al_3: keep it. Where were we?", [{ call: "align", args: { doc: "al_3", ops: [{ op: "decide", q: "q1", decision: KEEP, basis: "stated" }, { op: "status", to: "done" }] } }, says("The horn and the meal are built. Someone has to look.")]);
  await building.refusedMark(/review/i);
  const rita = await building.worker("Rita", { review: true });
  await building.rest(rita, ["horn", "meal", "A1", "A2", "journey"]);
  await rita.ends();
  assert.match(building.work, /^wk_/);
  const none = [] as string[];
  await building.shows(tab, "reviewed here", { dots: "A● P● B● C● M○ L○", needs: none, rows: { horn: "Matches", meal: "Matches" } });
  const signs = await building.signed(tab, "horn");
  assert.ok(signs.length === 2 && /Rita/.test(signs[0]!) && /weren't recorded/.test(signs[1]!), `the old word isn't kept under the new review: ${signs.join(" | ")}`);
  // An old card still takes an answer, and it moves no other work.
  await chat.say("al_2: 1a.", [{ call: "align", args: { doc: "al_2", ops: [building.decide("q1", "accept")] } }, says("Noted.")]);
  await until("the answer is on the page", async () => /^Answered: /.test((await marked.now(tab)).entries["The bell"] ?? ""));
  // While the old mark stands, so does what the old reviews said.
  const answered = await marked.shows(tab, "answered here", { dots: second.dots, chip: second.chip, needs: none, block, ...CHECKED });
  assert.match(answered.entries["The bell"]!, new RegExp(`^Answered: ${KEEP}`));
  assert.equal(answered.entries["The knot"], NOT);
  await chat.say("Mark the last one.", [rv({ op: "write_open", ...building.at }), ...building.notes(building.names), building.done(), says("It is marked done.")]);
  await building.lands(tab);
  const last = { dots: "A● P● B● C● M● L●", sentence: OFFICIAL, needs: none, rows: { horn: "Landed", meal: "Landed" } };
  await building.shows(tab, "landed here", last);
  await landed.shows(tab, "the old one that landed, at the end", { ...first, needs: none });
  // Its folder is cleaned up, and only then the user changes an answer on its card: nobody can tell which work that is, and the answer counts all the same.
  landed.remove();
  await landed.shows(tab, "the old one that landed, its worktree gone", { ...first, needs: none, chip: "Landed · cleaned up", sentence: `${OFFICIAL}${KEPT}` });
  await chat.say("al_1: 1b after all.", [{ call: "align", args: { doc: "al_1", ops: [{ op: "status", to: "open" }, { op: "reopen", q: "q1" }, building.decide("q1", "change")] } }, says("Noted, the route too.")]);
  // An answer given after the landing puts the two optional steps behind it.
  const late = { ...first, dots: "A● P● B● C● M● L● (D● F●)", needs: none, chip: "Landed · cleaned up", sentence: `${OFFICIAL}${KEPT}`, entries: { ...first.entries, "The route": `Answered: ${CHANGE} · ${UNKNOWN}` } };
  await landed.shows(tab, "answered once its draft was gone", late);
  await tab.close();
  await new Promise((r) => setTimeout(r, 4_000));
  await restart();
  const again = await Tab.open(t, chatAt);
  await building.shows(again, "landed here, opened again", last);
  await landed.shows(again, "the old one that landed, opened again", late);
  await marked.shows(again, "the old one that was marked, opened again", { dots: second.dots, needs: none, entries: answered.entries, ...CHECKED });
  await again.close();
}
