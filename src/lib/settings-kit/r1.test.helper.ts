/**
 * Rule R1's parity render check, generated for every rebuilt screen: the screen's page (src/lib/settings-pages/<screen>.ts)
 * drawn by the kit's PageView over the screen's forms (src/lib/settings-forms/<screen>.ts), string-rendered in each
 * state a person can see (read; reading; read failed; save failed), and every parity item of the screen
 * (shared/settings/parity/<screen>.json) found by its `data-item` mark in the state it shows in.
 *
 * A screen's test is one call: `await r1Render("<screen>", { component: <its .tsx URL>, words, views?, editors?, facts?, actions?, options?, states?, helper? })`;
 * `options` names its form options (form.ts `ScreenFormOptions`), with which the check makes its forms. A screen's R1
 * named states (`states`) and fixture views live in a test helper module beside the component, named by `helper` (or
 * as `component`, the helper re-exporting the screen), never in the component's chunk.
 * The component module (and helper) and PageView are compiled together for Solid's SSR build by one import graph,
 * cached by file content in .cache/settings-kit-ssr/ (so a warm run compiles nothing; a changed file recompiles only
 * itself).
 *
 * The forms are the screen's real FormSpecs over an in-memory read of the declarations' defaults (and a write that
 * fails on demand): the render check is about the marks the page draws, not the routes (rule R2's generated suite
 * proves the save through the real page and server). No DOM, no socket, no process.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { conditionValue, type Condition, type Decl, type Screen } from "../../../shared/settings/declare";
import { declOf, isAction, isFact, isSetting, settingsList } from "../../../shared/settings/index";
import { readParity } from "../../../shared/settings/parity-files.test.helper";
import type { Rule } from "../../../shared/form-rules";
import type { ButtonBinding, ButtonItemDrawer, DynamicChoice, FactBinding, FactDrawer, FieldBinding, FoldDrawer, FoldSpec, ModelThinkingDrawer, FormBinding, FormRead, FormStatus, FormSpec, GroupDrawer, NeedsWriteDrawer, Page, PageAction, PageItem, PartBinding, PartSpec, ResetDrawer, RowDrawer, ScreenForm, SettingOnlyId, Transport, WriteAnswer } from "../../../shared/settings-kit";
import { FRAME_DRAWS } from "../settings/frame-draws";
import { LOCAL_BUTTONS, settingBoundReason, type LocalButtonEntry } from "./local-buttons.test.helper";
import { FORMS } from "../settings-forms/index";
import { PAGES } from "../settings-pages/index";
import { announcement, unannounce } from "../ui-state";
import { clearActionConfirms } from "./actions";
import { takeConfirmEscape } from "./confirm-escape";
import { optionsFromElements, optionsFromKey, optionsFromLabel } from "./options-from";
import { plainCells } from "./cells";
import { createForm, same, type ScreenFormOptions } from "./form";
import { createHeld } from "./held";
import { knownDeclaration } from "./declarations";
import { pageConditionHolds, sectionState, type SectionWorld } from "./section";
import type { OfferRead } from "../../components/form/model-catalog";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const CACHE_DIR = join(ROOT, ".cache", "settings-kit-ssr");
const PAGE_TSX = fileURLToPath(new URL("../../components/form/page.tsx", import.meta.url));

/** What a screen's test hands the render check: where its words, views and editors come from. */
export interface R1Parts {
  /**
   * The screen's component module (a .tsx URL) exporting its words, views and editors, or the screen's R1 test helper
   * module when that re-exports them and holds the R1 fixtures (the same module `helper` names).
   */
  component: URL;
  /**
   * The screen's R1 helper module (a test-side `*.test.helper.tsx` beside the component, e.g.
   * `src/lib/<screen>-r1.test.helper.tsx` or `src/components/<Screen>.r1.test.helper.tsx`): it holds the screen's R1
   * named states (`states`) and any fixture views/editors/facts/actions/options, so none of them sit in the component's
   * chunk. The loader reads a named export from this module first and falls back to `component`.
   */
  helper?: URL;
  /** The export name of its `{ readFailed }` words. */
  words: string;
  /** The export name of its views by page view name (PageView's `views`), when its page names a view. */
  views?: string;
  /** The export name of its editors by page editor name (PageView's `editors`), when its page names an editor. */
  editors?: string;
  /**
   * The export name of its row drawers (item 138: PageView's `rowDrawers`), when its page draws a `model` or `list`
   * row: `{ model: MODEL_ROW_DRAWER }` (src/components/form/model-row.tsx) and/or `{ list: LIST_ROW_DRAWER }
   * (src/components/form/list-row.tsx). A page drawing such a row with no drawer fails R1 with PageView's own
   * message ("PageView needs rowDrawers.model for <id>").
   */
  rowDrawers?: string;
  /**
   * The export name of the screen's template values (item 24: PageView's `values`), when its page draws a select row
   * whose outside label/hint are templates filled from the screen's computed values: `{ [settingId]: (value) =>
   * Record<string, string> }`, read from the helper/component like `rowDrawers` and passed to PageView in every render.
   */
  values?: string;
  /** Suffix views that say something only while there is something to say (General's update dot), so nothing at rest is no fault. */
  quietSuffixes?: readonly string[];
  /** The export name of its facts by declaration id (PageView's `facts`), when its page draws a fact. */
  facts?: string;
  /** The export name of its buttons by declaration id (PageView's `actions`), when its page draws a button. */
  actions?: string;
  /**
   * The export name of its form options (form.ts `ScreenFormOptions`), when its forms take any (`locked`, `outside`):
   * the render check makes the screen's forms with them, as its component does.
   */
  options?: string;
  /**
   * The export name of its live offer read (page.tsx `OfferRead`: `{ failed, retry }`), when its page draws model rows
   * (or editors with an options-unchecked banner) whose "couldn't check" state follows it (item 107): R1 passes it to
   * PageView, so a named state drives it through the screen's own override (its `failed()` turns true and `retry()`
   * reads again), exactly as its page does.
   */
  offer?: string;
  /**
   * The export name of the screen's probe answers (item 115): a function `(id: string) => unknown` for a page-level
   * condition naming a probe fact (PageView's `probe`), e.g. `voice.status` -> "ready". Passed to PageView in every
   * render; a named state may override it (R1Bindings.probe). Required when a page's section or view has such a `when`.
   */
  probe?: string;
  /**
   * Words a parity item quotes that the page itself doesn't draw, by item id, each with why ("the footer's name": the
   * dialog's footer draws it). Every other quoted word must be inside its item's marked element.
   */
  unquoted?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /**
   * The export name of the screen's own named states (`R1States`), when it shows parity items the kit's states don't
   * reach: a service off, checking, running; a part a fact or an action shows only after it ran. Exported from the
   * screen's R1 helper module (`helper`, or a helper named as `component`), never from its component.
   */
  states?: string;
  /**
   * Parity items that are pure behaviour, with nothing drawn (a trailing slash dropped on save, an order that never
   * counts as an edit), by item id: the test that proves each one, as a file from the project root and the test's own
   * title. R1 looks for no mark for these. It checks that the file holds a test with that title, and that the item's
   * mark is drawn nowhere (a drawn item is proven by its mark).
   */
  provenBy?: Readonly<Record<string, ProvenBy>>;
  /**
   * The named state (one of `states`) whose editors draw the rows R1 edits through, when the read state draws none: a
   * composite listing items (Extensions' installed list) holds none by default, so its editor binds no parts. R1 puts
   * the forms of every state it edits in (save failed, saving, saved in part, with notes, changed, a check's line, while
   * a form saves) in this state first, by its own enter(), and draws them with its bindings.
   */
  primeFrom?: string;
}

/** The test that proves a behaviour-only parity item: its file (from the project root) and its own title. */
export interface ProvenBy {
  file: string;
  test: string;
}

/** The bindings a named state draws with, over the screen's own fake transport: each replaces the screen's own. */
export interface R1Bindings {
  facts?: Record<string, FactBinding>;
  /** The screen's actions map (its button bindings; a row-raised confirm's binding may sit here too, item 142). */
  actions?: Record<string, PageAction>;
  views?: Record<string, (ctx?: unknown) => unknown>;
  /** Probe fact answers for page-level conditions (item 115), replacing the screen's `probe` export in this state. */
  probe?: (id: string) => unknown;
  /** Folds this state draws open (item 68): a folded section's id, or `<section id>/<index>` for a folded group. */
  folds?: readonly string[];
}

/** A named state's read answer patch for one form (items 49(1), 50), by form label. */
export interface R1ReadPatch {
  /** Setting ids of that form whose value is stored but never read back (form.ts `FormRead.stored`). */
  stored?: readonly string[];
  /** The read's reason the form needs a write as it stands (item 50, form.ts `FormRead.needsWrite`). */
  needsWrite?: string;
}

/**
 * One named state of a screen, beyond the kit's own (read, reading, read failed, save failed, saving, saved in part).
 * R1 renders the page in it and checks it as it checks the read state.
 */
export interface R1State {
  /** The parity targets drawn in this state: each must be found in it. An item only a state shows is found there. */
  shows: readonly string[];
  /**
   * Read answers the state's forms come from, by form label: merged into the in-memory read before load (item
   * 49(1): a secret's `stored`; item 50: `needsWrite`). A form not named reads as before.
   */
  reads?: Readonly<Record<string, R1ReadPatch>>;
  /** Puts the screen in the state: starts from forms that are read (conditional rows shown); answers what to draw with. */
  enter(ctx: { forms: readonly FormBinding<any>[] }): R1Bindings | Promise<R1Bindings>;
  /**
   * Marks this state draws busy while their own list loads (a reused picker's list: `extensions.add#folders`). Each
   * may be aria-busy here, and must be: a declared one drawn not busy is stale. Nothing else may be busy but a button
   * the state has running.
   */
  loading?: readonly string[];
}

/** A screen's named states, by name ("search.local-service#off"): the component module's `R1Parts.states` export. */
export type R1States = Readonly<Record<string, R1State>>;

/** A screen's banner words (page.tsx FormWords): its read-failed title, and any of the kit's sentences it says its own way. */
export interface R1Words {
  readFailed: string;
  readUnchanged?: string;
  saveFailed?: string;
  saveUnchanged?: string;
}

/** Every banner sentence, resolved (page.tsx ResolvedFormWords); `savePartial` is always the kit's own (item 184). */
export type R1Sentences = Required<R1Words> & { readonly savedWithNotes: string; readonly savePartial: string };

/** A page's words (page.tsx PageWords): the screen's, or each form's own; a page with several forms carries `readFailedPage`. */
export type R1PageWords = (R1Words | ((form: FormStatus) => R1Words)) & { readFailedPage?: string };

/** The page's own failed-read title, when its words name one (page.tsx readFailedPageOf). */
const r1ReadFailedPage = (words: R1PageWords | undefined): string | undefined => (words as { readFailedPage?: string } | undefined)?.readFailedPage;

export interface R1Screen {
  // PageView (src/components/form/page.tsx), compiled for SSR: props are the page, its forms, words, views, editors.
  PageView: (props: {
    page: Page<any>;
    forms: readonly FormBinding<any>[];
    words: R1PageWords;
    views?: Record<string, () => unknown>;
    editors?: Record<string, unknown>;
    rowDrawers?: { model?: RowDrawer; modelWorker?: RowDrawer; modelPick?: RowDrawer; list?: RowDrawer; select?: RowDrawer; choicesFrom?: RowDrawer; number?: RowDrawer; modelThinking?: ModelThinkingDrawer; fact?: FactDrawer; fold?: FoldDrawer; reset?: ResetDrawer; group?: GroupDrawer; button?: ButtonItemDrawer; needsWrite?: NeedsWriteDrawer };
    openFolds?: readonly string[];
    values?: Record<string, (value: unknown) => Readonly<Record<string, string>>>;
    facts?: Record<string, FactBinding>;
    actions?: Record<string, PageAction>;
    offer?: OfferRead;
    probe?: (id: string) => unknown;
  }) => unknown;
  /** PageView's Try Again on a failed read: what its button runs. */
  tryAgain: (form: Pick<FormBinding<any>, "load">) => () => void;
  /**
   * The banners' sentences as the page says them on this screen: its own words with the kit's filled in where it says
   * none (page.tsx formWordsOf), checked inside their banners.
   */
  sentencesOf: (form: FormStatus) => R1Sentences;
  /** The covering form among two or more failed reads (item 151), per the page words' `readFailedCovers`. */
  readFailedCoverOf: (words: R1PageWords | undefined, failed: readonly FormBinding<any>[]) => FormBinding<any> | undefined;
  words: R1PageWords;
  views?: Record<string, () => unknown>;
  editors?: Record<string, unknown>;
  rowDrawers?: { model?: RowDrawer; modelWorker?: RowDrawer; modelPick?: RowDrawer; list?: RowDrawer; select?: RowDrawer; choicesFrom?: RowDrawer; number?: RowDrawer; modelThinking?: ModelThinkingDrawer; fact?: FactDrawer; fold?: FoldDrawer; reset?: ResetDrawer; group?: GroupDrawer; button?: ButtonItemDrawer; needsWrite?: NeedsWriteDrawer };
  values?: Record<string, (value: unknown) => Readonly<Record<string, string>>>;
  facts?: Record<string, FactBinding>;
  actions?: Record<string, PageAction>;
  options?: ScreenFormOptions;
  offer?: OfferRead;
  probe?: (id: string) => unknown;
  states?: R1States;
}

// ---------------------------------------------------------------------------------------------------------------------
// One SSR import graph (PageView + the screen's component), compiled to .cache/settings-kit-ssr by content hash.
// ---------------------------------------------------------------------------------------------------------------------

