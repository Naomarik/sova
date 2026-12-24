// Session offers on the server (§chat/offers): the snapshot a session's tool is built from, every rule a show
// checks against the file as it is now, clicks (send, run, Not Now), run-button approval, the agent's note and
// the asks-you fold. What the rest of the server answers (summaries, readiness, git, the routes a button
// calls) is stubbed through setOfferDeps; the store and the files are real, in a throwaway agent dir.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import type { SessionSummary } from "../shared/protocol";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-offers-")));
process.env.PI_CODING_AGENT_DIR = join(root, "agent");
after(() => rmSync(root, { recursive: true, force: true }));

const offers = await import("./session-offers");
const trust = await import("./session-offers-trust");
const { sessionOfferTools } = await import("./session-offers-tool");

const project = join(root, "project");
mkdirSync(join(project, ".sova"), { recursive: true });
const send = (label: string, text = label.toLowerCase(), extra: Record<string, unknown> = {}) => ({ label, about: `${label} it.`, send: text, ...extra });
const def = (over: Record<string, unknown> = {}) => ({ when: "When it is time.", title: "Merge {branch} into {base}?", buttons: [send("Merge", "merge it"), send("Not Yet")], ...over });
const writeOffers = (o: Record<string, unknown>) => writeFileSync(join(project, ".sova", "offers.json"), JSON.stringify({ version: 1, offers: o }));

let head = "a".repeat(40);
let mergedOn = true;
let summaryOver: Partial<SessionSummary> = {};
let readinessState: string | null = null;
const requests: { url: string; body: unknown }[] = [];
const sentHeaders: Record<string, string>[] = [];
let answer: { status: number; body: unknown } = { status: 200, body: { ok: true } };
let n = 0;
const sid = () => `01a00000-0000-7000-8000-${String(++n).padStart(12, "0")}`;
const pathOf = (id: string) => join(root, "sessions", `x_${id}.jsonl`);
const summaries = new Map<string, Partial<SessionSummary>>();

beforeEach(() => {
  head = "a".repeat(40);
  summaryOver = {};
  readinessState = null;
  requests.length = 0;
  answer = { status: 200, body: { ok: true } };
  offers.setOfferDeps({
    async summary(path) {
      const id = /x_(.+)\.jsonl$/.exec(path)?.[1] ?? "nope";
      return { id, path, cwd: project, title: `Session ${id}`, lastActiveAt: 1, ...summaries.get(path), ...summaryOver } as SessionSummary;
    },
    async readiness() {
      // "ready" stands for a branch its chat marked done whose facts hold (Ready to land): what branch-ready reads.
      return readinessState ? ({ trees: [{ path: project, branch: "feat/x", state: readinessState, ...(readinessState === "ready" ? { landing: { state: "ready", commit: "h" } } : {}) }], since: 0 } as unknown as SessionSummary["readiness"]) : undefined;
    },
    async sessions() {
      return [];
    },
    async head(path) {
      const id = /x_(.+)\.jsonl$/.exec(path)?.[1];
      const o = summaries.get(path) as (Partial<SessionSummary> & { started?: boolean }) | undefined;
      return id ? { id, cwd: project, ...(o?.parent ? { parent: o.parent } : {}), ...(o?.started ? { started: true } : {}) } : null;
    },
    async request(url, init) {
      requests.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      sentHeaders.push((init?.headers ?? {}) as Record<string, string>);
      return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "content-type": "application/json" } });
    },
    async projects() {
      return [{ id: "p_1", root: project }];
    },
    async git(args) {
      if (args[0] === "merge-base") return { code: mergedOn ? 0 : 1, stdout: "" };
      if (args[0] === "rev-parse" && args[1] === "HEAD") return { code: 0, stdout: `${head}\n` };
      // The branch's own head (a once-per-commit card's check, §chat.offers/card).
      if (args.includes("refs/heads/feat/x^{commit}")) return { code: 0, stdout: `${head}\n` };
      if (args.includes("--abbrev-ref")) return { code: 0, stdout: "feat/x\n" };
      if (args.includes("refs/heads/master")) return { code: 0, stdout: "x\n" };
      if (args[0] === "status") return { code: 0, stdout: "" };
      return { code: 1, stdout: "" };
    },
  });
});

