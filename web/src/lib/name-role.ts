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

/**
 * Profile fields in the role text (dated roles, 2026-12-18; decisions.md "Dated roles"): "{Job title}, {Affiliation}"
 * shows the profile's job title and affiliation on the build date (lib/dated-profile.ts), so the role line changes
 * on the day the profile changes. A field is its Settings › Contacts label or its key, any case ("{job_title}").
 * An empty field leaves no stray comma. A name that is not a field stays as typed. No braces: the text as before.
 */
export function fillRole(text: string, fields: object | undefined): string {
  if (!fields || !text.includes("{")) return text;
  const identity = fields as Record<string, string>;
  const out = text.replace(/\{([^{}]+)\}/g, (all, name: string) => {
    const key = name.trim().toLowerCase().replace(/\s+/g, "_");
    return Object.hasOwn(identity, key) && typeof identity[key] === "string" ? `\u0000${identity[key]}\u0000` : all;
  });
  // a separator next to an empty field goes: "{Job title}, {Department}" with no department is the title only
  return out.replace(/\u0000\u0000/g, "\u0001").replace(/(\s*[,;·–-]\s*)?\u0001(\s*[,;·–-]\s*)?/g, (_m, a, b) => (a && b ? a : ""))
    .replace(/\u0000/g, "").replace(/\s{2,}/g, " ").trim();
}

/** The role text the tile shows: empty when not set or when show_role is off (the text stays in the record).
 *  `identity`: the profile identity on the build date, for the fields in braces (fillRole). */
export const roleOf = (s: Record<string, unknown> | undefined, identity?: object): string =>
  (shown(s?.show_role) ? fillRole(flat(s?.role).trim(), identity) : "");

/** The line the tile shows: none when show_line is off (the text stays in the record). Untrimmed, as before. */
export const lineOf = (s: Record<string, unknown> | undefined): string | undefined =>
  shown(s?.show_line) && s?.line ? flat(s.line) : undefined;

export const ROLE_STYLE = "font-weight:700;--ll:2";
