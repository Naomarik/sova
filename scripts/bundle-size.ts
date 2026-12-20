#!/usr/bin/env -S node --import tsx
// The first-load size guard: the whole request set a cold first paint needs, gzipped. It is the
// entry script, every chunk the entry statically imports (vendor chunks included), and every
// script/stylesheet index.html names. The build emits that set in assets/sova-chunks.json
// (vite.config.ts's sova-client-assets), so vendor splitting cannot hide bytes from the guard.
//
//   node --import tsx scripts/bundle-size.ts [dist]
//
// pnpm run build runs it after the app build; a first load over the limit fails the build.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import ts from "typescript";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { SETTINGS_TABS as SCREENS, type SettingsTab as Screen } from "../shared/settings-screen-names";
import { ACCOUNT_TABS } from "../src/lib/settings-nav";
import { screenQualifiedAddresses } from "../src/lib/settings/address";
import { KIT_PAGES_FILE, loadKitPages, openableAddressesOf, type ScreenAddress } from "./settings-address-listing";
import { generatedProofPath, GENERATED_PROOF_PATH, loadUserActionWorld, parseUserActionEntry, proofFileText, resolveSpecifierSource, sameClickTarget, splitRegistryKey, USER_ACTION_GENERATOR, USER_ACTION_IMPORTS_FILE, type ProofEntry, type UserActionEntry } from "./user-action-proofs";

/** The measured first load on this branch (955,589 B gzipped) + 5%: 1,003,369 B. */
export const FIRST_LOAD_LIMIT = 1_003_369;

export interface FirstLoadEntry {
  file: string;
  raw: number;
  gzip: number;
}

export interface FirstLoad {
  files: FirstLoadEntry[];
  raw: number;
  gzip: number;
}

const ASSET = /^\/assets\/[^"]+\.(?:js|css)$/;

/** The first load's files, root-relative as index.html and the build manifest name them. */
export function firstLoadFiles(dist: string): string[] {
  const html = readFileSync(join(dist, "index.html"), "utf8");
  const files = new Set<string>();
  for (const match of html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)) files.add(match[1]!);
  const manifest = join(dist, "assets", "sova-chunks.json");
  if (existsSync(manifest)) {
    const parsed = JSON.parse(readFileSync(manifest, "utf8")) as { first?: unknown };
    if (Array.isArray(parsed.first)) for (const file of parsed.first) if (typeof file === "string" && ASSET.test(file)) files.add(file);
  }
  return [...files].sort();
}

/** Raw and gzipped bytes of each file, and of the set. A named file that isn't there is an error. */
export function measureFirstLoad(dist: string): FirstLoad {
  const files = firstLoadFiles(dist).map((file) => {
    const path = join(dist, file.replace(/^\//, ""));
    const bytes = readFileSync(path);
    return { file, raw: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length };
  });
  return { files, raw: files.reduce((sum, f) => sum + f.raw, 0), gzip: files.reduce((sum, f) => sum + f.gzip, 0) };
}

/** The Settings frame (the dialog's own chunk, what it imports that the first load doesn't hold, and their CSS),
    gzipped: the head, rail, footer and find box's trigger, never a screen. */
export const SETTINGS_FRAME_LIMIT = 20 * 1024;
/** Each chunk the frame loads later (a screen's panel, the find box's index), with what it imports that neither the
    first load nor the frame holds, gzipped. */
export const SETTINGS_LATER_LIMIT = 40 * 1024;
/** The find box's index, loaded on the box's first open (or its trigger's hover or focus): every screen's declarations
    and Kit's pages, so it has a limit of its own. Measured as the files it adds, each gzipped on its own as it is
    served (34 KB as one stream when this was set, 43 KB as its 34 files). */
export const SETTINGS_FIND_LIMIT = 48 * 1024;
export const SETTINGS_FIND_MODULE = "src/lib/settings/find-index.ts";
/** Named per-screen size rulings above SETTINGS_LATER_LIMIT: one screen only, with the user's choice and its reason.
    User size ruling A (2026-12-19): Claude's key box stays drawn as soon as the part opens; Accounts' limit for what
    loads on open is 43 KB. Every other screen stays at SETTINGS_LATER_LIMIT (40 KB). */
export const SCREEN_SIZE_RULINGS: readonly { screen: string; limit: number; reason: string }[] = [
  {
    screen: "accounts",
    limit: 43 * 1024,
    reason: "User size ruling A (2026-12-19): Claude's key box stays drawn as soon as the part opens; Accounts' limit for what loads on open is 43 KB (ruling measured 42.05 KB = entry 27.79 + Claude closure 14.25; floor 19.64, kit page 15.03; the default Claude part is the heaviest).",
  },
];
/** The only screen rulings authorized: another screen, or any other limit, is refused when the build is measured. */
const AUTHORIZED_SCREEN_RULINGS: Readonly<Record<string, number>> = { accounts: 43 * 1024 };

/** Problems with the per-screen size rulings: only the authorized ruling may go above the default limit, at its exact limit. */
export function screenRulingProblems(rulings: readonly { screen: string; limit: number; reason: string }[] = SCREEN_SIZE_RULINGS): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const r of rulings) {
    if (seen.has(r.screen)) problems.push(`screen size ruling for ${r.screen} is listed twice`);
    seen.add(r.screen);
    const allowed = AUTHORIZED_SCREEN_RULINGS[r.screen];
    if (allowed === undefined)
      problems.push(`screen size ruling for ${r.screen} (${r.limit / 1024} KB) is not authorized: only accounts (43 KB, user size ruling A) may go above ${SETTINGS_LATER_LIMIT / 1024} KB; every other screen stays at ${SETTINGS_LATER_LIMIT / 1024} KB`);
    else if (r.limit !== allowed) problems.push(`screen size ruling for ${r.screen} is ${r.limit / 1024} KB, not its authorized ${allowed / 1024} KB`);
    if (!r.reason.trim()) problems.push(`screen size ruling for ${r.screen} has no reason`);
  }
  return problems;
}

/** The open-load limit for one later chunk (or one address of a screen): the find index's own, a named screen ruling's, else the default. */
export function laterLimitFor(chunk: { name: string; screen?: string }): number {
  if (chunk.name === SETTINGS_FIND_MODULE) return SETTINGS_FIND_LIMIT;
  return (chunk.screen ? SCREEN_SIZE_RULINGS.find((r) => r.screen === chunk.screen)?.limit : undefined) ?? SETTINGS_LATER_LIMIT;
}
/** The module the Settings frame's chunk is named for. */
export const SETTINGS_FRAME_MODULE = "src/components/SettingsDialog.tsx";
/** The find box's fact readers; the frame loads them lazily, so a screen's new probe-fact reader never grows its chunk. */
export const FIND_FACTS_MODULE = "src/lib/settings/find-facts.ts";

interface ChunkNode {
  module: string | null;
  modules?: string[];
  imports: string[];
  dynamic: string[];
  css: string[];
}

