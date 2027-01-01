// A made-up project with one draft under work, for the tests of its record. Invented words. Import scratch-agent-dir first.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { LedgerCaller, ReviewCall, ReviewSeat } from "../../shared/spec-ledger";
import { CLAIMS_POINTER } from "../../pi-config/extensions/spec/core/layout.mjs";
import { scratchRoot } from "../test-scratch";

const MANIFEST = JSON.stringify({ formatVersion: 2, claims: CLAIMS_POINTER, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] } });
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export interface Rec { code?: string[]; requires?: string[]; decisions?: object[]; openFindings?: string[]; tests?: string[]; authority?: string; evidence?: string; kind?: string }
/** Every promise is `§shop/<name>` in `claims/shop/<name>.md`; its area is itself, unless its name is "a.b": `§shop.a/b`. */
export const pid = (name: string) => (name.includes(".") ? `§shop.${name.split(".")[0]}/${name.split(".")[1]}` : `§shop/${name}`);
const fileOf = (name: string) => `claims/shop/${name.split(".")[0]}`;

export class Shop {
  readonly root: string;
  readonly draft: string;
  readonly words = new Map<string, { was: string; now: string | null; rec: Rec; recWas?: Rec }>();
  constructor(readonly names: string[], o: { draft?: string; lines?: string[]; work?: string | null; rec?: Record<string, Rec>; first?: boolean; root?: string; bare?: string[] } = {}) {
    this.bare = o.bare ?? [];
    this.root = o.root ?? scratchRoot("spec-work-shop-");
    this.draft = o.draft ?? "prices";
    for (const n of names) {
      this.words.set(n, { was: `The ${n} is shown.`, now: `The ${n} is shown in words and numbers.`, rec: { code: [`src/${n}.ts`], ...o.rec?.[n] } });
      this.code(n, 1);
    }
    this.list((o.lines ?? names.map((n) => `the ${n} is in numbers too`)));
    this.put(`${this.dir}/draft.json`, "");
    this.writes();
    this.work_ = o.work === undefined ? `wk_${sha(this.dir).slice(0, 8)}` : o.work;
    this.json();
    if (o.first ?? true) this.put(`${this.dir}/first-wording/manifest.json`, MANIFEST);
  }
  private work_: string | null;
  get work() { return this.work_ ?? (JSON.parse(readFileSync(join(this.dir, "draft.json"), "utf8")) as { work: string }).work; }
  get dir() { return join(this.root, ".sova/spec/drafts", this.draft); }
  put(path: string, body: string) { const at = path.startsWith("/") ? path : join(this.root, path); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, body); }
  code(n: string, version: number | string) { this.put(`src/${n}.ts`, `export const v = "${version}";\n`); }
  list(lines: string[]) { this.lines = lines; this.put(`${this.dir}/agreed.md`, `Replies are message ids in chat 01a2b3c4-aaaa-7bbb-8ccc-000000000001.\n\n${lines.map((l, i) => `- A${i + 1}. You said (bbbb2222): "${l}".`).join("\n")}\n`); }
  lines: string[] = [];
  /** Areas whose heading the draft adds, with a title and no words. */
  private readonly bare: string[];
  private bodies: Record<string, string> = {};
  /** The spec and the draft as `words` has them now. */
  writes() {
    const files = (side: "was" | "now") => {
      const md = new Map<string, string>(), json = new Map<string, Record<string, object>>();
      for (const [n, w] of this.words) {
        const words = side === "was" ? w.was : w.now, at = fileOf(n), id = pid(n), sub = n.includes("."), head = n.split(".")[0]!;
        if (sub && this.bare.includes(head) && side === "now" && !md.has(at)) { md.set(at, `# §shop/${head} — The ${head}\n`); json.set(at, { [`§shop/${head}`]: { kind: "behavior", code: [] } }); }
        if (sub && !this.bare.includes(head) && !md.has(at)) { md.set(at, `# §shop/${head} — ${head}\n\nThe area.\n`); json.set(at, { [`§shop/${head}`]: { kind: "behavior", code: [] } }); }
        if (words === null || !words) continue;
        md.set(at, `${md.get(at) ?? ""}${md.has(at) ? "\n" : ""}${sub ? "##" : "#"} ${id} — ${n}\n\n${words}\n`);
        json.set(at, { ...json.get(at), [id]: { kind: "behavior", ...(side === "was" ? w.recWas ?? this.plain(w.rec) : w.rec) } });
      }
      return Object.fromEntries([["manifest.json", MANIFEST], ...[...md].map(([k, v]) => [`${k}.md`, v]), ...[...json].map(([k, v]) => [`${k}.json`, `${JSON.stringify(v, null, 2)}\n`])]) as Record<string, string>;
    };
    this.bodies = files("was");
    for (const side of ["base", "spec"] as const) {
      rmSync(join(this.dir, side), { recursive: true, force: true });
      for (const [rel, body] of Object.entries(side === "base" ? this.bodies : files("now"))) this.put(`${this.dir}/${side}/${rel}`, body);
    }
    for (const [rel, body] of Object.entries(this.bodies)) this.put(`.sova/spec/${rel}`, body);
  }
  private plain({ decisions: _d, openFindings: _o, tests: _t, ...rec }: Rec): Rec { return rec; }
  json() {
    this.put(`${this.dir}/draft.json`, JSON.stringify({ format: "sova-spec-draft/1", name: this.draft, ...(this.work_ ? { work: this.work_ } : {}), createdAt: "2027-01-01T08:00:00.000Z", evidence: [], promotions: [],
      base: { specExisted: true, files: Object.fromEntries(Object.entries(this.bodies).map(([k, v]) => [k, sha(v)])) } }));
  }
  /** The promise says something else now; null: the draft removes it. */
  says(n: string, now: string | null) { this.words.get(n)!.now = now; this.writes(); }
  record(n: string, more: Rec) { const w = this.words.get(n)!; w.recWas ??= this.plain(w.rec); w.rec = { ...w.rec, ...more }; this.writes(); }
  adds(n: string, now: string, rec: Rec = {}) { this.words.set(n, { was: "", now, rec: { code: [`src/${n}.ts`], ...rec } }); this.code(n, 1); this.writes(); this.json(); }
  removes() { rmSync(this.dir, { recursive: true, force: true }); }
  drop() { rmSync(this.root, { recursive: true, force: true }); }

  chat(session = "chat-1"): LedgerCaller { return { kind: "chat", session, chat: session, name: "Chat", roots: [this.root] }; }
  worker(session: string, more: Partial<LedgerCaller> = {}): LedgerCaller { return { kind: "worker", session, chat: "chat-1", name: session, worker: `ag_${session.replace(/\D/g, "") || "1"}`, roots: [this.root], ...more }; }
  seat(session: string, duty: ReviewSeat["duty"] = "alone", more: Partial<ReviewSeat> = {}): LedgerCaller {
    return this.worker(session, { seat: { id: `seat-${session}`, work: this.work, root: this.root, draft: this.draft, duty, ...more } });
  }
}

