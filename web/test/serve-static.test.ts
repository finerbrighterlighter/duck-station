/**
 * ops/serve_static.js emulates the Worker that serves the beta (localisation plan S0, R4):
 * _redirects with static rules before dynamic ones, the nearest 404.html, and the
 * off-mark "# lang off: <id>".
 */
import { afterAll, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve as resolvePath } from "node:path";
import { tmpdir } from "node:os";

const req = createRequire(import.meta.url);
const ss = req(resolvePath(__dirname, "..", "..", "ops", "serve_static.js"));

const tmp = mkdtempSync(join(tmpdir(), "htb-serve-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function release(name: string, redirects: string): string {
  const root = join(tmp, name);
  for (const d of ["", "about", "posts/a-phe-ein", "mm", "mm/posts"]) mkdirSync(join(root, d), { recursive: true });
  writeFileSync(join(root, "index.html"), "home");
  writeFileSync(join(root, "about", "index.html"), "about");
  writeFileSync(join(root, "posts", "a-phe-ein", "index.html"), "post");
  writeFileSync(join(root, "404.html"), "root 404");
  writeFileSync(join(root, "mm", "404.html"), "mm 404");
  writeFileSync(join(root, "_redirects"), redirects);
  return root;
}

// The off block as built before the 2026-12-03 fix (catch-all to "/") and after it (keeps the path).
const OLD = "# lang off: mm\n/mm/ / 302\n/mm/about/ /about/ 302\n/mm / 302\n/mm/* / 302\n";
const NEW = "# lang off: mm\n/mm/ / 302\n/mm/about/ /about/ 302\n/mm / 302\n/mm/* /:splat 302\n";

describe("_redirects emulation", () => {
  it("static rules win over a splat that comes first in the file", () => {
    const rules = ss.parseRedirects("/a/* /x/:splat 301\n/a/b/ /exact/ 302\n");
    expect(ss.matchRedirect(rules, "/a/b/").location).toBe("/exact/");
    expect(ss.matchRedirect(rules, "/a/c/d").location).toBe("/x/c/d");
    expect(ss.matchRedirect(rules, "/a/b/", "file").location).toBe("/x/b/");
  });

  it("fills :placeholders and :splat", () => {
    const rules = ss.parseRedirects("/blog/:year/:slug /posts/:slug/?y=:year 301\n");
    expect(ss.matchRedirect(rules, "/blog/2020/x")).toMatchObject({ location: "/posts/x/?y=2020", status: 301 });
    expect(ss.matchRedirect(rules, "/blog/2020")).toBeNull();
  });

  it("reproduces the 2026-12-03 issue: with the splat matched first, the old catch-all sent /mm/about/ to /", () => {
    const old = release("old", OLD);
    expect(ss.resolve(old, "/mm/about/", { order: "splat-first" })).toEqual({ status: 302, location: "/" });
    // the documented order keeps the exact line
    expect(ss.resolve(old, "/mm/about/")).toEqual({ status: 302, location: "/about/" });
  });

  it("the fixed catch-all (/:splat) is right in either order", () => {
    const cur = release("new", NEW);
    for (const order of ["static-first", "splat-first", "file"]) {
      expect(ss.resolve(cur, "/mm/about/", { order })).toEqual({ status: 302, location: "/about/" });
      expect(ss.resolve(cur, "/mm/posts/a-phe-ein/", { order })).toEqual({ status: 302, location: "/posts/a-phe-ein/" });
    }
    expect(ss.resolve(cur, "/mm/")).toEqual({ status: 302, location: "/" });
    expect(ss.resolve(cur, "/mm")).toEqual({ status: 302, location: "/" });
  });

  it("serves the nearest 404.html with status 404", () => {
    const root = release("nf", "");
    expect(ss.resolve(root, "/mm/posts/nope/")).toEqual({ status: 404, file: join(root, "mm", "404.html") });
    expect(ss.resolve(root, "/nope/deeper/")).toEqual({ status: 404, file: join(root, "404.html") });
    expect(ss.resolve(root, "/about")).toEqual({ status: 301, location: "/about/" });
    expect(ss.resolve(root, "/about/")).toEqual({ status: 200, file: join(root, "about", "index.html") });
  });

  it("answers redirects over HTTP and keeps the query string", async () => {
    const srv = await ss.serve(release("http", NEW));
    try {
      const r = await fetch(`${srv.url}/mm/about/?x=1`, { redirect: "manual" });
      expect(r.status).toBe(302);
      expect(r.headers.get("location")).toBe("/about/?x=1");
      const nf = await fetch(`${srv.url}/nope/`);
      expect(nf.status).toBe(404);
      expect(await nf.text()).toBe("root 404");
    } finally {
      await srv.close();
    }
  });
});

describe("off-marks", () => {
  it("reads the per-language mark", () => {
    expect([...ss.offLanguages(release("m1", OLD))]).toEqual(["mm"]);
    expect([...ss.offLanguages(release("m2", NEW))]).toEqual(["mm"]);
    expect([...ss.offLanguages(release("m3", "# lang off: mm\n# lang off: nb\n"))]).toEqual(["mm", "nb"]);
    expect(ss.burmeseOff(release("m4", "# lang off: nb\n"))).toBe(false);
    expect(ss.burmeseOff(release("m5", "/x /y 301\n"))).toBe(false);
  });
});
