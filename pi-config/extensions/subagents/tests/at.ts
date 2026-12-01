// Test helpers for strict index access: the item a test expects, failing it when missing.
import assert from "node:assert/strict";

/** xs[i] (a negative i counts from the end), failing the test when it is missing. */
export function at<T>(xs: readonly T[], i: number): T {
	const v = xs[i < 0 ? xs.length + i : i];
	if (v === undefined) assert.fail(`no item ${i} (length ${xs.length})`);
	return v;
}

/** The value, failing the test when it is undefined or null. */
export function defined<T>(value: T | null | undefined, what = "value"): T {
	if (value === undefined || value === null) assert.fail(`${what} is missing`);
	return value;
}
