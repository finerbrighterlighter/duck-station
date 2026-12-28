/**
 * Hash router: #/ (Station dashboard), #/home[/tile/<id>], #/posts[/<id>], #/works[/<id>],
 * #/pages[/…], #/cv[/<id>], #/people[/…], #/settings[/…] (Round C forms),
 * #/media (Round D: the media library), #/publish, #/text[/<collection>[/<id>]] (Advanced: any record as YAML). A list keeps its search and filters after a
 * "?" (#/posts?q=dengue&kind=essay), so they survive a reload; `setQuery` rewrites them
 * in place (no hashchange, no new history entry).
 */
export const SCREENS = ["station", "home", "posts", "works", "pages", "cv", "people", "settings", "media", "text", "publish"] as const;
export type Screen = (typeof SCREENS)[number];
export type Query = Record<string, string>;
export type Route = { screen: Screen; params: string[]; query?: Query };

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#\/?/, "");
  const q = raw.indexOf("?");
  const path = q < 0 ? raw : raw.slice(0, q);
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const screen = (SCREENS as readonly string[]).includes(parts[0]) ? (parts[0] as Screen) : "station";
  const route: Route = { screen, params: screen === parts[0] ? parts.slice(1) : [] };
  if (q >= 0) {
    const query: Query = {};
    for (const [k, v] of new URLSearchParams(raw.slice(q + 1))) if (v !== "") query[k] = v;
    if (Object.keys(query).length) route.query = query;
  }
  return route;
}

export function href(screen: Screen, ...params: string[]): string {
  return "#/" + [screen, ...params.map(encodeURIComponent)].join("/");
}

/** "#/posts?kind=essay&q=x" (empty values left out; no "?" without a value). */
export function hrefWithQuery(screen: Screen, query: Query): string {
  const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== "" && v !== undefined)).toString();
  return href(screen) + (qs ? `?${qs}` : "");
}

export function go(screen: Screen, ...params: string[]): void {
  location.hash = href(screen, ...params);
}

/** Write a list's filters into the hash without a route change. */
export function setQuery(screen: Screen, query: Query): void {
  const next = hrefWithQuery(screen, query);
  if (location.hash !== next) history.replaceState(history.state, "", next);
}
