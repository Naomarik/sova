// Which drawings a reply's text holds, found the way the reader's view finds them: the same markdown-it
// parse and the same `vis` parser (src/vis/parse.ts) as src/lib/markdown.ts, so the count and the order are
// the page's. Used by the vis retry (server/vis-check.ts) and the light rows (server/transcript-rows.ts).

import MarkdownIt from "markdown-it";
import { ownDrawingTitle } from "../shared/drawing-kinds";
import type { LightDrawing } from "../shared/protocol";
import { parseVis, visKindWord } from "../src/vis/parse";
import { canonicalKind } from "../src/vis/registry";

// The renderer's settings (src/lib/markdown.ts): html and linkify don't change what a fence is, but
// the same parser is what makes "a fence" mean exactly what the reader's view draws.
const md = new MarkdownIt({ html: false, linkify: true, typographer: false });

/** One `vis` fence in a text block. `index` counts the reply's vis fences, 1…; `line` is the opening
    fence's 1-based line in its text block. */
export interface VisFence {
  index: number;
  kind: string;
  body: string;
  line: number;
}

/**
 * Every `vis` fence in a reply, in order, the way the reader's view finds them: each text block is
 * rendered on its own (one transcript row per block), so each is tokenized on its own. A fence left
 * open at the end of a finished block is still a fence there (markdown-it closes it at the end).
 */
export function visFences(blocks: readonly string[]): VisFence[] {
  const out: VisFence[] = [];
  for (const text of blocks) {
    for (const t of md.parse(text, {})) {
      if (t.type !== "fence") continue;
      const kind = visKindWord(t.info);
      if (kind === null) continue;
      out.push({ index: out.length + 1, kind, body: t.content, line: (t.map?.[0] ?? 0) + 1 });
    }
  }
  return out;
}

/** A `vis` fence's opening marker anywhere on a line (it may sit in a quote or a list): text without one is
    never parsed. */
const VIS_OPENER = /(?:```|~~~)[ \t]*vis/i;

/**
 * The drawings the thread draws in one text block, in order. A fence whose body doesn't parse, or whose
 * kind nobody draws, shows as its source and is not one. A chat's own kind (`vis <owner>.<name>`) always
 * counts: which of those a chat has is not the rows' to know, so a jump counts them the same way, drawn or
 * not (src/lib/jump.ts).
 */
export function drawingsOf(text: string): LightDrawing[] {
  if (!VIS_OPENER.test(text)) return [];
  const out: LightDrawing[] = [];
  for (const f of visFences([text])) {
    if (f.kind.includes(".")) {
      const title = ownDrawingTitle(f.body);
      out.push({ kind: f.kind, ...(title ? { title } : {}) });
      continue;
    }
    const r = parseVis(f.kind, f.body);
    if (r.ok) out.push({ kind: canonicalKind(f.kind), ...(r.spec.title ? { title: r.spec.title } : {}) });
  }
  return out;
}
