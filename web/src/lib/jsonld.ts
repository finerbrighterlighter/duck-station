/**
 * JSON-LD structured data (crossover plan C5). Pure builders; components/JsonLd.astro writes
 * the result into the page head as one <script type="application/ld+json"> data block.
 *
 *   /               WebSite, publisher = the owner (Person: the search description, job, employer, schools)
 *   About, /mm/     Person (the owner, from the profile identity and About picks, lib/contacts.ts; About in full)
 *   post pages      BlogPosting + BreadcrumbList (private posts: none, they are noindex)
 *   work pages      ScholarlyArticle + BreadcrumbList
 *
 * Choices kept from hugo_between (layouts/partials/*-seo.html): Person sameAs = ORCID and
 * Google Scholar; ScholarlyArticle with isPartOf Periodical, sameAs doi.org, author ORCIDs,
 * keywords from the tags and the PDF as `encoding`. New here: one `@id` for the owner, so posts
 * and works name the same Person; identifiers as PropertyValue; inLanguage; breadcrumbs from
 * the page's own language links. No email or phone (the About picks have both; they stay off).
 *
 * Every URL is absolute on https://htunteza.com. Escaping: ldJson() replaces "<" with the escape \u003c,
 * so no string can close the <script> element ("</script>", "<!--").
 */
import type { Post, Researcher, Site, Work } from "./pb";
import { authorNames, doiOf, pdfHref, plainSummary, pmidOf } from "./works";
import { doiUrl, pubmedUrl } from "./identifiers";
import { coverHref, postIsBurmese } from "./posts";
import { t } from "../i18n/catalog";
import { defaultLanguage, language, type Language } from "../i18n/languages";
import { homeOf, localUrl } from "../i18n/versions";
import { BASE as HOUSE_STYLE, SEARCH_LOGO } from "./house-style";
import { identityOf, linkHref, surface } from "./contacts";
import { buildClock, shownProfile } from "./dated-profile";
import { cvWhen } from "./cvdates";
import { searchDescription } from "./search-description";
import OWNER from "./owner.json";

export const SITE_URL = "https://htunteza.com/";
export const PERSON_ID = `${SITE_URL}#person`;
export const WEBSITE_ID = `${SITE_URL}#website`;

type Ld = Record<string, unknown>;

/** An https link as it is, else "" (profile and researcher links are typed by hand). */
const https = (u: unknown): string => (typeof u === "string" && /^https:\/\/\S+$/.test(u.trim()) ? u.trim() : "");

/** Absolute URL on the site; an absolute input stays as it is. */
export const abs = (href: string): string => new URL(href, SITE_URL).href;

/** The serialised block: compact JSON, "<" escaped (a JSON string may hold \u003c; JSON.parse reads it back). */
export function ldJson(data: Ld | Ld[]): string {
  if (Array.isArray(data) && data.length === 1) data = data[0];
  const body = Array.isArray(data) ? { "@context": "https://schema.org", "@graph": data } : { "@context": "https://schema.org", ...data };
  return JSON.stringify(body).replace(/</g, "\\u003c");
}

/** Drop keys whose value is empty ("", null, undefined, []), so a missing field writes nothing. */
function clean<T extends Ld>(o: T): T {
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (v === "" || v === null || v === undefined || (Array.isArray(v) && v.length === 0)) delete o[k];
  }
  return o;
}

type ProfileSite = Pick<Site, "profile"> & Partial<Pick<Site, "settings">>;
// the profile on the build date (dated roles, lib/dated-profile.ts)
const ownerName = (site: ProfileSite): string => identityOf(shownProfile(site)).name || OWNER.name;
const orcidUrl = (orcid: string): string => (orcid ? `https://orcid.org/${orcid.trim()}` : "");

/** The owner's profile links: the links the About page picks (ORCID, Google Scholar), in pick order. */
export function sameAs(site: ProfileSite): string[] {
  return surface(shownProfile(site), "about").links.map(linkHref).filter(Boolean);
}

