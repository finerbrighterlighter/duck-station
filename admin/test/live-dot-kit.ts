/**
 * Test helpers for the red dot (decisions "Red dot", 2026-12-04): TileView draws the dot in a
 * wrapper [data-live-dot] with the screen-reader text "Live now: ", hidden while the rule says no.
 */
/** The label as a screen reader hears it: a hidden red dot wrapper (and its "Live now: ") is left out. */
export const kText = (el: Element): string =>
  [...el.querySelector(".k")!.childNodes].filter((n) => !(n instanceof HTMLElement && n.hidden)).map((n) => n.textContent).join("");
/** True when the red dot shows. */
export const dotOn = (el: Element): boolean => !!el.querySelector(".k [data-live-dot]:not([hidden])");
/** True when the tile can show a dot (the wrapper is there, shown or hidden). */
export const dotMay = (el: Element): boolean => !!el.querySelector(".k [data-live-dot]");
