/**
 * Reading time (lib/reading.ts, lib/posts.ts `minutes`): text without Myanmar characters
 * counts exactly as Hugo ReadingTime did; Burmese counts syllables by the line-break rule.
 */
import { describe, expect, it } from "vitest";
import { breakable, ZWSP } from "../src/lib/burmese";
import { countText, readingMinutes } from "../src/lib/reading";
import { minutes } from "../src/lib/posts";
import { plainText } from "../src/lib/markdown";

const hugo = (body: string) => Math.max(1, Math.ceil(plainText(body).split(/\s+/).filter(Boolean).length / 213));

describe("reading time", () => {
  it("English: the same as before", () => {
    for (const body of ["", "One.", "word ".repeat(213), "word ".repeat(214), "# Head\n\nSome *text* and [a link](https://x.y).\n\n- a\n- b\n"]) {
      expect(minutes(body)).toBe(hugo(body));
    }
  });

  it("Burmese: syllables by the line-break rule", () => {
    const t = "မြန်မာစာ ရေးကြသည်။ ကျွန်ုပ်တို့";
    // one syllable per break opportunity the site puts in, per Myanmar run
    const runs = t.split(/[\s၊။]+/).filter(Boolean);
    const expected = runs.reduce((n, r) => n + breakable(r).split(ZWSP).length, 0);
    expect(countText(t)).toEqual({ words: 0, syllables: expected });
    expect(expected).toBe(8); // မြန် မာ စာ, ရေး ကြ သည်, ကျွန်ုပ် တို့
  });

  it("mixed text: Latin words and Burmese syllables", () => {
    expect(countText("COVID-19 ရောဂါ and ဆေး")).toEqual({ words: 2, syllables: 3 });
  });

  it("300 syllables a minute", () => {
    expect(readingMinutes("က".repeat(300))).toBe(1);
    expect(readingMinutes("က".repeat(301))).toBe(2);
  });
});
