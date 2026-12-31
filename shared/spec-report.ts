// A worker's report cut into its parts, by one rule for both sides: the server reads what each part answers, the Spec tab
// shows it as written. Imports nothing.

/** `heading`: its first line, for all but the part above the first one. `ids`: the promises that heading names, once each. `quoted`: a line of a code block, its fences included. */
export interface ReportSection { heading?: string; ids: string[]; lines: { text: string; quoted: boolean }[] }
const ID = /§[\w-]+(?:[./][\w-]+)*/gu;

/** Every part under a heading, in the file's order; what stands above the first is a part with no ids. A promise reported
    more than once has more than one. */
export function reportSections(text: string): ReportSection[] {
  const out: ReportSection[] = [{ ids: [], lines: [] }];
  let fence = "";
  for (const line of text.split(/\r?\n/)) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    const quoted = !!fence || !!mark;
    if (mark && (!fence || (mark[0] === fence[0] && mark.length >= fence.length))) fence = fence ? "" : mark;
    if (!quoted && /^#{1,2}\s/.test(line)) out.push({ heading: line, ids: /^##\s+[`*_]*§/.test(line) ? [...new Set(line.match(ID) ?? [])] : [], lines: [] });
    else out.at(-1)!.lines.push({ text: line, quoted });
  }
  return out;
}
