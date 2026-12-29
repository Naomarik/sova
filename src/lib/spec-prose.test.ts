import { test } from "node:test";
import assert from "node:assert/strict";
import { type Block, headingTitle, prose, proseChanges, withoutHeading } from "./spec-prose";

/** What a side reads as, spaces and the marks that become a style aside. */
const side = (blocks: Block[], without = "") => blocks.map(b => b.runs.filter(r => r.mark !== without).map(r => r.text).join("")).join("").replace(/[*`\s]/g, "");
const shown = (blocks: Block[]) => blocks.map(b => `${b.kind}: ${b.runs.map(r => ({ same: r.text, del: `[-${r.text}-]`, ins: `{+${r.text}+}` })[r.mark]).join("")}`);

test("without its additions the flow is the old wording, without its deletions the new one, whatever was edited", () => {
  // A small fixed generator, so a failure repeats.
  let seed = 7;
  const pick = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const words = ["the", "cart", "**total**", "`tax`", "ends.", "and,", "- item"];
  for (let round = 0; round < 1500; round++) {
    const before = Array.from({ length: 1 + pick(4) }, () => Array.from({ length: 1 + pick(9) }, () => words[pick(7)]).join(" "));
    const after = before.map(p => p.split(" ").flatMap(w => pick(4) ? [w] : pick(2) ? [] : [words[pick(7)]!, w]).join(" "));
    const [a, b] = [before.join("\n\n"), after.join("\n\n")];
    const both = proseChanges(a, b);
    assert.equal(side(both, "ins"), side(prose(a)), JSON.stringify([a, b]));
    assert.equal(side(both, "del"), side(prose(b)), JSON.stringify([a, b]));
  }
});

test("a changed phrase is marked inside its sentence, a passage of its own is marked whole", () => {
  assert.deepEqual(shown(proseChanges(
    "The app warns 3 days before any item expires.\n\n- keep `x`\n- two goes",
    "The app warns 3 days before an item expires, if it has a date.\n\n- keep `y`\n- three is new and different",
  )), [
    "p: The app warns 3 days before [-any-]{+an+} item expires{+, if it has a date+}.",
    "li: keep [-x-]{+y+}", "li: [-two goes-]", "li: {+three is new and different+}",
  ]);
});

test("wrapping the same words at another place is no change", () => {
  const blocks = proseChanges("One sentence\nover two lines.", "One sentence over\ntwo lines.");
  assert.deepEqual(shown(blocks), ["p: One sentence over two lines."]);
});

test("the heading line goes only when it repeats the row's own id and title, so a rename still shows", () => {
  const text = "## §app.cart/total — The total\n\nBody.";
  assert.equal(headingTitle(text), "The total");
  assert.equal(withoutHeading(text, "§app.cart/total", ["The total", "The total"]).trim(), "Body.");
  assert.match(withoutHeading(text, "§app.cart/total", ["The total", "The sum"]), /The total/);
  assert.match(withoutHeading(text, "§app.cart/other", ["The total"]), /§app\.cart\/total/);
  assert.equal(withoutHeading("Body only.", "§app.cart/total", ["The total"]), "Body only.");
});
