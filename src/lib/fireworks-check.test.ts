// What Settings says about Fireworks' models (§app.fireworks-provider/check-line, /settings-group): every state's
// words, the counts, the lists without switches and the New marks.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FireworksCheckStatus, FireworksModelState } from "../../shared/protocol";
import { awaitingFirstCheck, checkNowBlocked, countsWords, fireworksLine, keptNote, newFireworksRefs, reasonText, refusedModels, unansweredModels, usesNone, warnsNoModels } from "./fireworks-check";
import { clockTime } from "./format";
import { NEW_FOR_MS } from "./model-check";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = 30 * DAY;
const model = (slug: string, state: FireworksModelState["state"], over: Partial<FireworksModelState> = {}): FireworksModelState => ({ ref: `fireworks/accounts/fireworks/models/${slug}`, name: slug, state, ...over });
const many = (n: number, state: FireworksModelState["state"]) => Array.from({ length: n }, (_, i) => model(`${state}-${i}`, state));
const status = (over: Partial<FireworksCheckStatus> = {}): FireworksCheckStatus => ({ provider: "fireworks", enabled: true, checking: false, hasKey: true, models: [], ...over });
const checked = (models: FireworksModelState[], over: Partial<FireworksCheckStatus> = {}) => status({ checkedAt: NOW - 2 * HOUR, last: { at: NOW - 2 * HOUR, ok: true }, models, ...over });
const limited = [...many(10, "usable"), ...many(11, "refused")];
const retryAt = NOW + 55 * MIN;
const failed = { at: NOW - 5 * MIN, ok: false, error: "couldn't reach Fireworks.", retryAt };

test("the line: each state in its own words", () => {
  const cases: [string, FireworksCheckStatus, string][] = [
    ["no key", status({ hasKey: false }), "No key yet."],
    ["first check running", status({ checking: true }), "Not checked yet. Checking which models this key can use…"],
    ["a later check running", checked(limited, { checking: true }), "Checking…"],
    ["no check yet", status(), "Not checked yet. No Fireworks models are offered until the first check."],
    ["first check failed", status({ last: failed }), `Not checked yet. The check failed 5 minutes ago: couldn't reach Fireworks. Retrying at ${clockTime(retryAt)}. No Fireworks models are offered until one succeeds.`],
    ["limited key", checked(limited), "Checked 2 hours ago · 10 available, 11 not available with this key"],
    ["full key", checked(many(21, "usable")), "Checked 2 hours ago · 21 available"],
    ["one unanswered", checked([...limited, model("x", "unknown")]), "Checked 2 hours ago · 10 available, 11 not available with this key, 1 couldn't be checked"],
    ["nothing usable", checked(many(11, "refused")), "Checked 2 hours ago · This key can use no models"],
    ["nothing usable, 2 unanswered", checked([...many(11, "refused"), ...many(2, "unknown")]), "Checked 2 hours ago · 0 available, 11 not available with this key, 2 couldn't be checked"],
    ["a later check failed", checked(limited, { checkedAt: NOW - 2 * DAY, last: failed }), `Last check failed 5 minutes ago: couldn't reach Fireworks. Retrying at ${clockTime(retryAt)}. Still using the list from 2 days ago.`],
    ["checks off, never checked", status({ enabled: false }), "Not checked yet. Model checks are off on this server, so no Fireworks models are offered."],
    ["checks off, list kept", checked(limited, { enabled: false, checkedAt: NOW - 3 * DAY }), "Model checks are off on this server. Last checked 3 days ago · 10 available, 11 not available with this key"],
  ];
  for (const [name, s, text] of cases) assert.equal(fireworksLine(s, NOW), text, name);
  assert.equal(new Set(cases.map(([, , t]) => t)).size, cases.length, "no two states read the same");
  assert.equal(fireworksLine(checked(limited), NOW, true), "Checking…", "this page's own Check Now");
});