// A specifier never holds whitespace: compiled template text such as `' from '` is not an import (as align-card-ssr.mjs).
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])([^"'\s]+)\2/g;
const EXTS = ["", ".tsx", ".ts", ".mjs", ".js", "/index.tsx", "/index.ts"];
// Bump when the compile below changes in a way the file contents don't show (esbuild/babel options, preset shape).
const CACHE_VERSION = "2";

interface Tools {
  esbuild: { transformSync(src: string, opts: Record<string, unknown>): { code: string } };
  babel: { transformSync(src: string, opts: Record<string, unknown>): { code: string | null } };
  solid: unknown;
}

let tools: Tools | null = null;

/**
 * The compilers' own versions, read from their package files without loading them: part of every cache key, so an
 * upgrade of esbuild, Babel or Solid's preset recompiles everything instead of serving output an older one made.
 */
let toolVersions: string | null = null;
function toolsKey(): string {
  if (toolVersions !== null) return toolVersions;
  const req = createRequire(import.meta.url);
  const viteSolid = dirname(req.resolve("vite-plugin-solid"));
  const versionOf = (name: string, paths: string[]): string => {
    let dir = dirname(req.resolve(name, { paths }));
    for (;;) {
      const pkg = join(dir, "package.json");
      if (existsSync(pkg)) {
        const json = JSON.parse(readFileSync(pkg, "utf8")) as { name?: string; version?: string };
        if (json.name === name) return `${name}@${json.version}`;
      }
      const up = dirname(dir);
      if (up === dir) throw new Error(`settings kit: no package file for ${name}`);
      dir = up;
    }
  };
  toolVersions = [
    versionOf("esbuild", [dirname(req.resolve("tsx"))]),
    versionOf("@babel/core", [viteSolid]),
    versionOf("babel-preset-solid", [viteSolid]),
    versionOf("solid-js", [viteSolid]),
  ].join(" ");
  return toolVersions;
}

/** esbuild and babel-preset-solid, reached through tsx and vite-plugin-solid (as align-card-ssr.mjs does). */
function compileTools(): Tools {
  if (tools) return tools;
  const req = createRequire(import.meta.url);
  const esbuild = req(req.resolve("esbuild", { paths: [dirname(req.resolve("tsx"))] }));
  const viteSolid = dirname(req.resolve("vite-plugin-solid"));
  const babel = req(req.resolve("@babel/core", { paths: [viteSolid] }));
  const solid = req(req.resolve("babel-preset-solid", { paths: [viteSolid] }));
  tools = { esbuild, babel, solid };
  return tools;
}

interface Edge {
  spec: string;
  /** A .tsx file compiled with this graph, or a resolved URL left to the runtime (a .ts file, a package, a .css stub). */
  file?: string;
  url?: string;
}

interface Node {
  file: string;
  src: string;
  edges: Edge[];
}

/**
 * One .tsx file's source and its specifiers, each resolved to a .tsx file or a URL. A relative `import()` the file
 * never also imports statically is a lazy part (`lazy(() => import("./DrawingView"))`): no page the check renders
 * draws one, so it is left out of the graph and points at a module that says so if it is ever loaded. Followed, one
 * lazy import in Markdown.tsx compiled the whole transcript (159 modules, not 20).
 */
function readNode(file: string, stubUrl: string, lazyUrl: string): Node {
  const src = readFileSync(file, "utf8");
  const edges: Edge[] = [];
  const seen = new Set<string>();
  const matches = [...src.matchAll(SPECIFIER)];
  const statics = new Set(matches.filter((m) => !/^import\s*\(/.test(m[1]!)).map((m) => m[3]!));
  for (const m of matches) {
    const spec = m[3]!;
    if (seen.has(spec)) continue;
    seen.add(spec);
    if (spec.endsWith(".css")) {
      edges.push({ spec, url: stubUrl });
      continue;
    }
    if (spec.startsWith(".") && !statics.has(spec)) {
      edges.push({ spec, url: lazyUrl });
      continue;
    }
    if (!spec.startsWith(".")) {
      edges.push({ spec, url: import.meta.resolve(spec) });
      continue;
    }
    const base = join(dirname(file), spec);
    const target = EXTS.map((e) => base + e).find((p) => existsSync(p) && statSync(p).isFile());
    if (!target) throw new Error(`settings-kit r1: ${spec} from ${file} not found`);
    if (target.endsWith(".tsx")) edges.push({ spec, file: target });
    else edges.push({ spec, url: pathToFileURL(target).href });
  }
  return { file, src, edges };
}

/**
 * The reachable .tsx graph from `entry`, grouped into strongly connected components (import cycles are real:
 * ui.tsx draws Lightbox/MarkdownViewer, which import ui.tsx), dependencies first.
 */
function graphOf(entry: string, stubUrl: string, lazyUrl: string): { nodes: Map<string, Node>; comps: Node[][] } {
  const nodes = new Map<string, Node>();
  const visit = (file: string): void => {
    if (nodes.has(file)) return;
    const node = readNode(file, stubUrl, lazyUrl);
    nodes.set(file, node);
    for (const e of node.edges) if (e.file) visit(e.file);
  };
  visit(entry);
  let index = 0;
  const idx = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const comps: Node[][] = [];
  const strong = (v: string): void => {
    idx.set(v, index);
    low.set(v, index++);
    stack.push(v);
    onStack.add(v);
    for (const e of nodes.get(v)!.edges) {
      const w = e.file;
      if (!w) continue;
      if (!idx.has(w)) {
        strong(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, idx.get(w)!));
    }
    if (low.get(v) === idx.get(v)) {
      const comp: Node[] = [];
      for (;;) {
        const w = stack.pop()!;
        onStack.delete(w);
        comp.push(nodes.get(w)!);
        if (w === v) break;
      }
      comps.push(comp);
    }
  };
  for (const file of nodes.keys()) if (!idx.has(file)) strong(file);
  return { nodes, comps };
}

/** What a lazy part's `import()` loads in the render check: a component that says it was never compiled, if drawn. */
const LAZY_PART = `export default function lazyPart() {
  throw new Error("settings-kit r1: the page drew a part its file loads lazily (an import() the file never makes statically), which the render check never compiles");
}
`;

/** Compiles `entry` and its relative .tsx imports with Solid's SSR preset, cached on disk by content hash. */
function compileCached(entry: string): string {
  mkdirSync(CACHE_DIR, { recursive: true });
  const stub = join(CACHE_DIR, "empty.mjs");
  const stubUrl = pathToFileURL(stub).href;
  if (!existsSync(stub)) writeFileSync(stub, "export default {};\n");
  const lazy = join(CACHE_DIR, "lazy-part.mjs");
  const lazyUrl = pathToFileURL(lazy).href;
  if (!existsSync(lazy) || readFileSync(lazy, "utf8") !== LAZY_PART) writeFileSync(lazy, LAZY_PART);
  const { nodes, comps } = graphOf(entry, stubUrl, lazyUrl);
  const outputs = new Map<string, string>();
  const keys = new Map<string, string>();
  for (const comp of comps) {
    const files = comp.map((n) => n.file).sort();
    const keyParts: string[] = [CACHE_VERSION, toolsKey()];
    for (const file of files) {
      const node = nodes.get(file)!;
      keyParts.push(file, node.src);
      for (const e of node.edges) keyParts.push(`${e.spec}=>${e.file ? keys.get(e.file)! : e.url}`);
    }
    const key = createHash("sha256").update(keyParts.join("\0")).digest("hex").slice(0, 32);
    const dir = join(CACHE_DIR, key);
    const outOf = (file: string): string => join(dir, `${files.indexOf(file)}.mjs`);
    for (const file of files) {
      outputs.set(file, outOf(file));
      keys.set(file, key); // a file in a cycle shares its component's key
    }
    if (files.every((file) => existsSync(outOf(file)))) continue;
    mkdirSync(dir, { recursive: true });
    const { esbuild, babel, solid } = compileTools();
    for (const file of files) {
      const node = nodes.get(file)!;
      const ts = esbuild.transformSync(node.src, { loader: "tsx", jsx: "preserve", target: "es2022" });
      const code = String(babel.transformSync(ts.code, { sourceType: "module", presets: [[solid, { generate: "ssr" }]], filename: file }).code);
      const rewritten = code.replace(SPECIFIER, (_m: string, head: string, q: string, spec: string) => {
        const known = node.edges.find((e) => e.spec === spec);
        let url: string;
        if (known) url = known.file ? pathToFileURL(outputs.get(known.file)!).href : known.url!;
        else if (spec.endsWith(".css")) url = stubUrl;
        else if (!spec.startsWith(".")) url = import.meta.resolve(spec); // an import the preset injected (solid-js/web)
        else throw new Error(`settings-kit r1: the compiled ${file} imports ${spec}, which its source does not`);
        return `${head}${q}${url}${q}`;
      });
      const out = outOf(file);
      const tmp = `${out}.${process.pid}.tmp`;
      writeFileSync(tmp, rewritten);
      renameSync(tmp, out);
    }
  }
  return outputs.get(entry)!;
}

/** Compiles a .tsx entry and its relative .tsx imports for Solid's SSR build (cached by content); its module path. */
export function compileSsr(entry: string): string {
  return compileCached(entry);
}

/** A test-side module: `*.test.helper.ts(x)` (never the screen's component). */
const HELPER_FILE = /\.test\.helper\.[cm]?[jt]sx?$/;

/**
 * Loads PageView and the screen's exports from one compiled SSR graph (cached on disk by content). The screen's test
 * can use `PageView` with its own forms for its other page checks. The screen's R1 helper module (`helper`, or a
 * helper named as `component`) supplies its named states and fixture views; a named export is read from it first.
 */
export async function loadR1Screen(screen: Screen, parts: R1Parts): Promise<R1Screen> {
  const component = fileURLToPath(parts.component);
  const helper = parts.helper ? fileURLToPath(parts.helper) : null;
  if (helper !== null)
    assert.match(
      helper,
      HELPER_FILE,
      `r1: ${screen}: R1Parts.helper must name a test helper module (a *.test.helper.tsx file beside the component), never a component: a screen's R1 named states and fixture views never sit in its chunk`,
    );
  // One entry per screen and its modules, so two tests loading the same screen from different modules never share one.
  const entry = join(CACHE_DIR, `entry-${screen}-${createHash("sha1").update(`${component}\n${helper ?? ""}`).digest("hex").slice(0, 8)}.tsx`);
  mkdirSync(CACHE_DIR, { recursive: true });
  const rel = (p: string): string => {
    const r = relative(CACHE_DIR, p);
    return r.startsWith(".") ? r : `./${r}`;
  };
  writeFileSync(
    entry,
    `export { PageView, tryAgain, formWordsFor, readFailedCoverOf } from ${JSON.stringify(rel(PAGE_TSX))};\nexport * as screen from ${JSON.stringify(rel(component))};\n${helper ? `export * as helper from ${JSON.stringify(rel(helper))};\n` : ""}`,
  );
  const out = compileCached(entry);
  const mod = (await import(pathToFileURL(out).href)) as {
    PageView: R1Screen["PageView"];
    tryAgain: R1Screen["tryAgain"];
    formWordsFor: (w: R1PageWords, form: FormStatus) => R1Sentences;
    readFailedCoverOf: (w: R1PageWords | undefined, failed: readonly FormBinding<any>[]) => FormBinding<any> | undefined;
    screen: Record<string, unknown>;
    helper?: Record<string, unknown>;
  };
  /** The export `name`'s value and where it came from: the helper's when it names it, else the component's. */
  const from = (name: string): { value: unknown; where: string } =>
    mod.helper && name in mod.helper ? { value: mod.helper[name], where: parts.helper!.href } : { value: mod.screen[name], where: parts.component.href };
  const wordsRead = from(parts.words);
  const words = wordsRead.value as R1Screen["words"] | undefined;
  assert.ok(words && (typeof words === "function" || typeof words.readFailed === "string"), `r1: ${screen}: ${wordsRead.where} exports no words "${parts.words}" ({ readFailed }, or one per form)`);
  const viewsRead = parts.views ? from(parts.views) : null;
  const views = viewsRead?.value as R1Screen["views"] | undefined;
  if (parts.views) assert.ok(views, `r1: ${screen}: ${viewsRead!.where} exports no views "${parts.views}"`);
  const editorsRead = parts.editors ? from(parts.editors) : null;
  const editors = editorsRead?.value as R1Screen["editors"] | undefined;
  if (parts.editors) assert.ok(editors, `r1: ${screen}: ${editorsRead!.where} exports no editors "${parts.editors}"`);
  const drawersRead = parts.rowDrawers ? from(parts.rowDrawers) : null;
  const rowDrawers = drawersRead?.value as R1Screen["rowDrawers"] | undefined;
  if (parts.rowDrawers) assert.ok(rowDrawers && (rowDrawers.model || rowDrawers.modelWorker || rowDrawers.modelPick || rowDrawers.list || rowDrawers.select || rowDrawers.choicesFrom || rowDrawers.number || rowDrawers.modelThinking || rowDrawers.fact || rowDrawers.fold || rowDrawers.reset || rowDrawers.group || rowDrawers.button || rowDrawers.needsWrite), `r1: ${screen}: ${drawersRead!.where} exports no row drawers "${parts.rowDrawers}" ({ model, modelWorker, modelPick, list, select, choicesFrom, number, modelThinking, fact, fold, reset, group, button, needsWrite })`);
  const valuesRead = parts.values ? from(parts.values) : null;
  const values = valuesRead?.value as R1Screen["values"] | undefined;
  if (parts.values) assert.ok(values && typeof values === "object" && Object.values(values).every((f) => typeof f === "function"), `r1: ${screen}: ${valuesRead!.where} exports no row values "${parts.values}" ({ [settingId]: (value) => Record<string, string> })`);
  const factsRead = parts.facts ? from(parts.facts) : null;
  const facts = factsRead?.value as R1Screen["facts"] | undefined;
  if (parts.facts) assert.ok(facts, `r1: ${screen}: ${factsRead!.where} exports no facts "${parts.facts}"`);
  const actionsRead = parts.actions ? from(parts.actions) : null;
  const actions = actionsRead?.value as R1Screen["actions"] | undefined;
  if (parts.actions) assert.ok(actions, `r1: ${screen}: ${actionsRead!.where} exports no actions "${parts.actions}"`);
  const optionsRead = parts.options ? from(parts.options) : null;
  const options = optionsRead?.value as R1Screen["options"] | undefined;
  if (parts.options) assert.ok(typeof options === "function", `r1: ${screen}: ${optionsRead!.where} exports no form options "${parts.options}" (ScreenFormOptions)`);
  const offerRead = parts.offer ? from(parts.offer) : null;
  const offer = offerRead?.value as OfferRead | undefined;
  if (parts.offer) assert.ok(offer && typeof offer.failed === "function", `r1: ${screen}: ${offerRead!.where} exports no offer read "${parts.offer}" ({ failed, retry? })`);
  const probeRead = parts.probe ? from(parts.probe) : null;
  const probe = probeRead?.value as ((id: string) => unknown) | undefined;
  if (parts.probe) assert.ok(typeof probe === "function", `r1: ${screen}: ${probeRead!.where} exports no probe "${parts.probe}" ((id) => value)`);
  const statesRead = parts.states ? from(parts.states) : null;
  const states = statesRead?.value as R1States | undefined;
  if (parts.states) assert.ok(states, `r1: ${screen}: ${statesRead!.where} exports no states "${parts.states}"`);
  if (statesRead)
    assert.match(
      statesRead.where === parts.component.href ? component : helper!,
      HELPER_FILE,
      `r1: ${screen}: ${statesRead.where} exports the R1 named states "${parts.states}": a screen's component exports no R1States; move them to a test helper beside it (e.g. <Screen>.r1.test.helper.tsx) and name it in R1Parts.helper`,
    );
  return {
    PageView: mod.PageView,
    tryAgain: mod.tryAgain,
    sentencesOf: (form) => mod.formWordsFor(words, form),
    readFailedCoverOf: (w, failed) => mod.readFailedCoverOf(w as never, failed),
    words,
    ...(views ? { views } : {}),
    ...(editors ? { editors } : {}),
    ...(rowDrawers ? { rowDrawers } : {}),
    ...(values ? { values } : {}),
    ...(facts ? { facts } : {}),
    ...(actions ? { actions } : {}),
    ...(options ? { options } : {}),
    ...(offer ? { offer } : {}),
    ...(probe ? { probe } : {}),
    ...(states ? { states } : {}),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Rendering the page over the screen's forms in each state, and checking every parity item's mark.
// ---------------------------------------------------------------------------------------------------------------------

const NO_TRANSPORT: Transport = async () => {
  throw new Error("r1: the render test's forms read and write in memory only");
};

/** A form read of the declarations' defaults: every setting the form holds, at its default. */
function defaultsOf(spec: FormSpec<any>): FormRead<any> {
  const values: Record<string, unknown> = {};
  for (const id of spec.settings as readonly string[]) {
    const d = declOf(id);
    assert.ok(d && isSetting(d), `r1: ${id} is no declared setting`);
    values[id] = d.default;
  }
  return { values: values as never };
}

/** The screen's real FormSpecs over an in-memory read (defaults) and a write that succeeds or fails on demand. */
export type WriteMode = "fail" | "partial" | "hang" | "notes";
/** What R1's failing reads say: the server's own text, which only the read-failed banner draws. */
export const R1_READ_FAILED = "r1: the server could not answer";
/** What the server says about a landed save in the saved-with-notes state. */
export const R1_NOTES: readonly string[] = ["r1: open chats pick it up at their next message.", "r1: a second note."];
/** The form's in-memory read answer with a named state's patch applied (item 49(1)). */
function patchedRead(spec: FormSpec<any>, patch: R1ReadPatch | undefined): FormRead<any> {
  const base = defaultsOf(spec);
  if (!patch) return base;
  const extra: Record<string, unknown> = {};
  if (patch.stored !== undefined) extra.stored = Object.fromEntries(patch.stored.map((id) => [id, true]));
  if (patch.needsWrite !== undefined) extra.needsWrite = patch.needsWrite;
  return { ...base, ...extra };
}
function fakeSpec(spec: FormSpec<any>, mode: { read?: "fail"; write?: WriteMode }, patch?: R1ReadPatch): FormSpec<any> {
  return {
    ...spec,
    read: (async () => {
      if (mode.read === "fail") throw new Error(R1_READ_FAILED);
      return patchedRead(spec, patch);
    }) as FormSpec<any>["read"],
    write: (async (): Promise<WriteAnswer<any>> => {
      if (mode.write === "fail") return { ok: false, outcome: "failed", message: "r1: the write failed", partial: false };
      if (mode.write === "partial") return { ok: false, outcome: "failed", message: "r1: one part didn't land", partial: true };
      if (mode.write === "hang") return new Promise<never>(() => {});
      if (mode.write === "notes") return { ok: true, read: defaultsOf(spec), notes: [...R1_NOTES] };
      return { ok: true, read: defaultsOf(spec) };
    }) as FormSpec<any>["write"],
  };
}

function makeForms(screen: Screen, mode: { read?: "fail"; write?: WriteMode } = {}, options?: ScreenFormOptions): FormBinding<any>[] {
  const specs = FORMS[screen] as readonly ScreenForm<Screen>[] | undefined;
  assert.ok(specs, `r1: ${screen} has no forms`);
  return formsOver(specs, mode, options);
}

/**
 * The render check's forms over these specs: each one in memory (fakeSpec), made with the screen's own options for it
 * (`R1Parts.options`), which see the whole list once made. Exported for the kit's own test of that wiring.
 */
export function formsOver(specs: readonly FormSpec<any>[], mode: { read?: "fail"; write?: WriteMode } = {}, options?: ScreenFormOptions, reads?: Readonly<Record<string, R1ReadPatch>>): FormBinding<any>[] {
  const forms: FormBinding<any>[] = [];
  const all = (): readonly FormBinding<any>[] => forms;
  for (const spec of specs) forms.push(recordParts(createForm(fakeSpec(spec, mode, reads?.[spec.label]), NO_TRANSPORT, plainCells, options?.(spec, all) ?? {}) as unknown as FormBinding<any>));
  return forms;
}

/** The parts the screen's editors bound on each form R1 made (`form.part`): by composite id, by part key, in bound order. */
const boundParts = new WeakMap<FormBinding<any>, Map<string, Map<string, PartSpec<any, any>>>>();

/**
 * Records every part the screen's editors bind on `form`, by wrapping its `part`. R1 learns a composite's parts from
 * a render over the form (the editor binds them as it draws), then drives the composite through those bindings.
 */
function recordParts(form: FormBinding<any>): FormBinding<any> {
  const seen = new Map<string, Map<string, PartSpec<any, any>>>();
  const part = form.part.bind(form);
  boundParts.set(form, seen);
  (form as { part: FormBinding<any>["part"] }).part = ((id: string, spec: PartSpec<any, any>) => {
    if (!seen.has(id)) seen.set(id, new Map());
    seen.get(id)!.set(spec.key, spec);
    return part(id as never, spec);
  }) as FormBinding<any>["part"];
  return form;
}

/** A composite's parts its editor bound on this form (a render over it binds them), each the form's one binding for it. */
export function partsOf(form: FormBinding<any>, id: string): PartBinding<any>[] {
  return [...(boundParts.get(form)?.get(id)?.values() ?? [])].map((spec) => form.part(id as never, spec));
}

/** Whether a setting is a composite: never a row, an editor draws it, through its parts or as a whole. */
export const isComposite = (id: string): boolean => declOf(id)?.kind === "composite";

/**
 * What a form's settings are drawn under, for the row checks: a setting's row (`<id>`); a composite's editor root
 * (`<id>`, when the editor marks it) and each part row its editor bound (`<id>#<key>`).
 */
export interface RowTarget {
  form: FormBinding<any>;
  /** The mark: the setting's id, or a part's `<id>#<key>`. */
  mark: string;
  binding: FieldBinding<any> | PartBinding<any>;
  /** For a composite's root and its parts: the composite's id. */
  composite?: string;
  /** A part row (its name is the part's label), not a setting's row or a composite's root. */
  part?: true;
}

export function rowTargets(forms: readonly FormBinding<any>[]): RowTarget[] {
  const out: RowTarget[] = [];
  for (const form of forms) {
    for (const id of form.spec.settings as readonly string[]) {
      const field = form.field(id as SettingOnlyId) as FieldBinding<any>;
      if (!isComposite(id)) {
        out.push({ form, mark: id, binding: field });
        // Item 93: a list setting its editor draws as one switch per item binds a part per item (`<id>#<item>`).
        for (const p of partsOf(form, id)) out.push({ form, mark: p.decl.id, binding: p, part: true });
        continue;
      }
      out.push({ form, mark: id, binding: field, composite: id });
      for (const p of partsOf(form, id)) out.push({ form, mark: p.decl.id, binding: p, composite: id, part: true });
    }
  }
  return out;
}

/** Sets each declared visibleWhen/enabledWhen condition through the screen's forms, so dependent rows render. */
function showConditionalRows(forms: readonly FormBinding<any>[]): void {
  const fields = new Map<string, FieldBinding<any>>();
  for (const form of forms) for (const id of form.spec.settings as readonly string[]) fields.set(id, form.field(id as SettingOnlyId) as FieldBinding<any>);
  for (const form of forms) {
    for (const id of form.spec.settings as readonly string[]) {
      const d = declOf(id);
      if (!d || !isSetting(d)) continue;
      for (const c of [d.visibleWhen, d.enabledWhen]) {
        if (!c) continue;
        const target = fields.get(c.setting);
        const cond = declOf(c.setting);
        if (!target || !cond || !isSetting(cond)) continue;
        // A condition on a composite (public-links.route: "account", "self", or a variant { via }) is a choice among
        // routes: left as read here, so the read state stays the screen's default, and the screen's named states show
        // the other routes' rows (their marks, headings and declared draws are checked across all the states).
        if (c.variant || (cond.kind !== "switch" && cond.kind !== "choice" && cond.kind !== "text" && cond.kind !== "number")) continue;
        if (typeof c.equals === "boolean" || cond.kind === "choice") target.pick(c.equals as never);
        else target.input(String(c.equals));
      }
    }
  }
}

/** What R1 edits: a declared setting's field, or a part of a composite its editor bound. */
type Editable = FieldBinding<any> | PartBinding<any>;

/**
 * The edits R1 tries on one binding, by its kind and rule, each a change through its own `pick` or `input`. A declared
 * text or number needs its rule (its kind alone says no valid text); a part's may have none.
 */
function editsOf(b: Editable): (() => void)[] {
  const d = b.decl as { kind: string; rule?: Rule; choices?: readonly unknown[]; scale?: number; default?: unknown };
  const isPart = "of" in b.decl;
  const before = b.value();
  const typed = (raws: readonly string[]) => raws.map((raw) => () => b.input(raw));
  if (d.kind === "switch") return [() => b.pick(!before as never)];
  if (d.kind === "choice") return (d.choices ?? []).filter((c) => !same(c, before)).map((c) => () => b.pick(c as never));
  if (d.kind === "number" && d.rule?.kind === "whole") {
    const scale = d.scale ?? 1;
    return typed([String(d.rule.min), String(d.rule.max), ...(typeof d.default === "number" ? [String(d.default / scale)] : [])]);
  }
  if (d.kind === "number" && !d.rule && isPart) return typed(["1", "2"]);
  if (d.kind === "text" && d.rule) return typed(d.rule.kind === "text" ? ["x", "  x  ", "x".repeat(Math.max(d.rule.min ?? 0, 1)), "x".repeat(d.rule.max)] : ["x", "/srv/x", "https://example.com"]);
  if (d.kind === "text" && isPart) return typed(["x", "y"]);
  return [];
}

/**
 * What R1 may edit in a form, in page order: each declared setting's field, and for a composite each part its editor
 * bound (a render over the form binds them). A part that is off now (an enabled-when of its own) is left alone.
 */
function editablesOf(form: FormBinding<any>): Editable[] {
  const out: Editable[] = [];
  for (const id of form.spec.settings as readonly string[]) {
    const d = declOf(id);
    if (!d || !isSetting(d)) continue;
    if (d.kind === "composite") out.push(...partsOf(form, id).filter((p) => p.disabled() === null));
    else {
      out.push(form.field(id as SettingOnlyId) as FieldBinding<any>);
      for (const p of partsOf(form, id)) if (p.disabled() === null) out.push(p);
    }
  }
  return out;
}

/**
 * Puts forms R1 is about to edit in place and draws them once, so the screen's editors bind their parts; answers the
 * drawer for every later render of those forms (in the same state).
 */
export type Primer = (forms: readonly FormBinding<any>[]) => Promise<() => string>;

/** The plain primer: the forms as read, drawn by `render`. */
export const primerOver =
  (render: (forms: readonly FormBinding<any>[]) => string): Primer =>
  async (forms) => {
    render(forms);
    return () => render(forms);
  };

/**
 * The screen's primer: its named state `primeFrom` entered over the forms (its own enter(), no sample values), and the
 * page drawn with that state's bindings; without one, the forms as read.
 */
export function primerOf(loaded: R1Screen, page: Page<any>, html: (f: () => unknown) => string, primeFrom?: string): Primer {
  const { PageView, words, views, editors, rowDrawers, values, facts, actions, offer, probe, states } = loaded;
  const state = primeFrom === undefined ? undefined : states?.[primeFrom];
  if (primeFrom !== undefined) assert.ok(state, `r1: R1Parts.primeFrom names "${primeFrom}", which isn't one of the screen's named states (R1Parts.states)`);
  return async (forms) => {
    const b: R1Bindings = state ? await state.enter({ forms }) : {};
    const draw = () =>
      html(() =>
        PageView({
          page,
          forms,
          words,
          views: b.views ?? views,
          editors,
          ...(rowDrawers ? { rowDrawers } : {}),
          ...(values ? { values } : {}),
          facts: { ...facts, ...b.facts },
          actions: { ...actions, ...b.actions },
          ...(offer ? { offer } : {}),
          ...((b.probe ?? probe) ? { probe: b.probe ?? probe } : {}),
          ...(b.folds ? { openFolds: b.folds } : {}),
        }),
      );
    draw();
    return draw;
  };
}

/**
 * Why nothing could be edited to show `what`, for the assertion: and, when a composite of these forms bound no parts
 * (its editor drew no rows), where to name the state that draws them.
 */
export function noEditMessage(screen: string, what: string, forms: readonly FormBinding<any>[], primeFrom?: string): string {
  const bare = forms.flatMap((f) => (f.spec.settings as readonly string[]).filter((id) => isComposite(id) && partsOf(f, id).length === 0));
  const head = `r1: ${screen}: no drawn field can be changed to show ${what}`;
  if (bare.length === 0) return head;
  return primeFrom === undefined
    ? `${head}: ${bare.join(", ")} bind no parts as read (their editors draw no rows); name a named state whose editors draw them in R1Parts.primeFrom`
    : `${head}: ${bare.join(", ")} bind no parts in R1Parts.primeFrom's state "${primeFrom}" either`;
}

/**
 * Makes one valid edit in the screen's forms so a save can fail: a declared field, or a part of a composite its editor
 * bound. Answers the edited binding's id (`<id>`, or a part's `<id>#<key>`), or null when nothing drawn can be changed.
 */
export function makeDirty(forms: readonly FormBinding<any>[]): string | null {
  // A shown row first (a changed row must be drawn to check its name), else a hidden one (a form whose rows are
  // hidden in the read state, e.g. behind a route's visibleWhen, still has its save-failed state checked).
  for (const shownOnly of [true, false]) {
    for (const form of forms) {
      for (const b of editablesOf(form)) {
        if (b.shown() !== shownOnly) continue;
        for (const edit of editsOf(b)) {
          edit();
          if (form.dirty() && b.problem() === null && form.problem() === null) return b.decl.id;
          form.discard();
        }
      }
    }
  }
  return null;
}

/**
 * A composite's problem across its parts (FormSpec.check) is said on the page under `<id>#problems` of one of its
 * form's settings (the composite's editor root, or a row beside it). For each form, R1 looks for one edit of one part
 * that its own rule takes and the form's check refuses; when there is one, the page is drawn in that state. Answers how
 * many states were drawn, and each missing line.
 */
export async function checkLineProblems(
  makeForms: () => FormBinding<any>[],
  render: (forms: readonly FormBinding<any>[]) => string,
  prime: Primer = primerOver(render),
): Promise<{ states: number; problems: string[] }> {
  const problems: string[] = [];
  let states = 0;
  const n = makeForms().length;
  for (let i = 0; i < n; i++) {
    const forms = makeForms();
    const form = forms[i]!;
    if (!form.spec.check) continue;
    for (const f of forms) await f.load();
    showConditionalRows(forms);
    const draw = await prime(forms);
    const ids = form.spec.settings as readonly string[];
    const fieldsOk = () => ids.every((id) => (form.field(id as SettingOnlyId) as FieldBinding<any>).problem() === null);
    const sentenceNow = () => form.spec.check!(Object.fromEntries(ids.map((id) => [id, form.field(id as SettingOnlyId).value()])) as never);
    found: for (const id of ids.filter(isComposite)) {
      for (const p of partsOf(form, id).filter((x) => x.disabled() === null)) {
        for (const edit of editsOf(p)) {
          edit();
          const sentence = fieldsOk() ? sentenceNow() : null;
          if (sentence) {
            states++;
            const out = draw();
            const lines = ids.flatMap((sid) => elementsOf(out, `${sid}#problems`)).map(textOf);
            if (!lines.some((l) => l.includes(sentence))) problems.push(`${form.label}: "${sentence}" (its check, after an edit of ${p.decl.id}) is said under no <id>#problems line of its settings (${id}#problems)`);
            break found;
          }
          form.discard();
        }
      }
    }
  }
  return { states, problems };
}

/** A form's save as its screen sends it: an own-confirm form through its hold's open confirm, any other its save. */
function sendOf(form: FormBinding<any>): ReturnType<FormBinding<any>["save"]> {
  if (form.saves !== "own-confirm") return form.save();
  const held = createHeld(form);
  assert.ok(held.begin(), `r1: ${form.label}'s confirm doesn't open over a valid edit`);
  return held.confirm();
}

/** The element whose start tag begins at `start`, whole (its tag through its matching close), in a string render. */
function elementAt(out: string, start: number): string | null {
  const name = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(out.slice(start))?.[1];
  if (!name) return null;
  if (/^(input|br|img|hr|meta|link)$/i.test(name)) return out.slice(start, out.indexOf(">", start) + 1);
  const tag = new RegExp(`<(/?)${name}(?=[\\s>/])[^>]*>`, "g");
  tag.lastIndex = start;
  let depth = 0;
  for (let m = tag.exec(out); m; m = tag.exec(out)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return out.slice(start, m.index + m[0].length);
  }
  return out.slice(start);
}

/** Every element carrying `data-item="<mark>"`, whole (its tag through its matching close), in a string render. */
export function elementsOf(out: string, mark: string): string[] {
  const found: string[] = [];
  const needle = `data-item="${mark}"`;
  for (let at = out.indexOf(needle); at >= 0; at = out.indexOf(needle, at + needle.length)) {
    const el = elementAt(out, out.lastIndexOf("<", at));
    if (el !== null) found.push(el);
  }
  return found;
}

/** Every element carrying `attr="value"`, whole (its tag through its matching close), in a string render. */
export function elementsByAttribute(out: string, attr: string, value: string): string[] {
  const found: string[] = [];
  const needle = ` ${attr}="${value}"`;
  for (let at = out.indexOf(needle); at >= 0; at = out.indexOf(needle, at + needle.length)) {
    const el = elementAt(out, out.lastIndexOf("<", at));
    if (el !== null) found.push(el);
  }
  return found;
}

/** What R1's failing facts say as their error: a server's own text, which a page never draws while its read failed. */
export const R1_FACT_RAW = "r1: the fact's server said no";

/**
 * Each fact bound as failing, its error the server's own text (R1_FACT_RAW), as a binding that passed it on would:
 * drawn in the read-failed state, the page must say none of it.
 */
export const failingFacts = (facts: Readonly<Record<string, FactBinding>> | undefined): Record<string, FactBinding> =>
  Object.fromEntries(Object.entries(facts ?? {}).map(([id, f]) => [id, { decl: f.decl, text: () => null, loading: () => false, error: () => R1_FACT_RAW }]));

/**
 * The server's texts (`raws`) a read-failed render draws anywhere but its read-failed banner (`frame:<screen>#load-error`,
 * which says the read's reason by design): a row, a fact or a line repeating the server's text is the item 58 defect.
 */
export function rawOutsideBanner(out: string, screen: string, raws: readonly string[]): string[] {
  let rest = out;
  for (const el of elementsOf(out, `frame:${screen}#load-error`)) rest = rest.replace(el, "");
  return raws.filter((r) => rest.includes(r));
}

/** The element with this id, whole, in a string render; null when there is none. */
export function elementById(out: string, id: string): string | null {
  const at = out.indexOf(` id="${id}"`);
  return at < 0 ? null : elementAt(out, out.lastIndexOf("<", at));
}

/** Every element whose class list has this class, whole, in a string render. */
export function elementsByClass(out: string, cls: string): string[] {
  return [...out.matchAll(new RegExp(`<[a-zA-Z][^>]*\\sclass="(?:[^"]*\\s)?${cls}(?:\\s[^"]*)?"[^>]*>`, "g"))].map((m) => elementAt(out, m.index!) ?? m[0]);
}

/** A page's items, groups opened. */
function itemsOf(items: readonly PageItem<Screen>[]): PageItem<Screen>[] {
  return items.flatMap((it) => ("group" in it ? itemsOf(it.items) : [it]));
}

/**
 * A control's name and description, as a browser computes them over a string render (for what the kit draws): the
 * name from aria-labelledby, else aria-label, else its wrapping label's text (`label`); the description from
 * aria-describedby. aria-hidden parts of a wrapping label are left out; a referenced element counts whole.
 */
export function accessibleOf(out: string, control: string, label: string): { name: string; description: string } {
  const refs = (attr: string) => (new RegExp(`\\s${attr}="([^"]*)"`).exec(control)?.[1] ?? "").split(" ").filter(Boolean);
  const textOfRefs = (ids: string[]) => ids.map((id) => textOf(elementById(out, id) ?? "")).filter(Boolean).join(" ");
  const labelledBy = refs("aria-labelledby");
  const name = labelledBy.length ? textOfRefs(labelledBy) : (/\saria-label="([^"]*)"/.exec(control)?.[1] ?? textOf(withoutHidden(label)));
  return { name, description: textOfRefs(refs("aria-describedby")) };
}

/** A piece of a render with every aria-hidden subtree taken out: what a name or a description is computed over. */
export function withoutHidden(out: string): string {
  for (let m = /<[a-zA-Z][^>]*\saria-hidden="true"[^>]*>/.exec(out); m; m = /<[a-zA-Z][^>]*\saria-hidden="true"[^>]*>/.exec(out)) {
    const el = elementAt(out, m.index) ?? m[0];
    out = out.slice(0, m.index) + out.slice(m.index + el.length);
  }
  return out;
}

/**
 * A drawn row's visible name, as a browser computes it for the kit's rows and editors: the text the row's own root
 * names in aria-labelledby (resolved in `out`, the whole render: a section's heading, or an element inside the row),
 * else the text of its first legend, label or .field-label, aria-hidden parts counted too: a label's text is the
 * label alone (Changed or any other mark stays outside the naming element). A group may be named by the
 * section heading it sits under, when that heading's words are the declaration's label.
 */
export function rowNameOf(row: string, out: string = row): string | null {
  const open = /^<[^>]*>/.exec(row)?.[0] ?? "";
  const labelledBy = /\saria-labelledby="([^"]*)"/.exec(open)?.[1]?.split(/\s+/).filter(Boolean) ?? [];
  if (labelledBy.length) return labelledBy.map((id) => textOf(withoutHidden(elementById(out, id) ?? ""))).filter(Boolean).join(" ");
  const m = /<(?:legend|label)\b|<[a-zA-Z][a-zA-Z0-9-]*\s[^>]*class="(?:[^"]*\s)?field-label(?:\s[^"]*)?"/.exec(row);
  if (!m) return null;
  return textOf(elementAt(row, m.index) ?? "");
}

/** What a piece of a render says: tags dropped, entities read, spaces collapsed. */
export const textOf = (html: string): string =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

/** Quotes read alike: curly ‘’ and “” as straight ' and ", so a parity word and the page's text compare whichever they use. */
export const plainQuotes = (s: string): string => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');

/** The words a parity item quotes ("…" or “…”), from its text before the inventory's notes, quotes made plain. */
export const quotesOf = (text: string): string[] => [...plainQuotes(text.split(" — ")[0]!).matchAll(/"([^"]+)"/g)].map((m) => m[1]!);

/**
 * Whether one of `texts` (each one marked element's text) says the quoted words `q`, quotes made plain on both sides:
 * a `<name>` or `{name}` placeholder stands for any text, a leading "… " for the start of the sentence and a trailing " …" for its
 * end ("Unavailable: …"), so only the rest is looked for; a "…" written onto a word ("Checking…") is the word's own. Each element is matched on its own, so a placeholder never spans two banners.
 */
export function saysQuote(q: string, texts: readonly string[]): boolean {
  const tail = plainQuotes(q)
    .replace(/^(?:…|\.\.\.)\s+/, "")
    .replace(/\s+(?:…|\.\.\.)$/, "");
  const parts = tail.split(/<[^<>]+>|\{[^{}]+\}/);
  const plain = texts.map(plainQuotes);
  if (parts.length === 1) return plain.some((t) => t.includes(tail));
  const re = new RegExp(parts.map(escapeRe).join(".+?"));
  return plain.some((t) => re.test(t));
}

/** The words a parity item quotes that none of `texts` (its marked elements' texts) says (`saysQuote`); `exempt` words are left out. */
export function unsaidWords(text: string, texts: readonly string[], exempt: readonly string[] = []): string[] {
  const skip = exempt.map(plainQuotes);
  return quotesOf(text).filter((q) => !skip.includes(q) && !saysQuote(q, texts));
}

/**
 * The texts an item's quoted words are looked for in: its marked elements in its own state's render (or the read
 * state's), in every named state that draws its mark, and the words the screen announces through the app's one live
 * region in its named states (`spoken`, item 44: announcements count as drawn text, a sentence said after the act,
 * when the mark it belongs to may no longer be drawn). `own` may be several renders (item 153: the partial states);
 * a quote found in any of them is said. A quoted word found in none of them is unsaid.
 */
export function textsOfMark(to: string, own: string | readonly string[], named: readonly string[], spoken: readonly string[] = []): string[] {
  const owns = typeof own === "string" ? [own] : own;
  return [...[...owns, ...named].flatMap((out) => elementsOf(out, to).flatMap((el) => [textOf(el), ...placeholdersOf(el), ...titlesOf(el)])), ...spoken.filter(Boolean)];
}

/**
 * The title attributes of a marked element and of every element inside it (item 95): words a browser shows on hover.
 * Entities are read as their characters and tags stay text, so a "<provider>" placeholder in a title still matches.
 */
export function titlesOf(el: string): string[] {
  return [...el.matchAll(/\stitle="([^"]*)"/g)].map((m) => attrTextOf(m[1]!)).filter(Boolean);
}

/** An attribute's words as a browser reads them: entities decoded, whitespace collapsed, tags never stripped. */
const attrTextOf = (s: string): string =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

/** The placeholder words of every box in an element: text a person sees in an empty box, so a quote may match them. */
export function placeholdersOf(el: string): string[] {
  return [...el.matchAll(/<(?:input|textarea)\b[^>]*\splaceholder="([^"]*)"/g)].map((m) => textOf(m[1]!)).filter(Boolean);
}

/**
 * A named state's problems: a `shows` target that isn't one of the screen's parity targets (a typo would pass), or one
 * its render doesn't mark.
 */
export function stateProblems(name: string, state: Pick<R1State, "shows">, targets: ReadonlySet<string>, marks: ReadonlySet<string>): string[] {
  return state.shows.flatMap((to) =>
    !targets.has(to) ? [`${name}: ${to} is no parity target of the screen`] : !marks.has(to) ? [`${name}: ${to} isn't drawn in this state`] : [],
  );
}

/** Every control in a render (input, button, select, textarea), and whether it is off. */
const controlsOf = (out: string): { tag: string; off: boolean }[] =>
  [...out.matchAll(/<(input|button|select|textarea)\b[^>]*>/g)].map((m) => ({ tag: m[0], off: /\sdisabled(?:=""|\s|>|\/)/.test(m[0]) }));

const LOCAL_SOURCE_CACHE = new Map<string, string | null>();
const readLocalSource = (file: string): string | null => {
  if (!LOCAL_SOURCE_CACHE.has(file)) {
    const p = join(ROOT, file);
    LOCAL_SOURCE_CACHE.set(file, existsSync(p) ? readFileSync(p, "utf8") : null);
  }
  return LOCAL_SOURCE_CACHE.get(file) ?? null;
};

/**
 * Items 145 + 150: whether a drawn control is a registered view-only local control — a button (kind left out) or an
 * input (`kind: "input"`, a search or filter box) — that changes no setting and sends no write, so R1's
 * off-before-read and reading-line rules skip it (it stays usable while the page reads, as today's Memory help does).
 * It takes BOTH the control's `data-local="<name>"` attribute AND a LOCAL_BUTTONS entry naming its file, its name and
 * its kind (an `<input>`/`<textarea>`/`<select>` tag is an input, any other control a button), whose file draws that
 * literal control — never data-local alone, so an unregistered control can't escape the rules. A registered input
 * whose file is bound to a setting (a field binding or a form write, item 150) is never skipped. `registry` and
 * `source` let tests supply their own registry and files.
 */
export function isLocalButton(tag: string, registry: readonly LocalButtonEntry[] = LOCAL_BUTTONS, source: (file: string) => string | null = readLocalSource): boolean {
  const name = /\sdata-local="([^"]+)"/.exec(tag)?.[1];
  if (!name) return false;
  const kind = /^<(?:input|textarea|select)\b/.test(tag) ? "input" : "button";
  return registry.some(
    (e) =>
      e.name === name &&
      (e.kind ?? "button") === kind &&
      e.why.trim() !== "" &&
      (source(e.file) ?? "").includes(`data-local="${name}"`) &&
      !(e.kind === "input" && settingBoundReason(source(e.file) ?? "") !== null),
  );
}