/** The review tool in one caller's hands. */
export class Hands {
  constructor(readonly who: LedgerCaller, private readonly tool: (caller: LedgerCaller, call: ReviewCall) => Promise<string>) {}
  call(c: ReviewCall): Promise<string> { return this.tool(this.who, c); }
  async begin(id: string, more: { files?: string[]; draft?: string } = {}): Promise<string> {
    const said = await this.call({ op: "begin", id, ...more });
    return /report with version ([\w-]+)/.exec(said)?.[1] ?? assert.fail(said);
  }
  report(version: string, more: Partial<Extract<ReviewCall, { op: "report" }>> = {}): Promise<string> { return this.call({ op: "report", version, result: "matches", tried: [{ how: "read", what: "its code" }], ...more }); }
  /** begin, then report. Answers the ids of what it newly found. */
  async reviews(id: string, more: Partial<Extract<ReviewCall, { op: "report" }>> = {}): Promise<string[]> { return (await this.report(await this.begin(id), more)).match(/find_[\w-]+/g) ?? []; }
  /** All it is given, one after another, until there is nothing more. Answers what it was given each time. */
  async all(): Promise<string[][]> {
    const out: string[][] = [];
    for (;;) {
      const said = await this.call({ op: "take" });
      const mine = [...said.split("\n\n")[0]!.matchAll(/^- (§\S+|A\d+|the journey as a whole)(.*)$/gm)].filter((m) => !m[2]!.includes("has its result")).map((m) => (m[1]!.startsWith("the") ? "journey" : m[1]!));
      if (!mine.length) return out;
      for (const s of mine) await this.reviews(s);
      out.push(mine);
    }
  }
}
export const differs = (more: { kind?: "stale" | "differs" | "choice"; line?: string; about?: string; with?: string } = {}) => ({ kind: "differs" as const, agreed: "Numbers too.", built: "Words only.", why: "Nobody built it.", ...more });
