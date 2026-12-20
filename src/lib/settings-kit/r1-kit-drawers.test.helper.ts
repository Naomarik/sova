// Kit drawers for the R1 fixture screens, loaded through the SSR compiler so natively imported fixture modules
// (r1-options, r1-states) never pull a .tsx component through bun's JSX transform.
// @ts-expect-error untyped .mjs import
import { importSsr } from "../align-card-ssr.mjs";

const resolveBare = (s: string) => import.meta.resolve(s);
const button = await importSsr(new URL("../../components/form/button-item.tsx", import.meta.url), resolveBare);
const group = await importSsr(new URL("../../components/form/group.tsx", import.meta.url), resolveBare);
const reset = await importSsr(new URL("../../components/form/reset-button.tsx", import.meta.url), resolveBare);
const fold = await importSsr(new URL("../../components/form/fold.tsx", import.meta.url), resolveBare);
const needsWrite = await importSsr(new URL("../../components/form/needs-write-banner.tsx", import.meta.url), resolveBare);

export const TEST_BUTTON_DRAWER = button.BUTTON_ITEM_DRAWER;
export const TEST_GROUP_DRAWER = group.GROUP_DRAWER;
export const TEST_RESET_DRAWER = reset.RESET_ITEM_DRAWER;
export const TEST_FOLD_DRAWER = fold.FOLD_DRAWER;
export const TEST_NEEDS_WRITE_DRAWER = needsWrite.NEEDS_WRITE_BANNER_DRAWER;
