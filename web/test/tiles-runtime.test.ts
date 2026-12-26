// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-ignore plain JS module served from /js/
import * as rt from "../public/js/tiles-runtime.js";

function flapHtml(value: string, max = 12): string {
  const cells = [...value].map((c) => `<span class="c" aria-hidden="true">${c}</span>`).join("");
  return `<span class="flap" role="img" aria-label="${value}" data-flap data-flap-max="${max}">${cells}</span>`;
}

function stubMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: reduce && q.includes("reduce"),
    media: q,
    addEventListener() {},
    removeEventListener() {},
  }));
}

// Node 25 ships its own (unusable) global localStorage, which hides jsdom's: use a Map.
function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  };
}

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })));
  stubMotion(false);
});

afterEach(() => {
  rt.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("tiles-runtime", () => {
  it("hides tile after show_until", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-14T23:59:30Z"));
    document.body.innerHTML = `
      <div class="tiles" data-tiles>
        <a class="tile" id="next" data-tile-id="next" data-show-until="2027-01-15T00:00:00.000Z">Boarding soon</a>
        <a class="tile" id="arr" data-tile-id="arr" data-successor-of="next" hidden>Arrived</a>
        <a class="tile" id="other" data-tile-id="other">Other</a>
      </div>`;
    rt.init(document);
    const next = document.getElementById("next")!;
    const arr = document.getElementById("arr")!;
    expect(next.hidden).toBe(false);
    expect(arr.hidden).toBe(true);

    vi.advanceTimersByTime(61_000);
    expect(next.hidden).toBe(true);
    expect(arr.hidden).toBe(false);
    expect(document.getElementById("other")!.hidden).toBe(false);
  });

  it("split-flap keeps aria-label equal to value", () => {
    document.body.innerHTML = flapHtml("21:47", 5);
    const el = document.querySelector<HTMLElement>("[data-flap]")!;
    rt.setFlap(el, "21:48");
    expect(el.getAttribute("aria-label")).toBe("21:48");
    rt.setFlap(el, "1,234");
    expect(el.getAttribute("aria-label")).toBe("1,234");
    expect(el.querySelectorAll(".c")).toHaveLength(5);
    // over the limit: plain mono, label still equals the value
    rt.setFlap(el, "123,456,789");
    expect(el.getAttribute("aria-label")).toBe("123,456,789");
    expect(el.classList.contains("flap--plain")).toBe(true);
    for (const c of el.querySelectorAll(".c")) expect(c.getAttribute("aria-hidden")).toBe("true");
  });

  it("flips changed cells when motion is allowed", () => {
    document.body.innerHTML = flapHtml("21:47", 5);
    const el = document.querySelector<HTMLElement>("[data-flap]")!;
    rt.setFlap(el, "21:48");
    const flipped = [...el.querySelectorAll(".c")].filter((c) => c.classList.contains("flip"));
    expect(flipped).toHaveLength(1);
  });

  it("flip adds leaves with old and new characters; text is the new character at once", () => {
    document.body.innerHTML = flapHtml("21:47", 5);
    const el = document.querySelector<HTMLElement>("[data-flap]")!;
    rt.setFlap(el, "21:48");
    const cells = [...el.querySelectorAll<HTMLElement>(".c")];
    const last = cells[4];
    expect(last.querySelector(".leaf.lt")!.getAttribute("data-ch")).toBe("7");
    expect(last.querySelector(".leaf.lb")!.getAttribute("data-ch")).toBe("7");
    expect(last.querySelector(".leaf.nb")!.getAttribute("data-ch")).toBe("8");
    for (const l of last.querySelectorAll(".leaf")) expect(l.getAttribute("aria-hidden")).toBe("true");
    expect(last.textContent).toBe("8");
    for (const c of cells.slice(0, 4)) expect(c.querySelectorAll(".leaf")).toHaveLength(0);
  });

  it("leaves go at animationend of the new bottom leaf", () => {
    document.body.innerHTML = flapHtml("21:47", 5);
    const el = document.querySelector<HTMLElement>("[data-flap]")!;
    rt.setFlap(el, "21:48");
    const last = el.querySelectorAll<HTMLElement>(".c")[4];
    last.querySelector(".leaf.nb")!.dispatchEvent(new Event("animationend", { bubbles: true }));
    expect(last.querySelectorAll(".leaf")).toHaveLength(0);
    expect(last.classList.contains("flip")).toBe(false);
    expect(last.textContent).toBe("8");
  });

  it("a second change during a flip replaces the leaves", () => {
    document.body.innerHTML = flapHtml("21:47", 5);
    const el = document.querySelector<HTMLElement>("[data-flap]")!;
    rt.setFlap(el, "21:48");
    rt.setFlap(el, "21:49");
    const last = el.querySelectorAll<HTMLElement>(".c")[4];
    expect(last.querySelectorAll(".leaf.nb")).toHaveLength(1);
    expect(last.querySelector(".leaf.nb")!.getAttribute("data-ch")).toBe("9");
    expect(last.querySelector(".leaf.lt")!.getAttribute("data-ch")).toBe("8");
    expect(last.textContent).toBe("9");
  });

  it("separator cells get no leaves", () => {
    document.body.innerHTML = flapHtml("1:00", 4);
    const el = document.querySelector<HTMLElement>("[data-flap]")!;
    rt.setFlap(el, "1 00");
    const sep = el.querySelectorAll<HTMLElement>(".c")[1];
    expect(sep.querySelectorAll(".leaf")).toHaveLength(0);
    expect(sep.textContent).toBe(" ");
    expect(sep.classList.contains("sp")).toBe(true);
  });

  it("a value of a new length rebuilds the cells with no leftover leaves", () => {
    document.body.innerHTML = flapHtml("9", 9);
    const el = document.querySelector<HTMLElement>("[data-flap]")!;
    rt.setFlap(el, "10");
    rt.setFlap(el, "100");
    expect([...el.querySelectorAll(".c")].map((c) => c.textContent).join("")).toBe("100");
    expect(el.querySelectorAll(".c")).toHaveLength(3);
  });

  it("reduced motion: no flip class added", () => {
    stubMotion(true);
    document.body.innerHTML = flapHtml("0", 9);
    const el = document.querySelector<HTMLElement>("[data-flap]")!;
    rt.setFlap(el, "12");
    expect(el.querySelectorAll(".flip")).toHaveLength(0);
    expect(el.querySelectorAll(".leaf")).toHaveLength(0);
    expect([...el.querySelectorAll(".c")].map((c) => c.textContent).join("")).toBe("12");
    expect(el.getAttribute("aria-label")).toBe("12");
  });

  it("clock text is 24-hour HH:MM in the tile time zone", () => {
    expect(rt.clockText("Asia/Bangkok", new Date("2026-12-03T14:47:00Z"))).toBe("21:47");
  });

  it("return visit changes the duck hint", () => {
    localStorage.setItem("htb-visits", "1");
    document.body.innerHTML = `<section class="tile" data-name-tile><img class="hide-duck" alt=""><p class="hint">Something on this page is looking at you.</p></section>`;
    rt.init(document);
    expect(document.querySelector(".hint")!.textContent).toBe("Oh, you again.");
    expect(localStorage.getItem("htb-visits")).toBe("2");
  });

  it("duck reveals after 20 s on the page", () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<section class="tile" data-name-tile><img class="hide-duck" alt=""><p class="hint">x</p></section>`;
    rt.init(document);
    const tile = document.querySelector("[data-name-tile]")!;
    expect(tile.classList.contains("duck-seen")).toBe(false);
    vi.advanceTimersByTime(20_000);
    expect(tile.classList.contains("duck-seen")).toBe(true);
  });

  it("no rule: the duck is never a link (owner 2026-12-05: the About link of the reveal is gone)", () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<section class="tile" data-name-tile><span class="hide-duck"><img src="/duck_mascot.svg" alt=""></span><p class="hint">x</p></section>`;
    rt.init(document);
    const before = document.querySelector<HTMLElement>(".hide-duck")!;
    expect(document.querySelector("a")).toBeNull();
    vi.advanceTimersByTime(20_000);
    expect(document.querySelector("[data-name-tile]")!.classList.contains("duck-seen")).toBe(true);
    expect(document.querySelector("a")).toBeNull();
    const duck = document.querySelector<HTMLElement>(".hide-duck")!;
    expect(duck).toBe(before);
    duck.focus();
    expect(document.activeElement).not.toBe(duck);
  });

  it("3 pointer moves over the duck reveal it, with no link (reduced motion too)", () => {
    vi.useFakeTimers();
    stubMotion(true);
    document.body.innerHTML = `<section class="tile" data-name-tile><span class="hide-duck"><img alt=""></span></section>`;
    rt.init(document);
    const tile = document.querySelector("[data-name-tile]")!;
    const span = tile.querySelector(".hide-duck")!;
    (span as any).getBoundingClientRect = () => ({ left: 0, top: 0, right: 100, bottom: 100 });
    for (const t of [1000, 1300, 1600]) {
      const e = new Event("pointermove") as any;
      Object.defineProperties(e, { clientX: { value: 50 }, clientY: { value: 50 }, timeStamp: { value: t } });
      tile.dispatchEvent(e);
    }
    expect(tile.classList.contains("duck-seen")).toBe(true);
    expect(tile.querySelector("a")).toBeNull();
  });
});

