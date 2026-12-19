/**
 * The Quack tile duck (plan docs/plans/done/2026-12-05-tiles-a.md D13), one file per variant:
 * /ducks/quack-tile/<variant>.svg holds the kit render (web/src/assets/quack/, ops/sync_ducks.py) as
 * <symbol id="qk">. The tile draws it with <use href="…#qk">, so the page HTML stays small (an
 * inline symbol cost about 1.1 KB gzip on the home page) and the browser caches the file like any duck.
 */
import type { APIRoute } from "astro";
import kit from "../../../assets/quack/quack.json";
import { quackSymbol, QUACK_VARIANTS } from "../../../lib/tiles-a";

const files = import.meta.glob<string>("../../../assets/quack/*.svg", { query: "?raw", import: "default", eager: true });

export function getStaticPaths() {
  return QUACK_VARIANTS.map((variant) => ({ params: { variant } }));
}

export const GET: APIRoute = ({ params }) => {
  const svg = files[`../../../assets/quack/${params.variant}.svg`] ?? "";
  const body = `<svg xmlns="http://www.w3.org/2000/svg">${quackSymbol(svg, "qk", (kit as any).timing?.openMs ?? 80).replace('id="qk-qk"', 'id="qk"')}</svg>`;
  return new Response(body, { headers: { "Content-Type": "image/svg+xml" } });
};
