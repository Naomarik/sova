// Run: pnpm test -- src/lib/accounts-provider-on-open.test.ts
// The exclusivity proof for the on-open one-of group `accounts-provider` (scripts/on-open-groups.json): at most one
// provider part's editor is mounted at a time. The real panel (src/lib/accounts-parts.tsx, what the screen's entry
// chunk draws) is rendered with the screen's own open-part state (the factory's setOpenPart): opening part A mounts
// only A's body in A's disclosure; opening part B (the screen's own setOpenPart closes A and opens B) mounts only B's
// body — A's editor is gone from the render. The size guard's on-open group marker depends on this.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createSignal, createComponent } from "solid-js";
import { renderToString } from "solid-js/web";
import { ACCOUNT_PARTS, type AccountPart } from "./settings-forms/accounts";
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { AccountsParts } = (await importSsr(new URL("./accounts-parts.tsx", import.meta.url), (s: string) => import.meta.resolve(s))) as {
  AccountsParts: (p: { props: never; ctx: never; body: (part: AccountPart) => string }) => unknown;
};

/** The panel's form/field and factory context stubs the panel reads (the tab field and the live status cells). */
function panelStubs(open: () => AccountPart | null, setOpenPart: (p: AccountPart | null) => void) {
  const tab = { value: () => "claude", pick: () => {}, dirty: () => false };
  const form = { loaded: () => true, loadError: () => null, dirty: () => false };
  const field = { atOnce: () => undefined, form, ...tab };
  const props = { fields: { "accounts.tab": field } };
  const ctx = { live: { keys: { get: () => undefined }, anti: { get: () => undefined } }, open, setOpenPart };
  return { props, ctx };
}

/** Render the real panel over the screen's open-part signal and a stub body naming its part. */
function renderPanel(open: () => AccountPart | null, setOpenPart: (p: AccountPart | null) => void, body: (part: AccountPart) => string): string {
  const { props, ctx } = panelStubs(open, setOpenPart);
  return renderToString(() => createComponent(AccountsParts as never, { props, ctx, body } as never));
}

test("accounts-provider: opening a part mounts only its editor; opening another closes the one before", () => {
  for (const a of ACCOUNT_PARTS) {
    for (const b of ACCOUNT_PARTS) {
      if (a === b) continue;
      const [open, setOpenSignal] = createSignal<AccountPart | null>(a);
      const setOpenPart = (p: AccountPart | null) => setOpenSignal(p);
      const mounts: AccountPart[] = [];
      const body = (part: AccountPart) => {
        mounts.push(part);
        return `[editor:${part}]`;
      };
      const out = renderPanel(open, setOpenPart, body);
      assert.deepEqual(mounts, [a], `${a} open: only ${a}'s editor is mounted`);
      assert.ok(out.includes(`[editor:${a}]`), `${a}: its body is drawn inside its part`);
      for (const other of ACCOUNT_PARTS) if (other !== a) assert.ok(!out.includes(`[editor:${other}]`), `${a} open: ${other}'s editor is not drawn`);

      // The person opens part B: the screen's own setOpenPart closes A and opens B (one part open at a time).
      setOpenPart(b);
      assert.equal(open(), b, `switching to ${b}: ${a} is closed`);
      mounts.length = 0;
      const next = renderPanel(open, setOpenPart, body);
      assert.deepEqual(mounts, [b], `switched ${a} -> ${b}: only ${b}'s editor is mounted`);
      assert.ok(next.includes(`[editor:${b}]`), `${b}: its body is drawn`);
      assert.ok(!next.includes(`[editor:${a}]`), `${a}'s editor is unmounted after switching to ${b}`);
    }
  }
});
