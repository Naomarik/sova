// Settings → Public links' forms as the app makes them (src/lib/public-links-draft.ts): over the page's transport (a
// stubbed fetch here), each answer of the setting's route reaches what the app knows (publicLinksInfo: the Mesh card's
// chip, Sharing-off, the screen's facts), and the setting read outside the forms (loadPublicLinks: the app's start, a
// feed gap, the page event) reads an open form again, which keeps its edits.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PublicLinksFile, PublicLinksInfo } from "../../shared/public-links";

let file: PublicLinksFile = { version: 1, route: "quick" };
const gets: string[] = [];
globalThis.fetch = (async (path: string, init?: RequestInit) => {
  if (init?.method === "PUT") file = { ...file, ...JSON.parse(String(init.body)) };
  else gets.push(String(path));
  const body: PublicLinksInfo = { file, share: { state: "off", source: "quick", publicUrl: null }, pinnedByEnv: [], account: { hasToken: false } };
  return Response.json(String(path).includes("visitor") ? { logVisitors: false, forwardIp: false } : body);
}) as typeof fetch;

const { publicLinksForm } = await import("./public-links-draft");
const { loadPublicLinks, publicLinksInfo } = await import("./public-links");

test("each answer of the forms' route is what the app knows; a read outside them re-reads an open form, which keeps its edits", async () => {
  assert.equal(publicLinksInfo(), null);
  await loadPublicLinks();
  assert.equal(gets.length, 1, "a form never read stays unread");
  await publicLinksForm.load();
  assert.equal(publicLinksInfo()?.file.route, "quick", "the form's read reached the app");
  publicLinksForm.field("public-links.route").pick({ via: { nodeId: "n9" } });
  file = { ...file, ingressPort: 4900 };
  gets.length = 0;
  await loadPublicLinks();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(gets, ["/api/public-links", "/api/public-links"], "the app's read, then the open form's");
  assert.equal(publicLinksForm.field("public-links.ingress-port").saved(), 4900, "the form follows the new answer");
  assert.deepEqual(publicLinksForm.field("public-links.route").value(), { via: { nodeId: "n9" } }, "and keeps its edit");
  await publicLinksForm.save();
  assert.deepEqual(publicLinksInfo()?.file.route, { via: { nodeId: "n9" } }, "the save's answer reached the app");
});
