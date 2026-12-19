/**
 * The typing fixture's test-only entry: the Chrome file builds this file as its own IIFE bundle
 * (server/typing-fixture-build.test.helper.ts) and injects it into an open Sova page, then calls
 * `TypingFixture.mount(container)` over the real dialog. Nothing in the app imports it.
 */
import { render } from "solid-js/web";
import { TypingFixture } from "./Fixture";

/** Mounts the fixture page in `root` (inside the open Settings dialog's panel, so the real frame CSS applies). */
export function mount(root: HTMLElement): void {
  render(() => <TypingFixture />, root);
}
