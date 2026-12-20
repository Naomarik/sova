// A DOM mount fixture for Decisions' Fallback section (Kit 169): the real page section drawn by the kit's PageView
// with this screen's own page data, words, views, editors, actions and row drawers. Test-side only.
import type { FormBinding, Page } from "../../shared/settings-kit";
import { PageView } from "../components/form/page";
import { DECISIONS_ACTIONS, DECISIONS_EDITORS, DECISIONS_ROW_DRAWERS, DECISIONS_VIEWS, DECISIONS_WORDS } from "../components/DecisionSettings";
import { PAGE } from "./settings-pages/decisions";

export function FallbackSection(props: { form: FormBinding<any> }) {
  const page = { ...PAGE, sections: PAGE.sections.filter((s) => s.id === "fallback") } as unknown as Page<"decisions">;
  return (
    <PageView
      page={page}
      forms={[props.form]}
      words={DECISIONS_WORDS}
      views={DECISIONS_VIEWS}
      editors={DECISIONS_EDITORS}
      actions={DECISIONS_ACTIONS}
      rowDrawers={DECISIONS_ROW_DRAWERS}
    />
  );
}
