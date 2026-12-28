/**
 * Owner help for a failed publish (streamline 2026-12-08, audit C F6: 11 of the last 12 failures were
 * page weight, synced sources and the lock, and the owner could not tell what they meant). For a
 * failed check, or a check warning, it says what the failure means, what to do and who fixes it.
 * Pure: the Publish result and the Station "Last release" warning show it.
 */
export type Who = "You" | "An agent" | "You, then an agent" | "You or an agent";
export type OwnerHelp = { means: string; todo: string; who: Who };

const STOPPED = /stopped: the publish process ended/;
const CRASH = /\b(KeyError|TypeError|ValueError|AttributeError|Traceback|RuntimeError|Error:)/;

/** The help for failed check `name` with its messages, or null when there is nothing to add. */
export function failureHelp(name: string, msgs: string[] = []): OwnerHelp | null {
  const text = msgs.join(" ");
  if (name === "lock") {
    return { means: "Another publish, roll back or preview was running at the same time.",
      todo: "Wait one minute and publish again. Scheduled items try again by themselves.", who: "You" };
  }
  if (STOPPED.test(text)) {
    return { means: "Publishing stopped before the end, for example after a restart.",
      todo: "Publish again. If it stops again, ask an agent to read the log on the Publish screen.", who: "You, then an agent" };
  }
  if (name === "weight") {
    return { means: "A page is heavier than its download budget. Nothing changed on the site.",
      todo: "Untick the change that adds the weight and publish the rest. Or ask an agent to make the page lighter. A higher budget is your decision.",
      who: "You or an agent" };
  }
  if (name === "stamps") return STAMPS;
  if (name === "layout" && /Role line does not fit/.test(text)) {
    const board = /on the Phone board/.test(text) && !/on the Desktop board/.test(text) ? "Phone" : "Desktop";
    return { means: "The role line does not fit in the Name tile. The name keeps its size.",
      todo: `Open the Board, select ${board}, and make the Name tile one row taller. Then publish again.`, who: "You" };
  }
  if (name === "layout") {
    return { means: "The board has a gap, or a tile is too small for its content at some screen width.",
      todo: "Open the Board, fill the gap or make the tile larger, then publish again.", who: "You" };
  }
  if (name === "urls") {
    return { means: "An old address of the site no longer opens a page.",
      todo: "Add a redirect in Settings › Redirects, or give the item its old address back.", who: "You" };
  }
  if (name === "pdfs") {
    return { means: "A work names a PDF that Media does not have.",
      todo: "Upload the PDF in Media, or remove it from the work.", who: "You" };
  }
  const unknown = /tiles record (\S+): unknown tile type (\S+)/.exec(text);
  if (unknown) {
    return { means: `A tile has a type the site does not know (${unknown[2]}, tile ${unknown[1]}). Nothing changed on the site.`,
      todo: "Open the Board, find the card \"Unknown type\", and remove the tile or change it. Then publish again.", who: "You" };
  }
  if (name === "build" || name === "cv" || name === "deploy" || name === "commit" || CRASH.test(text)) {
    return { means: "The site code failed while it made or uploaded the site. Your changes are safe.",
      todo: "Ask an agent to fix it. Publish again only after the fix: the same error comes back.", who: "An agent" };
  }
  return null;
}

const STAMPS: OwnerHelp = {
  means: "A synced copy (ducks, screens or house style) is older than its source. The site keeps the old copy.",
  todo: "You can publish. Ask an agent to run the sync script that the warning names.",
  who: "An agent",
};

/** The help for a check warning (checks.warnings), or null. Synced-source warnings start with "stamps:" (or "ducks:" before stamp/1). */
export function warningHelp(warning: string): OwnerHelp | null {
  if (/^exhibition:/.test(warning)) return EXHIBITION;
  if (/^images:/.test(warning)) return IMAGES;
  return /^(stamps|ducks):/.test(warning) ? STAMPS : null;
}

/** Exhibition warnings (publish check "exhibition", 2026-12-09): labels and crowded periods. */
const EXHIBITION: OwnerHelp = {
  means: "A work on the exhibition has no label of its own, a long label, or a label that another work has. Or a period has more works than a phone shows.",
  todo: "You can publish. Write an Exhibition label (18 characters at most) in the work. For a full period, ask an agent.",
  who: "You or an agent",
};

/** Image warnings (publish check "images", 2026-12-12): one image file over 300 KB. */
const IMAGES: OwnerHelp = {
  means: "A page loads an image file over 300 KB. Visitors on a phone wait for it.",
  todo: "You can publish. Upload a smaller copy of the photo, or ask an agent to shrink it.",
  who: "You or an agent",
};

/** One line for lists and the Station: "<means> <todo> Who fixes it: <who>." */
export const helpLine = (h: OwnerHelp): string => `${h.means} ${h.todo} Who fixes it: ${h.who}.`;
