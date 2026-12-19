// Writes src/lib/settings/find-table.generated.ts, the find box's table, from the declarations and Kit's pages
// (src/lib/settings/find-table-source.ts). Run after changing a declaration's words or conditions or a page's sections:
//   node --import tsx scripts/settings-find-table.ts
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderFindTable } from "../src/lib/settings/find-table-source";

const out = fileURLToPath(new URL("../src/lib/settings/find-table.generated.ts", import.meta.url));
writeFileSync(out, renderFindTable());
console.log(`wrote ${out}`);