// ---- cover tiles (tiles-covers.js)
// @ts-ignore plain JS module served from /js/
import * as cov from "../public/js/tiles-covers.js";

function coverTile(attrs: string): HTMLElement {
  document.body.innerHTML = `
    <div class="tiles" data-tiles><div class="tile">
      <div class="cov" ${attrs}>
        <span class="k">Label</span>
        <ul class="covers" data-covers-list hidden></ul>
        <a class="cov-src" href="https://example.org/profile" data-covers-fallback>Fallback</a>
      </div></div></div>`;
  return document.querySelector("[data-covers]") as HTMLElement;
}

function okJSON(body: unknown) {
  return { ok: true, status: 200, json: async () => body };
}

const NOW = {
  version: 1,
  listening: { ok: true, fetched_at: "2026-12-03T10:00:00Z", data: { track: "Song A", artist: "X", now_playing: true } },
  watching: { ok: true, fetched_at: "2026-12-03T10:00:00Z", data: { items: [
    { href: "https://simkl.com/anime/42/frieren", image: "https://simkl.in/posters/ab/cd_c.webp", alt: "Poster: Frieren", title: "Frieren", meta: "Episode 5" },
    { href: "https://simkl.com/tv/7", image: "https://simkl.in/posters/ef/gh_c.webp", alt: "Poster: Slow Horses", title: "Slow Horses", meta: "Season 5, episode 6" },
    { href: "https://simkl.com/tv/8", image: "https://simkl.in/posters/x_c.webp", alt: "Poster: Third", title: "Third", meta: "" },
  ] } },
  reading: { ok: false, fetched_at: null, data: null },
  photos: { ok: true, fetched_at: "2026-12-03T10:00:00Z", data: { items: [
    { raw: "https://images.unsplash.com/photo-a?ixid=1", href: "https://unsplash.com/photos/a", alt: "A temple at dusk", date: "2026-10-03", width: 600, height: 400, loc: "Bangkok, Thailand" },
    { raw: "https://images.unsplash.com/photo-b", href: "https://unsplash.com/photos/b", alt: "", date: "2026-10-03", width: 0, height: 0, loc: "" },
  ] } },
};