export interface ChunkCost {
  /** The source module the chunk is named for, else its file. */
  name: string;
  files: string[];
  gzip: number;
}

export interface AddressCost extends ChunkCost {
  /** The openable address hash: `#/settings/<screen>`, `#/settings/<screen>/section/<id>`, an account provider's
      `#/settings/accounts/<provider>`, or the merge-queue project form `#/settings/merge-queue/<prj_…>`. */
  address: string;
  kind: "screen" | "section" | "account" | "project";
  /** The section/address id or provider tab the address names; absent for the plain screen and the project form. */
  id?: string;
  /** The screen entry chunk(s) and every chunk they statically import, less what is already loaded. */
  entry: ChunkCost;
  /** The chunks this address loads at mount, less the entry and what is already loaded. */
  onMount: ChunkCost;
}

export interface LaterCost extends ChunkCost {
  /** The Settings screen this entry measures, when the screen loader maps the entry to one. */
  screen?: string;
  /** The entry chunk(s) and every chunk they statically import, less what is already loaded. */
  entry: ChunkCost;
  /** The chunks loaded by import() on mount (recursively), less the entry and what is already loaded. */
  onMount: ChunkCost;
  /** Each openable address of the screen, measured on its own: the plain screen open, every section and item
      address of Kit's page, every account provider tab and the merge-queue project form. Absent for a later chunk
      that is no screen (the find index, the fact readers). */
  addresses?: AddressCost[];
}

interface CostAddress extends AddressCost {
  screen: string;
}

export interface SettingsLoad {
  frame: ChunkCost;
  later: LaterCost[];
}

/** A dynamic import's target source, marker and whether the call sits at module scope. */
type SourceMarker =
  | { kind: "normal" }
  | { kind: "user-action" }
  | { kind: "on-open"; group: string }
  | { kind: "invalid-on-open" }
  | { kind: "invalid-user-action" };

interface SourceDynamicImport {
  spec: string;
  marker: SourceMarker;
  moduleScope: boolean;
  /** The function holding the import is called at module load (an IIFE, or a binding invoked in a top-level statement). */
  runsAtModuleLoad: boolean;
  /** The binding's name when `runsAtModuleLoad` comes from a named function. */
  moduleLoadCall: string | null;
}

/** Identifier names called in top-level statements (outside every function body), for spotting a marked import whose
    loader function runs at module load. */
function topLevelCalls(sf: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) names.add(node.expression.text);
    ts.forEachChild(node, visit);
  };
  for (const stmt of sf.statements) visit(stmt);
  return names;
}

/** The name a function expression/arrow is bound to (`const load = () => …`), else its declaration name or null. */
function functionBindingOf(fn: ts.Node): string | null {
  if (ts.isFunctionDeclaration(fn) && fn.name) return fn.name.text;
  let parent: ts.Node | undefined = fn.parent;
  while (parent && (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent))) parent = parent.parent;
  if (parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) && parent.initializer && parent.initializer === fn) return parent.name.text;
  return null;
}

/** Whether a function expression is called where it is written (an IIFE), parenthesized or not. */
function isCalledInline(fn: ts.Node): boolean {
  const unwrap = (n: ts.Node): ts.Node => {
    let cur = n;
    while (ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur) || ts.isSatisfiesExpression(cur)) cur = cur.expression;
    return cur;
  };
  let parent: ts.Node | undefined = fn.parent;
  while (parent && (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent))) parent = parent.parent;
  return !!parent && ts.isCallExpression(parent) && unwrap(parent.expression) === fn;
}

/** Reads a dynamic import's comments between the import keyword and its specifier. Only a block comment whose whole
    trimmed body is `user-action`, placed after `import(` and before the specifier, is the user-action marker; a
    near-miss containing both "user" and "action" (including a line comment) is invalid. An on-open one-of marker is
    a block comment whose body is `on-open: one-of <group>`. */
function sourceMarkerOf(between: string): SourceMarker {
  const open = between.indexOf("(");
  let exactUser = false;
  let nearMissUser = false;
  let onOpenAttempt = false;
  let onOpenGroup: string | null = null;
  const comment = /\/\*([\s\S]*?)\*\/|\/\/[^\r\n]*/g;
  for (let match = comment.exec(between); match; match = comment.exec(between)) {
    const block = match[0].startsWith("/*");
    const body = block ? match[1]! : match[0].slice(2);
    const placedInside = open >= 0 && match.index > open;
    if (block && placedInside && body.trim() === "user-action") exactUser = true;
    else if (/user/i.test(body) && /action/i.test(body)) nearMissUser = true;
    if (/on-open/.test(body)) {
      onOpenAttempt = true;
      if (block && placedInside) {
        const group = /^\s*on-open:\s*one-of\s+([A-Za-z0-9][A-Za-z0-9_.-]*)\s*$/.exec(body);
        if (group) onOpenGroup = group[1]!;
      }
    }
  }
  if (nearMissUser) return { kind: "invalid-user-action" };
  if (exactUser) return { kind: "user-action" };
  if (onOpenAttempt) return onOpenGroup ? { kind: "on-open", group: onOpenGroup } : { kind: "invalid-on-open" };
  return { kind: "normal" };
}

/** Reads a source module's dynamic import calls, with their marker and whether each sits outside every function,
    arrow and method body. Every import() counts toward a screen's on-open cost unless its call carries the exact
    user-action block comment (inside a function) or belongs to an on-open one-of group. */
function sourceDynamicImports(file: string, text: string): SourceDynamicImport[] {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : file.endsWith(".jsx") ? ts.ScriptKind.JSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const out: SourceDynamicImport[] = [];
  const topCalls = topLevelCalls(sf);
  const visit = (node: ts.Node, ancestors: readonly ts.Node[]): void => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteralLike(arg)) {
        const between = text.slice(node.expression.end, arg.getStart(sf));
        const inFunction = ancestors.some((a) => ts.isFunctionLike(a));
        const fn = [...ancestors].reverse().find((a) => ts.isFunctionLike(a));
        let runsAtModuleLoad = false;
        let moduleLoadCall: string | null = null;
        if (fn) {
          const outer = ancestors.slice(0, ancestors.indexOf(fn));
          const outsideAllFunctions = !outer.some((a) => ts.isFunctionLike(a));
          if (outsideAllFunctions && isCalledInline(fn)) {
            runsAtModuleLoad = true;
            moduleLoadCall = functionBindingOf(fn);
          } else if (outsideAllFunctions && functionBindingOf(fn) && topCalls.has(functionBindingOf(fn)!)) {
            runsAtModuleLoad = true;
            moduleLoadCall = functionBindingOf(fn);
          }
        }
        out.push({ spec: arg.text, marker: sourceMarkerOf(between), moduleScope: !inFunction, runsAtModuleLoad, moduleLoadCall });
      }
    }
    const next = [...ancestors, node];
    ts.forEachChild(node, (child) => visit(child, next));
  };
  visit(sf, []);
  return out;
}

