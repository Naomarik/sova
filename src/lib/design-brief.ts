/** Pure derivations behind the Design Brief on the Design card: no DOM, no Solid, so they are unit-tested. */
import type { DesignBrief, DesignBriefQuestion, DesignLink, DesignLinkUse, DesignRun, DesignSetup } from "../../shared/design";
import type { DesignAsset, DesignAssetCatalogue, DesignShotWords } from "../../shared/design-assets";
import { DESIGN_ASSET_KINDS, kindAllowed, screenshotsInUse, SHOT_COLORS_LIMIT } from "../../shared/design-assets";
import { designBriefBlock, designLinksIn, designPlan, runOwnImage } from "../../shared/design";
import { recommendedOption } from "./align";
import { designModelName } from "./design-ui";

/** An answer picked on the card and not yet sent: an option, or words where a question has no options. */
export interface StagedPick {
  option?: number;
  text?: string;
}

/** A question's recommendation as a pick: its option, or its words when it names none. */
export function recommendedPick(q: DesignBriefQuestion): StagedPick {
  const option = recommendedOption(q);
  return option === undefined ? { text: q.recommendation.choice } : { option };
}

/** Whether a pick is the question's recommendation, so the recommendation's tick reads as taken. */
export function pickIsRecommended(q: DesignBriefQuestion, pick: StagedPick | undefined): boolean {
  if (!pick) return false;
  const rec = recommendedPick(q);
  return rec.option !== undefined ? pick.option === rec.option : pick.text === rec.text;
}

/** What Send Answers carries: only questions still open, only picks that say something. */
export function stagedAnswers(staged: Readonly<Record<string, StagedPick>>, questions: readonly DesignBriefQuestion[]): { id: string; option?: number; text?: string }[] {
  const out: { id: string; option?: number; text?: string }[] = [];
  for (const q of questions) {
    const pick = staged[q.id];
    if (q.answer || !pick) continue;
    const text = pick.text?.trim();
    if (pick.option !== undefined) out.push({ id: q.id, option: pick.option });
    else if (text) out.push({ id: q.id, text });
  }
  return out;
}

/** The word on the run's chip while the brief is open, from the one reason Start waits. */
export function briefStatus(run: Pick<DesignRun, "brief" | "setup" | "imagesBusy">): { text: string; live: boolean } {
  const block = designBriefBlock(run);
  if (block?.code === "writing") return { text: run.brief ? "Writing the prompt" : "Writing the brief", live: true };
  if (block?.code === "look") return { text: "Reading the page's look", live: true };
  if (block?.code === "images") return { text: run.imagesBusy === "capturing" ? "Reading the page's images" : "Describing the images", live: true };
  if (block?.code === "stalled") return { text: "Creative Director stopped", live: false };
  return { text: "Waiting on you", live: false };
}

/** The brief's line under its name, with the run's file count when it carries any material. */
export function briefFacts(run: Pick<DesignRun, "brief" | "material">, imagesUsed: number): string {
  const b = run.brief;
  if (!b) return "";
  const answered = b.questions.filter((q) => q.answer).length;
  const parts = [`Revision ${b.rev}`];
  if (answered) parts.push(`${answered} answer${answered === 1 ? "" : "s"}`);
  if (imagesUsed) parts.push(`${imagesUsed} image${imagesUsed === 1 ? "" : "s"} used`);
  const files = run.material?.length ?? 0;
  if (files) parts.push(`${files} file${files === 1 ? "" : "s"} handed over`);
  return parts.join(" · ");
}

/** Setup's link rows: every address in what the person wrote, with the use already chosen for it. */
export function setupLinks(setup: Pick<DesignSetup, "brief" | "links">): DesignLink[] {
  return designLinksIn(setup.brief).map((url) => setup.links?.find((l) => l.url === url) ?? { url, use: null });
}

/** Setup with one link's use chosen by the person; the other rows stay as they are. */
export function withLinkUse(setup: DesignSetup, url: string, use: DesignLinkUse): DesignSetup {
  return { ...setup, links: setupLinks(setup).map((l) => (l.url === url ? { url, use, by: "user" as const } : l)) };
}

/** The Start button's words: why it waits, or what it will do. */
export function startLabel(run: Pick<DesignRun, "brief" | "setup" | "imagesBusy">, designs: number, screenshots: readonly string[] = []): string {
  return designBriefBlock(run, screenshots)?.label ?? `Start ${designs} Design${designs === 1 ? "" : "s"}`;
}