describe("cover tiles (now.json)", () => {
  it("no now.json: fallback stays, no throw", () => {
    const root = coverTile('data-covers="simkl" data-limit="2"');
    expect(cov.loadCover(root, null)).toBe(false);
    expect(root.querySelector("[data-covers-list]")!.hasAttribute("hidden")).toBe(true);
    expect(root.querySelector("[data-covers-fallback]")!.textContent).toBe("Fallback");
  });

  it("a section without data (failed source, never fetched): fallback stays", () => {
    const root = coverTile('data-covers="anilist" data-limit="1"');
    expect(cov.loadCover(root, NOW)).toBe(false);
    expect(root.classList.contains("is-filled")).toBe(false);
  });

  it("Watching: the section's items, up to data-limit, poster with alt and meta", () => {
    const root = coverTile('data-covers="simkl" data-limit="2"');
    expect(cov.loadCover(root, NOW)).toBe(true);
    const imgs = [...root.querySelectorAll("img")];
    expect(imgs.map((i) => i.alt)).toEqual(["Poster: Frieren", "Poster: Slow Horses"]);
    expect(imgs[0].getAttribute("src")).toBe("https://simkl.in/posters/ab/cd_c.webp");
    expect(root.querySelector("a")!.getAttribute("href")).toBe("https://simkl.com/anime/42/frieren");
    expect([...root.querySelectorAll(".cover-meta")].map((m) => m.textContent)).toEqual(["Episode 5", "Season 5, episode 6"]);
    expect(root.classList.contains("is-filled")).toBe(true);
    expect(root.querySelector("[data-covers-list]")!.hasAttribute("hidden")).toBe(false);
  });

  it("Photos: sized Unsplash URL; caption is the location, else the month", () => {
    const items = cov.coverItems(NOW, "unsplash");
    expect(items[0]).toMatchObject({ alt: "Photo: A temple at dusk", meta: "Bangkok, Thailand", height: 267, href: "https://unsplash.com/photos/a" });
    const u = new URL(items[0].image);
    expect([u.pathname, u.searchParams.get("ixid"), u.searchParams.get("w"), u.searchParams.get("h")]).toEqual(["/photo-a", "1", "400", "267"]);
    expect(items[1]).toMatchObject({ alt: "Photo", meta: "October 2026" });
  });

  it("fetchNow reads the board's data-now URL; a failed load gives null", async () => {
    document.body.innerHTML = `<div class="tiles" data-tiles data-now="https://now.example/now.json"></div>`;
    expect(cov.nowUrlOf(document)).toBe("https://now.example/now.json");
    document.body.innerHTML = `<div class="tiles" data-tiles></div>`;
    expect(cov.nowUrlOf(document)).toBe("/now.json");
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => NOW })));
    expect(await cov.fetchNow("/now.json")).toEqual(NOW);
    expect((fetch as any).mock.calls[0][0]).toBe("/now.json");
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
    expect(await cov.fetchNow("/now.json")).toBeNull();
  });
});

