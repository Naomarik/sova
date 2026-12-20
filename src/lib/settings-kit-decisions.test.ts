// Settings → Decisions' staged form (src/lib/settings-forms/decisions.ts) over a fake server of its route: what it
// reads, the whole file it writes (retired tags kept, reconcile named), the server's refusal and notes. The page and
// its views are checked by the generated R1 render test (src/lib/settings-kit-r1-decisions.test.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DecisionSaveResult, DecisionSettings, DecisionSettingsInfo } from "../../shared/protocol";
import { RECONCILE_DEFAULT } from "../../shared/decisions";
import { clearDecisionWarnings, DECISIONS_FORM, DECISIONS_KEY_FORM, decisionWarnings } from "./settings-forms/decisions";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import type { Transport } from "../../shared/settings-kit";

const defaults = (): DecisionSettings => ({
  version: 1,
  jev: { enabled: true },
  fallback: null,
  features: { attention: false, tags: false },
  exclusions: [],
  neverSendTui: false,
});

/** The route: GET answers the stored file as its owner reads it; PUT stores the body whole and answers its warnings. */
function server(init: Partial<DecisionSettings> = {}) {
  const s = {
    doc: { ...defaults(), ...init } as DecisionSettings,
    puts: [] as DecisionSettings[],
    warnings: [] as string[],
    fail: null as null | { status: number; error: string },
  };
  const info = (): DecisionSettingsInfo => ({
    settings: s.doc,
    defaults: defaults(),
    key: { present: false, status: "absent" },
    chain: { ready: false, providers: [] },
    suggestions: [],
    backends: [{ id: "claude-code", label: "Claude Code", efforts: ["low", "high"] }],
    file: "/tmp/decisions.json",
  });
  const t: Transport = async (path, req) => {
    if (path !== "/api/settings/decisions") return new Response("no route", { status: 404 });
    if (req?.method === "PUT") {
      const body = JSON.parse(String(req.body)) as DecisionSettings;
      s.puts.push(body);
      if (s.fail) return Response.json({ error: s.fail.error }, { status: s.fail.status });
      s.doc = body;
      return Response.json({ ...info(), warnings: s.warnings } satisfies DecisionSaveResult);
    }
    return Response.json(info());
  };
  return { s, t };
}

async function loaded(init?: Partial<DecisionSettings>) {
  const { s, t } = server(init);
  const form = createForm(DECISIONS_FORM, t, plainCells);
  await form.load();
  return { s, form };
}

test("one staged form: reads every stored value, including the reconcile default and a retired tags value", async () => {
  const { form } = await loaded({ features: { attention: true, tags: true }, exclusions: ["~/work"], neverSendTui: true });
  assert.equal(form.field("decisions.jev").value(), true);
  assert.equal(form.field("decisions.fallback").value(), null);
  assert.equal(form.field("decisions.attention").value(), true);
  assert.equal(form.field("decisions.reconcile").value(), RECONCILE_DEFAULT);
  assert.equal(form.field("decisions.message-labels").value(), false);
  assert.equal(form.field("decisions.never-send-tui").value(), true);
  assert.deepEqual(form.field("decisions.exclusions").value(), ["~/work"]);
});

test("saving writes the whole decisions file, keeping the retired tags value and naming reconcile", async () => {
  const { s, form } = await loaded({ features: { attention: false, tags: true } });
  form.field("decisions.attention").pick(true);
  form.field("decisions.message-labels").pick(true);
  form.field("decisions.exclusions").pick(["/srv/a", "~/b"]);
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.puts, [
    {
      version: 1,
      jev: { enabled: true },
      fallback: null,
      features: { attention: true, tags: true, reconcile: true, messageLabels: true },
      exclusions: ["/srv/a", "~/b"],
      neverSendTui: false,
    },
  ]);
  assert.ok(!form.dirty());
});

test("messageLabels is left out while off; the server's notes split by section: features under the switches, the rest the form's save notes", async () => {
  const { s, form } = await loaded({ features: { attention: true, tags: false, reconcile: false, messageLabels: true } });
  const featureNote = "Nothing can answer. The features stay unavailable and send nothing until one is.";
  s.warnings = [featureNote, "Open chats pick it up at their next message."];
  form.field("decisions.message-labels").pick(false);
  const out = await form.save();
  assert.equal(out.status, "saved");
  assert.deepEqual(out.status === "saved" && out.notes, ["Open chats pick it up at their next message."], "notes that name no section stay the form's save notes (DEC-006)");
  assert.deepEqual(decisionWarnings().features, [featureNote], "the features' note is placed under the switches (DEC-037)");
  assert.equal("messageLabels" in s.puts[0]!.features, false, "off is absent, as the file keeps it");
  assert.equal(s.puts[0]!.features.reconcile, false, "reconcile off is written as false, not dropped");
});

test("a refusal keeps the edits in the server's words; a save with nothing changed writes nothing", async () => {
  const { s, form } = await loaded();
  assert.deepEqual(await form.save(), { status: "skipped", why: "clean" });
  assert.deepEqual(s.puts, []);
  s.fail = { status: 400, error: "fallback: effort must be one of low, medium, high" };
  form.field("decisions.never-send-tui").pick(true);
  const out = await form.save();
  assert.deepEqual(out, { status: "refused", message: s.fail.error, partial: false, http: 400 });
  assert.deepEqual(form.error(), { message: s.fail.error, partial: false });
  assert.ok(form.dirty(), "the edit waits");
  assert.equal(form.field("decisions.never-send-tui").saved(), false, "a refusal takes nothing");
});

