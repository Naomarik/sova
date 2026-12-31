import { test } from "node:test";
import assert from "node:assert/strict";
import { asWritten, type Block, comparisonParts, headingTitle, prose, proseChanges, tableNames, tableParts, titleRuns, titleText, withoutHeading } from "./spec-prose";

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

test("a report shows as written: numbers and code keep their lines, a table is drawn, struck words read as struck", () => {
  const blocks = asWritten("# Check\n\n1. One\n   goes on\n2. Two\n\n| a | b |\n| - | - |\n\n```sh\nrun  it\n\n- not a list\n```\n~~Old **rule**~~ (replaced)");
  assert.deepEqual(blocks.map(b => [b.kind, b.number, b.runs.map(r => r.text).join("")]), [
    ["heading", undefined, "Check"], ["li", "1.", "One goes on"], ["li", "2.", "Two"], ["table", undefined, ""],
    ["pre", undefined, "run  it\n\n- not a list"], ["p", undefined, "Old rule (replaced)"],
  ]);
  assert.deepEqual(blocks.at(-1)!.runs.map(r => [r.text, !!r.struck, !!r.strong]), [["Old ", true, false], ["rule", true, true], [" (replaced)", false, false]]);
  assert.deepEqual(asWritten("```\nnever closed").map(b => b.kind), ["pre"]);
  assert.deepEqual(asWritten("| not | a table |\n| no dashes | here |").map(b => [b.kind, b.runs[0]!.text]), [["pre", "| not | a table |\n| no dashes | here |"]]);
  assert.deepEqual(asWritten("```\n| a |\n|---|\n```").map(b => b.kind), ["pre"], "code stays code");
  // One agreed line: a # in what it quotes stays, and no word is lost. A report's own headings are still headings.
  const quoted = '"first\n# not a head\n- A2. nor a line\nneeds you, left to us\n\nend".';
  assert.equal(side(asWritten(quoted, { headings: false })), quoted.replace("- ", "").replace(/\s/g, ""));
  assert.ok(asWritten(quoted, { headings: false }).every(b => b.kind !== "heading") && asWritten(quoted).some(b => b.kind === "heading"));
  // In the agreed list a fence nothing closes is no code block, and its mark stays to be read.
  assert.deepEqual(asWritten("```\nnever closed", { unclosed: false }).map(b => [b.kind, b.runs[0]!.text]), [["p", "``` never closed"]]);
  assert.deepEqual(asWritten("```\nclosed\n```", { unclosed: false }).map(b => b.kind), ["pre"]);
});

/* ---- Tables ---- */

const cell = (runs: Block["runs"]) => runs.map(r => ({ same: r.text, del: `[-${r.text}-]`, ins: `{+${r.text}+}` })[r.mark]).join("");
const table = (b: Block | undefined) => b?.table && [b.table.head.map(cell), ...b.table.rows.map(r => [...(r.mark === "same" ? [] : [r.mark]), ...r.cells.map(cell)])];
const changed = (before: string, after: string) => { const out = proseChanges(before, after, true); assert.equal(out.length, 1, JSON.stringify(out)); return table(out[0]); };
const T = "| State | When |\n|---|:--:|\n| Open | no answer yet |\n| Closed | it has an answer |";

test("a table is drawn with its cells as written: escaped pipes, bold, code, missing and extra cells", () => {
  const [b] = prose("| **State** | Shown as |\n|---|---|\n| a \\| b | `x \\| y` |\n| alone |\n| one | two | three |", true);
  assert.deepEqual(table(b), [["State", "Shown as", ""], ["a | b", "x | y", ""], ["alone", "", ""], ["one", "two", "three"]]);
  assert.equal(b!.table!.head[0]![0]!.strong, true);
  assert.equal(b!.table!.rows[0]!.cells[1]![0]!.code, true);
  assert.deepEqual(prose(`Before.\n${T}\nAfter.`, true).map(x => x.kind), ["p", "table", "p"]);
  assert.deepEqual(prose("| a | b |\n| c | d |", true).map(x => x.kind), ["p", "p"], "with no row of dashes it is text");
  for (const read of [(t: string) => prose(t, true), asWritten]) {
    assert.deepEqual(read(`${T}\n\n| Dropped | why |\n| Left | open |\n\nAfter.`).map(x => [x.kind, x.table?.rows.length]), [["table", 4], ["p", undefined]], "an empty line between its rows ends nothing");
    assert.deepEqual(read(`${T}\n\n${T}`).map(x => x.table?.rows.length), [2, 2], "two tables stay two");
    assert.equal(read(`${T}\n\n| one cell |`)[0]!.table!.rows.length, 2);
  }
  assert.deepEqual(prose("```\n| a |\n|---|\n```", true).some(x => x.kind === "table"), false);
  assert.equal(prose(T).some(x => x.kind === "table"), false, "work without a list reads as before");
});

