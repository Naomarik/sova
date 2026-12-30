/**
 * A scratch work tree with spec drafts, for the agreed hand-out's tests: each draft changes the claims given
 * against an empty base, with or without an agreed list. Files only; removed at exit.
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "agreed-handout-")));
process.on("exit", () => fs.rmSync(scratch, { recursive: true, force: true }));
let n = 0;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const put = (file: string, text: string) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
export const LIST = "# Agreed\n\n- A1. You said (ab0114b6): \"blue\"\n- A2. You said (ab0114b6): \"no `code` ${x} is touched\"\n";
export const C = "## §a.b/c — The short one\n\nWords of c, `$&` and $1 kept.\n";
export const CD = "## §a.b/cd — The longer one\n\nWords of cd.\n";

/** The tree: `drafts` by name; `list` absent is a draft with no agreed.md. */
export function tree(drafts: Record<string, { list?: string; claims: Record<string, string> }>) {
	const root = path.join(scratch, `t${++n}`);
	const manifest = JSON.stringify({ formatVersion: 1, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, boundary: { include: ["src"], exclude: [] }, claims: {} });
	fs.mkdirSync(path.join(root, ".git"), { recursive: true });
	put(path.join(root, ".sova/spec/manifest.json"), manifest);
	const dirOf = (name: string) => path.join(root, ".sova/spec/drafts", name);
	for (const [name, d] of Object.entries(drafts)) {
		for (const side of ["base", "spec"]) put(path.join(dirOf(name), side, "manifest.json"), manifest);
		for (const [file, text] of Object.entries(d.claims)) put(path.join(dirOf(name), "spec/claims", file), text);
		put(path.join(dirOf(name), "draft.json"), JSON.stringify({ formatVersion: 1, name, base: { files: { "manifest.json": sha(manifest) } } }));
		if (d.list !== undefined) put(path.join(dirOf(name), "agreed.md"), d.list);
	}
	return { root, dirOf, reportsOf: (name: string) => path.join(dirOf(name), "reports"), claims: (name: string, file: string) => path.join(dirOf(name), "spec/claims", file) };
}