/**
 * Item 171: whether a control is the kit fold drawer's exclusive summary (data-fold="exclusive", class fold-summary),
 * usable while the page reads like master's Accounts tabs (ProviderKeys.tsx:104-128, :69-76). Accepted ONLY when
 * src/components/form/fold-view.tsx literally draws that marker with the fold-summary class.
 */
function isExclusiveFoldSummary(tag: string, source: (file: string) => string | null = readLocalSource): boolean {
  if (!/\sdata-fold="exclusive"/.test(tag) || !/\sclass="[^"]*\bfold-summary\b/.test(tag)) return false;
  const text = source("src/components/form/fold-view.tsx") ?? "";
  return text.includes('data-fold="exclusive"') && text.includes("fold-summary");
}

/** Controls left on before the page's read (item 145: registered view-only local buttons are skipped; item 171: the kit's exclusive fold summary, master's usable tab). One tag each. */
export function beforeReadProblems(out: string, registry: readonly LocalButtonEntry[] = LOCAL_BUTTONS, source: (file: string) => string | null = readLocalSource): string[] {
  return controlsOf(out)
    .filter((c) => !c.off && !isLocalButton(c.tag, registry, source) && !isExclusiveFoldSummary(c.tag, source))
    .map((c) => c.tag);
}

/**
 * Item 171: an exclusive fold summary drawn while the page reads must stay usable (not disabled), as master's Accounts
 * tabs are while loading (ProviderKeys.tsx:104-128). Each disabled exclusive summary tag, one line.
 */
export function exclusiveFoldProblems(out: string): string[] {
  return [...out.matchAll(/<button\b[^>]*\sdata-fold="exclusive"[^>]*>/g)].map((m) => m[0]).filter((tag) => /\sdisabled(?:=""|\s|>|\/)/.test(tag));
}

/** One fold a page declares: a folded section (`fold` on the section) or a folded group (`fold` on a group item). */
export interface DeclaredFold {
  /** Where the page declares it: a section's id, or a group's path as `data-fold-group` names it (`<section id>/<index>`, nested `<path>.<index>`). */
  where: string;
  kind: "section" | "group";
  /** The section holding it: a folded section is its own id. */
  sectionId: string;
  summary: string;
  exclusive: boolean;
}

/** Item 185: every fold a page declares, in page order: folded sections and folded group items (groups opened, nested ones included). */
export function declaredFoldsOf(page: Page<Screen>): DeclaredFold[] {
  const out: DeclaredFold[] = [];
  const walk = (items: readonly PageItem<Screen>[], pathAt: (i: number) => string, sectionId: string): void => {
    items.forEach((it, i) => {
      if (!("group" in it)) return;
      const where = pathAt(i);
      const fold = (it as { fold?: FoldSpec<Screen> }).fold;
      if (fold) out.push({ where, kind: "group", sectionId, summary: fold.summary, exclusive: fold.exclusive !== undefined });
      walk(it.items, (j) => `${where}.${j}`, sectionId);
    });
  };
  for (const sec of page.sections) {
    if (sec.fold) out.push({ where: sec.id, kind: "section", sectionId: sec.id, summary: sec.fold.summary, exclusive: sec.fold.exclusive !== undefined });
    walk(sec.items, (i) => `${sec.id}/${i}`, sec.id);
  }
  return out;
}

/**
 * Item 185 (desk 4 D7): every fold the page declares must have its summary PRESENT while the page reads and usable (not
 * disabled), as master's Accounts tabs stay on screen and usable while loading (ProviderKeys.tsx:104-128). Item 171's
 * `exclusiveFoldProblems` only checks disabled attributes on summaries that exist, so a screen hiding its folds while
 * reading passed vacuously. A missing summary is one problem naming the fold (its words and where the page declares
 * it). A folded section that draws nothing in this render by its own conditions (`hiddenSections`) is checked in its
 * own state, not here.
 */
export function foldSummaryProblems(page: Page<Screen>, out: string, hiddenSections: ReadonlySet<string> = new Set()): string[] {
  const problems: string[] = [];
  for (const fold of declaredFoldsOf(page)) {
    if (hiddenSections.has(fold.sectionId)) continue;
    const label = `fold "${fold.summary}" (${fold.where})`;
    const host = fold.kind === "section" ? elementsByAttribute(out, "data-section", fold.where)[0] : elementsByAttribute(out, "data-fold-group", fold.where)[0];
    const button = host === undefined ? undefined : elementsByClass(host, "fold-summary")[0];
    if (!button) {
      problems.push(`${label}: its summary isn't drawn while reading (every declared fold's summary stays present and usable while reading, as master's Accounts tabs do)`);
      continue;
    }
    const tag = /^<button\b[^>]*>/.exec(button)?.[0] ?? "";
    if (/\sdisabled(?:=""|\s|>|\/)/.test(tag)) {
      problems.push(`${label}: its summary is disabled while reading (every declared fold's summary stays usable while reading, as master's Accounts tabs do)`);
      continue;
    }
    if (!textOf(button).includes(fold.summary)) problems.push(`${label}: its summary doesn't say "${fold.summary}" while reading (drew "${textOf(button)}")`);
  }
  return problems;
}

/**
 * Item 185: the page's sections that draw nothing while these forms read, from the same `sectionState` PageView reads:
 * a section whose own `when` fails or whose every declared item is hidden now. A folded section there is not a missing
 * fold summary: it is checked in its own state.
 */
function hiddenSectionsOf(
  page: Page<Screen>,
  forms: readonly FormBinding<any>[],
  facts: Readonly<Record<string, FactBinding>> | undefined,
  actions: Readonly<Record<string, PageAction>> | undefined,
  probe: ((id: string) => unknown) | undefined,
): Set<string> {
  const formOf = (id: string): FormBinding<any> | undefined => forms.find((f) => (f.spec.settings as readonly string[]).includes(id));
  const valueOf = (id: string): unknown => {
    const form = formOf(id);
    return form ? form.field(id as SettingOnlyId).value() : probe?.(id);
  };
  const shownDecl = (decl: { visibleWhen?: Condition }): boolean => {
    const c = decl.visibleWhen;
    if (!c) return true;
    const form = formOf(c.setting);
    if (!form) return true;
    const field = form.field(c.setting as SettingOnlyId);
    return field.shown() && same(conditionValue(c, field.value()), c.equals);
  };
  const world: SectionWorld = {
    holds: (when) => pageConditionHolds(when, valueOf(when.setting)),
    shown: (id) => {
      const form = formOf(id);
      if (form) return form.field(id as SettingOnlyId).shown();
      const fact = facts?.[id];
      if (fact) return shownDecl(fact.decl);
      const action = actions?.[id];
      if (action) return shownDecl("of" in action.decl ? action.decl.of : action.decl);
      return true;
    },
    unavailable: () => null,
  };
  return new Set(page.sections.filter((s) => sectionState(s, world).hidden !== undefined).map((s) => s.id));
}

/** Controls off while the page reads that don't name the page's "Not read yet." line (item 145: registered local buttons skipped). */
export function readingLineProblems(out: string, lineId: string, registry: readonly LocalButtonEntry[] = LOCAL_BUTTONS, source: (file: string) => string | null = readLocalSource): string[] {
  const names = new RegExp(`\\saria-describedby="(?:[^"]*\\s)?${escapeRe(lineId)}(?:\\s[^"]*)?"`);
  return controlsOf(out)
    .filter((c) => c.off && !isLocalButton(c.tag, registry, source) && !names.test(c.tag))
    .map((c) => c.tag);
}

export const marksOf = (out: string): Set<string> => new Set([...out.matchAll(/data-item="([^"]+)"/g)].map((m) => m[1]!));
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export interface ParityItem {
  to: string | null;
  text?: string;
}

/**
 * The `frame:<screen>#<part>` parts the Settings frame draws for each screen, not the screen's page: its heading, the
 * where-kept words, its way in (the rail's entry), the footer's line naming its field problems, and its chunk's
 * failed and loading states. Frame's own tests hold them, so R1 skips exactly these.
 * Frame's own list, `FRAME_DRAWS` (src/lib/settings/frame-draws.ts): R1 keeps no copy of it.
 */
export const frameDrawnParts = (): ReadonlySet<string> => new Set(FRAME_DRAWS);

/** The `frame:<screen>#<part>` parts the kit's own page states draw, whether marked today or still to come: never the frame's. */
export const KIT_PAGE_PARTS: readonly string[] = ["form", "intro", "loading", "load-error", "save-error", "save-notes"];

/** The `frame:<screen>#<part>` parts the kit's rows and PageView mark (src/components/form/): never the frame's to skip. */
export function kitDrawnParts(): ReadonlySet<string> {
  const dir = dirname(PAGE_TSX);
  const sources = readdirSync(dir).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(join(dir, f), "utf8"));
  return new Set(sources.flatMap((source) => [...source.matchAll(/`frame:\$\{[A-Za-z_.()]+\}#([a-z-]+)`/g)].map((m) => m[1]!)));
}

/**
 * Why R1 doesn't look for a parity target in the page, or null when it must find it there:
 * - `retired:<store>:<key>`: nothing draws it; shared/settings/parity.test.ts holds it against RETIRED;
 * - `frame:<screen>#<part>` of this screen with `part` in `frameDraws`: the frame draws it.
 * Every other target is looked for, frame: targets the kit draws (`#form`, `#loading`, `#load-error`, …) included.
 */
export function notInPage(to: string | null, screen: Screen, frameDraws: ReadonlySet<string>): string | null {
  if (to === null) return null;
  if (to.startsWith("retired:")) return "retired";
  const m = /^frame:([a-z-]+)#([a-z-]+)$/.exec(to);
  if (m && m[1] === screen && frameDraws.has(m[2]!)) return "the frame draws it";
  return null;
}

/**
 * The parity items whose mark isn't drawn, each as `<id> → <target>`: an item is looked for in its state's marks
 * (`where`, by target) or else the read state's (`drawn`); an unmapped item is always missing; a target the page
 * never draws (`notInPage`) is left to whoever does.
 */
export function missingMarks(
  screen: Screen,
  items: readonly (readonly [string, ParityItem])[],
  drawn: ReadonlySet<string>,
  where: Readonly<Record<string, ReadonlySet<string>>>,
  frameDraws: ReadonlySet<string>,
  /** The marks of the screen's named states (`R1State`): an item one of them draws is found there too. */
  named: readonly ReadonlySet<string>[] = [],
  /** Behaviour-only items a test proves (`R1Parts.provenBy`): no mark is looked for. */
  proven: ReadonlySet<string> = new Set(),
  /** Item 93 switch lists: their item marks `<id>#<item>` stand for the setting's mark `<id>`. */
  switchLists: ReadonlySet<string> = new Set(),
): string[] {
  const foundIn = (marks: ReadonlySet<string>, to: string): boolean => marks.has(to) || (switchLists.has(to) && [...marks].some((m) => m.startsWith(`${to}#`)));
  return items
    .filter(([id]) => !proven.has(id))
    .filter(([, it]) => it.to === null || (notInPage(it.to, screen, frameDraws) === null && !foundIn(where[it.to] ?? drawn, it.to) && !named.some((m) => foundIn(m, it.to!))))
    .map(([id, it]) => `${id} → ${it.to ?? "(unmapped)"}`);
}

/**
 * What is wrong with a screen's `provenBy` list, one line each:
 * - an id that isn't one of the screen's parity items;
 * - a file that doesn't exist, or holds no test (`test(` or `it(`) with exactly that title;
 * - an item whose mark is drawn in some state (`marks`): it is proven by its mark, so it comes off the list.
 * `read` gives a file's text by its path from the project root (the project's own files by default).
 */
export function provenByProblems(
  items: readonly (readonly [string, ParityItem])[],
  provenBy: Readonly<Record<string, ProvenBy>>,
  marks: readonly ReadonlySet<string>[],
  read: (file: string) => string | null = (file) => (existsSync(join(ROOT, file)) ? readFileSync(join(ROOT, file), "utf8") : null),
): string[] {
  const problems: string[] = [];
  for (const [id, by] of Object.entries(provenBy)) {
    const it = items.find(([i]) => i === id)?.[1];
    if (!it) {
      problems.push(`${id}: no such parity item on this screen`);
      continue;
    }
    const text = read(by.file);
    if (text === null) problems.push(`${id}: ${by.file} doesn't exist`);
    else if (!new RegExp(`\\b(?:test|it)\\(\\s*(["'\`])${escapeRe(by.test)}\\1`).test(text)) problems.push(`${id}: ${by.file} has no test "${by.test}"`);
    if (it.to && marks.some((m) => m.has(it.to!))) problems.push(`${id}: ${it.to} is drawn, so its mark proves it: take it off provenBy`);
  }
  return problems;
}

/** The parity items of one screen (shared/settings/parity/<screen>.json, gathered: `to` is a declaration, a part, or a frame part). */
export function parityItemsOf(screen: Screen): [string, ParityItem][] {
  const parity: { screens: Record<string, string>; items: Record<string, ParityItem> } = readParity();
  return Object.entries(parity.items).filter(([id]) => parity.screens[id.split("-")[0]!] === screen);
}

