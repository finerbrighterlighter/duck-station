// @pb
/**
 * Admin upgrade Round D (media), against the throwaway PocketBase:
 * the media library (files with "Used by"), delete blocked while used, replace keeps the
 * public path, alt text required, the WebP pipeline (canvas mocked), the PDF magic-byte
 * check, Blood gallery add and remove, the work PDF control, blood centre order.
 */
import PocketBase, { BaseAuthStore } from "pocketbase";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, inject, test, vi } from "vitest";
import { asker } from "../src/ui/ask";
import { createDraft } from "../src/data";
import { narrow } from "../src/records";
import { login, pb } from "../src/pb";
import { parseHash } from "../src/route";
import { NAV } from "../src/ui/Nav";
import { deleteItem, renameRefs, replaceItem, uploadGalleryPhoto } from "../src/media/actions";
import { checkImageInput, fitLongSide, fitWidth, prepareImage, suggestAlt, type ImageDeps } from "../src/media/image";
import { bodyRefersTo, buildLibrary, filterItems, loadLibrary, markdownFor, type LibraryData } from "../src/media/library";
import { isPdf, nameWarning } from "../src/media/pdf";
import { ImageDialog } from "../src/media/ImageDialog";
import { stagedPath } from "../src/media/PdfControl";
import { centreOrder, centreOrders } from "../src/screens/Pages/PageForm";
import Media from "../src/screens/Media";
import PagesScreen from "../src/screens/Pages";
import { WorkEditor } from "../src/screens/Works/WorkEditor";
import { EDITOR, SUPERUSER } from "./creds";

const su = new PocketBase(inject("pbUrl"), new BaseAuthStore());
let n = 0;
const uniq = (p: string) => `${p}${Date.now().toString(36)}${n++}`;
const PUB_AT = "2026-01-01 00:00:00.000Z";
const PDF = (name: string, text = "hello") => new File([`%PDF-1.4\n${text}`], name, { type: "application/pdf" });
/** Bytes PocketBase detects as WebP (RIFF....WEBPVP8 ). */
const webpBlob = (tag = "x") => new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46, 40, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20, ...new TextEncoder().encode(tag.padEnd(24, "."))])], { type: "image/webp" });

/** Canvas stand-in: records the sizes drawn and returns a small WebP blob. */
function fakeDeps(w: number, h: number) {
  const drawn: { width: number; height: number; quality: number }[] = [];
  const deps: ImageDeps = {
    decode: async () => ({ width: w, height: h, source: {} as CanvasImageSource }),
    encode: async (_s, size, quality) => { drawn.push({ ...size, quality }); return webpBlob(`${size.width}x${size.height}`); },
  };
  return { deps, drawn };
}
const jpeg = (name: string, bytes = 1000) => new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });

async function published(coll: string, f: Record<string, unknown>, files?: Record<string, File | File[]>) {
  const r = await su.collection(coll).create({ ...f, ...(files ?? {}), pending: false, published_at: PUB_AT });
  // snapshot = the stored fields, file names included
  const snap: Record<string, unknown> = { ...f };
  for (const k of Object.keys(files ?? {})) snap[k] = r[k];
  return su.collection(coll).update(r.id, { published: snap });
}

beforeAll(async () => {
  // jsdom's File / FormData do not reach Node's fetch as multipart (as test/posts.test.tsx)
  const nodeForm = (await new Response(new URLSearchParams()).formData()).constructor as typeof FormData;
  const { Blob: NodeBlob, File: NodeFile } = await import("node:buffer");
  Object.assign(globalThis, { FormData: nodeForm, Blob: NodeBlob, File: NodeFile });
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
});
beforeEach(async () => {
  localStorage.clear();
  if (!pb.authStore.isValid) await login(EDITOR.email, EDITOR.password);
});
afterEach(() => { cleanup(); location.hash = ""; vi.restoreAllMocks(); });

// ------------------------------------------------------------------ pure model

const empty = (): LibraryData => ({ files: [], posts: [], pages: [], works: [], tiles: [], redirects: [], profile: [], settings: [], cv_entries: [], blood_centres: [], researchers: [], institutions: [] });

