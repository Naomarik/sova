import type { JSX } from "solid-js";
import type { RowBinding } from "../../shared/settings-kit";
import { readingId } from "./form/rows";
import { sourceTagOf } from "../lib/merge-queue-form";

export const sentence = (t: string): string => (/[.?!]$/.test(t) ? t : `${t}.`);
export const reading = (): boolean => typeof window !== "undefined" && typeof document !== "undefined";
export const rd = (f: RowBinding<any>): string | undefined => readingId(f) || undefined;

/** A row's source tag, derived from its declaration's store (never a typed where-word). */
export const chipOf = (id: string, text?: string): JSX.Element => (
  <span class="chip mqs-tag mq-source-chip" data-item={`${id}#source`}>
    {text ?? sourceTagOf(id) ?? ""}
  </span>
);
