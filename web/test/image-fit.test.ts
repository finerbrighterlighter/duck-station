/**
 * Image size pass (2026-12-18): lib/image-fit.ts (re-encode oversized post images at the same URL
 * and format, small gallery copies) and the sizes in the post HTML (markdown-core `sizes`).
 */
import { afterAll, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { parse } from "node-html-parser";
import { fit, kindOf, MAX_EDGE, smallCopy, smallName, SMALL_EDGE } from "../src/lib/image-fit";
import { GALLERY_SIZES, galleryNames, render } from "../src/lib/markdown-core";

const dir = mkdtempSync(join(tmpdir(), "htb-image-fit-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Pseudo-random pixels (fixed seed): they compress badly, as a camera photo does. */
function noise(w: number, h: number): Buffer {
  const raw = Buffer.alloc(w * h * 3);
  let x = 12345;
  for (let i = 0; i < raw.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; raw[i] = (x >> 16) & 255; }
  return raw;
}
const img = (w: number, h: number) => sharp(noise(w, h), { raw: { width: w, height: h, channels: 3 } });

describe("fit", () => {
  it("a camera-size JPEG: long edge 1600, still a JPEG, smaller, cached", async () => {
    const input = await img(3200, 2000).jpeg({ quality: 90 }).toBuffer();
    const out = await fit("a_x1.JPG", input, dir);
    expect(out.changed).toBe(true);
    expect([out.width, out.height]).toEqual([MAX_EDGE, 1000]);
    expect(out.bytes.length).toBeLessThan(input.length);
    const m = await sharp(out.bytes).metadata();
    expect([m.format, m.width, m.height]).toEqual(["jpeg", 1600, 1000]);
    // the second call reads the cache
    expect(readdirSync(dir).some((f) => f.endsWith(".bin"))).toBe(true);
    const again = await fit("a_x1.JPG", input, dir);
    expect(again.bytes.equals(out.bytes)).toBe(true);
  });

  it("turns by the EXIF orientation before the metadata goes", async () => {
    // stored 2400x1200 landscape, orientation 6: the camera held it upright (1200x2400)
    const input = await img(2400, 1200).jpeg({ quality: 90 }).withMetadata({ orientation: 6 }).toBuffer();
    const out = await fit("b.jpg", input, dir);
    expect([out.width, out.height]).toEqual([800, 1600]);
    const m = await sharp(out.bytes).metadata();
    expect([m.width, m.height, m.orientation]).toEqual([800, 1600, undefined]);
  });

  it("a small file: the same bytes, with the size the browser shows", async () => {
    const input = await img(800, 600).jpeg({ quality: 80 }).withMetadata({ orientation: 6 }).toBuffer();
    const out = await fit("c.jpeg", input, dir);
    expect(out.changed).toBe(false);
    expect(out.bytes).toBe(input);
    expect([out.width, out.height]).toEqual([600, 800]);
  });

  it("an original over 500 KB is re-encoded; the same bytes under the 1 MB rule (live release) are not", async () => {
    const input = await img(500, 450).png({ compressionLevel: 0 }).toBuffer();
    const big = input.length;
    expect(big).toBeGreaterThan(500 * 1024);
    expect(big).toBeLessThan(1024 * 1024);
    expect((await fit("o.png", input, dir, 500 * 1024)).changed).toBe(true);
    expect((await fit("o.png", input, dir)).changed).toBe(false);
  });

  it("over 1 MB at 1600 px or less: re-encoded at the same size (PNG stays PNG)", async () => {
    const input = await img(1200, 1200).png({ compressionLevel: 0 }).toBuffer();
    expect(input.length).toBeGreaterThan(1024 * 1024);
    const out = await fit("d.png", input, dir);
    expect(out.changed).toBe(true);
    expect([out.width, out.height]).toEqual([1200, 1200]);
    expect((await sharp(out.bytes).metadata()).format).toBe("png");
  });

  it("WebP stays WebP and never grows", async () => {
    const input = await img(2000, 1000).webp({ quality: 95 }).toBuffer();
    const out = await fit("e.webp", input, dir);
    expect(out.changed).toBe(true);
    expect((await sharp(out.bytes).metadata()).format).toBe("webp");
    expect([out.width, out.height]).toEqual([1600, 800]);
  });

  it("a result that is not smaller: the original bytes", async () => {
    // noise at q70 is over 1 MB; q80 of it is larger still
    const input = await img(1600, 1600).jpeg({ quality: 70, mozjpeg: true }).toBuffer();
    expect(input.length).toBeGreaterThan(1024 * 1024);
    const out = await fit("f.jpg", input, dir);
    expect(out.changed).toBe(false);
    expect(out.bytes).toBe(input);
  });

  it("GIF, SVG, wrong format and unreadable bytes: unchanged", async () => {
    const gif = await img(2000, 100).gif().toBuffer();
    const g = await fit("g.gif", gif, dir);
    expect([g.changed, g.bytes === gif, g.width, g.height]).toEqual([false, true, 2000, 100]);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="10"/>');
    expect(await fit("h.svg", svg, dir)).toEqual({ bytes: svg, changed: false });
    const png = await img(2000, 100).png().toBuffer(); // a PNG under a .jpg name
    const w = await fit("i.jpg", png, dir);
    expect([w.changed, w.bytes === png, w.width]).toEqual([false, true, 2000]);
    const junk = Buffer.from("not an image");
    expect(await fit("j.jpg", junk, dir)).toEqual({ bytes: junk, changed: false });
  });

  it("kinds and the small name", () => {
    expect(["a.JPG", "a.jfif", "a.png", "a.webp", "a.gif", "a.svg", "a"].map(kindOf))
      .toEqual(["jpeg", "jpeg", "png", "webp", undefined, undefined, undefined]);
    expect(smallName("bds_convo_1_piy5mm16n8.JPG")).toBe("bds_convo_1_piy5mm16n8.small.JPG");
  });
});

describe("smallCopy", () => {
  it("short edge 600, same format; none for an image that is already small", async () => {
    const full = await fit("k.jpg", await img(1600, 1200).jpeg({ quality: 80 }).toBuffer(), dir);
    const s = await smallCopy("k.jpg", full, dir);
    expect(s && [s.width, s.height]).toEqual([800, SMALL_EDGE]);
    expect((await sharp(s!.bytes).metadata()).format).toBe("jpeg");
    const tiny = await fit("l.jpg", await img(700, 500).jpeg().toBuffer(), dir);
    expect(await smallCopy("l.jpg", tiny, dir)).toBeNull();
    expect(existsSync(dir)).toBe(true);
  });
});

describe("markdown sizes", () => {
  const images = { "a (1).jpg": "/p/a1.jpg", "a (2).jpg": "/p/a2.jpg", "b.png": "/p/b.png", "c.jpg": "/p/c.jpg" };
  const sizes = {
    "/p/a1.jpg": { width: 1600, height: 1200, small: { href: "/p/a1.small.jpg", width: 640 } },
    "/p/a2.jpg": { width: 1200, height: 1600, small: { href: "/p/a2.small.jpg", width: 480 } },
    "/p/b.png": { width: 300, height: 200 },
    "/p/c.jpg": { width: 1600, height: 900, small: { href: "/p/c.small.jpg", width: 853 } },
  };

  it("width and height on figures, captioned and plain images", () => {
    const md = [':::figure{num="1" src="b.png"}', "Cap.", ":::", "", '![x](c.jpg "A caption")', "", "Text ![y](b.png) and ![z](/elsewhere.jpg)."].join("\n");
    const h = parse(render(md, { images, sizes }));
    const imgs = h.querySelectorAll("img").map((i) => [i.getAttribute("src"), i.getAttribute("width"), i.getAttribute("height")]);
    expect(imgs).toEqual([
      ["/p/b.png", "300", "200"], ["/p/c.jpg", "1600", "900"], ["/p/b.png", "300", "200"], ["/elsewhere.jpg", undefined, undefined],
    ]);
  });

  it("gallery: srcset with the small copy, sizes for the tile; none for one image or without sizes", () => {
    const h = parse(render(':::gallery{match="a*"}\n:::\n', { images, sizes }));
    const [a1, a2] = h.querySelectorAll("figure.gallery img");
    expect(a1.getAttribute("srcset")).toBe("/p/a1.small.jpg 640w, /p/a1.jpg 1600w");
    expect(a1.getAttribute("sizes")).toBe(GALLERY_SIZES);
    expect([a1.getAttribute("src"), a1.getAttribute("width"), a1.getAttribute("height")]).toEqual(["/p/a1.jpg", "1600", "1200"]);
    expect(a2.getAttribute("srcset")).toBe("/p/a2.small.jpg 480w, /p/a2.jpg 1200w");
    expect(h.querySelector("figure.gallery a")!.getAttribute("href")).toBe("/p/a1.jpg");
    const one = parse(render(':::gallery{match="c.jpg"}\n:::\n', { images, sizes })).querySelector("img")!;
    expect([one.getAttribute("srcset"), one.getAttribute("width")]).toEqual([undefined, "1600"]);
    // the admin preview passes no sizes: the markup is as before
    const plain = parse(render(':::gallery{match="a*"}\n:::\n', { images })).querySelector("img")!;
    expect(plain.attributes).toEqual({ src: "/p/a1.jpg", alt: "Photo 1 of 2", loading: "lazy", decoding: "async" });
  });

  it("galleryNames lists every gallery hit once", () => {
    const md = ':::gallery{match="a*"}\n:::\n\nText.\n\n::gallery{match="{a (2).jpg,b.png}"}\n';
    expect(galleryNames(md, images)).toEqual(["a (1).jpg", "a (2).jpg", "b.png"]);
    expect(galleryNames("No gallery.", images)).toEqual([]);
  });
});
