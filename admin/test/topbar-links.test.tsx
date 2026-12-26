/** Top bar (crossover plan R8): "View beta" opens beta.htunteza.com, "View site" htunteza.com. */
import { cleanup, render, screen } from "@testing-library/preact";
import { afterEach, expect, test } from "vitest";
import { MAIN_URL, SITE_URL, TopBar } from "../src/ui/TopBar";

afterEach(cleanup);

test("View beta and View site go to the two sites", () => {
  render(<TopBar count={0} />);
  expect(screen.getByRole("link", { name: "View beta" }).getAttribute("href")).toBe(SITE_URL);
  expect(screen.getByRole("link", { name: "View site" }).getAttribute("href")).toBe(MAIN_URL);
  expect(SITE_URL).toBe("https://beta.htunteza.com/");
  expect(MAIN_URL).toBe("https://htunteza.com/");
});
