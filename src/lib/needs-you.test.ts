// Run: npx tsx --test src/lib/needs-you.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AttentionDigest, AttentionItem, SessionSummary } from "../../shared/protocol";
import { isReleaseItem, needsYouCut, needsYouItems, needsYouOpen, needsYouRows, needsYouShown, needsYouTitle, storedNeedsYouOpen, withPressedDismissals } from "./needs-you";

const session = (id: string): SessionSummary =>
  ({
    id,
    path: `/s/${id}.jsonl`,
    cwd: "/w/a",
    title: id,
    createdAt: "2026-01-01T00:00:00Z",
    lastActiveAt: "2026-01-01T00:00:00Z",
    model: null,
    live: null,
    busy: false,
    origin: "external",
    archived: false,
  }) as SessionSummary;

const item = (id: string, tier: AttentionItem["tier"], kind: AttentionItem["kind"], since: number, detail?: string): AttentionItem => ({
  id,
  path: `/s/${id}.jsonl`,
  title: id,
  where: "~/w",
  tier,
  kind,
  since,
  href: `#/s/${id}`,
  ...(detail ? { detail } : {}),
});

const digest = (items: AttentionItem[], act = items.filter((i) => i.tier === "act").length) => ({
  generatedAt: 0,
  counts: { act, decide: items.filter((i) => i.tier === "decide").length, fyi: 0 },
  items,
});

test("one row per session with an act item, newest first; decide and fyi items never list", () => {
  const d = digest([
    item("a", "act", "error", 100, "The last turn stopped with an error."),
    item("b", "act", "open-questions", 300, "2 open questions in al_1 Ship it"),
    item("a", "act", "worker-error", 200, "1 subagent ended in an error."),
    item("c", "decide", "finished", 900, "done"),
    item("d", "fyi", "working", 999),
  ]);
  const rows = needsYouRows(d, ["a", "b", "c", "d"].map(session));
  assert.deepEqual(
    rows.map((r) => r.session.id),
    ["b", "a"],
    "b's newest act item (300) beats a's (200); c and d have no act item",
  );
  const a = rows.find((r) => r.session.id === "a")!;
  assert.equal(a.since, 200, "a session's time is its NEWEST act item, not its first");
  assert.equal(a.detail, "1 subagent ended in an error.", "line 2 is the newest act item's sentence");
  assert.deepEqual(a.details, ["1 subagent ended in an error.", "The last turn stopped with an error."], "the tooltip has every sentence, newest first");
});

test("a card or offer raised during an alignment leaves the row a question; on its own, or beside anything else, it is what it was", () => {
  const rowOf = (...items: ReturnType<typeof item>[]) => needsYouRows(digest(items), [session("a")])[0]!;
  const question = item("a", "act", "open-questions", 100, "3 open questions in al_1 Ship it");
  for (const kind of ["card-waiting", "offer-waiting"] as const) {
    const r = rowOf(question, item("a", "act", kind, 200, "Waiting on your answer: Ship it?"));
    assert.equal(r.kind, "open-questions", kind);
    assert.equal(r.detail, "3 open questions in al_1 Ship it");
    assert.deepEqual(r.details, ["3 open questions in al_1 Ship it", "Waiting on your answer: Ship it?"], "the card's sentence stays in the tooltip");
    assert.equal(r.since, 200, "its time is still the newest");
    assert.equal(rowOf(item("a", "act", kind, 200, "Waiting on your answer: Ship it?")).kind, kind, "no question: the card's own word");
  }
  assert.equal(rowOf(question, item("a", "act", "error", 200, "It stopped with an error.")).kind, "error", "an error beside it is still the error");
});

test("a session the hit list doesn't carry is dropped, so the count is the rows on screen", () => {
  const d = digest([item("a", "act", "error", 1), item("b", "act", "needs-input", 2)]);
  assert.deepEqual(
    needsYouRows(d, [session("a")]).map((r) => r.session.id),
    ["a"],
    "b is filtered out by the search (or the host filter), so it neither lists nor counts",
  );
  assert.deepEqual(needsYouRows(undefined, [session("a")]), [], "no digest yet: no rows");
});

test("an act item without a detail leaves the row's line 2 to its own gist", () => {
  const rows = needsYouRows(digest([item("a", "act", "needs-input", 5)]), [session("a")]);
  assert.equal(rows[0]!.detail, null);
  assert.deepEqual(rows[0]!.details, []);
});

test("the cut note: only when the digest's cap dropped act items", () => {
  assert.equal(needsYouCut(digest([item("a", "act", "error", 1)])), false);
  assert.equal(needsYouCut(digest([item("a", "act", "error", 1)], 31)), true);
  assert.equal(needsYouCut(undefined), false);
});

test("shown: at least one row, and proactivity known and not Off", () => {
  const cases: [Parameters<typeof needsYouShown>[0], number, boolean][] = [
    ["badge", 1, true],
    ["brief", 3, true],
    ["badge", 0, false],
    ["off", 2, false],
    [undefined, 2, false],
  ];
  for (const [p, n, want] of cases) assert.equal(needsYouShown(p, n), want, `${p} with ${n} rows`);
});