/**
 * The screen's named states (`R1Parts.states`), each drawn by PageView: from forms over these specs made with the
 * screen's options and read (conditional rows shown), put in the state by its `enter`, and drawn with the bindings it
 * answers over the screen's own. In the states' order. Each carries the forms it drew over, so its rows can be checked.
 */
export async function drawNamedStates(
  loaded: R1Screen,
  page: Page<any>,
  specs: readonly FormSpec<any>[],
  html: (f: () => unknown) => string,
): Promise<{ name: string; out: string; marks: Set<string>; running: Set<string>; spoken: string; forms: readonly FormBinding<any>[]; actions: readonly PageAction[]; slotProblems: string[]; needsWriteProblems: string[]; views?: R1Screen["views"]; facts: Readonly<Record<string, FactBinding>> }[]> {
  const { PageView, words, views, editors, rowDrawers, values, facts, actions, options, offer, probe, states } = loaded;
  const named: { name: string; out: string; marks: Set<string>; running: Set<string>; spoken: string; forms: readonly FormBinding<any>[]; actions: readonly PageAction[]; slotProblems: string[]; needsWriteProblems: string[]; views?: R1Screen["views"]; facts: Readonly<Record<string, FactBinding>> }[] = [];
  const clearSpoken = () => {
    const held = announcement();
    if (held) unannounce(held);
  };
  // A named state opens a confirm by calling its binding's press with an ask that waits (item 65): each state starts
  // with no confirm open on the actions seen so far, as a fresh visit does.
  const seenActions: PageAction[] = Object.values(actions ?? {});
  for (const [name, state] of Object.entries(states ?? {})) {
    const forms = formsOver(specs, {}, options, state.reads);
    for (const f of forms) await f.load();
    showConditionalRows(forms);
    clearSpoken();
    // Desk 2 (c) / item 111: one tick before the state sets itself up, so the previous render's deferred SSR cleanup
    // (cleanNode: a view's or row's onCleanup) has run first and can't wipe what this state prepares (an action error).
    await new Promise((r) => setTimeout(r, 0));
    clearActionConfirms(seenActions);
    const b = await state.enter({ forms });
    // The app's one live region (`GlobalRegions`, src/components/ui.tsx) speaks what `announce()` set; a state leaves
    // its announcement in it when `enter` resolves. Read it and clear it so it never leaks into the next state.
    await new Promise((r) => setTimeout(r, 0));
    const spoken = announcement();
    clearSpoken();
    const all = { ...actions, ...b.actions };
    for (const a of Object.values(b.actions ?? {})) seenActions.push(a);
    const usedViews = b.views ?? views;
    const usedFacts = { ...facts, ...b.facts };
    const out = html(() =>
      PageView({
        page,
        forms,
        words,
        views: usedViews,
        editors,
        ...(rowDrawers ? { rowDrawers } : {}),
          ...(values ? { values } : {}),
        facts: usedFacts,
        actions: all,
        ...(offer ? { offer } : {}),
        ...((b.probe ?? probe) ? { probe: b.probe ?? probe } : {}),
        ...(b.folds ? { openFolds: b.folds } : {}),
      }),
    );
    // The buttons this state has running: the only things it may draw busy.
    const running = new Set(Object.entries(all).flatMap(([id, a]) => ("running" in a && a.running() ? [id] : [])));
    named.push({ name, out, marks: marksOf(out), running, spoken, forms, actions: Object.values(all), slotProblems: actionErrorSlotProblems(out, Object.values(all)), needsWriteProblems: needsWriteProblems(page.screen, out, forms), ...(usedViews ? { views: usedViews } : {}), facts: usedFacts });
  }
  return named;
}

/**
 * What a named state draws busy that it may not: once read, nothing is busy but a button whose action the state has
 * running (its binding's `running()`), marked with that action's id, and an element marked with one of the state's
 * declared loading marks (`R1State.loading`). A row busy as if still reading is never allowed.
 */
export function busyInState(out: string, running: ReadonlySet<string>, loading: ReadonlySet<string> = new Set()): string[] {
  // Item 125: an action's mark sits on its ButtonRow root; a running opener button (aria-busy) inside that marked row
  // is the state's running button (a busy button marked with the id itself also counts).
  const runningRanges: { from: number; to: number }[] = [];
  for (const id of running) {
    for (const m of out.matchAll(new RegExp(`<[a-zA-Z][^>]*\\sdata-item="${escapeRe(id)}"[^>]*>`, "g"))) {
      const el = elementAt(out, m.index!) ?? "";
      runningRanges.push({ from: m.index!, to: m.index! + el.length });
    }
  }
  return [...out.matchAll(/<[a-zA-Z][^>]*\saria-busy="true"[^>]*>/g)]
    .map((m) => ({ el: m[0], at: m.index! }))
    .filter(({ el, at }) => {
      const id = /^<button\b[^>]*\sdata-item="([^"]+)"/.exec(el)?.[1];
      if (id !== undefined && running.has(id)) return false;
      if (/^<button\b/.test(el) && runningRanges.some((r) => r.from <= at && at < r.to)) return false;
      const mark = /^<[a-zA-Z][^>]*\sdata-item="([^"]+)"/.exec(el)?.[1];
      return !(mark !== undefined && loading.has(mark));
    })
    .map(({ el }) => el);
}

/** A state's declared loading marks (`R1State.loading`) it doesn't draw busy: each is stale. */
export function staleLoading(out: string, loading: readonly string[]): string[] {
  return loading.filter((mark) => !elementsOf(out, mark).some((el) => /^<[^>]*\saria-busy="true"/.test(el)));
}

/**
 * Item 59's R1 check for a page's titled sections' live suffixes: each named suffix drawn inside its section heading's
 * mark, after the title (a quote of "Sources · 4" matches inside it); a heading missing its title, or a suffix the
 * screen doesn't draw or that says nothing, is a problem. `viewText` renders the named suffix view to its text, or
 * null when the screen has no such view. `quiet` names the suffixes that may say nothing.
 */
export function suffixProblems(page: Page<Screen>, out: string, viewText: (name: string) => string | null, quiet: readonly string[] = []): string[] {
  const problems: string[] = [];
  for (const sec of page.sections) {
    if (sec.title === undefined || sec.suffix === undefined) continue;
    const heading = elementsOf(out, `frame:${page.screen}#section-${sec.id}`)[0];
    if (!heading) {
      problems.push(`${sec.id}: its heading (frame:${page.screen}#section-${sec.id}) isn't drawn`);
      continue;
    }
    const headText = textOf(heading);
    if (!headText.includes(sec.title)) problems.push(`${sec.id}: its heading doesn't say "${sec.title}"`);
    const text = viewText(sec.suffix);
    if (text === null) problems.push(`${sec.id}: names the view ${sec.suffix}, which the screen doesn't draw`);
    else if (!text.trim()) {
      if (!quiet.includes(sec.suffix)) problems.push(`${sec.id}: its suffix view ${sec.suffix} says nothing`);
    } else if (!headText.includes(text)) problems.push(`${sec.id}: its heading doesn't carry its suffix "${text.trim()}"`);
  }
  return problems;
}

/**
 * Item 75: a section's head reset (`Section.reset`) is drawn inside that section's head (`.form-head`), by the screen's
 * reset drawer, with its part's parity mark (when given) and its label; a missing button or one outside the head is
 * red. A section not drawn in this render (hidden by a condition) is checked in its own state.
 */
export function sectionResetProblems(screen: Screen, page: Page<Screen>, out: string): string[] {
  const problems: string[] = [];
  for (const sec of page.sections) {
    const r = sec.reset;
    if (!r) continue;
    const el = elementsByAttribute(out, "data-section", sec.id)[0];
    if (!el) continue;
    const at = el.indexOf('<div class="form-head">');
    const head = at < 0 ? "" : (elementAt(el, at) ?? "");
    if (!head) {
      problems.push(`${sec.id}: a section with a head reset draws no section head`);
      continue;
    }
    if (r.part !== undefined && !head.includes(`data-item="${r.part}"`)) problems.push(`${sec.id}: its head reset (${r.part}) isn't drawn inside the section head`);
    if (!textOf(head).includes(r.label)) problems.push(`${sec.id}: its head reset doesn't say "${r.label}" in the section head`);
  }
  return problems;
}

/**
 * Item 66: a number row whose copy asks for repair on blur (`copy.repairOnBlur`) draws its repair mark `<id>#repair`
 * around its box in every render where the row is drawn; a row without it draws no such mark. Each problem is one line.
 */
export function repairProblems(page: Page<Screen>, out: string): string[] {
  const problems: string[] = [];
  for (const it of itemsOf(page.sections.flatMap((sec) => sec.items))) {
    if (!("row" in it)) continue;
    const id = it.row as string;
    if (!elementsOf(out, id).length) continue;
    const repair = (it as { copy?: { repairOnBlur?: unknown } }).copy?.repairOnBlur;
    const marks = elementsOf(out, `${id}#repair`);
    if (repair === undefined) {
      if (marks.length > 0) problems.push(`${id}: draws a repair mark ${id}#repair but its copy has no repairOnBlur`);
      continue;
    }
    if (marks.length === 0) problems.push(`${id}: its repair mark ${id}#repair isn't drawn`);
    else if (!marks.some((el) => el.includes(`id="setting-${id}"`))) problems.push(`${id}: its repair mark ${id}#repair doesn't wrap its box`);
  }
  return problems;
}

/** One row whose options come from a page view (item 67): a page row's `copy.choicesFrom` or a composite part's `PartSpec.choicesFrom`. */
export interface ChoicesFromTarget {
  /** The row's mark: the setting id or the part's `<setting>#<key>`. */
  id: string;
  /** The view name its choices come from. */
  name: string;
  /** The row's draft/stored value now (undefined before a read). */
  value: unknown;
}

/**
 * Item 67: in a render where its row is drawn, a choicesFrom row draws exactly the named page view's choices — each
 * under `<id>#<key>` carrying its label (and a card's hint) — and a stored value outside the list as one option
 * marked `<id>#outside`, labelled by its own raw text and selected; a name the page draws as no view is a problem.
 */
export function choicesFromDrawnProblems(targets: readonly ChoicesFromTarget[], out: string, source: (name: string) => readonly DynamicChoice[] | null): string[] {
  const problems: string[] = [];
  for (const t of targets) {
    const rowEl = elementsOf(out, t.id)[0];
    if (!rowEl) continue;
    const list = source(t.name);
    if (list === null) {
      problems.push(`${t.id}: names the choicesFrom view ${t.name}, which the page doesn't draw`);
      continue;
    }
    const drawn = new Map<string, string>();
    for (const card of elementsByClass(rowEl, "choice")) {
      const mark = /\sdata-item="([^"]*)"/.exec(card)?.[1] ?? "";
      if (mark.startsWith(`${t.id}#`)) drawn.set(mark.slice(t.id.length + 1), card);
    }
    for (const o of rowEl.matchAll(/<option\b[^>]*\sdata-item="([^"]*)"[^>]*>[\s\S]*?<\/option>/g)) {
      if (o[1]!.startsWith(`${t.id}#`)) drawn.set(o[1]!.slice(t.id.length + 1), o[0]);
    }
    for (const ch of list) {
      const key = ch.value === null ? "null" : String(ch.value);
      const el = drawn.get(key);
      if (!el) {
        problems.push(`${t.id}#${key}: doesn't draw the choicesFrom view ${t.name}'s option "${ch.label}"`);
        continue;
      }
      const said = textOf(el);
      if (!said.includes(ch.label)) problems.push(`${t.id}#${key}: option says "${said}", not the view ${t.name}'s "${ch.label}"`);
      if (ch.hint && !/^<option\b/.test(el) && !said.includes(ch.hint)) problems.push(`${t.id}#${key}: card doesn't carry its hint "${ch.hint}" from ${t.name}`);
      drawn.delete(key);
    }
    const v = t.value;
    if (v !== undefined && !list.some((ch) => Object.is(ch.value, v))) {
      const raw = String(v);
      const el = drawn.get("outside");
      if (!el) problems.push(`${t.id}#outside: the stored value "${raw}" outside the view ${t.name}'s list isn't drawn`);
      else {
        if (!textOf(el).includes(raw)) problems.push(`${t.id}#outside: the value outside the list is labelled "${textOf(el)}", not its raw text "${raw}"`);
        const selected = /^<option\b/.test(el) ? /\sselected(?:=""|\s|>)/.test(el.slice(0, el.indexOf(">"))) : /<input\b[^>]*\schecked(?:=""|\s|>)/.test(el);
        if (!selected) problems.push(`${t.id}#outside: the stored value "${raw}" outside the list isn't selected`);
        drawn.delete("outside");
      }
    }
    for (const key of drawn.keys()) problems.push(`${t.id}#${key}: draws an option the view ${t.name} doesn't hold`);
  }
  return problems;
}

/**
 * Item 71: a number row's `after` names a view or fact the page draws, and the row's `<id>#after` mark carries that
 * view's or fact's text in every render where the row is drawn (an empty view draws an empty mark). A row hidden in
 * this render is checked in its own state. Each problem is one line.
 */
export function afterProblems(screen: Screen, page: Page<Screen>, out: string, afterText: (name: string) => string | null): string[] {
  const problems: string[] = [];
  for (const it of itemsOf(page.sections.flatMap((sec) => sec.items))) {
    if (!("row" in it)) continue;
    const name = (it as { copy?: { after?: unknown } }).copy?.after;
    if (typeof name !== "string") continue;
    if (!elementsOf(out, it.row as string).length) continue;
    const expected = afterText(name);
    if (expected === null) {
      problems.push(`${it.row}: names the after view or fact ${name}, which the page doesn't draw`);
      continue;
    }
    const el = elementsOf(out, `${it.row}#after`)[0];
    if (!el) {
      problems.push(`${it.row}: its after mark ${it.row}#after isn't drawn`);
      continue;
    }
    const said = textOf(el);
    const want = expected.trim();
    if (want && !said.includes(want)) problems.push(`${it.row}: its after mark doesn't carry the view's text "${want}" (drew "${said}")`);
    if (!want && said) problems.push(`${it.row}: its after view said nothing, but the after mark draws "${said}"`);
  }
  return problems;
}

/**
 * Item 80's (and 99's) checks over a page's editors and views, from the renders of its states: an editor declares the
 * actions (`editor.actions`) and facts (`editor.facts`) it draws, and a view the facts (`view.facts`) and actions
 * (`view.actions`) it draws. Each declared
 * id's mark is drawn inside that editor's mark(s) (its settings' `data-item`) or inside the elements of the view's
 * `parts` in some state; and an action drawn inside an editor (not a page-level button), or a fact or action drawn
 * inside a view (not already named by its parts), is declared. Each problem is one line.
 */
export function declaredDrawnProblems(screen: Screen, items: readonly PageItem<Screen>[], states: readonly string[]): string[] {
  const problems: string[] = [];
  const own = (kind: "action" | "fact") =>
    settingsList()
      .filter((d) => d.id.startsWith(`${screen}.`) && (kind === "action" ? isAction(d) : isFact(d)))
      .map((d) => d.id);
  const actions = own("action");
  const facts = own("fact");
  const draws = (out: string, mark: string) => out.includes(`data-item="${mark}"`);
  const flat = (list: readonly PageItem<Screen>[]): PageItem<Screen>[] => list.flatMap((i) => ("group" in i ? [i, ...flat(i.items)] : [i]));
  for (const it of flat(items)) {
    if ("row" in it) {
      const declaredFacts = (it.facts ?? []) as readonly string[];
      const drawn = (out: string) => elementsOf(out, it.row as string).join("\n");
      for (const f of declaredFacts) if (!states.some((out) => draws(drawn(out), f))) problems.push(`row ${it.row}: declares fact ${f}, whose mark isn't drawn inside it in any state`);
      for (const f of facts) if (!declaredFacts.includes(f) && states.some((out) => draws(drawn(out), f))) problems.push(`row ${it.row}: draws fact ${f}, which it doesn't declare (facts)`);
    }
    if ("editor" in it) {
      // The Editor host's marker element wraps everything the editor draws: R1 checks the editor's declared actions
      // and facts against this drawn region (item 99's growth), not the union of its settings' marks.
      const roots = (out: string) => elementsByAttribute(out, "data-editor", it.editor).join("\n");
      const declared = (it.actions ?? []) as readonly string[];
      for (const a of declared) if (!states.some((out) => draws(roots(out), a))) problems.push(`editor ${it.editor}: declares action ${a}, whose mark isn't drawn inside it in any state`);
      for (const a of actions) if (!declared.includes(a) && states.some((out) => draws(roots(out), a))) problems.push(`editor ${it.editor}: draws action ${a}, which it doesn't declare (actions)`);
      const declaredFacts = (it.facts ?? []) as readonly string[];
      for (const f of declaredFacts) if (!states.some((out) => draws(roots(out), f))) problems.push(`editor ${it.editor}: declares fact ${f}, whose mark isn't drawn inside it in any state`);
      for (const f of facts) if (!declaredFacts.includes(f) && states.some((out) => draws(roots(out), f))) problems.push(`editor ${it.editor}: draws fact ${f}, which it doesn't declare (facts)`);
    }
    if ("view" in it) {
      const drawn = (out: string) => (it.parts as readonly string[]).flatMap((p) => elementsOf(out, p)).join("\n");
      const declaredFacts = (it.facts ?? []) as readonly string[];
      for (const f of declaredFacts) if (!states.some((out) => draws(drawn(out), f))) problems.push(`view ${it.view}: declares fact ${f}, whose mark isn't drawn inside it in any state`);
      for (const f of facts) if (!declaredFacts.includes(f) && !(it.parts as readonly string[]).includes(f) && states.some((out) => draws(drawn(out), f))) problems.push(`view ${it.view}: draws fact ${f}, which it doesn't declare (facts)`);
      const declaredActions = (it.actions ?? []) as readonly string[];
      for (const a of declaredActions) if (!states.some((out) => draws(drawn(out), a))) problems.push(`view ${it.view}: declares action ${a}, whose mark isn't drawn inside it in any state`);
      for (const a of actions) if (!declaredActions.includes(a) && !(it.parts as readonly string[]).includes(a) && states.some((out) => draws(drawn(out), a))) problems.push(`view ${it.view}: draws action ${a}, which it doesn't declare (actions)`);
    }
  }
  return problems;
}

/**
 * What a page whose forms aren't read (reading, or the read failed) draws as a problem, and may not: a form not read
 * has no problem, so no row draws a problem line (`.field-error`) and no control is `aria-invalid`. A box empty only
 * because nothing was read is never red with its rule. Each offending element, as drawn.
 */
export function unreadProblems(out: string): string[] {
  return [...elementsByClass(out, "field-error"), ...[...out.matchAll(/<[a-zA-Z][^>]*\saria-invalid="true"[^>]*>/g)].map((m) => m[0])];
}

const busyEl = (el: string): boolean => /^<[^>]*\saria-busy="true"/.test(el);

/** Each row target drawn in `out` (`rowTargets`), with its first marked element. */
export function drawnRows(out: string, forms: readonly FormBinding<any>[]): { t: RowTarget; el: string }[] {
  return rowTargets(forms).flatMap((t) => elementsOf(out, t.mark).slice(0, 1).map((el) => ({ t, el })));
}

/**
 * What is drawn not busy while the forms are read, by mark: a declared setting's row; for a composite, every part
 * row its editor drew, unless its editor root (`data-item="<id>"`) is busy as a whole. A root drawn with no part row
 * must be busy itself. A composite drawn by neither is the parity items' check.
 */
export function readingRowProblems(out: string, forms: readonly FormBinding<any>[]): string[] {
  const rows = drawnRows(out, forms);
  const problems = rows.filter((r) => !r.t.composite && !busyEl(r.el)).map((r) => r.t.mark);
  for (const c of new Set(rows.flatMap((r) => (r.t.composite ? [r.t.composite] : [])))) {
    const root = rows.find((r) => r.t.mark === c);
    if (root && busyEl(root.el)) continue;
    const parts = rows.filter((r) => r.t.composite === c && r.t.part);
    if (parts.length === 0) problems.push(c);
    else problems.push(...parts.filter((p) => !busyEl(p.el)).map((p) => p.t.mark));
  }
  return problems;
}

/** What is still drawn busy once read (or after a failed read), by mark: any setting's row, composite root or part row. */
export function stillBusyRows(out: string, forms: readonly FormBinding<any>[]): string[] {
  return drawnRows(out, forms)
    .filter((r) => busyEl(r.el))
    .map((r) => r.t.mark);
}

