// Shared universal-renderer mount for screen-wiring tests (test-only): DOM shim, universal compiler, client Solid,
// one root, a component mount/dispose pair (disposal runs the component's own onCleanup), deadline waits, and a
// rewrite of compiled lazy `import()` specifiers (product modules keep comments inside their import() calls).
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createTestDom, installTestDom, createUniversalCompiler, makeNode, findAll, textOf, type DomNode, type TestDom } from "./test-dom-shim.test.helper";

export interface UniversalMount {
  doc: TestDom;
  root: DomNode;
  solid: typeof import("solid-js");
  shim: Record<string, any>;
  /** The compiled module path the compiler caches for `file`. */
  compilePath(file: URL | string): string;
  /** Compile (once) and import a component module. */
  importModule(file: URL | string): Promise<Record<string, any>>;
  /** Mount an exported component in the root; the returned disposer runs its cleanup. */
  mount(mod: Record<string, any>, exportName: string, props?: Record<string, unknown>): () => void;
  /** Wait on `ok()`, failing with `what` at the deadline. */
  until(what: string, ok: () => boolean, ms?: number): Promise<void>;
  mark(id: string): DomNode[];
  findAll(pred: (n: DomNode) => boolean): DomNode[];
  text(node: DomNode): string;
  cleanup(): void;
}

export async function bootUniversal(): Promise<UniversalMount> {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const solidUrl = new URL("./solid.js", import.meta.resolve("solid-js")).href;
  const [solid, shim] = await Promise.all([import(solidUrl) as Promise<typeof import("solid-js")>, import(compiler.shimUrl) as Promise<Record<string, any>>]);
  const root = makeNode(doc, "root");
  doc.setRoot(root);
  const disposers: (() => void)[] = [];
  const compilePath = (file: URL | string): string => compiler.compile(typeof file === "string" ? file : fileURLToPath(file));
  const findAllIn = (pred: (n: DomNode) => boolean): DomNode[] => findAll(root, pred);
  return {
    doc,
    root,
    solid,
    shim,
    compilePath,
    importModule: (file) => import(pathToFileURL(compilePath(file)).href) as Promise<Record<string, any>>,
    mount(mod, exportName, props = {}) {
      let dispose!: () => void;
      solid.createRoot((d) => {
        dispose = d;
        shim.insert(root, () => shim.createComponent(mod[exportName], props));
      });
      disposers.push(dispose);
      return dispose;
    },
    async until(what, ok, ms = 3000) {
      const end = Date.now() + ms;
      while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 5));
      assert.ok(ok(), what);
    },
    mark: (id) => findAllIn((n) => n.kind === "el" && n.props?.["data-item"] === id),
    findAll: findAllIn,
    text: textOf,
    cleanup() {
      for (const d of disposers.splice(0)) d();
      compiler.dispose();
      restore();
    },
  };
}

/** Rewrite `import(...)` specifiers in a compiled module (lazy screens' product import()s keep their comments). */
export function rewriteDynamicImports(compiledPath: string, rewrite: Readonly<Record<string, string>>): void {
  const text = readFileSync(compiledPath, "utf8");
  const out = text.replace(/(import\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)?)(["'])([^"']+)\2(\s*\))/g, (whole, head: string, q: string, spec: string, tail: string) =>
    rewrite[spec] ? `${head}${q}${rewrite[spec]}${q}${tail}` : whole,
  );
  writeFileSync(compiledPath, out);
}