describe("library model", () => {
  test("files, post images and gallery photos with Used by", () => {
    const d = empty();
    d.files = [
      { id: "f1", path: "/docs/a b.pdf", file: "a_b_x.pdf", published: { path: "/docs/a b.pdf", file: "a_b_x.pdf" } },
      { id: "f2", path: "/docs/unused.pdf", file: "u.pdf", published: null, pending: true },
      { id: "f3", path: "/favicon.ico", file: "fav.ico", published: { path: "/favicon.ico" } },
    ] as any;
    d.works = [{ id: "w1", title: "Paper", pdf_path: "/docs/a b.pdf", published: null, pending: true }] as any;
    d.redirects = [{ id: "gone", from: "/docs/a b.pdf", to: "/x/", published: null, pending: false }] as any; // a live removal uses nothing
    d.posts = [{
      id: "p1", title: "Trip", url: "/posts/trip/", body: ':::figure{src="em-loop.png"}\nx\n:::\n\nSee [slides](/docs/a%20b.pdf).',
      cover: "new_abc.webp", images: ["em_loop_q.png", "new_abc.webp", "junk_z.png"],
      published: { images: ["em_loop_q.png", "old_y.png"], image_names: { "em-loop.png": "em_loop_q.png" }, body: "" },
    }] as any;
    d.pages = [{ id: "pg", url: "/blood/", title: "Blood", images: ["a_full.webp", "a_thumb.webp", "b_full.webp"],
      gallery: [{ name: "a.jpg", full: "a_full.webp", thumb: "a_thumb.webp", alt: "Card" }], published: { images: ["a_full.webp", "a_thumb.webp"] } }] as any;
    const items = buildLibrary(d, { "files/f1/a_b_x.pdf": 2048 });
    const by = (k: string) => items.find((i) => i.key === k)!;

    const pdf = by("files/f1/a_b_x.pdf");
    expect(pdf).toMatchObject({ type: "pdf", owner: "work", status: "Live", size: 2048, path: "/docs/a b.pdf" });
    expect(pdf.usedBy.map((u) => `${u.coll}:${u.where}`).sort()).toEqual(["posts:Body", "works:PDF"]);
    expect(by("files/f2/u.pdf")).toMatchObject({ status: "New", usedBy: [], owner: "site" });
    expect(by("files/f3/fav.ico").usedBy[0].label).toBe("Site code");

    expect(by("posts/p1/em_loop_q.png")).toMatchObject({ name: "em-loop.png", status: "Live", mdRef: "em-loop.png", path: "/posts/trip/em_loop_q.png" });
    expect(by("posts/p1/em_loop_q.png").usedBy[0].where).toBe("Body");
    expect(by("posts/p1/new_abc.webp")).toMatchObject({ status: "New" });
    expect(by("posts/p1/new_abc.webp").usedBy[0].where).toBe("Cover");
    expect(by("posts/p1/junk_z.png").usedBy).toEqual([]);
    expect(by("posts/p1/old_y.png")).toMatchObject({ status: "Leaving", liveOnly: true });

    expect(by("pages/pg/a_full.webp").usedBy[0].where).toBe("Gallery photo 1 (also /mm/blood/)");
    expect(by("pages/pg/b_full.webp")).toMatchObject({ status: "New", usedBy: [] });

    expect(filterItems(items, { type: "pdf" }).length).toBe(2);
    expect(filterItems(items, { owner: "page" }).length).toBe(3);
    expect(filterItems(items, { status: "unused" }).map((i) => i.stored).sort()).toEqual(["b_full.webp", "junk_z.png", "u.pdf"]);
    expect(filterItems(items, { q: "trip loop" }).map((i) => i.stored)).toEqual(["em_loop_q.png"]);
    expect(markdownFor(pdf)).toBe("[a b.pdf](/docs/a%20b.pdf)");
  });

  test("gallery globs and Markdown images count as uses; renames keep other names", () => {
    expect(bodyRefersTo(':::gallery{match="{cover.webp,credits.webp}"}\n:::', "credits.webp")).toBe(true);
    expect(bodyRefersTo(':::gallery{match="rcpt-*"}\n:::', "other.webp")).toBe(false);
    expect(bodyRefersTo("![a](pic.png)", "pic.png")).toBe(true);
    expect(bodyRefersTo("![a](xpic.png)", "pic.png")).toBe(false);
    expect(renameRefs(':::gallery{match="{rcpt-1.webp,rcpt-12.webp}"}', "rcpt-1.webp", "r_new.webp")).toBe(':::gallery{match="{r_new.webp,rcpt-12.webp}"}');
    expect(renameRefs("![a](pic.png) xpic.png", "pic.png", "n.webp")).toBe("![a](n.webp) xpic.png");
  });
});

// ------------------------------------------------------------------ image pipeline

