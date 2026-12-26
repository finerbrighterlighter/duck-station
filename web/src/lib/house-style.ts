/**
 * /house-style/ (owner request 2026-12-07): a showcase of the owner's identity from ~/Sandbox/house_style.
 * The files come from ops/sync_house_style.py (web/public/house-style/, never edit the copies); the kit
 * ducks from ops/sync_ducks.py (web/public/ducks/). The page is pages/house-style.astro.
 * test/house-style.test.ts checks that every file named here exists.
 */

import { BAR_MARKS } from "./lockup";

/** The full guide lives in the house-style repo on GitHub. It is not public yet (2026-12-07): the page
 *  links it only when this is true. Turn it on when the owner makes the repo public. */
export const HOUSE_STYLE_REPO_PUBLIC = true;  // public since 2026-12-07
export const HOUSE_STYLE_REPO = "https://github.com/finerbrighterlighter/house-style";

export const BASE = "/house-style/";
export const DUCK_BUILDER = "https://duck.htunteza.com";
export const DUCK_REPO = "https://github.com/finerbrighterlighter/duck-mascot";
export const DUCK_SCREENSAVER = "/animation";
export const HOUSE_WALLPAPERS_REPO = "https://github.com/finerbrighterlighter/house-wallpapers";  // public, 2026-12-08
/** The logo duck as a 512 px PNG on white: the JSON-LD `logo` (lib/jsonld.ts; search engines prefer a PNG of 112 px or more). */
export const SEARCH_LOGO = "logo/favicon/icon-512.png";

export type Licence = "arr" | "ccby";
export const LICENCES: Record<Licence, { label: string; href?: string }> = {
  arr: { label: "All rights reserved" },
  ccby: { label: "CC BY 4.0", href: "https://creativecommons.org/licenses/by/4.0/" },
};

/** One mark: a light-ground file, a dark-ground file (same shape), its size, and where it goes (README "At a glance"). */
export interface Mark { name: string; light: string; dark: string; w: number; h: number; alt: string; use: string }
export const MARKS: Mark[] = [
  { name: "Lockup", light: "lockup/lockup-stacked-navy.svg", dark: "lockup/lockup-stacked-white.svg", w: 3876, h: 1332,
    alt: "The lockup: the logo duck beside the wordmark htun teza, in two lines",
    use: "The full signature. CV, letters, cards, own slides and posters." },
  { name: "Wordmark", light: "wordmark/single-navy.svg", dark: "wordmark/single-white.svg", w: 3548, h: 725,
    alt: "The wordmark: htun teza in lowercase rounded letters",
    use: "The short form. Narrow spaces, and next to institution logos." },
  { name: "Logo duck", light: "logo/duck-navy.svg", dark: "logo/duck-white.svg", w: 556, h: 442,
    alt: "The logo duck: a duck drawn from square cells, with a yellow beak",
    use: "The symbol. Favicon, avatar and software sticker. The name shows elsewhere." },
  { name: "Mascot", light: "mascot/duck.svg", dark: "mascot/duck.svg", w: 512, h: 512,
    alt: "The mascot: a yellow isometric duck",
    use: "The personal mark. Personal pages and side-project READMEs only." },
];

/** Header lockup: single line on wide screens, stacked on phones; navy on light, white on dark. */
export const LOCKUP = {
  single: { light: "lockup/lockup-single-navy.svg", dark: "lockup/lockup-single-white.svg", w: 4815, h: 834 },
  stacked: { light: "lockup/lockup-stacked-navy.svg", dark: "lockup/lockup-stacked-white.svg", w: 3876, h: 1332 },
  alt: "htun teza, with the logo duck",
};

/** The kit ducks of "The ducks" (~12 that show the range). `blueprint/duck` is the line render of the master. */
export const DUCK_PICKS = [
  "duck", "blueprint/duck", "station", "epidemiologist", "data-engineer", "dentist",
  "counterfactual", "burmese-longyi", "norway-winter", "thingyan", "syttende-mai", "rain",
] as const;

export interface KitDuck { name: string; group: string; role: string }
export interface DuckCard { name: string; src: string; alt: string; label: string }

/** The gallery cards: alt text from the kit roles (kit-ducks.json); an unknown duck throws (the build stops). */
export function duckGallery(kit: KitDuck[]): DuckCard[] {
  const role = new Map(kit.map((d) => [d.name, d]));
  return DUCK_PICKS.map((name) => {
    if (name === "blueprint/duck") {
      return { name, src: "/ducks/blueprint/duck.svg", label: "blueprint", alt: "The master duck as a blueprint: lines only, parts apart" };
    }
    const d = role.get(name);
    if (!d) throw new Error(`house-style: ${name} is not a kit duck (kit-ducks.json)`);
    const src = `/ducks/${name}.svg`; // the master as /ducks/duck.svg: dark.css swaps /duck_mascot.svg for the night duck
    return { name, src, label: name === "duck" ? "master" : name, alt: `${name === "duck" ? "The master duck" : `The ${name} duck`}: ${d.role}` };
  });
}

