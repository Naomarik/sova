import assert from "node:assert/strict";
import { test } from "node:test";
import { MB, MESSAGES_CAP, PHOTO_DEFAULTS } from "../../shared/baton";
import { boxValue, setBatonDraft, setBatonSaved, type BatonDraft } from "./baton-settings-draft";
import { dirtyForms, invalidForms, resetAllDrafts, saveAllDrafts } from "./settings-draft";

test("a typed message limit: whole numbers within the shared bounds only", () => {
  const limit = (t: string) => boxValue(form({ messagesMax: t }), "messagesMax");
  assert.equal(limit("60"), 60);
  assert.equal(limit(" 1 "), 1);
  assert.equal(limit(String(MESSAGES_CAP)), MESSAGES_CAP);
  for (const bad of ["", "0", "-5", "2.5", "1e2", "abc", String(MESSAGES_CAP + 1)]) assert.equal(limit(bad), null, bad);
});

const form = (patch: Partial<BatonDraft> = {}): BatonDraft => ({
  messagesMax: "60",
  photosOn: true,
  perMessage: "4",
  mb: "5",
  perConversation: "40",
  fileMb: "25",
  assistant: null,
  ...patch,
});

test("the limit saves from the dialog's footer: a dirty edit is listed, an invalid one holds Save and is named", async () => {
  setBatonSaved({ messagesMax: 60, photos: { ...PHOTO_DEFAULTS }, files: { maxBytes: 25 * MB } });
  setBatonDraft(form({ messagesMax: "45" }));
  assert.deepEqual(dirtyForms().map((f) => f.label), ["Hand-off defaults"]);
  assert.deepEqual(invalidForms(), []);
  setBatonDraft(form({ messagesMax: "0" }));
  assert.equal(invalidForms()[0]?.problem(), "Hand-off defaults: Message limit must be a whole number from 1 to 1,000.");
  assert.deepEqual(await saveAllDrafts(), { saved: [], failed: [] }, "nothing is written while a dirty form is invalid");
  resetAllDrafts();
  assert.deepEqual(dirtyForms(), []);
});

test("photo limits: the saved settings read back as the form, and a number outside its range holds Save", async () => {
  setBatonSaved({ messagesMax: 60, photos: { enabled: true, perMessage: 4, maxBytes: 5 * MB, perConversation: 40 }, files: { maxBytes: 25 * MB } });
  setBatonDraft(form());
  assert.deepEqual(dirtyForms(), [], "the defaults read back unchanged");
  setBatonDraft(form({ photosOn: false }));
  assert.deepEqual(dirtyForms().map((f) => f.label), ["Hand-off defaults"]);
  for (const [bad, said] of [
    [{ perMessage: "9" }, "Photos per message must be a whole number from 1 to 8."],
    [{ mb: "0" }, "Largest photo (MB) must be a whole number from 1 to 10."],
    [{ mb: "11" }, "Largest photo (MB) must be a whole number from 1 to 10."],
    [{ perConversation: "201" }, "Photos per conversation must be a whole number from 1 to 200."],
    [{ perMessage: "2.5" }, "Photos per message must be a whole number from 1 to 8."],
  ] as const) {
    setBatonDraft(form(bad));
    assert.equal(invalidForms()[0]?.problem(), `Hand-off defaults: ${said}`, JSON.stringify(bad));
  }
  resetAllDrafts();
});

test("the largest file (§app.baton/files): reads back as the form, and outside 1–25 MB holds Save", () => {
  setBatonSaved({ messagesMax: 60, photos: { ...PHOTO_DEFAULTS }, files: { maxBytes: 25 * MB } });
  setBatonDraft(form());
  assert.deepEqual(dirtyForms(), [], "25 MB reads back unchanged");
  setBatonDraft(form({ fileMb: "10" }));
  assert.deepEqual(dirtyForms().map((f) => f.label), ["Hand-off defaults"]);
  for (const bad of ["0", "26", "2.5", ""]) {
    setBatonDraft(form({ fileMb: bad }));
    assert.equal(invalidForms()[0]?.problem(), "Hand-off defaults: Largest file (MB) must be a whole number from 1 to 25.", bad);
  }
  resetAllDrafts();
});

test("the Project Assistant's default (§app.project-assistant/models): a saved one reads back without its price, and a new pick or level is a dirty edit", () => {
  setBatonSaved({ messagesMax: 60, photos: { ...PHOTO_DEFAULTS }, files: { maxBytes: 25 * MB }, assistant: { model: "zai/glm-5.3", thinking: "high", price: { input: 1, output: 2 } } });
  setBatonDraft(form({ assistant: { model: "zai/glm-5.3", thinking: "high" } }));
  assert.deepEqual(dirtyForms(), [], "the saved default reads back unchanged");
  setBatonDraft(form({ assistant: { model: "zai/glm-5.3", thinking: "low" } }));
  assert.deepEqual(dirtyForms().map((f) => f.label), ["Hand-off defaults"], "another thinking level is a change");
  setBatonDraft(form({ assistant: { model: "zai/glm-5.3" } }));
  assert.deepEqual(dirtyForms().map((f) => f.label), ["Hand-off defaults"], "no level is not the saved level");
  resetAllDrafts();
});
