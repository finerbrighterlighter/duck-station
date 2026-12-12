/**
 * Task 10: Burmese line breaking and /mm/ routes.
 *
 * - `breakable` unit tests (syllable rules, idempotent, URLs and code left alone).
 * - Build from fixtures into a temp dir, then:
 *   - every /mm/ (and /en/) path in url-inventory.txt that Task 10 owns exists in the build;
 *   - test_no_break_inside_syllable_cluster: the a-phe-ein opening paragraph, rendered by
 *     Chrome at 390px, breaks lines only at U+200B, a space or punctuation.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { breakable, breakableHtml, WORD_CLASS, ZWSP } from "../src/lib/burmese";
import { plainDist, testBrowser } from "./kit";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = resolve(WEB, "..");

// Myanmar dependent signs: medials, vowel signs, tones, asat, virama.
const DEPENDENT = /[ါ-ှၖ-ၙၞ-ၠၢ-ၤၧ-ၭၱ-ၴႂ-ႍႏႚ-ႝ]/;

describe("breakable", () => {
  it("splits plain syllables", () => {
    expect(breakable("မြန်မာ")).toBe(`မြန်${ZWSP}မာ`);
    expect(breakable("အဖေ့")).toBe(`အ${ZWSP}ဖေ့`);
  });

  it("keeps consonant + asat with the syllable before it", () => {
    // "ကျောင်း": no break before င (it carries asat)
    expect(breakable("ကျောင်း")).toBe("ကျောင်း");
    expect(breakable("ကျင့်")).toBe("ကျင့်");
  });

  it("keeps stacked consonants and kinzi together", () => {
    expect(breakable("သိပ္ပံ")).toBe("သိပ္ပံ"); // ပ္ပ stacked
    expect(breakable("သင်္ချိုင်း")).toBe("သင်္ချိုင်း"); // kinzi
  });

  it("never puts a break before a dependent sign", () => {
    const out = breakable("ကျန်းမာရေးစောင့်ရှောက်မှု သုတေသနနှင့် ကျန်းမာရေးဒေတာသိပ္ပံ");
    const parts = out.split(ZWSP);
    for (const p of parts.slice(1)) expect(DEPENDENT.test(p[0])).toBe(false);
  });

  it("keeps digit runs whole and never breaks before punctuation", () => {
    expect(breakable("၂၀၂၇")).toBe("၂၀၂၇");
    expect(breakable("ပါတယ်။")).toBe(`ပါ${ZWSP}တယ်။`);
    expect(breakable("ဥပမာ၊")).toBe(`ဥ${ZWSP}ပ${ZWSP}မာ၊`);
  });

  it("leaves Latin text, spaces and mixed runs alone", () => {
    expect(breakable("Python ကို")).toBe("Python ကို");
    expect(breakable("Hello, world.")).toBe("Hello, world.");
  });

  it("breakable is idempotent", () => {
    const s = "အဖေ့ အိမ်က ရန်ကုန်မြို့မှာ ရှိတယ်။ သင်္ချိုင်း ၂၀၂၇ ခုနှစ်";
    const once = breakable(s);
    expect(once).not.toBe(s);
    expect(breakable(once)).toBe(once);
  });

  it("never touches URLs inside text", () => {
    const url = "https://my.wikipedia.org/wiki/မြန်မာ";
    expect(breakable(`ကြည့်ပါ ${url} ဒီမှာ`)).toBe(`ကြည့်${ZWSP}ပါ ${url} ဒီ${ZWSP}မှာ`);
  });
});

describe("breakableHtml", () => {
  const W = (t: string) => `<span class="${WORD_CLASS}">${t}</span>`;

  it("breaks body text but not code, pre, script, attributes or head", () => {
    const html =
      `<!doctype html><html lang="my"><head><title>မြန်မာ</title></head>` +
      `<body><p title="မြန်မာ">မြန်မာ <code>မြန်မာ</code></p><pre>မြန်မာ</pre>` +
      `<a href="/mm/">မြန်မာ</a></body></html>`;
    const out = breakableHtml(html);
    expect(out).toContain(`<title>မြန်မာ</title>`);
    expect(out).toContain(`title="မြန်မာ"`);
    expect(out).toContain(`<p title="မြန်မာ">${W("မြန်")}${ZWSP}${W("မာ")} <code>မြန်မာ</code></p>`);
    expect(out).toContain(`<pre>မြန်မာ</pre>`);
    expect(out).toContain(`<a href="/mm/">${W("မြန်")}${ZWSP}${W("မာ")}</a>`);
  });

  it("wraps each syllable of more than one character, whole", () => {
    const out = breakableHtml(`<p>ကျောင်း သိပ္ပံ က ၂၀၂၇ ခုနှစ်</p>`);
    expect(out).toBe(
      `<p>${W("ကျောင်း")} ${W("သိပ္ပံ")} က ${W("၂၀၂၇")} ${W("ခု")}${ZWSP}${W("နှစ်")}</p>`,
    );
  });

  it("breakableHtml is idempotent", () => {
    const html = `<!doctype html><html lang="my"><body><p>ကျုပ် မှတ်မိသလောက် အသက်ရဲ့ ၃ ပုံ ၂.၅ ပုံလောက်မှာ</p></body></html>`;
    const once = breakableHtml(html);
    expect(once).not.toBe(html);
    expect(breakableHtml(once)).toBe(once);
  });

  it("returns HTML without Myanmar text unchanged", () => {
    const html = `<!doctype html><html lang="en"><head></head><body><p a='{"x": 1}'>Hi &amp; bye</p></body></html>`;
    expect(breakableHtml(html)).toBe(html);
  });
});

// ------------------------------------------------------------------ build

let dist = "";

function buildOnce() {
  if (!dist) dist = plainDist(); // the shared plain fixtures build (test/kit.ts)
}

/** Inventory paths Task 10 owns (sitemaps belong to Task 8). */
function ownedPaths(): string[] {
  return readFileSync(join(ROOT, "url-inventory.txt"), "utf-8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => (l.startsWith("/mm/") || l.startsWith("/en/")) && !l.endsWith("sitemap.xml"));
}

function distFile(path: string): string {
  return path.endsWith("/") ? join(dist, path, "index.html") : join(dist, path);
}

describe("built site", () => {
beforeAll(buildOnce, 300_000);

describe("built /mm/ pages", () => {
  it("mm routes exist for every /mm/ path in url-inventory.txt", () => {
    const paths = ownedPaths();
    expect(paths.length).toBeGreaterThan(15);
    const missing = paths.filter((p) => !existsSync(distFile(p)));
    expect(missing).toEqual([]);
  });

  it("mm pages are lang=my and carry break opportunities", () => {
    const html = readFileSync(distFile("/mm/posts/a-phe-ein/"), "utf-8");
    expect(html).toMatch(/<html lang="my"/);
    expect(html).toContain(ZWSP);
  });

  it("/en/ is an alias to /", () => {
    const html = readFileSync(distFile("/en/"), "utf-8");
    expect(html).toMatch(/http-equiv="refresh" content="0; url=\/"/);
    expect(html).toMatch(/<link rel="canonical" href="https:\/\/htunteza.com\/"/);
  });
});

// ------------------------------------------------------------------ browser

describe("browser line breaks", () => {
  it("test_no_break_inside_syllable_cluster", async () => {
    const server = createServer((req, res) => {
      let path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
      if (path.endsWith("/")) path += "index.html";
      const f = join(dist, path);
      if (!f.startsWith(dist) || !existsSync(f)) {
        res.writeHead(404).end();
        return;
      }
      const type = f.endsWith(".html") ? "text/html; charset=utf-8" : f.endsWith(".css") ? "text/css"
        : f.endsWith(".woff2") ? "font/woff2" : f.endsWith(".js") ? "text/javascript" : "application/octet-stream";
      res.writeHead(200, { "Content-Type": type }).end(readFileSync(f));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const origin = `http://127.0.0.1:${(server.address() as any).port}`;
    const browser = await testBrowser(origin); // every other request (GoatCounter etc.) fails at once
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
      await page.goto(`${origin}/mm/posts/a-phe-ein/`, { waitUntil: "load" });
      await page.evaluate(() => (document as any).fonts.ready);

      const result = await page.evaluate(() => {
        // The opening paragraph first, then every other Burmese paragraph of the post.
        const ps = (Array.from(document.querySelectorAll("main .post-body p")) as HTMLElement[]).filter((el) =>
          /[\u1000-\u109F]/.test(el.textContent ?? ""),
        );
        if (!ps.length || (ps[0].textContent ?? "").length < 120) return { error: "no opening paragraph" };
        const font = getComputedStyle(ps[0]).fontFamily;
        const breaks: { before: string; after: string }[] = [];
        let lines = 0;
        for (const p of ps) {
          // Every character with its line top; a line break sits where top increases.
          const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
          const chars: { ch: string; top: number }[] = [];
          let n: Node | null;
          while ((n = walker.nextNode())) {
            const t = n as Text;
            for (let i = 0; i < t.data.length; i++) {
              const r = document.createRange();
              r.setStart(t, i);
              r.setEnd(t, i + 1);
              const rects = r.getClientRects();
              chars.push({ ch: t.data[i], top: rects.length ? rects[0].top : NaN });
            }
          }
          let lastTop = NaN;
          let lastIdx = -1;
          lines++;
          chars.forEach((c, i) => {
            if (Number.isNaN(c.top)) return; // zero-width chars may have no rect
            if (!Number.isNaN(lastTop) && c.top > lastTop + 4) {
              breaks.push({ before: chars.slice(lastIdx, i).map((x) => x.ch).join(""), after: c.ch });
              lines++;
            }
            lastTop = c.top;
            lastIdx = i;
          });
        }
        return { font, lines, breaks };
      });

      expect((result as any).error).toBeUndefined();
      const { breaks, lines, font } = result as any;
      expect(font).toContain("Myanmar Tagu");
      expect(lines).toBeGreaterThan(50);
      const DEP = /[ါ-ှ]/;
      for (const b of breaks as { before: string; after: string }[]) {
        // The text between the last char of one line and the first of the next must hold
        // a ZWSP or a space (Chrome may carry the space after a nowrap span to the next
        // line), or end in punctuation; the next line never starts with a sign.
        const ok = /[\u200B\s]/.test(b.before + b.after) || /[။၊,.;:!?)\]」]$/.test(b.before);
        expect(ok, `bad break: …${JSON.stringify(b.before)} | ${JSON.stringify(b.after)}`).toBe(true);
        expect(DEP.test(b.after), `line starts with a dependent sign: ${b.after}`).toBe(false);
      }
    } finally {
      await browser.close();
      server.close();
    }
  }, 120_000);
});
});
