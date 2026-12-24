import type { CardInfo } from "../../shared/transcript-cards";

/** A card's heading: the title its data gives, else its type's. */
export const cardHeading = (c: Pick<CardInfo, "data" | "title">): string => {
  const t = (c.data as { title?: unknown } | null)?.title;
  return typeof t === "string" && t.trim() ? t : c.title;
};