/** What a changed row draws wrong: no Changed word, or its control not described by the plain (visually hidden) word. */
function changedWordProblems(mark: string, row: string): string[] {
  if (!/Changed/.test(textOf(row))) return [`the changed row ${mark} draws no Changed word`];
  const described = [...row.matchAll(/\saria-describedby="([^"]*)"/g)].flatMap((m) => m[1]!.split(" ")).map((ref) => elementById(row, ref) ?? "");
  const word = described.find((el) => textOf(el) === "Changed");
  if (!word) return [`the changed row ${mark}'s control isn't described by its Changed word`];
  if (!/^<[^>]*\sclass="(?:[^"]*\s)?visually-hidden[\s"]/.test(word) || /^<[^>]*\sclass="[^"]*\bchip\b/.test(word)) return [`the changed row ${mark}'s description is the styled chip, not the plain word: ${word}`];
  return [];
}

/**
 * The changed rows, checked: each edited setting's row draws the Changed word, describing its control. A composite's
 * edit is said on the part rows of its edited parts, or, when its editor draws none of them, on its editor root
 * (`data-item="<id>"`). Answers how many were checked and each problem.
 */
export function changedRowProblems(out: string, forms: readonly FormBinding<any>[]): { checked: number; problems: string[] } {
  const rows = drawnRows(out, forms);
  const problems: string[] = [];
  let checked = 0;
  const check = (mark: string, el: string) => {
    checked++;
    problems.push(...changedWordProblems(mark, el));
  };
  for (const r of rows) if (!r.t.composite && r.t.binding.dirty()) check(r.t.mark, r.el);
  for (const t of rowTargets(forms)) {
    if (t.mark !== t.composite || !t.binding.dirty()) continue;
    const parts = rows.filter((r) => r.t.composite === t.mark && r.t.part && r.t.binding.dirty());
    const root = rows.find((r) => r.t.mark === t.mark);
    if (parts.length > 0) for (const p of parts) check(p.t.mark, p.el);
    else if (root) check(root.t.mark, root.el);
    else if (rows.some((r) => r.t.composite === t.mark)) problems.push(`the changed composite ${t.mark} says Changed nowhere: no row of an edited part, and no editor root marked ${t.mark}`);
  }
  return { checked, problems };
}

type OptionWords = { label?: string; hint?: string; part?: string };
type ChoiceCopy = {
  choices?: Record<string, OptionWords | undefined>;
  choicesFrom?: string;
  none?: { form?: "cards" | "select"; none: OptionWords; some: OptionWords } | { form: "switch"; label: string; offLine: string };
  as?: string;
  hint?: string;
};

/**
 * A choice card's radio is named by its title only (the page's words for that option), and its sentence is its
 * description; every radio the page draws is one of these cards. A model row whose none is a switch (contract change
 * 9: `copy.none { form: "switch" }`) draws no cards: its `<id>#none` toggle's own accessible name is its label, and it
 * is no choice card for the radio count. A row drawn inside an editor (item 97) is not a page row: its cards are the
 * `label.choice` elements inside that editor's drawn region (`data-editor="<name>"`) marked `<id>#<part>` for a
 * setting the editor declares (a choice row's cards, a model row's copy.none cards, a composite's CompositeChoice
 * option labels); a radio of a setting the editor doesn't declare, or outside its region, is still outside. Each
 * problem is one line.
 */
export function choiceCardProblems(screen: Screen, page: Page<Screen>, ready: string, sourceOf?: (settingId: string) => unknown): string[] {
  const problems: string[] = [];
  const cards: string[] = [];
  const cardOf = (el: string) => {
    const mark = /\sdata-item="([^"]*)"/.exec(el)?.[1];
    if (!mark || !mark.includes("#")) return null;
    return { mark, id: mark.slice(0, mark.indexOf("#")) };
  };
  for (const it of itemsOf(page.sections.flatMap((sec) => sec.items))) {
    if ("editor" in it) {
      // A row drawn inside an editor: its cards are found from the editor's declared settings, inside its region.
      const declared = new Set<string>(it.settings as readonly string[]);
      for (const region of elementsByAttribute(ready, "data-editor", it.editor)) {
        for (const el of elementsByClass(region, "choice")) {
          const card = cardOf(el);
          if (!card || !declared.has(card.id) || !/<input\b[^>]*type="radio"/.test(el)) continue;
          const d = declOf(card.id);
          if (!d || !isSetting(d)) continue;
          if (d.kind === "choice" || d.kind === "model" || d.kind === "composite") cards.push(el);
        }
      }
      continue;
    }
    if (!("row" in it)) continue;
    const d = declOf(it.row as string);
    if (!d || !isSetting(d)) continue;
    const copy = (it as { copy?: ChoiceCopy }).copy;
    const none = copy?.none;
    // Item 142: a choice whose options come from another setting's live value (`optionsFrom`): its drawn options are
    // checked against that source's value in this state (read forms), each option marked <id>#<key> and labelled by the
    // element's label field; no static choice words, no options the source doesn't hold.
    if (d.kind === "choice" && d.optionsFrom) {
      const of = d.optionsFrom;
      const expected: [string, string][] = optionsFromElements(sourceOf?.(of.setting)).map((el) => [optionsFromKey(of, el), optionsFromLabel(of, el)]);
      if (copy?.choices !== undefined) problems.push(`${it.row}: names static choice words for a setting whose options come from ${of.setting}`);
      const rowEl = elementsOf(ready, it.row as string)[0] ?? "";
      if (copy?.as === "select") {
        const drawn = [...rowEl.matchAll(/<option\b[^>]*>[\s\S]*?<\/option>/g)].map((m) => m[0]);
        const marks = new Map<string, string>();
        for (const o of drawn) {
          const m = /\sdata-item="([^"]*)"/.exec(o)?.[1];
          if (m && m.startsWith(`${it.row}#`)) marks.set(m.slice(it.row.length + 1), o);
        }
        for (const [key, label] of expected) {
          const o = marks.get(key);
          if (!o) {
            problems.push(`${it.row}#${key}: an optionsFrom select row doesn't draw the option "${label}" from ${of.setting}`);
            continue;
          }
          const said = textOf(o);
          if (said !== label) problems.push(`${it.row}#${key}: option says "${said}", not "${label}" (from ${of.setting})`);
          marks.delete(key);
        }
        for (const key of marks.keys()) problems.push(`${it.row}#${key}: draws an option the source ${of.setting} doesn't hold`);
        const hintText = copy.hint ?? "";
        if (hintText && !textOf(rowEl).includes(hintText)) problems.push(`${it.row}: a select row doesn't draw its hint "${hintText}"`);
        continue;
      }
      const byMark = new Map<string, string>();
      for (const card of elementsByClass(rowEl, "choice")) {
        const mark = /\sdata-item="([^"]*)"/.exec(card)?.[1];
        if (mark && mark.startsWith(`${it.row}#`)) byMark.set(mark.slice(it.row.length + 1), card);
      }
      for (const [key, label] of expected) {
        const card = byMark.get(key) ?? elementsOf(ready, `${it.row}#${key}`)[0];
        if (!card) {
          problems.push(`${it.row}#${key}: an optionsFrom choice row doesn't draw the option "${label}" from ${of.setting}`);
          continue;
        }
        cards.push(card);
        const radio = /<input\b[^>]*type="radio"[^>]*>/.exec(card)?.[0] ?? "";
        const { name } = accessibleOf(ready, radio, card);
        if (name !== label) problems.push(`${it.row}#${key}: named "${name}", not "${label}" (from ${of.setting})`);
        byMark.delete(key);
      }
      for (const key of byMark.keys()) problems.push(`${it.row}#${key}: draws an option the source ${of.setting} doesn't hold`);
      continue;
    }
    // Item 67: a choice whose options come from a page view (`copy.choicesFrom`): its cards are the view's list
    // (choicesFromDrawnProblems checks them); every radio inside is a card of this row.
    if (d.kind === "choice" && copy?.choicesFrom !== undefined) {
      const rowEl = elementsOf(ready, it.row as string)[0] ?? "";
      if (copy.as === "select") continue;
      for (const card of elementsByClass(rowEl, "choice")) {
        const mark = /\sdata-item="([^"]*)"/.exec(card)?.[1];
        if (mark && mark.startsWith(`${it.row}#`)) cards.push(card);
      }
      continue;
    }
    if (d.kind === "model" && none?.form === "switch") {
      // A switch-form none draws no None / A model cards: its toggle is named by the switch's label.
      const toggle = elementsOf(ready, `${it.row}#none`)[0];
      if (!toggle) continue;
      const input = /<input\b[^>]*type="checkbox"[^>]*>/.exec(toggle)?.[0] ?? "";
      if (!input) {
        problems.push(`${it.row}#none: draws no switch`);
        continue;
      }
      const { name } = accessibleOf(ready, input, toggle);
      if (name !== none.label) problems.push(`${it.row}#none: named "${name}", not "${none.label}"`);
      continue;
    }
    // A choice's cards, and a model row's None / A model cards (copy.none): every radio is one of these.
    const expected: [string, OptionWords | undefined][] =
      d.kind === "choice"
        ? (d.choices ?? []).map((value) => [value === null ? "null" : String(value), copy?.choices?.[value === null ? "null" : String(value)]])
        : d.kind === "model" && none && none.form !== "switch"
          ? [
              ["none", none.none],
              ["model", none.some],
            ]
          : [];
    if (d.kind === "choice" && copy?.as === "select") {
      // Item 24: a select row's choices are <option>s marked `<id>#<key>` labelled by the page's OptionCopy.label;
      // the chosen option's hint (else the row's static hint) is drawn under the box.
      const rowEl = elementsOf(ready, it.row as string)[0] ?? "";
      const chosen: [string, OptionWords | undefined][] = [];
      for (const [key, words] of expected) {
        const option = elementsOf(ready, `${it.row}#${words?.part ?? key}`)[0];
        if (!option) continue;
        if (!/^<option\b/.test(option)) {
          problems.push(`${it.row}#${key}: a select row's option is not an <option>`);
          continue;
        }
        const label = textOf(option);
        if (label !== (words?.label ?? key)) problems.push(`${it.row}#${key}: option says "${label}", not "${words?.label ?? key}"`);
        if (/\sselected(?:=""|\s|>)/.test(option.slice(0, option.indexOf(">")))) chosen.push([key, words]);
      }
      const hintText = chosen.length === 1 ? (chosen[0]![1]?.hint ?? copy.hint ?? "") : (copy.hint ?? "");
      if (hintText && !textOf(rowEl).includes(hintText)) problems.push(`${it.row}: a select row doesn't draw its chosen hint "${hintText}"`);
      continue;
    }
    for (const [key, words] of expected) {
      const card = elementsOf(ready, `${it.row}#${words?.part ?? key}`)[0];
      if (!card) continue;
      cards.push(card);
      const radio = /<input\b[^>]*type="radio"[^>]*>/.exec(card)?.[0] ?? "";
      const { name, description } = accessibleOf(ready, radio, card);
      if (name !== (words?.label ?? key)) problems.push(`${it.row}#${key}: named "${name}", not "${words?.label ?? key}"`);
      if ((words?.hint ?? "") !== description) problems.push(`${it.row}#${key}: described "${description}", not "${words?.hint ?? ""}"`);
    }
  }
  if (cards.length !== (ready.match(/<input\b[^>]*type="radio"/g) ?? []).length) problems.push(`${screen}: a radio drawn outside a choice card the page names`);
  return problems;
}

/**
 * Item 146: a card grid (CompositeGrid) drawn inside a page editor's region — its options list carries
 * `data-grid-choice="<field id>"`, each option element `data-grid-option="<key>"` and `data-item="<field id>#<key>"`.
 * Checked against the page editor item's declared copy (`copy.grid`, CompositeGridCopy):
 * - the field is a declared composite setting of the editor; the list is a labelled `role="radiogroup"` and carries
 *   the declared keys mark when one is named; a drawn grid with no declared copy is red;
 * - every option element carries `<field id>#<key>`; a usable option's element holds a radio, the declared body mark
 *   around its body slot, and inside that wrapper only declared sub-marks (each declared sub-mark drawn in some state);
 * - exactly one of a grid's usable radios is its tab stop (`tabindex="0"`, the rest `-1`);
 * - a disabled option (no radio) draws its reason words: the declared `disabled.reason` template (`{…}` filled, each
 *   non-empty) and its declared `spoken` suffix, inside the declared broken mark when one is named.
 * Each problem is one line.
 */
export function gridProblems(screen: Screen, page: Page<Screen>, states: readonly string[]): string[] {
  const problems = new Set<string>();
  const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  /** Whether `text` says `template`, each `{…}` placeholder replaced by non-empty words. */
  const saysFilled = (template: string, text: string): boolean => {
    const parts = template.split(/\{[^{}]+\}/);
    if (parts.length === 1) return text.includes(template);
    return new RegExp(parts.map(esc).join("[\\s\\S]+?")).test(text);
  };
  for (const it of itemsOf(page.sections.flatMap((sec) => sec.items))) {
    if (!("editor" in it)) continue;
    const declared = new Set<string>(it.settings as readonly string[]);
    const grid = (it as { copy?: { grid?: { marks?: { keys?: string; body?: string; broken?: string }; disabled?: { reason: string; spoken?: string }; subMarks?: readonly string[] } } }).copy?.grid;
    const subSeen = new Set<string>();
    for (const out of states) {
      for (const region of elementsByAttribute(out, "data-editor", it.editor)) {
        for (const m of region.matchAll(/<[a-zA-Z][^>]*\sdata-grid-choice="([^"]+)"[^>]*>/g)) {
          const listEl = elementAt(region, m.index!) ?? m[0];
          const fieldId = m[1]!;
          const d = declOf(fieldId) ?? knownDeclaration(fieldId);
          if (!declared.has(fieldId) || !d || !isSetting(d) || d.kind !== "composite") {
            problems.add(`grid ${fieldId}: not a declared composite setting of the editor ${it.editor}`);
            continue;
          }
          if (!grid) {
            problems.add(`grid ${fieldId}: the page editor ${it.editor} declares no grid copy (copy.grid)`);
            continue;
          }
          const open = /^<[^>]*>/.exec(listEl)?.[0] ?? "";
          if (!/\srole="radiogroup"/.test(open)) problems.add(`grid ${fieldId}: its options list isn't role="radiogroup"`);
          if (!/\saria-label="[^"]+"/.test(open)) problems.add(`grid ${fieldId}: its options list has no accessible name`);
          const keys = grid.marks?.keys;
          if (keys !== undefined && !new RegExp(`\\sdata-item="${esc(keys)}"`).test(open)) problems.add(`grid ${fieldId}: its list doesn't carry the declared keys mark ${keys}`);
          const cards = [...listEl.matchAll(/<[a-zA-Z][a-zA-Z0-9-]*\b[^>]*\sdata-grid-option="([^"]*)"[^>]*>/g)].map((mm) => ({ key: mm[1]!, el: elementAt(listEl, mm.index!) ?? mm[0] }));
          let usable = 0;
          let tabStops = 0;
          for (const c of cards) {
            const cardOpen = /^<[^>]*>/.exec(c.el)?.[0] ?? "";
            const mark = /\sdata-item="([^"]*)"/.exec(cardOpen)?.[1];
            if (mark !== `${fieldId}#${c.key}`) problems.add(`grid ${fieldId}#${c.key}: its option element carries ${mark === undefined ? "no mark" : `"${mark}"`}, not "${fieldId}#${c.key}"`);
            const radioOpen = /<input\b[^>]*type="radio"[^>]*>/.exec(c.el)?.[0];
            if (radioOpen) {
              usable++;
              const ti = /\stabindex="([^"]*)"/.exec(radioOpen)?.[1];
              if (ti === "0") tabStops++;
              else if (ti !== "-1") problems.add(`grid ${fieldId}#${c.key}: its radio has no roving tabindex (got ${ti === undefined ? "none" : `"${ti}"`})`);
              const bodyMark = grid.marks?.body;
              const bodyEl = bodyMark !== undefined ? elementsOf(c.el, bodyMark)[0] : undefined;
              if (bodyMark !== undefined && !bodyEl) problems.add(`grid ${fieldId}#${c.key}: its option element has no declared body mark ${bodyMark}`);
              const scope = bodyEl ?? c.el;
              const allowed = grid.subMarks ?? [];
              for (const sm of [...scope.matchAll(/\sdata-item="([^"]*)"/g)].map((x) => x[1]!)) {
                if (sm === bodyMark) continue;
                if (!allowed.includes(sm)) problems.add(`grid ${fieldId}#${c.key}: its body carries "${sm}", which the declared sub-marks (${allowed.join(", ")}) don't name`);
                else subSeen.add(sm);
              }
            } else {
              // A disabled option: its reason words are the declared template filled, inside the declared broken mark.
              if (!grid.disabled) {
                problems.add(`grid ${fieldId}#${c.key}: a disabled option is drawn, and the grid names no disabled words (copy.grid.disabled)`);
                continue;
              }
              const brokenMark = grid.marks?.broken;
              const brokenEl = brokenMark !== undefined ? elementsOf(c.el, brokenMark)[0] : undefined;
              if (brokenMark !== undefined && !brokenEl) problems.add(`grid ${fieldId}#${c.key}: its disabled option has no declared broken mark ${brokenMark}`);
              const scope = brokenEl ?? c.el;
              const text = textOf(scope);
              if (!saysFilled(grid.disabled.reason, text)) problems.add(`grid ${fieldId}#${c.key}: its disabled reason isn't the declared words "${grid.disabled.reason}" filled (says "${text}")`);
              if (grid.disabled.spoken !== undefined && !saysFilled(grid.disabled.spoken, textOf(c.el))) problems.add(`grid ${fieldId}#${c.key}: its disabled option doesn't say "${grid.disabled.spoken}"`);
            }
          }
          if (usable > 0 && tabStops !== 1) problems.add(`grid ${fieldId}: ${tabStops} of its ${usable} usable radios are tab stops (one tab stop per list)`);
        }
      }
    }
    for (const sm of grid?.subMarks ?? []) if (!subSeen.has(sm)) problems.add(`grid ${it.editor}: the declared sub-mark ${sm} is drawn in no option body`);
  }
  return [...problems];
}

/**
 * Item 120: a part-pick button (`data-part-pick`, PartPickButton) — a `<button>` carrying data-part-pick and marked
 * `<setting id>#<part>` inside an editor's drawn region for a setting the editor item declares — is named by the
 * plain-data words the page gives for that part: the editor item's `copy[part]` (a string). Checked in every render
 * state (the read state and the named states), so a button a state draws only is checked there; its accessible name
 * must equal those words, never a screen literal. Each problem is one line.
 */
export function partPickProblems(screen: Screen, page: Page<Screen>, states: readonly string[]): string[] {
  const problems = new Set<string>();
  for (const it of itemsOf(page.sections.flatMap((sec) => sec.items))) {
    if (!("editor" in it)) continue;
    const declared = new Set<string>(it.settings as readonly string[]);
    const copy = (it as { copy?: Readonly<Record<string, unknown>> }).copy;
    for (const out of states) {
      for (const region of elementsByAttribute(out, "data-editor", it.editor)) {
        for (const m of region.matchAll(/<button\b[^>]*>/g)) {
          const tag = m[0];
          if (!/\sdata-part-pick=/.test(tag)) continue;
          const mark = /\sdata-item="([^"]*)"/.exec(tag)?.[1];
          if (!mark || !mark.includes("#") || !mark.startsWith(`${screen}.`)) continue;
          const hash = mark.indexOf("#");
          if (!declared.has(mark.slice(0, hash))) continue;
          const part = mark.slice(hash + 1);
          const expected = copy?.[part];
          if (typeof expected !== "string") {
            problems.add(`${mark} has no plain-data label in the copy of the editor ${it.editor} (${part})`);
            continue;
          }
          const name = accessibleOf(region, tag, elementAt(region, m.index!) ?? tag).name;
          // Desk 6 S1: the copy word may be a plain-data item template ("Remove {name}") the screen fills per item; the
          // accessible name must match the copy word, or the template filled in, and any other text is red.
          if (!filledTemplateMatches(expected, name)) problems.add(`${mark}: named "${name}", not the plain-data label "${expected}" in the copy of the editor ${it.editor}`);
        }
      }
    }
  }
  return [...problems];
}

/**
 * Item 93: whether a declared setting is a switch list — a `list` whose label is a template with a `<…>` placeholder
 * ("Enable <provider>", "Allow subagents to use <model>"), drawn one switch per item.
 */
export const isSwitchList = (d: Decl): boolean => d.kind === "list" && /<[^<>]+>/.test(d.label);

/**
 * Whether `label` is `template` filled in: each placeholder replaced by non-empty words with no placeholder delimiters.
 * `<…>` marks item 93's declaration-label placeholders ("Enable <provider>"); `{…}` marks item 120's item-template copy
 * words (desk 6 S1: "Remove {name}", "Edit {name}", the screen fills it per item). No placeholder: an exact match.
 */
export function filledTemplateMatches(template: string, label: string): boolean {
  const parts = template.split(/<[^<>]+>/);
  if (parts.length >= 2) return new RegExp(`^${parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^<>]+?")}$`).test(label);
  const braces = template.split(/\{[^{}]+\}/);
  if (braces.length >= 2) return new RegExp(`^${braces.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^{}]+?")}$`).test(label);
  return label === template;
}

/** The switch list settings of one screen (item 93). */
export const switchListsOf = (screen: Screen, decls: readonly Decl[] = settingsList()): string[] =>
  decls.filter((d) => d.id.startsWith(`${screen}.`) && isSetting(d) && isSwitchList(d)).map((d) => d.id);

/** The item marks of a switch list drawn in one render: `<id>#<item>`, where the item has no `#` (never a nested mark like #problems). */
export function itemMarksOf(out: string, id: string): string[] {
  return [...marksOf(out)].filter((m) => m.startsWith(`${id}#`) && !m.slice(id.length + 1).includes("#"));
}

/** The texts of a switch list's item switches in one render: each item element's text, titles and placeholders. */
export function itemTextsOf(out: string, id: string): string[] {
  return itemMarksOf(out, id).flatMap((m) => elementsOf(out, m).flatMap((el) => [textOf(el), ...placeholdersOf(el), ...titlesOf(el)]));
}

/**
 * Item 93: a switch list is drawn one switch per item, each element marked `<id>#<item>` and named by the declaration's
 * filled template. Every bound part is a switch whose label is the template filled in (each placeholder replaced by
 * non-empty words, never left as <...>); every drawn item element carries a switch named by a filled template; and at
 * least one sample item is drawn for the list across the states (none drawn is red). Each problem is one line.
 */
export function switchListProblems(screen: Screen, states: readonly { out: string; forms: readonly FormBinding<any>[] }[], decls: readonly Decl[] = settingsList()): string[] {
  const problems = new Set<string>();
  for (const d of decls.filter((x) => x.id.startsWith(`${screen}.`) && isSetting(x) && isSwitchList(x))) {
    const bound = new Map<string, PartBinding<any>>();
    for (const st of states) for (const f of st.forms) for (const p of partsOf(f, d.id)) if (!bound.has(p.decl.id)) bound.set(p.decl.id, p);
    for (const [mark, p] of bound) {
      const item = mark.slice(d.id.length + 1);
      if (!item.trim() || item.includes("#")) problems.add(`${mark}: the item switch's key isn't one item (a non-empty key with no #)`);
      const decl = p.decl as { kind: string; label: string };
      if (decl.kind !== "switch") problems.add(`${mark}: a switch list's item part is a ${decl.kind}, not a switch`);
      if (!filledTemplateMatches(d.label, decl.label)) problems.add(`${mark}: its label "${decl.label}" isn't the declared template "${d.label}" filled in`);
    }
    let drawn = 0;
    for (const st of states) {
      for (const mark of itemMarksOf(st.out, d.id)) {
        for (const el of elementsOf(st.out, mark)) {
          drawn++;
          const input = /<input\b[^>]*>/.exec(el)?.[0];
          if (!input) {
            problems.add(`${mark}: draws no switch for the item`);
            continue;
          }
          const name = accessibleOf(st.out, input, el).name;
          if (!filledTemplateMatches(d.label, name)) problems.add(`${mark}: named "${name}", not the declared template "${d.label}" filled in`);
        }
      }
    }
    if (drawn === 0) problems.add(`${d.id}: no sample item switch is drawn (at least one <id>#<item> switch is expected)`);
  }
  return [...problems];
}

/** Rows whose name isn't their label: a setting's row its declaration's, a part row its part's, a composite's editor root the composite's. */
/** Item 182b: an overseer-offer row draws no copy.none or copy.unusable — a page declaring either fails closed (the
 * drawer throws the same named error at mount). */
export function overseerCopyProblems(screen: Screen, page: Page<Screen>): string[] {
  const bad: string[] = [];
  for (const it of itemsOf(page.sections.flatMap((sec) => sec.items))) {
    if (!("row" in it)) continue;
    const copy = it.copy as { offer?: string; none?: unknown; unusable?: unknown } | undefined;
    if (copy?.offer !== "overseer") continue;
    if (copy.none !== undefined) bad.push(`model row ${it.row}: the overseer offer draws no copy.none`);
    if (copy.unusable !== undefined) bad.push(`model row ${it.row}: the overseer offer draws no copy.unusable`);
  }
  return bad;
}

export function rowNameProblems(out: string, forms: readonly FormBinding<any>[]): string[] {
  return drawnRows(out, forms).flatMap((r) => {
    const name = rowNameOf(r.el, out);
    return name === r.t.binding.decl.label ? [] : [`${r.t.mark} is named "${name}", not "${r.t.binding.decl.label}"`];
  });
}

/**
 * Item 75 (extended to model rows by item 164): a text row whose copy says `hideLabel` draws its label for screen
 * readers only (visually hidden), never a visible `.field-label`; its accessible name stays the declaration's label
 * (rowNameProblems checks that). A text row without `hideLabel` draws its label visibly, never hidden. A model row
 * says the same of its `<legend>`: hidden with `hideLabel`, visible without. A model row's visible name is drawn
 * once: a visible legend whose words repeat inside a visible label (the none switch's label) draws it twice. Each
 * problem is one line.
 */
