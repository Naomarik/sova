// A DOM mount fixture for Memory's Summarizer section (Kit 169): the real page section drawn by the kit's PageView
// with this screen's own page data, words, drawers and production MEMORY_VALUES. Test-side only.
import type { FormBinding, OfferRead, Page } from "../../shared/settings-kit";
import { PageView } from "../components/form/page";
import { MEMORY_ROW_DRAWERS, MEMORY_VALUES, MEMORY_WORDS } from "../components/MemorySettings";
import { MEMORY_OFFER } from "./memory-screen";
import { PAGE } from "./settings-pages/memory";

export function SummarizerSection(props: { form: FormBinding<any>; offer?: OfferRead }) {
  const page = { ...PAGE, sections: PAGE.sections.filter((s) => s.id === "summarizer") } as unknown as Page<"memory">;
  return (
    <PageView
      page={page}
      forms={[props.form]}
      words={MEMORY_WORDS}
      views={{ "how-it-works": () => null, "how-it-works-place": () => null }}
      rowDrawers={MEMORY_ROW_DRAWERS}
      values={MEMORY_VALUES}
      offer={props.offer ?? MEMORY_OFFER}
    />
  );
}
