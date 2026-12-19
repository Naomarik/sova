// The extension's whole-file strict read: one refused field and every field is its default.
import { parseAlignSettings, strictOr } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: (doc) => strictOr(parseAlignSettings, doc, { version: 1, style: "pm", visuals: false }), base: { version: 1, style: "pm", visuals: false } };