export function hideLabelProblems(out: string, page: Page<Screen>): string[] {
  const problems: string[] = [];
  /** The html with every element whose class names `visually-hidden` removed (its text isn't drawn). */
  const withoutVisuallyHidden = (html: string): string => {
    for (let m = /<[a-zA-Z][^>]*\sclass="[^"]*\bvisually-hidden\b[^"]*"[^>]*>/.exec(html); m; m = /<[a-zA-Z][^>]*\sclass="[^"]*\bvisually-hidden\b[^"]*"[^>]*>/.exec(html)) {
      const el = elementAt(html, m.index) ?? m[0];
      html = html.slice(0, m.index) + html.slice(m.index + el.length);
    }
    return html;
  };
  const labelElementsOf = (html: string): string[] => {
    const tags = /<(?:label|legend)\b[^>]*>/g;
    const out: string[] = [];
    for (let m = tags.exec(html); m; m = tags.exec(html)) {
      const el = elementAt(html, m.index);
      if (el) out.push(el);
    }
    return out;
  };
  for (const it of itemsOf(page.sections.flatMap((sec) => sec.items))) {
    if (!("row" in it)) continue;
    const d = declOf(it.row as string);
    if (!d || !isSetting(d) || (d.kind !== "text" && d.kind !== "model")) continue;
    const hide = (it as { copy?: { hideLabel?: unknown } }).copy?.hideLabel === true;
    const kind = d.kind === "model" ? "model" : "text";
    for (const el of elementsOf(out, it.row as string)) {
      const tags = kind === "model" ? "legend" : "label";
      const labels = [...el.matchAll(new RegExp(`<${tags}\\b[^>]*>`, "g"))].map((m) => m[0]);
      const visuallyHidden = labels.some((l) => /\bvisually-hidden\b/.test(l));
      const visible = labels.some((l) => !/\bvisually-hidden\b/.test(l));
      if (hide) {
        if (visible) problems.push(`${it.row}: a hideLabel ${kind} row draws a visible ${kind === "model" ? "legend" : "label"}`);
        if (!visuallyHidden) problems.push(`${it.row}: a hideLabel ${kind} row keeps no visually-hidden ${kind === "model" ? "legend" : "label"} for its name`);
      } else if (visuallyHidden) problems.push(`${it.row}: a ${kind} row without hideLabel draws its ${kind === "model" ? "legend" : "label"} visually hidden`);
      if (kind === "model") {
        // The name is drawn once visibly: count the visible legend and visible <label>s whose words are the label.
        const visibleHtml = withoutVisuallyHidden(el);
        const drawn = labelElementsOf(visibleHtml).filter((l) => textOf(l) === d.label).length;
        if (drawn > 1) problems.push(`${it.row}: its visible name "${d.label}" is drawn ${drawn} times (a model row's none switch repeats the legend; set copy.hideLabel)`);
      }
    }
  }
  return problems;
}

/**
 * What a page draws wrong while one staged form's save runs (`inFlight`). Each offending control is one line.
 * - Every control in that form's rows (the elements marked with its settings' ids) is off.
 * - So is every page-level save button outside any form's rows (Save…, Discard…).
 * - Every other form's controls stay on, except a setting that form's own binding has off now. That covers a lock from
 *   the screen's form options (ScreenFormOptions: Decisions' second form while the first saves) and a condition.
 * A control counts toward the innermost marked row that holds it. Controls outside every row (a view's or an action's
 * button) are their own screen's to check.
 */
export function savingControlProblems(out: string, forms: readonly FormBinding<any>[], inFlight: FormBinding<any>): string[] {
  // A declared action's ButtonRow (data-row on .row-button) belongs to no form: every control inside one is left out
  // of the marked rows' saving ranges (item 99's growth), so an action inside an editor row is never judged by its form.
  const actionRanges: { from: number; to: number }[] = [];
  for (const m of out.matchAll(/<div\b[^>]*\bclass="[^"]*\brow-button\b[^"]*"[^>]*>/g)) {
    const el = elementAt(out, m.index!) ?? "";
    actionRanges.push({ from: m.index!, to: m.index! + el.length });
  }
  // A setting's row, a composite's editor root and each part row its editor bound: a part's control follows the part.
  const ranges: { from: number; to: number; form: FormBinding<any>; id: string; binding: Editable }[] = [];
  for (const t of rowTargets(forms)) {
    const needle = `data-item="${t.mark}"`;
    for (let at = out.indexOf(needle); at >= 0; at = out.indexOf(needle, at + needle.length)) {
      const from = out.lastIndexOf("<", at);
      const el = elementAt(out, from);
      if (el !== null) ranges.push({ from, to: from + el.length, form: t.form, id: t.mark, binding: t.binding });
    }
  }
  const problems: string[] = [];
  for (const m of out.matchAll(/<(input|button|select|textarea)\b[^>]*>/g)) {
    const at = m.index!;
    if (actionRanges.some((r) => r.from <= at && at < r.to)) continue;
    const nativeOff = /\sdisabled(?:=""|\s|>|\/)/.test(m[0]);
    const off = nativeOff || /\saria-disabled="true"/.test(m[0]);
    const owner = ranges.filter((r) => r.from <= at && at < r.to).sort((a, b) => a.to - a.from - (b.to - b.from))[0];
    if (!owner) {
      const text = m[1] === "button" ? (elementAt(out, at) ?? "").replace(/<[^>]*>/g, "").trim() : "";
      if (!off && /^(Save|Discard)\b/.test(text)) problems.push(`the page's ${text} is on while ${inFlight.label} saves: ${m[0]}`);
      continue;
    }
    if (owner.form === inFlight) {
      // Item 119: while its own form saves, a kit control is aria-disabled (no native disabled), so keyboard focus stays.
      if (!off) problems.push(`${owner.id} (${inFlight.label}) is on while its own form saves: ${m[0]}`);
      else if (nativeOff) problems.push(`${owner.id} (${inFlight.label}) uses native disabled while its own form saves (aria-disabled keeps focus): ${m[0]}`);
      continue;
    }
    // A part-pick button (item 120) or a part-save button (item 126) carries its own reason to be off (its value,
    // the screen's `disabled`), which does not change because another form saves: only its own write's rule above
    // applies to it.
    if (/\sdata-part-(?:pick|save)=/.test(m[0])) continue;
    const lockedNow = owner.binding.disabled();
    if (off && lockedNow === null) problems.push(`${owner.id} (${owner.form.label}) is off while another form, ${inFlight.label}, saves: ${m[0]}`);
  }
  return problems;
}

/**
 * The page with each staged form in flight in turn (an immediate form saves as you edit, so it has none). Each one
 * gets a valid edit of its own, and its save hangs. Returns how many states were drawn, and each one's
 * savingControlProblems.
 */
export async function controlsWhileEachSaves(
  makeHung: () => FormBinding<any>[],
  render: (forms: readonly FormBinding<any>[]) => string,
  prime: Primer = primerOver(render),
): Promise<{ states: number; problems: string[] }> {
  const problems: string[] = [];
  let states = 0;
  const n = makeHung().length;
  for (let i = 0; i < n; i++) {
    const forms = makeHung();
    const form = forms[i]!;
    if (form.saves === "immediate") continue;
    for (const f of forms) await f.load();
    showConditionalRows(forms);
    const draw = await prime(forms); // its editors bind their parts
    if (!makeDirty([form]) || form.problem() !== null) continue;
    void sendOf(form);
    states++;
    problems.push(...savingControlProblems(draw(), forms, form));
  }
  return { states, problems };
}

/** One form's state, drawn: the page, the words that form's banners say (page.tsx formWordsFor), and whether it saves at once. */
export interface FormState {
  out: string;
  sentences: R1Sentences;
  immediate: boolean;
  /**
   * What was edited before the save (`makeDirty`'s answer): a setting's id, or a part's `<id>#<key>`. An immediate
   * form's failure is then said under that one's `#failed` (a part's, or its composite's on the editor root).
   */
  edited?: string;
  /** The server's reason for the failed save (the write's own message), when there was one. */
  reason?: string;
  /**
   * The setting a refusal named (`SaveFailure.setting`) whose drawn row says it itself under `<setting>#refused` (role
   * alert): the page's save-failed banner keeps its title alone. Left out, the banner says the reason and the
   * unchanged sentence, and no row draws a refused line.
   */
  refused?: { setting: string };
}

/** One form's "saved in part" state (item 153), drawn: only that form edited, its write answering partial: true. */
export interface PartialState extends FormState {
  form: FormBinding<any>;
  forms: readonly FormBinding<any>[];
  edited: string;
}

/**
 * Item 184 (q14): the "saved in part" write states R1 draws — one for every form that can be edited, each with only
 * that form edited and its write answering partial: true, so every form's partial banner (or its row, for an
 * immediate form), its quotes and its rows are read: the kit's "Your other changes were saved." is the default for
 * every form and no form opts out. A form with no editable field draws no state; when none can be edited, one state
 * for the first editable form's edit as before. Exported for the kit's own test of the rule.
 */
export async function partialStatesFor(
  screen: Screen,
  specs: readonly FormSpec<any>[],
  sentencesOf: (form: FormStatus) => R1Sentences,
  prime: Primer,
  options?: ScreenFormOptions,
  noEdit: (what: string, forms: readonly FormBinding<any>[]) => string = (what, forms) => noEditMessage(screen, what, forms),
): Promise<PartialState[]> {
  const push = async (forms: readonly FormBinding<any>[], draw: () => string, form: FormBinding<any>, edited: string): Promise<void> => {
    await sendOf(form);
    states.push({
      out: draw(),
      sentences: sentencesOf(form),
      immediate: form.saves === "immediate",
      edited,
      form,
      forms,
      ...(form.error()?.message ? { reason: form.error()!.message } : {}),
    });
  };
  const states: PartialState[] = [];
  for (let target = 0; target < specs.length; target++) {
    const forms = formsOver(specs, { write: "partial" }, options);
    for (const f of forms) await f.load();
    showConditionalRows(forms);
    const draw = await prime(forms);
    const edited = makeDirty([forms[target]!]);
    if (!edited) continue;
    await push(forms, draw, forms[target]!, edited);
  }
  if (states.length === 0) {
    const forms = formsOver(specs, { write: "partial" }, options);
    for (const f of forms) await f.load();
    showConditionalRows(forms);
    const draw = await prime(forms);
    const edited = makeDirty(forms);
    assert.ok(edited, noEdit("the partial state", forms));
    await push(forms, draw, forms.find((f) => f.dirty() && f.problem() === null)!, edited);
  }
  return states;
}

/** The page in each state whose banners R1 reads. */
export interface BannerRenders {
  ready: string;
  /**
   * Every form's read failed: each form's own words (or only the covering form's when item 151's `readFailedCovers`
   * names one among two or more failed reads); a page with several forms names its one banner title; `forbidden` lists
   * covered forms' sentences that the banner must not say.
   */
  readFailed: { out: string; sentences: readonly R1Sentences[]; pageTitle?: string; forbidden?: readonly string[] };
  /** One state per form whose save can fail, each with only that form's save failed. */
  saveFailed: readonly FormState[];
  /** One state per editable form (item 184): each form's partial banner, or its row, must say the kit's sentence. */
  partials: readonly FormState[];
  savedWithNotes: FormState;
}

/**
 * What the screen's banners fail to say, each as one line: every sentence as the form it belongs to says it (page.tsx
 * formWordsFor: the form's own words, the screen's, else the kit's), inside its own banner. A failed or partial save of
 * an immediate form is said on its row (`<id>#failed`) and never in a page banner.
 */
export function bannerProblems(screen: Screen, r: BannerRenders): string[] {
  const out: string[] = [];
  const banner = (html: string, part: string) => elementsOf(html, `frame:${screen}#${part}`).map(textOf);
  const says = (texts: string[], s: string) => texts.some((t) => t.includes(s));
  const need = (ok: boolean, why: string) => void (ok || out.push(why));
  const asSentence = (text: string) => (/[.?!]$/.test(text) ? text : `${text}.`);
  const failedRow = (html: string) => [...marksOf(html)].some((m) => m.endsWith("#failed"));
  /** The text of the failed row(s): every element marked `… #failed` in the render (the edited row, or its composite's). */
  const failedTexts = (f: FormState) => [...marksOf(f.out)].filter((m) => m.endsWith("#failed")).flatMap((m) => elementsOf(f.out, m)).map(textOf);
  // The edited one's own line: `<id>#failed`, a part's `<id>#<key>#failed`, or its composite's on the editor root.
  const editedRow = (f: FormState, what: string) => {
    if (!f.edited || !failedRow(f.out)) return;
    const marks = marksOf(f.out);
    const composite = f.edited.includes("#") ? f.edited.slice(0, f.edited.indexOf("#")) : null;
    const said = marks.has(`${f.edited}#failed`) || (composite !== null && marks.has(`${composite}#failed`));
    need(said, `an immediate form's ${what} of ${f.edited} isn't said under ${f.edited}#failed${composite ? ` or ${composite}#failed` : ""}`);
    // Item 94: the result belongs only to the part the save wrote, never every part of the composite.
    if (said) {
      const allowed = new Set([`${f.edited}#failed`, ...(composite !== null ? [`${composite}#failed`] : [])]);
      const extra = [...marks].filter((m) => m.endsWith("#failed") && !allowed.has(m));
      need(extra.length === 0, `an immediate form's ${what} of ${f.edited} is also drawn on another row: ${extra.join(", ")}`);
    }
  };
  const read = banner(r.readFailed.out, "load-error");
  if (r.readFailed.sentences.length > 0) need(read.length === 1, `the read-failed state draws ${read.length} load-error banners, not one`);
  if (r.readFailed.pageTitle !== undefined) need(says(read, r.readFailed.pageTitle), `the read-failed banner doesn't say "${r.readFailed.pageTitle}"`);
  for (const w of r.readFailed.sentences) {
    if (r.readFailed.pageTitle === undefined) need(says(read, w.readFailed), `the read-failed banner doesn't say "${w.readFailed}"`);
    need(says(read, w.readUnchanged), `the read-failed banner doesn't say "${w.readUnchanged}"`);
  }
  for (const body of r.readFailed.forbidden ?? []) need(!says(read, body), `the read-failed banner says a covered form's sentence "${body}" when another read covers it`);
  const notes = banner(r.savedWithNotes.out, "save-notes");
  need(says(notes, r.savedWithNotes.sentences.savedWithNotes), `the saved-with-notes banner doesn't say "${r.savedWithNotes.sentences.savedWithNotes}"`);
  for (const note of R1_NOTES) need(says(notes, note), `the saved-with-notes banner doesn't say the server's note "${note}"`);
  need(banner(r.ready, "save-notes").length === 0, "a saved-with-notes banner before any save");
  for (const f of r.saveFailed) {
    const failed = banner(f.out, "save-error");
    if (f.immediate) {
      need(failedRow(f.out), "an immediate form's failed save shows no <id>#failed on its row");
      editedRow(f, "failed save");
      need(failed.length === 0, "an immediate form's failed save is said again in a page banner");
    } else if (f.refused) {
      // A drawn row says the refusal itself (under <setting>#refused, role alert): the banner keeps its title alone.
      const line = elementsOf(f.out, `${f.refused.setting}#refused`);
      need(line.length === 1, `the refused save's row line is drawn ${line.length} times, not once under ${f.refused.setting}#refused`);
      need(line.some((el) => /\srole="alert"/.test(el)), `${f.refused.setting}#refused isn't role="alert"`);
      if (f.reason) need(line.some((el) => textOf(el).includes(asSentence(f.reason!))), `the refused row doesn't say the server's reason "${f.reason}"`);
      need(says(failed, f.sentences.saveFailed), `the refused save's banner doesn't say its title "${f.sentences.saveFailed}"`);
      if (f.reason) need(!says(failed, asSentence(f.reason)), `the refused save's banner says the server's reason again: "${asSentence(f.reason)}"`);
      need(!says(failed, f.sentences.saveUnchanged), `the refused save's banner says "${f.sentences.saveUnchanged}" again`);
    } else {
      const refusedMarks = [...marksOf(f.out)].filter((m) => m.endsWith("#refused"));
      need(refusedMarks.length === 0, `a failed save no row says draws a refused line: ${refusedMarks.join(", ")}`);
      need(says(failed, f.sentences.saveFailed), `the save-failed banner doesn't say "${f.sentences.saveFailed}"`);
      if (f.reason) need(says(failed, asSentence(f.reason)), `the save-failed banner doesn't say the server's reason "${f.reason}"`);
      need(says(failed, f.sentences.saveUnchanged), `a save that landed nothing doesn't say "${f.sentences.saveUnchanged}"`);
      need(!says(failed, f.sentences.savePartial), `a save that landed nothing says "${f.sentences.savePartial}"`);
    }
  }
  // A save that landed in part never says the saved setting is unchanged.
  for (const p of r.partials) {
    const part = banner(p.out, "save-error");
    if (p.immediate) {
      need(failedRow(p.out), "an immediate form's partial save shows no <id>#failed on its row");
      editedRow(p, "partial save");
      need(part.length === 0, "an immediate form's partial save is said again in a page banner");
      const texts = failedTexts(p);
      need(texts.some((t) => t.includes(p.sentences.savePartial)), `an immediate form's partial save on its row doesn't say "${p.sentences.savePartial}"`);
      if (p.reason) need(texts.some((t) => t.includes(asSentence(p.reason!))), `an immediate form's partial save on its row doesn't say the server's reason "${p.reason}"`);
    } else if (p.refused) {
      const line = elementsOf(p.out, `${p.refused.setting}#refused`);
      need(line.some((el) => /\srole="alert"/.test(el)), `the partial save's refused row line isn't role="alert"`);
      need(says(part, p.sentences.saveFailed), `the partial save shows no banner saying "${p.sentences.saveFailed}"`);
      need(!says(part, p.sentences.saveUnchanged) && !part.some((t) => /unchanged/.test(t)), `a save that landed in part says the saved setting is unchanged: ${part.join(" | ")}`);
    } else {
      need(says(part, p.sentences.saveFailed), `the partial save shows no banner saying "${p.sentences.saveFailed}"`);
      need(!says(part, p.sentences.saveUnchanged) && !part.some((t) => /unchanged/.test(t)), `a save that landed in part says the saved setting is unchanged: ${part.join(" | ")}`);
      need(says(part, p.sentences.savePartial), `the partial save doesn't say "${p.sentences.savePartial}"`);
    }
  }
  return out;
}

/**
 * Item 65's confirm checks over one render: for each action binding asking a confirm in it (a named state opens it on
 * the binding), the confirm group (role="group" marked `<id>#<question part>`) must hold every line of the question,
 * its yes button and its cancel button (marks `<id>#<part>` inside the group), and every declared action drawn inside
 * the group (a confirmAction) must be labelled from its declaration. Each problem is one line.
 */
export function confirmProblems(screen: Screen, out: string, actions: readonly PageAction[]): string[] {
  const problems: string[] = [];
  const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const action of actions) {
    const a = action.asking();
    if (!a) continue;
    const id = action.decl.id;
    const group = [...out.matchAll(/<[a-zA-Z][^>]*\srole="group"[^>]*>/g)]
      .map((m) => elementAt(out, m.index!) ?? "")
      .find((el) => new RegExp(`\\sdata-item="${esc(id)}#[^"]*"`).test(el));
    if (!group) {
      problems.push(`confirm ${id}: its confirm group (role="group" marked ${id}#<part>) isn't drawn`);
      continue;
    }
    const text = textOf(group);
    const lines = typeof a.question === "string" ? [a.question] : a.question;
    for (const line of lines) if (!text.includes(textOf(line))) problems.push(`confirm ${id}: its question line "${line}" isn't drawn inside the confirm group`);
    const buttons = [...group.matchAll(/<button\b[^>]*>/g)].map((m) => elementAt(group, m.index!) ?? m[0]);
    const own = buttons.filter((b) => new RegExp(`\\sdata-item="${esc(id)}#[^"]*"`).test(b));
    if (own.length < 2) problems.push(`confirm ${id}: draws ${own.length} of its own buttons inside the confirm group (a yes button and a cancel button are expected)`);
    // Item 125: a declared action inside the confirm (a confirmAction) is its own ButtonRow: its root carries the
    // action's mark and its opener is labelled from the declaration.
    const actionMarks = new Map<string, string>();
    for (const m of group.matchAll(/<([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*\sdata-item="([^"]+)"[^>]*>/g)) {
      const mark = m[2]!;
      if (mark.startsWith(`${id}#`)) continue;
      const base = mark.split("#")[0]!;
      const d = declOf(base);
      if (d && isAction(d) && !actionMarks.has(mark)) actionMarks.set(mark, elementAt(group, m.index!) ?? m[0]);
    }
    for (const [mark, el] of actionMarks) {
      const b = /<button\b[^>]*>/.exec(el);
      const btn = b ? (elementAt(el, b.index!) ?? b[0]) : "";
      const d = declOf(mark.split("#")[0]!)!;
      const named = textOf(btn) || /\saria-label="([^"]*)"/.exec(btn)?.[1] || "";
      if (named !== d.label) problems.push(`confirm ${id}: the action ${mark} inside the confirm isn't labelled from its declaration ("${d.label}"): "${named}"`);
    }
  }
  return problems;
}

/**
 * Item 187's escape rule over one render: every drawn confirm on the screen (a role="group" carrying the confirm
 * class, or holding a directly drawn ConfirmOptions) answers Escape through the kit's DOM-free escape decision.
 * R1 builds the open-confirm stack in draw order (innermost/latest last) from the drawn confirms, presses Escape with
 * an event stub, and requires: the innermost/latest confirm cancels (its Cancel/Keep control is inside its group and
 * its cancel closes the binding's ask; nothing fires), the event is stopped (preventDefault and stopPropagation, so
 * Settings' Escape handler never runs), and a second Escape with the stack empty is not stopped (it reaches
 * Settings). Each problem is one line.
 */
