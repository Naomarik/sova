import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { deriveKitPageClosure, kitPageImportFor } from "./kit-page-chunk";

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), "kit-page-"));
  const write = (rel: string, text: string) => {
    mkdirSync(join(root, rel, ".."), { recursive: true });
    writeFileSync(join(root, rel), text);
  };
  write("src/main.tsx", 'import { Box } from "./components/form/index";\nvoid import("./components/AlignmentSettings");\nvoid import("./components/LazyAction");\nvoid import(/* user-action */ "./components/LazyMarked");\nexport { Box };\n');
  write("src/components/form/index.tsx", "export const Box = () => null;\n");
  write("src/components/form/page.tsx", 'import { Rows } from "./rows";\nimport { sectionIds } from "../../lib/settings-kit/section";\nexport const Page = () => null;\n');
  write("src/components/form/rows.tsx", 'import { Box } from "./index";\nexport const Rows = () => null;\n');
  write("src/lib/settings-kit/section.ts", "export const sectionIds = (): string[] => [];\n");
  write("src/lib/settings/find-index.ts", 'import { sectionIds } from "../settings-kit/section";\nexport const find = sectionIds;\n');
  write("src/components/LazyAction.tsx", 'import { Rows } from "./form/rows";\nexport const LazyAction = () => null;\n');
  write("src/components/LazyMarked.tsx", 'import { Rows } from "./form/rows";\nexport const LazyMarked = () => null;\n');
  write("src/components/AlignmentSettings.tsx", 'import { Page } from "./form/page";\nimport { draft } from "../lib/alignment-draft";\nexport const Screen = () => [Page, draft];\n');
  write("src/lib/alignment-draft.ts", 'import { Rows } from "../components/form/rows";\nexport const draft = Rows;\n');
  write("src/lib/find.ts", 'import { sectionIds } from "./settings-kit/section";\nexport const ids = sectionIds;\n');
  write("src/lib/other.ts", 'import { Box } from "../components/form/index";\nexport const other = Box;\n');
  return root;
}

test("the shared kit page closure is derived from page.tsx's sources and excludes first-path modules", () => {
  const root = fixture();
  const closure = deriveKitPageClosure(root);
  assert.deepEqual([...closure.shared].sort(), [
    "src/components/form/page.tsx",
    "src/components/form/rows.tsx",
  ]);
  assert.ok(!closure.shared.has("src/lib/settings-kit/section.ts"), "section.ts stays out so find-index never loads Kit page code");
  assert.ok(!closure.shared.has("src/components/form/index.tsx"));
  assert.ok(closure.firstPath.has("src/components/form/index.tsx"));
});

test("an outside module importing a shared Kit module gets a side-effect page.tsx import; closure members and unrelated modules do not", () => {
  const root = fixture();
  const closure = deriveKitPageClosure(root);
  const lazy = join(root, "src/components/LazyAction.tsx");
  const spec = kitPageImportFor(closure, lazy, 'import { Rows } from "./form/rows";\nexport const LazyAction = () => null;\n');
  assert.equal(spec, "./form/page.tsx");
  assert.equal(kitPageImportFor(closure, join(root, "src/components/form/rows.tsx"), 'import { Box } from "./index";\n'), null);
  assert.equal(kitPageImportFor(closure, join(root, "src/lib/other.ts"), 'import { Box } from "../components/form/index";\n'), null);
  assert.equal(
    kitPageImportFor(closure, join(root, "src/components/LazyAction.tsx"), 'import { Rows } from "./form/rows";\nimport { Page } from "./form/page";\n'),
    null,
  );
  assert.equal(
    kitPageImportFor(closure, join(root, "src/lib/alignment-draft.ts"), 'import { Rows } from "../components/form/rows";\n'),
    null,
    "a module statically imported by a page-importing screen is already in that chunk; it needs no anchor",
  );
});

test("a marked dynamic import target is reachable and anchored like an unmarked lazy module", () => {
  const root = fixture();
  const closure = deriveKitPageClosure(root);
  const marked = join(root, "src/components/LazyMarked.tsx");
  assert.ok(closure.reachable.has("src/components/LazyMarked.tsx"), "import(/* user-action */ ...) target is reachable");
  assert.equal(
    kitPageImportFor(closure, marked, 'import { Rows } from "./form/rows";\nexport const LazyMarked = () => null;\n'),
    "./form/page.tsx",
    "a marked rows-only lazy module is anchored to page.tsx, the same as an unmarked import() target",
  );
});

test("a module importing only section.ts (which find-index also imports) is not anchored to page.tsx", () => {
  const root = fixture();
  const closure = deriveKitPageClosure(root);
  assert.equal(kitPageImportFor(closure, join(root, "src/lib/find.ts"), 'import { sectionIds } from "./settings-kit/section";\n'), null);
});
