import { describe, expect, test } from "vitest";
import { isGone, statusOf, visible, type Rec } from "../src/status";

const rec = (f: Partial<Rec>): Rec => ({ id: "x", collectionId: "c", collectionName: "posts", ...f }) as Rec;

describe("statusOf (Q4 words)", () => {
  test("New when never published", () => {
    expect(statusOf(rec({ published: null, pending: true }))).toBe("New");
  });
  test("Changed when live with pending edits", () => {
    expect(statusOf(rec({ published: { title: "a" }, pending: true }))).toBe("Changed");
  });
  test("Live when live and nothing pending", () => {
    expect(statusOf(rec({ published: { title: "a" }, pending: false }))).toBe("Live");
  });
  test("Leaving wins over the others", () => {
    expect(statusOf(rec({ published: { title: "a" }, pending: true, unpublish: true }))).toBe("Leaving");
  });
});

describe("gone records (a published removal)", () => {
  test("published null, not pending, not leaving is gone", () => {
    expect(isGone(rec({ published: null, pending: false, unpublish: false }))).toBe(true);
  });
  test("a new draft is not gone", () => {
    expect(isGone(rec({ published: null, pending: true }))).toBe(false);
  });
  test("visible() drops gone records only", () => {
    const a = rec({ id: "a", published: null, pending: false });
    const b = rec({ id: "b", published: null, pending: true });
    const c = rec({ id: "c", published: {}, pending: false });
    expect(visible([a, b, c]).map((r) => r.id)).toEqual(["b", "c"]);
  });
});
