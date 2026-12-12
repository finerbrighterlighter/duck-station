/**
 * work-cite-v2.js: cite panel on a work page (port of hugo_between work-cite.js).
 * Versioned name (crossover plan R6): Hugo served a different work-cite.js at the same address, and
 * browsers keep /js/* for an hour, so the new site never reuses the old name.
 *
 * Root: [data-cite][data-doi]. The Cite button ([data-cite-toggle]) opens the
 * panel; on the first open the script fetches BibTeX from doi.org
 * (Accept: application/x-bibtex, cached in localStorage for 24 h) and shows it
 * as BibTeX, APA, NLM or AMA. Copy uses the visible text; .bib is the raw
 * doi.org string; .ris comes from the parsed fields. Copy shows a short toast.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/* Remove LaTeX brace groups: {COVID-19} -> COVID-19 */
export function clean(s) {
  return (s || "").replace(/\{([^{}]*)\}/g, "$1").replace(/\s+/g, " ").trim();
}

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const tok = (cls, s) => `<span class="${cls}">${s}</span>`;

export function parseBibTeX(src) {
  const m = (src || "").match(/@(\w+)\s*\{([^,]+),/);
  if (!m) return null;
  const type = m[1].toLowerCase();
  const key = m[2].trim();
  const fields = {};
  const body = src.slice(src.indexOf(",") + 1);
  let i = 0;
  while (i < body.length) {
    while (i < body.length && /[\s,]/.test(body[i])) i++;
    if (i >= body.length || body[i] === "}") break;
    const eq = body.indexOf("=", i);
    if (eq === -1) break;
    const name = body.slice(i, eq).trim().toLowerCase();
    i = eq + 1;
    while (i < body.length && /\s/.test(body[i])) i++;
    let value = "";
    if (body[i] === "{") {
      let depth = 0;
      const start = i + 1;
      while (i < body.length) {
        if (body[i] === "{") depth++;
        else if (body[i] === "}") {
          depth--;
          if (depth === 0) {
            value = body.slice(start, i);
            i++;
            break;
          }
        }
        i++;
      }
    } else if (body[i] === '"') {
      const start = ++i;
      while (i < body.length && body[i] !== '"') i++;
      value = body.slice(start, i++);
    } else {
      const start = i;
      while (i < body.length && body[i] !== "," && body[i] !== "}") i++;
      value = body.slice(start, i).trim();
    }
    if (name) fields[name] = value;
  }
  return { type, key, fields };
}

function parseAuthor(raw) {
  const t = clean(raw);
  if (t.includes(",")) {
    const [last, rest = ""] = t.split(",");
    return { last: last.trim(), firsts: rest.trim().split(/\s+/).filter(Boolean) };
  }
  const w = t.split(/\s+/);
  return { last: w.at(-1), firsts: w.slice(0, -1) };
}

const nlmName = ({ last, firsts }) => last + (firsts.length ? " " + firsts.map((f) => f[0].toUpperCase()).join("") : "");
const apaName = ({ last, firsts }) => last + (firsts.length ? ", " + firsts.map((f) => f[0].toUpperCase() + ".").join(" ") : "");
const authorsOf = (f) => (f.author || "").split(/\s+and\s+/i).filter((a) => a.trim()).map(parseAuthor);

function tail(f, sep) {
  const pages = (f.pages || "").replace(/--?/, "-");
  let s = esc(f.year || "");
  if (f.volume) s += ";" + esc(f.volume);
  if (f.number) s += "(" + esc(f.number) + ")";
  if (pages) s += ":" + esc(pages);
  s += ".";
  if (f.doi) s += " doi:" + sep + esc(f.doi);
  return s;
}

function nlm(f) {
  const names = authorsOf(f).map(nlmName).join(", ");
  return `${names ? `${esc(names)}. ` : ""}${esc(clean(f.title))}. <em>${esc(clean(f.journal || f.booktitle))}</em>. ${tail(f, " ")}`;
}

function ama(f) {
  const a = authorsOf(f);
  const names = a.length > 6 ? a.slice(0, 3).map(nlmName).join(", ") + ", et al" : a.map(nlmName).join(", ");
  return `${names ? `${esc(names)}. ` : ""}${esc(clean(f.title))}. <em>${esc(clean(f.journal || f.booktitle))}</em>. ${tail(f, "")}`;
}

function apa(f) {
  const a = authorsOf(f);
  let names;
  if (a.length > 20) names = a.slice(0, 19).map(apaName).join(", ") + ", … " + apaName(a.at(-1));
  else if (a.length > 1) names = a.slice(0, -1).map(apaName).join(", ") + ", & " + apaName(a.at(-1));
  else names = a.map(apaName).join("");
  const pages = (f.pages || "").replace(/--?/, "–");
  let s = names ? `${esc(names)} ` : "";
  s += `(${esc(f.year || "n.d.")}). ${esc(clean(f.title))}. <em>${esc(clean(f.journal || f.booktitle))}`;
  if (f.volume) s += `, ${esc(f.volume)}`;
  s += "</em>";
  if (f.number) s += `(${esc(f.number)})`;
  if (pages) s += `, ${esc(pages)}`;
  s += ".";
  if (f.doi) s += ` https://doi.org/${esc(f.doi)}`;
  return s;
}

const ORDER = ["title", "author", "journal", "booktitle", "year", "month", "volume", "number",
  "pages", "doi", "url", "publisher", "issn"];

/** BibTeX for display: entry type and keys yellow bold (.t, .k), values white (.s). */
export function prettyBibTeX(src) {
  const p = parseBibTeX(src);
  if (!p) return esc(src || "");
  const keys = [...ORDER.filter((k) => p.fields[k] !== undefined),
    ...Object.keys(p.fields).filter((k) => !ORDER.includes(k))];
  const pad = Math.max(...keys.map((k) => k.length));
  const lines = [`${tok("t", "@" + esc(p.type))}{${esc(p.key)},`];
  for (const k of keys) lines.push(`  ${tok("k", esc(k.padEnd(pad)))} = {${tok("s", esc(p.fields[k]))}},`);
  lines.push("}");
  return lines.join("\n");
}

/** format: bibtex | apa | nlm | ama. Returns HTML. */
export function formatCitation(format, fields, raw = "") {
  switch (format) {
    case "apa": return apa(fields);
    case "nlm": return nlm(fields);
    case "ama": return ama(fields);
    default: return prettyBibTeX(raw);
  }
}

export function bibtexToRIS(src) {
  const p = parseBibTeX(src);
  if (!p) return null;
  const f = p.fields;
  const map = {
    article: "JOUR", inproceedings: "CONF", conference: "CONF", book: "BOOK", incollection: "CHAP",
    phdthesis: "THES", mastersthesis: "THES", techreport: "RPRT", misc: "GEN", unpublished: "UNPB",
  };
  const out = [`TY  - ${map[p.type] ?? "GEN"}`];
  if (f.title) out.push(`TI  - ${clean(f.title)}`);
  for (const a of (f.author || "").split(/\s+and\s+/i).filter((x) => x.trim())) out.push(`AU  - ${clean(a)}`);
  if (f.journal) out.push(`JO  - ${clean(f.journal)}`);
  if (f.booktitle) out.push(`T2  - ${clean(f.booktitle)}`);
  if (f.year) out.push(`PY  - ${f.year}`);
  if (f.volume) out.push(`VL  - ${f.volume}`);
  if (f.number) out.push(`IS  - ${f.number}`);
  if (f.pages) {
    const [sp, ep] = f.pages.split(/--?/);
    out.push(`SP  - ${sp.trim()}`);
    if (ep) out.push(`EP  - ${ep.trim()}`);
  }
  if (f.doi) out.push(`DO  - ${f.doi}`);
  if (f.url) out.push(`UR  - ${f.url}`);
  if (f.publisher) out.push(`PB  - ${clean(f.publisher)}`);
  out.push("ER  - ");
  return { ris: out.join("\r\n"), key: p.key };
}

/* ------------------------------------------------------------------ browser */

function cacheGet(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v && Date.now() - v.t < DAY_MS ? v.v : null;
  } catch {
    return null;
  }
}

