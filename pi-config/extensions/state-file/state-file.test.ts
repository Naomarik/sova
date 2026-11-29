// node --test state-file.test.ts (from this folder). The parity cases (parity-cases.json, shared with
// Sova's own copy of the writer) against this copy, in a throwaway folder outside every repository.
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { parityCases, runParityCase } from "./parity.ts";
import * as writer from "./state-file.ts";

const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "pi-state-file-test-"));
after(() => fs.rmSync(root, { recursive: true, force: true }));

let n = 0;
for (const c of parityCases()) {
	test(`parity: ${c.name}`, () => {
		const dir = path.join(root, String(n++));
		fs.mkdirSync(dir);
		runParityCase(writer, c, dir);
	});
}
