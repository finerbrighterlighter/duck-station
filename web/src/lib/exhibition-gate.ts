/**
 * The exhibition gate (owner request 2026-12-09; decisions.md "Exhibition"). One inline script in the
 * head of the English home page (/), before anything draws. It sends a visit to /exhibition/ (the
 * duck_exhibition poster, ops/sync_exhibition.py) when the visitor has never seen it, or saw it 30 days ago or
 * more. /exhibition/ writes the date on load (localStorage "htb-exhibition-seen", ms since epoch), so
 * "Enter site", the Back button and a reload all reach the home page.
 *
 * No redirect: crawlers and headless browsers (search results keep the home page; our own checks
 * test the home page), Data Saver, "/?home", or storage that throws (the exhibition could not write
 * the date either, so the visitor would loop). location.replace keeps the home page out of the
 * history, so Back leaves the site instead of coming back here.
 *
 * The site CSP allows no inline script except this one, by its SHA-256 hash in public/_headers
 * (web/test/exhibition.test.ts checks that the hash matches GATE_JS). A change here needs a new hash.
 */
export const SEEN_KEY = "htb-exhibition-seen";
export const GATE_DAYS = 30;
export const BOT_UA = "bot|crawl|spider|slurp|archiver|preview|facebookexternalhit|lighthouse|headless|pagespeed";

export const GATE_JS =
  `(function(){try{var n=navigator,c=n.connection,s=+localStorage.getItem("${SEEN_KEY}")||0;` +
  `if(n.webdriver||/${BOT_UA}/i.test(n.userAgent)||(c&&c.saveData)||/[?&]home(=|&|$)/.test(location.search)` +
  `||Date.now()-s<${GATE_DAYS * 864e5})return;location.replace("/exhibition/")}catch(e){}})()`;

/**
 * The admin switch (owner, 2026-12-09; Settings › Languages "Show the exhibition to first visits"):
 * settings key `exhibition_gate`, missing = on, `false` = off. Off: the home page has no gate script;
 * /exhibition/ stays.
 */
export function gateOn(settings: Record<string, unknown> | null | undefined): boolean {
  return settings?.exhibition_gate !== false;
}
