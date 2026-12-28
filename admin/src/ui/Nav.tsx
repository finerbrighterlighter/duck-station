/**
 * Navigation (UX redesign Q2, 2026-12-03).
 *
 * Desktop: a grouped left menu. Station; Content (Posts, Works, Pages, CV, People);
 * Site (Board, Media, Settings); Publish (with the count); Advanced.
 * Phone: 5 tabs at the top (never a bar fixed at the bottom of the screen):
 * Station, Board, New, Publish (count), More. "New" and "More" open a small menu.
 */
import { useEffect, useRef } from "preact/hooks";
import { href, type Screen } from "../route";
import { signOut, privateHost } from "../pb";
import { ACCESS_LOGOUT, MAIN_URL, siteUrl } from "./TopBar";

type Item = { screen: Screen; label: string; hint?: string };

export const GROUPS: { name: string | null; items: Item[] }[] = [
  { name: null, items: [{ screen: "station", label: "Station" }] },
  {
    name: "Content",
    items: [
      { screen: "posts", label: "Posts" },
      { screen: "works", label: "Works" },
      { screen: "pages", label: "Pages" },
      { screen: "cv", label: "CV" },
      { screen: "people", label: "People" },
    ],
  },
  {
    name: "Site",
    items: [
      { screen: "home", label: "Board" },
      { screen: "media", label: "Media" },
      { screen: "settings", label: "Settings" },
    ],
  },
  { name: null, items: [{ screen: "publish", label: "Publish" }] },
  { name: "Advanced", items: [{ screen: "text", label: "Advanced" }] },
];

/** Flat list (tests and the phone "More" menu). */
export const NAV: Item[] = GROUPS.flatMap((g) => g.items);

/** What "New" can make. */
export const NEW_ITEMS: { label: string; to: string; hint: string }[] = [
  { label: "New post", to: href("posts", "new"), hint: "An essay, a note or a talk." },
  { label: "New work", to: href("works", "new"), hint: "A paper, a poster or a report." },
  { label: "New tile", to: "#/home?add=1", hint: "A tile on the board." },
  { label: "Upload file", to: href("media"), hint: "An image or a PDF." },
  { label: "Add to CV", to: href("cv"), hint: "Select the CV section, then Add." },
];

const Badge = ({ count }: { count: number }) =>
  count > 0 ? (
    <>
      <i class="badge nav-badge" aria-hidden="true">{count.toLocaleString("en-US")}</i>
      <span class="sr"> ({count.toLocaleString("en-US")} to publish)</span>
    </>
  ) : null;

/** Close an open <details> menu after a pick. */
const closeMenu = (e: Event) => (e.currentTarget as HTMLElement).closest("details")?.removeAttribute("open");

export function Nav({ current, count = 0 }: { current: Screen; count?: number }) {
  const on = (s: Screen) => (s === current ? { class: "on", "aria-current": "page" as const } : {});
  const moreOn = !["station", "home", "publish"].includes(current);
  const tabsRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const root = tabsRef.current;
    if (!root) return;
    const closeAll = (keep?: Element | null) => {
      for (const d of root.querySelectorAll("details.tab-menu[open]")) {
        if (d !== keep) d.removeAttribute("open");
      }
    };
    const onToggle = (e: Event) => {
      const d = e.target as HTMLDetailsElement;
      if (d?.open) closeAll(d);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeAll(); };
    const onDown = (e: Event) => { if (!root.contains(e.target as Node)) closeAll(); };
    root.addEventListener("toggle", onToggle, true);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      root.removeEventListener("toggle", onToggle, true);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, []);

  return (
    <>
      <nav class="nav nav-desk" id="admin-nav" aria-label="Sections">
        {GROUPS.map((g) => (
          <div class="nav-group">
            {g.name && <p class="nav-group-name">{g.name}</p>}
            {g.items.map((n) => (
              <a href={href(n.screen)} {...on(n.screen)}>
                <span>{n.label}</span>
                {n.screen === "publish" && <Badge count={count} />}
              </a>
            ))}
          </div>
        ))}
      </nav>
      <nav ref={tabsRef} class="nav nav-tabs" aria-label="Sections">
        <a href={href("station")} {...on("station")}>Station</a>
        <a href={href("home")} {...on("home")}>Board</a>
        <details class="tab-menu">
          <summary>New</summary>
          <div class="tab-menu-list">
            {NEW_ITEMS.map((n) => (
              <a href={n.to} onClick={closeMenu}><strong>{n.label}</strong><span class="muted">{n.hint}</span></a>
            ))}
          </div>
        </details>
        <a href={href("publish")} {...on("publish")}>Publish<Badge count={count} /></a>
        <details class={`tab-menu tab-more${moreOn ? " on" : ""}`}>
          <summary aria-current={moreOn ? "page" : undefined}>More</summary>
          <div class="tab-menu-list">
            {GROUPS.filter((g) => g.name).map((g) => (
              <>
                <p class="nav-group-name">{g.name}</p>
                {g.items.filter((n) => n.screen !== "home").map((n) => (
                  <a href={href(n.screen)} onClick={closeMenu} {...on(n.screen)}>{n.label}</a>
                ))}
              </>
            ))}
            <p class="nav-group-name">Account</p>
            <a href={siteUrl()} target="_blank" rel="noopener">View beta</a>
            <a href={MAIN_URL} target="_blank" rel="noopener">View site</a>
            <button type="button" class="tab-menu-btn" onClick={() => signOut()}>Sign out</button>
            {!privateHost() && <a href={ACCESS_LOGOUT}>Sign out everywhere</a>}
          </div>
        </details>
      </nav>
    </>
  );
}
