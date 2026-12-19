/**
 * The parts of each Settings screen the frame draws, not the screen itself: its heading (the title), the where-kept
 * and save words beside it, its way in (the rail's entry), the footer's line naming its field problems, and the
 * banner or line its chunk shows while failed or loading. Each carries the mark `frame:<screen>#<part>`
 * (SettingsDialog), so a screen's own parity check (the kit's R1) skips exactly these. DOM-free.
 */
export const FRAME_DRAWS = ["heading", "where", "way-in", "field-problems", "chunk-error", "chunk-loading"] as const;

export type FrameDraw = (typeof FRAME_DRAWS)[number];

/** The mark a part the frame draws for a screen carries. */
export const frameMark = <S extends string>(screen: S, part: FrameDraw): `frame:${S}#${FrameDraw}` => `frame:${screen}#${part}`;
