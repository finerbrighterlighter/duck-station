/**
 * Link targets (decisions.md "Link targets", owner 2026-12-06): a link to our own pages opens in
 * the same tab; a link to anything else (our subdomains, other sites) opens in a new tab, with
 * rel="noopener" and the hidden words " (opens in a new tab)". One rule for the build
 * (src/integrations/link-targets.ts, every built page) and the browser (linkTab, for the links
 * the scripts make or re-point: tiles-covers.js, tiles-runtime.js, tiles-feeds.js).
 */

/** Hosts of our own pages: same tab. Every other host, our subdomains too: new tab. */
export const SAME_HOSTS = ["htunteza.com", "www.htunteza.com", "beta.htunteza.com"];
/** Own paths that still open in a new tab (owner: the duck screensaver showcase; /cited-by redirects to OpenAlex). */
export const NEW_TAB_PATHS = ["/animation", "/animation/", "/animation.html", "/cited-by"];

/** Does `href` open in a new tab? Relative links count from `base` (our site). */
export function opensNewTab(href, base = "https://htunteza.com/") {
  if (!href || href[0] == "#") return false;
  let u;
  try { u = new URL(href, base); } catch { return false; }
  if (!/^https?:$/.test(u.protocol)) return false; // mailto:, tel:, blob: ...
  return !SAME_HOSTS.includes(u.hostname) || NEW_TAB_PATHS.includes(u.pathname);
}

// the page's text for catalog key js.<k> (<html data-i18n>; English pages: none, `s` stays)
const tr = (k, s) => {
  try { return JSON.parse(document.documentElement.dataset.i18n || "{}")[k] || s; } catch { return s; }
};

/** Apply the rule to the link `a` (after its href and contents are set); again after a new href. */
export function linkTab(a) {
  const t = tr("new_tab", " (opens in a new tab)"), label = a.getAttribute("aria-label");
  if (a.hasAttribute("target") && a.target != "_blank") return a; // an explicit choice (as the build)
  const sr = [...a.children].find((c) => c.className == "sr-only" && c.textContent == t);
  if (opensNewTab(a.getAttribute("href"))) {
    a.target = "_blank";
    if (!a.relList.contains("noopener")) a.relList.add("noopener");
    if (label != null) label.endsWith(t) || a.setAttribute("aria-label", label + t);
    else if (!sr) a.append(Object.assign(document.createElement("span"), { className: "sr-only", textContent: t }));
  } else if (a.target == "_blank") {
    a.removeAttribute("target");
    sr?.remove();
    if (label?.endsWith(t)) a.setAttribute("aria-label", label.slice(0, -t.length));
  }
  return a;
}