/** The short reference to the owner other blocks use (author of posts and works). */
export function personRef(site: ProfileSite): Ld {
  return { "@type": "Person", "@id": PERSON_ID, name: ownerName(site), url: SITE_URL };
}

/**
 * The owner's logo (owner, 2026-12-07): the logo duck PNG from house_style. schema.org has no
 * `logo` on Person, so it goes on the owner's Brand (Person `brand`, Brand `logo`).
 */
export function brandLd(site: ProfileSite): Ld {
  return { "@type": "Brand", name: ownerName(site), logo: abs(HOUSE_STYLE + SEARCH_LOGO) };
}

/** The last year of a CV time ("2019 - 2021" -> 2021, "2018" -> 2018); none for an open or expected end ("From 2027", "2021 - now"). */
export function endYear(t: unknown): number | null {
  const { main, note } = cvWhen(t);
  if (note || /now$/.test(main) || /^from\b/i.test(main)) return null;
  const years = main.match(/\d{4}/g);
  return years ? Number(years[years.length - 1]) : null;
}

const words = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * The organisation a CV text names: the institutions record whose name starts the text ("Mahidol
 * University, Thailand" -> "Mahidol University" and its web address), else the text itself, with no address.
 */
function orgOf(text: string, site: Partial<Pick<Site, "institutions">>): { name: string; url: string } {
  const insts = (site.institutions ?? []).filter((i) => words(i.name)).sort((a, b) => words(b.name).length - words(a.name).length);
  const inst = insts.find((i) => `${words(text)} `.startsWith(`${words(i.name)} `));
  return { name: inst?.name ?? text, url: https(inst?.url) };
}

/**
 * alumniOf (2026-12-08, no more profile.homepage): the CV's education rows whose time has ended, one
 * school each. A row whose university text starts with an institutions record's name ("Mahidol
 * University, Thailand") takes that record's name and web address (`url`, 2026-12-09); another row
 * names its own text.
 */
export function alumniOf(site: Partial<Pick<Site, "cv" | "institutions">>, now: Date = buildClock()): Ld[] {
  const seen = new Set<string>();
  const out: Ld[] = [];
  for (const e of site.cv ?? []) {
    if (e.section !== "education") continue;
    const f = (e.fields ?? {}) as Record<string, any>;
    const end = endYear(f.time);
    const text = String(f.university ?? "").trim();
    if (end === null || end > now.getUTCFullYear() || !text) continue;
    const org = orgOf(text, site);
    if (seen.has(org.name)) continue;
    seen.add(org.name);
    out.push(clean({ "@type": "CollegeOrUniversity", ...org }));
  }
  return out;
}

/** The first year of a CV time ("2021 - Present" -> 2021, "From 2027" -> 2027); none without a year. */
export function startYear(t: unknown): number | null {
  const y = String(t ?? "").match(/\d{4}/);
  return y ? Number(y[0]) : null;
}

/**
 * The jobs the owner has now (2026-12-09): the CV's Experience rows, in CV order, that have started and
 * not ended. A row has not started when its first year is after this year, or when it is the CV's "next"
 * row (`next`) and today is before its `until` day (the /cv/ live dot rule, pages/cv.astro). A row has
 * ended when its time closes with a year that is this year or earlier (the alumniOf rule); an open end
 * ("2021 - Present", "2027 -", "From 2027") has not ended. So the PhD that starts in 2027 is no job yet.
 */
export function jobsNow(site: Partial<Pick<Site, "cv">>, now: Date = buildClock()): { role: string; org: string }[] {
  const year = now.getUTCFullYear();
  const out: { role: string; org: string }[] = [];
  for (const e of site.cv ?? []) {
    if (e.section !== "experience") continue;
    const f = (e.fields ?? {}) as Record<string, any>;
    const start = startYear(f.time);
    if (start === null || start > year) continue;
    if (f.next && f.until && now < new Date(`${f.until}T23:59:59Z`)) continue;
    const raw = String(f.time ?? "").trim();
    const main = cvWhen(raw).main;
    const open = /[-\u2013\u2014]$/.test(raw) || /now$/.test(main) || /^from\b/i.test(main);
    const years = main.match(/\d{4}/g) ?? [];
    if (!open && Number(years[years.length - 1]) <= year) continue;
    const role = String(f.role ?? "").trim();
    const org = String(f.institution ?? "").trim();
    if (role || org) out.push({ role, org });
  }
  return out;
}

/**
 * worksFor: the organisation of each job now (jobsNow), named as alumniOf names a school; one each.
 * When no CV row matches now (e.g. a closed end-year range during a move month) and the shown
 * profile has an affiliation, fall back to it (matching jobTitle, dated roles).
 */
export function worksFor(
  site: Partial<Pick<Site, "cv" | "institutions" | "profile" | "settings">>,
  now: Date = buildClock(),
): Ld[] {
  const seen = new Set<string>();
  const jobs = jobsNow(site, now).filter((j) => j.org);
  const orgs = jobs.length ? jobs.map((j) => j.org) : [identityOf(shownProfile(site, now)).affiliation].filter(Boolean);
  return orgs.flatMap((name) => {
    const org = orgOf(name, site);
    if (seen.has(org.name)) return [];
    seen.add(org.name);
    return [clean({ "@type": "Organization", ...org })];
  });
}

/** jobTitle: the role of each job now (one role: a text), else the profile's job title. */
export function jobTitle(site: ProfileSite & Partial<Pick<Site, "cv">>, now: Date = buildClock()): string | string[] {
  const roles = [...new Set(jobsNow(site, now).map((j) => j.role).filter(Boolean))];
  return roles.length > 1 ? roles : roles[0] ?? identityOf(shownProfile(site, now)).job_title ?? "";
}

/**
 * The owner. "min" (other-language homes before 2026-12-09; tests): name, url, sameAs. "home" (both
 * homes, 2026-12-09) adds the search description (default home only: `description`), jobTitle, worksFor
 * (the jobs now) and alumniOf (the CV's ended education rows). "full" (About) has the home facts
 * without the description, the affiliation (faculty in university) and the avatar.
 */
export function personLd(site: ProfileSite & Partial<Pick<Site, "cv" | "institutions">>, level: "min" | "home" | "full" = "full",
  description = ""): Ld {
  const s = identityOf(shownProfile(site));
  const p: Ld = { ...personRef(site), sameAs: sameAs(site) };
  if (level === "min") return clean(p);
  if (level === "home") p.description = description;
  p.jobTitle = jobTitle(site);
  p.worksFor = worksFor(site);
  p.alumniOf = alumniOf(site);
  if (level === "full") {
    p.brand = brandLd(site); // the logo: About only (the home block stays small; the same @id joins them)
    const uni = s.affiliation ? { "@type": "CollegeOrUniversity", name: s.affiliation } : null;
    p.affiliation = s.faculty && uni ? { "@type": "Organization", name: s.faculty, parentOrganization: uni } : uni;
    p.image = s.photo ? abs(s.photo) : "";
  }
  return clean(p);
}

/**
 * The site itself (home only), with the owner nested as publisher: WebSite + the home Person
 * (2026-12-09: the search description, job, employer and schools; About carries the full Person).
 */
export function websiteLd(site: Pick<Site, "profile" | "settings"> & Partial<Pick<Site, "cv" | "institutions">>): Ld {
  return { "@type": "WebSite", "@id": WEBSITE_ID, name: ownerName(site), url: SITE_URL,
    publisher: personLd(site, "home", searchDescription(site.settings)) };
}

/** Home > section > page, each link in the page's language when that language has the page. */
export function breadcrumbLd(items: { name: string; href: string }[]): Ld {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x.name, item: abs(x.href) })),
  };
}

