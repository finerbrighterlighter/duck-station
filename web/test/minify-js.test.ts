/** dist/js minify (2026-12-06, page weight): comments, white space, and local names shorten; exports and module syntax stay. */
import { describe, expect, it } from "vitest";
import { minifyScript } from "../src/integrations/minify-js";

describe("minifyScript", () => {
  it("drops comments and white space, keeps exports and module syntax", async () => {
    const src = `/** long doc */\nimport { a } from "./a.js";\n// note\nexport function clockText(tz) {\n  const longLocalName = a(tz); // inline\n  return longLocalName;\n}\n`;
    const out = await minifyScript(src);
    expect(out.length).toBeLessThan(src.length);
    expect(out).not.toMatch(/long doc|note|inline|longLocalName/);
    expect(out).toContain('from"./a.js"');
    expect(out).toContain("export function clockText(");
  });

  it("returns the source when esbuild cannot read it", async () => {
    expect(await minifyScript("let = ;")).toBe("let = ;");
  });
});
