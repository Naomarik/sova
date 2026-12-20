import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { needsBuild, needsInstall, needsRestart, onlyVersionBumped, restartPlan, SERVER_SRC_IMPORTS } from "./restart-paths";
import { runtimeSpecifiers, serverImportedSrc } from "./restart-paths-walk";
import * as readiness from "./merge-readiness";

const REPO = fileURLToPath(new URL("..", import.meta.url));

test("the src/ files the server loads are exactly the list: a new import of src/ fails here until it is listed", () => {
  const walked = serverImportedSrc(REPO);
  assert.ok(walked.includes("src/lib/message.ts") && walked.includes("src/lib/summary-diff.ts"), "the walk reaches the known imports");
  assert.ok(!walked.includes("src/components/form/page.tsx"), "the test-only typing fixture's imports are not the server's (server/typing-fixture/)");
  assert.deepEqual(walked.filter((f) => !SERVER_SRC_IMPORTS.includes(f)), [], "server-imported src/ files missing from SERVER_SRC_IMPORTS (server/restart-paths.ts)");
  assert.deepEqual(SERVER_SRC_IMPORTS.filter((f) => !walked.includes(f)), [], "SERVER_SRC_IMPORTS lists files the server no longer loads");
  assert.deepEqual([...SERVER_SRC_IMPORTS], [...SERVER_SRC_IMPORTS].sort(), "kept sorted");
});

test("the walk reads runtime imports only: type-only ones are left out, a src/ file's lazy View with them", () => {
  const text = [
    'import type { A } from "./a";',
    'import { b } from "./b";',
    'export type { C } from "./c";',
    'export { d } from "./d";',
    'import "./e";',
    'const f = () => import("./f");',
    'import {\n  g,\n  h,\n} from "./g";',
    '// import { z } from "./z";',
    'import { x } from "node:fs";',
  ].join("\n");
  assert.deepEqual(runtimeSpecifiers(text).sort(), ["./b", "./d", "./e", "./f", "./g"]);
  assert.deepEqual(runtimeSpecifiers(text, false).sort(), ["./b", "./d", "./e", "./g"]);
});

test("comments are stripped in one pass: a /* in a // comment hides nothing, a // in a block comment or a string invents nothing", () => {
  assert.deepEqual(runtimeSpecifiers('// the /api/insights/* payloads\nimport { a } from "./a";\n/* end */ import { b } from "./b";'), ["./a", "./b"], "a /* inside a // comment");
  assert.deepEqual(runtimeSpecifiers('import { a } from "./a//b";\nimport "./c/*d";\nimport { e } from "./e"; // */'), ["./a//b", "./e", "./c/*d"], "// and /* inside specifier strings");
  assert.deepEqual(runtimeSpecifiers('/* see https://x.y // not a line comment\n */ import { a } from "./a";'), ["./a"], "a // inside a block comment");
  assert.deepEqual(runtimeSpecifiers('/* import { z } from "./z"; */\nconst s = "/*";\nimport { a } from "./a";\nconst t = `${"`"} /* ${1}`;\nimport { b } from "./b";'), ["./a", "./b"], "a /* in strings and templates");
  assert.deepEqual(runtimeSpecifiers('const r = /\\/\\*[\\s\\S]*?\\*\\//g; const q = /[\'"]/;\nimport { a } from "./a";\nconst x = 4 / 2; // */\nimport { b } from "./b";'), ["./a", "./b"], "regex literals and division");
});

test("the walk follows a src/ file whose // comment holds a /*: insights.ts's own imports are in", () => {
  const walked = serverImportedSrc(REPO);
  for (const f of ["src/lib/insights.ts", "src/lib/claude-login-groups.ts", "src/lib/workers.ts", "src/lib/ollama-usage.ts"]) assert.ok(walked.includes(f), f);
});

