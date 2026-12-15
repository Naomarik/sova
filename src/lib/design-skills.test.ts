import { test } from "node:test";
import assert from "node:assert/strict";
import type { DesignSkill } from "../../shared/design";
import { designSkillsLine } from "./design-skills";

const skill = (name: string, dir: string, description = ""): DesignSkill => ({ name, description, dir, from: "named" });

test("a run's skills read as one line of names, with each folder and description in the tooltip", () => {
  const l = designSkillsLine({
    skills: [skill("fold-ai-dev-design", "/p/.agents/skills/fold-ai-dev-design", "Sova's design system."), skill("brand-kit", "/home/u/Downloads/brand-kit")],
  });
  assert.equal(l.text, "Design skills: fold-ai-dev-design, brand-kit");
  assert.equal(l.leftOut, "");
  assert.equal(l.missing, "");
  assert.equal(l.full, "fold-ai-dev-design · /p/.agents/skills/fold-ai-dev-design\nSova's design system.\n\nbrand-kit · /home/u/Downloads/brand-kit");
});

test("no skills reads as none, and a run made before skills reads the same", () => {
  assert.equal(designSkillsLine({ skills: [] }).text, "Design skills: none");
  assert.equal(designSkillsLine({}).text, "Design skills: none");
});

test("a named skill that wasn't found is said, never dropped", () => {
  const l = designSkillsLine({ skills: [], skillsMissing: [{ asked: "~/kits/acme", reason: "no SKILL.md in it" }, { asked: "brandbook", reason: "" }] });
  assert.equal(l.missing, "Not found: ~/kits/acme, brandbook");
  assert.match(l.full, /Not found: ~\/kits\/acme \(no SKILL\.md in it\)/);
});

test("the designers' line names the ones left out, not only the ones they get", () => {
  const run = {
    skills: [skill("brand", "/k/brand"), skill("playwright", "/k/playwright")],
    brief: { skills: ["brand"] },
  };
  const l = designSkillsLine(run, "designers");
  assert.equal(l.text, "Design skills: brand");
  assert.equal(l.leftOut, "Left out: playwright");
  assert.match(l.full, /playwright · \/k\/playwright\nLeft out of the designers' set\./);
  // Setup's own line still names every skill the run was given.
  assert.equal(designSkillsLine(run).text, "Design skills: brand, playwright");
});

test("a brief that names none leaves none out, and it is the brief that decides, not the page", () => {
  const all = { skills: [skill("brand", "/k/brand"), skill("playwright", "/k/playwright")], brief: {} };
  const l = designSkillsLine(all, "designers");
  assert.equal(l.text, "Design skills: brand, playwright");
  assert.equal(l.leftOut, "");
  // Every skill left out still reads plainly, never as "none" without a word about them.
  const none = { skills: [skill("brand", "/k/brand")], brief: { skills: [] } };
  assert.equal(designSkillsLine(none, "designers").text, "Design skills: none");
  assert.equal(designSkillsLine(none, "designers").leftOut, "Left out: brand");
});

test("the brief's line leaves the not-found ones to Setup, where they were refused", () => {
  const l = designSkillsLine({ skills: [skill("brand", "/k/brand")], skillsMissing: [{ asked: "acme", reason: "missing" }] }, "designers");
  assert.equal(l.missing, "");
});