test("changes in a table are marked in their cell, or as a whole row or column", () => {
  assert.deepEqual(changed(T, T.replace("no answer yet", "no answer is there yet")), [["State", "When"], ["Open", "no answer {+is there +}yet"], ["Closed", "it has an answer"]]);
  assert.deepEqual(changed(T, `${T}\n| Dropped | with why |`), [["State", "When"], ["Open", "no answer yet"], ["Closed", "it has an answer"], ["ins", "{+Dropped+}", "{+with why+}"]]);
  assert.deepEqual(changed(`${T}\n| Dropped | with why |`, T)!.at(-1), ["del", "[-Dropped-]", "[-with why-]"]);
  assert.deepEqual(changed(T, "| State | When | Mark |\n|---|---|---|\n| Open | no answer yet | none |\n| Closed | it has an answer | tick |"),
    [["State", "When", "{+Mark+}"], ["Open", "no answer yet", "{+none+}"], ["Closed", "it has an answer", "{+tick+}"]]);
  assert.deepEqual(changed(T, T.replace("| When |", "| Shown when |"))![0], ["State", "[-When-]{+Shown when+}"]);
  // A row known by its first cell stays that row, however much of it is new.
  assert.deepEqual(changed(T, T.replace("no answer yet", "somebody else took it over"))![1], ["Open", "[-no answer yet-]{+somebody else took it over+}"]);
  // Other spaces in the source change nothing, and a new table is new whole.
  assert.deepEqual(changed(T, T.replaceAll("| ", "|   ")), table(prose(T, true)[0]));
  // Another table, or a code block in its place, is no version of it.
  for (const other of ["| Key | Does |\n|---|---|\n| Enter | opens it |", "```\n| State | When |\n```"]) assert.deepEqual(proseChanges(T, other, true).map(b => [b.kind === "table", (b.table?.rows[0]!.cells[0] ?? b.runs)[0]!.mark]), [[true, "del"], [other.startsWith("|"), "ins"]]);
  const fresh = proseChanges("One.", `One.\n\n${T}`, true);
  assert.deepEqual(table(fresh[1])![1], ["ins", "{+Open+}", "{+no answer yet+}"]);
});

