// The Settings kit's page contract (shared/settings-kit/page.ts) and its folder of pages (src/lib/settings-pages/).
// The type checker holds what a page may say; the lines marked @ts-expect-error below are the cases it must
// refuse, so `pnpm run typecheck` fails if the contract stops refusing one. The run checks the folder is complete.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Page, RowCopy, SettingIdsOf, ValueOf } from "../../shared/settings-kit";
import { SCREENS } from "../../shared/settings/declare";
import { PAGES } from "./settings-pages/index";

type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2 ? true : false;
const holds = <T extends true>(_: T): void => {};

holds<Equal<ValueOf<"alignment.style">, "pm" | "simplified" | "default">>(true);
holds<Equal<SettingIdsOf<"alignment">, "alignment.eagerness" | "alignment.style" | "alignment.visuals" | "alignment.review">>(true);

const choices = { eager: { label: "Eager" }, careful: { label: "Careful" } } as const;
export const REFUSED: Page<"alignment">[] = [
  // @ts-expect-error a page draws only its own screen's settings
  { screen: "alignment", sections: [{ id: "x", items: [{ row: "general.recent" }] }] },
  // @ts-expect-error a choice's row gives every option's words
  { screen: "alignment", sections: [{ id: "x", items: [{ row: "alignment.eagerness", copy: { choices: { eager: { label: "Eager" } } } }] }] },
  // @ts-expect-error and no words for an option it doesn't have
  { screen: "alignment", sections: [{ id: "x", items: [{ row: "alignment.eagerness", copy: { choices: { ...choices, eager2: { label: "?" } } } }] }] },
  // @ts-expect-error a choice's row can't leave its options unnamed
  { screen: "alignment", sections: [{ id: "x", items: [{ row: "alignment.eagerness" }] }] },
];
// A switch names no options.
export const SWITCH: RowCopy<boolean> = { hint: "On or off." };
// @ts-expect-error a page is its screen's: Alignment's page can't say it is General's
export const WRONG_SCREEN: Page<"alignment"> = { screen: "general", sections: [] };

test("every screen has its page file, and the index gathers exactly those", () => {
  const files = readdirSync(join(import.meta.dirname, "settings-pages"))
    .filter((f) => f.endsWith(".ts") && f !== "index.ts")
    .map((f) => f.slice(0, -3))
    .sort();
  assert.deepEqual(files, [...SCREENS].sort());
  assert.deepEqual(Object.keys(PAGES).sort(), [...SCREENS].sort());
  for (const s of SCREENS) assert.equal(PAGES[s].screen, s, `${s}'s page says it is ${PAGES[s].screen}'s`);
});
