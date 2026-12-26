/**
 * Crossover prerequisites (docs/plans/done/2026-12-05-crossover.md, R1): the GoatCounter loader
 * public/js/count-main-v2.js adds the counter tag only on the main host. Runs the file in a
 * small fake DOM (node:vm), so it is a fast unit test.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";

const SRC = readFileSync(resolve(__dirname, "..", "public", "js", "count-main-v2.js"), "utf-8");

/** The script elements count-main-v2.js appends to <head> when it runs on `hostname`. */
function injected(hostname: string) {
  const added: Record<string, unknown>[] = [];
  const document = {
    createElement: (tag: string) => ({ tag, dataset: {} as Record<string, string> }),
    head: { append: (el: Record<string, unknown>) => added.push(el) },
  };
  runInNewContext(SRC, { location: { hostname }, document });
  return added;
}

describe("count-main-v2.js (R1)", () => {
  it("adds Hugo's GoatCounter tag on htunteza.com", () => {
    const [s, ...rest] = injected("htunteza.com");
    expect(rest).toEqual([]);
    expect(s).toMatchObject({
      tag: "script",
      async: true,
      src: "https://gc.zgo.at/count.js",
      dataset: { goatcounter: "https://stats.htunteza.com/count", goatcounterSettings: '{"allow_local": false}' },
    });
    expect(JSON.parse((s.dataset as Record<string, string>).goatcounterSettings)).toEqual({ allow_local: false });
  });

  it.each([
    "beta.htunteza.com", "archive.htunteza.com", "www.htunteza.com", "localhost", "127.0.0.1",
    "100.101.102.103", "fib.tail1234.ts.net", "htunteza.com.evil.example", "xhtunteza.com", "",
  ])("adds nothing on %j", (host) => {
    expect(injected(host)).toEqual([]);
  });

  it("stays small and plain", () => {
    expect(SRC).not.toMatch(/import |eval\(|innerHTML|document\.write/);
    expect(Buffer.byteLength(SRC)).toBeLessThan(1024);
  });
});

describe("404 canonical (C4)", () => {
  it("rewrites /404/ and /<prefix>/404/ addresses to the real file, nothing else", async () => {
    const { fixNotFound } = await import("../src/integrations/not-found");
    const html = '<link rel="canonical" href="https://htunteza.com/404/"><meta property="og:url" content="https://htunteza.com/mm/404/">'
      + '<a href="https://htunteza.com/works/">w</a><a href="/404/">x</a>';
    expect(fixNotFound(html)).toBe('<link rel="canonical" href="https://htunteza.com/404.html"><meta property="og:url" content="https://htunteza.com/mm/404.html">'
      + '<a href="https://htunteza.com/works/">w</a><a href="/404/">x</a>');
  });
});