test("a table's comparison holds both wordings whole, whatever was edited", () => {
  let seed = 11;
  const pick = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const words = ["cart", "**total**", "`tax`", "a \\| b", "ends.", ""];
  const cells = (n: number) => Array.from({ length: n }, () => Array.from({ length: pick(4) }, () => words[pick(6)]).join(" "));
  const text = ([head, ...rows]: string[][]) => [`| ${head!.join(" | ")} |`, `|${"---|".repeat(head!.length)}`, ...rows.map(r => `| ${r.join(" | ")} |`)].join("\n");
  const flat = (blocks: Block[], without: string) => blocks.flatMap(b => b.table ? [...b.table.head, ...b.table.rows.flatMap(r => r.cells)] : [b.runs]).map(c => c.filter(r => r.mark !== without).map(r => r.text).join("")).join("").replace(/[*`\s]/g, "");
  for (let round = 0; round < 3000; round++) {
    const width = 1 + pick(4), before = Array.from({ length: 1 + pick(6) }, () => cells(width));
    let after = before.flatMap(r => (pick(6) ? [r.map(c => (pick(4) ? c : cells(1)[0]!))] : pick(2) ? [r, cells(width)] : r === before[0] ? [r] : []));
    if (!pick(4)) after = after.map(r => [r[0]!, cells(1)[0]!, ...r.slice(1 + pick(2))]);
    const [a, b] = [text(before), text(after)], both = proseChanges(a, b, true);
    assert.equal(flat(both, "ins"), flat(prose(a, true), ""), `${a}\n\n${b}`);
    assert.equal(flat(both, "del"), flat(prose(b, true), ""), `${a}\n\n${b}`);
  }
});

test("in a comparison 3 unchanged blocks or more fold, never fewer, and a stretch keeps its name when others move", () => {
  const text = (...names: string[]) => names.map(n => `Paragraph ${n} says its own thing.`).join("\n\n");
  const parts = (before: string, after: string) => comparisonParts(proseChanges(before, after, true)).map(p => [p.folds, p.items.length]);
  assert.deepEqual(parts(text("a", "b", "c", "d"), `${text("a", "b", "c")}\n\nWholly new words here.\n\n${text("d")}`), [[true, 3], [false, 2]]);
  assert.deepEqual(parts(text("a", "b"), `${text("a", "b")}\n\nWholly new words here.`), [[false, 3]]);
  assert.deepEqual(parts(`${T}\n\n${text("a", "b")}`, `${T}\n\n${text("a", "b")}\n\nNew words.`), [[true, 3], [false, 1]], "an unchanged table counts as one");
  assert.deepEqual(parts(`${T}\n\n${text("a", "b")}`, `${T}\n| Dropped | why |\n\n${text("a", "b")}`), [[false, 3]], "a changed one never folds");
  const key = (before: string, after: string) => comparisonParts(proseChanges(before, after, true)).filter(p => p.folds).at(-1)!.key;
  const tail = text("x", "y", "z");
  assert.equal(key(`Old.\n\n${tail}`, `New one.\n\n${tail}`), key(`Old.\n\n${tail}`, `Newer.\n\nAnd one more.\n\n${tail}`));
  // By its own words, not its place: here with another fold and a change more in front of it.
  assert.equal(key(`Old.\n\n${tail}`, `New one.\n\n${tail}`), key(`${text("a", "b", "c")}\n\nMid.\n\n${tail}`, `${text("a", "b", "c")}\n\nQuite other.\n\n${tail}`));
  // Paragraphs that came, or went, never fold, however many stand together.
  assert.deepEqual(parts(text("a"), text("a", "b", "c", "d", "e")), [[false, 5]]);
  assert.deepEqual(parts(text("a", "b", "c", "d", "e"), text("a")), [[false, 5]]);
  assert.deepEqual(parts(text("a", "b", "c"), text("a", "b", "c", "d", "e", "f")), [[true, 3], [false, 3]]);
  const twice = comparisonParts(proseChanges(`${tail}\n\nMid.\n\n${tail}`, `${tail}\n\nQuite other.\n\n${tail}`, true)).map(p => p.key);
  assert.equal(new Set(twice).size, twice.length);
});

/* ---- Code ---- */

const CODE = "```html\n<ul>\n  <li>one</li>\n\n  # not a head\n  - **not** an item\n  | no | table |\n</ul>\n```";
test("a code block in the wording keeps its lines as written, only with an agreed list", () => {
  const [before, code, after] = prose(`Before.\n${CODE}\nAfter.`, true);
  assert.deepEqual([before!.kind, code!.kind, after!.kind], ["p", "pre", "p"]);
  assert.deepEqual(code!.runs, [{ text: "<ul>\n  <li>one</li>\n\n  # not a head\n  - **not** an item\n  | no | table |\n</ul>", mark: "same" }]);
  assert.deepEqual(code, asWritten(CODE)[0], "as a report shows it");
  assert.equal(prose(CODE).some(b => b.kind === "pre"), false, "work without a list reads as before");
  assert.deepEqual(prose("- item\n\n  ~~~~\n  a\n    b\n  ```\n  ~~~~\n- next", true).map(b => [b.kind, b.runs[0]!.text]), [["li", "item"], ["pre", "a\n  b\n```"], ["li", "next"]], "without the indent of its fence");
  assert.deepEqual(prose("```\nnever closed\n\nend", true).map(b => b.runs[0]!.text), ["never closed\n\nend"]);
});

test("a changed code block is marked by line, an unchanged one is one block of a fold", () => {
  const [code] = proseChanges(CODE, CODE.replace("one</li>\n", "two</li>\n  <li>three</li>\n"), true);
  assert.deepEqual(code!.runs.map(r => [r.mark, r.text]), [["same", "<ul>\n"], ["del", "  <li>one</li>\n"], ["ins", "  <li>two</li>\n  <li>three</li>\n"], ["same", "\n  # not a head\n  - **not** an item\n  | no | table |\n</ul>\n"]]);
  const other = proseChanges(CODE, "```\nquite\nanother\nthing\n```", true);
  assert.deepEqual(other.map(b => [b.kind, ...b.runs.map(r => r.mark)]), [["pre", "del"], ["pre", "ins"]]);
  assert.deepEqual(comparisonParts(proseChanges(`One.\n\n${CODE}\n\nTwo.\n\nOld end.`, `One.\n\n${CODE}\n\nTwo.\n\nA wholly new one.`, true)).map(p => [p.folds, p.items.length]), [[true, 3], [false, 2]]);
  // Both wordings whole, line for line, whatever was edited.
  let seed = 3;
  const pick = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const lines = ["a", "  b", "", "# c", "- d", "| e |", "**f**"];
  for (let round = 0; round < 1500; round++) {
    const a = ["x", ...Array.from({ length: pick(9) }, () => lines[pick(7)]!), "z"], b = a.flatMap(l => (pick(4) ? [l] : pick(2) ? [] : [lines[pick(7)]!, l]));
    if (!b.join("")) continue;
    const both = proseChanges(`\`\`\`\n${a.join("\n")}\n\`\`\``, `\`\`\`\n${b.join("\n")}\n\`\`\``, true);
    const text = (without: string) => both.flatMap(x => x.runs).filter(r => r.mark !== without).map(r => r.text).join("").replace(/\n$/, "");
    assert.equal(text("ins"), a.join("\n"));
    assert.equal(text("del"), b.join("\n"));
  }
});

/* ---- A table's unchanged rows ---- */

/** A table by its rows: `s` one that stays, `c` changed, `d` gone, `n` new. */
function rowsOf(marks: string): Block {
  const row = (i: number, words: string) => `| Row ${i} | ${words} |`, text = (rows: string[]) => ["| Where | Words |", "|---|---|", ...rows].join("\n");
  const all = [...marks], before = all.flatMap((m, i) => (m === "n" ? [] : [row(i, "says its own words here")])), after = all.flatMap((m, i) => (m === "d" ? [] : [row(i, m === "c" ? "says its own words there" : "says its own words here")]));
  const [b] = proseChanges(text(before), text(after), true);
  return b!;
}
test("in a compared table 3 unchanged rows or more fold, never 2, and never a changed, new or removed one", () => {
  const parts = (marks: string) => tableParts(rowsOf(marks).table!).map(p => (p.folds ? `(${p.items.length})` : String(p.items.length))).join(" ");
  assert.deepEqual(["ssscss", "sscsss", "scsssscs", "ssc", "cssc", "cdnc", "nnnn", "dddd", "cccc", "sssdddsss", "sssnnnsss"].map(parts),
    ["(3) 3", "3 (3)", "2 (4) 2", "3", "4", "3", "4", "4", "4", "(3) 3 (3)", "(3) 3 (3)"]);
  // A column that came changes every row: none folds.
  assert.deepEqual(tableParts(proseChanges(T, "| State | When | Mark |\n|---|---|---|\n| Open | no answer yet | a |\n| Closed | it has an answer | b |", true)[0]!.table!).map(p => p.folds), [false]);
  // A new row without words is new all the same.
  const blank = proseChanges(T, `${T}\n|  |  |\n|  |  |\n|  |  |`, true)[0]!;
  assert.deepEqual(tableParts(blank.table!).map(p => [p.folds, p.items.length]), [[false, 5]]);
  assert.deepEqual(comparisonParts([blank, blank, blank]).map(p => p.folds), [false]);
});

test("a fold of rows is known by its first row's words, and its table by its head", () => {
  const last = (marks: string) => tableParts(rowsOf(marks).table!).filter(p => p.folds).at(-1)!.key;
  assert.equal(last("ccccsss"), last("scccsss"));
  assert.equal(last("sssc" + "sss"), last("cccc" + "sss"), "not by how many folds stand before it");
  const twins = proseChanges(`${T}\n\n${T}`, `${T}\n\n${T}\n\nMore.`, true), names = tableNames(twins);
  assert.equal(new Set(names.values()).size, 2);
  // One unchanged table, whatever its size, is one paragraph of the outer fold.
  const long = rowsOf("s".repeat(60));
  assert.deepEqual(comparisonParts([long, ...prose("One.\n\nTwo.", true)]).map(p => [p.folds, p.items.length]), [[true, 3]]);
  assert.deepEqual(comparisonParts([long, ...prose("One.", true)]).map(p => [p.folds, p.items.length]), [[false, 2]]);
});

test("a title's paired backticks go, whatever their number, and any other stays as written", () => {
  const is = (title: string, text: string, ...code: string[]) => assert.deepEqual([titleText(title), titleRuns(title).filter(r => r.code).map(r => r.text)], [text, code], title);
  is("The `align` tool", "The align tool", "align");
  is("`a` and `b c`", "a and b c", "a", "b c");
  is("One ` alone", "One ` alone");
  is("The `align` tool's ` mark", "The align tool's ` mark", "align");
  is("Doubled ``a`b`` marks", "Doubled a`b marks", "a`b");
  is("A tick itself: `` ` ``", "A tick itself: `", "`");
  is("Opened ``twice` closed once", "Opened ``twice` closed once");
  is("No code, **as written**", "No code, **as written**");
  is("", "");
});