export function escapeProblems(screen: Screen, out: string, actions: readonly PageAction[]): string[] {
  const problems: string[] = [];
  const roleGroups: { at: number; end: number; el: string; open: string }[] = [];
  for (const m of out.matchAll(/<[a-zA-Z][^>]*\srole="group"[^>]*>/g)) {
    const at = m.index!;
    const el = elementAt(out, at);
    if (!el) continue;
    roleGroups.push({ at, end: at + el.length, el, open: m[0] });
  }
  const confirmClass = (g: { open: string }): boolean => (/\sclass="([^"]*)"/.exec(g.open)?.[1] ?? "").split(/\s+/).includes("confirm");
  const picked = new Map<number, { at: number; end: number; el: string; open: string }>();
  for (const g of roleGroups) if (confirmClass(g)) picked.set(g.at, g);
  // A directly drawn ConfirmOptions is owned by its nearest enclosing role="group" (a screen's own confirm whose
  // group may carry no confirm class): only that innermost group is the confirm, not every outer list around it.
  for (const m of out.matchAll(/class="confirm-options"/g)) {
    const pos = m.index!;
    let best: { at: number; end: number; el: string; open: string } | undefined;
    for (const g of roleGroups) if (g.at <= pos && pos < g.end && (!best || g.end - g.at < best.end - best.at)) best = g;
    if (best) picked.set(best.at, best);
  }
  const groups = [...picked.values()].sort((a, b) => a.at - b.at);
  if (groups.length === 0) return problems;
  const asking = actions.filter((a) => a.asking() !== null);
  const claimed = new Set<PageAction>();
  const stack: { label: string; cancel(): void }[] = [];
  for (const g of groups) {
    const groupMark = /\sdata-item="([^"]+)"/.exec(g.open)?.[1] ?? "";
    const descendant = /\sdata-item="([^"]+#confirm)"/.exec(g.el)?.[1];
    const label = groupMark || descendant || (/\saria-label="([^"]*)"/.exec(g.open)?.[1] ?? "confirm");
    const base = groupMark.includes("#") ? groupMark.slice(0, groupMark.lastIndexOf("#")) : null;
    // A nested confirm's own controls belong to it, not to the outer group's Cancel search.
    let scope = g.el;
    for (const nested of groups.filter((o) => o !== g && o.at > g.at && o.end <= g.end).sort((a, b) => b.at - a.at)) {
      const rel = nested.at - g.at;
      scope = scope.slice(0, rel) + scope.slice(rel + nested.el.length);
    }
    const buttons: { mark: string; cls: string }[] = [];
    for (const m of scope.matchAll(/<button\b/g)) {
      const whole = elementAt(scope, m.index!);
      if (!whole) continue;
      const open = whole.slice(0, whole.indexOf(">") + 1);
      buttons.push({ mark: /\sdata-item="([^"]*)"/.exec(open)?.[1] ?? "", cls: /\sclass="([^"]*)"/.exec(open)?.[1] ?? "" });
    }
    const own = base ? buttons.filter((b) => b.mark.startsWith(`${base}#`)) : [];
    const cancelButton =
      buttons.find((b) => b.mark.endsWith("#cancel")) ??
      buttons.find((b) => b.mark.endsWith("#keep")) ??
      (own.length >= 2 ? own[own.length - 1] : undefined) ??
      buttons.find((b) => b.cls.split(/\s+/).includes("button-ghost"));
    if (!cancelButton) {
      problems.push(`confirm ${label}: its drawn confirm has no Cancel or Keep control inside its group`);
      continue;
    }
    const binding = base ? asking.find((a) => !claimed.has(a) && (base === a.decl.id || groupMark.startsWith(`${a.decl.id}#`))) : undefined;
    if (binding) claimed.add(binding);
    let cancelled = false;
    stack.push({
      label,
      cancel() {
        if (cancelled) {
          problems.push(`confirm ${label}: Escape cancelled it twice`);
          return;
        }
        cancelled = true;
        if (!binding) return;
        (binding as { cancel?: () => void }).cancel?.();
        clearActionConfirms([binding]);
      },
    });
  }
  let settingsCalls = 0;
  const stub = () => ({
    key: "Escape",
    defaultPrevented: false,
    prevented: false,
    stopped: false,
    preventDefault() {
      this.prevented = true;
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.stopped = true;
    },
  });
  while (stack.length > 0) {
    const top = stack[stack.length - 1]!;
    const ev = stub();
    const chosen = takeConfirmEscape(stack, ev);
    if (!ev.stopped) settingsCalls++;
    if (chosen !== top) {
      problems.push(`confirm ${top.label}: Escape didn't cancel the innermost/latest open confirm`);
      break;
    }
    if (!ev.prevented || !ev.stopped) problems.push(`confirm ${top.label}: Escape didn't stop the event (preventDefault and stopPropagation)`);
    else if (settingsCalls > 0) problems.push(`confirm ${top.label}: Escape reached Settings while its confirm was open`);
    chosen.cancel();
    stack.pop();
  }
  const second = stub();
  const none = takeConfirmEscape(stack, second);
  if (none !== null || second.stopped || second.prevented) problems.push("a second Escape with no confirm open was stopped instead of reaching Settings");
  else settingsCalls++;
  if (settingsCalls === 0) problems.push("a second Escape with no confirm open didn't reach Settings");
  for (const a of asking) if ("running" in a && a.running()) problems.push(`confirm ${a.decl.id}: Escape fired the action (it is running)`);
  return problems;
}

/**
 * Item 52: a button that is a part of a declared action or composite setting (the declaration's `parts`) draws its
 * mark `<base id>#<key>` and its words from the declaration's part label: every element marked so in a render state
 * carries a button whose accessible name is that label (a running button, aria-busy, may show its busy word). A mark
 * with no button, or named otherwise, is red. Each problem is one line.
 */
export function partLabelProblems(screen: Screen, states: readonly string[], decls: readonly Decl[] = settingsList(), bindings: readonly PageAction[] = []): string[] {
  const problems = new Set<string>();
  type PartInfo = { label: string; labels: readonly string[]; variants: ReadonlyMap<string, string> };
  const templates = new Map<string, PartInfo>();
  /** The filled labels the state's own bindings give each mark (createActionPart's values, item 142). */
  const filled = new Map<string, Set<string>>();
  for (const d of decls) {
    if (!d.id.startsWith(`${screen}.`)) continue;
    const list = (d as { parts?: readonly { key: string; label: string; variants?: readonly string[]; editVariants?: readonly { id: string; label: string }[] }[] }).parts;
    if (!list) continue;
    for (const p of list) {
      const labels: string[] = [];
      const add = (t: string) => {
        if (!labels.includes(t)) labels.push(t);
      };
      add(p.label);
      for (const t of p.variants ?? []) add(t);
      for (const v of p.editVariants ?? []) add(v.label);
      templates.set(`${d.id}#${p.key}`, { label: p.label, labels, variants: new Map((p.editVariants ?? []).map((v) => [v.id, v.label])) });
    }
  }
  for (const b of bindings) {
    const decl = b.decl as { id?: string; label?: string; of?: unknown };
    if (typeof decl.id !== "string" || typeof decl.label !== "string" || !templates.has(decl.id) || !("of" in (b.decl as object))) continue;
    if (!filled.has(decl.id)) filled.set(decl.id, new Set());
    filled.get(decl.id)!.add(decl.label);
  }
  if (templates.size === 0) return [];
  /** Whether `name` is `template` filled: each `{…}` placeholder replaced by non-empty words with no braces. */
  const filledMatches = (template: string, name: string): boolean => {
    const parts = template.split(/\{[^{}]+\}/);
    if (parts.length === 1) return name === template;
    return new RegExp(`^${parts.map(escapeRe).join("[^{}]+")}$`).test(name);
  };
  for (const out of states) {
    for (const [mark, part] of templates) {
      for (const el of elementsOf(out, mark)) {
        const btnTag = /<button\b[^>]*>/.exec(el)?.[0];
        if (!btnTag) {
          problems.add(`${mark}: draws no button for the declared part (${part.label})`);
          continue;
        }
        if (/\saria-busy="true"/.test(btnTag)) continue;
        const at = el.indexOf(btnTag);
        const btn = at >= 0 ? (elementAt(el, at) ?? btnTag) : btnTag;
        const name = accessibleOf(el, btnTag, btn).name;
        const exact = filled.get(mark);
        // Item 160: a button marked with a declared variant draws that variant's own label; an undeclared variant is red.
        const variant = /\sdata-edit-variant="([^"]*)"/.exec(btnTag)?.[1];
        if (variant !== undefined) {
          const expected = part.variants.get(variant);
          if (expected === undefined) {
            problems.add(`${mark}: draws variant "${variant}", not a declared variant of the part`);
            continue;
          }
          if (!((exact?.has(name) ?? false) || filledMatches(expected, name))) problems.add(`${mark}: named "${name}", not the declared variant "${variant}" label "${expected}"`);
          continue;
        }
        // Item 142: a part's label may be a template filled through 101's values (or a declared variant): the drawn name
        // must equal a filled instance of the label or a variant (the filled labels its bindings carry included).
        const ok = (exact?.has(name) ?? false) || part.labels.some((t) => filledMatches(t, name));
        if (!ok) problems.add(`${mark}: named "${name}", not the declared part label "${part.label}"${part.labels.length > 1 ? ` (or a declared variant: ${part.labels.slice(1).join(" / ")})` : ""}`);
      }
    }
  }
  return [...problems];
}

/** Whether `name` is `template` filled in: each `{item}` placeholder stands for non-empty words (the item's name). */
export function filledItemName(template: string, name: string): boolean {
  const parts = template.split(/\{item\}/g);
  if (parts.length < 2) return name === template;
  return new RegExp(`^${parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s\\S]+?")}$`).test(name);
}

/** One reorder control's problems (item 123): its Up and Down buttons, their labels and names, and the list's ends. */
function reorderControlProblems(mark: string, wrapper: string, copy: { up: string; down: string; upName: string; downName: string }): string[] {
  const problems: string[] = [];
  const buttons = [...wrapper.matchAll(/<button\b[^>]*\sdata-reorder-by="(up|down)"[^>]*>/g)].map((m) => ({
    by: m[1] as "up" | "down",
    tag: m[0],
    el: elementAt(wrapper, m.index!) ?? m[0],
  }));
  for (const by of ["up", "down"] as const) {
    const found = buttons.filter((b) => b.by === by);
    if (found.length !== 1) {
      problems.push(`${mark}: draws ${found.length} ${by} buttons (one is expected)`);
      continue;
    }
    const { tag, el } = found[0]!;
    const visible = textOf(el);
    const expectedVisible = by === "up" ? copy.up : copy.down;
    if (visible !== expectedVisible) problems.push(`${mark}: its ${by} button says "${visible}", not the plain-data label "${expectedVisible}"`);
    const name = accessibleOf(wrapper, tag, el).name;
    const template = by === "up" ? copy.upName : copy.downName;
    if (!name) problems.push(`${mark}: its ${by} button has no accessible name`);
    else if (!filledItemName(template, name)) problems.push(`${mark}: its ${by} button is named "${name}", not the plain-data template "${template}" filled with the item`);
  }
  const index = Number(/\sdata-reorder-index="([^"]*)"/.exec(wrapper)?.[1]);
  const count = Number(/\sdata-reorder-count="([^"]*)"/.exec(wrapper)?.[1]);
  const off = (tag: string) => /\sdisabled(?:=""|\s|>|\/)/.test(tag) || /\saria-disabled="true"/.test(tag);
  const up = buttons.find((b) => b.by === "up");
  const down = buttons.find((b) => b.by === "down");
  if (Number.isFinite(index) && Number.isFinite(count)) {
    if (count < 2) problems.push(`${mark}: draws reorder controls for a list of ${count} item(s) (fewer than two draws none)`);
    if (index === 0 && up && !off(up.tag)) problems.push(`${mark}: the first item's Up is on`);
    if (index === count - 1 && down && !off(down.tag)) problems.push(`${mark}: the last item's Down is on`);
  }
  return problems;
}

/** Whether a page editor's copy value is a reorder control's plain-data words (a ReorderCopy). */
const isReorderCopy = (v: unknown): v is { up: string; down: string; upName: string; downName: string } =>
  !!v && typeof v === "object" && ["up", "down", "upName", "downName"].every((k) => typeof (v as Record<string, unknown>)[k] === "string");

/**
 * Item 123: reorder controls' plain-data marks and accessible names. In a page editor whose copy carries a
 * ReorderCopy under a mark `<field id>#<part>` (the screen's own words for its reorder control there, e.g. Accounts'
 * accounts.claude-order#move), every reorder control drawn in that editor's region must be marked so, and its Up and
 * Down buttons must show the copy's visible labels and carry its accessible names (`{item}` filled with the item's
 * name), the first item's Up and the last item's Down off. A reorder control drawn in an editor with no plain-data
 * copy entry for its mark is red, and so is a mark that isn't a declared setting of that editor's part. Each
 * problem is one line.
 */
export function reorderProblems(screen: Screen, page: Page<Screen>, states: readonly string[]): string[] {
  const problems = new Set<string>();
  for (const it of itemsOf(page.sections.flatMap((sec) => sec.items))) {
    if (!("editor" in it)) continue;
    const editor = (it as { editor: string }).editor;
    const declared = new Set<string>(it.settings as readonly string[]);
    const copy = ((it as { copy?: Readonly<Record<string, unknown>> }).copy ?? {}) as Readonly<Record<string, unknown>>;
    for (const out of states) {
      for (const region of elementsByAttribute(out, "data-editor", editor)) {
        for (const m of region.matchAll(/<[a-zA-Z][a-zA-Z0-9-]*\b[^>]*\sdata-reorder="[^"]*"[^>]*>/g)) {
          const wrapper = elementAt(region, m.index!) ?? m[0];
          const id = /\sdata-reorder="([^"]*)"/.exec(m[0])?.[1] ?? "";
          const mark = /\sdata-item="([^"]*)"/.exec(m[0])?.[1];
          if (!mark || mark === `${id}` || !mark.startsWith(`${id}#`) || !declared.has(id)) {
            problems.add(`${mark ?? id}: a reorder control in the editor ${editor} draws a parity mark that isn't <field id>#<part> of one of the editor's declared settings`);
            continue;
          }
          const words = copy[mark];
          if (!isReorderCopy(words)) {
            problems.add(`${mark}: has no plain-data reorder words in the copy of the editor ${editor} (a ReorderCopy under "${mark}")`);
            continue;
          }
          for (const p of reorderControlProblems(mark, wrapper, words)) problems.add(p);
        }
      }
    }
  }
  return [...problems];
}

/**
 * Item 50: the page draws one warn banner above the sections under `frame:<screen>#needs-write` for every form whose
 * read says it needs a write, carrying that form's own reason; no banner for a form that needs no write (so the
 * ordinary read state draws none). One line per problem.
 */
export function needsWriteProblems(screen: Screen, out: string, forms: readonly FormBinding<any>[]): string[] {
  const problems: string[] = [];
  const banners = elementsOf(out, `frame:${screen}#needs-write`);
  const said = forms.filter((f) => f.needsWrite() !== null);
  if (banners.length !== said.length) problems.push(`the page draws ${banners.length} needs-write banner(s) for ${said.length} form(s) that need a write`);
  for (const f of said) {
    const reason = f.needsWrite()!;
    if (!banners.some((b) => textOf(b).includes(reason))) problems.push(`${f.label}'s needs-write banner doesn't say "${reason}"`);
  }
  return problems;
}

/**
 * Item 161: a button row placed with `errorPlacement: "slot"` draws no inline error; its binding's failure is drawn
 * by exactly one ActionErrorSlot for the same binding — an error banner (`.banner.banner-error`, role="alert") with
 * the action's own failure words, inside its mark `<id>#error`, not under the button (zero or two slots are red; the
 * words are drawn exactly once in the whole render). Checks every slot-placed row in `out` whose binding (from
 * `actions`) answers an error; one line per problem.
 */
export function actionErrorSlotProblems(out: string, actions: readonly PageAction[]): string[] {
  const problems: string[] = [];
  const rows = new Map<string, string[]>();
  for (const m of out.matchAll(/<div\b[^>]*\bclass="[^"]*\brow-button\b[^"]*"[^>]*>/g)) {
    const row = elementAt(out, m.index!) ?? "";
    const tag = row.slice(0, row.indexOf(">") + 1);
    if (!/\sdata-error-placement="slot"/.test(tag)) continue;
    const id = /\sdata-row="([^"]+)"/.exec(tag)?.[1];
    if (id) rows.set(id, [...(rows.get(id) ?? []), row]);
  }
  for (const [id, drawn] of rows) {
    const binding = actions.find((a): a is ButtonBinding => "error" in a && a.decl.id === id);
    const err = binding?.error();
    if (!err) continue;
    const words = err.message;
    const slots = elementsOf(out, `${id}#error`);
    if (slots.length !== 1) {
      problems.push(`a button row for ${id} has errorPlacement "slot", but the render draws ${slots.length} ActionErrorSlot(s) marked ${id}#error for it (exactly one is required)`);
      continue;
    }
    const slot = slots[0]!;
    if (!/class="[^"]*\bbanner-error\b/.test(slot)) problems.push(`${id}#error isn't drawn as an error banner (.banner.banner-error)`);
    if (!/\srole="alert"/.test(slot)) problems.push(`${id}#error isn't role="alert"`);
    if (!textOf(slot).includes(words)) problems.push(`${id}#error doesn't say the action's failure words "${words}"`);
    if (drawn.some((row) => textOf(row).includes(words))) problems.push(`the failed action ${id} is said under its button row, which errorPlacement "slot" leaves out`);
    const total = textOf(out).split(words).length - 1;
    if (total !== 1) problems.push(`the failed action ${id}'s words "${words}" are drawn ${total} times in the render, not once`);
  }
  return problems;
}

/**
 * Runs R1's checks for one screen and answers every failure it found, one line each. A run never stops at its first
 * failure: a missing mark must not hide a quote, a state or the reading line. Setup a screen needs to be checked at
 * all (a screen with no form, or no editable row for a state) still throws at once.
 */