const show = (id: string, offer: string, extra: Partial<Parameters<typeof offers.showOffer>[0]> = {}) => offers.showOffer({ path: pathOf(id), sessionId: id, offer, by: "agent", ...extra });
const refused = async (p: Promise<unknown>, re: RegExp) => {
  await assert.rejects(p, (err: Error) => {
    assert.ok(err instanceof offers.OfferRefusal, String(err));
    assert.match(err.message, re);
    assert.match(err.message, /Nothing was shown|Nothing was sent|Nothing ran|No such|no longer open/);
    return true;
  });
};

describe("the snapshot (b1's half in this process)", () => {
  test("taken at the first build and read ever after: a later edit of the file changes nothing", async () => {
    writeOffers({ alpha: def() });
    const id = sid();
    const s1 = await offers.offerSnapshotFor(id, pathOf(id), project);
    assert.deepEqual(s1?.offers.map((o) => o.name), ["alpha"]);
    writeOffers({ alpha: def(), charlie: def() });
    assert.deepEqual((await offers.offerSnapshotFor(id, pathOf(id), project))?.offers.map((o) => o.name), ["alpha"]);
    offers.resetOffersForTest();
    assert.deepEqual((await offers.offerSnapshotFor(id, pathOf(id), project))?.offers.map((o) => o.name), ["alpha"], "read back from the record");
    const tools = await sessionOfferTools(id, pathOf(id));
    assert.deepEqual(tools.map((t) => t.name), ["offer"]);
    assert.deepEqual(((tools[0]!.parameters as { properties: { offer: { enum: string[] } } }).properties.offer.enum), ["alpha"]);
    // A new session reads the file as it is now.
    const fresh = sid();
    assert.deepEqual((await offers.offerSnapshotFor(fresh, pathOf(fresh), project))?.offers.map((o) => o.name), ["alpha", "charlie"]);
  });

  test("none is recorded too: a file added later never gives an older session the tool", async () => {
    rmSync(join(project, ".sova", "offers.json"), { force: true });
    const id = sid();
    assert.equal(await offers.offerSnapshotFor(id, pathOf(id), project), null);
    writeOffers({ alpha: def() });
    assert.equal(await offers.offerSnapshotFor(id, pathOf(id), project), null);
    assert.deepEqual(await sessionOfferTools(id, pathOf(id)), []);
  });

  test("a show or Not Now before the first build doesn't stand for a snapshot", async () => {
    writeOffers({ alpha: def(), captain: def({ shownBy: "another-chat" }) });
    const id = sid();
    await offers.showOffer({ path: pathOf(id), offer: "captain", by: "another-chat" });
    offers.setNotNow(id, pathOf(id), "alpha", true);
    assert.equal(offers.recordedSnapshot(id), undefined);
    assert.deepEqual((await offers.offerSnapshotFor(id, pathOf(id), project))?.offers.map((o) => o.name), ["alpha"]);
    assert.equal((await offers.sessionOffers(id, project)).cards.length, 1, "the cards it had stay");
  });

  test("a session that talked before it had a record gets none, never the file as it is now", async () => {
    writeOffers({ alpha: def() });
    const id = sid();
    summaries.set(pathOf(id), { started: true } as Partial<SessionSummary>);
    assert.equal(await offers.offerSnapshotFor(id, pathOf(id), project), null);
    assert.equal(offers.recordedSnapshot(id), null, "none is recorded");
  });

  test("a fork starts with its parent's snapshot", async () => {
    writeOffers({ alpha: def() });
    const parent = sid();
    await offers.offerSnapshotFor(parent, pathOf(parent), project);
    writeOffers({ alpha: def(), charlie: def() });
    const child = sid();
    summaries.set(pathOf(child), { parent: pathOf(parent) } as Partial<SessionSummary>);
    assert.deepEqual((await offers.offerSnapshotFor(child, pathOf(child)))?.offers.map((o) => o.name), ["alpha"]);
  });
});

