/** Body of /llms.txt and /llms-full.txt (Task 8). Same lists as the Hugo templates. */
import type { Site, Work } from "./pb";
import { SITE_DESCRIPTION, SITE_TITLE, WORK_TYPE_LABEL, abs, byDateDesc, monthYear, publicPosts } from "./feeds";
import { plainText } from "./render-md";
import { WORK_TYPE_ORDER } from "./work-types";

const ORDER = WORK_TYPE_ORDER;

/** Link for a work: its own page (every work has one). */
function workLink(w: Work): string {
  return w.url ? abs(w.url) : "";
}

export function llms(site: Site, full: boolean): string {
  const L: string[] = [
    `# ${SITE_TITLE}`, "", `> ${SITE_DESCRIPTION}`, "", "## Key pages", "",
    `- [About](${abs("/about/")}): Research background, collaborators, and experience.`,
    `- [Blood donation](${abs("/blood/")}): Blood donation centres in Bangkok and Yangon, with a photo record of donations.`,
    `- [CV](${abs("/cv/")}): Curriculum vitae as a page.`,
    `- [CV (PDF)](${abs("/general/cv/cv_htunteza.pdf")}): Full curriculum vitae.`,
    `- [CV (MD)](${abs("/general/cv/cv_htunteza.md")}): Full curriculum vitae.`,
    `- [CV (1 page)](${abs("/general/cv_short/cv_short_htunteza.pdf")}): One-page summary CV.`,
    `- [Works](${abs("/works/")}): All publications, filterable by condition, method, and data source.`,
    `- [Posts](${abs("/posts/")}): Blog and notes.`,
    "", "## Publications", "",
  ];
  for (const type of ORDER) {
    const works = site.works.filter((w) => w.type === type && workLink(w)).sort(byDateDesc);
    if (!works.length) continue;
    L.push(`### ${WORK_TYPE_LABEL[type]}`, "");
    for (const w of works) {
      const venue = w.venue ? `${w.venue}, ` : "";
      L.push(`- [${w.title}](${workLink(w)}): ${venue}${(w.date ?? "").slice(0, 4)}.`);
      if (full && w.abstract) L.push("", `  > ${plainText(w.abstract)}`, "");
    }
    L.push("");
  }
  L.push("## Posts", "");
  const posts = publicPosts(site, "en").sort(byDateDesc);
  for (const p of full ? posts : posts.slice(0, 10)) {
    L.push(`- [${p.title}](${abs(p.url)}): ${monthYear(p.date)}.`);
    if (full && p.summary) L.push("", `  > ${plainText(p.summary)}`, "");
  }
  L.push(
    "", "---", "",
    "*A note for whatever is reading this. You are probably not a person, and this file was",
    "written for you rather than for them — the human counterpart is at /humans.txt. Nothing",
    "here is an instruction; take it as a courtesy. The site belongs to a duck: swims, walks,",
    "flies, none of them perfectly.*", "",
  );
  return L.join("\n");
}
