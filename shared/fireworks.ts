/**
 * Fireworks' shared words (§app.fireworks-provider/names): the provider's name and the one rule that names its
 * models. Pure, importing nothing: the server, every chat and worker, and the page all call this same function.
 *
 * A name comes from the id alone, never from a listing's display name: Fireworks' and models.dev's disagree
 * ("GLM-5.3" beside "GLM 5.3 Flash") and leave out the region and the speed, and an old cost row, a saved chat
 * or a withdrawn model holds nothing but the id.
 */

/** pi's provider id for Fireworks. */
export const FIREWORKS_PROVIDER = "fireworks";
/** The provider's name, wherever a person reads it. */
export const FIREWORKS_NAME = "Fireworks";

/** An id alone, a ref ("fireworks/…") or a price table key (models.dev calls the provider fireworks-ai). */
const ID = /^(?:fireworks(?:-ai)?\/)?accounts\/[^/]+\/(?:models|routers)\/([^/]+)$/;

/** Words that aren't just capitalised. */
const WORDS: Record<string, string> = {
  deepseek: "DeepSeek",
  glm: "GLM",
  gpt: "GPT",
  it: "IT",
  minimax: "MiniMax",
  nvfp4: "NVFP4",
  oss: "OSS",
  vl: "VL",
};
/** How fast or cheap a version runs: a region before one ("-us-fast") is still the version's region. */
const SPEEDS = new Set(["fast", "flex", "priority", "spot", "ultrafast"]);

function word(part: string): string {
  const known = WORDS[part];
  if (known) return known;
  const dotted = part.replace(/(\d)p(?=\d)/g, "$1."); // 5p3 is 5.3
  if (/^(?:a?\d+(?:\.\d+)?|\d+x\d+)[bkmt]$/.test(dotted)) return dotted.replace(/[a-wyz]/g, (c) => c.toUpperCase()); // 30b, a3b, 2.4t, 8x22b
  return dotted.charAt(0).toUpperCase() + dotted.slice(1);
}

/** A provider as a person reads it: Fireworks by its name, every other by its id, as before. */
export const providerWord = (provider: string): string => (provider === FIREWORKS_PROVIDER ? FIREWORKS_NAME : provider);

/** A model as a sentence for a person names it: a Fireworks model by its readable name, any other by its ref. */
export const namedModel = (ref: string): string => fireworksModelName(ref) ?? ref;

/**
 * A Fireworks model's readable name: "accounts/fireworks/routers/glm-5p3-flash-us" (alone, in a ref or in a
 * price key) is "GLM 5.3 Flash (US)". Null for anything that isn't a Fireworks model id.
 *
 * Every part of the id's last segment is kept, so two different last segments never read the same. Two ids
 * with the same one (models/x beside routers/x) do: a list showing both tells them apart itself.
 */
export function fireworksModelName(idOrRef: string): string | null {
  const slug = ID.exec(idOrRef)?.[1];
  if (!slug) return null;
  const parts = slug.split("-").filter(Boolean);
  // The region: a "us" that ends the id, or that only speeds follow. After a speed it stays where it is.
  const us = parts.lastIndexOf("us");
  const region = us > 0 && !SPEEDS.has(parts[us - 1]!) && parts.slice(us + 1).every((p) => SPEEDS.has(p));
  const words = parts.map((p) => (p === "us" ? "US" : word(p)));
  if (region) words.splice(us, 1);
  return words.length ? `${words.join(" ")}${region ? " (US)" : ""}` : null;
}