function moduleChunksOf(graph: Record<string, ChunkNode>): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  const add = (module: string | null | undefined, chunk: string) => {
    if (!module) return;
    let set = map.get(module);
    if (!set) map.set(module, (set = new Set()));
    set.add(chunk);
  };
  for (const [chunk, node] of Object.entries(graph)) {
    add(node.module, chunk);
    for (const module of node.modules ?? []) add(module, chunk);
  }
  return map;
}

/** Resolve a relative source specifier to a repo module that exists in the build graph. */
function resolveSourceModule(importer: string, spec: string, moduleChunks: Map<string, Set<string>>): string | null {
  const clean = spec.split("?")[0]!;
  if (!clean.startsWith(".")) return moduleChunks.has(clean) ? clean : null;
  const base = posix.normalize(posix.join(posix.dirname(importer), clean));
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.jsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
    if (moduleChunks.has(candidate)) return candidate;
  }
  return null;
}

/** The registry's shape: each on-open one-of group name mapped to the repo-relative exclusivity test that proves at
    most one member of the group mounts at a time and that references the group name. */
const ON_OPEN_GROUPS_FILE = "scripts/on-open-groups.json";
/** The registry's shape: each user-action import "<file>:<specifier>" mapped to { "screen", "addresses", "click" }
    (scripts/user-action-proofs.ts); its proof test is generated, never hand-written. */
const USER_ACTION_MARKER = "/* user-action */";
const SCREENS_FILE = "src/components/settings/screens.tsx";

