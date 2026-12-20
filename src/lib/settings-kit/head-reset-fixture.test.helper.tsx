// A DOM mount fixture for item 75b (Settings kit): PageView with the reset drawer over one form, so a test can press
// the section's head reset and read the form's fields. Test-side only (never in a screen's chunk).
import type { FormBinding, Page } from "../../../shared/settings-kit";
import { PageView, type PageWords } from "../../components/form/page";
import { RESET_ITEM_DRAWER } from "../../components/form/reset-button";

export function HeadReset(props: { page: Page<any>; form: FormBinding<any>; words: PageWords }) {
  return <PageView page={props.page} forms={[props.form]} words={props.words} rowDrawers={{ reset: RESET_ITEM_DRAWER }} />;
}
