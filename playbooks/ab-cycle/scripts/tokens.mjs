#!/usr/bin/env node
// Each arm's prompt size, from its live test copy: a fresh default chat (the arm's mode and minor modes, the first test
// model) is sent one short prompt so its copy holds it, then its context view (GET /api/sessions/context-view) gives
// the tool definitions it declared and its system prompt by section. Counted as characters / 3:
//   tools   each tool as JSON {name, description, parameters}; web tools (Sova's search_web and read_link, or the
//           retired web-access add-on's web_search, fetch_content, get_search_content, source_check) also shown on their own
//   system  the mode text plus the prompt's other sections (preamble, tool list, rules, docs, working folder)
//   total   tools + system. Instruction files (AGENTS.md) and the skills listing are reported beside, never added.
// Web-access constant: the test copies don't load the retired web-access add-on (web_search, fetch_content,
// get_search_content, source_check), which a real default chat carried when the slim-tools campaign set its bar, and
// that bar counts it. The operator chose to add a constant for it, not to install it: when an arm's copy declared no web-access tool, `webAccessConst` (2,700
// tokens, those four tools in a real chat's context view) is added and `totalWithWeb` includes it; `total` stays what
// the copy carried. A copy that declares any web tool (a copy of Sova with its own Search and Read does) gets 0.
// Writes <campaign>/tokens.json (one entry per arm, merged with what is there).
//
//   node tokens.mjs <campaign> --round <n> [--arms B,C] [--timeout 120] [--no-measure]
//   --no-measure: open no chat; only re-derive webAccessConst and totalWithWeb on the entries already there
import { join } from "node:path";
import { args, campaign, die, readJson, sleep, sovaClient, writeJson } from "./lib.mjs";

const WEB = new Set(["search_web", "read_link", "web_search", "fetch_content", "get_search_content", "source_check"]);
const { pos, opt } = args();
if (!pos[0] || opt.round === undefined) die("usage: tokens.mjs <campaign> --round <n> [--arms B,C] [--timeout 120]", 3);
const K = campaign(pos[0]);
const arms = K.arms(Number(opt.round));
const ids = opt.arms ? String(opt.arms).split(",") : Object.keys(arms);
const m = K.models()[0];
const timeoutMs = 1000 * Number(opt.timeout ?? 120);
const t3 = (chars) => Math.round(chars / 3);
const WEB_ACCESS_CONST = 2700;
const WEB_ACCESS_NOTE = "The test copies don't load the retired web-access add-on; the campaign's bar counts its four tools (web_search, fetch_content, get_search_content, source_check), about 2,700 tokens in the context view of a real default chat of that time. Added as a constant (the operator's choice) when the copy declared none.";
/** An entry with the web-access constant and the total that includes it. */
function withWeb(v) {
  const c = v.web?.n ? 0 : WEB_ACCESS_CONST;
  return { ...v, webAccessConst: c, webAccessNote: WEB_ACCESS_NOTE, totalWithWeb: { tokens: v.total.tokens + c } };
}

async function measure(id) {
  const arm = arms[id] ?? die(`no arm ${id}`, 3);
  const sova = await sovaClient(arm);
  const s = await sova.post("/api/sessions", { cwd: arm.cwd });
  await sova.post("/api/sessions/configure", { path: s.path, model: m.model, ...(m.effort ? { thinking: m.effort } : {}), ...(arm.mode ? { mode: arm.mode } : {}), ...(arm.minorModes ? { minorModes: arm.minorModes } : {}) });
  await sova.post("/api/sessions/prompt", { path: s.path, text: "Reply with the one word: ok. Call no tool." });
  const t0 = Date.now();
  let view = null;
  while (Date.now() - t0 < timeoutMs) {
    await sleep(2000);
    const sum = await sova.get(`/api/sessions/summary?id=${encodeURIComponent(s.id)}`);
    if (sum.busy) continue;
    const v = await sova.get(`/api/sessions/context-view?path=${encodeURIComponent(s.path)}`);
    if (v.prompt && v.tools?.length) {
      view = v;
      break;
    }
  }
  if (!view) throw new Error(`arm ${id}: no held prompt within ${timeoutMs / 1000}s (session ${s.id})`);
  const perTool = view.tools.map((t) => {
    let d;
    try {
      d = JSON.parse(t.text);
    } catch {
      d = { name: t.label, description: t.text };
    }
    return { name: d.name ?? t.label, chars: JSON.stringify({ name: d.name ?? t.label, description: d.description ?? "", parameters: d.parameters ?? {} }).length };
  });
  const toolChars = perTool.reduce((a, t) => a + t.chars, 0);
  const webChars = perTool.filter((t) => WEB.has(t.name)).reduce((a, t) => a + t.chars, 0);
  const modeChars = view.mode?.text?.length ?? 0;
  const sectionChars = (view.rules ?? []).reduce((a, r) => a + (r.text?.length ?? 0), 0);
  const systemChars = modeChars + sectionChars;
  return {
    arm: id,
    label: arm.label ?? id,
    ref: arm.ref ?? null,
    session: s.id,
    at: new Date().toISOString(),
    tools: { n: perTool.length, chars: toolChars, tokens: t3(toolChars) },
    web: { n: perTool.filter((t) => WEB.has(t.name)).length, chars: webChars, tokens: t3(webChars) },
    system: { chars: systemChars, tokens: t3(systemChars), mode: t3(modeChars), sections: Object.fromEntries((view.rules ?? []).map((r) => [r.label, t3(r.text?.length ?? 0)])) },
    total: { chars: toolChars + systemChars, tokens: t3(toolChars + systemChars) },
    beside: { instructions: (view.instructions ?? []).reduce((a, i) => a + (i.tokens ?? 0), 0), skills: (view.skills ?? []).reduce((a, k) => a + (k.tokens ?? 0), 0), note: "Sova's own estimates, not added to total" },
    perTool: Object.fromEntries(perTool.map((t) => [t.name, t3(t.chars)])),
  };
}

const file = join(K.W, "tokens.json");
const out = readJson(file, {});
const got = opt["no-measure"] ? ids.filter((id) => out[id]).map((id) => ({ status: "fulfilled", value: out[id] })) : await Promise.allSettled(ids.map(measure));
if (opt["no-measure"]) ids.splice(0, ids.length, ...ids.filter((id) => out[id]));
let bad = 0;
got.forEach((g, i) => {
  if (g.status === "fulfilled") {
    const v = withWeb(g.value);
    out[ids[i]] = v;
    console.log(`${ids[i]} ${v.label}: tools ${v.tools.tokens} (${v.tools.n}; web ${v.web.tokens}), system ${v.system.tokens}, total ${v.total.tokens}, web-access constant ${v.webAccessConst}, total with it ${v.totalWithWeb.tokens}`);
  } else {
    bad++;
    console.error(String(g.reason?.message ?? g.reason));
  }
});
writeJson(file, out);
process.exit(bad ? 1 : 0);
