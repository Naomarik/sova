// Builds the typing fixture page (server/typing-fixture/) as its own IIFE bundle for the one Chrome file. It is
// test-only: nothing in the app imports server/typing-fixture/, and scripts/bundle-size.ts fails a production build
// that holds it. Cached in .cache/typing-fixture-build/, keyed by the content of every source file the bundle read
// (and the root package.json), so a change to a kit row rebuilds it and a warm test run does not.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const STORE = join(ROOT, ".cache", "typing-fixture-build");
const ENTRY = join(ROOT, "server", "typing-fixture", "entry.tsx");
const META = join(STORE, "meta.json");

const BUILDER = `
import { writeFileSync } from "node:fs";
import { build } from "vite";
import solid from "vite-plugin-solid";
const { TYPING_FIXTURE_ENTRY: entry, TYPING_FIXTURE_OUT: out } = process.env;
const result = await build({
  configFile: false,
  root: process.cwd(),
  logLevel: "error",
  plugins: [solid()],
  build: {
    write: false,
    minify: true,
    lib: { entry, formats: ["iife"], name: "TypingFixture", fileName: () => "typing-fixture.js" },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
const outputs = Array.isArray(result) ? result.flatMap((r) => r.output) : result.output;
const chunk = outputs.find((o) => o.type === "chunk" && o.isEntry);
if (!chunk) throw new Error("the typing fixture build emitted no entry chunk");
writeFileSync(out, chunk.code);
writeFileSync(out + ".modules.json", JSON.stringify(Object.keys(chunk.modules)));
`;

interface Meta {
  hash: string;
  files: string[];
  at: number;
}

function hashOf(files: readonly string[]): string {
  const h = createHash("sha256");
  h.update(readFileSync(join(ROOT, "package.json")));
  h.update("\0");
  for (const f of files) h.update(f).update("\0").update(readFileSync(join(ROOT, f))).update("\0");
  return h.digest("hex");
}

function runBuilder(out: string): Promise<string[]> {
  return new Promise((done, fail) => {
    const child = spawn("node", ["--input-type=module", "-e", BUILDER], {
      cwd: ROOT,
      env: { ...process.env, TYPING_FIXTURE_ENTRY: ENTRY, TYPING_FIXTURE_OUT: out },
      stdio: ["ignore", "ignore", "pipe"],
    });
    let err = "";
    child.stderr!.on("data", (d: Buffer) => (err = (err + d.toString()).slice(-4000)));
    child.on("error", fail);
    child.on("exit", (code) => {
      if (code !== 0) return fail(new Error(`the typing fixture build failed (${code}):\n${err}`));
      try {
        const ids = JSON.parse(readFileSync(`${out}.modules.json`, "utf8")) as string[];
        done(ids);
      } catch (e) {
        fail(e as Error);
      }
    });
  });
}

/** The cached bundle file, built afresh when the fixture or any source it reads changed. */
export async function typingFixtureBundle(): Promise<string> {
  const code = join(STORE, "typing-fixture.js");
  const meta: Meta | null = existsSync(META) && existsSync(code) ? (JSON.parse(readFileSync(META, "utf8")) as Meta) : null;
  if (meta) {
    try {
      if (hashOf(meta.files) === meta.hash) return code;
    } catch {
      /* a file is gone: rebuild */
    }
  }
  mkdirSync(STORE, { recursive: true });
  const out = join(STORE, `tmp-${process.pid}.js`);
  try {
    const ids = await runBuilder(out);
    const files = new Set<string>(["server/typing-fixture/entry.tsx"]);
    for (const id of ids) {
      if (!isAbsolute(id) || id.includes("\0")) continue;
      const rel = relative(ROOT, id);
      if (rel.startsWith("..") || isAbsolute(rel) || rel.split(sep).includes("node_modules")) continue;
      if (existsSync(join(ROOT, rel))) files.add(rel);
    }
    const list = [...files].sort();
    const bytes = readFileSync(out);
    writeFileSync(code, bytes);
    writeFileSync(META, JSON.stringify({ hash: hashOf(list), files: list, at: Date.now() } satisfies Meta));
    return code;
  } finally {
    rmSync(out, { force: true });
    rmSync(`${out}.modules.json`, { force: true });
  }
}
