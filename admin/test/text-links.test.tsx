// @pb
/**
 * Text tile links (2026-12-04, a "contact me" tile) in the admin:
 *   - TileView draws the title link, the text link and the whole-tile link as Text.astro does
 *     (classes, hidden "Email: " / "Phone: " names, no link inside a link, unsafe links as text)
 *   - TextForm: Title link and Text link fields with examples, inline errors for refused links
 *     and Markdown links, both fields off (disabled, with the reason) under a whole-tile link
 */
import { cleanup, render, screen } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { TileRec } from "../src/records";
import { TileView, type SiteData } from "../src/screens/Home/TileView";
import { TextForm } from "../src/screens/Home/TileForms";

afterEach(() => cleanup());

const SITE: SiteData = {
  works: [], posts: [], files: [], unsplash: [],
  live: {}, now: new Date("2026-12-04T12:00:00Z"), seed: 1,
} as any;

function view(settings: Record<string, unknown>): HTMLElement {
  const slot = { position: 1, size: "small" };
  const base = { type: "Text", size: "small", position: 1, layout_name: "desktop", layout: { desktop: slot }, settings,
    label_mm: "", show_from: "", show_until: "", successor: "", pair: "" };
  const t = { id: "t1", collectionId: "", collectionName: "tiles", ...base, pending: false, unpublish: false, published: structuredClone(base) } as TileRec;
  const { container } = render(<TileView t={t} pl={{ row: 0, col: 0, w: 6, h: 1 } as any} which="desktop" rows={4} cols={12} data={SITE} />);
  return container.querySelector(".tile") as HTMLElement;
}

describe("TileView: Text links as the site draws them", () => {
  test("a contact tile: an email title link and a phone text link with hidden names", () => {
    const el = view({ title: "you@example.com", title_href: "mailto:you@example.com", text: "+66 2 201 0833", text_href: "tel:+66 2 201 0833" });
    const ta = el.querySelector("h2.tx-title.tx-has-link > a.tx-link")!;
    expect(ta.textContent).toBe("Email: you@example.com");
    expect(ta.querySelector(".sr-only")!.textContent).toBe("Email: ");
    const xa = el.querySelector("p.tx-text.tx-has-link > a.tx-link")!;
    expect(xa.textContent).toBe("Phone: +66 2 201 0833");
    expect(el.querySelectorAll("a")).toHaveLength(2);
  });

  test("a whole-tile link is the only link; a text link makes Markdown links plain; unsafe links are text", () => {
    const tile = view({ title: "A", text: "See [b](/b/)", href: "/about/", title_href: "/x/", text_href: "/y/" });
    expect(tile.querySelectorAll("a")).toHaveLength(1);
    expect(tile.querySelector("h2 a.stretch")).toBeTruthy();
    const text = view({ title: "A", text: "Call [me](tel:+66-1-234)", text_href: "/y/" });
    expect(text.querySelectorAll("a")).toHaveLength(1);
    expect(text.querySelector("p.tx-text a.tx-link")!.innerHTML).toBe("Call me");
    const both = view({ title: "A", title_href: "/x/", text: "Or [mail](mailto:a@b.co)" });
    expect(both.querySelectorAll("a")).toHaveLength(2);
    expect(both.querySelector("p.tx-text a .sr-only")!.textContent).toBe("Email: ");
    const bad = view({ title: "A", title_href: "javascript:x", text: "[x](http://x.org/)", text_href: "data:x" });
    expect(bad.querySelectorAll("a")).toHaveLength(0);
    expect(bad.querySelector("p.tx-text")!.textContent).toBe("x");
  });
});