function referencesGroup(text: string, group: string): boolean {
  const escaped = group.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9_-])${escaped}([^A-Za-z0-9_-]|$)`).test(text);
}

/** One dynamic import marked user-action: the registry key, the specifier, the chunks whose source holds it and the
    dynamic targets it resolves to. `test`/`addresses` fill in from the registry entry. */
interface MarkedUserAction {
  key: string;
  spec: string;
  importer: string;
  chunks: Set<string>;
  targets: Set<string>;
  /** The registry entry once validated (screen, addresses, click). */
  entry: UserActionEntry | null;
}

interface DynamicScan {
  /** Per chunk, the dynamic targets only a marked user-action import reaches (a normal import to the same target keeps
      it on open): target → the marked imports' registry keys. */
  userActionTargets: Map<string, Map<string, Set<string>>>;
  /** Per chunk, the dynamic targets in an on-open one-of group: target → group. */
  oneOf: Map<string, Map<string, string>>;
  marked: Map<string, MarkedUserAction>;
  usedGroups: Set<string>;
  problems: string[];
}

function readRegistryObject(sourceRoot: string, fileName: string, what: string, problems: string[]): Record<string, unknown> {
  const path = join(sourceRoot, fileName);
  if (!existsSync(path)) return {};
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not a JSON object");
    return parsed as Record<string, unknown>;
  } catch (err) {
    problems.push(`${fileName} is not a JSON object ${what}: ${err instanceof Error ? err.message : String(err)}`);
    return {};
  }
}

/** Classifies every dynamic import edge by its source marker. Unmarked (or unresolved) imports count toward on-open; a
    user-action marker at module scope or with a near-miss spelling is red; group membership and registry checks follow
    once the screens and their openable addresses are known. */
function scanDynamic(graph: Record<string, ChunkNode>, moduleChunks: Map<string, Set<string>>, sourceRoot: string): DynamicScan {
  const userActionTargets = new Map<string, Map<string, Set<string>>>();
  const oneOf = new Map<string, Map<string, string>>();
  const marked = new Map<string, MarkedUserAction>();
  const usedGroups = new Set<string>();
  const problems: string[] = [];
  for (const [chunk, node] of Object.entries(graph)) {
    const dynamic = new Set(node.dynamic ?? []);
    const normal = new Set<string>();
    const action = new Map<string, Set<string>>();
    const grouped = new Map<string, Set<string>>();
    const modules = [...new Set([node.module, ...(node.modules ?? [])].filter((m): m is string => typeof m === "string"))];
    for (const importer of modules) {
      let text: string;
      try {
        text = readFileSync(join(sourceRoot, importer), "utf8");
      } catch {
        continue;
      }
      for (const imp of sourceDynamicImports(importer, text)) {
        if (imp.marker.kind === "invalid-user-action") {
          problems.push(`near-miss user-action marker in ${importer} for "${imp.spec}": use the exact block comment ${USER_ACTION_MARKER} between the import keyword and the specifier (no other words, hyphens or line comment)`);
          continue;
        }
        if (imp.marker.kind === "invalid-on-open") {
          problems.push(`unknown group in an on-open marker in ${importer}: write a block comment "on-open: one-of <group>" before the specifier, with a group registered in ${ON_OPEN_GROUPS_FILE}`);
          continue;
        }
        const key = `${importer}:${imp.spec}`;
        let markedEntry: MarkedUserAction | null = null;
        if (imp.marker.kind === "user-action") {
          let entry = marked.get(key);
          if (!entry) marked.set(key, (entry = { key, spec: imp.spec, importer, chunks: new Set(), targets: new Set(), entry: null }));
          markedEntry = entry;
          entry.chunks.add(chunk);
          if (imp.moduleScope) {
            problems.push(`user-action marker on a module-scope import "${imp.spec}" in ${importer}: move the import into a function, arrow or method body that runs on the user action (an import at module scope loads with the module)`);
          } else if (imp.runsAtModuleLoad) {
            problems.push(`user-action import "${key}" runs at module load: ${imp.moduleLoadCall ? `its function "${imp.moduleLoadCall}" is called at module scope` : "the function holding it is called where it is written"} in ${importer}. Move the import into a function called only from the declared click target (or lazily when the click opens its panel)`);
          }
        }
        const resolved = resolveSourceModule(importer, imp.spec, moduleChunks);
        if (!resolved) {
          if (markedEntry) problems.push(`user-action import "${key}" resolves to no chunk in the build graph: "${imp.spec}" from ${importer} names no built module. Fix the specifier or its marker`);
          continue;
        }
        let anyTarget = false;
        for (const target of moduleChunks.get(resolved) ?? []) {
          if (!dynamic.has(target)) continue;
          anyTarget = true;
          if (imp.marker.kind === "user-action") {
            markedEntry!.targets.add(target);
            let keys = action.get(target);
            if (!keys) action.set(target, (keys = new Set()));
            keys.add(key);
          } else if (imp.marker.kind === "on-open") {
            usedGroups.add(imp.marker.group);
            let set = grouped.get(target);
            if (!set) grouped.set(target, (set = new Set()));
            set.add(imp.marker.group);
          } else normal.add(target);
        }
        if (!anyTarget && markedEntry) {
          problems.push(`user-action import "${key}" resolves to no chunk in the build graph: "${imp.spec}" from ${importer} builds no dynamic chunk of its own. Fix the specifier so the marked import loads its own chunk`);
        }
      }
    }
    const onlyOnAction = new Map<string, Set<string>>();
    for (const [target, keys] of action) if (!normal.has(target)) onlyOnAction.set(target, keys);
    if (onlyOnAction.size) userActionTargets.set(chunk, onlyOnAction);
    const groupMap = new Map<string, string>();
    for (const [target, groups] of grouped) {
      if (normal.has(target) || onlyOnAction.has(target)) continue;
      const [group] = [...groups].sort();
      if (groups.size > 1) {
        problems.push(`dynamic import target ${target} is marked in more than one on-open one-of group (${[...groups].sort().join(", ")}) in ${chunk}: an import belongs to one group`);
      }
      if (group) groupMap.set(target, group);
    }
    if (groupMap.size) oneOf.set(chunk, groupMap);
  }
  return { userActionTargets, oneOf, marked, usedGroups, problems };
}

/** Checks each on-open one-of group against its registry and exclusivity test. */
function validateOnOpenGroups(scan: DynamicScan, sourceRoot: string, problems: string[]): void {
  const registry = readRegistryObject(sourceRoot, ON_OPEN_GROUPS_FILE, "mapping group names to test paths", problems);
  for (const group of [...scan.usedGroups].sort()) {
    const test = registry[group];
    if (typeof test !== "string" || !test.trim()) {
      problems.push(`on-open group "${group}" is not registered: add "${group}": "<repo-relative test file>" to ${ON_OPEN_GROUPS_FILE} and make that exclusivity test reference "${group}"`);
      continue;
    }
    const testPath = join(sourceRoot, test);
    if (!existsSync(testPath)) {
      problems.push(`on-open group "${group}" test file "${test}" does not exist: add the exclusivity test proving at most one "${group}" member mounts at a time, or fix its path in ${ON_OPEN_GROUPS_FILE}`);
      continue;
    }
    let testText = "";
    try {
      testText = readFileSync(testPath, "utf8");
    } catch {
      /* treated as not referencing the group */
    }
    if (!referencesGroup(testText, group)) {
      problems.push(`on-open group "${group}" test file "${test}" does not reference "${group}": the test must name the group it proves exclusive`);
    }
  }
}

/** Checks each marked user-action import's registry entry exists and has the generated-proof shape (screen, addresses,
    click target); the entry is recorded on the marked import. The addresses and generated proof are checked once the
    screens' openable addresses are listed. */
function checkUserActionRegistry(scan: DynamicScan, sourceRoot: string, problems: string[]): Record<string, unknown> {
  const registry = readRegistryObject(sourceRoot, USER_ACTION_IMPORTS_FILE, 'mapping "<file>:<specifier>" to { "screen", "addresses", "click" } entries', problems);
  for (const key of [...scan.marked.keys()].sort()) {
    const marked = scan.marked.get(key)!;
    const raw = registry[key];
    if (raw === undefined) {
      problems.push(`user-action import "${key}" is not registered: add "${key}": { "screen": "<settings screen>", "world": "src/lib/<screen>-r1.test.helper.ts", "addresses": [], "click": { "mark": "<data-item mark>" } or { "text": "<visible label>" } } to ${USER_ACTION_IMPORTS_FILE}; its proof test is generated by node --import tsx ${USER_ACTION_GENERATOR}`);
      continue;
    }
    const parsed = parseUserActionEntry(key, raw, SCREENS);
    problems.push(...parsed.problems);
    if (parsed.entry) marked.entry = parsed.entry;
  }
  for (const key of Object.keys(registry).sort()) {
    if (!scan.marked.has(key)) problems.push(`user-action registry entry "${key}" no longer matches an import marked user-action in the build: remove it from ${USER_ACTION_IMPORTS_FILE} or restore the marker on that import`);
  }
  return registry;
}

/** Checks each entry's screen against the screens the build actually loads its marked chunk for, and every listed
    address against that screen's openable addresses (never the plain screen open). Answers each import's accepted
    addresses for the address closures; fails closed when the screen list or its addresses could not be listed. */
function checkUserActionAddresses(args: {
  scan: DynamicScan;
  screened: readonly string[] | null;
  addressesByScreen: Map<string, ScreenAddress[]>;
  reachableByScreen: Map<string, Set<string>>;
  problems: string[];
}): Map<string, string[]> {
  const { scan, screened, addressesByScreen, reachableByScreen, problems } = args;
  const valid = new Map<string, string[]>();
  for (const key of [...scan.marked.keys()].sort()) {
    const marked = scan.marked.get(key)!;
    const entry = marked.entry;
    if (!entry) continue;
    if (screened === null) {
      problems.push(`user-action import "${key}" is registered, but the Settings screens' openable addresses could not be listed: ${SCREENS_FILE} and ${KIT_PAGES_FILE} are missing under the source root, so its screen, addresses and generated proof cannot be checked (point the guard at the repo root or add the screen list and pages)`);
      continue;
    }
    const candidates = screened.filter((s) => {
      const reach = reachableByScreen.get(s);
      if (!reach) return false;
      for (const c of marked.chunks) if (reach.has(c)) return true;
      return false;
    });
    if (candidates.length === 0) {
      problems.push(`user-action import "${key}" (marked in "${marked.importer}") cannot be matched to a Settings screen: no screen's open closure loads the chunk${marked.chunks.size ? ` (${[...marked.chunks].sort().join(", ")})` : ""}, so its addresses and proof can't be listed; add its screen to ${SCREENS_FILE} or fix the import`);
      continue;
    }
    if (!candidates.includes(entry.screen)) {
      problems.push(`user-action registry entry "${key}" names screen "${entry.screen}", but the build's chunk graph loads its marked chunk for screen(s) ${candidates.join(", ")}: fix "screen" in ${USER_ACTION_IMPORTS_FILE}`);
      continue;
    }
    const openable = addressesByScreen.get(entry.screen) ?? [];
    const accepted: string[] = [];
    for (const address of entry.addresses) {
      const owner = openable.find((a) => a.address === address);
      if (!owner) {
        const elsewhere = [...addressesByScreen.entries()].filter(([s, list]) => s !== entry.screen && list.some((a) => a.address === address)).map(([s]) => s);
        const fix = `use one of ${entry.screen}'s openable addresses (${openable.map((a) => `"${a.address}"`).join(", ")}) or remove it from "addresses" in ${USER_ACTION_IMPORTS_FILE}`;
        if (elsewhere.length) problems.push(`user-action import "${key}" lists address "${address}", which opens ${elsewhere.join(", ")} rather than ${entry.screen}: ${fix}`);
        else problems.push(`user-action import "${key}" lists address "${address}", which is not an openable address of ${entry.screen} (unknown route form or unresolvable part): ${fix}`);
        continue;
      }
      if (owner.kind === "screen") {
        problems.push(`user-action import "${key}" lists the plain screen address "${address}" of ${entry.screen}: a chunk marked user-action loads only on an action at the screen's own open; remove the address from ${USER_ACTION_IMPORTS_FILE} or drop the user-action marker if the screen mounts it at open`);
        continue;
      }
      accepted.push(address);
    }
    valid.set(key, accepted);
  }
  return valid;
}

