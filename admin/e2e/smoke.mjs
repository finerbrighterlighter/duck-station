#!/usr/bin/env node
/**
 * End-to-end smoke test of the admin app. Run it against a throwaway PocketBase on a
 * copy of pb/pb_data (ADMIN_URL=http://127.0.0.1:<port>/admin/); the live instance also works.
 *
 * It opens the tile picker ("Room to grow") and the gallery, and closes both without a write.
 * It creates one draft post (the autosave makes it when the title is typed) and discards it again.
 * Writing Phase 1: "c" opens the new post, the title has the focus, Enter moves to the Rich
 * editor (CodeMirror), the status line counts the words, and "/" opens the block menu. It never publishes:
 * every POST to /api/publish is blocked in the browser, and the test fails
 * if one is attempted. `site status` must be the same before and after.
 *
 *   nice -n 19 node admin/e2e/smoke.mjs
 *
 * Env: ADMIN_URL (default https://$HTB_TAILNET_HOST:8443/admin/),
 *      SHOTS (default /tmp/htb_admin), HEADFUL=1 to watch.
 * Login: PB_SUPERUSER_EMAIL / PB_SUPERUSER_PASSWORD from ~/.config/duck_station/superuser.env.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const puppeteer = require(join(homedir(), "GitHub/hugo_between/node_modules/puppeteer"));

const ADMIN = process.env.ADMIN_URL ?? (process.env.HTB_TAILNET_HOST ? `https://${process.env.HTB_TAILNET_HOST}:8443/admin/` : "");
if (!ADMIN) { console.error("set ADMIN_URL or HTB_TAILNET_HOST"); process.exit(2); }
const SHOTS = process.env.SHOTS ?? "/tmp/htb_admin";
const TITLE = "Admin smoke test";
const WIDTHS = { phone: 390, desktop: 1440 };

function env(file) {
  const out = {};
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}
const SU = env(join(homedir(), ".config/duck_station/superuser.env"));

function siteStatus() {
  const PATH = `/usr/local/bin:${join(homedir(), ".local/bin")}:${process.env.PATH}`;
  return execFileSync("site", ["status"], { encoding: "utf8", env: { ...process.env, PATH } });
}

function check(cond, msg) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok   ${msg}`);
}

const shots = [];
async function shoot(page, name, fullPage = true) {
  for (const [w, px] of Object.entries(WIDTHS)) {
    await page.setViewport({ width: px, height: w === "phone" ? 844 : 900 });
    await new Promise((r) => setTimeout(r, 250));
    const path = `${SHOTS}/${name}-${px}.png`;
    await page.screenshot({ path, fullPage });
    shots.push(path);
  }
  await page.setViewport({ width: WIDTHS.desktop, height: 900 });
}

/** Click the first element matching `sel` whose trimmed text equals (or matches) `text`. */
async function clickText(page, sel, text) {
  await page.waitForFunction(
    (s, t) => [...document.querySelectorAll(s)].some((e) => e.offsetParent !== null && e.textContent.trim() === t),
    { timeout: 15000 }, sel, text,
  );
  await page.$$eval(sel, (els, t) => {
    const el = els.find((e) => e.offsetParent !== null && e.textContent.trim() === t);
    el.click();
  }, text);
}

