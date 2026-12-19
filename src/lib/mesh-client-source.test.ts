// Settings → Mesh's host name and front door reach the page through one client source (rule R4, the 5 `page × module`
// places on mesh.host-name, plus the Mesh page's front door card): src/lib/mesh.ts's mesh state (meshState, filled by
// fetchMesh over GET /api/mesh) and its readers selfName/selfNameOf/selfLabel/selfHostName; the front door through
// src/lib/mesh-front-door.ts yourFrontDoor over that same state. The rule, not a list: every product file under src/
// is scanned. Reading `.self.label` / `.self.hostname` outside src/lib/mesh.ts, or `.frontDoor` outside
// src/lib/mesh-front-door.ts, fails unless the file is named here with why (its own answer, never the page's state).
// The client state's follow of a save is proven once in src/lib/mesh-page-open.browser.test.ts (Solid's reactive
// build); src/lib/mesh-details.ts keeps its own read of a host's Front door row (GET /api/mesh/details) and stays a
// named pending place.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "..", "..");
const SRC = join(ROOT, "src");
const SOURCE = "src/lib/mesh.ts";
const DOOR_SOURCE = "src/lib/mesh-front-door.ts";

/** Every product source file under src/ (never a test or test helper). */
const productFiles = (dir = SRC): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return productFiles(p);
    return /\.tsx?$/.test(e.name) && !/\.test\.(?:helper\.)?(?:ts|tsx)$/.test(e.name) ? [p] : [];
  });
const rel = (p: string): string => relative(ROOT, p).replace(/\\/g, "/");

const readsSelfName = (text: string): string[] => [...text.matchAll(/\.self(?:\?\.|\.)(?:label|hostname)\b/g)].map((m) => m[0]);
const readsFrontDoor = (text: string): string[] => [...text.matchAll(/\.frontDoor\b/g)].map((m) => m[0]);

/** Product files allowed to read the host name themselves, each with why. None: every reader goes through mesh.ts. */
const ALLOW_SELF: Readonly<Record<string, string>> = {};

/** Product files allowed to read a front door themselves, each with why. */
const ALLOW_DOOR: Readonly<Record<string, string>> = {
  "src/components/MeshView.tsx": "only its prop `props.frontDoor`, which the card is handed from yourFrontDoor(state())",
  "src/lib/settings-forms/mesh.ts": "the Settings form's own GET/PUT /api/mesh/settings answer (its setting's value), never the page's mesh state",
  "src/lib/mesh-details.ts": "a host's details row reads GET /api/mesh/details on its own: a pending place named in server/settings-proof/pending/mesh.json",
};

test("the scans read the forms they must refuse", () => {
  for (const s of ["answer.self.label", "s().self.hostname", "mesh?.self.label", "state()?.self?.label"]) assert.equal(readsSelfName(s).length, 1, s);
  for (const s of ["selfLabel()", "selfName(state())", "selfNameOf(mesh)", "state()?.self.id", "selfHostName(state())"]) assert.equal(readsSelfName(s).length, 0, s);
  for (const s of ["state()?.frontDoor", "mesh.frontDoor", "info.frontDoor"]) assert.equal(readsFrontDoor(s).length, 1, s);
  for (const s of ["yourFrontDoor(state())", "frontDoor()", "frontDoorExclude"]) assert.equal(readsFrontDoor(s).length, 0, s);
});

test("the host name is read only through src/lib/mesh.ts's client source across the whole client tree", () => {
  const source = readFileSync(join(ROOT, SOURCE), "utf8");
  for (const name of ["selfNameOf", "selfName", "selfLabel"]) assert.match(source, new RegExp(`export (?:const ${name}\\b|\\{[^}]*\\b${name}\\b[^}]*\\})`), `${SOURCE} exports ${name}`);
  const offenders: string[] = [];
  for (const file of productFiles()) {
    const path = rel(file);
    if (path === SOURCE) continue;
    const hits = readsSelfName(readFileSync(file, "utf8"));
    if (hits.length && !(path in ALLOW_SELF)) offenders.push(`${path}: ${hits.join(", ")}`);
  }
  assert.deepEqual(offenders, [], "read this host's name through src/lib/mesh.ts (selfLabel/selfName/selfNameOf), never out of a mesh answer; allow-list a file only with its why");
  // The places that show this host's name use those readers, not a copy of their logic.
  const READERS: Record<string, string[]> = {
    "src/components/MeshView.tsx": ["selfName", "selfLabel", "selfHostName"],
    "src/components/MeshHostMenu.tsx": ["selfLabel"],
    "src/App.tsx": ["selfName"],
    "src/lib/links.ts": ["selfNameOf"],
    "src/lib/mesh-resync.ts": ["selfNameOf"],
  };
  for (const [path, names] of Object.entries(READERS)) {
    const text = readFileSync(join(ROOT, path), "utf8");
    for (const name of names) assert.ok(text.includes(name), `${path} uses ${name}`);
  }
});

test("the front door is read only through src/lib/mesh-front-door.ts over the mesh state across the whole client tree", () => {
  const doorSource = readFileSync(join(ROOT, DOOR_SOURCE), "utf8");
  assert.match(doorSource, /export const yourFrontDoor\b/, `${DOOR_SOURCE} exports yourFrontDoor`);
  const offenders: string[] = [];
  for (const file of productFiles()) {
    const path = rel(file);
    if (path === DOOR_SOURCE) continue;
    const hits = readsFrontDoor(readFileSync(file, "utf8"));
    if (hits.length && !(path in ALLOW_DOOR)) offenders.push(`${path}: ${hits.join(", ")}`);
  }
  assert.deepEqual(offenders, [], "read the front door through src/lib/mesh-front-door.ts (yourFrontDoor), never out of a mesh answer; allow-list a file only with its why");
  const page = readFileSync(join(ROOT, "src/components/MeshView.tsx"), "utf8");
  assert.match(page, /yourFrontDoor\(state\(\)\)/, "the Front door card reads yourFrontDoor over the page's mesh state");
  assert.ok(!/\bstate\(\)\??\.frontDoor\b/.test(page), "the page never picks frontDoor out of the state itself");
});