/** Regenerates each screen's proof test from the registry and compares it byte for byte with the file on disk: a
    hand-edited, comment-only, no-op or stale generated file is red, naming the generator command. Also rejects a stale
    generated file that matches no screen in the registry. */
async function checkGeneratedProofs(args: {
  scan: DynamicScan;
  sourceRoot: string;
  addressesByScreen: Map<string, ScreenAddress[]>;
  problems: string[];
}): Promise<void> {
  const { scan, sourceRoot, addressesByScreen, problems } = args;
  const byScreen = new Map<string, ProofEntry[]>();
  for (const key of [...scan.marked.keys()].sort()) {
    const marked = scan.marked.get(key)!;
    const entry = marked.entry;
    if (!entry || !addressesByScreen.has(entry.screen)) continue;
    const split = splitRegistryKey(key);
    if (!split) {
      problems.push(`user-action registry entry "${key}" is not "<file>:<specifier>"`);
      continue;
    }
    const target = resolveSpecifierSource(sourceRoot, split.importer, split.spec);
    if (!target) {
      problems.push(`user-action import "${key}" resolves to no source module for its generated proof: "${split.spec}" from ${split.importer} names no file under the source root`);
      continue;
    }
    let list = byScreen.get(entry.screen);
    if (!list) byScreen.set(entry.screen, (list = []));
    list.push({ key, spec: split.spec, target, addresses: entry.addresses, click: entry.click });
  }
  const expectedPaths = new Set<string>();
  for (const [screen, byScreenEntries] of byScreen) {
    const worlds = [...new Set(byScreenEntries.map((e) => scan.marked.get(e.key)!.entry!.world))];
    if (worlds.length !== 1) {
      problems.push(`user-action entries for screen "${screen}" name different world fixtures (${worlds.sort().join(", ")}): a screen has one world in ${USER_ACTION_IMPORTS_FILE}`);
      continue;
    }
    const world = worlds[0]!;
    try {
      await loadUserActionWorld(sourceRoot, world);
    } catch (err) {
      problems.push(`${err instanceof Error ? err.message : String(err)} (screen ${screen}): fix "world" in ${USER_ACTION_IMPORTS_FILE}`);
      continue;
    }
    for (const item of byScreenEntries) {
      const entry = scan.marked.get(item.key)!.entry!;
      for (const other of entry.click.loads ?? []) {
        const otherEntry = scan.marked.get(other)?.entry;
        if (!otherEntry || otherEntry.screen !== screen) {
          problems.push(`user-action registry entry "${item.key}" click.loads names "${other}", which is not a user-action import of screen "${screen}": list only other entries of the same screen this click legitimately loads too in ${USER_ACTION_IMPORTS_FILE}`);
        } else if (!sameClickTarget(entry.click, otherEntry.click)) {
          problems.push(`user-action registry entry "${item.key}" click.loads names "${other}", whose click target differs: list only entries sharing this click target in ${USER_ACTION_IMPORTS_FILE}`);
        }
      }
    }
    const addresses = (addressesByScreen.get(screen) ?? []).map((a) => a.address);
    const expected = proofFileText({ screen, world, addresses, entries: byScreenEntries });
    const rel = generatedProofPath(screen);
    expectedPaths.add(rel);
    const file = join(sourceRoot, rel);
    if (!existsSync(file)) {
      problems.push(`generated user-action proof "${rel}" is missing for screen "${screen}": run node --import tsx ${USER_ACTION_GENERATOR} (never hand-write it)`);
      continue;
    }
    let actual: string;
    try {
      actual = readFileSync(file, "utf8");
    } catch (err) {
      problems.push(`generated user-action proof "${rel}" could not be read for screen "${screen}": ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    if (actual !== expected) {
      problems.push(`generated user-action proof "${rel}" does not match the generated text for screen "${screen}": run node --import tsx ${USER_ACTION_GENERATOR} and never hand-edit it`);
    }
  }
  const libDir = join(sourceRoot, "src/lib");
  if (existsSync(libDir)) {
    for (const name of readdirSync(libDir).sort()) {
      const rel = `src/lib/${name}`;
      if (!GENERATED_PROOF_PATH.test(rel)) continue;
      if (!expectedPaths.has(rel)) problems.push(`generated user-action proof "${rel}" matches no registry entries: remove it or add its screen's entries to ${USER_ACTION_IMPORTS_FILE} and run node --import tsx ${USER_ACTION_GENERATOR}`);
    }
  }
}

/** The Settings screen loader's direct imports per screen: everything the screen loads when its tab opens. A missing
    screens.tsx is no screen list (fixtures without screens); one that exists but has no SCREEN_CHUNKS, or a screen
    whose imports resolve to no chunk in the graph, throws (fails closed: its addresses can't be listed). */
function screenEntryModules(sourceRoot: string, moduleChunks: Map<string, Set<string>>): { screen: string; chunks: string[] }[] | null {
  const file = join(sourceRoot, SCREENS_FILE);
  if (!existsSync(file)) return null;
  const text = readFileSync(file, "utf8");
  const importer = SCREENS_FILE;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found = false;
  const out: { screen: string; chunks: string[] }[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "SCREEN_CHUNKS" &&
      node.initializer &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      found = true;
      for (const prop of node.initializer.properties) {
        if (!ts.isPropertyAssignment(prop)) continue;
        const screen = ts.isStringLiteral(prop.name) || ts.isIdentifier(prop.name) ? prop.name.text : null;
        if (!screen) continue;
        const chunks = new Set<string>();
        const collect = (n: ts.Node): void => {
          if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
            const arg = n.arguments[0];
            if (arg && ts.isStringLiteralLike(arg)) {
              const module = resolveSourceModule(importer, arg.text, moduleChunks);
              if (module) for (const chunk of moduleChunks.get(module) ?? []) chunks.add(chunk);
            }
          }
          ts.forEachChild(n, collect);
        };
        collect(prop.initializer);
        if (chunks.size === 0) {
          throw new Error(`cannot list the openable addresses of screen "${screen}": its screen loader in ${SCREENS_FILE} imports no chunk in the build graph`);
        }
        out.push({ screen, chunks: [...chunks].sort() });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (!found) throw new Error(`cannot list Settings' openable addresses: ${SCREENS_FILE} has no SCREEN_CHUNKS object literal`);
  if (out.length === 0) throw new Error(`cannot list Settings' openable addresses: ${SCREENS_FILE}'s SCREEN_CHUNKS is empty: add every Settings screen's loader (SETTINGS_TABS)`);
  return out;
}

/** The Settings frame and each screen or chunk it loads later, measured by everything it loads when it opens: its
    entry chunk and static imports, plus every import() made on mount (every dynamic import unless marked user-action;
    an `on-open: one-of <group>` group counts its largest member, not the sum), recursively, each file counted once.
    Each screen is measured at every openable address the frame's router and Kit's pages give it: its plain address,
    every section and item address, every account provider tab and the merge-queue project form. A user-action chunk
    listed for an address is added to that address's open closure (and only that address's). Throws when a marker,
    registry entry, test, openable address or route form is unknown, unregistered, stale or cannot be listed (fails
    closed). Absent when the build's manifest has no chunk graph or no Settings frame chunk. `sourceRoot` is where the
    sources live (the repo root by default). */
export async function measureSettings(dist: string, sourceRoot = process.cwd()): Promise<SettingsLoad | null> {
  const manifest = join(dist, "assets", "sova-chunks.json");
  if (!existsSync(manifest)) return null;
  const graph = (JSON.parse(readFileSync(manifest, "utf8")) as { graph?: Record<string, ChunkNode> }).graph;
  if (!graph) return null;
  const root = Object.keys(graph).find((f) => graph[f]!.module === SETTINGS_FRAME_MODULE);
  if (!root) return null;
  const sizes = new Map<string, number>();
  const gz = (file: string) => {
    let n = sizes.get(file);
    if (n === undefined) sizes.set(file, (n = gzipSync(readFileSync(join(dist, file.replace(/^\//, ""))), { level: 9 }).length));
    return n;
  };
  /** A chunk, every chunk it statically imports, and their CSS, less what `have` already holds. */
  const closure = (start: string, have: ReadonlySet<string>): string[] => {
    const out = new Set<string>();
    const visit = (file: string) => {
      if (out.has(file) || have.has(file)) return;
      out.add(file);
      const node = graph[file];
      for (const css of node?.css ?? []) if (!have.has(css)) out.add(css);
      for (const next of node?.imports ?? []) visit(next);
    };
    visit(start);
    return [...out].sort();
  };
  const cost = (name: string, files: string[]): ChunkCost => ({ name, files, gzip: files.reduce((n, f) => n + gz(f), 0) });
  const first = new Set(firstLoadFiles(dist));
  const frameFiles = closure(root, first);
  const loaded = new Set([...first, ...frameFiles]);
  const moduleChunks = moduleChunksOf(graph);
  const rulingProblems = screenRulingProblems();
  if (rulingProblems.length) throw new Error(rulingProblems.join("; "));
  const scan = scanDynamic(graph, moduleChunks, sourceRoot);
  const problems = [...scan.problems, ...findIndexFormProblems(graph, first)];
  validateOnOpenGroups(scan, sourceRoot, problems);
  checkUserActionRegistry(scan, sourceRoot, problems);
  const hasPages = existsSync(join(sourceRoot, KIT_PAGES_FILE));
  const screens = screenEntryModules(sourceRoot, moduleChunks);
  if (screens === null && hasPages) {
    throw new Error(`cannot list Settings' openable addresses: ${SCREENS_FILE} is missing while ${KIT_PAGES_FILE} exists: add every screen's loader in SCREEN_CHUNKS`);
  }
  const isRepoRoot = resolve(sourceRoot) === resolve(import.meta.dirname, "..");
  const addressOpts = { accounts: ACCOUNT_TABS };
  const qualified = screens ? screenQualifiedAddresses(addressOpts) : [];
  const pages = screens ? await loadKitPages(sourceRoot, screens.map((s) => s.screen)) : null;
  const addressesByScreen = new Map<string, ScreenAddress[]>();
  if (screens && pages) {
    const names = new Set(screens.map((s) => s.screen));
    for (const s of names) {
      if (!(SCREENS as readonly string[]).includes(s)) {
        throw new Error(`cannot list Settings' openable addresses: ${SCREENS_FILE}'s SCREEN_CHUNKS names "${s}", which is not one of SETTINGS_TABS (${SCREENS.join(", ")})`);
      }
    }
    const pageKeys = Object.keys(pages);
    for (const p of pageKeys) {
      if (!(SCREENS as readonly string[]).includes(p)) throw new Error(`cannot list Settings' openable addresses: ${KIT_PAGES_FILE} has a page for "${p}", which is not one of SETTINGS_TABS`);
      if (!names.has(p)) {
        throw new Error(`cannot list the openable addresses of screen "${p}": ${KIT_PAGES_FILE} has its page, but ${SCREENS_FILE}'s SCREEN_CHUNKS has no entry for it: add its screen loader`);
      }
    }
    if (isRepoRoot || pageKeys.length >= SCREENS.length) {
      const missingPages = SCREENS.filter((s) => !pageKeys.includes(s));
      if (missingPages.length) throw new Error(`cannot list Settings' openable addresses: ${KIT_PAGES_FILE} is missing screen(s) ${missingPages.join(", ")} (every one of SETTINGS_TABS needs its page)`);
      const missingScreens = SCREENS.filter((s) => !names.has(s));
      if (missingScreens.length) throw new Error(`cannot list the openable addresses of screen(s) ${missingScreens.join(", ")}: ${SCREENS_FILE}'s SCREEN_CHUNKS has no entry (every one of SETTINGS_TABS needs its screen loader)`);
    }
    for (const entry of screens) addressesByScreen.set(entry.screen, openableAddressesOf(entry.screen, pages, qualified, addressOpts));
  }
  const dynamicRoots = [...new Set(frameFiles.flatMap((f) => graph[f]?.dynamic ?? []))].filter((f) => !loaded.has(f) && graph[f]);
  const assigned = new Set<string>();
  const groups: { name: string; screen?: string; roots: string[] }[] = [];
  if (screens) {
    for (const entry of screens) {
      const roots = entry.chunks.filter((f) => dynamicRoots.includes(f));
      if (roots.length === 0) {
        throw new Error(`cannot list the openable addresses of screen "${entry.screen}": its screen loader's chunks (${entry.chunks.join(", ")}) are not among the Settings frame's later chunks (the build's chunk graph does not load them later)`);
      }
      const head = roots[0]!;
      groups.push({ name: graph[head]?.module ?? head, screen: entry.screen, roots });
      for (const rootFile of roots) assigned.add(rootFile);
    }
  }
  for (const rootFile of dynamicRoots) if (!assigned.has(rootFile)) groups.push({ name: graph[rootFile]?.module ?? rootFile, roots: [rootFile] });
  // Every chunk a screen can reach (static or dynamic) ties each marked user-action import to its screen.
  const reachableByScreen = new Map<string, Set<string>>();
  if (screens) {
    for (const g of groups) {
      if (!g.screen) continue;
      const seen = new Set<string>();
      const visit = (f: string) => {
        if (seen.has(f) || loaded.has(f)) return;
        seen.add(f);
        const node = graph[f];
        for (const next of node?.imports ?? []) visit(next);
        for (const next of node?.dynamic ?? []) visit(next);
      };
      for (const r of g.roots) visit(r);
      reachableByScreen.set(g.screen, seen);
    }
  }
  const screened = screens ? screens.map((s) => s.screen) : null;
  const validAddresses = checkUserActionAddresses({ scan, screened, addressesByScreen, reachableByScreen, problems });
  await checkGeneratedProofs({ scan, sourceRoot, addressesByScreen, problems });
  if (problems.length) throw new Error(problems.join("; "));
  const userActionAddresses = new Map<string, Map<string, Set<string>>>();
  for (const [key, addresses] of validAddresses) {
    if (addresses.length === 0) continue;
    const entry = scan.marked.get(key)!;
    for (const chunk of entry.chunks) {
      for (const target of entry.targets) {
        let byTarget = userActionAddresses.get(chunk);
        if (!byTarget) userActionAddresses.set(chunk, (byTarget = new Map()));
        let set = byTarget.get(target);
        if (!set) byTarget.set(target, (set = new Set()));
        for (const a of addresses) set.add(a);
      }
    }
  }
  /** A screen's open closure from these chunks: static imports, unmarked import()s, each marked user-action import
      whose registry entry lists `address` (never on the plain screen open, where `address` is null), and each
      on-open one-of group's largest member (with its own static and on-mount closure), recursively, each file once. */
  const openFiles = (starts: readonly string[], activeGroups: ReadonlySet<string> = new Set(), have: ReadonlySet<string> = loaded, address: string | null = null): string[] => {
    const files = new Set<string>();
    const chunks = new Set<string>();
    const groupCandidates = new Map<string, Set<string>>();
    const visit = (file: string) => {
      if (chunks.has(file) || have.has(file)) return;
      chunks.add(file);
      files.add(file);
      const node = graph[file];
      if (!node) return;
      for (const css of node.css ?? []) if (!have.has(css)) files.add(css);
      for (const next of node.imports ?? []) visit(next);
      const onAction = scan.userActionTargets.get(file);
      const groupMap = scan.oneOf.get(file);
      for (const next of node.dynamic ?? []) {
        if (onAction?.has(next)) {
          const addrs = userActionAddresses.get(file)?.get(next);
          if (address === null || !addrs?.has(address)) continue;
          visit(next);
          continue;
        }
        const group = groupMap?.get(next);
        if (group && !activeGroups.has(group)) {
          let set = groupCandidates.get(group);
          if (!set) groupCandidates.set(group, (set = new Set()));
          set.add(next);
        } else visit(next);
      }
    };
    for (const start of starts) visit(start);
    for (const [group, candidates] of groupCandidates) {
      if (activeGroups.has(group)) continue;
      const nextActive = new Set([...activeGroups, group]);
      let bestFiles: string[] | null = null;
      let bestGzip = -1;
      let bestTarget = "";
      for (const target of [...candidates].sort()) {
        // The member adds only what is not already counted: its static import back to the entry chunk must not
        // walk the entry chunk's own imports and on-open groups again (that would count every member).
        const memberFiles = openFiles([target], nextActive, new Set([...have, ...chunks, ...files]), address);
        const memberGzip = memberFiles.reduce((n, f) => n + gz(f), 0);
        if (memberGzip > bestGzip || (memberGzip === bestGzip && target < bestTarget)) {
          bestGzip = memberGzip;
          bestFiles = memberFiles;
          bestTarget = target;
        }
      }
      for (const file of bestFiles ?? []) files.add(file);
    }
    return [...files].sort();
  };
  const later: LaterCost[] = groups
    .map(({ name, screen, roots }): LaterCost => {
      const entryFiles = [...new Set(roots.flatMap((r) => closure(r, loaded)))].sort();
      const baseFiles = openFiles(roots);
      const entrySet = new Set(entryFiles);
      const entry = cost(name, entryFiles);
      const onMount = cost(name, baseFiles.filter((file) => !entrySet.has(file)));
      let addresses: AddressCost[] | undefined;
      if (screen && addressesByScreen.has(screen)) {
        addresses = addressesByScreen.get(screen)!.map((a): AddressCost => {
          const files = a.kind === "screen" ? baseFiles : openFiles(roots, new Set(), loaded, a.address);
          const addressOnMount = cost(name, files.filter((file) => !entrySet.has(file)));
          return { name, files, gzip: entry.gzip + addressOnMount.gzip, address: a.address, kind: a.kind, ...(a.id !== undefined ? { id: a.id } : {}), entry, onMount: addressOnMount };
        });
      }
      return { name, ...(screen ? { screen } : {}), files: baseFiles, gzip: entry.gzip + onMount.gzip, entry, onMount, ...(addresses ? { addresses } : {}) };
    })
    .sort((a, b) => b.gzip - a.gzip);
  // Every address listed for a user-action import must reach the marked chunk in that address's own open closure.
  const costByAddress = new Map<string, CostAddress>();
  for (const c of later) for (const a of c.addresses ?? []) if (c.screen) costByAddress.set(a.address, { ...a, screen: c.screen });
  for (const [key, addresses] of validAddresses) {
    const entry = scan.marked.get(key)!;
    if (addresses.length === 0) continue;
    for (const address of addresses) {
      const c = costByAddress.get(address);
      if (!c) {
        problems.push(`user-action import "${key}" lists address "${address}", but no measured screen has an open closure at it: fix the address or remove it from ${USER_ACTION_IMPORTS_FILE}`);
        continue;
      }
      const missing = [...entry.targets].filter((t) => !c.files.includes(t)).sort();
      if (missing.length) {
        problems.push(`user-action import "${key}" lists address "${address}", but that address's open closure never reaches its marked chunk (${missing.join(", ")}): the address does not mount the chunk at mount; remove it from ${USER_ACTION_IMPORTS_FILE} or point it at the address that mounts it`);
      }
    }
  }
  if (problems.length) throw new Error(problems.join("; "));
  return { frame: cost(SETTINGS_FRAME_MODULE, frameFiles), later };
}

/** Every measured load over its limit: the frame, each later chunk that is no screen, and every openable address of a
    screen (the plain open and each section, part route, account tab and project form must each fit the screen's
    limit). Empty when everything fits. */
export function settingsLimitProblems(load: SettingsLoad): string[] {
  const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`;
  const kb1 = (n: number) => `${(n / 1024).toFixed(1)} KB`;
  const problems: string[] = [];
  if (load.frame.gzip > SETTINGS_FRAME_LIMIT) {
    problems.push(`the Settings frame is ${kb1(load.frame.gzip)} gzipped, over its ${kb(SETTINGS_FRAME_LIMIT)} limit: ${load.frame.files.join(", ")}. Load what it gained with the screen or the find box that needs it.`);
  }
  for (const c of load.later) {
    const limit = laterLimitFor({ name: c.name, screen: c.screen });
    if (c.screen && c.addresses?.length) {
      for (const a of c.addresses) {
        if (a.gzip <= limit) continue;
        const what = a.kind === "screen" ? `screen ${c.screen}'s open load` : `screen ${c.screen} at ${a.address}`;
        const fix = a.kind === "screen" ? "Move code off the screen's open path." : `Load what ${a.address} mounts on a user action, or move code off the open path.`;
        problems.push(`${what} is ${kb1(a.gzip)} gzipped, over the ${kb(limit)} limit for screen ${c.screen} (${kb1(a.entry.gzip)} entry + ${kb1(a.onMount.gzip)} on mount): ${a.files.join(", ")}. ${fix}`);
      }
    } else if (c.gzip > limit) {
      const what = c.name === SETTINGS_FIND_MODULE ? "the find box's index" : "a chunk the Settings frame loads later";
      problems.push(`${c.name}'s open load is ${kb1(c.gzip)} gzipped, over the ${kb(limit)} limit for ${what}: ${c.files.join(", ")}.`);
    }
  }
  return problems;
}

/** The find box's fact readers that ride in the Settings frame's static closure: the frame chunk and what it imports,
    never a chunk it loads later by import(). Empty when the frame keeps the readers lazy. */
export function findFactsInFrame(dist: string): string[] {
  const manifest = join(dist, "assets", "sova-chunks.json");
  if (!existsSync(manifest)) return [];
  const graph = (JSON.parse(readFileSync(manifest, "utf8")) as { graph?: Record<string, ChunkNode> }).graph;
  if (!graph) return [];
  const root = Object.keys(graph).find((f) => graph[f]!.module === SETTINGS_FRAME_MODULE);
  if (!root) return [];
  const seen = new Set<string>();
  const found = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const node = graph[file];
    if (!node) return;
    for (const module of [node.module, ...(node.modules ?? [])]) if (module === FIND_FACTS_MODULE) found.add(FIND_FACTS_MODULE);
    for (const next of node.imports) visit(next);
  };
  visit(root);
  return [...found];
}

/** The find box's index chunk and every chunk it statically imports: none may hold a module under
    src/components/form/ (the Kit page/rows/editor), so opening find never loads Kit page code. */
export function findIndexFormProblems(
  graph: Readonly<Record<string, { module: string | null; modules?: readonly string[]; imports: readonly string[] }>>,
  alreadyLoaded: ReadonlySet<string> = new Set(),
): string[] {
  const root = Object.keys(graph).find((f) => graph[f]!.module === SETTINGS_FIND_MODULE);
  if (!root) return [];
  const seen = new Set<string>();
  const found = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file) || alreadyLoaded.has(file)) return;
    seen.add(file);
    const node = graph[file];
    if (!node) return;
    for (const module of [node.module, ...(node.modules ?? [])]) {
      if (module && module.startsWith("src/components/form/")) found.add(module);
    }
    for (const next of node.imports) visit(next);
  };
  visit(root);
  if (found.size === 0) return [];
  return [`the find box's index chunk (${root}) statically loads Settings form-kit module(s) ${[...found].sort().join(", ")}: the find index must not load Kit page or component code`];
}

/** The typing fixture (server/typing-fixture/) is test-only: it must never ride in the app's build, behind a flag
    or not. Answers the production build's chunk modules and asset files that hold it: any module under
    server/typing-fixture/ (whether the chunk is named for it or folded into another chunk), a module named for it,
    or its mount marker. */
export function fixtureInBuild(dist: string): string[] {
  const found = new Set<string>();
  const manifest = join(dist, "assets", "sova-chunks.json");
  if (existsSync(manifest)) {
    const graph = (JSON.parse(readFileSync(manifest, "utf8")) as { graph?: Record<string, ChunkNode> }).graph;
    for (const node of Object.values(graph ?? {})) {
      if (!node) continue;
      for (const module of [node.module, ...(node.modules ?? [])]) {
        if (typeof module !== "string") continue;
        if (module.startsWith("server/typing-fixture/") || /typing[-_]?fixture/i.test(module)) found.add(module);
      }
    }
  }
  const assets = join(dist, "assets");
  if (existsSync(assets)) {
    for (const file of readdirSync(assets)) {
      if (!file.endsWith(".js")) continue;
      if (/__typingFixture/.test(readFileSync(join(assets, file), "utf8"))) found.add(`/assets/${file}`);
    }
  }
  return [...found].sort();
}

const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dist = resolve(process.argv[2] ?? join(import.meta.dirname, "..", "dist"));
  const load = measureFirstLoad(dist);
  console.log(`first load: ${load.files.length} files · ${kb(load.raw)} raw · ${kb(load.gzip)} gzipped`);
  for (const f of load.files) console.log(`  ${f.file} · ${kb(f.raw)} raw · ${kb(f.gzip)} gzipped`);
  let over = false;
  if (load.gzip > FIRST_LOAD_LIMIT) {
    console.error(`bundle-size: the first load is ${kb(load.gzip)} gzipped, over the ${kb(FIRST_LOAD_LIMIT)} limit. Move the new code off the first path or raise the limit in scripts/bundle-size.ts with the reason.`);
    over = true;
  }
  let settings: SettingsLoad | null = null;
  let settingsFailed = false;
  try {
    settings = await measureSettings(dist);
  } catch (err) {
    console.error(`bundle-size: ${err instanceof Error ? err.message : String(err)}`);
    over = true;
    settingsFailed = true;
  }
  if (!settings) {
    if (!settingsFailed) console.error(`bundle-size: the build names no Settings frame chunk (${SETTINGS_FRAME_MODULE} in assets/sova-chunks.json's graph), so its size can't be checked.`);
    over = true;
  } else {
    const kb1 = (n: number) => `${(n / 1024).toFixed(1)} KB`;
    console.log(`settings frame: ${kb1(settings.frame.gzip)} gzipped (limit ${kb(SETTINGS_FRAME_LIMIT)}) · ${settings.frame.files.length} files`);
    for (const c of settings.later) {
      console.log(`  later: ${c.screen ? `${c.screen} · ` : ""}${c.name} · ${kb1(c.gzip)} gzipped (${kb1(c.entry.gzip)} entry + ${kb1(c.onMount.gzip)} on mount)`);
      for (const a of c.addresses ?? []) {
        console.log(`    address: ${c.screen ? `${c.screen} → ` : ""}${a.address} · ${kb1(a.gzip)} gzipped (${kb1(a.entry.gzip)} entry + ${kb1(a.onMount.gzip)} on mount) · ${a.files.length} files`);
      }
    }
    for (const problem of settingsLimitProblems(settings)) {
      console.error(`bundle-size: ${problem}`);
      over = true;
    }
  }
  const readers = findFactsInFrame(dist);
  if (readers.length) {
    console.error(`bundle-size: the Settings frame's chunk holds the find box's fact readers (${readers.join(", ")}): load find-facts.ts lazily so each screen's new probe-fact reader stays out of the frame chunk.`);
    over = true;
  }
  const fixtures = fixtureInBuild(dist);
  if (fixtures.length) {
    console.error(`bundle-size: the typing fixture is test-only, but the production build holds it (${fixtures.join(", ")}): keep server/typing-fixture/ out of the app's import graph.`);
    over = true;
  }
  if (over) process.exit(1);
}
