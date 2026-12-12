import { describe, expect, it } from "vitest";
import { COND_WORDS, CONDS } from "../src/lib/name-rules";
import EN from "../src/i18n/en.json";

describe("weather words", () => {
  it("the admin shows the site's word for every condition", () => {
    for (const c of CONDS) expect(COND_WORDS[c]).toBe((EN as Record<string, string>)[`wx.${c}`]);
    expect(COND_WORDS.storm).toBe("thunder");
  });
});