test("a fallback the screen can't save yet holds Save in today's sentences; None is complete at once", async () => {
  const { form } = await loaded();
  const problem = () => (form.problem() ?? "").split(": ").slice(1).join(": ");
  form.field("decisions.fallback").pick({ backend: "claude-code", model: "", effort: "low" });
  assert.equal(problem(), "Choose a fallback model.");
  form.field("decisions.fallback").pick({ backend: "claude-code", model: "claude-sonnet-5-5", effort: "" });
  assert.equal(problem(), "Choose an effort for the fallback model.");
  assert.deepEqual(await form.save(), { status: "skipped", why: "invalid" });
  form.field("decisions.fallback").pick({ backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" });
  assert.equal(form.problem(), null);
  form.field("decisions.fallback").pick(null);
  assert.equal(form.problem(), null);
});

test("a reread keeps an edited field and takes the newer choices for the rest (DEC-041)", async () => {
  const { s, form } = await loaded({ features: { attention: false, tags: false } });
  form.field("decisions.attention").pick(true);
  s.doc = { ...s.doc, neverSendTui: true, features: { ...s.doc.features, messageLabels: true } };
  await form.load();
  assert.equal(form.field("decisions.attention").value(), true, "the edit stays");
  assert.equal(form.field("decisions.never-send-tui").value(), true, "an untouched field follows the file");
  assert.equal(form.field("decisions.message-labels").value(), true, "so does another");
});

/** The key's own route: GET answers the settings info and PUT answers accepted, rejected (422) or refused. */
function keyServer(reply: "ok" | { status: number; body: unknown }) {
  const state = { puts: [] as unknown[], readFails: false };
  const t: Transport = async (path, req) => {
    if (path !== "/api/settings/decisions" && path !== "/api/settings/decisions/key") return new Response("no route", { status: 404 });
    if (state.readFails && !req?.method) return Response.json({ error: "boom" }, { status: 500 });
    if (path === "/api/settings/decisions/key" && req?.method === "PUT") {
      state.puts.push(JSON.parse(String(req.body)));
      if (reply === "ok") return Response.json({ present: true, last4: "abcd", source: "file", status: "ok" });
      return Response.json(reply.body, { status: reply.status });
    }
    return Response.json({
      settings: defaults(),
      defaults: defaults(),
      key: { present: false, status: "absent" },
      chain: { ready: false, providers: [] },
      suggestions: [],
      backends: [],
      file: "/tmp/decisions.json",
    } satisfies DecisionSettingsInfo);
  };
  return { state, t };
}

test("the key form: never reads a key back, trims and stores it; a key Jev rejects is refused in the screen's words", async () => {
  const { state, t } = keyServer("ok");
  const form = createForm(DECISIONS_KEY_FORM, t, plainCells, { available: () => true });
  await form.load();
  assert.equal(form.field("decisions.jev-key").value(), "");
  form.field("decisions.jev-key").input("  proof-key-aaaaaaaaaaaaaaaa  ");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(state.puts, [{ key: "proof-key-aaaaaaaaaaaaaaaa" }]);
  assert.equal(form.field("decisions.jev-key").text(), "", "the key is never shown again after it saves");

  const rejected = keyServer({ status: 422, body: { present: false, status: "rejected", message: "That key was revoked." } });
  const second = createForm(DECISIONS_KEY_FORM, rejected.t, plainCells, { available: () => true });
  await second.load();
  second.field("decisions.jev-key").input("proof-key-bbbbbbbbbbbbbbbb");
  const out = await second.save();
  assert.deepEqual(out, { status: "refused", message: "Jev didn't accept that key, so it wasn't saved. That key was revoked.", partial: false, http: 422 });
  assert.deepEqual(second.error(), { message: "Jev didn't accept that key, so it wasn't saved. That key was revoked.", partial: false });

  // A key that fails the box's own rule (JEV_KEY_RULE, declared on decisions.jev-key) is never sent; the box says why.
  const short = keyServer({ status: 400, body: { error: "That doesn't look like a Jev key." } });
  const third = createForm(DECISIONS_KEY_FORM, short.t, plainCells, { available: () => true });
  await third.load();
  third.field("decisions.jev-key").input("short");
  assert.equal(third.field("decisions.jev-key").problem(), "That doesn't look like a Jev key.");
  assert.deepEqual(await third.save(), { status: "skipped", why: "invalid" });
  assert.deepEqual(short.state.puts, [], "an invalid key is never sent");

  // A key the box takes and the server refuses answers in the server's words, then "The key wasn't saved." (DEC-016).
  const refusedServer = keyServer({ status: 400, body: { error: "Paste a key." } });
  const fourth = createForm(DECISIONS_KEY_FORM, refusedServer.t, plainCells, { available: () => true });
  await fourth.load();
  fourth.field("decisions.jev-key").input("proof-key-cccccccccccccccc");
  const refused = await fourth.save();
  assert.equal(refused.status, "refused");
  assert.equal(refused.status === "refused" && refused.message, "Paste a key. The key wasn't saved.");
});