test("until the first check succeeds the line starts Not checked yet, whatever else is so", () => {
  for (const enabled of [true, false])
    for (const checking of [true, false])
      for (const last of [undefined, failed]) assert.match(fireworksLine(status({ enabled, checking, last }), NOW), /^Not checked yet\./);
});

test("a model that kept its state counts where it was, and as one that couldn't be checked", () => {
  assert.equal(countsWords([model("a", "usable", { kept: true }), model("b", "refused", { kept: true }), model("c", "unknown")]), "1 available, 1 not available with this key, 3 couldn't be checked");
  assert.equal(keptNote(model("a", "usable", { kept: true })), "Couldn't be checked last time, so it stays as it was.");
  assert.equal(keptNote(model("a", "usable")), undefined);
});

test("a key can use nothing only once every model got an answer", () => {
  assert.equal(usesNone(checked(many(3, "refused"))), true);
  assert.equal(usesNone(checked([...many(3, "refused"), model("x", "unknown")])), false);
  assert.equal(usesNone(checked(limited)), false);
  assert.equal(usesNone(status()), false, "never checked");
  assert.equal(usesNone(undefined), false);
});

test("the tab warns that the key can use nothing only while Fireworks recognizes the key", () => {
  const none = checked(many(3, "refused"));
  assert.equal(warnsNoModels(none), true);
  assert.equal(warnsNoModels({ ...none, last: failed }), true, "Fireworks out of reach since: the key is still the one it accepted");
  assert.equal(warnsNoModels({ ...none, last: failed, keyRefused: true }), false, "a 401 since: the banner would say Fireworks accepts the key");
  assert.equal(warnsNoModels(checked(limited)), false);
});

test("a command key reads as one at once: never as checking or waiting for a check, and Check Now is off", () => {
  const s = { ...status(), commandKey: true as const };
  for (const asking of [true, false]) for (const enabled of [true, false]) assert.equal(fireworksLine({ ...s, enabled }, NOW, asking), "A command key isn't checked, so no Fireworks models are offered with it.");
  assert.equal(awaitingFirstCheck(s), false, "no check is due, so nothing polls for one");
  assert.equal(checkNowBlocked(s), "A command key isn't checked");
});

test("the rows without switches: Fireworks' reason as given, or why there was no answer", () => {
  const s = checked([model("a", "usable"), model("b", "refused", { reason: "Region not allowed." }), model("c", "unknown", { reason: "Fireworks was busy" })]);
  assert.deepEqual(refusedModels(s).map((m) => m.name), ["b"]);
  assert.deepEqual(unansweredModels(s).map((m) => m.name), ["c"]);
  assert.equal(reasonText(s.models[1]!), "Region not allowed.");
  assert.equal(reasonText({ ...s.models[1]!, kept: true }), "Region not allowed. Couldn't be checked last time, so it stays as it was.");
  assert.equal(reasonText(s.models[2]!), "Fireworks was busy. Not offered until Fireworks answers.");
  assert.equal(reasonText(model("d", "refused")), "Fireworks gave no reason.");
});

test("New for a week, on usable models only, and never on a key's first check", () => {
  const s = checked([model("a", "usable", { firstSeenAt: NOW - NEW_FOR_MS + 1 }), model("b", "usable", { firstSeenAt: NOW - NEW_FOR_MS }), model("c", "usable"), model("d", "refused", { firstSeenAt: NOW })]);
  assert.deepEqual([...newFireworksRefs(s, NOW)], [s.models[0]!.ref]);
});

test("Check Now is off with checks off or no key; a key no check has spoken of awaits its first", () => {
  assert.equal(checkNowBlocked(status()), null);
  assert.match(checkNowBlocked(status({ enabled: false }))!, /off on this server/);
  assert.match(checkNowBlocked(status({ hasKey: false }))!, /Add a Fireworks key/);
  assert.equal(awaitingFirstCheck(status()), true);
  for (const s of [status({ hasKey: false }), status({ enabled: false }), status({ last: failed }), checked(limited)]) assert.equal(awaitingFirstCheck(s), false);
});
