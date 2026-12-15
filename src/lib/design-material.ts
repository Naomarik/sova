// A Lookbook run's written material, as the page says it: characters as Sova copied them, never a fake figure.
import { thousands } from "./format";

/** A file's size in the card's and the brief's words: the characters Sova took, not the bytes on disk. */
export const characterSize = (chars: number): string => `${thousands(chars)} character${chars === 1 ? "" : "s"}`;

/** The Material row's own words above its rows: "Material · 2 files". A run with no material draws no row at all. */
export const materialTitle = (count: number): string => `Material · ${count} ${count === 1 ? "file" : "files"}`;