const day = (iso: string | null | undefined): string => (iso ?? "").slice(0, 10);

/**
 * A post. datePublished: the post's date. dateModified: the day of the last publish
 * (`published_at`), never earlier than datePublished. Archive posts write neither: their date
 * and published_at are both the import run. inLanguage: the content's language (Burmese content "my").
 */
export function blogPostingLd(post: Post, site: Site): Ld[] {
  const lang = language(site.settings, post.lang) ?? defaultLanguage(site.settings);
  const archive = Boolean((post as any).archive);
  const published = archive ? "" : day(post.date);
  const last = day(post.published_at);
  // archive posts: published_at is the import run too, so they write no date at all
  const modified = archive ? "" : last > published ? last : published;
  const cover = coverHref(post);
  const posts = localUrl(site, lang, "/posts/");
  return [
    clean({
      "@type": "BlogPosting",
      headline: post.title,
      url: abs(post.url),
      mainEntityOfPage: abs(post.url),
      datePublished: published,
      dateModified: modified,
      author: personRef(site),
      image: cover ? abs(cover) : "",
      inLanguage: postIsBurmese(post) ? "my" : lang.hreflang,
      description: (post.summary ?? "").replace(/\s+/g, " ").trim().slice(0, 300),
    }),
    breadcrumbLd([
      { name: t(lang, "site.name"), href: homeOf(site, lang) },
      { name: t(lang, "posts.title"), href: posts.href },
      { name: post.title, href: post.url },
    ]),
  ];
}

