/**
 * Text tile links (owner request 2026-12-04, a "contact me" tile): a title link, a text link
 * and the whole-tile link, each a site path, https, mailto: or tel: (lib/text-tile.ts).
 *
 * Unit: textHref and textHrefError (allowed and refused schemes), the Markdown links,
 * textParts (each link type, no link inside a link).
 *
 * Build: a fixture board with a contact tile in each colour, an unsafe link, a tile link over
 * title and text links, a text link over Markdown links, and a title link beside Markdown links.
 * The markup: link names ("Email: ..." / "Phone: ..." visually hidden), rel, plain text for
 * unsafe links. In the browser at 390 px: each title and text link takes a 44 px tap target
 * without moving the text, and a focused link shows a ring in the tile's ring colour.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve as resolvePath } from "node:path";
import { parse, type HTMLElement as HtmlNode } from "node-html-parser";
import { FIXTURES_DIR } from "../src/lib/pb";
import {
  badMdLinks, inlineMd, textHref, textHrefError, textParts,
} from "../src/lib/text-tile";
import { testBrowser } from "./kit";

const WEB = resolvePath(__dirname, "..");
const require = createRequire(import.meta.url);

// the allow list and the migration rules are shared with py/tests/test_text_links.py (plan B6)
const CASES = JSON.parse(readFileSync(join(WEB, "..", "py", "tests", "fixtures", "text_links_cases.json"), "utf-8"));

describe("textHref: allowed links", () => {
  it.each(CASES.allowed as [string, string][])("%s", (raw, out) => {
    expect(textHref(raw)).toBe(out);
    expect(textHrefError(raw)).toBe("");
  });

  it.each(CASES.refused as string[])("refused: %s", (raw) => {
    expect(textHref(raw)).toBe("");
    expect(textHrefError(raw)).not.toBe("");
  });

  it("the errors name the fix", () => {
    expect(textHrefError("http://x.org/")).toMatch(/Use https:\/\//);
    expect(textHrefError("mailto:x")).toMatch(/mailto:you@example\.com/);
    expect(textHrefError("tel:abc")).toMatch(/tel:\+66 2 201 0833/);
    expect(textHrefError("javascript:x")).toMatch(/plain text/);
  });
});

describe("Markdown links", () => {
  it("mailto and tel links carry a hidden Email / Phone hint; unsafe links are plain text", () => {
    expect(inlineMd("[Mail me](mailto:a@b.co) or [call](tel:+66 1)")).toBe(
      '<a href="mailto:a@b.co"><span class="sr-only">Email: </span>Mail me</a> or [call](tel:+66 1)');
    expect(inlineMd("[call](tel:+66-1-234)")).toBe('<a href="tel:+66-1-234"><span class="sr-only">Phone: </span>call</a>');
    expect(inlineMd("[x](http://x.org/) [y](javascript:alert) [z](data:x)")).toBe("x y z");
    expect(inlineMd("[s](https://x.org/)")).toBe('<a href="https://x.org/" rel="noopener">s</a>');
  });

  it("badMdLinks lists the links the site shows as plain text", () => {
    expect(badMdLinks("[a](/a/) [b](http://b.org/) [c](mailto:c)")).toEqual([
      { text: "b", url: "http://b.org/", error: expect.stringMatching(/https/) },
      { text: "c", url: "mailto:c", error: expect.stringMatching(/mailto/) },
    ]);
  });
});

describe("textParts", () => {
  it("a contact tile: an email title link and a phone text link", () => {
    const p = textParts({ title: "you@example.com", title_href: "mailto:you@example.com", text: "+66 2 201 0833", text_href: "tel:+66 2 201 0833" });
    expect(p.tileLink).toBeUndefined();
    expect(p.titleLink).toEqual({ href: "mailto:you@example.com", kind: "mail", external: false, hint: "Email: " });
    expect(p.textLink).toEqual({ href: "tel:+6622010833", kind: "tel", external: false, hint: "Phone: " });
    expect(p.mdLinks).toBe(false);
  });

  it("a tile link turns the title and text links off; a text link turns the Markdown links off", () => {
    const tile = textParts({ title: "A", text: "b", href: "/about/", title_href: "/x/", text_href: "/y/" });
    expect(tile).toMatchObject({ tileLink: { href: "/about/", kind: "internal" }, mdLinks: false });
    expect(tile.titleLink).toBeUndefined();
    expect(tile.textLink).toBeUndefined();
    expect(textParts({ title: "A", text: "[b](/b/)", text_href: "/y/" }).mdLinks).toBe(false);
    expect(textParts({ title: "A", text: "[b](/b/)", title_href: "/y/" })).toMatchObject({ titleLink: { href: "/y/" }, mdLinks: true });
  });

  it("an unsafe link is no link; a link on an absent part is no link; a padder has none", () => {
    expect(textParts({ title: "A", title_href: "javascript:x", href: "http://x.org/" })).toMatchObject({ mdLinks: true });
    expect(textParts({ title: "A", title_href: "javascript:x" }).titleLink).toBeUndefined();
    expect(textParts({ text: "b", title_href: "/x/" }).titleLink).toBeUndefined();
    expect(textParts({ title: "A", text_href: "/x/" }).textLink).toBeUndefined();
    expect(textParts({ title: "A", text: "b", text_href: "/x/", feed: "posts" }).textLink).toBeUndefined();
    const pad = textParts({ href: "/x/", title_href: "/y/" });
    expect(pad).toMatchObject({ empty: true });
    expect(pad.tileLink ?? pad.titleLink ?? pad.textLink).toBeUndefined();
  });

  it("href alone is the whole-tile link", () => {
    expect(textParts({ title: "A", href: "/x/" }).tileLink?.href).toBe("/x/");
  });

  it("internal links get the Burmese twin on /mm/; mail and phone links do not change", () => {
    const p = textParts({ title: "A", text: "b", title_href: "/about/", text_href: "mailto:a@b.co" }, "my");
    expect(p.titleLink?.href).toBe("/mm/about/");
  });
});


// ------------------------------------------------------------------ fixture build

const COLOURS = ["yellow", "navy", "light", "white"] as const;
let tmp = "";
let out = "";
const page = (): HtmlNode => parse(readFileSync(join(out, "index.html"), "utf-8"));
const byId = (doc: HtmlNode, id: string, w: "d" | "p" = "d") => doc.querySelector(`.tiles-${w} [data-tile-id="${id}"]`)!;

function rec(id: string, pos: number, settings: Record<string, any>) {
  const desktop = { position: pos, size: "small", span: { cols: 6, rows: 1 } };
  const phone = { position: pos, size: "wide", span: { cols: 2, rows: 1 } };
  const fields = { type: "Text", size: "small", position: pos, layout: { desktop, phone }, settings, label_mm: "", show_from: null, show_until: null, successor: "" };
  return { id, collectionId: "pbc_tiles", collectionName: "tiles", published: fields, ...fields, pending: false, unpublish: false };
}

const contact = (colour: string) => ({
  title: "you@example.com", title_href: "mailto:you@example.com", text: "+66 2 201 0833", text_href: "tel:+66 2 201 0833",
  heading: "small", colour,
});

beforeAll(() => {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "text-links-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  const tiles = [
    ...COLOURS.map((c, i) => rec(`txcontact${c.padEnd(6, "0")}`, 10 + i, contact(c))),
    rec("txunsafe0000001", 20, { title: "Unsafe", title_href: "javascript:alert(1)", text: "Plain [x](http://x.org/) and [y](data:x)", text_href: "http://x.org/", colour: "white" }),
    rec("txtile000000001", 21, { title: "Tile", text: "See [the CV](/cv/).", href: "/about/", title_href: "/x/", text_href: "/y/", colour: "navy" }),
    rec("txtextmd0000001", 22, { title: "Text link", text: "Call [me](tel:+66-1-234) or [mail](mailto:a@b.co)", text_href: "/contact/", colour: "yellow" }),
    rec("txtitlemd000001", 23, { title: "Write", title_href: "https://example.org/", text: "Or [mail me](mailto:a@b.co?subject=Hi)", colour: "light" }),
  ];
  writeFileSync(join(fx, "tiles.json"), JSON.stringify(tiles));
  out = join(tmp, "dist");
  const env: Record<string, string | undefined> = {
    ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, ASTRO_TELEMETRY_DISABLED: "1",
  };
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], { cwd: WEB, env, stdio: "pipe", timeout: 240_000 });
}, 300_000);

afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

describe("built Text links", () => {
  it("the contact tile: an email title link and a phone text link, named for screen readers", () => {
    for (const w of ["d", "p"] as const) {
      const t = byId(page(), "txcontactyellow", w);
      const ta = t.querySelector("h2.tx-title.tx-has-link > a.tx-link")!;
      expect(ta.getAttribute("href")).toBe("mailto:you@example.com");
      expect(ta.getAttribute("rel")).toBeFalsy();
      expect(ta.querySelector(".sr-only")!.text).toBe("Email: ");
      expect(ta.text).toBe("Email: you@example.com");
      const xa = t.querySelector("p.tx-text.tx-has-link > a.tx-link")!;
      expect(xa.getAttribute("href")).toBe("tel:+6622010833");
      expect(xa.text).toBe("Phone: +66 2 201 0833");
      expect(t.querySelectorAll("a")).toHaveLength(2);
    }
  });

  it("unsafe links show plain text, never a broken link", () => {
    const t = byId(page(), "txunsafe0000001");
    expect(t.querySelectorAll("a")).toHaveLength(0);
    expect(t.querySelector("h2")!.text.trim()).toBe("Unsafe");
    expect(t.querySelector(".tx-text")!.text).toBe("Plain x and y");
  });

  it("no link inside a link: a tile link is the only link; a text link makes Markdown links plain", () => {
    const t = byId(page(), "txtile000000001");
    const links = t.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe("/about/");
    expect(links[0].classList.contains("stretch")).toBe(true);
    expect(t.querySelector(".tx-text")!.text).toBe("See the CV.");

    const x = byId(page(), "txtextmd0000001");
    const xa = x.querySelectorAll("a");
    expect(xa).toHaveLength(1);
    expect(xa[0].getAttribute("href")).toBe("/contact/");
    expect(xa[0].innerHTML).toBe("Call me or mail");
    expect(x.querySelector("h2 a")).toBeNull();

    const m = byId(page(), "txtitlemd000001");
    const ma = m.querySelectorAll("a");
    expect(ma.map((a) => a.getAttribute("href"))).toEqual(["https://example.org/", "mailto:a@b.co?subject=Hi"]);
    expect(ma[0].getAttribute("rel")).toBe("noopener");
    expect(ma[1].text).toBe("Email: mail me");
  });

  it("at 390 px: 44 px tap targets that do not move the text, and a visible focus ring on each colour", async () => {
    const { serve } = require(join(WEB, "..", "ops", "serve_static.js"));
    const srv = await serve(out);
    const browser = await testBrowser(srv.url);
    try {
      const pg = await browser.newPage();
      await pg.setViewport({ width: 390, height: 900 });
      await pg.goto(`${srv.url}/`, { waitUntil: "load" });
      for (const c of COLOURS) {
        const id = `txcontact${c.padEnd(6, "0")}`;
        const r = await pg.evaluate((id: string) => {
          const tile = document.querySelector(`.tiles-p [data-tile-id="${id}"]`) as HTMLElement;
          tile.scrollIntoView({ block: "center" });
          const out: Record<string, any> = { bg: getComputedStyle(tile).backgroundColor };
          // the title link answers a tap 21 px above and below its middle (a 44 px target)
          const a = tile.querySelector("h2 a.tx-link") as HTMLElement;
          const box = a.getBoundingClientRect();
          const cx = box.left + Math.min(20, box.width / 2);
          const cy = box.top + box.height / 2;
          out.title = a.contains(document.elementFromPoint(cx, cy - 21)) && a.contains(document.elementFromPoint(cx, cy + 21));
          // the text link fills its text box, at least 44 px tall
          const x = tile.querySelector("p.tx-text a.tx-link") as HTMLElement;
          const p = x.parentElement!.getBoundingClientRect();
          out.textH = p.height;
          out.text = x.contains(document.elementFromPoint(p.left + 10, p.top + 2)) && x.contains(document.elementFromPoint(p.left + 10, p.bottom - 2));
          return out;
        }, id);
        expect(r.title, `${c} title tap target`).toBe(true);
        expect(r.text, `${c} text tap target`).toBe(true);
        expect(r.textH, `${c} text box height`).toBeGreaterThanOrEqual(44);
        for (const [sel, ring] of [["h2 a.tx-link", "h2 a.tx-link"], ["p.tx-text a.tx-link", "p.tx-text"]]) {
          await pg.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await pg.keyboard.press("Tab"); // keyboard mode, so :focus-visible applies
          await pg.focus(`.tiles-p [data-tile-id="${id}"] ${sel}`);
          const st = await pg.evaluate((q: string) => {
            const el = document.querySelector(q) as HTMLElement;
            const s = getComputedStyle(el);
            return { style: s.outlineStyle, width: s.outlineWidth, colour: s.outlineColor, shadow: s.boxShadow };
          }, `.tiles-p [data-tile-id="${id}"] ${ring}`);
          expect(st.style, `${c} ${sel}`).toBe("solid");
          expect(parseFloat(st.width), `${c} ${sel}`).toBeGreaterThanOrEqual(3);
          expect(st.colour, `${c} ${sel}: the ring differs from the tile`).not.toBe(r.bg);
          expect(st.shadow, `${c} ${sel}`).not.toBe("none");
        }
      }
    } finally {
      await browser.close();
      await srv.close?.();
    }
  }, 120_000);
});
