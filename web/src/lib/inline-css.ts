/**
 * Tile CSS that goes into the page only where the tile is drawn (plan 2026-12-05-hugo-tiles H12):
 * components/tiles/inline/<Type>.css, read raw, minified by miniCss, written once per page by
 * InlineCss.astro. The home stylesheet holds every <style is:global> of every imported tile, so a
 * tile that is not on the board would still cost bytes there.
 */
/** A small CSS minifier for hand-written CSS: comments, line breaks, spaces around { } ; , and after ":".
 *  Spaces inside calc() and before ":" (descendant pseudo-classes) stay. */
export function miniCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*([{};,])\s*/g, "$1")
    .replace(/:\s+/g, ":")
    .replace(/;}/g, "}")
    .trim();
}
