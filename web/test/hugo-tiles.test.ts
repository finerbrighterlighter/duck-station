/**
 * The five tiles ported from hugo_between (plan docs/plans/done/2026-12-05-hugo-tiles.md H13-H20):
 * models and markup of lib/hugo-tiles.ts, which the site and the admin board share.
 */
import { describe, expect, it } from "vitest";
import { parse } from "node-html-parser";
import registry from "../src/components/tiles/registry.json";
import {
  andList, authorshipHtml, authorshipModel, citeYearsHtml, citeYearsModel, collabHtml, collabModel, countryOf, esc,
  ghCard, githubHtml, githubList, githubModel, groupRepos, ieltsHtml, ieltsModel, median, orgOf, shortDate,
} from "../src/lib/hugo-tiles";
import { readGithub, readOpenalex } from "../src/lib/build-feeds";
import works from "./fixtures/works.json";
import researchers from "./fixtures/researchers.json";
import settings from "./fixtures/settings.json";

const W = (works as any[]).map((r) => r.published).filter(Boolean);
const R = (researchers as any[]).map((r) => r.published).filter(Boolean);
const S = (settings as any[])[0].published.data;
const a = (person: string, extra: object = {}) => ({ person, affiliations: [], ...extra });
const me = (extra: object = {}) => a("me", { highlight: true, ...extra });
const html = (s: string) => parse(`<div>${s}</div>`);

describe("registry", () => {
  it("five new types, sizes as the plan, Work group, a default label, the duck options", () => {
    const reg = registry as Record<string, any>;
    expect(reg.Authorship.sizes).toEqual(["wide", "large"]);
    expect(reg.CiteYears.sizes).toEqual(["wide", "large"]);
    expect(reg.Ielts.sizes).toEqual(["wide", "large"]);
    expect(reg.GitHub.sizes).toEqual(["small", "wide", "tall", "large"]);
    expect(reg.Collab.sizes).toEqual(["small", "wide"]);
    for (const k of ["Authorship", "CiteYears", "Ielts", "GitHub", "Collab"]) {
      expect(reg[k].category, k).toBe("professional");
      expect(reg[k].live, k).toBe(false);
      expect(reg[k].defaultLabel, k).toBeTruthy();
    }
  });
});

