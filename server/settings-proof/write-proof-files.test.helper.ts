// Writes every screen's generated proof file from SCREEN_PROOFS: node --import tsx server/settings-proof/write-proof-files.test.helper.ts
// Never hand-edit a generated proof file (server/settings-proof/<screen>[-<part>].test.ts); edit SCREEN_PROOFS
// (server/settings-proof/parts.test.helper.ts), the screen's world module (server/settings-proof/worlds/<screen>.test.helper.ts),
// proof-setup.test.helper.ts or the generator and run this.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { proofFileSpecs } from "./proof-files.test.helper";

const dir = import.meta.dirname;
for (const spec of proofFileSpecs()) {
  writeFileSync(join(dir, spec.file), spec.content);
  console.log(`wrote ${spec.file} (${spec.screen} part ${spec.part})`);
}
