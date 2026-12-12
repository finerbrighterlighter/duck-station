/**
 * "What goes out" (streamline 2026-12-08, audit C Q2): per change, the outputs a publish makes from it and
 * when each one reaches visitors. Pure; the Publish screen lists them for the ticked changes.
 *
 * The rules follow the publish pipeline (py/htb/publish/run.py): the pages come from the Astro build,
 * the CV PDFs and the Markdown CV from htb.cvpdf (cv_entries, journal, preprint and conference works,
 * people, profile), the vCard from htb.vcard (profile), /data/place.json and /data/github-list.json
 * from the settings, and the working hours copy (work.json) goes to the data server after the upload.
 * The oslo collectors read some of them again: citations and GitHub every 6 hours, the day plan every 10 minutes.
 * Dependencies between changes stay in deps.ts (deps.py): this file only names the outputs.
 */
type R = Record<string, any>;
export type Output = { what: string; when: string };

const AT_PUBLISH = "at publish";
const CV_KINDS = new Set(["journal", "preprint", "conference"]);
const CV_OUT: Output[] = [
  { what: "CV page /cv/", when: AT_PUBLISH },
  { what: "CV PDFs (full and one-page) and the Markdown CV", when: AT_PUBLISH },
];

/** The fields the site will show: the working copy, or the published snapshot for a removal. */
const shown = (r: R): R => (r.unpublish ? (r.published ?? r) : r);

/** Top-level keys of settings or profile `data` that differ between the working copy and the snapshot. */
export function changedKeys(r: R): string[] {
  const a = (r.data ?? {}) as R;
  const b = ((r.published ?? {}).data ?? {}) as R;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).sort();
}

export function outputsOf(coll: string, r: R): Output[] {
  const s = shown(r);
  const out: Output[] = [];
  const add = (what: string, when = AT_PUBLISH) => out.push({ what, when });
  const page = (url: unknown) => { if (url) add(`${r.unpublish ? "Removes" : "Page"} ${url}`); };
  const moved = r.published?.url && s.url && r.published.url !== s.url && !r.unpublish;
  switch (coll) {
    case "posts":
      page(s.url);
      if (moved) add(`Redirect ${r.published.url} → ${s.url}`);
      if (!s.private) add(s.lang && s.lang !== "en" ? `Post lists and feeds of /${s.lang}/ (when the language is on)` : "Post list /posts/, the feeds and the Posts tiles");
      break;
    case "works":
      page(s.url);
      if (moved) add(`Redirect ${r.published.url} → ${s.url}`);
      add("Works list /works/ and the Works and Featured paper tiles");
      if (CV_KINDS.has(String(s.type))) out.push(...CV_OUT);
      if (s.doi) add("Citation counts for this work", "when you publish after the 6-hour collector");
      break;
    case "pages":
      page(s.url);
      if (s.url === "/about/") add("Home page and About data for search engines (JSON-LD)");
      break;
    case "cv_entries":
      out.push(...CV_OUT);
      // the owner's jobs now and schools (2026-12-09): the home and About Person
      if (s.section === "experience" || s.section === "education") add("Home page and About data for search engines (JSON-LD)");
      break;
    case "researchers":
    case "institutions":
      add("Author names and places on work pages and the Collaborators tile");
      out.push(...CV_OUT);
      break;
    case "profile": {
      const keys = changedKeys(r);
      const cv = keys.some((k) => ["identity", "contacts", "picks", "cv"].includes(k)) || !keys.length;
      if (cv) out.push(...CV_OUT);
      if (!keys.length || keys.some((k) => ["identity", "contacts", "picks"].includes(k))) {
        add("vCard /general/hteza.vcf");
        add("About page, Contact tiles and the data for search engines");
      }
      break;
    }
    case "settings": {
      const keys = changedKeys(r);
      if (keys.includes("based_in") || keys.includes("work")) {
        if (keys.includes("based_in")) add("Place file /data/place.json and the clocks, weather and ducks of the home page");
        add("Working hours copy to the data server (work.json)", "within 10 minutes after the upload");
      }
      if (keys.includes("github_repository")) {
        add("GitHub list /data/github-list.json");
        add("GitHub tile", "when you publish after the 6-hour collector");
      }
      if (keys.includes("languages") || keys.includes("burmese_enabled")) add("Language pages (/mm/ and its links)");
      if (keys.includes("exhibition_gate")) add("Home page: the exhibition for first visits");
      if (keys.includes("search_description")) add("Home page: the search description and its data for search engines");
      if (keys.some((k) => ["duck_rules", "watches", "words", "ielts"].includes(k))) add("Home page tiles");
      if (keys.includes("work_filters") || keys.includes("topics")) add("Works list filters /works/");
      if (!out.length) add("Every page that reads the settings");
      break;
    }
    case "tiles":
      add(`Home page (${s.layout_name ? `${s.layout_name} board` : "both boards"}) and the home pages of other languages`);
      break;
    case "files":
      if (s.path) add(`${r.unpublish ? "Removes" : "File"} ${s.path}`);
      break;
    case "redirects":
      add(`Redirect ${s.from ?? "?"} → ${s.to ?? "?"}`);
      break;
    case "blood_centres":
      add("Blood page /blood/");
      break;
    default:
      add("The pages that read it");
  }
  return out;
}

/** The outputs of several changes: each output once (the first change that makes it names it), page outputs first. */
export function goesOut(items: { coll: string; rec: R }[]): Output[] {
  const seen = new Map<string, Output>();
  for (const it of items) for (const o of outputsOf(it.coll, it.rec)) if (!seen.has(o.what)) seen.set(o.what, o);
  return [...seen.values()].sort((a, b) => Number(a.when !== AT_PUBLISH) - Number(b.when !== AT_PUBLISH));
}
