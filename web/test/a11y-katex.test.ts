/**
 * KaTeX and the publish a11y check (v1 fixes, 2026-12-05).
 *
 * axe cannot read the background behind KaTeX's positioned spans, so it reported
 * colour-contrast errors for plain black-on-white formulas and every math post failed
 * Publish. ops/a11y.js now skips axe colour-contrast results inside `.katex`, as it skips
 * Mermaid SVG text. A fixture post with an inline and a display formula is the newest
 * post here (the post page that the publish check samples), and the check must pass.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve as resolvePath } from "node:path";
import { FIXTURES_DIR } from "../src/lib/pb";

const WEB = resolvePath(__dirname, "..");
const SLUG = "math_fixture_post";
let tmp = "";
let out = "";

beforeAll(() => {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "a11y-katex-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  const posts = JSON.parse(readFileSync(join(fx, "posts.json"), "utf-8"));
  const fields = {
    archive: false, company: "", cover: "", date: "2026-12-31 00:00:00.000Z", image_names: {}, images: [],
    kind: "post", lang: "en", math: true, mermaid: false, private: false, slug: SLUG, summary: "",
    title: "A post with formulas", url: `/posts/${SLUG}/`, url_locked: true,
    body: "Energy is $E=mc^2$ in one line.\n\n$$\n\\int_0^1 x^2\\,dx = \\frac{1}{3}\n$$\n\nThe end.",
  };
  posts.push({ collectionId: "pbc_1125843985", collectionName: "posts", id: "mathfixture0001", published: fields, published_at: "2026-12-31 00:00:00.000Z" });
  writeFileSync(join(fx, "posts.json"), JSON.stringify(posts));
  out = join(tmp, "dist");
  const env = { ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx };
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], { cwd: WEB, env, stdio: "pipe", timeout: 240_000 });
}, 300_000);

afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

describe("a math post passes the publish a11y check", () => {
  it("the math post is the newest post, with KaTeX markup", () => {
    const { firstChild } = createRequire(import.meta.url)(join(WEB, "..", "ops", "a11y.js"));
    expect(firstChild(out, "/posts/")).toBe(`/posts/${SLUG}/`);
    const html = readFileSync(join(out, "posts", SLUG, "index.html"), "utf-8");
    expect(html).toContain('class="katex"');
    expect(html).toContain("katex-display");
  });

  it("ops/a11y.js finds no error on the math post at both widths", () => {
    let text = "";
    let code = 0;
    try {
      text = execFileSync(process.execPath, [join(WEB, "..", "ops", "a11y.js"), out, "--pages", `/posts/${SLUG}/`], {
        encoding: "utf-8", timeout: 200_000, stdio: "pipe", env: { ...process.env, HTB_TEST_BROWSER_WS: "" },
      });
    } catch (e: any) {
      code = e.status ?? 1;
      text = `${e.stdout ?? ""}${e.stderr ?? ""}`;
    }
    expect(text.trim()).toBe("a11y ok");
    expect(code).toBe(0);
  }, 250_000);
});
