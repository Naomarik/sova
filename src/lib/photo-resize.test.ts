import assert from "node:assert/strict";
import { test } from "node:test";
import { attachAnnouncement } from "./images";
import { attachPlan, fitEdge, type AttachPlan } from "./photo-resize";

const EDGE = 2000;
const LIMIT = 5 * 1024 * 1024;

test("fitEdge: the longest side ends at the edge, either way round, never enlarged, never 0", () => {
  assert.deepEqual(fitEdge(6000, 4000, EDGE), { width: 2000, height: 1333, scaled: true });
  assert.deepEqual(fitEdge(4000, 6000, EDGE), { width: 1333, height: 2000, scaled: true });
  assert.deepEqual(fitEdge(2000, 1500, EDGE), { width: 2000, height: 1500, scaled: false });
  assert.deepEqual(fitEdge(640, 480, EDGE), { width: 640, height: 480, scaled: false });
  assert.deepEqual(fitEdge(1, 10000, EDGE), { width: 1, height: 2000, scaled: true });
});

// The agreed rule over its edges: type × bytes (at, over the limit) × upright size (unknown, at,
// over the edge, landscape and portrait).
test("attachPlan: photos always come down to the edge; screenshots only when over the limit; a GIF never", () => {
  const types = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", ""];
  const bytes = [1, LIMIT, LIMIT + 1, 40 * LIMIT];
  const sizes = [undefined, { width: 2000, height: 1200 }, { width: 1200, height: 2000 }, { width: 2001, height: 900 }, { width: 3024, height: 4032 }, { width: 8064, height: 6048 }];
  for (const type of types)
    for (const b of bytes)
      for (const size of sizes) {
        const plan: AttachPlan = attachPlan(type, b, LIMIT, size, EDGE);
        const at = `${type || "(none)"} ${b} B ${size ? `${size.width}x${size.height}` : "unmeasured"}: ${JSON.stringify(plan)}`;
        const over = b > LIMIT;
        const tooWide = !!size && Math.max(size.width, size.height) > EDGE;
        const photo = type === "image/jpeg";
        const flat = type === "image/png" || type === "image/webp";
        // What can't be redrawn (an animation, a type we don't take) is never touched.
        if (!photo && !flat) {
          assert.equal(plan.action, "keep", at);
          continue;
        }
        // A screenshot under the limit is sent as it is, however wide: no need to look at it.
        if (flat && !over) {
          assert.equal(plan.action, "keep", at);
          continue;
        }
        // Every other decision needs the picture's upright size first.
        if (!size) {
          assert.equal(plan.action, "measure", at);
          continue;
        }
        // A photo already within both edge and limit isn't saved again.
        if (photo && !tooWide && !over) {
          assert.equal(plan.action, "keep", at);
          continue;
        }
        assert.equal(plan.action, "redraw", at);
        if (plan.action !== "redraw") continue;
        assert.ok(Math.max(plan.width, plan.height) <= EDGE, `never past the edge: ${at}`);
        assert.ok(plan.width <= size.width && plan.height <= size.height, `never enlarged: ${at}`);
        assert.ok(Math.abs(plan.width / plan.height - size.width / size.height) < 0.01, `shape kept: ${at}`);
        if (tooWide) assert.equal(Math.max(plan.width, plan.height), EDGE, `down to the edge, not below: ${at}`);
        // A photo stays a JPEG; a screenshot stays a PNG when that fits, else becomes a JPEG.
        assert.deepEqual(plan.types, photo ? ["image/jpeg"] : ["image/png", "image/jpeg"], at);
      }
});

test("attachAnnouncement: how many attached, how many of them made smaller, then each refusal", () => {
  assert.equal(attachAnnouncement(1, 0, []), "1 image attached.");
  assert.equal(attachAnnouncement(1, 1, []), "1 image attached, resized.");
  assert.equal(attachAnnouncement(3, 2, []), "3 images attached, 2 of them resized.");
  assert.equal(
    attachAnnouncement(1, 1, [
      { name: "loop.gif", reason: "Over 5 MB" },
      { name: "a.heic", reason: "Unsupported type" },
    ]),
    "1 image attached, resized. loop.gif wasn't attached. Over 5 MB. a.heic wasn't attached. Unsupported type.",
  );
  assert.equal(attachAnnouncement(0, 0, []), "");
});
