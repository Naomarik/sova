// Settings → Mesh's host name and front door reach the page through one client source (rule R4, the 5 `page × module`
// places on mesh.host-name, plus the Mesh page's front door card): src/lib/mesh.ts's mesh state (meshState, filled by
// fetchMesh over GET /api/mesh) and its readers selfName/selfNameOf/selfLabel/hostLabel; the front door through
// src/lib/mesh-front-door.ts yourFrontDoor over that same state. The pages and helpers that show them
// (MeshView.tsx, MeshHostMenu.tsx, App.tsx, links.ts) never pick the name out of a mesh answer themselves: the scan
// here refuses `.self.label` / `.self.hostname` outside src/lib/mesh.ts. The client state's follow of a save is proven
// once in src/lib/mesh-page-open.browser.test.ts; src/lib/mesh-details.ts keeps its own read of a host's Front door row
// (GET /api/mesh/details) and stays a named pending place.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "..", "..");
const SOURCE = "src/lib/mesh.ts";
const READERS: Record<string, { path: string; imports: string[] }> = {
  "src/components/MeshView.tsx": { path: "src/components/MeshView.tsx", imports: ["selfName", "selfLabel", "selfHostName"] },
  "src/components/MeshHostMenu.tsx": { path: "src/components/MeshHostMenu.tsx", imports: ["selfLabel"] },
  "src/App.tsx": { path: "src/App.tsx", imports: ["selfName"] },
  "src/lib/links.ts": { path: "src/lib/links.ts", imports: ["selfNameOf"] },
};

const readsSelfName = (text: string): string[] => [...text.matchAll(/\.self(?:\?\.|\.)(?:label|hostname)\b/g)].map((m) => m[0]);

test("the scan reads the forms it must refuse", () => {
  for (const s of ["answer.self.label", "s().self.hostname", "mesh?.self.label", "state()?.self?.label"]) assert.equal(readsSelfName(s).length, 1, s);
  for (const s of ["selfLabel()", "selfName(state())", "selfNameOf(mesh)", "state()?.self.id", "selfHostName(state())"]) assert.equal(readsSelfName(s).length, 0, s);
});

test("the host name is read only through src/lib/mesh.ts's client source", () => {
  const source = readFileSync(join(ROOT, SOURCE), "utf8");
  for (const name of ["selfNameOf", "selfName", "selfLabel"]) assert.match(source, new RegExp(`export const ${name}\\b`), `${SOURCE} exports ${name}`);
  const offenders: string[] = [];
  for (const [path, r] of Object.entries(READERS)) {
    const text = readFileSync(join(ROOT, r.path), "utf8");
    if (readsSelfName(text).length) offenders.push(`${path}: ${readsSelfName(text).join(", ")}`);
    const spec = path.startsWith("src/lib/") ? "./mesh" : path.startsWith("src/components/") ? "../lib/mesh" : "./lib/mesh";
    if (!text.includes(`from "${spec}"`)) offenders.push(`${path}: does not import the mesh client source`);
    for (const name of r.imports) assert.ok(text.includes(name), `${path} uses ${name}`);
  }
  assert.deepEqual(offenders, [], "read this host's name through src/lib/mesh.ts (selfLabel/selfName/selfNameOf), never out of a mesh answer");
});

test("the Mesh page's front door is read only through src/lib/mesh-front-door.ts over the mesh state", () => {
  const page = readFileSync(join(ROOT, "src/components/MeshView.tsx"), "utf8");
  assert.match(page, /yourFrontDoor\(state\(\)\)/, "the Front door card reads yourFrontDoor over the page's mesh state");
  assert.ok(!/\bstate\(\)\??\.frontDoor\b/.test(page), "the page never picks frontDoor out of the state itself");
  const dir = readFileSync(join(ROOT, "src/lib/mesh-front-door.ts"), "utf8");
  assert.match(dir, /export const yourFrontDoor = \(state: Pick<MeshInfoView, "frontDoor"> \| null \| undefined\): string \| null => state\?\.frontDoor \?\? null;/);
});
