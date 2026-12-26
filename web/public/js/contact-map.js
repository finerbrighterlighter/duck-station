// The Contact tile's map chooser (lib/contact-tile.ts), loaded on the first press of an address (contact-tile.js):
// a native popover under the address. Apple Maps first on Apple devices (iOS, iPadOS, macOS), Google Maps first
// elsewhere, "this device" on the first; then OpenStreetMap and Copy address (Clipboard API, else a textarea).
import { linkTab } from "./link-target.js";

const I = JSON.parse(globalThis.document?.documentElement.dataset.i18n || "{}");
const tr = (k, s) => I[k] ?? s;
const isApple = () => /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) || navigator.userAgentData?.platform == "macOS";

/** The search links of an address text (lib/contact-tile.ts mapLinks makes the same). */
export function links(text) {
  const q = encodeURIComponent(text.trim());
  return { google: `https://www.google.com/maps/search/?api=1&query=${q}`, apple: `https://maps.apple.com/?q=${q}`, osm: `https://www.openstreetmap.org/search?query=${q}` };
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const t = Object.assign(document.createElement("textarea"), { value: text, readOnly: true });
  t.style.cssText = "position:fixed;opacity:0";
  document.body.append(t);
  t.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch {}
  t.remove();
  return ok;
}

const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

let n = 0;

/** The address link `a` as a real button (once; the same button again after): its href's search is the address. */
export function button(a) {
  if (a.localName == "button") return a;
  if (a.ctButton) return a.ctButton;
  const b = el("button", { type: "button", className: "ct-v" });
  b.dataset.h = a.dataset.h;
  b.dataset.q = new URL(a.href).searchParams.get("query");
  const tab = tr("new_tab", " (opens in a new tab)");
  b.append(...[...a.childNodes].filter((c) => !(c.className == "sr-only" && c.textContent == tab)));
  // the first press opens the chooser (default action off: the new popovertarget must not toggle it shut again)
  b.onclick = (e) => { if (!b.popoverTargetElement) { e.preventDefault(); open(b); } };
  const focus = document.activeElement == a;
  a.replaceWith(b);
  a.ctButton = b;
  if (focus) b.focus();
  return b;
}

/** The chooser of address button `b` (made once, right after it, anchored to it), shown. */
export function open(b, apple = isApple()) {
  if (b.popoverTargetElement) return b.popoverTargetElement;
  const name = `--ct${++n}`, id = `ct-map${n}`, q = b.dataset.q, l = links(q);
  b.style.setProperty("anchor-name", name);
  const p = el("div", { className: "ct-pop", id });
  p.popover = "auto";
  p.style.setProperty("position-anchor", name);
  p.setAttribute("role", "group");
  p.setAttribute("aria-labelledby", id + "-h");
  const maps = [["google", "Google Maps"], ["apple", "Apple Maps"], ["osm", "OpenStreetMap"]];
  if (apple) maps.unshift(maps.splice(1, 1)[0]);
  const done = el("span", { className: "ct-done" });
  done.setAttribute("role", "status");
  const c = el("button", { type: "button", className: "ct-copy" }, tr("ct_copy", "Copy address"), el("small", {}, q.length > 26 ? q.slice(0, 24).trim() + "…" : q));
  c.onclick = async () => { done.textContent = (await copy(q)) ? tr("ct_copied", "Copied.") : tr("ct_copy_failed", "Could not copy. Select the address and copy it."); };
  p.append(el("p", { className: "ct-ph", id: id + "-h" }, b.dataset.h),
    ...maps.map(([k, label], i) => {
      const a = el("a", { href: l[k], className: i ? "" : "ct-dev" }, label, el("small", {}, i ? "" : tr("ct_device", "this device")));
      a.dataset.map = k;
      return linkTab(a);
    }), c, done);
  b.after(p);
  b.setAttribute("popovertarget", id);
  // a popover shown by script has no invoker, so give the focus back to the address when it closes from inside
  p.addEventListener("toggle", (e) => { if (e.newState == "closed" && (p.contains(document.activeElement) || document.activeElement == document.body)) b.focus(); });
  p.showPopover();
  return p;
}