/** Allowed mark-on-ground pairs (house_style chapter 4). Colours are fixed: they do not follow dark mode. */
export const PAIRS: { mark: string; ground: string; fg: string; bg: string; ratio: string; ok: boolean }[] = [
  { mark: "Navy", ground: "white", fg: "#00205B", bg: "#FFFFFF", ratio: "15.47:1", ok: true },
  { mark: "Navy", ground: "yellow", fg: "#00205B", bg: "#FFDC00", ratio: "11.41:1", ok: true },
  { mark: "White", ground: "navy", fg: "#FFFFFF", bg: "#00205B", ratio: "15.47:1", ok: true },
  { mark: "White", ground: "red", fg: "#FFFFFF", bg: "#BA0C2F", ratio: "6.60:1", ok: true },
  { mark: "White", ground: "dark", fg: "#FFFFFF", bg: "#0B0E14", ratio: "19.32:1", ok: true },
  { mark: "Navy", ground: "red", fg: "#00205B", bg: "#BA0C2F", ratio: "2.34:1", ok: false },
  { mark: "White", ground: "yellow", fg: "#FFFFFF", bg: "#FFDC00", ratio: "1.36:1", ok: false },
];

/** Chapter 11 mockups. */
export const MOCKUPS: { file: string; w: number; h: number; alt: string; caption: string }[] = [
  { file: "applications/cv.svg", w: 755, h: 922, caption: "CV",
    alt: "A CV page with the single-line lockup at the top left, then the sections" },
  { file: "applications/cards.svg", w: 800, h: 330, caption: "Business card",
    alt: "A business card: the front with the lockup and role, the back with a large white ht crop on navy" },
  { file: "applications/slides.svg", w: 1400, h: 456, caption: "Slides",
    alt: "A title slide with the stacked lockup, and a content slide with a small ht tile and a bar chart" },
  { file: "applications/github.svg", w: 1240, h: 526, caption: "GitHub",
    alt: "Two README headers: research software with the hex sticker, and a side project with the mascot" },
  { file: "applications/email.svg", w: 720, h: 480, caption: "Email signature",
    alt: "An email that ends with a signature: name, role, links and the lockup" },
];

/** Downloads (house_style chapter 10), each with its licence. Labels name the format and colour. */
export const DOWNLOADS: { name: string; licence: Licence; files: [string, string][] }[] = [
  { name: "Lockup, single line", licence: "arr", files: [
    ["SVG navy", "lockup/lockup-single-navy.svg"], ["SVG white", "lockup/lockup-single-white.svg"],
    ["PDF", "lockup/lockup-single-navy.pdf"], ["PNG 2048 px", "lockup/lockup-single-navy-on-white-2048.png"]] },
  { name: "Lockup, stacked", licence: "arr", files: [
    ["SVG navy", "lockup/lockup-stacked-navy.svg"], ["SVG white", "lockup/lockup-stacked-white.svg"],
    ["PDF", "lockup/lockup-stacked-navy.pdf"], ["PNG 2048 px", "lockup/lockup-stacked-navy-on-white-2048.png"]] },
  { name: "Wordmark", licence: "arr", files: [
    ["SVG navy", "wordmark/single-navy.svg"], ["SVG white", "wordmark/single-white.svg"],
    ["SVG black", "wordmark/single-black.svg"], ["PDF", "wordmark/single-navy.pdf"]] },
  { name: "Logo duck", licence: "arr", files: [
    ["SVG navy", "logo/duck-navy.svg"], ["SVG white", "logo/duck-white.svg"],
    ["SVG avatar", "logo/duck-white-on-navy.svg"], ["PDF", "logo/duck-navy.pdf"]] },
  { name: "Mascot duck", licence: "ccby", files: [["SVG", "mascot/duck.svg"]] },
  { name: "Colour cards", licence: "ccby", files: [["SVG", "guide/colour-cards.svg"]] },
];

/** Every /house-style/ file the site names: the page, plus the JSON-LD logo (the test checks each against web/public/house-style/). */
export function pageFiles(): string[] {
  const out = new Set<string>([LOCKUP.single.light, LOCKUP.single.dark, LOCKUP.stacked.light, LOCKUP.stacked.dark,
    "guide/colour-cards.svg", SEARCH_LOGO, ...BAR_MARKS.map((f) => f.slice(BASE.length))]);
  for (const m of MARKS) { out.add(m.light); out.add(m.dark); }
  for (const m of MOCKUPS) out.add(m.file);
  for (const d of DOWNLOADS) for (const [, f] of d.files) out.add(f);
  return [...out].sort();
}