describe("image pipeline", () => {
  test("15 MB limit and non-images get a clear message", () => {
    expect(checkImageInput({ name: "big.jpg", type: "image/jpeg", size: 16 * 1024 * 1024 })).toMatch(/16 MB\. The limit is 15 MB/);
    expect(checkImageInput({ name: "ok.jpg", type: "image/jpeg", size: 15 * 1024 * 1024 })).toBe("");
    expect(checkImageInput({ name: "notes.txt", type: "text/plain", size: 10 })).toMatch(/not an image/);
  });

  test("resize to WebP: 2000 px long side, 480 px thumbnail, quality 0.82, never upscale", async () => {
    expect(fitLongSide(4000, 3000)).toEqual({ width: 2000, height: 1500 });
    expect(fitLongSide(3000, 6000)).toEqual({ width: 1000, height: 2000 });
    expect(fitLongSide(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitWidth(2000, 1500)).toEqual({ width: 480, height: 360 });
    const { deps, drawn } = fakeDeps(4032, 3024);
    const steps: string[] = [];
    const out = await prepareImage(jpeg("IMG_1.JPG"), { thumb: true, deps, onProgress: (s) => steps.push(s) });
    expect(drawn).toEqual([{ width: 2000, height: 1500, quality: 0.82 }, { width: 480, height: 360, quality: 0.82 }]);
    expect(out.full).toMatchObject({ name: "img_1.webp", type: "image/webp" });
    expect(out.thumb!.name).toBe("img_1_thumb.webp");
    expect(steps[0]).toMatch(/Reading/);
    await expect(prepareImage(new File([new Uint8Array(16 * 1024 * 1024)], "huge.jpg", { type: "image/jpeg" }), { deps })).rejects.toThrow(/15 MB/);
  });

  test("alt text suggestion comes from the file name", () => {
    expect(suggestAlt("blood_th10.jpg")).toBe("Blood th10");
    expect(suggestAlt("IMG 2041 (2).JPG")).toBe("IMG 2041 2");
  });

  test("the alt-text prompt: the button stays off until alt text is typed; suggestion must be taken", async () => {
    const run = vi.fn(async () => {});
    render(<ImageDialog file={jpeg("dog_park.jpg")} title="Add an image" action="Insert" run={run} onClose={() => {}} />);
    const btn = screen.getByRole("button", { name: "Insert" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(screen.getByText("Type the alt text first.")).toBeTruthy();
    fireEvent.input(screen.getByLabelText("Alt text (required)"), { target: { value: "   " } });
    expect(btn.disabled).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Use and edit" }));
    expect((screen.getByLabelText("Alt text (required)") as HTMLTextAreaElement).value).toBe("Dog park");
    expect(btn.disabled).toBe(false);
    await userEvent.click(btn);
    await waitFor(() => expect(run).toHaveBeenCalledWith("Dog park", expect.any(Function)));
  });

  test("the prompt refuses a file over 15 MB before any upload", () => {
    const run = vi.fn();
    render(<ImageDialog file={new File([new Uint8Array(15 * 1024 * 1024 + 1)], "big.jpg", { type: "image/jpeg" })} title="Add" action="Insert" run={run} onClose={() => {}} />);
    expect(screen.getByRole("alert").textContent).toMatch(/limit is 15 MB/);
    expect((screen.getByRole("button", { name: "Insert" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

// ------------------------------------------------------------------ PDFs

describe("PDF checks", () => {
  test("magic bytes and name warning", async () => {
    expect(await isPdf(PDF("a.pdf"))).toBe(true);
    expect(await isPdf(new File(["<html>"], "a.pdf"))).toBe(false);
    expect(await isPdf(new File(["%PD"], "a.pdf"))).toBe(false);
    expect(nameWarning("/docs/paper.pdf", { name: "paper.pdf" })).toBe("");
    expect(nameWarning("/docs/paper.pdf", { name: "final_v2.pdf" })).toMatch(/keeps the address \/docs\/paper\.pdf/);
    expect(stagedPath("/docs/p.pdf", { file: PDF("x.pdf"), removed: false })).toBe("/docs/p.pdf");
    expect(stagedPath("", { file: PDF("x.pdf"), removed: false })).toBe("/docs/x.pdf");
    expect(stagedPath("/docs/p.pdf", { file: null, removed: true })).toBe("");
  });

  test("work PDF control: refuses a non-PDF, replaces keeping the public path, removes as pending", async () => {
    const path = `/docs/${uniq("paper_")}.pdf`;
    const f = await published("files", { path }, { file: PDF("paper.pdf", "v1") });
    const w = await published("works", { type: "journal", title: uniq("Pdf work "), url: `/works/journal/${uniq("pw")}/`, pdf_path: path });
    render(<WorkEditor id={w.id} />);
    await screen.findByDisplayValue(w.title);
    expect(await screen.findByRole("link", { name: "Open" })).toBeTruthy();
    await userEvent.upload(screen.getByLabelText("Replace PDF"), new File(["<html>"], "fake.pdf", { type: "application/pdf" }));
    expect(await screen.findByText(/is not a PDF/)).toBeTruthy();
    await userEvent.upload(screen.getByLabelText("Replace PDF"), PDF("other_name.pdf", "v2"));
    expect(await screen.findByText(/keeps the address/)).toBeTruthy();
    // Q3: a picked PDF uploads at once (no Save button)
    await waitFor(async () => {
      const got = await su.collection("files").getOne(f.id);
      expect(got.file).not.toBe(f.file);
      expect(got).toMatchObject({ path, pending: true });
    });
    expect((await su.collection("works").getOne(w.id)).pdf_path).toBe(path);
    cleanup();

    render(<WorkEditor id={w.id} />);
    await screen.findByDisplayValue(w.title);
    await userEvent.click(await screen.findByRole("button", { name: "Remove PDF" }));
    await waitFor(async () => expect((await su.collection("works").getOne(w.id)).pdf_path).toBe(""), { timeout: 5000 });
    expect(await su.collection("files").getOne(f.id)).toMatchObject({ unpublish: true, pending: true });
  });
});

// ------------------------------------------------------------------ library on PocketBase

describe("media library", () => {
  test("lists files with Used by; delete blocked while used; replace keeps the path; delete unused", async () => {
    const used = `/docs/${uniq("used_")}.pdf`;
    const free = `/docs/${uniq("free_")}.pdf`;
    const fu = await published("files", { path: used }, { file: PDF("u.pdf") });
    const ff = await published("files", { path: free }, { file: PDF("f.pdf") });
    const w = await published("works", { type: "journal", title: uniq("Lib work "), url: `/works/journal/${uniq("lw")}/`, pdf_path: used });

    const { items } = await loadLibrary();
    const iu = items.find((i) => i.coll === "files" && i.recId === fu.id)!;
    const iff = items.find((i) => i.coll === "files" && i.recId === ff.id)!;
    expect(iu.usedBy.map((u) => u.label)).toContain(w.title);
    expect(iu.size).toBeGreaterThan(5); // GET /api/media/sizes
    expect(iff.usedBy).toEqual([]);

    await expect(deleteItem(iu)).rejects.toThrow(/In use by/);
    expect((await su.collection("files").getOne(fu.id)).unpublish).toBe(false);

    const before = (await su.collection("files").getOne(fu.id)).file;
    await replaceItem(iu, PDF("new content.pdf", "v2"));
    const after = await su.collection("files").getOne(fu.id);
    expect(after).toMatchObject({ path: used, pending: true });
    expect(after.file).not.toBe(before);
    await expect(replaceItem(iu, new File(["GIF89a"], "x.pdf"))).rejects.toThrow(/not a PDF/);

    expect(await deleteItem(iff)).toMatch(/when you publish/);
    expect(await su.collection("files").getOne(ff.id)).toMatchObject({ unpublish: true, pending: true });
  });

  test("the screen: search, filters, Used by, blocked delete dialog", async () => {
    const path = `/docs/${uniq("screen_")}.pdf`;
    await published("files", { path }, { file: PDF("s.pdf") });
    const w = await published("works", { type: "journal", title: uniq("Screen work "), url: `/works/journal/${uniq("sw")}/`, pdf_path: path });
    render(<Media route={{ screen: "media", params: [], query: { q: path.slice(6, -4) } }} />);
    const card = await screen.findByText(path, { selector: "code" });
    const li = card.closest("li")! as HTMLElement;
    expect(within(li).getByRole("link", { name: w.title })).toBeTruthy();
    expect(within(li).queryByRole("button", { name: /^Delete/ })).toBeNull(); // Delete waits behind "More"
    await userEvent.click(within(li).getByRole("button", { name: /^More for/ }));
    await userEvent.click(within(li).getByRole("button", { name: /^Delete/ }));
    const dlg = await screen.findByRole("dialog", { name: "This file is in use" });
    expect(within(dlg).getByText(w.title)).toBeTruthy();
    expect(screen.getByText(/^1 of /)).toBeTruthy();
  });

  test("route and menu", () => {
    expect(parseHash("#/media?type=pdf").screen).toBe("media");
    expect(NAV.map((x) => x.label)).toContain("Media");
    expect(NAV.at(-1)!.label).toBe("Advanced");
  });

  test("replace a post image: WebP upload, body points at it, old file stays", async () => {
    const p = await createDraft("posts", { title: "Img", url: `/posts/${uniq("img")}/`, body: '![Dog](dog_a.webp)' }, { images: new File([webpBlob("old")], "dog_a.webp", { type: "image/webp" }) });
    const stored = p.images[0];
    await su.collection("posts").update(p.id, { body: `![Dog](${stored})`, cover: stored });
    const { items } = await loadLibrary();
    const it = items.find((i) => i.key === `posts/${p.id}/${stored}`)!;
    expect(it.usedBy.map((u) => u.where).sort()).toEqual(["Body", "Cover"]);
    const { deps } = fakeDeps(3000, 2000);
    await replaceItem(it, jpeg("dog new.jpg"), { deps });
    const after = await su.collection("posts").getOne(p.id);
    expect(after.images.length).toBe(2);
    const fresh = after.images.find((x: string) => x !== stored);
    expect(fresh).toMatch(/^dog_new.*\.webp$/);
    expect(after.body).toBe(`![Dog](${fresh})`);
    expect(after.cover).toBe(fresh);
  });
});

// ------------------------------------------------------------------ Blood gallery and centres

describe("Blood gallery and centres", () => {
  test("add a photo: full WebP + 480 px thumbnail, alt required", async () => {
    const pg = await published("pages", { slug: uniq("g"), url: `/${uniq("gal")}/`, lang: "en", title: "G", body: "", data: { layout: "blood" }, gallery: [] });
    const { deps, drawn } = fakeDeps(1600, 2400);
    await expect(uploadGalleryPhoto(narrow("pages", pg), jpeg("blood_th20.jpg"), "  ", { deps })).rejects.toThrow(/Alt text/);
    const { rec, entry } = await uploadGalleryPhoto(narrow("pages", pg), jpeg("blood_th20.jpg"), "Blood donation record, Thailand", { deps });
    expect(drawn.map((d) => [d.width, d.height])).toEqual([[1333, 2000], [480, 720]]);
    expect(entry).toMatchObject({ name: "blood_th20.jpg", width: 1333, height: 2000, alt: "Blood donation record, Thailand" });
    expect(entry.full).toMatch(/^blood_th20_full/);
    expect(entry.thumb).toMatch(/^blood_th20_thumb/);
    expect(rec.images).toEqual(expect.arrayContaining([entry.full, entry.thumb]));
  });

  test("the Blood form removes a photo (files stay for the media library) and reorders centres", async () => {
    const pg = await published("pages", { slug: uniq("b"), url: `/${uniq("bl")}/`, lang: "en", title: "B", body: "",
      data: { layout: "blood" }, gallery: [{ name: "a.jpg", full: "fa.webp", thumb: "ta.webp", alt: "A" }, { name: "b.jpg", full: "fb.webp", thumb: "tb.webp", alt: "B" }] });
    vi.spyOn(asker, "ask").mockResolvedValue(true);
    render(<PagesScreen route={{ screen: "pages", params: [pg.id] }} />);
    expect(await screen.findByRole("heading", { name: /Gallery \(2 photos\)/ })).toBeTruthy();
    expect(screen.getByLabelText("Upload photos to the gallery")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Remove photo 1" }));
    expect(await screen.findByRole("heading", { name: /Gallery \(1 photos\)/ })).toBeTruthy();
    // Q3: the removal saves at once
    await waitFor(async () => {
      const after = await su.collection("pages").getOne(pg.id);
      expect(after.gallery.map((g: any) => g.full)).toEqual(["fb.webp"]);
      expect(after.pending).toBe(true);
    }, { timeout: 5000 });
  });

  test("centre order: list order, then name; only moved centres change", () => {
    const recs: any[] = [{ id: "c", name: "C", order: 2 }, { id: "a", name: "A" }, { id: "b", name: "B", order: 0 }, { id: "d", name: "D", order: 1 }];
    const ordered = centreOrder(recs);
    expect(ordered.map((r) => r.id)).toEqual(["b", "d", "c", "a"]);
    expect(centreOrders(ordered)).toEqual({ a: 3 });
    expect(centreOrders([ordered[1], ordered[0], ordered[2], ordered[3]])).toEqual({ d: 0, b: 1, a: 3 });
  });
});
