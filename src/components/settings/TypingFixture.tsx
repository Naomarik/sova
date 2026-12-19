/**
 * The typing fixture page: one kit page over real declarations, one row for every control kind the declarations
 * use, drawn only when the Chrome typing check asks for it (src/components/settings/screens.tsx checks the test's
 * flag on the Alignment tab). Never in the rail, never in the app's first load or the Settings frame.
 *
 * `window.__typingFixture.push(patch)` changes the fixture's in-memory server document and reads the form again:
 * the fresh server answer landing while someone is typing, which the rows must take without rebuilding a box.
 */
import { onCleanup, onMount } from "solid-js";
import { ALIGNMENT } from "../../../shared/settings/alignment";
import type { Decl } from "../../../shared/settings/declare";
import { MESH } from "../../../shared/settings/mesh";
import { MODELS } from "../../../shared/settings/models";
import { OVERSEER } from "../../../shared/settings/overseer";
import { PageView, type FormWords } from "../form/page";
import { knowDeclarations } from "../../lib/settings-kit/declarations";
import { createForm } from "../../lib/settings-kit/form";
import { solidCells } from "../../lib/settings-kit/solid";
import { TYPING_FIXTURE_IDS, TYPING_FIXTURE_PAGE, typingFixtureServer, typingFixtureSpec } from "../../lib/settings/typing-fixture";

const DECLS: Record<string, Decl> = { ...ALIGNMENT, ...MESH, ...MODELS, ...OVERSEER };
knowDeclarations(DECLS);

/** The fixture's own declarations, for the frame's head words. */
export const TYPING_FIXTURE_DECLS: readonly Decl[] = TYPING_FIXTURE_IDS.map((id) => DECLS[id]!);

const server = typingFixtureServer();
const form = createForm(
  typingFixtureSpec(server),
  async () => {
    throw new Error("the typing fixture makes no network requests");
  },
  solidCells,
);

const WORDS: FormWords = { readFailed: "Couldn't read the typing fixture." };

interface TypingFixtureApi {
  /** The server changed these settings and the page read them again (a fresh answer landing while someone types). */
  push(patch: Record<string, unknown>): Promise<void>;
  doc(): Record<string, unknown>;
}

export function TypingFixture() {
  onMount(() => {
    (window as unknown as { __typingFixture?: TypingFixtureApi }).__typingFixture = {
      push(patch) {
        server.push(patch);
        return form.load();
      },
      doc: () => ({ ...server.doc }),
    };
    void form.load();
  });
  onCleanup(() => {
    delete (window as unknown as { __typingFixture?: TypingFixtureApi }).__typingFixture;
  });
  return <PageView page={TYPING_FIXTURE_PAGE} forms={[form]} words={WORDS} />;
}
