/**
 * The typing fixture page: one kit page over real declarations, one row for every control kind the declarations
 * use, mounted by the Chrome typing check from its own test-only bundle into the open Settings dialog. Never in
 * the app's import graph or build. A second page carries Kit 119's immediate switch and ButtonRow over two
 * test-only routes (/__kit119/switch and /__kit119/action) that the Chrome file holds with page.route.
 *
 * `window.__typingFixture.push(patch)` changes the fixture's in-memory server document and reads the form again:
 * the fresh server answer landing while someone is typing, which the rows must take without rebuilding a box.
 */
import { onCleanup, onMount } from "solid-js";
import { ALIGNMENT } from "../../shared/settings/alignment";
import type { Decl } from "../../shared/settings/declare";
import { GENERAL } from "../../shared/settings/general";
import { MESH } from "../../shared/settings/mesh";
import { MODELS } from "../../shared/settings/models";
import { OVERSEER } from "../../shared/settings/overseer";
import type { Transport } from "../../shared/settings-kit";
import { PageView, type FormWords } from "../../src/components/form/page";
import { MODEL_ROW_DRAWER } from "../../src/components/form/model-row";
import { LIST_ROW_DRAWER } from "../../src/components/form/list-row";
import { BUTTON_ITEM_DRAWER } from "../../src/components/form/button-item";
import { createAction } from "../../src/lib/settings-kit/actions";
import { knowDeclarations } from "../../src/lib/settings-kit/declarations";
import { createForm } from "../../src/lib/settings-kit/form";
import { solidCells } from "../../src/lib/settings-kit/solid";
import {
  TYPING_FIXTURE_ACTION,
  TYPING_FIXTURE_ACTION_ID,
  TYPING_FIXTURE_IDS,
  TYPING_FIXTURE_KIT119_ID,
  TYPING_FIXTURE_KIT119_PAGE,
  TYPING_FIXTURE_PAGE,
  typingFixtureKit119Spec,
  typingFixtureServer,
  typingFixtureSpec,
} from "./data";

const DECLS: Record<string, Decl> = {
  ...ALIGNMENT,
  ...MESH,
  ...MODELS,
  ...OVERSEER,
  [TYPING_FIXTURE_KIT119_ID]: GENERAL[TYPING_FIXTURE_KIT119_ID],
  [TYPING_FIXTURE_ACTION_ID]: TYPING_FIXTURE_ACTION,
};
knowDeclarations(DECLS);

/** The fixture's own declarations, for the frame's head words. */
export const TYPING_FIXTURE_DECLS: readonly Decl[] = TYPING_FIXTURE_IDS.map((id) => DECLS[id]!);

const server = typingFixtureServer();
const fetchTransport: Transport = (path, init) => fetch(path, init);
const form = createForm(typingFixtureSpec(server), fetchTransport, solidCells);
const kit119Form = createForm(typingFixtureKit119Spec(), fetchTransport, solidCells);
const kit119Action = createAction(
  TYPING_FIXTURE_ACTION,
  async (t) => {
    const r = await t("/__kit119/action", { method: "POST" });
    return r.ok ? { status: "saved", notes: [] } : { status: "failed", message: "The kit 119 fixture press failed.", partial: false };
  },
  fetchTransport,
  solidCells,
  { busy: "Pressing…" },
);

const WORDS: FormWords = { readFailed: "Couldn't read the typing fixture." };
const KIT119_WORDS: FormWords = { readFailed: "Couldn't read the kit 119 fixture." };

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
    void kit119Form.load();
  });
  onCleanup(() => {
    delete (window as unknown as { __typingFixture?: TypingFixtureApi }).__typingFixture;
  });
  return (
    <>
      <PageView page={TYPING_FIXTURE_PAGE} forms={[form]} words={WORDS} rowDrawers={{ model: MODEL_ROW_DRAWER, list: LIST_ROW_DRAWER }} />
      <PageView page={TYPING_FIXTURE_KIT119_PAGE} forms={[kit119Form]} words={KIT119_WORDS} actions={{ [TYPING_FIXTURE_ACTION_ID]: kit119Action }} rowDrawers={{ button: BUTTON_ITEM_DRAWER }} />
    </>
  );
}
