import assert from "node:assert/strict";
import { test } from "node:test";
import type { NamedChange } from "../../shared/orgs";
import { normalizeCaps } from "../../shared/profiles";
import { groupChanges, orgHoursChangeLine, orgHoursRevert, revertible, valueText, writerWord } from "./profile-changes";
import { flippedBoard } from "./profiles";

const ch = (at: string, personId: string, field: NamedChange["field"], to: unknown, kind: NamedChange["by"]["kind"] = "operator", extra: Partial<NamedChange> = {}): NamedChange => ({
  at,
  personId,
  name: personId === "p_1" ? "Bob" : "Tony",
  field,
  from: null,
  to,
  by: { kind },
  ...extra,
});

test("values read as words", () => {
  assert.equal(valueText("contact", { email: "b@x.io", phone: "" }), "email b@x.io");
  assert.equal(valueText("referral", { why: "Runs the bank portal.", referredBy: "p_2" }), "Runs the bank portal.");
  assert.equal(valueText("competence", { SQL: { level: 3, n: 1 } }), "SQL 3/5");
  assert.equal(valueText("skills", []), "—");
  assert.equal(valueText("decides", ["invoicing", "bank"]), "invoicing, bank");
  assert.equal(valueText("voice", null), "—");
});

test("one act is one group; another person, writer or a gap starts a new one", () => {
  const feed = [
    ch("2026-09-26T10:00:03.000Z", "p_1", "status", "active"),
    ch("2026-09-26T09:50:02.002Z", "p_1", "role", "IT", "referral", { by: { kind: "referral", sessionId: "s1" } }),
    ch("2026-09-26T09:50:02.001Z", "p_1", "status", "proposed", "referral", { by: { kind: "referral", sessionId: "s1" } }),
    ch("2026-09-26T09:50:02.000Z", "p_1", "name", "Bob", "referral", { by: { kind: "referral", sessionId: "s1" } }),
    ch("2026-09-26T09:40:00.000Z", "p_2", "voice", "Brief.", "wrapup"),
    ch("2026-09-26T09:30:00.000Z", "p_2", "skills", ["SQL"], "wrapup"),
  ];
  const g = groupChanges(feed);
  assert.deepEqual(g.map((x) => [x.name, x.by.kind, x.changes.length, x.added]), [
    ["Bob", "operator", 1, false],
    ["Bob", "referral", 3, true],
    ["Tony", "wrapup", 1, false],
    ["Tony", "wrapup", 1, false],
  ]);
});

test("a revert is never folded into the act it undoes", () => {
  const g = groupChanges([ch("2026-09-26T10:00:00.500Z", "p_2", "voice", "Old.", "operator", { revertOf: "x" }), ch("2026-09-26T10:00:00.000Z", "p_2", "role", "Eng")]);
  assert.equal(g.length, 2);
});

test("the creating name line and undone changes can't be reverted; the rest can", () => {
  const undone = new Set(["b"]);
  assert.equal(revertible({ field: "name", from: null, at: "a" }, undone), false);
  assert.equal(revertible({ field: "name", from: "Bobby", at: "c" }, undone), true);
  assert.equal(revertible({ field: "voice", from: null, at: "b" }, undone), false);
  assert.equal(revertible({ field: "voice", from: null, at: "d" }, undone), true);
});

test("the writer word: you, via the Overseer, only for the operator's change made through it (§app.overseer/org-attribution)", () => {
  assert.equal(writerWord({ kind: "operator" }), "you");
  assert.equal(writerWord({ kind: "operator", via: "overseer" }), "you, via the Overseer");
  assert.equal(writerWord({ kind: "overseer" }), "overseer");
  assert.equal(writerWord({ kind: "wrapup" }), "wrap-up");
  const via = { kind: "operator" as const, via: "overseer" as const };
  const groups = groupChanges([ch("2026-09-28T10:00:01.000Z", "p1", "role", "a", "operator", { by: via }), ch("2026-09-28T10:00:00.000Z", "p1", "skills", ["b"], "operator")]);
  assert.equal(groups.length, 2, "the user's own change and one via the Overseer are separate acts");
});

test("valueText: working hours read as the Hours row does; a zone as itself; cleared as a dash (r7)", async () => {
  const { valueText } = await import("./profile-changes");
  assert.equal(valueText("hours", { days: [1, 2, 3, 4, 5], from: "09:00", to: "17:00" }), "Mon–Fri 09:00–17:00");
  assert.equal(valueText("hours", null), "—");
  assert.equal(valueText("tz", "Europe/Istanbul"), "Europe/Istanbul");
  assert.equal(valueText("tz", ""), "—");
});

test("r13: a company-hours history line says the field and both values in words", () => {
  assert.equal(orgHoursChangeLine({ field: "tz", from: "", to: "Europe/Istanbul" }), "Time zone: — → Europe/Istanbul");
  assert.equal(orgHoursChangeLine({ field: "hours", from: { days: [1, 2, 3, 4, 5], from: "09:00", to: "17:00" }, to: null }), "Hours: Mon–Fri 09:00–17:00 → —");
});