describe("helpers", () => {
  it("esc, shortDate, andList, median", () => {
    expect(esc(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
    expect(shortDate("2026-12-03T10:00:00Z")).toBe("3 Dec 2026");
    expect(shortDate("nope")).toBe("");
    expect(andList(["A"])).toBe("A");
    expect(andList(["A", "B", "C"])).toBe("A, B and C");
    expect(median([1, 2, 3])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });
});

describe("Authorship", () => {
  it("first, middle, last; a sole author is first only; works without the owner do not count", () => {
    const m = authorshipModel([
      { authors: [me(), a("x")] }, { authors: [me()] }, { authors: [a("x"), me(), a("y")] },
      { authors: [a("x"), me()] }, { authors: [a("x"), a("y")] }, { authors: [] },
    ]);
    expect(m).toEqual({ works: 4, first: 2, middle: 1, last: 1, corr: 0, showCorr: false });
  });

  it("corresponding counts apart and shows only when some work has the flag", () => {
    const m = authorshipModel([{ authors: [a("x"), me({ corresponding: true })] }, { authors: [me()] }]);
    expect([m.corr, m.showCorr, m.last]).toEqual([1, true, 1]);
    const h = html(authorshipHtml(m, { label: "Authorship", href: "/works/", size: "large" }));
    expect(h.querySelectorAll(".au-r").length).toBe(4);
    expect(h.querySelector(".au")!.getAttribute("aria-hidden")).toBe("true");
    expect(h.querySelector("a.stretch")!.text).toBe("Authorship. Author position across 2 works: first 1, middle 0, last 1, corresponding 1");
    expect(h.querySelector(".au-r small")!.text).toBe(" 50%");
    expect(html(authorshipHtml(authorshipModel([{ authors: [me()] }]), { label: "A", size: "wide" })).querySelectorAll(".au-r").length).toBe(3);
  });

  it("fixtures: every work counts, no corresponding bar yet; no works: a plain line", () => {
    const m = authorshipModel(W);
    expect(m.works).toBeGreaterThan(5);
    expect(m.first + m.middle + m.last).toBe(m.works);
    expect(m.showCorr).toBe(false);
    expect(authorshipHtml(authorshipModel([]), { label: "Authorship", size: "wide" })).toContain("No works yet.");
  });
});

describe("Citations by year", () => {
  const feed = { years_all: [{ year: 2020, count: 1 }, { year: 2021, count: 0 }, { year: 2025, count: 17 }, { year: 2026, count: 31 }, { year: 2027, count: 2 }] };
  it("newest years, a year ahead joins this year, the peak and the total", () => {
    const m = citeYearsModel(feed, 3, 2026);
    expect(m.years).toEqual([{ year: 2021, count: 0, now: false }, { year: 2025, count: 17, now: false }, { year: 2026, count: 33, now: true }]);
    expect([m.total, m.peak]).toEqual([50, 33]);
    expect(citeYearsModel(feed, "all", 2026).years.length).toBe(4);
    expect(citeYearsModel(null, 8, 2026).years).toEqual([]);
  });

  it("markup: lollipops by height, this year marked, a table for screen readers outside the drawing", () => {
    const h = html(citeYearsHtml(citeYearsModel(feed, 8, 2026), { label: "Citations by year", href: "https://openalex.org/authors/A1", external: true, dest: "OpenAlex profile" }));
    const cols = h.querySelectorAll(".cy li");
    expect(cols.length).toBe(4);
    expect(cols[3].getAttribute("style")).toBe("--h:100");
    expect(cols[3].classList.contains("now")).toBe(true);
    expect(cols[1].classList.contains("zero")).toBe(true);
    expect(h.querySelector(".cy")!.getAttribute("aria-hidden")).toBe("true");
    expect(h.querySelector("table.sr-only")!.closest(".cy")).toBeNull();
    expect(h.querySelectorAll("table tr").length).toBe(5);
    expect(h.querySelector("a.stretch")!.getAttribute("rel")).toBe("noopener");
    expect(citeYearsHtml(citeYearsModel(null, 8, 2026), { label: "C" })).toContain("No count yet.");
  });

  it("the fixture openalex.json: the same bins as Glance's years", () => {
    const f = readOpenalex()!;
    const m = citeYearsModel(f, "all", 2026);
    expect(m.total).toBe(f.years_all!.reduce((s, y) => s + y.count, 0));
  });
});

describe("IELTS", () => {
  const sittings = S.ielts.sittings;
  it("Tukey hinges and whiskers as hugo_between; a retake counts for its skill and Overall only", () => {
    const rows = ieltsModel(sittings);
    expect(rows.map((r) => r.skill)).toEqual(["listening", "reading", "writing", "speaking", "overall"]);
    const w = rows.find((r) => r.skill === "writing")!;
    expect(w.points.map((p) => p.v)).toEqual([6.5, 6, 6.5, 6, 7.5]);
    expect([w.q1, w.med, w.q3]).toEqual([6, 6.5, 7]);
    const s = rows.find((r) => r.skill === "speaking")!;
    expect(s.points.length).toBe(4); // the writing retake carries speaking over: no point
    expect(rows.find((r) => r.skill === "overall")!.points.length).toBe(5);
    const l = rows.find((r) => r.skill === "listening")!;
    expect([l.q1, l.med, l.q3, l.lo, l.hi]).toEqual([8.5, 8.5, 8.5, 8.5, 8.5]);
    expect(l.points.map((p) => p.stack)).toEqual([0, 1, 2, 3]);
    expect(rows[4].points.at(-1)!.last).toBe(true);
  });

  it("a missing band is no point (never 0); a skill with no points has no row", () => {
    const rows = ieltsModel([{ date: "2020-01-01", listening: 7, reading: "", writing: 6, speaking: 6, overall: 6.5 }, { date: "2021-01-01", listening: 8, reading: 8, writing: 6, speaking: 6, overall: 7 } as any]);
    expect(rows.find((r) => r.skill === "reading")!.points.map((p) => p.v)).toEqual([8]);
    expect(ieltsModel([{ date: "2020-01-01", listening: 7 } as any]).map((r) => r.skill)).toEqual(["listening"]);
  });

  it("an outlier stays outside the whiskers; one sitting collapses the box", () => {
    const one = ieltsModel([{ date: "2020-01-01", listening: 7, reading: 7, writing: 7, speaking: 7, overall: 7 }]);
    expect([one[0].q1, one[0].med, one[0].q3, one[0].lo, one[0].hi]).toEqual([7, 7, 7, 7, 7]);
    const many = ieltsModel([8, 8, 8, 8, 8, 3].map((v, i) => ({ date: `202${i}-01-01`, listening: v, reading: v, writing: v, speaking: v, overall: v })));
    expect([many[0].lo, many[0].hi]).toEqual([8, 8]);
  });

  it("markup: one drawing, positions on the 0-9 scale, latest solid, retake ring, a table outside", () => {
    const h = html(ieltsHtml(ieltsModel(sittings), { label: "IELTS" }));
    expect(h.querySelectorAll(".ie-r").length).toBe(6); // five skills and the axis
    expect(h.querySelector(".ie")!.getAttribute("aria-hidden")).toBe("true");
    expect(h.querySelectorAll(".ie b.ls").length).toBe(3); // listening, reading, speaking (the last writing and overall points are the retake)
    expect(h.querySelectorAll(".ie b.rt").length).toBe(2); // the retake in writing and overall
    expect(h.querySelector(".ie b")!.getAttribute("style")).toMatch(/^left:94\.4%;--o:/);
    expect(h.querySelectorAll("table th[scope=row]").length).toBe(5);
    expect(ieltsHtml(ieltsModel([]), { label: "IELTS" })).toContain("No sittings yet.");
  });
});

describe("GitHub", () => {
  const feed = readGithub()!;
  const groups = S.github_repository.groups;
  it("groupRepos: owner/name in Settings order with labels", () => {
    expect(groupRepos(groups).map((r) => [r.key, r.label])).toEqual([
      ["CEB-Data-Science-Clinical-Informatics/Hypertension-Cohort", "Hypertension"], ["CEB-Data-Science-Clinical-Informatics/Dementia-Cohort", "Dementia"],
      ["finerbrighterlighter/myanmar_covid19", "MM-COVID19"], ["finerbrighterlighter/personal_web_hugo", "Hugo-TUI"],
      ["finerbrighterlighter/hugo_between", "Hugo-Between"], ["rrwabina/uncertainty-imputation", "Uncertainty Imputation"],
    ]);
  });

  it("githubList: every Settings repo as owner/name, in order, without duplicates or bad names", () => {
    expect(githubList(groups).repos).toEqual(groupRepos(groups).map((r) => r.key));
    expect(githubList([{ owner: "a", repos: [{ name: "x" }, { name: "X" }, { name: "bad name" }] }, { owner: "", repos: [{ name: "y" }] }])).toEqual({ repos: ["a/x"] });
    expect(githubList(null)).toEqual({ repos: [] });
  });

  it("featured: the chosen repo, else the first Settings repo; an unknown repo has its link only", () => {
    const f = githubModel(feed, groups, { show: "featured", repo: "finerbrighterlighter/hugo_between", count: 1 });
    expect(f.cards[0].name).toBe("hugo_between");
    expect(f.cards[0].meta).toMatch(/stars? · pushed \d+ \w{3} 20\d\d$/);
    expect(githubModel(feed, groups, { show: "featured", count: 1 }).cards[0].name).toBe("Hypertension");
    const u = ghCard(feed, "nobody/nothing");
    expect(u).toEqual({ key: "nobody/nothing", name: "nothing", url: "https://github.com/nobody/nothing", description: "", meta: "", known: false });
    expect(githubModel(feed, [{ owner: "nobody", repos: [{ name: "nothing" }] }], { show: "list", count: 3 }).unknown).toEqual(["nobody/nothing"]);
  });

  it("list, latest and activity", () => {
    expect(githubModel(feed, groups, { show: "list", count: 4 }).cards.map((c) => c.name)).toEqual(["Hypertension", "Dementia", "MM-COVID19", "Hugo-TUI"]);
    const l = githubModel(feed, groups, { show: "latest", latestBy: "created", count: 1 });
    expect(l.cards[0].key).toBe(feed.latest.created);
    expect(l.cards[0].meta).toMatch(/new \d+ \w{3} 20\d\d$/);
    const act = githubModel(feed, groups, { show: "activity", count: 1 });
    expect(act.weeks.length).toBe(12);
    const h = html(githubHtml(act, { label: "GitHub", size: "wide" }));
    expect(h.querySelectorAll(".gh-w li").length).toBe(12);
    expect(h.querySelector("a.stretch")!.getAttribute("href")).toBe("https://github.com/finerbrighterlighter");
    expect(h.querySelector(".gh-m")!.text).toBe(`${act.total} pushes in 12 weeks`);
  });

  it("markup: the card escapes outside text; small leaves the description out; no feed: a plain line", () => {
    const m = githubModel({ ...feed, repos: { "a/b": { ...Object.values(feed.repos)[0], name: "<b>", description: "x<y" } } } as any, [], { show: "featured", repo: "a/b", count: 1 });
    expect(githubHtml(m, { label: "GitHub", size: "wide" })).toContain("x&lt;y");
    expect(githubHtml(m, { label: "GitHub", size: "small" })).not.toContain("gh-d");
    expect(githubHtml(githubModel(null, [], { show: "latest", count: 1 }), { label: "GitHub", size: "wide" })).toContain("Nothing yet.");
    const list = html(githubHtml(githubModel(feed, groups, { show: "list", count: 2 }), { label: "GitHub", size: "wide" }));
    expect(list.querySelectorAll("ul.entries li a[rel=noopener]").length).toBe(2);
  });
});

describe("Collaborators", () => {
  it("countryOf and orgOf as hugo_between", () => {
    expect(countryOf("Queen's University Belfast, Belfast, UK")).toBe("the United Kingdom");
    expect(countryOf("Faculty of Medicine, Mahidol University, Bangkok, Thailand")).toBe("Thailand");
    expect(orgOf("Department of X, Faculty of Medicine Ramathibodi Hospital, Mahidol University, Bangkok, Thailand")).toBe("Faculty of Medicine Ramathibodi Hospital");
    expect(orgOf("Ministry of Health, Myanmar")).toBe("");
  });

  it("counts each co-author once, never the owner; countries ranked by people", () => {
    const people = [
      { key: "me", self: true, affiliations: [{ key: "m", text: "Mahidol University, Bangkok, Thailand" }] },
      { key: "x", affiliations: [{ key: "a", text: "Mahidol University, Bangkok, Thailand" }, { key: "b", text: "Queen's University Belfast, Belfast, UK" }] },
      { key: "y", affiliations: [{ key: "c", text: "Chulalongkorn University, Bangkok, Thailand" }] },
    ];
    const m = collabModel([{ authors: [me({ affiliations: ["m"] }), a("x", { affiliations: ["a", "b"] })] }, { authors: [a("x", { affiliations: ["a"] }), a("y", { affiliations: ["c", "d"] })] }],
      [...people.slice(0, 2), { key: "y", affiliations: [{ key: "c", text: "Chulalongkorn University, Bangkok, Thailand" }, { key: "d", text: "Ministry of Health, Thailand" }] }]);
    expect(m).toEqual({ people: 2, institutions: 3, countries: 2, top: ["Thailand", "the United Kingdom"] });
    const h = html(collabHtml(m, { label: "Collaborators", href: "/works/", size: "wide" }));
    expect(h.querySelectorAll(".co-n").map((n) => n.text)).toEqual(["2", "3", "2"]);
    expect(h.querySelector(".co-top")!.text).toBe("Most in Thailand and the United Kingdom");
    expect(collabHtml(m, { label: "C", size: "small" })).not.toContain("co-top");
  });

  it("fixtures: dozens of co-authors over several countries", () => {
    const m = collabModel(W, R);
    expect(m.people).toBeGreaterThan(20);
    expect(m.countries).toBeGreaterThan(2);
    expect(m.top[0]).toBe("Thailand");
  });
});