describe("Listening (now.json)", () => {
  function listenTile() {
    document.body.innerHTML = `<div class="tiles" data-tiles data-now="/n.json"><div data-listening>
      <a class="stretch song" href="https://music.htunteza.com"><span class="song-t" data-song aria-busy="true"></span></a>
      <span data-song-status></span></div></div>`;
    return document.querySelector("[data-song]") as HTMLElement;
  }

  it("shows the song; Playing only while the data is fresh", () => {
    const v = listenTile();
    rt.updateListening(document, NOW, Date.parse("2026-12-03T10:03:00Z"));
    expect(v.dataset.full).toBe("Song A, X");
    expect(v.hasAttribute("aria-busy")).toBe(false);
    expect(document.querySelector("[data-song-status]")!.textContent).toBe("Playing");
    rt.updateListening(document, NOW, Date.parse("2026-12-03T11:00:00Z"));
    expect(document.querySelector("[data-song-status]")!.textContent).toBe("Last played");
  });

  it("no data: 'Quiet for now.' (no platform named); a shown song stays on a later failure", () => {
    const v = listenTile();
    rt.updateListening(document, null);
    expect(v.textContent).toBe("Quiet for now.");
    expect(v.classList.contains("quiet")).toBe(true);
    const w = listenTile();
    w.textContent = "Old song";
    rt.updateListening(document, { listening: { ok: false, fetched_at: null, data: null } });
    expect(w.textContent).toBe("Old song");
  });

  it("init reads now.json once from data-now and fills the board; no outside API is called", async () => {
    listenTile();
    const f = vi.fn(async () => ({ ok: true, status: 200, json: async () => NOW }));
    vi.stubGlobal("fetch", f);
    rt.init(document);
    await rt.ready;
    expect(f).toHaveBeenCalledTimes(1);
    expect((f.mock.calls[0] as any[])[0]).toBe("/n.json");
    expect((document.querySelector("[data-song]") as HTMLElement).dataset.full).toBe("Song A, X");
  });
});