const PERIODICAL = new Set<Work["type"]>(["journal", "review"]);

function authorLd(a: { name: string; person: string }, byKey: Map<string, Researcher>, site: Site): Ld {
  const r = byKey.get(a.person);
  if (r?.self) return personRef(site);
  return clean({ "@type": "Person", name: a.name, sameAs: orcidUrl(r?.orcid ?? "") || https(r?.url) });
}

/** A work (paper, poster, thesis, report): ScholarlyArticle, as hugo_between wrote it, plus identifiers. */
export function scholarlyArticleLd(work: Work, site: Site): Ld[] {
  const byKey = new Map(site.researchers.map((r) => [r.key, r]));
  const doi = doiOf(work);
  const pmid = pmidOf(work);
  const pdf = pdfHref(work);
  const venue = (work.venue ?? "").trim();
  const keywords = [...(work.conditions ?? []), ...(work.datasource ?? []), ...(work.methods ?? [])];
  const identifier = [
    doi && { "@type": "PropertyValue", propertyID: "DOI", value: doi },
    pmid && { "@type": "PropertyValue", propertyID: "PMID", value: pmid },
  ].filter(Boolean);
  return [
    clean({
      "@type": "ScholarlyArticle",
      name: work.title,
      headline: (work.short_title || work.title).slice(0, 110),
      url: abs(work.url),
      author: authorNames(work, site.researchers).map((a) => authorLd(a, byKey, site)),
      datePublished: day(work.date),
      isPartOf: venue ? { "@type": PERIODICAL.has(work.type) ? "Periodical" : "CreativeWork", name: venue } : null,
      identifier,
      sameAs: [doi ? doiUrl(doi) : "", pmid ? pubmedUrl(pmid) : ""].filter(Boolean),
      inLanguage: "en",
      description: plainSummary(work.abstract, 300),
      keywords,
      encoding: pdf ? { "@type": "MediaObject", contentUrl: abs(pdf), encodingFormat: "application/pdf" } : null,
    }),
    breadcrumbLd([
      { name: t("en", "site.name"), href: "/" },
      { name: t("en", "works.title"), href: "/works/" },
      { name: work.short_title || work.title, href: work.url },
    ]),
  ];
}

/**
 * Home: the site and its owner on the default home; another language's home the owner alone, with the
 * same facts but no description (the search description is in the default language).
 */
export function homeLd(site: Site, lang: Language): Ld {
  return lang.default ? websiteLd(site) : personLd(site, "home");
}
