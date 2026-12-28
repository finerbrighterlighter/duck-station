// @pb
/** Quick preview (Posts/Preview.tsx): math from the flag, Mermaid from the body, as on the site. */
import { cleanup, render, waitFor } from "@testing-library/preact";
import { afterEach, describe, expect, test, vi } from "vitest";
import { Preview, setMermaidLoader } from "../src/screens/Posts/Preview";

afterEach(() => {
  cleanup();
  setMermaidLoader(null);
});

const show = (body: string, math = false) =>
  render(<Preview body={body} math={math} images={{}} lang="en" />).container.querySelector(".pe-preview")!;

describe("Preview math", () => {
  test("math renders only with the flag on (KaTeX loads on first use)", async () => {
    expect(show("Area $\\pi r^2$.").querySelector(".katex")).toBeNull();
    const el = show("Area $\\pi r^2$.", true);
    await waitFor(() => expect(el.querySelector(".katex")).not.toBeNull());
  });
  test("prices stay text with the flag off", () => {
    const el = show("VPS: $6 for 6 months ($1/month).");
    expect(el.querySelector(".katex")).toBeNull();
    expect(el.textContent).toContain("$6 for 6 months ($1/month)");
  });
});

describe("Preview Mermaid", () => {
  test("a ```mermaid fence becomes the diagram", async () => {
    const mermaid = {
      initialize: vi.fn(),
      render: vi.fn(async (_id: string, src: string) => ({ svg: `<svg data-src="${src.trim()}"></svg>` })),
    };
    const loader = vi.fn(async () => mermaid);
    setMermaidLoader(loader);
    const el = show("Intro\n\n```mermaid\ngraph TD; A-->B\n```\n");
    await waitFor(() => expect(el.querySelector(".mermaid svg")).not.toBeNull());
    expect(el.querySelector("svg")!.getAttribute("data-src")).toBe("graph TD; A-->B");
    expect(el.querySelector("code.language-mermaid")).toBeNull();
    expect(loader).toHaveBeenCalledTimes(1);
  });
  test("no fence, no Mermaid load", async () => {
    const loader = vi.fn();
    setMermaidLoader(loader as any);
    show("Plain text with the word mermaid.");
    await new Promise((r) => setTimeout(r, 10));
    expect(loader).not.toHaveBeenCalled();
  });
  test("a failed load leaves the fence as code", async () => {
    const loader = vi.fn(async () => { throw new Error("offline"); });
    setMermaidLoader(loader);
    const el = show("```mermaid\ngraph TD\n```");
    await waitFor(() => expect(loader).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 10));
    expect(el.querySelector("code.language-mermaid")).not.toBeNull();
  });
});