test("collapsed by default; only a stored open opens it, and a search forces it open", () => {
  assert.equal(storedNeedsYouOpen(null), false, "never touched: collapsed");
  assert.equal(storedNeedsYouOpen("1"), true, "the user opened it in this tab");
  assert.equal(storedNeedsYouOpen("0"), false, "the user collapsed it again");
  assert.equal(storedNeedsYouOpen("garbage"), false, "anything else reads as collapsed");
  assert.equal(needsYouOpen({ stored: false, searching: true }), true);
  assert.equal(needsYouOpen({ stored: false, searching: false }), false);
  assert.equal(needsYouOpen({ stored: true, searching: false }), true);
});

test("a roster proposal lists although its tier is decide; other decide kinds still don't", () => {
  const d = digest([item("a", "decide", "roster-proposal", 500, "Approve Bob (IT) proposed by Tony?"), item("b", "decide", "finished", 900, "done")]);
  const rows = needsYouRows(d, ["a", "b"].map(session));
  assert.deepEqual(rows.map((r) => r.session.id), ["a"]);
  assert.equal(rows[0]!.detail, "Approve Bob (IT) proposed by Tony?");
});

test("a worktree waiting for your OK and a stalled team list in Needs you; merge follow-ups and the restart item don't", () => {
  // The shapes server/merge-readiness.ts readinessItems and server/attention.ts sessionItems emit
  // (their own tests pin the tiers): both blockers are act tier.
  const rows = needsYouRows(
    digest([
      item("merge", "act", "ready-to-merge", 30, "Ready to merge: feat/agents-row-dropdown"),
      item("team", "act", "team-stalled", 20, "Waiting on frontend, reviewer, quiet for 16 min."),
      item("merged", "decide", "merged-open-work", 40, "Merged with open work: not a clean pass"),
      { ...item("server", "decide", "restart-pending", 50, "Restart pending: 1 merge changed the server since it started (feat/x)."), path: "" },
    ]),
    ["merge", "team", "merged", "server"].map(session),
  );
  assert.deepEqual(
    rows.map((r) => [r.session.id, r.detail]),
    [
      ["merge", "Ready to merge: feat/agents-row-dropdown"],
      ["team", "Waiting on frontend, reviewer, quiet for 16 min."],
    ],
  );
});

test("asks you, team stalled and ready to merge are decide items: never a Needs you row", () => {
  const d = digest([item("a", "decide", "asks-you", 100), item("b", "decide", "team-stalled", 100), item("c", "decide", "ready-to-merge", 100)]);
  assert.deepEqual(needsYouRows(d, ["a", "b", "c"].map(session)), []);
});

test("a proposed playbook run's row carries what its Merge Branch needs; no other row does (§app.project-runtime/review)", () => {
  const playbook = { projectId: "p1", label: "Project verbs", hash: "sha256:abc", branch: "sova/v", target: "main" };
  const rows = needsYouRows(digest([{ ...item("a", "act", "playbook-review", 20, "Project verbs: merge abc into main"), playbook }, item("b", "act", "error", 10, "boom")]), [session("a"), session("b")]);
  assert.deepEqual(rows.map((r) => [r.session.id, r.playbook?.hash ?? null]), [["a", "sha256:abc"], ["b", null]]);
});

test("a project's deploy items of no session list in the region, newest first, narrowed by a search (§app.project-services/deploy-status)", () => {
  const item = (kind: AttentionItem["kind"], since: number, title: string, tier: AttentionItem["tier"] = "act") => ({ id: `${kind}:${title}`, path: "", title, where: `/srv/${title}`, tier, kind, since, detail: `${kind} of ${title}`, href: `#/projects/${title}` });
  const digest = { items: [item("deploy-failed", 1, "site"), item("deploy-request", 3, "shop"), item("held-act", 5, "org"), item("deploy-failed", 2, "other", "decide")] };
  assert.deepEqual(needsYouItems(digest).map((i) => i.title), ["shop", "site"]);
  assert.deepEqual(needsYouItems(digest, "SITE").map((i) => i.title), ["site"]);
  assert.equal(needsYouTitle(0, 1), "1 deploy item waiting on you.");
  assert.equal(needsYouTitle(2, 1), "The 2 sessions waiting on you, newest first, and 1 deploy item.");
  assert.equal(needsYouTitle(1), "The 1 session waiting on you.");
});

test("WhatsApp sending down lists in the region as an item of no session, and the head's title names it (§app.outreach/sender-health)", () => {
  const wa = { id: "whatsapp-sender", path: "", title: "WhatsApp sending", where: "Settings → Outreach", tier: "act" as const, kind: "whatsapp-down" as const, since: 4, detail: "WhatsApp sending is down: x", href: "#/settings/outreach" };
  assert.deepEqual(needsYouItems({ items: [wa] }).map((i) => i.href), ["#/settings/outreach"]);
  assert.equal(needsYouTitle(0, 0, true), "WhatsApp sending waiting on you.");
  assert.equal(needsYouTitle(2, 1, true), "The 2 sessions waiting on you, newest first, and 1 deploy item and WhatsApp sending.");
});

