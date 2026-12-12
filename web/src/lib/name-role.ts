/**
 * Name tile role line (owner, 2026-12-12: "position line under the Hero ... from one of the admin
 * portal boxes"): settings.role, a bold line under the line, the line's size, at most 2 lines.
 * Name.astro and the admin board (TileView.tsx) render it the same way.
 *
 * The look is an inline style on the element, so a tile without a role builds the same bytes as
 * before. The name keeps its size (owner, 2026-12-12: no shrink); the owner makes the Name tile
 * taller instead. ops/check_layout.js names the role line when it does not fit.
 */
/** A Name tile tick (owner, 2026-12-12: "tick to show"): a missing key is on; false (or "false" from an older CLI) is off. */
export const shown = (v: unknown): boolean => v !== false && v !== "false";

/** One line of text: the admin text boxes allow new lines (owner 2026-12-12); the tile shows each as a space. */
const flat = (v: unknown): string => String(v ?? "").replace(/\s*\n\s*/g, " ");

/** The role text the tile shows: empty when not set or when show_role is off (the text stays in the record). */
export const roleOf = (s: Record<string, unknown> | undefined): string => (shown(s?.show_role) ? flat(s?.role).trim() : "");

/** The line the tile shows: none when show_line is off (the text stays in the record). Untrimmed, as before. */
export const lineOf = (s: Record<string, unknown> | undefined): string | undefined =>
  shown(s?.show_line) && s?.line ? flat(s.line) : undefined;

export const ROLE_STYLE = "font-weight:700;--ll:2";
