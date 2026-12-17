// What a Fireworks model id says about itself (§app.fireworks-provider/candidates): its base model, whether it is
// the US version, and how fast it runs. Read from the id, never from one row of a list: a list repeats a model per
// mode and region, and a row marked global can name the -us id.
const ID = /^accounts\/[^/]+\/(?:models|routers)\/([^/]+)$/;

/** Tiers Sova leaves out, cheaper or faster than standard and fast: wherever the word stands between an id's dashes
    ("glm-5p3-spot", "spot-deepseek-v4-flash"), and only as a whole part ("spotlight-1" is a name). */
const LEFT_OUT = new Set(["spot", "ultrafast", "flex", "priority", "batch"]);
/** Ids that are no one chat model: routers that choose, and embedding, reranking, image and audio models. */
const NOT_A_CHAT_MODEL = /^(?:auto|rune)$|embed|rerank|whisper|flux|diffusion/;

export type FireworksKind = "standard" | "fast";
export interface FireworksVersion {
  kind: FireworksKind;
  us: boolean;
  /** The model it is a version of: the last segment with the region and speed off ("glm-5p3-flash"). */
  base: string;
}

/**
 * The version an id names, or null for one Sova neither checks nor offers: a tier above, or one ending in
 * "-latest", which picks a model for you. Any other ending ("-turbo", a date, one Fireworks adds tomorrow) is part of the model's own name, so the
 * id is a standard model: checked, and offered when the key can use it.
 */
export function fireworksVersion(id: string): FireworksVersion | null {
  const slug = ID.exec(id)?.[1];
  if (!slug || NOT_A_CHAT_MODEL.test(slug)) return null;
  const parts = slug.split("-");
  if (parts.some((p) => LEFT_OUT.has(p))) return null;
  const ends = new Set<string>();
  while (parts.length > 1 && ["us", "fast", "latest"].includes(parts.at(-1)!)) ends.add(parts.pop()!);
  if (ends.has("latest")) return null;
  return { kind: ends.has("fast") ? "fast" : "standard", us: ends.has("us"), base: parts.join("-") };
}

/** One model at one speed: its standard and US versions share this. */
export const fireworksModelKey = (v: FireworksVersion): string => `${v.base}\0${v.kind}`;
