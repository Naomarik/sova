import type { PricedPick } from "../../shared/project-assistant";

/** "$3 in / $15 out per million tokens", or that the price isn't known (the owner card and Settings → Hand-off defaults). */
export function priceLine(p: PricedPick | null | undefined): string {
  if (!p) return "Not set: nothing runs.";
  if (!p.price) return "Price not known.";
  const usd = (n: number) => (n === 0 ? "$0" : n < 1 ? `$${n.toFixed(2)}` : `$${Number.isInteger(n) ? n : n.toFixed(2)}`);
  return `${usd(p.price.input)} in / ${usd(p.price.output)} out per million tokens`;
}