export async function r1Failures<S extends Screen>(screen: S, parts: R1Parts): Promise<string[]> {
  const loaded = await loadR1Screen(screen, parts);
  const { PageView, words, views, editors, rowDrawers, values, facts, actions, sentencesOf, options, offer, probe, states, readFailedCoverOf } = loaded;
  const page = PAGES[screen] as unknown as Page<Screen>;
  const { renderToString } = await import("solid-js/web");
  const html = (f: () => unknown): string =>
    renderToString(f as never)
      .replace(/ data-hk="[^"]*"/g, "")
      .replace(/<!--[\s\S]*?-->/g, "");
  const render = (forms: readonly FormBinding<any>[]): string =>
    html(() => PageView({ page, forms, words, views, editors, ...(rowDrawers ? { rowDrawers } : {}),
          ...(values ? { values } : {}), facts, actions, ...(offer ? { offer } : {}), ...(probe ? { probe } : {}) }));
  // Every state R1 edits in is drawn in the screen's priming state, when it names one (its editors draw the rows).
  const prime = primerOf(loaded, page, html, parts.primeFrom);
  const noEdit = (what: string, forms: readonly FormBinding<any>[]) => noEditMessage(screen, what, forms, parts.primeFrom);
  const failures: string[] = [];
  /** Records one check's problems (each under its heading) and goes on. */
  const fail = (problems: readonly string[], head: string): void => {
    for (const p of problems) failures.push(`${head}: ${p}`);
  };
  /** Records one failed condition and goes on. */
  const check = (ok: boolean, message: string): void => {
    if (!ok) failures.push(message);
  };

  {
    const items = parityItemsOf(screen);
    // Read: the forms loaded with their defaults, conditional rows shown.
    const readyForms = makeForms(screen, {}, options);
    for (const f of readyForms) await f.load();
    showConditionalRows(readyForms);
    const readyOut = render(readyForms);
    const drawn = marksOf(readyOut);
    // Item 59: a titled section's live suffix (a view's text) is drawn inside its heading mark, after the title.
    const suffixTextOf = (name: string): string | null => {
      const draw = views?.[name] as ((ctx: unknown) => unknown) | undefined;
      if (!draw) return null;
      return textOf(html(() => draw({ forms: readyForms, reading: () => false })));
    };
    fail(suffixProblems(page as Page<Screen>, readyOut, suffixTextOf, parts.quietSuffixes), `${screen}: titled sections' live suffix`);

    // Reading: the forms created but never read.
    const reading = marksOf(render(makeForms(screen, {}, options)));

    // Read failed: each form's read throws.
    const badForms = makeForms(screen, { read: "fail" }, options);
    for (const f of badForms) await f.load();
    const readFailed = render(badForms);

    // Save failed: a valid edit whose write fails.
    // One state per form that can be edited, only that form's save failed, so each banner is read against its own words.
    const failedStates: (FormState & { form: FormBinding<any>; forms: readonly FormBinding<any>[] })[] = [];
    let lastBare: readonly FormBinding<any>[] = [];
    for (let i = 0; i < (FORMS[screen] ?? []).length; i++) {
      const forms = makeForms(screen, { write: "fail" }, options);
      for (const f of forms) await f.load();
      showConditionalRows(forms);
      const form = forms[i]!;
      const draw = await prime(forms); // its editors bind their parts
      const edited = makeDirty([form]);
      if (!edited) {
        lastBare = forms;
        continue;
      }
      assert.ok(form.dirty() && form.problem() === null, `r1: ${screen}: ${form.label} isn't a valid edit after the edit`);
      const outcome = await sendOf(form);
      assert.ok(outcome.status === "failed" || outcome.status === "refused", `r1: ${screen}: a failing write answered ${outcome.status}`);
      assert.ok(form.error() !== null, `r1: ${screen}: the failed save set no form error`);
      failedStates.push({ out: draw(), sentences: sentencesOf(form), immediate: form.saves === "immediate", form, edited, forms, reason: form.error()!.message });
    }
    assert.ok(failedStates.length > 0, noEdit("the save-failed state", lastBare));
    const failing = failedStates[0]!.form;
    const saveFailed = failedStates[0]!.out;

    // Saving: a valid edit whose write is still in flight.
    const savingForms = makeForms(screen, { write: "hang" }, options);
    for (const f of savingForms) await f.load();
    showConditionalRows(savingForms);
    const drawSaving = await prime(savingForms);
    assert.ok(makeDirty(savingForms), noEdit("the saving state", savingForms));
    const inFlight = savingForms.find((f) => f.dirty() && f.problem() === null)!;
    void sendOf(inFlight);
    const saving = drawSaving();

    // Saved in part: one part landed, the rest didn't. Item 184 (q14): a partial state for every editable form, each
    // editing that form alone, so every form's partial banner (or row) is checked for the kit's sentence.
    const partialStates = await partialStatesFor(screen, FORMS[screen] as readonly FormSpec<any>[], sentencesOf, prime, options, noEdit);
    const partial = partialStates[0]!.out;
    const partForms = partialStates[0]!.forms;
    const partForm = partialStates[0]!.form;
    const partEdited = partialStates[0]!.edited;

    // Saved, with notes: a valid edit whose write lands, the server saying something about it.
    const notedForms = makeForms(screen, { write: "notes" }, options);
    for (const f of notedForms) await f.load();
    showConditionalRows(notedForms);
    const drawNoted = await prime(notedForms);
    assert.ok(makeDirty(notedForms), noEdit("the saved-with-notes state", notedForms));
    const noted = notedForms.find((f) => f.dirty() && f.problem() === null)!;
    const notedOut = await sendOf(noted);
    check(notedOut.status === "saved", `r1: ${screen}: a landing write answered ${notedOut.status}`);
    const savedWithNotes = drawNoted();

    const ready = render(readyForms);
    // Item 161: a slot-placed button row in the read render (where its action holds a failure) has exactly one slot.
    fail(actionErrorSlotProblems(ready, Object.values(actions ?? {})), `${screen}: action failures placed in a slot`);
    // Item 50: the ordinary read state draws no needs-write banner (a form with a needsWrite read draws its own).
    fail(needsWriteProblems(screen, ready, readyForms), `${screen}: needs-write banners`);
    // Item 182b: an overseer-offer row declares no copy.none or copy.unusable (its drawer throws them at mount).
    fail(overseerCopyProblems(screen, page), `${screen}: overseer-offer rows with copy.none or copy.unusable`);
    const readingForms = makeForms(screen, {}, options);
    const readingOut = render(readingForms);
    const readingHidden = hiddenSectionsOf(page, readingForms, facts, actions, probe);
    // The screen's named states: each from read forms, drawn with the bindings it answers.
    const named = await drawNamedStates(loaded, page, FORMS[screen] as readonly FormSpec<any>[], html);
    // Item 161: in a named failure state (checked as it is drawn, while that state's bindings hold their errors), a
    // button row placed with errorPlacement "slot" has one ActionErrorSlot drawing the failure once inside <id>#error.
    for (const n of named) {
      fail(n.slotProblems, `${screen}: state ${n.name}: action failures placed in a slot`);
      fail(n.needsWriteProblems, `${screen}: state ${n.name}: needs-write banners`);
    }
    // Every titled section's heading draws its mark `frame:<screen>#section-<id>` (item 30): a heading parity item maps
    // to it, in the read render or in a named state that shows the section (a section hidden by a condition is drawn
    // in its own route's state). An untitled section has no heading and needs none.
    const drawnAnywhere = new Set([...drawn, ...named.flatMap((n) => [...n.marks])]);
    const unmarkedSections = page.sections.filter((s) => s.title !== undefined && !drawnAnywhere.has(`frame:${screen}#section-${s.id}`)).map((s) => `${s.id} (frame:${screen}#section-${s.id})`);
    fail(unmarkedSections, `${screen}: titled sections whose heading doesn't draw its mark`);
    // Item 80: an editor declares the actions it draws, a view the facts; each direction is checked in every state.
    const itemProblems = declaredDrawnProblems(screen, page.sections.flatMap((s) => s.items), [ready, readFailed, saveFailed, saving, ...partialStates.map((p) => p.out), savedWithNotes, ...named.map((n) => n.out)]);
    fail(itemProblems, `${screen}: editors' actions, views' and rows' facts that don't match what they draw`);
    const targets = new Set(items.flatMap(([, it]) => (it.to ? [it.to] : [])));
    const switchLists = new Set(switchListsOf(screen));
    const badStates = named.flatMap((n) => stateProblems(n.name, states![n.name]!, targets, n.marks));
    fail(badStates, `${screen}: named states that don't draw what they show`);
    for (const n of named) {
      // Read, in a state of its own: nothing busy but a button the state has running, no control names the reading line.
      const loading = states![n.name]!.loading ?? [];
      fail(busyInState(n.out, n.running, new Set(loading)), `${screen}: something aria-busy in the state ${n.name}`);
      fail(staleLoading(n.out, loading), `${screen}: loading marks the state ${n.name} declares but doesn't draw busy`);
      check(!new RegExp(`aria-describedby="[^"]*settings-${screen}-not-read`).test(n.out), `${screen}: a control names the reading line in the state ${n.name}`);
    }
    const where: Record<string, Set<string>> = {
      [`frame:${screen}#loading`]: reading,
      [`frame:${screen}#load-error`]: marksOf(readFailed),
      [`frame:${screen}#save-error`]: marksOf(saveFailed),
      [`frame:${screen}#save-notes`]: marksOf(savedWithNotes),
    };
    // The frame's own parts are the frame's tests' to find; a part both claim would be found by neither.
    const frameDraws = frameDrawnParts();
    const both = [...kitDrawnParts()].filter((p) => frameDraws.has(p));
    fail(both, `r1: frame: parts both the frame (FRAME_DRAWS) and the kit (src/components/form/) mark`);
    const proven = new Set(Object.keys(parts.provenBy ?? {}));
    const missing = missingMarks(screen, items, drawn, where, frameDraws, named.map((n) => n.marks), proven, switchLists);
    fail(missing, `${screen}: parity items missing their data-item mark`);
    // Behaviour-only items: each one's test is where the screen says, and none of them is drawn after all.
    const everyMark = [drawn, ...Object.values(where), ...named.map((n) => n.marks), marksOf(saving), ...partialStates.map((p) => marksOf(p.out))];
    fail(provenByProblems(items, parts.provenBy ?? {}, everyMark), `${screen}: provenBy entries that don't hold`);
    const stateMarks: Record<string, Set<string>> = {
      [`frame:${screen}#form`]: drawn,
      [`frame:${screen}#loading`]: reading,
      [`frame:${screen}#load-error`]: where[`frame:${screen}#load-error`]!,
      // An immediate form says a failed change on its row (`<id>#failed`), never again on the page (below).
      ...(failing.saves === "immediate" ? {} : { [`frame:${screen}#save-error`]: where[`frame:${screen}#save-error`]! }),
      [`frame:${screen}#save-notes`]: where[`frame:${screen}#save-notes`]!,
    };
    for (const [mark, set] of Object.entries(stateMarks)) check(set.has(mark), `${screen}: no ${mark} mark in its state`);
    check(!drawn.has(`frame:${screen}#loading`) && !drawn.has(`frame:${screen}#load-error`), `${screen}: a read form shows neither loading nor load-error`);
    // One failed-read banner for the page, with one Try Again that reads every failed form again (item 85).
    const readBanners = elementsOf(readFailed, `frame:${screen}#load-error`);
    check(readBanners.length === 1, `${screen}: the read-failed state draws ${readBanners.length} load-error banners, not one`);
    const tryAgains = (readBanners.join(" ").match(/<button\b(?![^>]*\sdisabled)[^>]*>Try Again<\/button>/g) ?? []).length;
    check(tryAgains === 1, `${screen}: the read-failed banner has ${tryAgains} Try Again buttons, not one`);
    const pageTitle = badForms.length > 1 ? r1ReadFailedPage(words) : undefined;
    if (badForms.length > 1 && pageTitle === undefined) check(false, `${screen}: the page has ${badForms.length} forms but its words name no readFailedPage`);
    // While the read failed, only its banner says the server's text: no row, and no fact even when its own read failed too.
    const failedWithFacts = html(() => PageView({ page, forms: badForms, words, views, editors, ...(rowDrawers ? { rowDrawers } : {}),
          ...(values ? { values } : {}), facts: { ...facts, ...failingFacts(facts) }, actions, ...(offer ? { offer } : {}), ...(probe ? { probe } : {}) }));
    fail(rawOutsideBanner(failedWithFacts, screen, [R1_READ_FAILED, R1_FACT_RAW]), `${screen}: the read-failed state draws the server's text outside its banner`);
    // A failed read is said above the first section, where it is in view on a long page (desk 2, Hand-off B2).
    const firstSection = readFailed.search(/<section\b[^>]*\bdata-section="/);
    const readBanner = readFailed.indexOf(`data-item="frame:${screen}#load-error"`);
    check(firstSection < 0 || (readBanner >= 0 && readBanner < firstSection), `${screen}: the read-failed banner is drawn below the first section`);
    // Every banner sentence as this screen says it (page.tsx formWordsOf: its own words, else the kit's).
    fail(
      bannerProblems(screen, {
        ready,
        readFailed: (() => {
          const cover = readFailedCoverOf(words, badForms);
          if (!cover) return { out: readFailed, sentences: badForms.map(sentencesOf), ...(pageTitle !== undefined ? { pageTitle } : {}) };
          const keep = sentencesOf(cover);
          const covered = badForms.filter((f) => f !== cover).map(sentencesOf);
          const forbidden = [...new Set(covered.map((s) => s.readUnchanged))].filter((b) => b !== keep.readUnchanged);
          return { out: readFailed, sentences: [keep], ...(pageTitle !== undefined ? { pageTitle } : {}), ...(forbidden.length ? { forbidden } : {}) };
        })(),
        saveFailed: failedStates,
        partials: partialStates,
        savedWithNotes: { out: savedWithNotes, sentences: sentencesOf(noted), immediate: noted.saves === "immediate" },
      }),
      `${screen}: banners that don't say what this screen says`,
    );

    // Every control is off while the forms are read and while a gated form saves (an immediate form saves as you edit);
    // a registered view-only local button stays usable while the page reads (item 145).
    fail(
      beforeReadProblems(html(() => PageView({ page, forms: makeForms(screen, {}, options), words, views, editors, ...(rowDrawers ? { rowDrawers } : {}),
          ...(values ? { values } : {}), facts, actions, ...(offer ? { offer } : {}), ...(probe ? { probe } : {}) }))),
      `${screen}: controls on before the read`,
    );
    // While one staged form saves: its own controls are off, and so is the page's save; every other form's stay on
    // unless its own binding has them off (the screen's form options lock it).
    const whileSaving = await controlsWhileEachSaves(() => makeForms(screen, { write: "hang" }, options), render, prime);
    if (inFlight.saves !== "immediate") check(whileSaving.states > 0, `r1: ${screen}: no staged form could be put in flight`);
    fail(whileSaving.problems, `${screen}: controls wrong while a form saves`);

    // While the forms are read, the page says "Not read yet." once, on its one line; each drawn row is busy for screen
    // readers only and draws no line of its own (so it keeps its final height), and every control off then names the
    // page's line as its description, so a switch says why it is off.
    const lineId = `settings-${screen}-not-read`;
    const notRead = textOf(readingOut).split("Not read yet.").length - 1;
    check(notRead === 1, `${screen}: "Not read yet." shows ${notRead} times while reading, not once for the page`);
    check(textOf(elementById(readingOut, lineId) ?? "") === "Not read yet.", `${screen}: the page's line (#${lineId}) doesn't say "Not read yet." while reading`);
    // A composite's part rows (and its editor root, when marked) are its rows: R1 drives it through its parts.
    check(drawnRows(readingOut, readingForms).length > 0, `${screen}: no row drawn while reading`);
    fail(readingRowProblems(readingOut, readingForms), `${screen}: rows not aria-busy while reading`);
    const undescribed = readingLineProblems(readingOut, lineId);
    fail(undescribed, `${screen}: controls off while reading that don't name the page's "Not read yet." line`);
    fail(exclusiveFoldProblems(readingOut), `${screen}: exclusive fold summaries off while reading (master's Accounts tabs stay usable while loading)`);
    fail(foldSummaryProblems(page, readingOut, readingHidden), `${screen}: declared fold summaries missing or disabled while reading (every declared fold's summary stays present and usable while reading)`);
    // No row of any kind (a field, a button) draws a why line of its own while the page reads.
    fail(elementsByClass(readingOut, "row-why"), `${screen}: rows draw their own why line while reading`);
    // A form not read has no problem: while it reads and after its read failed, no row draws a problem line or is
    // marked invalid (a box empty only because nothing was read is never red with its rule).
    for (const [state, out] of [["reading", readingOut], ["read failed", readFailed]] as const) {
      fail(unreadProblems(out), `${screen}: a row draws a problem, or a control is aria-invalid, when ${state}`);
    }
    // Busy only while the read runs: never once read, never after a failed read (the banner says why), on any row.
    for (const [state, out] of [["read", ready], ["read failed", readFailed]] as const) {
      fail(stillBusyRows(out, state === "read" ? readyForms : badForms), `${screen}: rows still aria-busy when ${state}`);
      fail([...out.matchAll(/<[a-zA-Z][^>]*\saria-busy="true"[^>]*>/g)].map((m) => m[0]), `${screen}: something still aria-busy when ${state}`);
      check(!out.includes(`aria-describedby="${lineId}`) && !new RegExp(`aria-describedby="[^"]*\\s${escapeRe(lineId)}`).test(out), `${screen}: a control names the reading line when ${state}`);
    }
    // The line's box is there in every state, inside the first section's head (a row its title already takes), so
    // nothing moves when the read lands; it is empty once read.
    for (const [state, out] of [["reading", readingOut], ["read", ready], ["read failed", readFailed], ["save failed", saveFailed], ["saving", saving], ...partialStates.map((p) => ["saved in part", p.out] as const)] as const) {
      check(out.split(`id="${lineId}"`).length - 1 === 1, `${screen}: the page's reading line isn't drawn once when ${state}`);
      const head = /<section\b[^>]*>\s*(<div class="form-head">)/.exec(out);
      if (!head) {
        failures.push(`${screen}: the first section has no head when ${state}`);
        continue;
      }
      const headEl = elementAt(out, head.index + head[0].length - head[1]!.length) ?? "";
      check(headEl.includes(`id="${lineId}"`), `${screen}: the reading line isn't in the first section's head when ${state}`);
      if (state !== "reading") check(textOf(elementById(out, lineId) ?? "") === "", `${screen}: the reading line says something when ${state}`);
    }

    // A row's name is its label, changed or not: the Changed word describes the control, never names it, and the
    // description is the plain word (visually hidden), never the chip's styled text.
    const changedForms = makeForms(screen, {}, options);
    for (const f of changedForms) await f.load();
    showConditionalRows(changedForms);
    const drawChanged = await prime(changedForms);
    assert.ok(makeDirty(changedForms), noEdit("a changed row (to check its name)", changedForms));
    const changedOut = drawChanged();
    const changedRows = changedRowProblems(changedOut, changedForms);
    fail(changedRows.problems, `${screen}: changed rows that don't say Changed as a description of their control`);
    check(changedRows.checked > 0, `r1: ${screen}: no changed row drawn to check its name`);
    // Every state's rows are named too, composite editors included: each editor the screen draws in a state is checked
    // there (Gateway and Account draw only in the states that show them, never in the read one).
    const misnamed = [
      ...rowNameProblems(ready, readyForms).map((p) => `read: ${p}`),
      ...rowNameProblems(changedOut, changedForms).map((p) => `changed: ${p}`),
      ...rowNameProblems(readingOut, readingForms).map((p) => `reading: ${p}`),
      ...rowNameProblems(readFailed, badForms).map((p) => `read failed: ${p}`),
      ...failedStates.flatMap((s) => rowNameProblems(s.out, s.forms).map((p) => `save failed: ${p}`)),
      ...rowNameProblems(saving, savingForms).map((p) => `saving: ${p}`),
      ...partialStates.flatMap((p) => rowNameProblems(p.out, p.forms).map((pr) => `saved in part: ${pr}`)),
      ...rowNameProblems(savedWithNotes, notedForms).map((p) => `saved with notes: ${p}`),
      ...named.flatMap((n) => rowNameProblems(n.out, n.forms).map((p) => `state ${n.name}: ${p}`)),
    ];
    fail(misnamed, `${screen}: rows whose name isn't their label`);
    // Item 75: a hideLabel text row draws its label visually hidden and keeps its name; a visible label is red.
    fail(
      [...hideLabelProblems(ready, page as Page<Screen>), ...named.flatMap((n) => hideLabelProblems(n.out, page as Page<Screen>).map((p) => `state ${n.name}: ${p}`))],
      `${screen}: text rows whose label is shown or hidden wrongly`,
    );
    // Item 75: each section's head reset is drawn inside its section head, with its mark and label.
    fail(
      [...sectionResetProblems(screen, page as Page<Screen>, ready), ...named.flatMap((n) => sectionResetProblems(screen, page as Page<Screen>, n.out).map((p) => `state ${n.name}: ${p}`))],
      `${screen}: section head resets missing from their section head`,
    );
    // Item 71: a number row's after mark carries the text of the view or fact it names.
    const afterTextOf = (forms: readonly FormBinding<any>[], viewsOf: R1Screen["views"], factsOf: Readonly<Record<string, FactBinding>>) => (name: string): string | null => {
      const draw = viewsOf?.[name] as ((ctx: unknown) => unknown) | undefined;
      if (draw) return textOf(html(() => draw({ forms, reading: () => false })));
      const fact = factsOf[name];
      return fact ? fact.text() : null;
    };
    fail(
      [
        ...afterProblems(screen, page as Page<Screen>, ready, afterTextOf(readyForms, views, facts ?? {})),
        ...named.flatMap((n) => afterProblems(screen, page as Page<Screen>, n.out, afterTextOf(n.forms, n.views ?? views, n.facts)).map((p) => `state ${n.name}: ${p}`)),
      ],
      `${screen}: number rows whose after mark doesn't carry its view's or fact's text`,
    );
    // Item 66: a number row's repair mark wraps its box, only where copy asks for repair on blur.
    fail(
      [...repairProblems(page as Page<Screen>, ready), ...named.flatMap((n) => repairProblems(page as Page<Screen>, n.out).map((p) => `state ${n.name}: ${p}`))],
      `${screen}: number rows whose repair mark is missing or drawn without repairOnBlur`,
    );
    // Item 67: a choice row's render-time choices (page row copy.choicesFrom or a part declared choicesFrom) are the
    // named page view's own list, drawn with its labels; an outside stored value as raw text, selected.
    const choiceSourceOf = (formsOf: readonly FormBinding<any>[], viewsOf: R1Screen["views"]) => (name: string): readonly DynamicChoice[] | null => {
      const draw = viewsOf?.[name] as ((ctx: unknown) => unknown) | undefined;
      if (!draw) return null;
      const v = draw({ forms: formsOf, reading: () => false });
      return Array.isArray(v) ? (v as readonly DynamicChoice[]) : null;
    };
    const choicesTargets = (formsOf: readonly FormBinding<any>[]): ChoicesFromTarget[] => {
      const targets: ChoicesFromTarget[] = [];
      for (const it of itemsOf(page.sections.flatMap((sec) => sec.items))) {
        if (!("row" in it)) continue;
        const name = (it as { copy?: { choicesFrom?: unknown } }).copy?.choicesFrom;
        if (typeof name !== "string") continue;
        const form = formsOf.find((f) => (f.spec.settings as readonly string[]).includes(it.row as string));
        targets.push({ id: it.row as string, name, value: form ? form.field(it.row as SettingOnlyId).value() : undefined });
      }
      for (const form of formsOf)
        for (const id of form.spec.settings as readonly string[])
          if (isComposite(id)) for (const p of partsOf(form, id)) if (p.decl.choicesFrom !== undefined) targets.push({ id: p.decl.id, name: p.decl.choicesFrom, value: p.value() });
      return targets;
    };
    fail(
      [
        ...choicesFromDrawnProblems(choicesTargets(readyForms), ready, choiceSourceOf(readyForms, views)),
        ...named.flatMap((n) => choicesFromDrawnProblems(choicesTargets(n.forms), n.out, choiceSourceOf(n.forms, n.views ?? views)).map((p) => `state ${n.name}: ${p}`)),
      ],
      `${screen}: choice rows whose choicesFrom view's choices aren't drawn as its list`,
    );
    // Item 65: every open confirm (a named state opens it on the action binding) draws its question lines and its
    // buttons inside its confirm group, and any confirmAction inside it is labelled from its declaration.
    fail(
      named.flatMap((n) => confirmProblems(screen, n.out, n.actions ?? []).map((p) => `state ${n.name}: ${p}`)),
      `${screen}: confirms whose question lines, buttons or confirmAction aren't drawn as declared`,
    );
    // Item 187: every drawn confirm answers Escape through the kit's DOM-free escape decision: the innermost/latest
    // open confirm cancels, the event stops (Settings stays open), nothing fires, and a second Escape reaches Settings.
    fail(
      named.flatMap((n) => escapeProblems(screen, n.out, n.actions ?? []).map((p) => `state ${n.name}: ${p}`)),
      `${screen}: drawn confirms whose Escape doesn't cancel, stop the event, fire nothing, or leave a second Escape to Settings`,
    );

    // A composite's problem across its parts (its form's check) is said on the page, under <id>#problems.
    const lines = await checkLineProblems(() => makeForms(screen, {}, options), render, prime);
    fail(lines.problems, `${screen}: a form's check over a composite said nowhere on the page`);

    // A choice card's radio is named by its title only (the page's words for that option), and its sentence is its
    // description; every radio the page draws is one of these cards. A model row's switch-form none checks its #none
    // toggle's name instead.
    fail(
      choiceCardProblems(screen, page, ready, (id) => {
        const form = readyForms.find((f) => (f.spec.settings as readonly string[]).includes(id));
        return form ? form.field(id as never).value() : undefined;
      }),
      `${screen}: choice cards and the radios drawn outside them`,
    );
    // Item 120: a part-pick button's accessible name is the plain-data label in the page editor's copy, in every state
    // that draws it (never a screen literal).
    fail(partPickProblems(screen, page, [ready, ...named.map((n) => n.out)]), `${screen}: part buttons whose accessible name isn't the plain-data label from the page copy`);
    // Item 52: a declared part button's words are its declaration's part label.
    fail(partLabelProblems(screen, [ready, ...named.map((n) => n.out)], settingsList(), [...Object.values(actions ?? {}), ...named.flatMap((n) => n.actions)]), `${screen}: part buttons whose words aren't their declaration's part label`);
    // Item 123: a reorder control draws its parity mark and its plain-data labels and accessible names, ends off.
    fail(reorderProblems(screen, page, [ready, ...named.map((n) => n.out)]), `${screen}: reorder controls whose marks or names aren't the plain-data ones`);
    // Item 146: a card grid's marks, sub-marks, disabled reason and tab stop are the declared ones.
    fail(gridProblems(screen, page, [ready, ...named.map((n) => n.out)]), `${screen}: card grids whose marks, reasons or tab stops aren't the declared ones`);
    // Item 93: a switch list draws one switch per item, marked <id>#<item> and named by the declaration's filled template.
    const allStateOuts = [ready, readFailed, saveFailed, saving, ...partialStates.map((p) => p.out), savedWithNotes, ...named.map((n) => n.out)];
    fail(
      switchListProblems(screen, [
        { out: ready, forms: readyForms },
        { out: readFailed, forms: badForms },
        { out: saving, forms: savingForms },
        ...partialStates.map((p) => ({ out: p.out, forms: p.forms })),
        { out: savedWithNotes, forms: notedForms },
        ...failedStates.map((s) => ({ out: s.out, forms: s.forms })),
        ...named.map((n) => ({ out: n.out, forms: n.forms })),
      ]),
      `${screen}: switch lists whose item switches aren't marked or named by the filled template, or draw no sample item`,
    );

    // Each item's quoted words are inside its marked element, in the state it shows in or any named state drawing it.
    const renders: Record<string, readonly string[]> = {
      [`frame:${screen}#load-error`]: [readFailed],
      [`frame:${screen}#save-error`]: [saveFailed, ...partialStates.map((p) => p.out)],
      [`frame:${screen}#save-notes`]: [savedWithNotes],
    };
    const unsaid: string[] = [];
    // What the screen says through the app's one live region in its named states: an announcement counts as drawn text.
    const announced = named.flatMap((n) => n.spoken);
    for (const [id, it] of items) {
      if (!it.to || !it.text || notInPage(it.to, screen, frameDraws) !== null || parts.provenBy?.[id]) continue;
      const inside = switchLists.has(it.to)
        ? [...allStateOuts.flatMap((out) => itemTextsOf(out, it.to!)), ...announced]
        : textsOfMark(it.to, renders[it.to] ?? [ready], named.filter((n) => n.marks.has(it.to!)).map((n) => n.out), announced);
      for (const q of unsaidWords(it.text, inside, Object.keys(parts.unquoted?.[id] ?? {}))) unsaid.push(`${id} → ${it.to}: "${q}"`);
    }
    fail(unsaid, `${screen}: parity items whose quoted words aren't inside their marked element`);
    // The exemptions hold too: each names one of its item's quoted words, and one the page doesn't draw there.
    const stale: string[] = [];
    for (const [id, words] of Object.entries(parts.unquoted ?? {})) {
      const it = items.find(([i]) => i === id)?.[1];
      if (!it?.to || !it.text) {
        stale.push(`${id}: no such parity item of ${screen}`);
        continue;
      }
      if (notInPage(it.to, screen, frameDraws) !== null) {
        stale.push(`${id}: ${it.to} isn't looked for in the page (${notInPage(it.to, screen, frameDraws)})`);
        continue;
      }
      const inside = switchLists.has(it.to)
        ? [...allStateOuts.flatMap((out) => itemTextsOf(out, it.to!)), ...announced]
        : textsOfMark(it.to, renders[it.to] ?? [ready], named.filter((n) => n.marks.has(it.to!)).map((n) => n.out), announced);
      for (const word of Object.keys(words).map(plainQuotes)) {
        if (!quotesOf(it.text).includes(word)) stale.push(`${id}: "${word}" isn't one of its quoted words`);
        else if (saysQuote(word, inside)) stale.push(`${id}: "${word}" is drawn inside ${it.to}: take it off unquoted`);
      }
    }
    fail(stale, `${screen}: unquoted entries that exempt nothing`);
  }
  return failures;
}

/**
 * Registers the R1 render test for one screen. `parts` names the screen's component module and the exports holding
 * its words, views and editors. The test renders the screen's page over its forms in four states and asserts:
 * - every parity item of the screen is found by its `data-item` mark: `frame:<screen>#loading` while reading,
 *   `#load-error` when the read failed, `#save-error` when the save failed, every other item in the read state; a
 *   `retired:` target and a frame part the frame itself draws (`frameDrawnParts`) are left out (`notInPage`);
 * - each state's own mark is drawn, the read state draws neither loading nor load-error, and the failure banners
 *   carry the screen's read-failed words and the save-failed sentence.
 * Every failure is reported together: a missing mark doesn't hide a quote, a state or the reading line.
 */
export async function r1Render<S extends Screen>(screen: S, parts: R1Parts): Promise<void> {
  test(`${screen}: the page draws every parity item of the screen by its mark, each in the state it shows in`, async () => {
    const failures = await r1Failures(screen, parts);
    assert.deepEqual(failures, [], `${screen}: R1 found ${failures.length} failure(s)`);
  });
}

