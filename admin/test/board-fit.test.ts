// @vitest-environment node
// @pb
/**
 * Board "Fit" (owner request 2026-12-03): the whole board in the space it has, width and
 * height, never below a usable floor (a grid column at least 44 px wide on screen).
 */
import { describe, expect, test } from "vitest";
import { MIN_COL_PX, fitHint, fitScale, stageOf } from "../src/screens/Home/stage";

const desk = stageOf("desktop", 1440); // 12 columns of 120 px
const phone = stageOf("phone", 390); // 2 columns of 195 px

describe("fitScale", () => {
  test("a short board fits the width: the whole board is on screen", () => {
    expect(fitScale(960, 800, desk, 600)).toEqual({ scale: 960 / 1440, mode: "whole" });
  });

  test("a tall board shrinks to the height when the columns stay usable", () => {
    const f = fitScale(1100, 700, desk, 1400); // width 76 %, height 50 %
    expect(f).toEqual({ scale: 0.5, mode: "whole" });
    expect(desk.colPx * f.scale).toBeGreaterThanOrEqual(MIN_COL_PX);
  });

  test("a very tall board stops at the floor (44 px columns) and scrolls", () => {
    const f = fitScale(1100, 500, desk, 4000); // height alone would be 12.5 %
    expect(f.mode).toBe("floor");
    expect(desk.colPx * f.scale).toBeCloseTo(MIN_COL_PX);
    expect(fitHint(f, false)).toBe("Fitted to 37 %, the smallest size. Scroll for more.");
  });

  test("a narrow column whose width fit is already under the floor keeps the width fit", () => {
    const f = fitScale(400, 300, desk, 3000); // 28 % wide: 33 px columns, cannot grow past the width
    expect(f).toEqual({ scale: 400 / 1440, mode: "width" });
    expect(fitHint(f, false)).toBe("Fitted to width (28 %). Scroll for more.");
  });

  test("never above 100 %", () => {
    expect(fitScale(2000, 2000, desk, 600).scale).toBe(1);
  });

  test("unknown height (no layout): width only", () => {
    expect(fitScale(960, 0, desk, 3000)).toEqual({ scale: 960 / 1440, mode: "width" });
  });

  test("phone layout: a tall board keeps the width fit and scrolls (no thumbnail)", () => {
    const f = fitScale(358, 600, phone, 2000); // a 390 px phone screen, board 2000 px tall
    expect(f).toEqual({ scale: 358 / 390, mode: "width" });
    expect(fitScale(358, 600, phone, 400)).toEqual({ scale: 358 / 390, mode: "whole" });
  });

  test("hints", () => {
    expect(fitHint({ scale: 0.62, mode: "whole" }, false)).toBe("Whole board fits (62 %).");
    expect(fitHint({ scale: 0.62, mode: "whole" }, true)).toBe("Actual size (100 %). Scroll sideways to see all.");
  });
});