test("r13: a company-hours line reverts unless its field changed since (C6) or the value is already back", () => {
  const h9 = { days: [1, 2, 3, 4, 5], from: "09:00", to: "17:00" };
  const h10 = { days: [1, 2, 3, 4, 5], from: "10:00", to: "18:00" };
  const history = [
    { at: "t3", field: "hours" as const, from: h9, to: h10 },
    { at: "t2", field: "tz" as const, from: "", to: "Europe/Istanbul" },
    { at: "t1", field: "hours" as const, from: null, to: h9 },
  ];
  const now = { tz: "Europe/Istanbul", hours: h10 };
  assert.deepEqual(orgHoursRevert(history[0]!, history, now), { ok: true });
  assert.deepEqual(orgHoursRevert(history[1]!, history, now), { ok: true }, "a newer hours line doesn't block a zone line");
  assert.deepEqual(orgHoursRevert(history[2]!, history, now), { ok: false, why: "The company's working hours have changed since then, so reverting this would undo a later change. Revert the latest change instead." });
  assert.deepEqual(orgHoursRevert(history[0]!, history, { tz: "Europe/Istanbul", hours: h9 }), { ok: false, why: "The hours are already these." });
  assert.deepEqual(orgHoursRevert(history[1]!, history, { hours: h10 }), { ok: false, why: "The time zone is already this." });
  assert.equal(orgHoursChangeLine({ field: "tz", from: "Europe/Istanbul", to: "", revertOf: "t2" }), "Reverted. Time zone: Europe/Istanbul → —");
});


test("the Custom board's switches: Workers & teams follow the one rule, over a run of flips, and other tools only themselves", () => {
  type Cap = Parameters<typeof flippedBoard>[1];
  /** The board after each flip (+ on, - off), from the profile's own, with the person's own switch carried as the page carries it. */
  const run = (profile: string[], flips: string[]) => {
    let b: Parameters<typeof flippedBoard>[0] = normalizeCaps(profile, []);
    for (const f of flips) b = flippedBoard(b, f.slice(1) as Cap, f[0] === "+", { remove: profile });
    return b.remove;
  };
  assert.deepEqual(run([], ["-web"]), ["workers", "web"], "taken off with it");
  assert.deepEqual(run([], ["-web", "+web"]), []);
  assert.deepEqual(run([], ["-web", "-edit", "+web"]), ["edit", "workers"], "another of the five still off");
  // MCP Servers neither takes them nor brings them back.
  assert.deepEqual(run([], ["-mcp"]), ["mcp"]);
  assert.deepEqual(run([], ["-workers", "-mcp", "+mcp"]), ["workers"]);
  assert.deepEqual(run([], ["-web", "-mcp", "+web"]), ["mcp"]);
  // A profile with all five on and them off: off again after an undo, unless the person switched them on.
  assert.deepEqual(run(["workers"], ["-web", "+web"]), ["workers"]);
  assert.deepEqual(run(["workers"], ["+workers", "-web", "+web"]), []);
  // Switched off by hand where the profile has them on.
  assert.deepEqual(run([], ["-workers", "-web", "+web"]), ["workers"]);
  // A profile with one of the five off: they come on with it, listed as removed or not, unless switched off by hand since.
  for (const p of [["shell"], ["shell", "workers"]]) {
    assert.deepEqual(run(p, ["+shell"]), []);
    assert.deepEqual(run(p, ["+shell", "-workers", "-shell", "+shell"]), ["workers"]);
  }
  // Powers: their own, and Read other sessions takes the two that need it.
  assert.deepEqual(flippedBoard({ remove: [], grant: [] }, "sessions.message", true, null).grant, ["sessions.read", "sessions.message"]);
  assert.deepEqual(flippedBoard({ remove: ["web", "workers"], grant: ["sessions.read", "sessions.all"] }, "sessions.read", false, null), { remove: ["workers", "web"], grant: [] });
});

test("undoing a Custom edit gives the picked profile's own board, whichever tools were off and in whatever order", () => {
  const FIVE = ["shell", "edit", "web", "worktrees", "timers"] as const;
  type Cap = Parameters<typeof flippedBoard>[1];
  type Board = Parameters<typeof flippedBoard>[0];
  const orders: Cap[][] = [...FIVE.map((t) => [t]), ...FIVE.flatMap((a) => FIVE.filter((b) => b !== a).map((b) => [a, b])), [...FIVE]];
  /** Flip on the page, or on one just reloaded: it knows only what the server's message says, the board, the profile and the hand switch. */
  const flip = (b: Board, cap: Cap, on: boolean, profile: { remove: string[] } | null) => flippedBoard(JSON.parse(JSON.stringify(b)) as Board, cap, on, profile && (JSON.parse(JSON.stringify(profile)) as typeof profile));
  for (const own of [[], ["workers"]])
    for (const mcp of [[], ["mcp"]])
      for (const profile of [{ remove: normalizeCaps([...own, ...mcp], []).remove }, ...(own.length || mcp.length ? [] : [null])])
        for (const hand of [undefined, "on", "off"] as const)
          for (const off of orders)
            for (const back of [off, [...off].reverse()]) {
              const when = `${profile ? `profile without ${profile.remove.join() || "nothing"}` : "no profile"}; by hand ${hand ?? "never"}; off ${off.join()}; on ${back.join()}`;
              let b: Board = { remove: profile?.remove ?? [], grant: [] };
              const has = () => !b.remove.includes("workers");
              if (hand && has() !== (hand === "on")) b = flip(b, "workers", hand === "on", profile);
              else if (hand) for (const on of [!has(), has()]) b = flip(b, "workers", on, profile); // there and back: still their choice
              for (const t of off) {
                b = flip(b, t, false, profile);
                assert.ok(!has(), `${when}: off while ${t} is`);
              }
              for (const t of back) {
                assert.ok(!has(), `${when}: off until the last is back`);
                b = flip(b, t, true, profile);
              }
              const want = hand ? hand === "on" : !own.length;
              assert.deepEqual(b.remove, normalizeCaps([...(want ? [] : ["workers"]), ...mcp], []).remove, when);
            }
});