/** The words a question was answered with, for the frozen brief. */
export function answerLine(q: DesignBriefQuestion): string {
  const a = q.answer;
  if (!a) return "Not answered";
  const picked = a.option !== undefined ? q.options?.[a.option]?.label : undefined;
  return `${[picked, a.text].filter(Boolean).join(": ") || q.recommendation.choice} · ${a.by === "you" ? "you" : "recommended"}`;
}

const sameOrigin = (a: string, b: string): boolean => {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
};

/** A run's grid, the set the server keeps (keptImages) with the unticked ones still shown: what a link on
    Use Its Images captured, in the capture's order, then your images: those the run started with (run.images) and those
    added since it began. */
export function assetsOfRun(catalogue: Pick<DesignAssetCatalogue, "assets" | "captures"> | null, run: Pick<DesignRun, "setup" | "createdAt" | "images" | "imagesLeftOut">): DesignAsset[] {
  if (!catalogue) return [];
  const links = (run.setup.links ?? []).filter((l) => l.use === "images");
  const ranked = catalogue.captures.filter((c) => links.some((l) => sameOrigin(l.url, c.url))).flatMap((c) => c.names);
  const out: DesignAsset[] = [];
  const seen = new Set<string>();
  for (const name of ranked) {
    const a = catalogue.assets.find((x) => x.name === name && x.source !== "yours");
    if (a && !seen.has(name)) out.push(a), seen.add(name);
  }
  for (const a of catalogue.assets) if (runOwnImage(a, run) && !seen.has(a.name)) out.push(a), seen.add(a.name);
  return out;
}

/**
 * The run a page asset came from, for the Gallery's Show in Chat: the newest page capture that brought it in and names
 * its run; for an image of yours, the newest run it was attached to; else, nothing recording one, the newest run.
 */
export function runOfAsset(catalogue: Pick<DesignAssetCatalogue, "captures">, runs: readonly Pick<DesignRun, "id" | "images" | "createdAt">[], asset: Pick<DesignAsset, "name" | "source">): string | undefined {
  const newest = <T>(list: readonly T[], at: (x: T) => string): T | undefined => list.reduce<T | undefined>((a, b) => (a && at(a) > at(b) ? a : b), undefined);
  const captured = newest(catalogue.captures.filter((c) => c.runId && c.names.includes(asset.name)), (c) => c.at)?.runId;
  if (captured) return captured;
  const attached = asset.source === "yours" ? runs.filter((r) => r.images?.includes(asset.name)) : [];
  return newest(attached.length ? attached : runs, (r) => r.createdAt)?.id;
}

/** Whether an image is used: a click not yet confirmed first, then the brief's word; an image not listed is used. */
export const imageUsed = (brief: Pick<DesignBrief, "imageUse"> | undefined, held: Readonly<Record<string, boolean>>, name: string): boolean => held[name] ?? brief?.imageUse?.[name]?.use !== false;

/** How many images are in use, with a click not yet confirmed counted as made. */
export function usedCount(assets: readonly DesignAsset[], held: Readonly<Record<string, boolean>>, brief: Pick<DesignBrief, "imageUse"> | undefined): number {
  return assets.filter((a) => imageUsed(brief, held, a.name)).length;
}

export const assetKindWord = (a: DesignAsset): string => a.chosenKind ?? a.cdKind ?? a.description?.kind ?? (a.source === "yours" ? "Yours" : "Image");

/** The kinds an image's picker offers: never `screenshot` for one a page capture brought back. */
export const kindChoices = (a: Pick<DesignAsset, "source">): string[] => DESIGN_ASSET_KINDS.filter((k) => kindAllowed(a, k));

/** The run's pasted screenshots that go to the designers (ticked), in the grid's order: each needs Rebuild or Just Its Feel. */
export const runScreenshots = (assets: readonly DesignAsset[], brief: Pick<DesignBrief, "imageUse"> | undefined): string[] => screenshotsInUse(assets, brief);

/** How a screenshot is used: a click not yet confirmed first, then the brief's word; null until someone chooses. */
export const screenUseOf = (brief: Pick<DesignBrief, "screenUse"> | undefined, held: Readonly<Record<string, "rebuild" | "feel">>, name: string): "rebuild" | "feel" | null => held[name] ?? brief?.screenUse?.[name]?.use ?? null;

