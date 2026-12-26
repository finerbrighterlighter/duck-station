// @pb
/** Preview pane (UX redesign Q8): build button, POST /api/preview, two scaled frames, errors. */
import { cleanup, render, screen } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { pb } from "../src/pb";
import { fitScale, PreviewPane, previewError } from "../src/preview/PreviewPane";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const URL1 = "/api/preview/abcdefghijklmnopqrstuvwxyz012345/posts/x/";

describe("PreviewPane", () => {
  test("flushes, posts the form, then shows the page at phone and desktop width", async () => {
    const order: string[] = [];
    const send = vi.spyOn(pb, "send").mockImplementation(async (path: string, opts: any) => {
      order.push(`send ${path}`);
      expect(opts.method).toBe("POST");
      expect(opts.body).toEqual({ coll: "posts", id: "aaaaaaaaaaaaaaa", fields: { title: "New title", url: "/posts/x/" } });
      return { url: URL1, path: "/posts/x/", ms: 2500 } as any;
    });
    const beforeBuild = vi.fn(async () => { order.push("flush"); });
    render(<PreviewPane coll="posts" recordId="aaaaaaaaaaaaaaa" fields={() => ({ title: "New title", url: "/posts/x/" })} beforeBuild={beforeBuild} />);
    expect(screen.queryByTitle(/Preview of/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Make preview" }));
    await screen.findByRole("button", { name: "Update preview" });
    expect(order).toEqual(["flush", "send /api/preview"]);
    expect(send).toHaveBeenCalledTimes(1);
    const frames = screen.getAllByTitle(/Preview of \/posts\/x\//) as HTMLIFrameElement[];
    expect(frames.map((f) => f.getAttribute("width"))).toEqual(["390", "1440"]);
    for (const f of frames) {
      expect(f.getAttribute("src")).toBe(URL1); // relative: works on both admin origins
      expect(f.getAttribute("sandbox")).toBe("allow-scripts allow-popups");
      expect(f.style.transform).toMatch(/^scale\(/);
    }
    const links = screen.getAllByRole("link", { name: "Open in a new tab" });
    expect(links).toHaveLength(2);
    expect(links[0].getAttribute("href")).toBe(URL1);
    expect(screen.getByRole("status").textContent).toMatch(/made in \d+\.\d s/);
  });

  test("a new record sends id null", async () => {
    const send = vi.spyOn(pb, "send").mockResolvedValue({ url: URL1, path: "/posts/x/", ms: 1 } as any);
    render(<PreviewPane coll="works" recordId={null} fields={() => ({ url: "/works/x/" })} />);
    await userEvent.click(screen.getByRole("button", { name: "Make preview" }));
    await screen.findByRole("button", { name: "Update preview" });
    expect((send.mock.calls[0][1] as any).body).toEqual({ coll: "works", id: null, fields: { url: "/works/x/" } });
  });

  test("a busy server shows plain words and no frames", async () => {
    vi.spyOn(pb, "send").mockRejectedValue({ status: 409, response: { message: "another preview is being built" } });
    render(<PreviewPane coll="pages" recordId="bbbbbbbbbbbbbbb" fields={() => ({})} />);
    await userEvent.click(screen.getByRole("button", { name: "Make preview" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("The server is busy: another preview is being built. Try again in a moment.");
    expect(screen.queryByTitle(/Preview of/)).toBeNull();
    expect((screen.getByRole("button", { name: "Make preview" }) as HTMLButtonElement).disabled).toBe(false);
  });

  test("phone width shows a note instead of the button", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
    try {
      render(<PreviewPane coll="posts" recordId={null} fields={() => ({})} />);
      expect(screen.queryByRole("button")).toBeNull();
      expect(screen.getByText(/needs a wider screen/)).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("preview helpers", () => {
  test("fitScale fits both frames side by side and never enlarges", () => {
    expect(fitScale(1846)).toBe(1);
    expect(fitScale(1845)).toBeLessThan(1);
    expect(fitScale(5000)).toBe(1);
    const s = fitScale(923);
    expect(s).toBeCloseTo(0.5, 2);
    expect((390 + 1440) * s + 16).toBeLessThanOrEqual(923.5);
  });

  test("previewError words", () => {
    expect(previewError({ status: 401 })).toMatch(/Session expired/);
    expect(previewError({ status: 0 })).toMatch(/did not answer/);
    expect(previewError({ status: 500, response: { message: "this record has no page address (url) yet" } }))
      .toBe("Could not make the preview: this record has no page address (url) yet.");
  });
});
