import { describe, expect, it } from "vitest";
import { shownFacts } from "../src/lib/works";

const work = (facts: unknown) => ({ facts }) as any;

describe("fact values", () => {
  it("a study period keeps its years as written", () => {
    const f = shownFacts(work({ show: ["period", "subjects"], period: { value: "2010 to 2023" }, subjects: { value: "114364" } }));
    expect(f[0].value).toBe("2010 to 2023");
    expect(f[1].value).toBe("114,364");
  });
  it("a single-year period gets no comma", () => {
    expect(shownFacts(work({ show: ["period"], period: { value: "2017" } }))[0].value).toBe("2017");
  });
});
