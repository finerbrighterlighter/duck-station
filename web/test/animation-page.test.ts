/**
 * The duck screensaver showcase (/animation.html, owner request 2026-12-06): files copied from
 * duck_screens by ops/sync_screens.py. Its one inline script must match the hash in its own CSP
 * in public/_headers, or browsers block the page from starting.
 */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const PUB = resolve(__dirname, "..", "public");

describe("animation showcase", () => {
  const html = readFileSync(join(PUB, "animation.html"), "utf-8");
  const headers = readFileSync(join(PUB, "_headers"), "utf-8");

  it("every script the page names is in public/animation/", () => {
    for (const m of html.matchAll(/<script src="([^"]+)"/g)) expect(existsSync(join(PUB, m[1])), m[1]).toBe(true);
  });

  it("its CSP allows exactly its one inline script, on both paths, after the site-wide rule", () => {
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    expect(inline).toHaveLength(1);
    const h = `'sha256-${createHash("sha256").update(inline[0], "utf8").digest("base64")}'`;
    const block = headers.split("# animation-csp-begin")[1].split("# animation-csp-end")[0];
    for (const path of ["/animation\n", "/animation.html\n"]) {
      const rule = block.split(path)[1].split("\n\n")[0];
      expect(rule).toContain("! Content-Security-Policy");
      expect(rule).toContain(`script-src 'self' ${h};`);
    }
    expect(headers.indexOf("# animation-csp-begin")).toBeGreaterThan(headers.indexOf("\n/*\n"));
  });
});
