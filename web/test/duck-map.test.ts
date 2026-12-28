import { describe, expect, it } from "vitest";
import { duckFor, markSections, siteDucks } from "../src/lib/duck-map";

const ALL = new Set(["dentist", "epidemiologist", "phd-student", "researcher", "data-engineer", "norway", "thai", "burmese"]);

describe("About duck map (lib/duck-map.ts)", () => {
  it("a job word wins, in the owner's order", () => {
    expect(duckFor("Yangon, 2012–2019", "I trained as a dentist at the University of Dental Medicine.", ALL)).toBe("dentist");
    expect(duckFor("Work", "Clinical epidemiology at a hospital.", ALL)).toBe("epidemiologist");
    expect(duckFor("Trondheim, from 2027", "I join NTNU as a PhD candidate.", ALL)).toBe("phd-student");
    expect(duckFor("Work", "I was a research assistant.", ALL)).toBe("researcher");
    expect(duckFor("Work", "I built the data engineering pipeline.", ALL)).toBe("data-engineer");
    expect(duckFor("Work", "A doctor in a lab.", ALL)).toBe("duck");
  });
  it("no job word: the country of the place heading, else the master duck", () => {
    expect(duckFor("Oslo, since 2028", "I moved.", ALL)).toBe("norway");
    expect(duckFor("Chiang Mai, 2030–2031", "I joined a new team.", ALL)).toBe("thai");
    expect(duckFor("Yangon, 2012–2019", "I grew up here.", ALL)).toBe("burmese");
    expect(duckFor("Off duty", "I donate blood when I can.", ALL)).toBe("duck");
    expect(duckFor("Berlin, 2030–2031", "Nothing to see.", ALL)).toBe("duck");
  });
  it("a variant the site lacks falls through to the next rule", () => {
    const noDentist = new Set(["burmese"]);
    expect(duckFor("Yangon, 2012–2019", "I trained as a dentist.", noDentist)).toBe("burmese");
    expect(duckFor("Yangon, 2012–2019", "I trained as a dentist.", new Set())).toBe("duck");
  });
  it("marks each h2 with data-duck from its first sentence", () => {
    const html = '<p>Intro</p><h2 id="a">Yangon, 2012–2019</h2><p>I was a dentist. Then data.</p><h2 id="b">Off duty</h2><p>Blood.</p>';
    const out = markSections(html, ALL);
    expect(out).toContain('<h2 id="a" data-duck="dentist">');
    expect(out).toContain('<h2 id="b" data-duck="duck">');
  });
  it("owner pick: Bangkok is the data engineer", () => {
    expect(duckFor("Bangkok, 2019–2027", "I moved to Bangkok.", ALL)).toBe("data-engineer");
  });
  it("siteDucks lists web/public/ducks", () => {
    expect(siteDucks().has("dentist")).toBe(true);
  });
});
