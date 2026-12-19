// A form that joins the footer's registry after the footer first read it (src/lib/settings-draft.ts): with screens
// loaded on demand, a screen's forms join as its chunk loads, after the dialog's first read. The registry's version
// signal makes every read of it (the footer's unsaved list, the first-failed jump, the close-hold, gatedForms) run
// again at once, on register and on leave.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemo, createRoot } from "solid-js";
import type { FormStatus } from "../../shared/settings-kit";
import { dirtyForms, failedForms, formNames, gatedForms, heldEdits, joinFooter, registerHeldEdit, savingAny } from "./settings-draft";

/**
 * A staged form whose state is plain functions, never signals: the reads below can only see it join or leave
 * through the registry's own version, so nothing else can make them run again.
 */
function lateForm(label: string, over: Partial<Record<"saving", () => boolean>> = {}): FormStatus {
  return {
    screen: "alignment",
    label,
    saves: "staged",
    load: async () => {},
    loaded: () => true,
    loadError: () => null,
    dirty: () => true,
    problem: () => null,
    saving: over.saving ?? (() => false),
    error: () => ({ message: "Couldn't save it.", partial: false }),
    save: async () => ({ status: "saved", notes: [] }),
    discard: () => {},
    reset: () => {},
  } as unknown as FormStatus;
}

test("a form that joins after the footer's first read is seen at once by the footer, the first-failed jump, gatedForms and the close-hold; and gone at once when it leaves", () => {
  createRoot((dispose) => {
    const label = "Late Screen";
    const named = (list: readonly { label: string }[]) => list.some((f) => f.label === label);
    // The dialog's reads, made before the screen's chunk came.
    const footer = createMemo(() => formNames(dirtyForms()));
    const firstFailed = createMemo(() => failedForms()[0]?.label ?? null);
    const gated = createMemo(() => named(gatedForms()));
    const hold = createMemo(() => named(heldEdits()));
    assert.ok(!footer().includes(label) && !gated() && !hold());

    // The chunk loads: its form joins the footer, its own-confirm edit the close-hold.
    const leaveForm = joinFooter(lateForm(label));
    const leaveHeld = registerHeldEdit({ tab: "alignment", label, dirty: () => true, discard: () => {} });
    assert.ok(footer().includes(label), `the footer's unsaved list misses the late form: "${footer()}"`);
    assert.equal(firstFailed(), label, "the first-failed jump misses the late form");
    assert.ok(gated(), "gatedForms misses the late form");
    assert.ok(hold(), "the close-hold misses the late held edit");

    // It leaves: each read drops it at once, and a second leave does nothing.
    leaveForm();
    leaveHeld();
    leaveForm();
    assert.ok(!footer().includes(label), `the footer still names the form that left: "${footer()}"`);
    assert.equal(firstFailed(), null, "the first-failed jump still goes to the form that left");
    assert.ok(!gated(), "gatedForms still has the form that left");
    assert.ok(!hold(), "the close-hold still has the held edit that left");
    dispose();
  });
});

test("a second leave never takes another form with it", () => {
  createRoot((dispose) => {
    const named = (label: string) => gatedForms().some((f) => f.label === label);
    const names = createMemo(() => gatedForms().map((f) => f.label));
    const leaveFirst = joinFooter(lateForm("First Late"));
    const leaveSecond = joinFooter(lateForm("Second Late"));
    leaveFirst();
    leaveFirst();
    assert.ok(!named("First Late"), "the first form is still there after it left");
    assert.ok(named("Second Late"), "a second leave of the first form took the second one with it");
    assert.ok(names().includes("Second Late") && !names().includes("First Late"), `the read after the leaves: ${names().join(", ")}`);
    leaveSecond();
    dispose();
  });
});

test("savingAny sees a form that joins late while its save runs", () => {
  createRoot((dispose) => {
    const saving = createMemo(() => savingAny());
    assert.equal(saving(), false);
    const leave = joinFooter(lateForm("Saving Late", { saving: () => true }));
    assert.equal(saving(), true, "savingAny misses a late form whose save runs");
    leave();
    assert.equal(saving(), false, "savingAny still counts the form that left");
    dispose();
  });
});