describe("TileView: the Text body as the site writes it (2026-12-06)", () => {
  test("the body follows the title, with the text in .tx-f and an aria-hidden ghost; paragraphs", () => {
    const el = view({ title: "A", text: "One.\n\nTwo." });
    const body = el.querySelector(".tx > .tx-title + .tx-b")!;
    expect(body.getAttribute("style")).toBe("--g:1");
    expect(body.querySelectorAll(".tx-f > div.tx-text > p")).toHaveLength(2);
    expect(body.querySelector(".tx-g")!.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("TextForm: link fields", () => {
  const form = (settings: Record<string, unknown>) => {
    const set = vi.fn();
    render(<TextForm settings={settings} set={set} works={[]} />);
    return set;
  };
  const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

  test("Title link and Text link with examples; refused links show an inline error", () => {
    form({ title: "A", text: "Go [x](javascript:x)", title_href: "http://x.org/", text_href: "tel:abc" });
    expect(input("Title link").placeholder).toBe("mailto:you@example.com");
    expect(input("Text link").placeholder).toBe("tel:+66 2 201 0833");
    expect(screen.getByText(/^Makes the title a link\./)).toBeTruthy();
    expect(screen.getByText(/Use https:\/\/, not http:\/\//)).toBeTruthy();
    expect(screen.getByText(/Write tel: and the number/)).toBeTruthy();
    expect(screen.getByText(/The link “x” \(javascript:x\) shows as plain text/)).toBeTruthy();
    expect(input("Title link").getAttribute("aria-invalid")).toBe("true");
    expect(input("Whole-tile link").getAttribute("aria-invalid")).toBeNull();
  });

  test("a whole-tile link turns both off and says why; good links show no error", () => {
    form({ title: "A", text: "b", href: "mailto:you@example.com", title_href: "/x/" });
    expect(input("Title link").disabled).toBe(true);
    expect(input("Text link").disabled).toBe(true);
    expect(screen.getAllByText(/^Off: the whole tile is a link\. Clear Whole-tile link/)).toHaveLength(2);
    expect(document.querySelectorAll(".error")).toHaveLength(0);
  });

  test("typing a link writes its own key", () => {
    const set = form({ title: "A", text: "b" });
    input("Text link").value = "tel:+66 2";
    input("Text link").dispatchEvent(new Event("input", { bubbles: true }));
    expect(set.mock.calls).toEqual([["text_href", "tel:+66 2"]]);
  });
});

describe("TextForm: links behind a toggle, and the post editor's shortcuts (2026-12-06)", () => {
  test("Add a link opens the three link fields; a set link opens them from the start", async () => {
    render(<TextForm settings={{ title: "A" }} set={vi.fn()} works={[]} />);
    const toggle = screen.getByRole("button", { name: "Add link" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById("tf-links")!.hidden).toBe(true);
    await userEvent.click(toggle);
    expect(document.getElementById("tf-links")!.hidden).toBe(false);
    cleanup();
    render(<TextForm settings={{ title: "A", text_href: "tel:+66 2" }} set={vi.fn()} works={[]} />);
    expect(screen.getByRole("button", { name: "Hide links" }).getAttribute("aria-expanded")).toBe("true");
  });

  test("Ctrl+B and Ctrl+K mark the selection; a URL pasted over words links them", async () => {
    let text = "say hi now";
    const set = vi.fn((k: string, v: unknown) => { if (k === "text") text = String(v); });
    render(<TextForm settings={{ text }} set={set} works={[]} />);
    const ta = screen.getByLabelText("Text") as HTMLTextAreaElement;
    ta.focus();
    ta.setSelectionRange(4, 6);
    await userEvent.keyboard("{Control>}b{/Control}");
    expect(text).toBe("say **hi** now");
    ta.value = "say hi now";
    ta.setSelectionRange(4, 6);
    await userEvent.keyboard("{Control>}k{/Control}");
    expect(text).toBe("say [hi](https://) now");
    ta.value = "say hi now";
    ta.setSelectionRange(4, 6);
    const paste = new Event("paste", { bubbles: true, cancelable: true }) as any;
    paste.clipboardData = { getData: () => "https://example.org/" };
    ta.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
    expect(text).toBe("say [hi](https://example.org/) now");
  });
});

