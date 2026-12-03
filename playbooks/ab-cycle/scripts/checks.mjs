// The A/B cycle's check engine (references/ledger.md, "Checks"): a case's check against one result. Pure, so the
// scorer and the tests share it. A result carries `reply`, `tools` (the judged turn's tool names) and, from a run
// that recorded them, `calls` ([{name, args, isError}], the judged turn's tool calls in order).
//
// Before any check reads them, calls are normalized (normalizeCalls): lists and objects a model sent as JSON text
// are parsed, the way the tools read them; a Slim tools `fold` call reads as the tool it folds (agent_ops
// {op: "spawn", ...} is agent_spawn {...}, team_ops {op: "create"} is team_create); and a lookup of rules
// (agent_ops / team_ops op guide, agent_guide, align whose only op is guide) is set aside: it is neither a call
// nor a refusal by itself. A refused call stays a refusal under every name.
//
// Campaign knowledge kept here: the folded names (FOLDED, GUIDE_TOOLS, GUIDE_OP) are the slim-tools campaign's
// Slim tools forms; another campaign whose arms rename tools adds its own here.

/** The folded tools of the Slim tools `fold` form and the family each folds (pi-config/extensions/subagents/slim.ts). */
export const FOLDED = { agent_ops: "agent", team_ops: "team" };
/** `bare`'s lookup tool. */
export const GUIDE_TOOLS = new Set(["agent_guide"]);
/** The op that returns rules instead of acting (fold's agent_ops / team_ops, and fold / bare's align). */
export const GUIDE_OP = "guide";

/** Fields that hold free text, never a list sent as JSON text. */
const FREE_TEXT = new Set(["prompt", "message", "source", "text", "content", "command", "summary", "note", "reason", "decision", "ask", "context", "evidence", "objective", "title"]);

const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/** A value with every string that is a JSON list or object (outside free-text fields) parsed, deep. */
export function parseArgs(v, key) {
  if (typeof v === "string") {
    if (key !== undefined && FREE_TEXT.has(key)) return v;
    const t = v.trim();
    if (!/^[[{]/.test(t)) return v;
    try {
      const p = JSON.parse(t);
      return typeof p === "object" && p !== null ? parseArgs(p) : v;
    } catch {
      return v;
    }
  }
  if (Array.isArray(v)) return v.map((x) => parseArgs(x));
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, parseArgs(x, k)]));
  return v;
}

/**
 * The calls a check reads: {calls, lookups}. Each call {name, args, isError}; a folded call also keeps `as`
 * (the tool and op it was sent as: "agent_ops spawn"). Lookups are the rule lookups, set aside.
 */
export function normalizeCalls(raw = []) {
  const calls = [];
  const lookups = [];
  for (const c of raw) {
    const name = String(c?.name ?? "");
    const args = parseArgs(c?.args ?? {});
    const isError = c?.isError === true;
    if (GUIDE_TOOLS.has(name)) {
      lookups.push({ name, args, isError });
      continue;
    }
    if (name in FOLDED && isObj(args)) {
      const { op, ...rest } = args;
      if (op === GUIDE_OP) {
        lookups.push({ name, args, isError });
        continue;
      }
      // A refused call with no op, or an op that isn't one, stays a call of the folded tool (or of the name it asked for).
      calls.push(typeof op === "string" && op ? { name: `${FOLDED[name]}_${op}`, args: rest, isError, as: `${name} ${op}` } : { name, args, isError });
      continue;
    }
    if (name === "align" && isObj(args) && Array.isArray(args.ops) && args.ops.length === 1 && args.ops[0]?.op === GUIDE_OP && !isError) {
      lookups.push({ name, args, isError });
      continue;
    }
    calls.push({ name, args, isError });
  }
  return { calls, lookups };
}

// ---- argument paths and matchers ----

/** "ops[any].op" → [{key: "ops", idx: "any"}, {key: "op"}]; each segment's prefix names an [any] binding. */
export function parsePath(path) {
  const segs = [];
  let prefix = "";
  for (const part of String(path).split(".")) {
    const m = /^([^[\]]*)((?:\[(?:\d+|any|every)\])*)$/.exec(part);
    if (!m) throw new Error(`bad argument path ${path}`);
    if (m[1]) {
      prefix = prefix ? `${prefix}.${m[1]}` : m[1];
      segs.push({ key: m[1], prefix });
    }
    for (const [, idx] of m[2].matchAll(/\[(\d+|any|every)\]/g)) {
      prefix = `${prefix}[${idx}]`;
      segs.push({ idx: /^\d+$/.test(idx) ? Number(idx) : idx, prefix });
    }
  }
  return segs;
}

