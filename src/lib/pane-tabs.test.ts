import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { extTabId } from "./ext-tab-id";
import { keptTab, openingTab, type PaneTab, TABS, tabName } from "./pane-tabs";

describe("the session pane's tabs", () => {
  test("the strip, in order, has no Skills", () => {
    assert.deepEqual(TABS.map((t) => t.label), ["Session", "Timeline", "Agents", "Usage", "Time Spent", "Context", "Spec", "Gallery"]);
  });

  test("a kept tab the strip has opens; a kept Skills falls back to the pane's opening tab, whichever that is", () => {
    assert.equal(openingTab("context", "session"), "context");
    assert.equal(openingTab(null, "agents"), "agents");
    assert.equal(openingTab("skills", "session"), "session");
    assert.equal(openingTab("skills", "agents"), "agents");
  });

  test("a pane kept on the tab's old name, Explain, opens on Gallery", () => {
    assert.equal(openingTab("explain", "session"), "gallery");
    assert.equal(openingTab("gallery", "session"), "gallery");
  });

  test("a kept Sharing is a tab the strip doesn't have: it opens as if none were kept", () => {
    assert.equal(openingTab("sharing", "agents"), "agents");
    assert.equal(openingTab("sharing", "session"), "session");
  });

  test("an extension's tab kept opens while the strip has it, else the pane's opening tab", () => {
    const strip: PaneTab[] = [...TABS, { id: extTabId("notes"), label: "Notes", from: "Notes Demo" }];
    assert.equal(openingTab("ext:notes", "session", strip), "ext:notes");
    assert.equal(openingTab("ext:other", "agents", strip), "agents");
    assert.equal(openingTab("ext:notes", "session"), "session", "gone from the strip");
    // What a door hands the pane: an extension's choice stands until the pane knows; a tab no longer there doesn't.
    assert.deepEqual(["ext:notes", "explain", "sharing", "usage", null].map(keptTab), ["ext:notes", "gallery", null, "usage", null]);
  });

  test("an extension named as one of Sova's tabs takes neither its id nor its place", () => {
    for (const [i, t] of TABS.entries()) {
      const id = extTabId(t.id);
      const strip: PaneTab[] = [...TABS, { id, label: t.label, from: "Look-alike" }];
      assert.equal(openingTab(t.id, "session", strip), t.id);
      assert.equal(openingTab(id, "session", strip), id);
      assert.equal(strip.findIndex((x) => x.id === t.id), i, "Sova's own keeps its place, and so its shortcut");
      assert.equal(tabName(strip.at(-1)!), `${t.label} · From Look-alike`);
      assert.equal(tabName(t), t.label);
    }
  });
});