const visibleText = (page, sel) => page.$eval(sel, (e) => e.innerText);

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const before = siteStatus();
  console.log(`site status before:\n${before.trim()}`);

  const browser = await puppeteer.launch({ headless: !process.env.HEADFUL, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.setViewport({ width: WIDTHS.desktop, height: 900 });

  // Safety: never let the app publish the live site.
  let publishTried = false;
  await page.setRequestInterception(true);
  page.on("request", (r) => {
    if (r.method() !== "GET" && /\/api\/publish\b/.test(r.url())) {
      publishTried = true;
      r.abort();
    } else r.continue();
  });
  page.on("dialog", (d) => (/Delete this draft/.test(d.message()) ? d.accept() : d.dismiss()));
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e)));

  let postId = null;
  try {
    // 1. Log in
    await page.goto(ADMIN, { waitUntil: "networkidle0" });
    await shoot(page, "01-login");
    // with Pocket ID on, the password form is folded under "Use a password"
    await page.evaluate(() => document.querySelectorAll("details.login-more").forEach((d) => { d.open = true; }));
    await page.type("input[type=email]", SU.PB_SUPERUSER_EMAIL);
    await page.type("input[type=password]", SU.PB_SUPERUSER_PASSWORD);
    await clickText(page, "button", "Log in");
    // Station is the first screen (Round B); the Home board is one menu item away
    await page.waitForSelector('[data-screen="station"]', { timeout: 15000 });
    check(true, "logged in, Station is the first screen");
    await shoot(page, "01b-station");
    await clickText(page, ".nav-desk a span", "Board");
    await page.waitForSelector('[data-screen="home"] .board', { timeout: 15000 });
    check(true, "Home board renders");

    // 2. Home board: no holes at Phone or Desktop width
    for (const label of ["Phone", "Desktop"]) {
      await clickText(page, ".seg button", label);
      await page.waitForSelector(`.board.board-${label === "Phone" ? 2 : 4}`);
      const holes = await page.$$eval(".board .hole", (e) => e.length);
      const tiles = await page.$$eval(".board .tile-block", (e) => e.length);
      check(tiles > 0, `Home board at ${label} width: ${tiles} tiles`);
      // holes are content (the owner's arrangement), not code: report them, do not fail
      if (holes) console.log(`WARN Home board at ${label} width has ${holes} hole(s); the board shows the gaps warning`);
    }
    await shoot(page, "02-home");

    // 2a. Tile templates step 4: the picker opens and closes without a write (Room to grow
    // always exists); the gallery opens with every template
    await page.click(".board .room-fill");
    await page.waitForSelector(".pk-hole .pk-card", { timeout: 15000 });
    const fitting = await page.$$eval(".pk-hole .pk-card", (e) => e.length);
    check(fitting > 0, `"Room to grow" picker lists ${fitting} fitting tiles`);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector(".pk-hole") && document.activeElement?.classList.contains("room-fill"));
    check(true, "Escape closes the picker; the focus is back on the room");
    await clickText(page, "button", "+ Add a tile");
    await page.waitForSelector(".pk-gallery .pk-card");
    const cards = await page.$$eval(".pk-gallery li[data-type]:not([data-preset])", (e) => e.length);
    check(cards >= 14, `gallery lists ${cards} templates`);
    await page.$$eval(".pk-close", (b) => b[0].click());

    // 2b. Media library (read-only look)
    await clickText(page, ".nav-desk a span", "Media");
    await page.waitForSelector('ul[aria-label="Files"] li.mi', { timeout: 20000 });
    const files = await page.$$eval('ul[aria-label="Files"] li.mi', (e) => e.length);
    check(files > 0, `Media library lists ${files} files`);
    await shoot(page, "02b-media", false); // the full list is taller than a screenshot may be

    // 3. Text → Pages → About: no edit, Compare shows no changes
    await clickText(page, ".nav-desk a span", "Advanced (YAML)");
    await page.waitForSelector('[data-screen="text"] .text-colls');
    await shoot(page, "03-text");
    await clickText(page, ".text-colls a", "Pages");
    await page.waitForSelector('ul[aria-label="Pages records"] a');
    await shoot(page, "04-text-pages");
    const opened = await page.$$eval('ul[aria-label="Pages records"] a', (as) => {
      const a = as.find((x) => /about/i.test(x.textContent));
      if (a) a.click();
      return a?.textContent ?? null;
    });
    check(opened, `About page found in Pages (${opened})`);
    await clickText(page, "button", "Compare with published");
    await page.waitForSelector('.compare[role="region"]');
    const cmp = await visibleText(page, ".compare");
    check(/No changes\./.test(cmp), "Compare with published shows: No changes.");
    const noSave = await page.$$eval(".inspector .fab", (b) => b.length === 0);
    check(noSave, "no Save button (every edit saves by itself)");
    await shoot(page, "05-text-about");

    // 4. Posts → New post → type the title → the autosave makes the draft (status New)
    await clickText(page, ".nav-desk a span", "Posts");
    await page.waitForSelector('[data-screen="posts"] .pl-list');
    // "c" opens a new post from any screen (not while a field has the focus)
    await page.evaluate(() => (document.activeElement)?.blur?.());
    await page.keyboard.press("c");
    await page.waitForFunction(() => location.hash === "#/posts/new");
    check(true, '"c" opens a new post');
    await page.waitForFunction(() => [...document.querySelectorAll("label.label")].some((l) => l.textContent.trim() === "Title"));
    const titleId = await page.$$eval("label.label", (ls) => ls.find((l) => l.textContent.trim() === "Title")?.htmlFor);
    await page.waitForFunction((id) => document.activeElement?.id === id, { timeout: 5000 }, titleId);
    check(true, "the new post's title has the focus");
    await page.keyboard.type(TITLE);
    await shoot(page, "06-post-new");
    await page.waitForFunction(() => /^#\/posts\/(?!new)[^/]+$/.test(location.hash), { timeout: 15000 });
    postId = await page.evaluate(() => location.hash.split("/").pop());
    check(postId, `draft post saved (id ${postId})`);

    // 4a. Writing Phase 1: Enter moves to the Rich editor; typing saves; the status line counts; "/" menu
    await page.waitForSelector(".cm-content", { timeout: 15000 });
    await page.focus(`[id="${titleId}"]`);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement?.classList.contains("cm-content"), { timeout: 5000 });
    check(true, "Enter in the title moves to the Rich editor");
    await page.keyboard.type("Three short words.");
    await page.waitForFunction(() => /3 words · 1 min/.test(document.querySelector(".we-status")?.textContent ?? ""), { timeout: 5000 });
    check(true, "the status line counts 3 words, 1 min");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/tab");
    await page.waitForFunction(() => /^Table/.test(document.querySelector('.cm-tooltip-autocomplete ul[role="listbox"] li[role="option"]')?.textContent ?? ""), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 150)); // CodeMirror takes Enter for the menu 75 ms after the list last changed
    const first = await page.$eval('.cm-tooltip-autocomplete li[role="option"]', (li) => li.textContent);
    check(/Table/.test(first), `"/tab" offers Table first (${first})`);
    await page.screenshot({ path: `${SHOTS}/06b-post-slash-1440.png` });
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => /\| Column \| Column \|/.test(document.querySelector(".cm-content")?.textContent ?? ""), { timeout: 5000 })
      .catch(async (e) => { console.log("text:", JSON.stringify(await page.$eval(".cm-content", (c) => c.innerText))); throw e; });
    check(true, "Enter inserts the table");
    await page.waitForFunction(() => /^Saved \d\d:\d\d/.test(document.querySelector(".we-status .we-save")?.textContent ?? ""), { timeout: 10000 });
    check(true, "the body saved (status line: Saved hh:mm)");
    await shoot(page, "06c-post-written");

    await clickText(page, ".nav-desk a span", "Posts");
    await page.waitForSelector('[data-screen="posts"] .pl-list');
    const row = await page.$$eval(".pl-list li", (lis, t) => {
      const li = lis.find((l) => l.querySelector(".pl-title")?.textContent.trim() === t);
      return li ? li.querySelector(".pill")?.textContent.trim() : null;
    }, TITLE);
    check(row === "New", `Posts list shows "${TITLE}" as New`);
    await shoot(page, "07-posts");

    // 5. Publish screen lists it → Discard → gone
    await clickText(page, ".nav-desk a span", "Publish");
    await page.waitForSelector('ul[aria-label="Changes that are not live yet"]', { timeout: 15000 });
    const href = `#/posts/${postId}`;
    const listed = await page.$$eval("li.chg", (lis, h) => lis.some((l) => l.querySelector("a.chg-title")?.getAttribute("href") === h), href);
    check(listed, "Publish screen lists the draft post");
    await shoot(page, "08-publish");
    await page.$$eval("li.chg", (lis, h) => {
      const li = lis.find((l) => l.querySelector("a.chg-title")?.getAttribute("href") === h);
      [...li.querySelectorAll("button")].find((b) => b.textContent.trim() === "Discard").click();
    }, href);
    await page.waitForFunction((h) => {
      const li = [...document.querySelectorAll("li.chg")].find((l) => l.querySelector("a.chg-title")?.getAttribute("href") === h);
      return li && [...li.querySelectorAll("button")].some((b) => b.textContent.trim() === "Yes, discard");
    }, {}, href);
    await page.$$eval("li.chg", (lis, h) => {
      const li = lis.find((l) => l.querySelector("a.chg-title")?.getAttribute("href") === h);
      [...li.querySelectorAll("button")].find((b) => b.textContent.trim() === "Yes, discard").click();
    }, href);
    await page.waitForFunction(
      (h) => ![...document.querySelectorAll("li.chg a.chg-title")].some((a) => a.getAttribute("href") === h),
      { timeout: 15000 }, href,
    );
    check(true, "Discard removed the draft from the Publish list");

    await clickText(page, ".nav-desk a span", "Posts");
    await page.waitForSelector('[data-screen="posts"] .pl-list');
    const still = await page.$$eval(".pl-title", (ts, t) => ts.some((x) => x.textContent.trim() === t), TITLE);
    check(!still, "Posts list no longer shows the draft");
    postId = null;

    check(!publishTried, "the app never sent POST /api/publish");
    check(pageErrors.length === 0, `no page errors${pageErrors.length ? `: ${pageErrors.join(" | ")}` : ""}`);
  } finally {
    // Clean up if a step failed after the draft was made: delete it only if it was never published.
    if (postId) {
      await page.evaluate(async (id) => {
        const tok = JSON.parse(localStorage.getItem("pocketbase_auth") ?? "{}").token;
        const h = { Authorization: tok };
        const r = await fetch(`/api/collections/posts/records/${id}`, { headers: h });
        if (!r.ok) return;
        const rec = await r.json();
        if (rec.published == null && rec.title === "Admin smoke test") {
          await fetch(`/api/collections/posts/records/${id}`, { method: "DELETE", headers: h });
        }
      }, postId).catch(() => {});
      console.log(`cleanup: removed draft ${postId}`);
    }
    await browser.close();
  }

  const after = siteStatus();
  check(after === before, "site status unchanged");
  console.log(`screenshots: ${SHOTS} (${shots.length} files)`);
  console.log("admin smoke ok");
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