/** Whose the screenshot's choice is, for its row: "" for the user's own click or none. */
export const screenUseBy = (brief: Pick<DesignBrief, "screenUse"> | undefined, name: string): string => (brief?.screenUse?.[name]?.by === "coordinator" ? "The Creative Director's pick" : "");

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The line under the brief's images before Start: how many pictures each designer gets, how many go as words because
    of the message's size limit, and how many designers read no pictures. "" when no image is kept or no design is set up.
    `pictures` is the server's split of the kept images (absent: not worked out yet); the designers are the setup's, as
    ticked now. */
export function picturesLine(pictures: Pick<DesignBrief, "pictures">["pictures"], setup: Pick<DesignSetup, "models" | "directions" | "layouts" | "combine" | "pairSeed">): string {
  if (!pictures) return "";
  const sent = pictures.names.length;
  const words = pictures.words.length;
  if (sent + words === 0) return "";
  const items = designPlan(setup).items;
  if (!items.length) return "";
  const blind = items.filter((i) => !setup.models.find((m) => m.ref === i.model)?.vision).length;
  const all = sent + words === 1 ? "the image goes as a description" : `all ${sent + words} images go as descriptions`;
  if (blind === items.length) return `${items.length === 1 ? "The designer reads no pictures" : `None of the ${items.length} designers reads pictures`}, so ${all}.`;
  const parts = sent === 0 ? [`Over the size limit, ${all}`] : [`${plural(sent, "picture")} ${sent === 1 ? "goes" : "go"} to each designer`];
  if (sent && words) parts.push(`${words} as ${words === 1 ? "a description" : "descriptions"}, over the size limit`);
  if (blind) parts.push(`${plural(blind, "designer")} ${blind === 1 ? "reads" : "read"} no pictures`);
  return `${parts.join(" · ")}.`;
}

/** The one line under an image: what's said about it, or where its description stands. */
export function assetStateLine(a: DesignAsset): string {
  if (a.note) return a.note;
  if (a.describeError) return a.describeError;
  if (a.describeAgain || !a.description) return "Being described";
  return a.description.description;
}

/** Under Setup's models on a later run: what picking another coordinator does, or "" when it's the same model. */
export function coordinatorChangeLine(setup: Pick<DesignSetup, "models">, current: string): string {
  const picked = setup.models.find((m) => m.coordinator);
  if (!picked || picked.ref === current) return "";
  return `This starts a new Creative Director on ${designModelName(picked)}; it keeps the notes, not the conversation.`;
}

/** A screenshot's words for designers as one editable text: its feel, then a `#hex role` line per colour. */
export function shotWordsText(w: DesignShotWords): string {
  const lines = w.colors.map((c) => `${c.hex}${c.role ? ` ${c.role}` : ""}`);
  return [w.feel.trim(), lines.join("\n")].filter(Boolean).join("\n\n");
}

/** The most colours a screenshot's words carry: the shared limit the server holds them to. */
export const SHOT_COLORS_MAX = SHOT_COLORS_LIMIT;

/** That text read back: lines that start with a hex value are colours with their role, the rest is the feel. A colour
    is kept as #rrggbb, as the server stores it: #rgb is spelled out, and an alpha (#rrggbbaa, #rgba) is dropped. */
export function parseShotWords(text: string): DesignShotWords {
  const feel: string[] = [];
  const colors: { hex: string; role: string }[] = [];
  for (const line of text.split("\n")) {
    const m = /^\s*#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})\b[\s:·—–-]*(.*)$/i.exec(line);
    if (!m) {
      feel.push(line);
      continue;
    }
    const raw = m[1]!.toLowerCase();
    const six = raw.length <= 4 ? [...raw.slice(0, 3)].map((c) => c + c).join("") : raw.slice(0, 6);
    colors.push({ hex: `#${six}`, role: m[2]!.trim() });
  }
  return { feel: feel.join("\n").trim(), colors };
}

/** What Save sends for edited words: null when nothing is left (back to the Creative Director's or the helper's), else
    the words, with no colours when they're as shown; refused, with why, past the colour limit. */
export function shotWordsToSave(text: string, shown: readonly { hex: string; role: string }[] = []): DesignShotWords | null {
  const w = parseShotWords(text);
  if (w.colors.length > SHOT_COLORS_MAX) throw new Error(`Keep it to ${SHOT_COLORS_MAX} colours; this has ${w.colors.length}.`);
  // Colours left as they were shown stay the measured ones (with whatever roles they had): only a change makes them yours.
  const same = w.colors.length === shown.length && w.colors.every((c, i) => c.hex === shown[i]!.hex.toLowerCase() && c.role === shown[i]!.role.trim());
  const colors = same ? [] : w.colors;
  return w.feel || colors.length ? { feel: w.feel, colors } : null;
}
