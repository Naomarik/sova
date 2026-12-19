// Type cases for item 85 (src/components/form/page.tsx `PageView`): a page with one form names its own
// `readFailed`; a page with more than one form also names `readFailedPage` (the one failed-read banner's
// title). Checked by tsc; never imported or run.
import type { FormBinding, Page } from "../../../shared/settings-kit";
import { PageView } from "../../components/form/page";

const PAGE: Page<"alignment"> = { screen: "alignment", sections: [] };
declare const form: FormBinding<any>;

export const ONE_FORM = <PageView page={PAGE} forms={[form]} words={{ readFailed: "Couldn't read the alignment settings." }} />;
export const TWO_FORMS = <PageView page={PAGE} forms={[form, form]} words={{ readFailed: "Couldn't read it.", readFailedPage: "Couldn't load the alignment settings." }} />;
// @ts-expect-error a page with more than one form names readFailedPage: its one failed-read banner's title
export const TWO_FORMS_MISSING = <PageView page={PAGE} forms={[form, form]} words={{ readFailed: "Couldn't read it." }} />;