function cacheSet(key, v) {
  try {
    localStorage.setItem(key, JSON.stringify({ t: Date.now(), v }));
  } catch {
    /* private mode: no cache */
  }
}

function download(text, type, filename) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function init(root) {
  const doi = root.dataset.doi.trim();
  const toggle = document.querySelector(`[data-cite-toggle][aria-controls="${root.id}"]`);
  const out = root.querySelector(".out");
  const status = root.querySelector(".cite-status");
  const toast = root.querySelector(".toast");
  const toastText = root.querySelector(".toast-text");
  const buttons = Array.from(root.querySelectorAll("[data-format]"));
  const actions = ["copy", "bib", "ris"].map((a) => root.querySelector(`[data-action="${a}"]`));
  let format = "bibtex";
  let raw = "";
  let fields = null;
  let loading = false;

  const say = (t) => { if (status) status.textContent = t; };

  function show() {
    for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.format === format));
    if (!raw) return;
    out.classList.toggle("code", format === "bibtex" || !fields);
    out.innerHTML = format === "bibtex" || !fields ? prettyBibTeX(raw) : formatCitation(format, fields, raw);
  }

  async function load() {
    if (raw || loading) return;
    loading = true;
    say("Fetching from doi.org.");
    try {
      raw = cacheGet(`htb-bibtex-${doi}`) || "";
      if (!raw) {
        const res = await fetch(`https://doi.org/${doi}`, { headers: { Accept: "application/x-bibtex" } });
        if (!res.ok) throw new Error(`doi.org ${res.status}`);
        raw = (await res.text()).trim();
        if (!raw) throw new Error("empty");
        cacheSet(`htb-bibtex-${doi}`, raw);
      }
      fields = parseBibTeX(raw)?.fields ?? null;
      for (const a of actions) if (a) a.disabled = false;
      say("");
      show();
    } catch (err) {
      console.debug("work-cite:", err);
      say("doi.org did not send a citation. Try again later.");
    } finally {
      loading = false;
    }
  }

  toggle?.addEventListener("click", () => {
    const open = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(open));
    root.hidden = !open;
    if (open) load();
  });

  for (const b of buttons) b.addEventListener("click", () => { format = b.dataset.format; show(); });

  actions[0]?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(out.textContent);
      if (toast) {
        toastText.textContent = "Copied.";
        toast.hidden = false;
      }
    } catch (err) {
      console.debug("work-cite: copy failed", err);
      say("Copy did not work. Select the text and copy it.");
    }
  });
  actions[1]?.addEventListener("click", () => {
    if (!raw) return;
    download(raw, "application/x-bibtex", `${parseBibTeX(raw)?.key || doi.replace(/[^\w.-]+/g, "_")}.bib`);
  });
  actions[2]?.addEventListener("click", () => {
    const r = raw && bibtexToRIS(raw);
    if (r) download(r.ris, "application/x-research-info-systems", `${r.key}.ris`);
  });
}

if (typeof document !== "undefined") {
  for (const root of document.querySelectorAll("[data-cite][data-doi]")) if (root.dataset.doi) init(root);
}