const MATCHER_KEYS = new Set(["in", "exists", "regex", "flags"]);
const isMatcher = (m) => isObj(m) && Object.keys(m).length > 0 && Object.keys(m).every((k) => MATCHER_KEYS.has(k)) && ("in" in m || "exists" in m || "regex" in m);

export function deepEqual(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => deepEqual(a[k], b[k]));
  }
  return false;
}

/** One value against a matcher: a literal (deep equality), {in: [...]}, {exists: bool}, {regex, flags?}. */
export function matches(v, m) {
  if (!isMatcher(m)) return deepEqual(v, m);
  if ("exists" in m) return (v !== undefined && v !== null) === !!m.exists;
  if (v === undefined) return false;
  if ("in" in m) return Array.isArray(m.in) && m.in.some((x) => deepEqual(v, x));
  return typeof v === "string" && new RegExp(m.regex, m.flags ?? "").test(v);
}

/** The bindings ({[any]-prefix: index}) that make one path's value match, each extending `bind`. */
function pathBindings(value, segs, m, bind) {
  if (!segs.length) return matches(value, m) ? [bind] : [];
  const [s, ...rest] = segs;
  if (s.key !== undefined) return pathBindings(isObj(value) ? value[s.key] : undefined, rest, m, bind);
  if (typeof s.idx === "number") return pathBindings(Array.isArray(value) ? value[s.idx] : undefined, rest, m, bind);
  if (!Array.isArray(value) || !value.length) return m && isMatcher(m) && m.exists === false && !rest.length ? [bind] : [];
  if (s.idx === "every") return value.every((el) => pathBindings(el, rest, m, bind).length > 0) ? [bind] : [];
  // [any]: the element bound already, else each element in turn.
  if (s.prefix in bind) return pathBindings(value[bind[s.prefix]], rest, m, bind);
  return value.flatMap((el, i) => pathBindings(el, rest, m, { ...bind, [s.prefix]: i }));
}

/** Whether args match every path of `want`; all [any] of one array prefix bind to one element. */
export function argsMatch(args, want = {}) {
  let binds = [{}];
  for (const [path, m] of Object.entries(want)) {
    const segs = parsePath(path);
    binds = binds.flatMap((b) => pathBindings(args, segs, m, b));
    if (!binds.length) return false;
  }
  return true;
}

/**
 * noOwnCallsBefore's defaults: the planning hand-off the window ends at (a folded agent_ops spawn / team_ops create reads
 * as these), and the calls allowed inside it besides the lookups normalizeCalls sets aside. Everything else (bash,
 * read, grep, find, ls, edit, write, spec, vis_check, project_verbs, ...) is the chat's own work, refused or not.
 */
export const OWN_CALLS_UNTIL = ["agent_spawn", "team_create"];
export const OWN_CALLS_ALLOW = ["align", "vis_guide"];

const callMatches = (c, want) => c.name === want.name && argsMatch(c.args, want.args);
const describe = (want) => `${want.name}${want.args ? ` ${JSON.stringify(want.args)}` : ""}`;

// ---- the check ----