test("the softer tier: guesses list under the blockers, newest first; a session with a blocker is a blocker row", () => {
  const soft = (id: string, kind: AttentionItem["kind"], since: number, detail: string): AttentionItem => ({ ...item(id, "decide", kind, since, detail), soft: true });
  const items = [
    soft("g1", "asks-you", 900, "Asks you: Should I push?"),
    item("b1", "act", "error", 100, "429 rate limited"),
    soft("g2", "unverified", 950, "Says it's done, but didn't run or check everything."),
    soft("b1", "asks-you", 999, "Asks you: retry?"),
    item("x", "decide", "finished", 990),
  ];
  const rows = needsYouRows(digest(items), ["g1", "b1", "g2", "x"].map(session));
  assert.deepEqual(rows.map((r) => [r.session.id, r.soft]), [["b1", false], ["g2", true], ["g1", true]]);
  assert.equal(rows[0]!.detail, "Asks you: retry?", "its newest item's sentence, blocker or guess");
});

test("a project's release items list in the region and open its Releases tab; the head's title counts them apart from deploys", () => {
  const item = (kind: AttentionItem["kind"], since: number, title: string) => ({ id: `${kind}:${title}`, path: "", title, where: "Projects", tier: "act" as const, kind, since, detail: `${kind} of ${title}`, href: `#/projects/prj_${title}/releases` });
  const kinds: AttentionItem["kind"][] = ["release-ready", "release-request", "release-held", "release-failed", "release-quiet"];
  const digest = { items: [...kinds.map((k, i) => item(k, i + 1, `p${i}`)), item("deploy-failed", 9, "site")] };
  const listed = needsYouItems(digest);
  assert.deepEqual(listed.map((i) => i.kind), ["deploy-failed", "release-quiet", "release-failed", "release-held", "release-request", "release-ready"]);
  assert.ok(listed.filter(isReleaseItem).every((i) => i.href.endsWith("/releases")));
  assert.equal(needsYouTitle(0, 1, false, 5), "1 deploy item and 5 release items waiting on you.");
  assert.equal(needsYouTitle(1, 0, false, 1), "The 1 session waiting on you, and 1 release item.");
});

test("a project's own Setup chat joins only for its proposal: its other items stay with its project", () => {
  const playbook = { projectId: "prj_1", label: "Project setup", hash: "sha256:x", branch: "sova/setup-1", target: "main", proposes: "pipeline" as const };
  const d = digest([{ ...item("setup", "act", "playbook-review", 20, "Project setup: merge sova/setup-1 into main"), playbook }, item("setup", "act", "error", 30, "Connection error."), item("build", "act", "error", 10, "boom")]);
  const rows = needsYouRows(d, [session("a")], [session("setup"), session("build")]);
  assert.deepEqual(rows.map((r) => r.session.id), ["setup"], "the build's failure alone doesn't list it");
  assert.deepEqual(rows[0]!.playbook, playbook);
  assert.deepEqual(rows[0]!.details, ["Project setup: merge sova/setup-1 into main"], "the failed turn stays with its project");
  assert.equal(rows[0]!.kind, "playbook-review");
});

test("a press hides a chat's listed items ahead of the server; a newer item, or no press, shows them; project items never go", () => {
  const d: AttentionDigest = { ...digest([item("a", "act", "error", 10, "boom"), item("b", "act", "error", 20, "boom"), { ...item("p", "act", "deploy-failed", 5, "x"), path: "" }, { ...item("a", "decide", "finished", 11, "done") }]) };
  assert.equal(withPressedDismissals(d, new Map()), d, "no press: the same digest");
  const hidden = withPressedDismissals(d, new Map([["/s/a.jsonl", 10]]))!;
  assert.deepEqual(hidden.items.map((i) => `${i.id}:${i.kind}`), ["b:error", "p:deploy-failed", "a:finished"]);
  assert.deepEqual(hidden.dismissed, { "/s/a.jsonl": 10 });
  assert.deepEqual(needsYouRows(hidden, ["a", "b"].map(session)).map((r) => r.session.id), ["b"]);
  const newer = withPressedDismissals(d, new Map([["/s/a.jsonl", 9]]))!;
  assert.ok(newer.items.some((i) => i.id === "a" && i.kind === "error"), "newer than the press: it stays");
  assert.equal(newer.dismissed?.["/s/a.jsonl"], undefined);
});

test("a row's since is the wire's newest listed item when the digest's cap cut it, or the row would send a time that ends its own dismissal", () => {
  const items = [item("a", "act", "error", 100, "boom")];
  assert.equal(needsYouRows({ items, newestListed: { "/s/a.jsonl": 900 } }, [session("a")])[0]!.since, 900);
  assert.equal(needsYouRows({ items }, [session("a")])[0]!.since, 100, "an older server's digest: the items' own");
});