test("needsRestart: server code, shared, pi-config, migrations, the server's src/ imports, the packages and the toolchain", () => {
  for (const f of ["server/index.ts", "shared/protocol.ts", "pi-config/extensions/mode/align.ts", "migrations/system-playbooks-old-paths/index.mjs", "migrations/manifest.json", "src/lib/message.ts", "src/lib/tool-diff-stats.ts", "src/lib/summary-diff.ts", "src/lib/mesh-resync.ts", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "mise.toml"])
    assert.equal(needsRestart(f), true, f);
  for (const f of ["src/app.tsx", "src/components/Sidebar.tsx", "src/lib/message.test.ts", "server/README.md", "pi-config/extensions/mode/spec-mode.md", "server/attention.test.ts", "server/x.integration.test.ts", ".sova/spec/manifest.json", "docs/commands.md", "index.html", "migrations/README.md"])
    assert.equal(needsRestart(f), false, f);
  assert.equal(readiness.needsRestart, needsRestart, "merge-readiness reads the same rule");
});

test("the test-only typing fixture is no server code: its files need neither restart nor build", () => {
  const fixture = ["server/typing-fixture/entry.tsx", "server/typing-fixture/Fixture.tsx", "server/typing-fixture/data.ts"];
  for (const f of fixture) {
    assert.equal(needsRestart(f), false, f);
    assert.equal(needsBuild(f), false, f);
  }
  assert.equal(restartPlan(fixture).action, "nothing");
  // Real code in a fixture-looking name still counts.
  assert.equal(needsRestart("server/typing-fixture.ts"), true);
});

test("§chat.merge-queue/sova-restart: a test helper (*.test.helper.*) is a test, so a landing of helpers alone restarts and builds nothing", () => {
  const helpers = ["server/settings-proof/engine.test.helper.ts", "shared/settings/x.test.helper.ts", "pi-config/extensions/mode/x.test.helper.mjs", "migrations/x/y.test.helper.ts"];
  for (const f of helpers) {
    assert.equal(needsRestart(f), false, f);
    assert.equal(needsBuild(f), false, f);
  }
  assert.equal(restartPlan(helpers).action, "nothing");
  // The real code beside them still counts: the rule reads the name's last parts, not "test" anywhere in the path.
  for (const f of ["server/test-groups.ts", "shared/test-helper.ts", "server/settings-proof/engine.ts"]) assert.equal(needsRestart(f), true, f);
});

test("needsInstall and needsBuild", () => {
  for (const f of ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "mise.toml"]) assert.equal(needsInstall(f), true, f);
  assert.equal(needsInstall("server/index.ts"), false);
  for (const f of ["src/app.tsx", "public/icon.svg", "index.html", "vite.config.ts", "tsconfig.json", "shared/protocol.ts"]) assert.equal(needsBuild(f), true, f);
  for (const f of ["README.md", "src/lib/format.test.ts", "docs/x.md", ".sova/playbooks/merge-queue/PLAYBOOK.md"]) assert.equal(needsBuild(f), false, f);
});

test("restartPlan: a restart wins over a page build; the install rides along; docs alone owe nothing", () => {
  assert.deepEqual(restartPlan(["src/app.tsx", "server/app.ts"]), { action: "restart", install: false, restart: ["server/app.ts"], build: ["src/app.tsx"] });
  assert.equal(restartPlan(["src/app.tsx"]).action, "build");
  assert.deepEqual(restartPlan(["pnpm-lock.yaml"]), { action: "restart", install: true, restart: ["pnpm-lock.yaml"], build: [] });
  assert.equal(restartPlan(["README.md", "server/x.test.ts"]).action, "nothing");
  assert.equal(restartPlan([]).action, "nothing");
});

test("onlyVersionBumped: the top-level version alone; anything else, or bad JSON, is a real change", () => {
  assert.equal(onlyVersionBumped('{"name":"x","version":"1.0.0"}', '{"version":"1.1.0","name":"x"}'), true, "where version sits doesn't matter");
  assert.equal(onlyVersionBumped('{"name":"x","version":"1.0.0"}', '{"name":"x","version":"1.1.0"}'), true);
  assert.equal(onlyVersionBumped('{"version":"1","dependencies":{"a":"1"}}', '{"version":"2","dependencies":{"a":"2"}}'), false);
  assert.equal(onlyVersionBumped("{", "{}"), false);
  assert.deepEqual(restartPlan(["package.json", "CHANGELOG.md"], { versionOnly: ["package.json"] }), { action: "nothing", install: false, restart: [], build: [] });
});