describe("showing an offer", () => {
  test("shows a card with the file's title and buttons, filled from Sova's facts", async () => {
    writeOffers({ merge: def() });
    const id = sid();
    const card = await show(id, "merge", { note: "All checks passed." });
    assert.equal(card.id, "of_1");
    assert.equal(card.title, "Merge feat/x into master?");
    assert.equal(card.note, "All checks passed.");
    assert.deepEqual(card.buttons.map((b) => [b.label, b.kind]), [["Merge", "send"], ["Not Yet", "send"]]);
    assert.equal(card.state, "open");
    assert.equal(JSON.stringify(card).includes("merge it"), false, "the send text stays on the server");
  });

  test("the repeat guard: once per commit by default; a new commit shows it again once the first is answered", async () => {
    writeOffers({ merge: def() });
    const id = sid();
    await show(id, "merge");
    await refused(show(id, "merge"), /already shown for this commit/);
    await offers.chooseOffer(pathOf(id), id, "of_1", 1);
    head = "b".repeat(40);
    const second = await show(id, "merge");
    assert.equal(second.id, "of_2");
    const cards = (await offers.sessionOffers(id, project)).cards;
    assert.deepEqual(cards.map((c) => [c.id, c.state]), [["of_1", "chosen"], ["of_2", "open"]]);
  });

  test("a once-per-commit card can't be pressed once its branch moved on: refused, nothing sent; a show at the new head replaces it", async () => {
    writeOffers({ review: def({ shownBy: "another-chat", title: "Review {branch} at {commit}?", buttons: [send("Review It", "Review {branch} at {commit}.", { to: "shower" }), send("Skip")] }) });
    const asker = sid();
    const owner = sid();
    const A = "1".repeat(40);
    const B = "2".repeat(40);
    head = A;
    const showIt = (id: string) => offers.showOffer({ path: pathOf(id), sessionId: id, offer: "review", by: "another-chat", from: pathOf(asker), tree: project });
    const atA = await showIt(owner);
    assert.equal(atA.title, `Review feat/x at ${A.slice(0, 7)}?`);
    // The branch moves on to B: a click at A is refused, and nothing is sent.
    head = B;
    await refused(offers.chooseOffer(pathOf(owner), owner, atA.id, 0), /newer commit/);
    await refused(offers.chooseOffer(pathOf(owner), owner, atA.id, 1), /no longer open/);
    assert.equal(requests.length, 0, "nothing sent");
    assert.equal((await offers.sessionOffers(owner, project)).cards.find((c) => c.id === atA.id)?.state, "superseded");
    // Shown at B while A's card were still open: A's is replaced and B's shows at once.
    head = A;
    const other = sid();
    const first = await showIt(other);
    head = B;
    const atB = await showIt(other);
    assert.equal(atB.title, `Review feat/x at ${B.slice(0, 7)}?`);
    const cards = (await offers.sessionOffers(other, project)).cards;
    assert.deepEqual(cards.map((c) => [c.id, c.state, c.supersededBy ?? null]), [[first.id, "superseded", atB.id], [atB.id, "open", null]]);
    await offers.chooseOffer(pathOf(other), other, atB.id, 0);
    assert.deepEqual(requests.at(-1), { url: "/api/sessions/prompt", body: { path: pathOf(asker), text: `Review feat/x at ${B.slice(0, 12)}.`, delivery: "followUp" } });
  });

  test("a click whose branch head can't be read is refused and leaves the card open", async () => {
    writeOffers({ merge: def() });
    const id = sid();
    const card = await show(id, "merge");
    offers.setOfferDeps({ git: async (args) => (args[0] === "rev-parse" && args.includes("refs/heads/feat/x^{commit}") ? { code: 1, stdout: "" } : { code: 0, stdout: "" }) });
    await refused(offers.chooseOffer(pathOf(id), id, card.id, 0), /can't read feat\/x/);
    assert.equal(requests.length, 0);
  });

  test("while another offer is open, a new one shows nothing and the refusal names the open one", async () => {
    writeOffers({ a: def({ title: "Offer A?" }), b: def({ title: "Offer B?" }) });
    const id = sid();
    const a = await show(id, "a");
    await refused(show(id, "b"), /"a".*open|open.*"a"/);
    const cards = (await offers.sessionOffers(id, project)).cards;
    assert.deepEqual(cards.map((c) => [c.id, c.name, c.state]), [[a.id, "a", "open"]], "A stays open; B was never recorded");
  });

  test("once per session and once per reply", async () => {
    writeOffers({ s: def({ repeat: "once-per-session" }), r: def({ repeat: "once-per-reply" }) });
    const id = sid();
    await show(id, "s");
    head = "c".repeat(40);
    await refused(show(id, "s"), /in this session/);
    await offers.chooseOffer(pathOf(id), id, "of_1", 1);
    const r1 = await show(id, "r", { replyId: "u1" });
    await refused(show(id, "r", { replyId: "u1" }), /for this reply/);
    await offers.chooseOffer(pathOf(id), id, r1.id, 1);
    await show(id, "r", { replyId: "u2" });
  });

  test("an open alignment question holds an offer only when it names no-open-alignment, and a press beside it goes out marked", async () => {
    writeOffers({ merge: def(), careful: def({ onlyIf: ["no-open-alignment"] }) });
    const id = sid();
    summaryOver = { align: { openDocs: 1, openQuestions: 2 } } as Partial<SessionSummary>;
    await refused(show(id, "careful"), /no alignment question is open/);
    const card = await show(id, "merge");
    assert.equal(card.state, "open");
    await offers.chooseOffer(pathOf(id), id, card.id, 0);
    const { extensionSenderOf } = await import("./extension-sender");
    const ctx = (h: Record<string, string>) => ({ env: {}, req: { header: (n: string) => h[n.toLowerCase()] } }) as never;
    assert.deepEqual(extensionSenderOf(ctx(sentHeaders.at(-1)!)), { sessionId: "card:offer.merge", title: "merge", hop: 0 });
    summaryOver = {};
    const plain = sid();
    await offers.chooseOffer(pathOf(plain), plain, (await show(plain, "careful")).id, 0);
    assert.equal(extensionSenderOf(ctx(sentHeaders.at(-1)!)), null, "with nothing open the same press is as it was");
  });

  test("refused, showing nothing: gone, disabled, broken, another chat's, a failed condition", async () => {
    writeOffers({ merge: def(), off: def({ disabled: true }), bad: def({ nope: 1 }), captain: def({ shownBy: "another-chat" }), ready: def({ onlyIf: ["branch-ready"] }) });
    const id = sid();
    await refused(show(id, "gone"), /not an offer in this project's/);
    await refused(show(id, "off"), /not an offer in this project's/);
    await refused(show(id, "bad"), /not an offer in this project's/);
    await refused(show(id, "captain"), /Only another chat shows/);
    readinessState = "in-progress";
    await refused(show(id, "ready"), /Ready to land or Done/);
    const check = sid();
    summaries.set(pathOf(check), { checkChat: { extension: "boxes", title: "Boxes" } });
    await refused(show(check, "merge"), /an extension's check chat: nothing is sent to it/);
    readinessState = "ready";
    assert.equal((await show(id, "ready")).state, "open");
    assert.equal((await offers.sessionOffers(id, project)).cards.length, 1, "only the one that showed was recorded");
  });

  test("specs-promoted agrees with the Worktrees row: a landed draft counts as promoted, and {drafts} leaves it out", async () => {
    writeOffers({ spec: def({ buttons: [send("Go", "go", { onlyIf: ["specs-promoted"] }), send("Later", "later", { confirm: "Left: [{drafts}]" })] }) });
    // A folder holding one draft not official in its own spec: unofficial by the draft tool's rule alone.
    const d = join(project, ".sova/spec/drafts/lost");
    mkdirSync(join(d, "spec/claims/a"), { recursive: true });
    mkdirSync(join(d, "base/claims/a"), { recursive: true });
    const said = "# §a/x\n\nNew text.\n";
    const was = "# §a/x\n\nOld text.\n";
    writeFileSync(join(d, "spec/claims/a/x.md"), said);
    writeFileSync(join(d, "base/claims/a/x.md"), was);
    const hex = createHash("sha256").update(was).digest("hex");
    const draft = { format: 1, name: "lost", base: { specExisted: true, files: { "claims/a/x.md": hex } }, evidence: [], promotions: [] };
    writeFileSync(join(d, "draft.json"), JSON.stringify(draft));
    try {
      const id = sid();
      const before = await show(id, "spec");
      assert.deepEqual(before.buttons.map((b) => b.label), ["Later"], "not landed: not promoted");
      assert.equal(before.buttons[0]!.confirm, "Left: [lost]");
      await offers.chooseOffer(pathOf(id), id, before.id, 0);
      const hash = createHash("sha256").update(`lost/claims/a/x.md ${createHash("sha256").update(said).digest("hex")}`).digest("hex");
      writeFileSync(join(d, "draft.json"), JSON.stringify({ ...draft, landed: { commit: "e".repeat(40), target: "master", hash, at: "", by: "t" } }));
      const after = await show(sid(), "spec");
      assert.deepEqual(after.buttons.map((b) => b.label), ["Go", "Later"], "landed: promoted");
      assert.doesNotMatch(after.buttons[1]!.confirm ?? "", /lost/, "{drafts} leaves a landed draft out");
      // A receipt whose commit isn't on its target speaks for nothing: the draft reads as it did.
      mergedOn = false;
      try {
        assert.deepEqual((await show(sid(), "spec")).buttons.map((b) => b.label), ["Later"]);
      } finally {
        mergedOn = true;
      }
    } finally {
      rmSync(join(project, ".sova/spec"), { recursive: true, force: true });
    }
  });

  test("Not Now: the open card reads Not now and the offer is refused for the rest of the session; unsnooze lets it back", async () => {
    writeOffers({ merge: def() });
    const id = sid();
    await show(id, "merge");
    offers.setNotNow(id, pathOf(id), "merge", true);
    assert.equal((await offers.sessionOffers(id, project)).cards[0]!.state, "not-now");
    head = "d".repeat(40);
    await refused(show(id, "merge"), /chose Not Now/);
    offers.setNotNow(id, pathOf(id), "merge", false);
    assert.equal((await show(id, "merge")).state, "open");
  });

  test("another chat shows one; a button sending to it needs from", async () => {
    writeOffers({ review: def({ shownBy: "another-chat", buttons: [send("Review It", "go", { to: "shower" }), send("Skip")] }) });
    const id = sid();
    const asker = sid();
    await refused(offers.showOffer({ path: pathOf(id), offer: "review", by: "another-chat" }), /name that chat with from/);
    const card = await offers.showOffer({ path: pathOf(id), offer: "review", by: "another-chat", from: pathOf(asker) });
    assert.deepEqual(card.from, { id: asker, title: `Session ${asker}` });
    await offers.chooseOffer(pathOf(id), id, card.id, 0);
    assert.deepEqual(requests.at(-1), { url: "/api/sessions/prompt", body: { path: pathOf(asker), text: "go", delivery: "followUp" } }, "Review It goes to the chat that showed it");
  });
});

describe("clicks", () => {
  test("a send button sends its text as the user's message, records the choice once, counts a use", async () => {
    writeOffers({ merge: def() });
    const id = sid();
    const card = await show(id, "merge");
    const chosen = await offers.chooseOffer(pathOf(id), id, card.id, 0);
    assert.deepEqual(requests, [{ url: "/api/sessions/prompt", body: { path: pathOf(id), text: "merge it", delivery: "followUp" } }]);
    assert.equal(chosen.state, "chosen");
    assert.equal(chosen.choice?.label, "Merge");
    await assert.rejects(offers.chooseOffer(pathOf(id), id, card.id, 1), /no longer open/);
    const list = offers.projectOffers(project).offers.find((o) => o.name === "merge")!;
    assert.ok(list.shown >= 1 && list.used >= 1);
  });

  test("two clicks at once on one card send its message once", async () => {
    writeOffers({ merge: def() });
    const id = sid();
    const card = await show(id, "merge");
    const results = await Promise.allSettled([offers.chooseOffer(pathOf(id), id, card.id, 0), offers.chooseOffer(pathOf(id), id, card.id, 0)]);
    assert.equal(requests.length, 1, `sent once: ${JSON.stringify(requests)}`);
    assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
    assert.equal((await offers.sessionOffers(id, project)).cards[0]!.state, "chosen");
  });

  test("a send the route refuses leaves the card open, with the route's words", async () => {
    writeOffers({ merge: def() });
    const id = sid();
    const card = await show(id, "merge");
    answer = { status: 409, body: { error: "This session is open in a TUI." } };
    await assert.rejects(offers.chooseOffer(pathOf(id), id, card.id, 0), /open in a TUI/);
    assert.equal((await offers.sessionOffers(id, project)).cards[0]!.state, "open");
  });

  test("an offer removed from the file stops at once: its open card is withdrawn and a click sends nothing", async () => {
    writeOffers({ merge: def(), other: def() });
    const id = sid();
    const card = await show(id, "merge");
    writeOffers({ other: def() });
    await assert.rejects(offers.chooseOffer(pathOf(id), id, card.id, 0), /no longer in the project's/);
    assert.equal(requests.length, 0);
    assert.equal((await offers.sessionOffers(id, project)).cards[0]!.state, "withdrawn");
  });

  test("a run button needs the file's run buttons approved, runs its catalogue action with Sova's facts, and notes the outcome", async () => {
    writeOffers({ merge: def({ buttons: [{ label: "Merge", about: "Merges now.", run: "project.worktree.merge" }, send("Not Yet")] }) });
    const id = sid();
    await refused(show(id, "merge"), /run buttons the user hasn't approved/);
    const file = offers.readOffersFile(project);
    assert.throws(() => trust.approveRuns(project, file, "stale"), /changed since they were shown/);
    trust.approveRuns(project, file, trust.runFingerprint(file));
    const card = await show(id, "merge");
    assert.equal(offers.offerNoteFor(id), null);
    const chosen = await offers.chooseOffer(pathOf(id), id, card.id, 0);
    assert.deepEqual(requests, [{ url: "/api/projects/p_1/overseer/worktrees/merge", body: { sessionId: id } }]);
    assert.deepEqual(chosen.outcome, { state: "done", text: "Merge Worktree done." });
    assert.match(offers.offerNoteFor(id)!, /of_1 \(merge\): the user pressed "Merge"\. It ran: Merge Worktree done\./);
    // A changed run button asks again; a changed about line does not.
    writeOffers({ merge: def({ buttons: [{ label: "Merge", about: "Merges it now, really.", run: "project.worktree.merge" }, send("Not Yet")] }) });
    assert.equal(trust.runsApproved(project, offers.readOffersFile(project)), true);
    writeOffers({ merge: def({ buttons: [{ label: "Merge Now", about: "Merges now.", run: "project.worktree.merge" }, send("Not Yet")] }) });
    assert.equal(trust.runsApproved(project, offers.readOffersFile(project)), false);
  });

  test("a failed run says so on the card and in the note", async () => {
    writeOffers({ merge: def({ buttons: [{ label: "Merge", about: "Merges now.", run: "project.worktree.merge" }] }) });
    const file = offers.readOffersFile(project);
    trust.approveRuns(project, file, trust.runFingerprint(file));
    const id = sid();
    const card = await show(id, "merge");
    answer = { status: 409, body: { error: "CONFLICT in a.ts" } };
    const chosen = await offers.chooseOffer(pathOf(id), id, card.id, 0);
    assert.deepEqual(chosen.outcome, { state: "failed", text: "CONFLICT in a.ts" });
    assert.match(offers.offerNoteFor(id)!, /It failed: CONFLICT in a\.ts/);
  });
});

describe("asks you, quietly", () => {
  test("an idle session with an open card asks; running, answered or withdrawn, it doesn't", async () => {
    writeOffers({ merge: def() });
    const id = sid();
    assert.equal(offers.withOpenOffer(id, undefined, false), undefined);
    const card = await show(id, "merge");
    assert.deepEqual(offers.withOpenOffer(id, undefined, false)?.kinds, ["asks-you"]);
    assert.equal(offers.withOpenOffer(id, undefined, true), undefined, "mid-turn: not yet");
    assert.deepEqual(offers.openOfferOf(id) && { title: offers.openOfferOf(id)!.title }, { title: "Merge feat/x into master?" }, "the digest's Needs you item reads it, idle or working");
    await offers.chooseOffer(pathOf(id), id, card.id, 1);
    assert.equal(offers.withOpenOffer(id, undefined, false), undefined);
    head = "e".repeat(40);
    await show(id, "merge");
    writeOffers({});
    assert.equal(offers.withOpenOffer(id, undefined, false), undefined, "removed from the file: no longer offered");
  });
});

describe("the project page's list", () => {
  test("each offer with its state, buttons and counts; a broken one with its reason; runs and their approval", () => {
    writeOffers({ merge: def({ buttons: [{ label: "Merge", about: "Merges now.", run: "project.worktree.merge" }] }), bad: def({ nope: 1 }), off: def({ disabled: true }) });
    const a = offers.projectOffers(project);
    assert.equal(a.file, "ok");
    assert.deepEqual(a.offers.map((o) => [o.name, o.state]), [["merge", "ok"], ["bad", "broken"], ["off", "disabled"]]);
    assert.match(a.offers[1]!.error!, /unknown key "nope"/);
    assert.deepEqual(a.runs?.buttons, [{ offer: "merge", label: "Merge", run: "project.worktree.merge" }]);
    writeFileSync(join(project, ".sova", "offers.json"), "{");
    assert.equal(offers.projectOffers(project).file, "broken");
    rmSync(join(project, ".sova", "offers.json"));
    assert.equal(offers.projectOffers(project).file, "missing");
  });
});
