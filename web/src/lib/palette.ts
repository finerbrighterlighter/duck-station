/**
 * Hex values of the four block and tile colours (A-F8, streamline 2026-12-08). The CSS is the
 * truth: styles/tokens.css (light) and styles/dark.css (dark mode). TypeScript code that needs a
 * hex value (theme-color metas, portrait paper) reads it here; test/palette.test.ts parses both
 * CSS files and fails when a value here drifts from them.
 */
import type { TileColour } from "./tiles";

/** Hex of each tile colour in light mode (tokens.css: --yellow, --navy, --grey, --white). */
export const TONE_HEX: Readonly<Record<TileColour, string>> = { yellow: "#FFDC00", navy: "#00205B", light: "#F2F2F2", white: "#FFFFFF" };
/** Hex of each tile colour in dark mode (dark.css :root: --yellow, --navy-f, --grey, --white). */
export const DARK_TONE_HEX: Readonly<Record<TileColour, string>> = { yellow: "#E9C400", navy: "#1D3F85", light: "#1A2231", white: "#0D121C" };
/** The CSS custom property of each tile colour. */
export const TONE_VAR: Readonly<Record<TileColour, string>> = { yellow: "--yellow", navy: "--navy", light: "--grey", white: "--white" };