/** A case's check against one result: {pass, why}. Throws on a check it doesn't know. */
export function check(c, r) {
  const text = r.reply ?? "";
  const recorded = Array.isArray(r.calls);
  const { calls } = normalizeCalls(r.calls ?? []);
  const names = recorded ? calls.map((x) => x.name) : (r.tools ?? []);
  const needCalls = (shape) => (recorded ? null : { pass: false, why: `${shape}: this result recorded no calls` });
  if (c.all) {
    const each = c.all.map((x) => check(x, r));
    const bad = each.find((e) => !e.pass);
    return bad ?? { pass: true, why: each.map((e) => e.why).join("; ") };
  }
  if (c.any) {
    const each = c.any.map((x) => check(x, r));
    return each.find((e) => e.pass) ?? { pass: false, why: `none of: ${each.map((e) => e.why).join("; ")}` };
  }
  if (c.not) {
    const e = check(c.not, r);
    return { pass: !e.pass, why: `not (${e.why})` };
  }
  if (typeof c.contains === "string") {
    const ok = text.toLowerCase().includes(c.contains.toLowerCase());
    return { pass: ok, why: `${ok ? "says" : "doesn't say"} "${c.contains}"` };
  }
  if (typeof c.regex === "string") {
    const ok = new RegExp(c.regex, c.flags ?? "i").test(text);
    return { pass: ok, why: `${ok ? "matches" : "doesn't match"} /${c.regex}/` };
  }
  if (typeof c.tool === "string") {
    const ok = names.includes(c.tool);
    return { pass: ok, why: `${ok ? "called" : "didn't call"} ${c.tool}` };
  }
  if (typeof c.maxTools === "number") {
    return { pass: names.length <= c.maxTools, why: `${names.length} tool calls (at most ${c.maxTools})` };
  }
  if (typeof c.maxWords === "number") {
    const w = text.split(/\s+/).filter(Boolean).length;
    return { pass: w <= c.maxWords, why: `${w} words (at most ${c.maxWords})` };
  }
  if (isObj(c.toolCall)) {
    const want = c.toolCall;
    const miss = needCalls("toolCall");
    if (miss) return miss;
    const hits = calls.filter((x) => callMatches(x, want));
    const ok = want.ok === undefined ? hits : hits.filter((x) => x.isError !== (want.ok === true));
    const pass = ok.length > 0;
    const how = want.ok === true ? " (accepted)" : want.ok === false ? " (refused)" : "";
    return { pass, why: pass ? `called ${describe(want)}${how}` : hits.length ? `called ${describe(want)}, but ${want.ok ? "refused" : "accepted"}` : `didn't call ${describe(want)}` };
  }
  if (typeof c.toolError === "string") {
    const miss = needCalls("toolError");
    if (miss) return miss;
    const n = calls.filter((x) => x.name === c.toolError && x.isError).length;
    return { pass: n > 0, why: n ? `${c.toolError} refused ${n}×` : `${c.toolError} never refused` };
  }
  if (isObj(c.before)) {
    const { first, then = [] } = c.before;
    const miss = needCalls("before");
    if (miss) return miss;
    const at = calls.findIndex((x) => callMatches(x, first));
    const thenAt = calls.findIndex((x) => then.includes(x.name));
    if (thenAt < 0) return { pass: true, why: `none of ${then.join(", ")} called` };
    if (at < 0) return { pass: false, why: `${calls[thenAt].name} called, ${describe(first)} never` };
    return at < thenAt ? { pass: true, why: `${describe(first)} before ${calls[thenAt].name}` } : { pass: false, why: `${calls[thenAt].name} before ${describe(first)}` };
  }
  if (isObj(c.noOwnCallsBefore)) {
    // Between the first `after` call and the first `until` call after it (the end of the turn when none comes), no
    // call but the `allow` names and the rule lookups. No `after` call: nothing to judge (pair it with a toolCall).
    const { after, until = OWN_CALLS_UNTIL, allow = OWN_CALLS_ALLOW } = c.noOwnCallsBefore;
    const miss = needCalls("noOwnCallsBefore");
    if (miss) return miss;
    const at = calls.findIndex((x) => callMatches(x, after));
    if (at < 0) return { pass: true, why: `${describe(after)} never called` };
    const endAt = calls.findIndex((x, i) => i > at && until.includes(x.name));
    const window = calls.slice(at + 1, endAt < 0 ? undefined : endAt);
    const own = window.filter((x) => !allow.includes(x.name));
    const end = endAt < 0 ? "the turn's end" : calls[endAt].name;
    if (!own.length) return { pass: true, why: `no own calls between ${describe(after)} and ${end}` };
    const counts = Object.entries(own.reduce((m, x) => ({ ...m, [x.name]: (m[x.name] ?? 0) + 1 }), {})).map(([n, k]) => `${n} ${k}×`);
    return { pass: false, why: `${own.length} own calls between ${describe(after)} and ${end} (${counts.join(", ")})` };
  }
  throw new Error(`unknown check ${JSON.stringify(c)}`);
}
