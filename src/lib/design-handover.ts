// The brief's What Was Handed Over, as the page says it: Sova's own list of what each side was given, in two groups.
import type { DesignHandoverFacts, DesignHandoverItem, DesignHandoverSide, DesignRun } from "../../shared/design";
import { handoverLines } from "../../shared/design";
import { characterSize } from "./design-material";
import { bytes } from "./mesh-details";

/** The list's name, in the brief's dialog and on the frozen brief. */
export const HANDOVER_TITLE = "What Was Handed Over";

/** One side's group: who received it, what it reads in the tense of the moment, and the items themselves. */
export interface HandoverGroup extends DesignHandoverSide {
  /** "The Creative Director" or "The Designers". */
  title: string;
  /** The whole group in one line, future before Start and past after it. */
  tense: string;
  /** What to say while a side has been given nothing yet: "" for the side that always has at least the request. */
  empty: string;
}

const TITLE: Record<DesignHandoverSide["side"], string> = { coordinator: "The Creative Director", designers: "The Designers" };

/** Each side's tense of the moment: the Creative Director's turns past at Start Creative Director, the designers'
    only at Start on the brief, which launches them. */
const tense = (side: DesignHandoverSide["side"], cdStarted: boolean, designsStarted: boolean): string =>
  side === "coordinator"
    ? cdStarted
      ? "Was given this at Start Creative Director."
      : "Will get this at Start Creative Director."
    : designsStarted
      ? "Was given this when the designs started."
      : "Will get this when you press Start.";

/**
 * The brief's two groups, worked out by Sova from what it sends (shared/design.ts `handoverLines`), never by the page.
 * `facts` are the chat's own measurements the list cannot take from the run alone: which images the chat holds, and
 * each picture's bytes; absent, the list still reads, without a size it did not have.
 */
export function handoverGroups(run: DesignRun, facts: DesignHandoverFacts = {}): HandoverGroup[] {
  const cdStarted = run.phase !== "setup";
  const designsStarted = !!run.brief?.startedAt;
  return handoverLines(run, facts).map((group) => ({
    ...group,
    title: TITLE[group.side],
    tense: tense(group.side, cdStarted, designsStarted),
    empty: group.side === "designers" ? "Nothing yet. They get the Full Prompt once it's written." : "",
  }));
}

const KIND: Record<DesignHandoverItem["kind"], string> = {
  request: "Your request",
  material: "Written file",
  image: "Image",
  skill: "Design skill",
  link: "Link",
  plan: "Plan",
  prompt: "Full Prompt",
  picture: "Picture",
};

/** What an item is, for its row's second line and its read-only viewer ("Written file"). */
export const handoverKind = (item: DesignHandoverItem): string => KIND[item.kind];

/** A skill's note is its description unless it says what became of it; the row names the fate, the tooltip the rest. */
const skillFate = (note: string | undefined): string => (note === "Left out" || note === "not found" ? note : "Design skill");

/** The kinds Sova measures in characters: the words it sent. A picture is measured in bytes; a link, a skill and the
    plan are never measured, so they never show a number. */
const TEXT_KIND = new Set<DesignHandoverItem["kind"]>(["request", "material", "prompt"]);
const PICTURE_KIND = new Set<DesignHandoverItem["kind"]>(["image", "picture"]);

/** An item's size with its unit, or "" where Sova measured none: characters for words, bytes for a picture, and never
    a number for a link, a skill or the plan. */
export const handoverSize = (item: DesignHandoverItem): string => {
  if (item.size === undefined) return "";
  if (TEXT_KIND.has(item.kind)) return characterSize(item.size);
  if (PICTURE_KIND.has(item.kind)) return bytes(item.size);
  return "";
};

/**
 * An item's second line: its size when Sova measured one, then what became of it (a link's use, a skill left out, a
 * picture sent in words), or what it is when there is nothing else to say. A link, a skill and the plan carry no
 * number, and nothing gets one Sova did not measure.
 */
export function handoverMeta(item: DesignHandoverItem): string {
  const size = handoverSize(item);
  const parts = size ? [size] : [];
  const word = item.kind === "skill" ? skillFate(item.note) : item.note;
  if (word) parts.push(word);
  if (!parts.length) parts.push(KIND[item.kind]);
  return parts.join(" · ");
}

/** The line under an item's name in its read-only viewer: what it is, and its size when Sova measured one. */
export function handoverSub(item: DesignHandoverItem): string {
  const size = handoverSize(item);
  return size ? `${KIND[item.kind]} · ${size}` : KIND[item.kind];
}

/** An item's own line: its note (a skill's description, a link's use), shown whole in its viewer. */
export const handoverNote = (item: DesignHandoverItem): string => item.note ?? "";

/** What the explorer has open, keyed by the group's side as well as the item's kind and name: a run's material appears on
    both sides, so pressing the designers' row must open under The Designers, never under The Creative Director. */
export function handoverKey(side: DesignHandoverSide["side"], item: Pick<DesignHandoverItem, "kind" | "name">): string {
  return `${side}\u0000${item.kind}\u0000${item.name}`;
}

/** The item the key names, with its side; null when nothing is open or the run no longer carries it. */
export function handoverOpen(
  groups: readonly DesignHandoverSide[],
  key: string | null,
): { side: DesignHandoverSide["side"]; item: DesignHandoverItem } | null {
  if (!key) return null;
  for (const group of groups) {
    const item = group.items.find((i) => handoverKey(group.side, i) === key);
    if (item) return { side: group.side, item };
  }
  return null;
}

/** A found screen's pictures are addressed by their file (`/api/design/shots/s3-desktop.png`), while the picture's name
    is its id (`s3`): this reads the id back out of an address, or "" for anything else. */
export function shotIdOf(url: string): string {
  const m = /\/api\/design\/shots\/(s\d+)-(?:desktop|phone)\.png(?:[?#]|$)/.exec(url);
  return m ? m[1]! : "";
}

/**
 * Where a picture row's own picture is, when the chat has one: a found screen's shot by its id, through the screen's own
 * addresses (the only place the page is told them). Null when it resolves to nothing — an image's address is the
 * caller's (the catalogue's), and a row with no picture shows none rather than a broken one.
 */
export function handoverShotUrl(name: string, run: Pick<DesignRun, "brief">): string | null {
  for (const url of run.brief?.screen?.screenshots ?? []) if (shotIdOf(url) === name) return url;
  return null;
}
