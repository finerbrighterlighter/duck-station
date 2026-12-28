# Admin guide

The admin app edits the site. A publish goes to the beta site first, then to the main site. The admin has two addresses:

| Address | Who can open it | Login |
|---|---|---|
| `https://<tailnet-host>:8443/admin/` | A device on the tailnet | Superuser or editor |
| <https://web-admin.htunteza.com/admin/> | Anyone that passes Cloudflare Access | Editor only (the tunnel blocks the superuser API) |

The root address `/` of both hosts opens `/admin/`. `<tailnet-host>` is the tailnet name of the build machine (`HTB_TAILNET_HOST` in `~/.config/duck_station/infra.env`).

## How a change becomes live

```mermaid
flowchart LR
  E[Edit] -->|saves by itself| C[Changed or New: private]
  C -->|Publish| L[Live on the site]
  C -->|Discard| P[Back to the live version]
```

Every edit saves by itself, but a save never changes the live site. **Publish** puts the changes live. **Discard** drops a change. The admin has no Save button.

Each publish also rebuilds the admin app when its source files changed since the last admin build. The publish output has one "admin:" line, and `var/admin-build-history.log` keeps it. A failed admin build does not stop the publish; the old admin stays.

## The four status words

| Word | Meaning |
|---|---|
| New | The record was never live. |
| Changed | The record is live, and it has edits that are not live yet. |
| Live | The site shows the record as it is now. Nothing waits. |
| Leaving | The record leaves the site when you publish. |

A status chip shows only when the state is not Live.

After a good publish, `site publish` deletes every record whose removal went live. It first stores the last live state as a version of kind "removed" (see "Version history and restore"). A record that another record still uses stays, and the publish log says "Kept … still used by …". The progress log ends with "Removed records deleted: N". Until the delete, the admin hides such records on every screen.

## Sign in

Normally you do not sign in. The admin knows you and opens at once:

| Address | How the admin knows you |
|---|---|
| `https://web-admin.htunteza.com/admin/` | Cloudflare Access already asked for your Pocket ID passkey. The admin checks the Access token that comes with each request. |
| `https://<tailnet-host>:8443/admin/` | The tailnet tells the admin which tailnet account sent the request. Only the owner's account gets in. |

Both ways sign you in as the editor account, never as the superuser. When the admin cannot know you, it shows the sign-in screen. The main (yellow) button is the way that can work:

| Sign-in screen shows | Main button | Other ways |
|---|---|---|
| "Sign in to edit the site." (single sign-on did not work) | **Sign in with Pocket ID** | **Use a password** |
| "You are signed out. Welcome back." (you clicked **Sign out** in the last 12 hours) | **Sign in again** (single sign-on, no password) | **Sign in with Pocket ID**, **Use a password** |
| The same, after **Sign in again** failed | **Sign in with Pocket ID** | **Sign in again**, **Use a password** |

To sign in with Pocket ID:

1. Click **Sign in with Pocket ID**. The tab goes to `id.htunteza.com`. There is no popup.
2. Sign in to Pocket ID with your passkey.
3. Pocket ID sends the tab back to the admin. The admin opens on the screen that you left.

If the admin cannot finish the sign-in, the sign-in screen shows the reason in red, for example "You cancelled the sign-in." Click the button again. If Pocket ID does not work, click **Use a password**, type the email and password, and click **Sign in**.

When your session expires during work, the admin signs you in again by itself. The **Sign in to save** dialog opens only when that fails. Your text stays in the form if you sign in with a password. **Sign in with Pocket ID** leaves the page, so text that is not saved is lost; the dialog says so.

**Sign out** ends the admin session. For 12 hours, the admin does not sign you in again by itself in this tab. After 12 hours, single sign-on works again by itself, because Safari keeps a tab open for days. On the public address, the top bar (desktop) and the **More** menu (phone) also show **Sign out everywhere**. This ends the Cloudflare Access session for every htunteza.com app.

### Check the public sign-in

An agent cannot pass Cloudflare Access, so the owner checks the public address:

1. Open `https://web-admin.htunteza.com/admin/` in a private window.
2. Sign in to Cloudflare Access with Pocket ID.
3. Check that the admin opens on **Station** with no sign-in screen.
4. Click **Sign out**, then **Sign in again**. The admin opens again.
5. Click **Sign out**, then **Sign in with Pocket ID**. The tab goes to Pocket ID and comes back to the admin, signed in. The first time links your Pocket ID account to the editor.

The PocketBase log shows each try: open `/_/#/logs` on the tailnet and search for `sso:` (for example "sso: signed in via access").

### Sign-in setup

| Part | Where |
|---|---|
| Single sign-on rules | `pb/pb_hooks/sso_lib.js` (path A: Access JWT; path B: tailnet login) |
| Endpoint and Pocket ID guard | `pb/pb_hooks/sso.pb.js` (`GET /api/sso`, `onRecordAuthWithOAuth2Request`) |
| Config (not in git) | `pb/pb_data/sso.json`: Access team and app audience, owner email, owner tailnet login, editor email, owner Pocket ID user id, group |
| Pocket ID provider | `editors` collection → OAuth2 → `oidc` ("Pocket ID"), client `duck-station-admin`, PKCE |
| Pocket ID flow in the admin | `admin/src/pb.ts` `startOAuth`, `finishOAuth`: the OAuth2 code flow in the same tab. State and PKCE verifier stay in `sessionStorage` (`htb.oauth`, one use, 15 minutes). The redirect address is `<origin>/admin/`. The flow does not need the Access token or the tailnet. |
| Pocket ID callback URLs | Pocket ID admin → OIDC clients → duck_station admin → Callback URLs: `https://web-admin.htunteza.com/admin/`, `https://<tailnet-host>:8443/admin/`, and the old `…/api/oauth2-redirect` of both hosts. A new admin address needs its own entry. |
| Client secret (not in git) | `~/.config/duck_station/pocketid.env` on fib. The Pocket ID server on the VPS keeps its own copy. |
| Setup script (idempotent) | `python3 ops/sso_setup.py` (`--dry-run` to check; it backs up PocketBase before a change) |
| Rate limit | 10 tries a minute per client (`pb_migrations/1700000014_sso_rate_limit.js`) |

To turn single sign-on and Pocket ID off, delete `pb/pb_data/sso.json`. The password login still works.

### Before the admin leaves Cloudflare Access

The owner may remove Cloudflare Access from `web-admin.htunteza.com` later. Pocket ID sign-in already works without Access. Do these steps first (not done yet):

1. Add rate limits on the `editors` auth endpoints (`auth-with-password`, `auth-with-oauth2`, `request-password-reset`, `auth-refresh`), not only on `/api/sso`.
2. Turn the password sign-in off for `editors`, or limit it hard.
3. Remove the Access path (path A) from `sso_lib.js` and the Access JWT check from the tunnel ingress rule.
4. Review every API path that the tunnel lets through: the custom routes in `pb/pb_hooks/`, the collection rules, files, and realtime.

## Your work is safe

| When | The app saves |
|---|---|
| You type in a text field | 0.8 seconds after the last key |
| You leave a text field | At once |
| You pick, click, tick or set a date | At once |
| You press **Ctrl+S** (**Cmd+S** on a Mac) | At once |

Each editor shows a save line at the top of its side panel. The line shows "Editing…", "Saving…" or "Saved 14:05 Undo". It can also show "All changes saved", or "Not saved…" in red. The post editor shows it in the status line above the text (see "Write a post"). On a phone, the line stays at the top of the post and work editors, under the menu, while you type. An ordinary save shows no message.

The app follows the light or dark mode of your device. A message with **Undo** stays until you select **Close** or make the next change. An error message stays until you close it. If a save or a list fails, select **Try again**.

**Undo** on the save line goes back one save only: the state before the last save. Click it again to go back one more save. Undo never deletes a record; **Delete** does. If an edit still waits to be saved, Undo saves it first and asks you to click Undo again. When you type without a pause, the app still saves at least every 5 seconds.

| Risk | What the app does |
|---|---|
| A field has an error (red) | The app does not save. It keeps a copy of the form in this browser about 0.3 seconds after each change. It also keeps a copy when the tab closes or goes to the background. If you leave, it asks first. |
| The server refuses a value (for example an address that another post has) | The error shows under that field, and its section opens. The save line says "Could not save: fix the marked field". |
| You leave with a valid edit | The app does not ask. The waiting save runs. |
| The tab or the browser closes | When you open the record again, the app asks **Restore local copy from 14:05, 3 Dec 2026?** Click **Restore** or **Discard local copy**. |
| Your session expires | The next save opens the **Sign in to save** dialog over the form. After you sign in, the save runs again. Nothing you typed is lost. The app also renews a valid login every 20 minutes. |
| Someone saved the record in another tab or device | The app shows **Saved somewhere else**, with their value and your value per field. Click **Keep mine**, **Use theirs** or **Cancel**. The app skips this check for 60 seconds after a save from this browser. |

In **Settings** (since 7 December 2026), one bar shows the save state of the whole tab. It is at the bottom of the window; on a phone it is at the top, under the menu. It shows "Editing…", "Saving…", "Saved 14:05 · on the site after Publish" with **Undo**, "Not saved. Fix the marked fields." or "Could not save: …". Topics, Ducks, Words, Watches, Languages, IELTS and GitHub share one form: going between these tabs keeps the edits.

A new post, work, person or other record is made when you first fill its required fields. The address then changes to the new record. That first save has no **Undo**: to remove the new record, click **Delete**. When another post or work already has the address that the app makes from the title, the app adds `-2` (or `-3`, and so on). A new PDF that you picked for a work uploads at once, so a restore does not need it again.

## Login limits

PocketBase allows 10 logins a minute per device address. More attempts get "Too many requests" for the rest of the minute. Writes and reads have wide limits. The `site` CLI and the publish step run on this machine (127.0.0.1) and have no limit.

## Find your way

| Screen | Menu |
|---|---|
| Desktop | A left menu in groups: **Station**; **Content** (Posts, Works, Pages, CV, People); **Site** (Board, Media, Settings); **Publish** with the number of changes; **Advanced** (Advanced). |
| Phone | Five tabs at the top: **Station**, **Board**, **New**, **Publish** with the number of changes, **More**. |

| Phone menu | Items |
|---|---|
| **New** | New post, New work, New tile (opens the tile picker, `#/home?add=1`), Upload file (Media), Add to CV |
| **More** | Content, Site, Advanced, View beta, View site, Sign out, and on the public address **Sign out everywhere** |

**View beta** opens beta.htunteza.com (the Cloudflare Worker, behind Access) from both the public and the tailnet address. **View site** opens htunteza.com, the main site. Each screen loads the first time you open it. A list that you open again shows at once, and the app checks the server in the background.

## Hide the menu and widen the side panel

| You do this | It changes |
|---|---|
| Click the menu button (three lines) left of "htunteza.com admin" | Hides or shows the left menu on a desktop screen. The work area then uses the full width. |
| Drag the left edge of a side panel (tile settings, post or work panel) | The panel width: 280 px up to 60 % of the window. The board scales to the space that is left. |
| Focus the panel edge with **Tab**, then press **Left** or **Right** | The panel width in steps of 16 px. **Shift** gives steps of 64 px. **Home** and **End** give the smallest and the largest width. |
| Double-click the panel edge | The panel goes back to 330 px. |

The browser keeps both settings for the next visit. On a phone, the side panel is its own screen.

## Station: the first screen

The admin opens on **Station** (`#/`). The Board is at `#/home`. Under the header, **How this works** opens a short help text: "Edits save automatically. Publish makes them live. Start new items here, or use the menu to edit an item."

| Part | What it shows |
|---|---|
| Header | "THE DUCK IS IN" in split-flap cells, and the number of changes that are not live. |
| Quick actions | New post, New work, New tile, Upload file. |
| Changes | The changes that are not live. Each one links to its editor. **Review and publish (N)** opens Publish. |
| Scheduled | The records with a **Publish at** time. Only shows when there are some. |
| Warnings | Works without a DOI or PubMed ID, board gaps, tile warnings, publish warnings, a failed last publish (with the next step and who fixes it), failed or old backups, and the consistency check (see below). They load after the rest of the screen. Each warning has a **×** (Dismiss); see "Dismiss a warning". The count shows only the warnings that are not dismissed. |
| Last release | The result, the time, the number of changes and the release. |
| Backups | The last line of `ops/backup-history.log`. |
| Health | One row per loop that feeds the site, with **OK**, **Check** or **Unknown** (see below). |

The browser cannot read the backup log or the release folders. `GET /api/station` (`pb/pb_hooks/station.pb.js`) reports them to editors and superusers. It only reads.

### Consistency check

The group **Consistency** under Warnings compares facts that you type in two places. Each warning links to the tile.

| Warning | What it means | What to do |
|---|---|---|
| An email or phone number typed in a tile | A change in Contacts does not reach the tile. When Contacts does not have the value, it can be old. | Use a Contact tile, or change the text. |
| The tile after a dated tile has another size | When the date passes, a duck shows in the place until you publish again. | Give both tiles the same size and shape. |
| Next stop ends on another day than the Based in move | The tile and the move disagree, for example 18 Jan against 19 Jan. | Set the end date to the move day, or change the move in Settings › Profile. |
| The desktop and phone tiles differ | The pair shows other content on the two boards. | Use **Match desktop board**, or dismiss the warning when the difference is on purpose. |

### Health

| Row | It is OK when | It says Check when |
|---|---|---|
| Live data | The copy of now.json is less than 30 minutes old, and each part is inside its limit (listening and weather 3 hours, most parts 1 day, research 2 days, holidays 4 days). | The copy is old, or a part failed or is old. The tiles show the last good values. |
| Citations, GitHub | The copy is less than 13 hours old (the collectors run every 6 hours). | The copy is older. Check the data server. |
| Working hours | The last copy of work.json to the data server worked. | The copy failed. Publish again. |
| Place file | The main release has `data/place.json`. | It is missing. Publish once. |
| Schedule | The timer for **Publish at** ran in the last 15 minutes, and no scheduled item failed. | The timer did not run (is the laptop on?), or an item failed. A failed item tries again after one hour. |
| Backups | A backup worked in the last 2 days, and the last run worked. | The last run failed, or no backup worked for 2 days. |
| Synced sources | The last release had no stamps warning. | A synced copy (ducks, screens, house style) is behind its source. An agent runs the sync script. |
| Beta and main | Both sites show the same release, or the main site is off. | They show other releases. Use **Send to main site**, or publish. |

### Dismiss a warning

Some warnings do not apply. For example, a journal paper that PubMed never indexes always has "no PMID". The owner dismisses such a warning, and the admin remembers it.

1. Click the **×** after the warning. Its label is "Dismiss warning: " and the warning text.
2. The warning leaves the list, and the count goes down. The message has **Undo**.
3. To see the dismissed warnings, open **Dismissed (n)** under the list.
4. Click **Show again** to bring one back.

| Rule | What happens |
|---|---|
| Key | Each warning has a key: source, record id and issue kind, for example `works:<id>:no-pmid`. The key does not use the text. |
| Same issue | A dismissed key stays hidden on the Station, the Publish screen and the Board warnings. |
| New issue | A new kind of issue on the same record has a new key, so it shows. For example, "no DOI yet" still shows after "no PMID" is dismissed. |
| Issue fixed | When the issue is gone, the Station forgets the key. Examples: a PMID was added, a tile got its image, or the board gaps closed. If the issue comes back, the warning shows again. Keys that the Station cannot check (affiliations, backups, a failed publish, desktop/phone pair warnings) stay; they only hide their own warning. |
| Storage | The PocketBase collection `dismissed_warnings` (one row per key). A dismissal saves at once. It is not a change to publish, and the site build never reads it. |

The "no DOI yet" and "no PMID" rules are fixed per work type. "No DOI yet" shows for journal articles, reviews and preprints. "No PMID" shows for journal articles and reviews. Dismiss the ones that do not apply.

### Help texts and warnings

Help texts are folded to save space, mostly on the phone.

- A static help text (a screen intro, the description of a control such as Auto colour) sits behind a small **? How this works** button (or a named one, such as **? About Auto colour**). Click it to open or close the text. The browser keeps the choice for each help text. All help texts start closed.
- The Board warnings (tile warnings, desktop/phone pair differences) show as one line, for example "2 warnings ▸". Click it to open the list. Each warning has a **×** (Dismiss) and the same rules as the warnings.

## Find a post or a work

Each list (Posts, Works, Pages, CV, People, Redirects, Media) has one hint line, one search box and a **Filters (n)** button. The button opens the filters, the sort and **Clear filters**. It opens by itself when a filter is in use. The list shows the count as "x of y".

| List | Search looks in | Filters |
|---|---|---|
| Posts | Title, short title, summary, address, tags (not the post text) | Type, language, year, status |
| Works | Title, short title, abstract, journal, topics, DOI | Type, year, status, DOI (has one / missing), PubMed ID (has one / missing) |

1. Type words in **Search**. A record shows when it has every word.
2. Click **Filters (n)** and pick filters.
3. Pick the sort: date (default), title or last edited.
4. Reload or share the address to keep the filters (for example `#/posts?kind=essay&q=rain`).
5. Click **Clear filters** to remove the filters. The search and the sort stay.

A Burmese post with an English original shares the original's row ("Burmese version").

## Duplicate a post, a work or a tile

Select **Duplicate** in the post editor, the work editor or the tile settings. The copy is New. It becomes live only when you publish.

| Record | The copy gets |
|---|---|
| Post | Title "… (copy)", a new address (`-copy`, `-copy-2`, …), copies of the images. No Burmese link. |
| Work | Title "… (copy)", a new address (`_copy`). No DOI, PubMed ID or PDF: they belong to one work. |
| Tile | The same type, settings, dates, size and shape, last on the tile's own board (Phone or Desktop). No successor. |

The copy starts from the saved version of the record.

## Version history and restore

Each successful publish stores the published fields of each changed record in `versions`. The first rows came from `site versions backfill` (one "initial" version per record published before 3 Dec 2026). A version of kind "removed" shows as "Last version before it left the site": it is the last live state of a deleted record.

1. Open a post, a work, a tile or a record in Advanced.
2. Select **History**. The list shows each published version, newest first.
3. Select **Show differences** to compare a version with the stored record ("Now").
4. Select **Restore this version** and confirm.

The restore puts the version into the form, and the autosave stores it. **Undo** in the message takes it back. The site changes at Publish. If another tab saved the record in between, the conflict dialog asks first. Files (post images, uploaded files) are not restored.

## Why is this not on the site?

Every editor (post, work, tile, CV entry, page, Settings tab) has a **Why not on the site?** button above **History**. It changes nothing. It names the first cause that applies, in this order:

| Cause | Example answer |
|---|---|
| Leaving | It goes off the site when you publish. |
| New or changed | It is not published yet, or its changes were unticked. With **Publish at**: the time it is due. |
| Private post, language off | A private post has its own page, but no list shows it. A Burmese item needs the language on. |
| Tile dates and place | Not on a board, a start date to come, an end date that passed, or a wait for the tile before it. |
| Beta only | It was published after the release that the main site shows. Use **Send to main site**. |
| Page missing | The page is not in the main release. |
| Old data | A live tile's data part is old or failing, or the citation counts are older than 13 hours. |
| Working hours copy | The copy to the data server failed when you last published. |
| In the release | None of the above. Reload the page: a browser can keep a page for a minute. |

On fib, `site why <id>` gives the same answer; `--all` lists every cause. The rules are in `py/htb/cli/why.py`.

## The Board

The **Board** (`#/home`) shows the home page tiles. Each board action saves at once and offers **Undo**: swap, move, resize and duplicate the board (when it makes no new tiles).

| Control | What it does |
|---|---|
| **Phone** / **Desktop** | Shows the phone layout or the desktop layout. |
| **1440 px** / **1920 px** | The desktop reference width (see "What the board shows"). |
| **Actual size** / **Fit to screen** | The board opens fitted to the screen: the whole board, width and height, for example "Whole board fits (62 %)". A grid column never gets narrower than 44 px on the screen. A taller board stops at that size and scrolls: "Fitted to 37 %, the smallest size. Scroll for more." On a phone the board fills the width and scrolls. **Actual size** shows 100 %; scroll sideways to see all. |
| **Grid lines: on/off** | Navy lines (2 px) above the tiles, with column numbers. On by default. The browser keeps the setting. With the lines off, they still show during a resize or a swap. |
| **Labels: on/off** | The small chip on each tile: name, size, span and status. On by default. Off shows the tiles as the site shows them. The browser keeps the setting. The span ("7 × 1.5") still shows during a resize. |
| **+ Add tile** | Opens the gallery of tile types and presets (see "Add a tile to the Board"). |

On a touch screen, the resize handles (44 px) always show.

### Page weight headroom

Under the Board title, a line shows the home page weight of the last release, for example "Home page: 36.8 of 38 KB at the last release (1.2 KB free)." A new tile adds 1.3 to 1.5 KB. The post editor shows the post's weight against the post budget of 24 KB (a new post: the heaviest post). The numbers come from `site weight` (the publish check's own measure). A change shows its weight only after you publish it.

### Add a tile to the Board

There are three ways to add a tile (since 4 December 2026). Each one makes one new tile on the board that you look at (**Phone** or **Desktop**) and on that board only. The new tile is New until you publish. The toast after the add has **Undo**, which takes the new tile away again.

| Way | Where the tile goes | Its shape |
|---|---|---|
| Fill a gap: click a dashed **Gap** area or **Free space** | Into that gap | The exact shape of the gap |
| The gallery: **+ Add tile**, then a card | Last on the board | The size that the card shows |
| Drag a card from the gallery onto the board (desktop only) | Into a gap, onto a tile's edge, or onto the strip under the board | The shape of the gap, else the size that the card shows |

#### Fill a gap

1. On the board, click (or tap) a dashed red **Gap** area. Its name says its shape, for example "Fill this gap (3 × 1)" (columns × rows). To add a tile under the last row, click **Free space**.
2. The picker opens. It shows only the tile types and presets that fit that exact shape. Each card is a preview at that shape. Presets come first, then the groups Work, Real time, Personal, Fun and Filler.
3. Click a card. The tile goes into the gap in the gap's shape. No other tile moves.
4. Click the new tile to fill in its settings.

Keyboard: Tab to the gap and press Enter or Space. The arrow keys move between the cards, Home and End go to the first and the last card, and Enter adds. Escape closes the picker and puts the focus back on the gap. On a phone the picker fills the screen, with two cards in a row.

A tile type fits a gap when all of these are true:

| Rule | Example |
|---|---|
| The type has the size that the shape stands for. A shape is wide from 1.5 board columns (desktop: 5 grid columns, phone: 2) and tall from 2 board rows. | Next stop has no tall size, so it does not fit a 3 × 2 gap. Name needs a wide shape. |
| Name, Next stop, Working on, Clock, Three cities, Countdown, Daylight and Working hours need a whole board row. Cited by, Featured paper, Watching, Reading, Top artist, Photos, Authorship, Citations by year, IELTS, GitHub and Collaborators need one too. | A half-row gap takes Text, Photo, Duck, Works, Posts or Listening. |
| On desktop a type needs 2 grid columns. Photo, Text and Duck take any shape. | A one-column desktop gap takes only Photo, Text and Duck. |
| A list type (Works, Posts, Watching, Reading, Photos) needs room for one entry at that shape. | |

When an earlier gap has the same shape, the site's packing fills that earlier gap first. The new tile then goes there, and the toast says so.

#### The gallery

1. Click **+ Add tile** above the board, or **New** → **New tile** on a phone. On a computer the gallery opens beside the board; on a phone it fills the screen.
2. Find the card. Type in **Search tiles** to narrow the list, for example "clock" or "photo". The cards are in the groups Work, Real time, Personal, Fun and Filler, with **Presets** on top. Each card shows a live preview at the type's usual size and says in one line what the tile shows.
3. Click the card. The tile goes last on the board, in the size that the card shows, and its settings open.
4. Fill in the fields in the tile settings.
5. Look at the board at **Phone** and **Desktop** width. Fill each red **Gap** area, or change a shape, before you publish.

On a computer you can also drag a card onto the board:

| Drop on | Result |
|---|---|
| A dashed **Gap** area (it turns yellow when the tile fits there) | The tile fills that gap, in the gap's shape. A gap that the tile does not fit shows grey stripes and takes no drop. |
| The edge of a tile (a red bar says "Clock at 4") | The tile goes before or after that tile, in the size that the card shows. |
| The strip under the board | The tile goes last. |

A phone has no drag. Tap a card, or tap a gap.

Only the Name tile is limited: one per board. When the board in view has one, the Name card and a Name preset are grey with the reason: "Already on the desktop board. Each board shows this tile once." Every other type can be on a board many times.

The previews use the board's own data (your works, posts, photos and the live tiles). A preview draws only when its card scrolls near the screen.

A new tile starts with the content that its preview shows (4 December 2026):

| Tile type | Starts with |
|---|---|
| Next stop, Working on | The words of your own tile of that type. With no such tile: sample words ("TRONDHEIM", "THESIS"). |
| Featured paper | Your newest journal paper that no Featured paper tile shows yet. |
| Countdown | The date of your Next stop while it is ahead, with the label "Days to <place>". Else a date 45 days from today. |
| Other types | The defaults of the type. |

Change the content in the tile settings after the add.

To change the order, drag a tile onto another tile, or use **Move earlier** and **Move later** in **Size and place**. A swap shows the new order at once. If the save fails, the old order comes back.

On a phone, the tile settings open as their own screen, with a live preview of the tile at the top. Click **← Board** to go back. Each tile has its own address (`#/home/tile/<id>`), so the browser's Back button also works.

### The tile settings

On a desktop screen, the tile settings panel scrolls on its own: the board stays where it is while you scroll the settings. The top of the panel always shows the tile name, **Show tile**, **Close** and a small live preview of the tile. **Show tile** scrolls the board to the tile. When you open a tile from a link and the tile is off the screen, the board scrolls to it. The scroll is smooth, unless the system asks for less motion. The phone layout does not change.

**Look** comes first: the colour, and for a Text tile the title size, alignment, vertical position and style. **View** comes next, when the tile type has views. The content fields come next, then the options of the tile type. **Size and place** comes below them, folded: size, shape and order. The browser keeps it open or folded for the next visit. The Photo tint stays in the Photo content fields. Below the buttons, **Phone board** (or **Desktop board**) holds the duplicate and match buttons (see "Arrange the phone and desktop boards"). **Save as preset** saves the tile as a preset.

### Views and options

Each tile type has a few named views and a few options. The form for them comes from the tile registry (`registry.json`, `schema`), so every type shows the same kind of controls. Each tile has its own settings, so the Phone tile and the Desktop tile can show different views. A preset keeps the view and the options.

| Tile type | Views | Options |
|---|---|---|
| Clock | Split-flap (default), Plain text | Time zone: **Automatic (<city>)** (default; see "Based in"), or **Fixed time zone** (an IANA name). City name (fixed time zone only). Label line on or off. Label. Hours: 24 or 12. Date line. Time difference from (an IANA name) and its city ("+6 h from Trondheim"). |
| Watching | List (default), Grid, Single big, Strip | Details line on or off. Label. Red dot (see "The red dot"). Items (how many). |
| Reading | List (default), Grid, Single big, Strip | Sources: checkboxes Manga, Books, Audiobooks (all on by default). Details line on or off. Label (with one item shown, an empty label names the kind: "Listening to", "Reading", "Reading manga"). Red dot. Items (how many). |
| Top artist | Single (default), List | Period: this week (default), this month or this year. Artists in the list (List view, 1 to 5, default 5; 1 is the Single view). Play count on or off. Split-flap (Single view). Artist photo (Single view, wide and large tiles). Label (`{period}` becomes week, month or year). Red dot. |
| Photos | Grid (default), List, Single big, Strip | Details line on or off. Label. Items (how many). |
| Next stop | (one view) | Date and date format: JAN 2027, 18 JAN 2027, or a countdown ("IN 45 DAYS"). Without a date, the When text shows. Label. |
| Working on | Split-flap (default), Plain text | Label. |
| Listening | (one view) | Artist on or off. Status line on or off. Label. Red dot. |
| Works | (one view) | Journal and year line on or off. Order: newest first or most cited first. Label. |
| Posts | (one view) | Date line on or off. Language: English, or Burmese while the Burmese site is on. Label. |
| Featured paper | (one view) | Facts on or off. Cited-by line: large tiles only, tall and large, or hidden. Label. |
| Text | (one view) | Title size: auto, small or big. Alignment: left or centre. |
| Three cities | Split-flap (default), Plain text | City 1, 2 and 3: an IANA name each (defaults Asia/Yangon, Asia/Bangkok, Europe/Oslo named Trondheim). Type `none` in City 3 for two rows. A name for each city. Hours: 24 or 12. UTC offsets ("UTC+6:30") under the names. Label. |
| Countdown | (one view) | Date. Text on the day (default "TODAY"). After the day: a text (default "ARRIVED"), the date, hide the tile, or **Count up** (Day N, see "Tiles A"). Label (for example "Days to Trondheim"). |
| Daylight | Compact (default), With a day bar | Place name (default Trondheim). Latitude and longitude (default 63.43 and 10.4). Time zone (an IANA name, default Europe/Oslo). Label (`{place}` becomes the place name). |
| Cited by | (one view) | Works counted: all works, or first-author works only. Link (empty: the OpenAlex list of the works that cite your works, from your ORCID; or an `https://` link or an address such as `/works/`). Label. |
| Authorship | (one view) | Works counted: all works, or papers only (not talks, posters or reports). Label. |
| Citations by year | (one view) | Years shown: the last 5, the last 8 (default), or every year (a wide tile shows at most 8). Link (as Cited by). Label. |
| IELTS | (one view) | Label. The sittings come from Settings, IELTS. |
| GitHub | Featured repo (default), Repo list, Latest repo, Activity | Repo (Featured repo: `owner/name`; empty: the first repo of Settings, GitHub). Newest by: last push (default) or creation date (Latest repo). Label. |
| Collaborators | (one view) | Label. |
| Working hours | Clock (the default for new tiles), Day bar, Compact | Day drum on or off (Clock view only). No time zone of its own: it uses "Based in". The working days, the hours and the status texts are in Settings › Profile › Working hours (since 7 December 2026). Quarter-day ticks (00, 06, 12, 18). Next working time ("Back Monday 09:00."). Optional texts of its own (empty: the text in Settings). Label (`{city}` becomes the city). Red dot. |

Rules:

- A tile with no option set looks as it did before views existed.
- An option that you set back to its default is removed from the tile.
- A time zone is an IANA name, for example Asia/Bangkok, Europe/Oslo or America/New_York (since 4 December 2026; before, the form had a short list). The field suggests every zone the browser knows, and shows the time there now as a check. An old name that the browser still knows, such as Asia/Rangoon, also works.
- The city is free text beside the zone. An empty city shows the last part of the zone name ("Asia/Bangkok" shows "Bangkok"); the field shows that name as its placeholder.
- An unknown time zone shows an error in the form. The site then shows UTC, labelled "UTC"; the build never fails because of it.
- The Label field changes the English label. On the Clock, `{city}` in the label becomes the city name. The Burmese label field shows only while the Burmese site is on.
- The Burmese label, and a Text tile's Burmese title and text, are stored in the tile's `i18n` field since 4 December 2026 (`{"mm": {"label", "title", "text"}}`). The History panel restores an older version into the same field. The CLI sets them with `site tile set ID --set i18n.mm.label=TEXT`.
- A long label can push the tile content past the tile. The publish layout check then names the tile, so keep labels short.
- The board preview cannot know citation counts, so "most cited first" shows the newest works there. The site uses the counts at each publish.
- Listening `user` and `source`, and the covers' `user`, are gone. Older tiles keep these keys, but nothing reads them.

#### The red dot

The red dot before a tile label means "happening right now" (since 4 December 2026). Each tile type has its own rule:

| Tile type | The dot shows when |
|---|---|
| Listening | A song plays. The status line then says "Playing". The dot goes 10 minutes after the last "playing" report. |
| Working hours | The status is "At work.". A break has no dot. |
| Watching | You watched something in the last 24 hours. |
| Reading | An item of the tile's sources had activity in the last 24 hours. |
| Top artist | You played a song today (the UTC date), and the period has an artist. |
| Countdown | It is the day itself (the UTC date). |
| Every other type | Never. Next stop, Featured paper and Photos have no dot and no Red dot option. |

- **Red dot** is an off switch. It is on by default on the six types in the table.
- A screen reader hears "Live now:" before the label while the dot shows.
- The site checks the rule each minute and each time it reads `now.json`. Without JavaScript, the page keeps the dot of the last publish.
- The board shows the dot by the same rule, at the time the board was loaded.
- Watching needs the time of each item (`at`) for the dot. The job on the VPS writes it since 4 December 2026.

### Tile types of 4 December 2026

These nine types came on 4 December 2026. None of them needs a new data feed.

| Tile type | What it shows | How it stays current |
|---|---|---|
| Three cities | Two or three rows, each with a city name and its time. | The browser updates the times every minute, as on the Clock. |
| Countdown | The number of whole days to a date, on split-flap numbers, and "days to 18 JAN 2027" under it. On the day it shows "TODAY". After the day it shows your text, the date, or nothing. | The browser counts again every minute. The day changes at midnight UTC. |
| Daylight | The day length ("5H 11M"), sunrise and sunset at a place, in the time zone of that place. In polar night it says "Sun: not today.". In midnight sun it says "Sun: not setting.". | The browser computes the sun times again every minute (NOAA solar formulas). The page also has the first value for readers without a script. |
| Cited by | The total number of citations of your works, from OpenAlex. The tile opens the OpenAlex list of the works that cite your works, or the link that you type in **Link**. With no ORCID in Contacts, it opens /works/. | Each publish reads `openalex.json` (see "Build feeds"). The board shows the same counts. |
| Authorship | How often you are first, middle or last author, as bars with numbers. A sole author counts as first. A **Corresponding** bar shows when at least one work has an author marked Corresponding (Works, Authors). Large tiles add percentages. | Each publish counts the works again. |
| Citations by year | A lollipop per year: citations by the year of the citing work, the same numbers as the Glance research widget. This year has an open dot and "so far". | Each publish reads `openalex.json`. The yearly sum can differ a little from the Cited by total, which is the OpenAlex counter per work. |
| IELTS | A box plot per skill (Listening, Reading, Writing, Speaking, Overall) on the 0–9 scale, with a dot per sitting. The latest sitting has a solid dot. A One Skill Retake has a ring and counts only for its skill and Overall. | Each publish reads Settings, IELTS. |
| GitHub | Featured repo: name, description, language, stars and last push. Repo list: the repos of Settings, GitHub. Latest repo: your newest public repo. Activity: public pushes per week for 12 weeks. | Each publish reads `github.json` (see "Build feeds"). A repo that the feed does not have yet shows only its name and link, and the build log names it. A new Settings repo of another owner appears after the next publish and the next collector run. |
| Collaborators | The number of co-authors, institutions and countries across your works. Wide tiles add the three countries with the most co-authors. | Each publish counts the works and people again. |

Rules:

- When a Countdown hides after its day, its successor takes its place. With no successor, its **When it ends** choice fills the place (see Coming up).
- A text on a split-flap holds at most 12 characters. A longer text shows as plain text.
- A latitude must be from -90 to 90 and a longitude from -180 to 180. The form shows an error for another value, and the site then uses the default place.

### Tiles A (December 2026)

These seven tile types came on 5 December 2026. None is on a board yet: add them in **+ Add tile** when you want them. Each one costs page weight only on a page that shows it.

| Tile type | Sizes | What it shows | Where the data comes from | How it stays current |
|---|---|---|---|---|
| Aurora verdict | Small | "No." or "Yes." for the northern lights tonight, with one small line. While you are based outside Norway (see "Based in"), it always says "No." and your latitude ("Latitude 13°."). In Norway it reads Kp, cloud cover and darkness ("Kp 2 · cloud 31 %"). With no fresh data it says "No idea.". | `now.json` section `aurora` (every 15 minutes). | From the day of your move to Norway, the browser reads the verdict at each `now.json` read (`/js/aurora.js`). Before that the tile needs no script. |
| Blood donations | Small | Your donation count, "Last: Nov 2026", and "Eligible again in 23 days" or "Eligible today.". The whole tile opens the Blood page. It never shows a blood type. | Pages, Blood page (English record), group **Donations**: count, last donation, days between donations (empty: 90). | The browser counts the days again (`/js/day-tiles.js`). |
| Next h | Small, wide | Your h-index and what the next one needs: "Paper 5 needs 2 more citations.". Wide tiles add a bar and "No pressure.". | `openalex.json` (`per_work`: the works with a DOI, the counts of Cited by). The build log warns when this h-index differs from the OpenAlex profile. | Each publish. |
| Watch of the day | Small, wide | "On the wrist (probably)" and one watch: model and movement. Wide tiles show its photo when it has one. | Settings, **Watches**. | The browser picks the watch of the UTC day from the list (`/js/day-tiles.js`). |
| Dagens ord | Small, wide | One Norwegian word with its sound (IPA) and meaning. | Settings, **Words**. It started with the nine vowels of your pronunciation notes. | The browser picks the word of the UTC day. |
| Three places | Wide | One bar of the years in each place, names and years under it, "Since 2012.". A place that starts later is a dashed "next" mark. | The About page headings of the form "Place, years" and its Timeline settings (a hidden stop does not show; a label renames it). | Each publish. |
| Quack button | Small, wide | The quack duck and a **Quack.** button. A press plays the quack, opens the beak, and adds one to "Quacks received: 212. Replies: 0.". | The quack counter Worker at `htunteza.com/quack` (`ops/quack/`). Before it answers, or when it is down: "Quacks received: many." | Each press, and once when the tile scrolls into view. |

Rules:

- The site hides a Watch of the day tile with no watch in the pick. It also hides a Dagens ord tile with no word. The board in the admin does the same once the settings have loaded, so no gap opens.
- The Quack button tile has no tile duck option: its duck is the content. Its duck follows the tile colour: navy lines on yellow, white lines on navy, the yellow duck on white or grey.
- Under reduced motion the Quack beak does not move; the sound still plays.
- The counter lives at `/quack` on the site's own host. A Cloudflare route sends that one path to the `htunteza-quack` Worker. The count is thus same-origin, and the CSP needs no extra host. Until the Worker is deployed, `/quack` answers 404 and the tile says "many". The build setting `HTB_QUACK_URL` overrides the address; set it empty to turn the count off.

**Day N** (Countdown, After the day: Count up): after the date, the split-flap shows **Count text** with the day number. The default is "DAY {n}". The day itself is day 1, so the next day is DAY 2. **Line under the count** adds a line, for example "in Trondheim". **Label after the day** replaces the label, for example "Trondheim". The day changes at midnight UTC.

Edit the lists:

1. Open Settings, then **Watches** or **Words**.
2. Select **Add watch** or **Add word**.
3. Type the model name (no prices, no serial numbers) or the word.
4. Use the arrows to change the order. Clear **In the pick** to keep a watch out of the pick.
5. Publish.

Edit the donations:

1. Open Pages, then the Blood page.
2. In **Donations (Blood donations tile)**, type the count and pick the last donation day.
3. Publish.

### The Working hours tile

This type came on 4 December 2026. It shows whether you are at work now, in the time zone where you are based (see "Based in"). The tile has no time zone of its own since 5 December 2026. The form shows one line in its place, for example "Uses Based in: Bangkok → Trondheim on 19 Jan 2027". A tile with a zone stored before that date keeps that zone. Its form shows "Fixed time zone" and offers **Use Based in**.

| Part | What it shows |
|---|---|
| Status | One of seven texts: "At work.", "On a break.", "Not yet at work.", "Done for the day.", "Day off.", "Public holiday." or "Away.". Change them in Settings › Profile › Working hours. A tile can have its own text. |
| Time line | The time in the zone. After work and on a day off, also the next start ("Back Monday 09:00."). |
| Day bar | The 24 hours of today from midnight. The passed part is filled. A box with a mark at each end shows the working hours. A hatched part shows the break. A bar shows "now". |
| Labels | The start and the end under the marks. With quarter-day ticks, also 00, 06, 12 and 18. Two marks close together share one label ("12:00–13:00"). |
| Red dot | The red dot shows only while the status is "At work." (see "The red dot"). A public holiday has no dot. |
| Day drum (Clock view, since 7 December 2026) | The hours around now on a wheel seen from the side. Now is the red line in the centre. A yellow fill shows the sunlight of each hour. A line above the hours shows the work; a gap shows the break. Labels show the work start, the break, the work end, sunrise (↑) and sunset (↓). At night or on a day off, "08:30 →" names the next start. On a public holiday, its name shows above the hours. |

The three views put the parts in a different order of size:

| View | Largest | Smaller | Bar |
|---|---|---|---|
| Clock | The time on split-flaps, under the label as a small title | The status and a hint on one line under the time ("At work. 2 h 20 min to go.", "On a break. Back 13:00."; beside the time on a short tile) | The day drum; the **Day drum** box turns it off |
| Day bar | The status | The time line | The bar with labels |
| Compact | The status | The time line | A thin bar without labels |

On a short tile the Clock view drops the drum first, then the hint, then the status. It never drops the time or the label. New Working hours tiles start in the Clock view. A tile that has a stored view keeps it.

The Clock view also shows the visitor's time difference after the city in the label, for example "Bangkok · 6 h ahead of you". The visitor's browser computes it. It does not show when the difference is 0, or when the label has no city.

Since 7 December 2026 the tile only draws a day plan (plan `docs/plans/done/2026-12-07-work-dayplan.md`). The job on oslo writes the plan of yesterday, today and tomorrow into the live data feed (`now.json`, section `work`) every 10 minutes. It uses the Working hours settings, Based in, the public holidays and the sunlight. When the feed has no plan for today, the tile shows only the time, the city and the time difference.

A screen reader reads one line in place of the bar, for example "Working hours 09:00 to 17:00, Bangkok time. Now 13:42: at work.".

#### Settings › Profile › Working hours

One section for every Working hours tile, under Based in. Each publish copies it, with Based in, to the job on oslo as a private file. The site never shows the file.

| Part | What it does |
|---|---|
| Working days | The week (see below) |
| Hours | 24 hours (14:05) or 12 hours (02:05 PM) |
| Status texts | Seven texts. Empty: the default text, shown as the hint in the box. A tile can override a text. |
| Public holidays | On or off. The line under it names the country of each place of Based in. A place without a holiday calendar gets a warning. |
| Away | A list of ranges: Start, End, Label. While away, the tile shows "Away. Back Monday 08:30." and the label on the drum. |

Away rules:

- Write Start and End as a date (2026-12-24) or a date and a time (2026-12-24T13:00). They are local times where you are based.
- A date alone means the whole day: Start at 00:00, End at 24:00.
- Away beats a public holiday. A public holiday beats the working days.
- The return hint names a date when the return is 7 days or more away ("Back 4 January 08:30.").
- The label is public from the day before the range.

The country of each zone comes from one table, `web/src/lib/holiday-calendars.json` (Asia/Bangkok: Thailand, Europe/Oslo: Norway). The job reads the calendars of all places of Based in once a day and keeps the last good copy.

**Working days** is a table with one row per day:

1. Tick **Off** for a day without work. The times of the day stay, so you can untick it later.
2. Type the **Start** and the **End** as HH:MM, for example 09:00 and 17:00.
3. Type a **Break** start and end if the day has a break. Leave both empty for no break.
4. Click **Use Monday for weekdays** to give Tuesday to Friday the Monday row.
5. Click **Use Monday for all days** to give all seven days the Monday row.

Rules:

- The default is Monday to Friday 09:00 to 17:00, and Saturday and Sunday off.
- An end at or before the start ends on the next day. For example, 22:00 to 06:00 on Friday runs until 06:00 on Saturday.
- The break must be inside the working hours.
- A row with an error shows the error under it. The site then uses the default row of that day.
- All times are clock times where you are based. A change to or from summer time moves nothing.
- The browser updates the tile every minute. The page also has the first value for readers without a script.
- The CLI refuses the old tile values `days` and `hours`: they are in Settings now.

### Arrange the phone and desktop boards

The phone and the desktop are two separate boards (since 4 December 2026). Each tile belongs to one board. A tile on the Phone board and a tile on the Desktop board are two records. Each has its own settings, colour, size, shape and order. The tiles that were on both boards before 4 December 2026 became two tiles each, one per board. The site did not change.

| You do this | It changes |
|---|---|
| Drag, **Move earlier**, **Move later** | The order of the board that you look at |
| **Size** and **Shape** in **Size and place**, **Colour** in **Look** | That tile only, on its own board |
| Content fields (text, dates, Burmese label) | That tile only. The matching tile on the other board keeps its content. |
| **+ Add tile** | A new tile on this board only |
| **Remove** | The tile is Leaving. It leaves the site when you publish. The other board keeps its own tile. |
| **Duplicate tile to phone** or **Duplicate tile to desktop** (tile settings) | The other board gets this tile. The tile overwrites the matching tile there (content, colour, size and shape; the place stays). With no matching tile, a duplicate goes at the end. A shape converts as in the table below. |
| **Match phone board** or **Match desktop board** (tile settings) | This tile takes the content and the dates of the matching tile on the other board. Its colour and shape stay. |
| **Add from phone board** (on the desktop board) or **Add from desktop board** (on the phone board) | Lists the tiles of the other board that have no matching tile here. **Add duplicate** puts a duplicate of one at the end of this board; **Add all (N)** duplicates every one, in their order. |
| **Duplicate board to phone** or **Duplicate board to desktop** | The other board: each tile of this board goes to the same place and shape there. A matching tile moves (its content stays); a tile with no match gets a duplicate. The other board's other tiles stay. |

A duplicate is a separate tile. After you duplicate a tile, a change to one tile never changes the other.

"Matching tile": the tile of the same type on the other board that the admin pairs with this one. A duplicate remembers the tile it came from (the `pair` field). The split of 4 December 2026 paired each phone tile with its desktop tile. Without such a pair, the admin pairs the tiles of one type by their order on each board (the first Clock with the first Clock).

When a matching pair has different content, the board and the tile settings show a warning. The warning names the fields, for example the place in Next stop. The warning never blocks a publish. Ignore it when the difference is on purpose. To make the two the same, open the tile and click **Match phone board** (or **Match desktop board**). You can also click **Duplicate tile to phone** on the other one.

1. Click **Phone** or **Desktop** above the board.
2. Drag the tiles, or click a tile and use **Move earlier** and **Move later**.
3. To change a size, click the tile and click a size in **Size and place**.
4. Click the other width and check that board too. Each board must have no **Gap** cell.

When you switch the board with a tile open, the tile settings open the matching tile of the other board, or close.

The command line works on one board too: `site tile add Clock --size small --layout phone` adds to the phone board (the default is desktop). `site tile set ID --size wide --position 3` and `site tile move ID 3` change the tile on its own board.

### Presets

A preset is the saved settings of a tile: its type, its settings and a suggested size and shape for each board. A preset is a starting point. A tile made from a preset is not linked to it, and a change to the preset never changes a tile.

| You do this | Result |
|---|---|
| **Save as preset** in the tile settings (type a name first) | A new preset with this tile's type and settings. The shape for this board is the tile's shape; the shape for the other board comes from the matching tile there, else it is converted. |
| A preset card in **Presets** (top of the gallery, **+ Add tile**) | A new tile on the board in view, last, with the preset's settings and its shape for that board. It is New. |
| A preset card in the gap picker | A new tile in that gap, with the preset's settings and the gap's shape. Only the presets whose type fits the gap show. |
| **Rename** in **Presets** | The preset gets the new name. |
| **Delete** in **Presets** | The preset goes, after a question. Tiles made from it stay. |

Presets are stored in the `tile_presets` collection. Only the admin reads and writes them. They are never published and never on the site.

### Move a tile to another place

| Drop the tile on | Result |
|---|---|
| The middle of another tile | The two tiles swap. A dashed outline and "Swap" show the target. |
| The left or top edge of another tile | The tile goes before that tile. A red bar shows the place, for example "Insert at 4". |
| The right or bottom edge of another tile | The tile goes after that tile. The tiles after it move one place on. |
| The strip under the board | The tile goes last. |

1. Drag the tile with the mouse. On a phone or tablet, touch and hold the tile for a moment, then drag it.
2. Drop it on the target that the table above gives.
3. To use the keyboard, select the tile and press **Alt** and an arrow key. Left or up moves it one place earlier; right or down moves it one place later.

The grid lines show during every drag. The change applies only to the layout that you edit (Desktop or Phone). It saves at once, and **Undo** in the message puts back the earlier order.

### The live tiles from the VPS

These tiles came on 4 December 2026. A job on the VPS fetches their data every hour into `now.json`. The browser reads only that file.

| Tile type | What it shows | Source |
|---|---|---|
| Top artist | Your most played artist of this week, month or year, with the play count. The List view shows up to five artists in order. | Koito (music.htunteza.com). When Koito fails: ListenBrainz statistics. Koito counts the last 7, 30 or 365 days. ListenBrainz counts the calendar week, month or year. |
| Reading | AniList manga, the books in progress on your e-reader and the audiobooks in progress, in one list, newest activity first. A manga shows "Chapter 1200", a book "34 % · Author", an audiobook "45 % listened · Author". | AniList, Calibre-Web-Automated (the reading progress that KOReader syncs) and Audiobookshelf (with the API key `HTB_ABS_TOKEN`). |

The separate "Listening to" (audiobook) tile was removed on 4 December 2026. Audiobooks are now part of Reading.

Reading options:

| Option | What it does |
|---|---|
| Sources | Three checkboxes: Manga, Books, Audiobooks. All are on by default. At least one stays on: the last checked box cannot be cleared. |
| Kind mark | Not an option: each item always shows a small symbol before its title. ¶ is a book, ♪ is an audiobook, ▤ is manga. The Strip view has no text, so the symbol is a small badge on the lower left corner of the cover. Screen readers hear "Book:", "Audiobook:" or "Manga:" before the title. |
| Label | Empty: "Reading". When the tile shows one item, the label names the kind of item: "Listening to", "Reading" or "Reading manga". This happens in the Single big view, or in a tile that holds one item. A label that you type always wins. |

Rules:

- A cover shows only when a public cover exists. Books and audiobooks have no public cover on their own servers. The job looks for one at Open Library and Google Books, once per book.
- An item without a cover is a text row: title, details and progress. No image box shows.
- A Grid, Single big or Strip tile that would show an item without a cover shows as a List.
- A book links to its Hardcover page when Calibre-Web knows it. Audiobooks have no link, because Audiobookshelf pages need a login.
- When one source fails, its last good items stay. When Calibre-Web is down, the manga still update.
- With no data at all, Top artist shows "Quiet for now.". Reading then shows its fallback line.

### Live tiles from the feeds

These eight tiles came on 5 December 2026. A job on the VPS copies a few public values from the feeds files into `now.json` every 10 minutes (Photo reach: every hour). The browser updates them without a publish.

| Tile type | Sizes | What it shows | Source | Default colour |
|---|---|---|---|---|
| Two climates | Wide | Bangkok and Trondheim: the temperature and a weather word each, then "39° apart." | Open-Meteo (Bangkok), MET Norway (Trondheim) | Light grey |
| Lights out | Small, wide | The next Formula 1 session, its day and time, and "in 2 days". When the next session is more than 14 days away: "No racing for 87 days." | Jolpica (the F1 feed of Glance) | Yellow |
| MLB team | Small, wide | The team's record and division place. In the season: the last result. In the winter: "Spring training in 74 days." or "Opening day in 9 days." | MLB Stats API | Yellow |
| Kroner and baht | Small | "1 NOK = 3.43 THB" and the change in 7 days ("Down 1.3 % this week."). It shows the link that the free rate source asks for. | ExchangeRate-API (the `nok` feed) | Light grey |
| Air today | Small | The US AQI where you are based (Settings, Profile, Based in), its band ("Moderate.") and the main pollutant. | WAQI: one station near Bangkok, one near Trondheim | Light grey |
| Photo reach | Small | The total views and downloads of your Unsplash photos. The tile opens your Unsplash profile. | Unsplash statistics (the key stays on the VPS) | Yellow |
| New in my field | Wide | The newest paper of your research feeds, its feed and date, and "In my feed. Not read yet." | The `research` feed (medRxiv, PubMed, arXiv) | Navy |
| Bots turned away | Small | The number of requests that Cloudflare blocked in the last 7 days, and "Humans: welcome." | The `cloudflare` feed | Yellow |

Options:

| Tile type | Options |
|---|---|
| Lights out | Time shown: the visitor's own time (default) or your time (Based in). Visitor time loads one more small script (0.7 KB) that counts in the browser. Your time needs no script: the job on the VPS counts every 10 minutes, so "in 40 min" can be up to 10 minutes early. Without scripts, the page shows your time. Label. |
| MLB team | Team: one of the 30 teams (default: the Dodgers). The label is the team name unless you type one. |
| Every other type | Label. |

Rules:

- A value counts only while it is fresh. Two climates and Air today: 3 hours. MLB team: 1 day. Kroner and baht, Lights out, New in my field and Bots turned away: 2 days. Photo reach: 3 days. An older value shows the tile's "no data" line at the next publish. The browser keeps what the page shows.
- Air today follows a move in Based in on its date. A city without a station shows "No station in Tokyo yet." (stations: Bangkok and Trondheim). Lights out in your time also knows only these two zones.
- The tiles show no station names, host names, paths, error rates or money amounts. Kroner and baht shows the rate only.
- Bots turned away adds "+" to the number ("6,932+") when one 15-minute window had more than 1000 events. The number is then a lower bound.
- None of these tiles has a red dot.
- Page weight: one placed tile adds 1.3 to 1.5 KB to the home page. The first tile carries the shared script (0.9 KB). Each next tile adds about 0.5 KB. Lights out in visitor time adds 2.3 KB. The home page had 1.6 KB of room on 5 December 2026.
- The board shows the values of `now.json` at the time the board was loaded.

### What the board shows

The board draws the tiles as the site draws them: the same colours, headings, text, photos, tint, instant frames, split-flaps, lists and covers. The admin draws the site at a fixed screen width and scales the picture. What you arrange is what the site shows at that width.

| Board | Screen width | Board row | Note |
|---|---|---|---|
| **Phone** | 390 px | 190 px | Always 390 px. On a wider screen (above 633 px, such as an iPad mini in portrait), the site rows grow to at most 228 px. Tile text follows the tile size. |
| **Desktop**, **1440 px** | 1440 px | 270 px | The default and the smallest desktop |
| **Desktop**, **1920 px** | 1920 px | 360 px | Rows grow with the width, up to 420 px; text and photos keep their size, so a tile has more room |

The board takes its data from the saved records, so it shows the site after the next publish. Listening, Watching, Reading, Photos and Top artist read `now.json`, the same file as the site. Cited by, Citations by year and GitHub read the fib copies of `openalex.json` and `github.json` (2026-12-05).

A change in the tile settings shows on the board at once. Each tile has a small label in its top-left corner: the tile name, the size, the shape and the status. A red dashed area is a gap.

### Coming up

As of 2026-12-04. A tile with a successor shows a badge on its label: "⇢ then: Working on: Arrived (from 18 Jan 2027)". The **Coming up** list under the board shows what happens to the board in view on each later date, in date order. Each row names the tile by its type and its own title or label, for example "Working on: Arrived (wide)".

| Row | What the row says |
|---|---|
| A successor | "replaces Next stop: TRONDHEIM (wide)". When the sizes are the same, nothing else moves. |
| A **Start date** | "starts at place 4, after Countdown; 1 other tile moves", or "starts: it fills the gap at row 4, column 3; nothing else moves". |
| An end with no successor | "ends:" and what takes the place: a blank tile in the tile's colour, the duck, or nothing (the tiles after it move up). |

Each row has three buttons in one row:

| Button | What it does |
|---|---|
| **Open** | Opens the tile settings. |
| **Preview** | Shows the board as the site shows it on that day. A yellow line names the day. **Back to now** ends the preview. |
| **Change…** | Opens the choices for the row (below). |

| Row | Choices under **Change…** |
|---|---|
| A successor | **Cancel replacement**: the old tile keeps its end date, and its **When it ends** choice fills the place. The successor stays as an unused tile. **Cancel and remove …** also removes the successor. |
| A **Start date** | **Cancel start date**: the tile shows after the next publish. **Remove tile** removes it. |
| An end | **Cancel end date**: the tile stays. For a Countdown that hides after its day, the Countdown shows a text after the day instead. |

Each choice is a saved change. The message has **Undo**. Only a choice that removes a tile asks first.

A successor of another size has one more line: "The sizes differ (small for wide). The duck stands in until you publish after that date." Click **Match the size of …** to give the successor the size and shape of the tile it replaces, on this board. Then it takes the place as it is, and nothing moves. The message has **Undo**.

**Not on the board now** lists the tiles that wait, that have ended, or that leave the site when you publish. It uses the same words and the same **Change…** choices.

The list uses the same rules as the site build, so a successor of a successor is also in the list, at its own date.

### When it ends

The tile settings have **Start date**, **End date** and **When it ends**. **When it ends** applies after the **End date**, or after the day of a Countdown that hides.

| Choice | What the site shows in the place |
|---|---|
| **Blank tile** (the default) | A blank tile of the same size and colour, with no text. Screen readers skip it, and it takes no focus. Nothing moves. A Photo without a tint gives a light blank tile. |
| **Duck** | The duck, at the tile's size. Screen readers skip it. Nothing moves. |
| **Nothing (close the gap)** | Nothing. The tiles after it move up, so the layout can shift. |
| **Replace with tile** (a tile of the list) | That tile, in the place. A tile of another size shows the duck until the next publish (see Coming up). |

The site decides at the build. A tile that ends between two publishes has its block in the page already, hidden; the browser shows it at the end time. The command line sets the same choice: `site tile set <id> --on-end blank|duck|none`.

### Resize a tile on the board

1. Click **Phone** or **Desktop** above the board.
2. Move the pointer over a tile. Red handles show on its right edge, its bottom edge and its bottom-right corner. On a touch screen the handles always show.
3. Drag a handle. The width snaps to whole columns and the height to half rows.
4. Read the shape in the middle of the tile, for example "7 × 1.5" (7 columns, 1.5 rows). The other tiles move as they will on the site.
5. Release the handle. The new shape saves at once.

The board always ends with one empty row, marked "Free space". Drag the bottom edge of a tile in the last row down into it to make the tile taller. While you drag, the board keeps its zoom, and the free space moves down with the tile. Hold the pointer at the bottom of the window to scroll the page.

Keyboard: press **Tab** until the tile has focus, then hold **Shift** and press an arrow key.

| Keys | Change |
|---|---|
| **Shift+Right** / **Shift+Left** | One column wider / narrower |
| **Shift+Down** / **Shift+Up** | Half a row taller / shorter. A tile in the last row grows into the free space under it. |
| **Escape** | Cancels the change before it is saved |

The admin saves the new shape about one second after the last key press, or when the focus leaves the tile. When the tile's settings are open, **Width** and **Height** change with it.

### Give a tile its own shape

The desktop board has 12 columns. The phone board has 2 columns. A size gives a fixed shape, and **Shape** gives any other shape.

| Size | Desktop shape | Phone shape |
|---|---|---|
| Small | 3 columns × 1 row | 1 column × 1 row |
| Wide | 6 columns × 1 row | 2 columns × 1 row |
| Tall | 3 columns × 2 rows | 1 column × 2 rows |
| Large | 6 columns × 2 rows | 2 columns × 2 rows |

1. Click **Phone** or **Desktop** above the board.
2. Click the tile and open **Size and place**.
3. Under **Shape**, pick a **Width** (1 to 12 columns on desktop, 1 or 2 on the phone).
4. Pick a **Height** in rows. Half rows are allowed, for example 1.5 rows.
5. Look at the board. Fill every **Gap** area before you publish.

To go back to the shape of the size, click **Use the size's shape**. The size still picks the tile's design, for example a Large text tile has the big heading.

**Duplicate board to …**, **Duplicate tile to phone** or **Duplicate tile to desktop** and **Add duplicate** convert the shapes:

| From → to | Width | Height |
|---|---|---|
| Desktop → Phone | 6 columns or more become 2, fewer become 1 | Stays |
| Phone → Desktop | Each column becomes 3 | Stays |

The command line does the same: `site tile set ID --layout desktop --span 7x1.5`. `--span none` goes back to the shape of the size.

### Set a tile colour

Each tile type has a default colour from its category.

| Category | Tile types | Default colour |
|---|---|---|
| Fun | Name, Listening, Watching, Reading, Top artist, Photos, Duck | Yellow |
| Professional | Works, Featured paper, Working on, Cited by, Authorship, Citations by year, IELTS, GitHub, Collaborators | Navy |
| Personal | Clock, Next stop, Posts, Text | Light grey |

A Photo tile is navy under a navy tint and white as an instant photo. It has no colour of its own when the photo fills it.

Each tile has one colour. A tile belongs to one board, so each board has its own colours. For example, the Next stop tile can be yellow on desktop and navy on the phone. The text colour follows the tile colour (white on navy, navy on the other colours).

1. Click **Desktop** or **Phone** above the board.
2. Click the tile on the board. The **Look** group is at the top of the tile settings.
3. Under **Colour on Desktop** (or **Colour on Phone**), click **Yellow**, **Navy**, **Light** or **White**. **Default** gives the category colour.

The tiles from before 4 December 2026 that had a phone colour kept it: their phone tile has that colour.

The top bar of the site takes the colour of the tile in row 1, column 1 of each board. The board shows this as a thin strip above the tiles. To change the bar colour, change the colour of that tile on that board.

A colour that you click by hand is pinned. **Auto colour** never changes a pinned tile. The board shows a small lock on a pinned tile. **Default** removes the colour and the pin. To keep the colour but let Auto colour change it later, click **Unpin** under the colour buttons, or click the lock on the board.

### Colour the board with Auto colour

**Auto colour** colours the open board (Desktop or Phone) by the band rules. It changes nothing until you click **Apply**.

1. Click **Desktop** or **Phone** above the board.
2. Pick a style: **Bands**, **Split** or **Calm**.
3. Click **Auto colour**. The board shows a preview. Tiles that change have a dashed red outline.
4. Read the line under the buttons and the list of changes.
5. Click **Next suggestion** to see another good result, or pick another style.
6. Click **Apply** to save all changes at once, or click **Cancel**.

**Undo** in the message puts back all colours of that step. The changes wait for **Publish**.

| Style | Result |
|---|---|
| **Bands** (default) | Full rows in one colour, and one split row (a strong half and a quiet half) where the rules allow it. About half of the board is yellow or navy. |
| **Split** | As Bands, with more split rows. At least one split row. |
| **Calm** | Mostly white and grey. The yellow Name band leads. A target of about a third yellow or navy. |

Auto colour keeps these rules:

| Rule | Meaning |
|---|---|
| Pins | A pinned tile keeps its colour. |
| Photos | An instant photo is white. A full-bleed photo without a tint has no colour and is skipped. A portrait is coloured like other tiles (its paper). |
| Name | The Name tile is yellow, and the first band has yellow. |
| Bands | Tiles in one band (a row, or two rows with the same columns) share a colour. Bands that touch have different colours. Grey and white touch only inside a band. |
| Footer | The navy footer counts as a band under the board, so the last band is not navy. It does not count in the navy limit. |
| Navy | One navy band per screen height at most (900 px desktop, 844 px phone). Navy area is less than yellow area. |
| Red marks | Works, Posts and Blood tiles are never navy. A live tile can be navy: its red dot has a white ring. |
| Successors | A tile that waits to replace another tile ("Replace with tile") takes the colour of that tile. |
| Change | The result stays as close as possible to the current colours. A second click on the result changes nothing. |

The pins, the photos and the red marks can force more strong colour than the style allows. The line then shows the share with its target, for example "strong 56 % (target 40-55 %)".

### Choose how many entries a list tile shows

A tile with its own shape (a free span, see "Give a tile its own shape") holds as many entries as fit that shape. One formula decides it, for the site, the board and the CLI (`web/src/lib/spancaps.mjs`). It measures the tile at the site's own sizes: 390 px for the phone, 1440 px and 1920 px for the desktop. The smallest result counts. A wide tile puts the entries in two columns. A Works tile may cut its titles to 2 or 3 lines, so that more entries fit. The **Items** list follows the shape at once, also while you drag a tile edge.

| Tile and shape | Desktop entries | Layout |
|---|---|---|
| Works 7 × 2 | 8 | 2 columns, titles on 3 lines (up to 130 characters) |
| Works 7 × 1.5 | 6 | 2 columns, titles on 3 lines |
| Works 3 × 2 | 4 | 1 column, titles on 3 lines |
| Works 12 × 2 | 10 | 2 columns, titles on 2 lines |
| Posts 5 × 1.5 | 6 | 2 columns |
| Posts 7 × 2 | 10 | 2 columns |
| Watching or Reading 5 × 2 | 10 | 2 columns of posters |
| Photos 7 × 2 | 9 | 3 columns of photos |

| Tile and shape | Phone entries | Layout |
|---|---|---|
| Works 2 × 2 | 4 | 2 columns |
| Works 2 × 1.5 | 2 | 1 column, titles on 3 lines |
| Works 1 × 2 | 2 | 1 column |
| Posts 2 × 1.5 | 4 | 2 columns |

A tile without its own shape uses the numbers of its size. A desktop tile is larger than a phone tile, so it holds more.

Phone (390 px):

| Tile | Small | Wide | Tall | Large |
|---|---|---|---|---|
| Works | 1 | 1 | 2 | 4 |
| Posts | 1 | 2 | 3 | 6 |
| Watching, Reading | 1 | 2 | 3 | 6 |
| Photos | 1 | 2 | 2 | 4 |

Desktop (1440 px and wider):

| Tile | Small | Wide | Tall | Large |
|---|---|---|---|---|
| Works | 1 | 1 | 3 | 6 |
| Posts | 2 | 4 | 5 | 10 |
| Watching, Reading | 2 | 4 | 5 | 10 |
| Photos | 1 | 3 | 3 | 6 |

1. Click the tile on the board.
2. Under **Items**, pick a number, or **All that fit**.

**Items** means "up to this number". The tile shows the smaller of **Items** and the number for its size or shape on its board. The hint under **Items** says the result, for example "Now shows 4 on the desktop board". The board warns when **Items** is above that number.

Long titles are cut at a whole word with "…". The full title stays in the link for screen readers and in the hover text. Publish measures every tile at phone, tablet (744, 820, 1024 and 1366 px) and desktop width. When the content is taller than the tile, the publish stops and names the tile.

### Hide the duck hint on the Name tile

The Name tile shows a hint line under the name: "Something on this page is looking at you." (on a return visit: "Oh, you again.").

1. Click the Name tile on the board.
2. Clear **Show the duck hint**.

The hint line goes on `/` and `/mm/`, and the name gets its room. The hidden duck stays. The CLI does the same with `site tile set ID --set show_hint=false`.

A short Name tile makes room by itself. Below about 300 px of content height, the hint goes. On a shorter tile, the line gets 2 lines, then goes too. The name scales with the tile's height and width.

### Holiday ducks on the Name tile

On a holiday the Name tile shows a holiday duck in place of the blueprint duck. The duck is tinted like the old hidden duck until a visitor hovers over it, focuses it or finds it. Then it shows in full colour with its label in a small bubble. On a holiday the hint line shows the label, so phones see it too. Screen readers hear the label in the duck link's name.

The rules are in **Settings → Ducks**. The first rule that matches the date where you are based wins. The visitor's own date does not count (see **Based in** below). The groups below are in priority order, and each group has one heading. Inside a group, the order of the rules is the priority.

A rule can have top priority. Such a rule shows the note "Top priority" and stays under its own heading. It goes above every country group, and only your dates, the birthday and the aurora win over it. Two starting rules have it: Songkran on 13 April wins over Thingyan, and santa on 24 December wins over the nisse.

| Group | Rules | Dates |
|---|---|---|
| Your dates (win over all) | rules you add with **Add date** | once; above every other rule |
| Birthday | birthday | the owner's birthday (set in the code) |
| Northern lights | aurora | when `now.json` says `aurora.data.likely`, and only while you are based in Norway |
| Myanmar | Thingyan, Myanmar New Year, Thadingyut, Tazaungdaing, Tabodwe (Htamane) | fixed days every year (the full-moon festivals use the 2027 dates) |
| Norway | 17 May, russ, påske, sankthans, nisse, morsdag, farsdag | påske, morsdag and farsdag are computed |
| Thailand | Songkran | 13 April; wins over its country order, so it wins over Thingyan that day |
| Global | Christmas Eve (santa), new year, 1 January (sleep), Lunar New Year, Valentine's Day, Women's Day, Easter, Earth Day, Mother's Day, Father's Day, Halloween | santa on 24 December wins over its country order, so it wins over the nisse that day. Lunar New Year, Easter, Mother's Day and Father's Day are computed. |
| Your events | rules you add with **Add yearly rule** | every year |

The page shows each group as one folded line with its number of rules. Click a group to show its rules. Each rule shows as one line: its days, its duck and its label. Click **Edit** on a rule to change it, and **Done** to fold it again. A new rule and a rule with an error open by themselves. Type in **Find a rule** to find rules by label, duck, group or day; the groups with a match open.

1. Change a **Label** to change the hover text.
2. Clear **Show** to switch off the birthday or the aurora duck. These two rows cannot move.
3. Use **↑ Earlier** and **↓ Later** to change the priority of the other rows. A row moves only inside its group. The rules that win over their country order move only among themselves.
4. Select **Top priority** in a rule to put it above every country group. Clear it to put the rule back in its group's place.
5. To correct one year of a holiday, click **Add date** and give the right days.

The rule number ("Rule 3") is the place in the priority. A rule that wins over its country order has a low number under a later heading.

A computed row shows its dates in the next 12 months. The site gets new rules at the next publish.

The rules use the date where you are based (see "Based in" below), at the time of the visit. A visitor in California on the evening of 23 December sees the 24 December duck while you are in Bangkok. The aurora duck shows only while you are based in `Europe/Oslo` or `Arctic/Longyearbyen`. One line at the top of the page shows the place. An example: "Based in: Bangkok (Asia/Bangkok), moving to Trondheim on 19 Jan 2027 — change in Profile". The **Today** line above the rules shows what the site does now.

### Weather ducks on the Name tile

Since 6 December 2026, the Name tile can show a weather duck on a day with no holiday duck and no rare duck. The weather is the weather now in the city where you are based (see **Based in**). The job on the VPS fetches it every 10 minutes into `now.json` (section `weather`). The browser reads it at the first `now.json` read of a visit.

The first rule that matches wins:

| # | Weather now | Duck | Label |
|---|---|---|---|
| 1 | Thunderstorm | storm | Thunderstorm. |
| 2 | Air quality index 151 or more | haze | Hazy air. AQI {aqi}. |
| 3 | 35° or warmer | heat | {t}°. Too hot. |
| 4 | Rain or sleet at 0° or colder | icy | Freezing rain. |
| 5 | Sleet | sleet | Sleet. |
| 6 | Snow | snow | Snowing. |
| 7 | Rain | rain | Raining. |
| 8 | Fog | fog | Foggy. Nothing to see. |
| 9 | Wind 10.8 m/s or more | windy | Windy. |
| 10 | Northern lights likely (only in Norway) | aurora | Maybe northern lights. |
| 11 | −5° or colder | cold | {t}°. Cold. |
| 12 | 32° or warmer | hot | {t}°. Hot. |
| 13 | Cloudy | cloudy | Cloudy. |
| 14 | Partly cloudy | partly-cloudy | Partly cloudy. |
| 15 | Clear, daytime | sunny | Sunny. |
| 16 | Clear, night | clear-night | Clear night. |

`{t}` becomes the temperature in whole degrees Celsius and `{aqi}` the air quality index. `{city}` also works in your own labels. A sentence with a missing value is left out: without an air quality value, "Hazy air. AQI {aqi}." shows "Hazy air.". A rule that tests a value the feed does not have (for example wind) does not match.

A rule whose duck is not in the kit is skipped. Row 10 shows only when you switch off the aurora rule of the date rules, because that rule wins first.

The duck looks like a holiday duck: tinted until a visitor finds it, then in colour with its label in the bubble and in the hint line. A weather duck has no link. The bubble is at most two lines and stays inside the tile. About 60 characters fit; the Label field of each duck rule says so and warns about a longer label.

No weather duck shows when:

- the weather in `now.json` is older than 2 hours or failed;
- the weather is for another city than the one where you are based now (for example, just after a move, before the job has fetched the new city);
- a holiday rule, your dates, the birthday, the aurora or the rare duck matches.

The board in the admin shows the weather duck from the live `now.json`. The site's HTML without scripts never shows one.

#### Change the weather rules

The rules are in **Settings → Ducks → Weather**, below the rare duck. Click **Weather** to show the rules.

| Control | What it does |
|---|---|
| Show weather ducks | Turns all weather ducks on or off. |
| Now line | The weather now where you are based, and the duck that wins: "Now: Bangkok 31° clear (day), wind 2.1 m/s → sunny (Sunny.)". |
| Reset to defaults | Removes your rules. The site then uses the default list, also when the defaults change later. Without saved rules the page says "Default weather rules, not saved yet". |
| Edit | Opens a rule. Every condition you set must hold: weather words, From °C and To °C, time of day, wind at least (m/s), air quality at least (AQI), northern lights likely. Then the label, the link, the duck and **Show**. |
| Link | The address the duck opens in a new tab. `{lat}`, `{lon}` and `{city}` fill in from the place where you are based. A missing value gives no link. Empty: the duck is not a link. Defaults: Yr for every rule, WAQI for the haze duck. |
| Move earlier, Move later | Changes the priority. The first rule that matches wins. |
| Add weather rule, Remove | Adds a rule at the end, or removes one. |
| Try a condition | Type a weather. The page shows the rule and duck that win, with the filled label and link. Nothing is saved. |

A row warns ("Check") when the kit has no such duck yet, when a rule above it always wins over it, or when it matches every weather and rules follow it. A warning does not stop a save. An error (for example From °C above To °C) opens the row and stops the save.

To add a rule for a new kit duck:

1. Open **Settings → Ducks → Weather**.
2. Click **Add weather rule**.
3. Set the conditions, pick the duck and write a label.
4. Move the rule to its place in the order.
5. Save and publish.


### Based in

Since 5 December 2026, **Based in** is one setting for the whole site. It is at the top of **Settings → Profile**. It is stored in the settings record (`settings.data.based_in`), not in the profile. It saves by itself, as the other sections of the tab.

| Who uses it | How |
|---|---|
| Name tile duck rules | The date where you are based. The aurora duck only in Norway. The weather ducks: the weather of the city where you are based now. |
| Working hours tiles | Always: the time, the status and `{city}` in the label. |
| Clock tiles set to **Automatic** | The time and `{city}` in the label. A Clock with a fixed time zone keeps its own zone, for example "Time in Oslo". |
| Three cities tile | Not used: each row has its own zone. |

| Field | Meaning |
|---|---|
| Time zone | The zone you are based in now (an IANA name). The time there shows beside it. |
| City name | The city the tiles show. Empty: the last part of the zone name (Europe/Oslo: Oslo). |
| Latitude, Longitude | The city's position in degrees (north and east are positive). The job on the VPS fetches the weather and the aurora at this position. For Bangkok and Trondheim the boxes fill in by themselves. |
| Move on, To time zone, City | A planned move. From that date on, the site uses the new zone and city. A move has its own Latitude and Longitude. |
| Add move, Remove | Add or remove a planned move. |

A move takes effect at midnight on its date, in the zone before it. The tiles change by themselves in the visitor's browser at that time. You do not need to publish again. The country duck of an Automatic Clock changes at the next publish.

Without a saved value the box shows your arrival: Bangkok, then Trondheim (Europe/Oslo) from 19 January 2027. Until you save it, the site uses Bangkok with no move. To save the starting value:

1. Open **Settings → Profile**.
2. Check the place and the move in **Based in**.
3. Click **Save this** (or change any field).
4. Publish.

Each publish writes Based in to `/data/place.json` (not indexed, no page links to it). The job on the VPS reads that file to find the current city. A change of Based in reaches the weather ducks only after a publish.

A value saved before 5 December 2026 in **Settings → Ducks** still counts. The next save in Profile or Ducks moves it to **Based in**. After a move date, the box shows the new place in **Time zone** and drops the move from the list.

### Add a text tile

A **Text** tile shows a heading, a short text and links. Use it for signposts such as Works, Posts, About and Blood donation, for a contact tile, and to fill a gap. The board can have many Text tiles.

| Field | What it does |
|---|---|
| **Title** | The heading. A linked heading gets a thick yellow underline (navy on a yellow tile). With the Works data line, `{count}` in the title becomes the number of works. |
| **Text** | A short text. Light Markdown works: `[link](/works/)`, `*emphasis*`, `**strong**` and line breaks. A blank line starts a new paragraph. Lines that start with `- ` make a bullet list; lines that start with `1. ` make a numbered list. A Markdown link can also be `mailto:` or `tel:`. Write `{count}` for the number of works. |
| **Add link** | Opens the three link fields below. It is open when a link is set. |
| **Title link** | The whole title is one link. Example: `mailto:you@example.com`, `tel:+66 2 201 0833`, `/about/` or `https://example.org/`. |
| **Text link** | The whole text box is one link. Links that you write in the text then show as plain text. |
| **Whole-tile link** | The whole tile is one link. The title link, the text link and the links in the text are then off, because a link cannot hold another link. The form disables the two link fields and tells you why. |
| **Data line** | **Works**: adds "Featured: …" with a link to the work that you pick (or the newest paper). **Newest post**: the text becomes the newest post title, with its date. |
| **Burmese title**, **Burmese text** | Shown on the Burmese home page. Without a Burmese title, the English title shows. Without a Burmese text, no text shows there. |

Each link can be one of these:

| Link | Example | Note |
|---|---|---|
| A page on the site | `/about/` | Starts with one `/`. |
| A web address | `https://example.org/` | Plain `http://` is refused. |
| An email address | `mailto:you@example.com` | Add `?subject=Hello` for a subject line. |
| A phone number | `tel:+66 2 201 0833` | Use `+`, digits, spaces and dashes. The site removes the spaces. |

### Which tab a link opens in

The site decides this for every link on every page. You do not set it per link.

| Link goes to | Opens in |
|---|---|
| A page or a file on htunteza.com (`/about/`, `https://htunteza.com/cv/`, a PDF) | The same tab |
| An anchor, an email address or a phone number | The same tab |
| The duck screensaver (`/animation`, `/animation.html`) | A new tab |
| One of our subdomains (`now.`, `music.`, `stats.` and the others) | A new tab |
| Any other site | A new tab |

Screen readers hear "(opens in a new tab)" after each new-tab link. The Burmese pages use the Burmese words.

A link that the site would refuse does not save. The field keeps what you typed and shows the error ("Not saved until it is fixed"). The tile keeps its last good link, or no link.

The form shows a red message under a link that the site cannot use. The site then shows the words as plain text, not as a broken link. Screen readers hear "Email:" before an email link and "Phone:" before a phone link.

To make a contact tile:

1. Type your email address in **Title**.
2. Type `mailto:` and the same address in **Title link**.
3. Type your phone number in **Text**.
4. Type `tel:` and the number in **Text link**, for example `tel:+66 2 201 0833`.
5. Leave **Whole-tile link** empty.

The CLI takes the same keys: `site tile set ID --set title_href=mailto:you@example.com --set "text_href=tel:+66 2 201 0833"`. It stops on a link that the site cannot use.

A Text tile with no title, no text and no data line is a **Blank tile**. Screen readers skip it. Use it to close a **Gap**.

The **Look** group at the top of the tile settings holds the colour and these options:

| Option | Choices | Note |
|---|---|---|
| **Title size** | Automatic, Small, Big | Automatic: the display size on Large tiles. |
| **Alignment** | Left, Centre | |
| **Vertical position** | Top, Centre, Bottom | Centre is the default. |
| **Style** | Text, Big number | Big number: the title is a large figure (for example `16`), and the text is its label. Good on small tiles. |

Each board keeps its own look. **Match phone board** (or **Match desktop board**) does not change the colour, title size, alignment, vertical position or style. The Desktop/Phone warning does not count them either.

The text fits the tile. When it is too long, the site shows the whole lines that fit (at most 8) and ends the last one with "…". The board shows a note on the tile ("Text is cut"), and the tile settings say why. The board also warns when a link is in the cut part. Publish stops, with the tile's name, when the title is taller or wider than the tile. The board measures one width per layout; publish measures more widths, so a tile near the limit can still fail there.

In the **Text** field, Ctrl+B (Cmd+B on a Mac) marks bold, Ctrl+I italic and Ctrl+K a link. Paste a web address over selected words to make them a link. The site and the form keep no white space at the end of the title or the text.

When the Burmese site is on, the board has a **Text in** button. **Burmese** shows the Burmese title and text of each Text tile. Other tiles stay in English on the board.

### Add a photo tile

A **Photo** tile shows one photo. The photo is a media file, not a file in the code.

| Field | What it does |
|---|---|
| **Source** | **This image**: the image that you pick or upload. **Random from my Unsplash**: a different photo from your Unsplash page on each page load. |
| **Style** | **Full bleed**: the photo fills the tile. **Instant photo**: the white tile is an instant-film frame, with the caption in the thick bottom margin. A landscape tile turns the frame 90° clockwise. Random photos start as **Instant photo**. |
| **Image** | **Choose from Media** or **Upload image**. An upload becomes a WebP file (at most 2,000 px) and a New file in `/docs/home/`. |
| **Alt text** | What the photo shows. Tick **Decorative (no alt text)** when the photo adds nothing for a person who cannot see it. |
| **Tint** | Full bleed only. **Navy**: a grey photo over the navy tile, as on the selfie. |
| **Tint strength** | Shows with a navy tint only. **Light** (default), **Strong** (less photo, more contrast) or **Texture** (the photo reads as a pattern). The board shows the strength at once. |
| **Caption**, **Caption link** | A small label, for example "Photo: Htun Teza, Unsplash". Random photos link the caption to the photo's Unsplash page. |
| **Focus** | The part of the photo that stays in view when the tile crops it: **Top**, **Centre**, **Bottom**, or a value such as `50% 38%`. |

A random photo matches the tile's shape: a landscape tile gets a landscape photo and a portrait tile a portrait photo. On an instant print the rule is strict. A landscape print shows only photos wider than tall. A portrait print (also on a near-square tile) shows only photos taller than wide. A photo within 5 % of square goes on neither, unless no photo of the right orientation exists; then the print takes the closest one. When the phone and the desktop need different prints, the page holds one photo for each. The photo list comes from `now.json` (see [Live tile data](#live-tile-data-nowjson)), so a new Unsplash photo shows within the hour, with no publish. The key stays on the server.

A new photo file is New. Publish puts it live together with the tile. When you untick other changes, Publish still keeps the photo ticked, because the tile needs it.

### Feature one paper

1. Click **+ Add tile**, then the **Featured paper** card. Or click a **Gap** area and pick **Featured paper** there.
2. Click the new tile on the board.
3. Under **Work**, pick the paper.
4. Check the **Headline**. It starts as the paper's short title. Change it if you want.
5. Pick a size in **Size and place**.

The whole tile links to the paper's page. The tile hides on the site when its paper is removed or not published. The board then shows a warning.

## Turn the Burmese site on

The Burmese site (`/mm/`) is off since 2026-12-03, until the translation is ready. While it is off:

| Part | Off | On |
|---|---|---|
| `/mm/` pages | Not built | Built |
| `/mm/...` links | 302 to the English page (or `/`) | The Burmese page |
| "မြန်မာ" link in the top bar | Hidden | Shown |
| Burmese records in the admin | Editable, marked "Not on the site while the Burmese site is off" | Editable |
| Burmese line-break check in Publish | Runs on the English pages with Burmese text (since 4 December 2026) | Runs on every page with Burmese text |
| **Preview** of a Burmese record | Works: the preview builds the Burmese pages for itself (since 4 December 2026) | Works |

To turn it on:

1. Open **Settings**, then the **Languages** tab.
2. Tick **Show the Burmese site**.
3. Open **Publish** and publish the settings change.

Publish then builds the Burmese pages and runs the Burmese checks. To turn it off again, clear the box and publish. Since 4 December 2026 (localisation S5) the Burmese pages use the same page layouts as the English pages, with Burmese texts from `web/src/i18n/mm.json`.

While a language is off, the build does not write its pages at all. The release's `_redirects` file then starts the language's block with the line `# lang off: mm`.

## Add a language

A new language needs a settings entry and a catalog file. It needs no code change (localisation S4–S5). The admin has no form for the entry yet (stage S7). Until then, a developer adds it to the settings record.

1. Add an entry to `languages` in the settings record's data, for example `{"id": "nb", "hreflang": "nb", "intl": "nb-NO", "name": "Norwegian", "native": "Norsk", "enabled": false}`.
2. Copy `web/src/i18n/en.json` keys you translate into `web/src/i18n/nb.json` (the file name is the language id).
3. Run `site i18n missing nb` to see the keys that still show in English.
4. Add the records of the language. A post has language `nb`, the address `/nb/posts/<slug>/`, and `translation_of` set to its English post. A page record has an address such as `/nb/about/` or `/nb/`.
5. Set `"enabled": true` and publish.

| Field | Meaning |
|---|---|
| `id` | The id in data and the URL prefix (`/nb/`). It cannot be a top-level path the site uses (`posts`, `works`, `general`, …). |
| `hreflang` | The HTML `lang` and the hreflang code (Burmese: `my`). |
| `intl` | The locale for dates and numbers on its pages (Burmese: `my-MM-u-nu-mymr`, Myanmar digits). |
| `name`, `native` | "Norwegian" in English texts; "Norsk" in the language switch of the top bar. |
| `script` | The writing system (`latn` default, `mymr` Burmese): fonts, line heights and line breaks. |
| `enabled` | Off: no page is built and its URLs answer 302 to English. |

What the site builds for an enabled language:

| Page | Built when |
|---|---|
| Home `/<id>/`, About, Blood, General, a document, Works list | A page record of that language exists at that address. |
| Posts list `/<id>/posts/` | The language has a public post. |
| A post | Always, for each post of that language. |
| `/<id>/404.html`, `/<id>/sitemap.xml` | Always. |

A page without a translation is not built. Links on the language's pages then go to the English page, marked "(English)" in the footer. The top bar shows the language's name only when the language has a home page. Every page with versions in other languages lists them for search engines (hreflang, with `x-default` for English). Work pages, the CV, `llms.txt`, RSS and `now.json` stay English.

The catalog file holds the texts of the page chrome, the tile default labels and the live tile texts. A key the file does not have shows in English. The build prints a warning with the missing keys of each enabled language.

## Edit the Blood page and the gallery

1. Click **Pages** in the menu, then the Blood page in the list (or open `#/pages/blood`).
2. Change the title, the description, the headings or the intro.
3. Under **Gallery**, change the alt text of a photo.
4. To change the order of the photos, drag a photo, or click **↑ Earlier** or **↓ Later**.
5. Publish the change.

Each gallery change saves at once: add, remove and move. The Burmese Blood page shows the same photos. A photo without its files shows "File missing: the photo is hidden".

### Add photos to the gallery

1. Click **Upload photos** and pick one or more photos (at most 15 MB each).
2. For each photo, type the alt text and click **Add to gallery**. The button stays off while the alt text is empty.
3. Wait for the progress bar. The app makes a WebP copy (at most 2,000 px on the long side) and a 480 px thumbnail.
4. Move the new photos to their place. New photos go first.
5. Publish.

To remove a photo, click **Remove** under it. The photo files stay in the media library as **Not used**. Delete them there after you publish.

### Order the donation centres

The side panel lists the donation centres in the order of the Blood pages.

1. Drag a centre, or click **↑ Earlier** or **↓ Later**. Each move saves at once, and each moved centre becomes a change.
2. Publish.

Click a centre to edit it, or click **New centre**. A new centre goes last. Each centre has English and Burmese fields; an empty Burmese field uses the English value.

## Contacts and the vCard

Since 7 December 2026, one list holds your contact details. The CV PDFs, the About page data, the protected document page, the vCard (`/general/hteza.vcf`) and the Contact tile read it. Open **Settings → Contacts**.

| Section | What it holds |
|---|---|
| Identity | Name, nickname, gender, profile photo, job title, department, faculty, affiliation. One of each. |
| Contact list | Entries of 5 types: email, phone, fax, address, link. Each row shows an icon, the label ("Work", "Personal", "ORCID"), the value and 4 chips: **CV**, **About**, **vCard**, **Tile**. A solid chip means the place shows the entry; a dashed chip means it does not. |
| Where each shows | One row per place: Full CV, One-page CV, About page, vCard, Contact tile. Each row has a summary line. Select a row to open its pickers. |

Each place stores the entry, not the text. When you change a value, every place that shows the entry changes at the next publish.

For a move on a set date, add a dated role (see "Dated roles" below). The site then changes the job and the picks on that date.

One order holds for every place. A place shows its entries in the order of the list, not in the order that you picked them.

### Change a contact detail

1. Open **Settings → Contacts**.
2. Select the entry in **Contact list**. Its fields open under it.
3. Type the new value.
4. Publish.

### Add an entry and show it

1. Under the list, select **+ Email**, **+ Phone**, **+ Fax**, **+ Address** or **+ Link**.
2. Select the label in the dropdown, or **Custom…** to type one. Type the value.
3. Select a chip (**CV**, **About**, **vCard**, **Tile**) to show the entry there. Select it again to hide it.
4. Publish.

The **CV** chip sets the full CV. The CVs and the About page show one email and one phone: a chip on another email moves the place to that email. An address and a fax have no CV or About chip.

To move an entry, drag the ⋮⋮ handle. With the keyboard, go to the row and press **Alt+↑** or **Alt+↓**. The ⋯ menu has **Move to top** and **Remove**. **Remove** asks first.

### Dated roles

A dated role changes your job and your picks on a set date, with no work on that day (since 18 December 2026). Example: a new job title, a new affiliation and a new work email from 19 January 2027.

| Part | What it holds |
|---|---|
| ID | A short name, for example `ntnu`. |
| Start date | YYYY-MM-DD. The role starts at midnight where you are based on that day (**Based in**). |
| Identity | Only the fields that change: job title, affiliation, department, faculty. An empty value clears the field. |
| Picks | Only the parts that change, per place: Full CV, One-page CV, About page, vCard, Contact tile. A place keeps the parts that the role does not name. |

The CVs, the About page data, the vCard, the Contact tile and the Name tile role line show the role from its start date. Before that date, they show your saved values.

1. Add the new entries (for example the new work email) to **Contact list** now. Do not select a chip for them: no place shows an entry that no pick names.
2. Make the role on the command line. The default is a dry run:

   ```
   site profile dated set ntnu --from 2027-01-19 --identity "job_title=PhD Candidate"      --identity "affiliation=Norwegian University of Science and Technology"      --pick tile.email=<new email ID> --pick tile.phone= --pick tile.address= --pick about.email=<new email ID>
   ```

   Check the output, then run it again with `--write`. You can also type the role in **Advanced** (the `dated` list of the profile).
3. Check the site on the start date: `site profile dated list --at 2027-01-19`.
4. Publish.
5. On the Name tile, type the role line as `{Job title}, {Affiliation}`. The tile then shows the profile values of each date.

**Settings → Contacts** shows each role under **Dated roles** (read-only): the date, **Applies now** or **Coming up**, the changes and the problems. The board preview shows the roles on the board's date. In the tile settings of a Contact tile, keep all entries ticked, or tick the new entries too: a tile shows only the entries that it ticks.

On the start date, the scheduled publish timer (every 5 minutes) rebuilds the live release once from the published content. Nothing that you did not publish goes live. fib must be on at that time.

### Phone and fax numbers

Type the number in any form: "(+66) 0-2201-0833", "02-201-0833" or "+66 2 201 0833". Under the field, the app shows how it reads the number, for example "✓ +66 2 201 0833 · Thailand · landline · dials as +6622010833". A number without a country code gets the country of **Based in** (now Thailand).

| Stored | Example | Used for |
|---|---|---|
| value | `+6622010833` | The `tel:` link |
| display | `+66 2 201 0833` | The text on the CVs, the vCard and the tile |

A number that the app cannot read shows a red message, and the app does not save until you fix it. The phone check loads only when you open a phone or fax entry. The public site does not load it.

A row with "open to check the number" holds a number from before 7 December 2026. Open it once, check the line under the field, and type the number again if the line is wrong. `site profile migrate-ui` does this for all entries at once.

### One-page CV

The One-page CV row has **Same as the full CV** (on by default). Untick it to choose its own email, phone and links.

The one-page CV shows only the first two Experience rows in CV order: the next job and the current job, or the current job and the last one after a move. The full CV and /cv/ show every row.

### Link entries

The site makes the link address from the value. An ORCID iD or a Google Scholar ID with the label "ORCID" or "Google Scholar" becomes its profile link. A value such as `htunteza.com` gets `https://`. Type a link address only when the site must link somewhere else.

On the CVs, a link whose value is a web address shows the value ("htunteza.com"). Another link shows its label first ("ORCID 0000-…"), on the second contact line.

### Address entries

An address has 7 fields: **Floor or room**, **Building**, **Street**, **District**, **City**, **Postcode** and **Country**. The site joins them in one line: "4th Floor, Sukho Place Building, Sukhothai Road, Dusit, Bangkok 10300, Thailand".

| vCard ADR part | Field |
|---|---|
| PO box | (empty) |
| Extended address | Floor or room, Building |
| Street | Street |
| Locality | District; City when the district is empty |
| Region | City when the district is set |
| Postal code | Postcode |
| Country | Country |

### The vCard photo

The vCard shows the profile photo, or another image that you select.

1. Under **Where each shows**, open the **vCard** row. Select **Choose from Media**, or **Upload image**.
2. Move the square on the image. Drag it, or use the arrow keys (Shift moves further).
3. Change the size with **Size**, or with the + and − keys.
4. Check the round preview. Phones show contact photos in a circle.
5. Publish.

**Reset** goes back to the centred square. **Use profile photo** removes the selected image. The publish crops the saved square and makes a 256 px JPEG photo of about 10 to 15 KB.

### The Contact tile

The Contact tile (since 7 December 2026) shows your email, phone, address and links on the home page. It reads the published contacts, so a publish after a change in **Settings → Contacts** updates every Contact tile.

1. Open **Settings → Contacts**. Under **Where each shows**, open **Contact tile**.
2. Select one **Email**, one **Phone** and one **Address**, or **None**.
3. Tick the **Links** to show. They show in the order of the list.
4. On the **Board**, add the tile: **+ Add tile**, then **Contact** (group Personal). It has 4 sizes: small, wide, tall and large.
5. In the tile settings, untick under **Shows** what this tile leaves out. A small tile can show only the email, for example.
6. Publish.

The **Tile** chip of a row is a shortcut. On an email, phone or address it replaces the tile's one entry of that type. On a link it adds or removes the link.

| Tile box | Layout |
|---|---|
| One item | One large value with its label |
| Short and narrow | Labels on the left, values on one edge |
| Short and wide (2 board columns or more) | The first value large; then phone and link side by side; the address on its own line |
| Tall or large | Labels on the left (over the values on a narrow tile), larger type |
| Small square on the phone | Word buttons: email, call, map, web |

Each value is a link: the email opens a new mail, the phone calls, and a link opens its page. The address opens a small menu: Google Maps, Apple Maps, OpenStreetMap and **Copy address**. On an iPhone, iPad or Mac, Apple Maps comes first. The menu loads only when a visitor uses the address, so it costs the home page nothing. Without JavaScript, the address opens the OpenStreetMap search. The email never gets cut: it breaks after the "@" when the tile is narrow. A short tile shows 5 items and "+N more" at the end of the label line. On a short wide tile, the three items after the email share one row, for example phone, web and book. A link with a label that starts with "Book" (for example "Book a meeting") shows the field name "book". An address has a **Floor or room** field. Only the full address on a large tile shows it; smaller tiles show the building, district and city, or only the district and city. Copy address, the map search and the vCard include it. On a small square tile, each entry is a square with a symbol: envelope (email), handset (phone), pin (address), globe (web) and calendar (book).

The label is "Contact me". Type another one in the tile's **Label** field.

To move an older tile pick (a list of entries, before 7 December 2026) to the new form, run `site profile migrate-tile` (a dry run), then `site profile migrate-tile --write` (a change to publish). The Settings tab also saves the new form when you change a contact.

### Warnings

A place that shows a removed entry gets a warning under the form. The site skips that entry. **Remove missing picks** clears these picks. A vCard photo that is not in Media also gets a warning; the vCard then has no photo. The publish log shows the vCard photo and its size.

## Set up the About timeline

The About page shows a timeline beside the text. The site makes it from the section headings (`##`) of the About body. A heading of the form "Place, years" (for example "Yangon, 2012–2019", or in Burmese "ရန်ကုန်၊ ၂၀၁၂–၂၀၁၉") is a stop. The Next stop tile adds the last stop. The **Timeline** section of the About page editor changes this automatic look.

1. Click **Pages** in the menu, then **About** (or its Burmese version).
2. Open the **Timeline** section under the body. It has one row for each `##` heading, in page order, and one row for the Next stop tile.
3. Set or clear **Show** to show or hide a stop.
4. Type a **Sup label** (the small yellow line), a **Label** (the place) or a **Sub label** (the line below).
5. Click **Choose** beside **Duck** and pick a duck for the section.
6. Look at the preview beside the rows, then publish.

| Field | Empty value | Where the site shows it |
|---|---|---|
| Show | "Place, years" headings and the Next stop: on. Other headings: off. | The stop in the timeline |
| Sup label | The years, or the Next stop date | Above the place, yellow, in mono type |
| Label | The place, or the heading text | The link to the section |
| Sub label | "Next stop" on the Next stop row, else nothing | Under the place |
| Duck | **Automatic**: the duck that the section words choose (for example Dentist) | Desktop: the panel duck when the section is in view. Phone: the duck of the place now, which is the last "Place, years" section before the Next stop. A hidden line does not change the place now. |

Empty fields keep the automatic text. The grey placeholder in each field shows that text. The app stores the text without spaces at the start and the end. A field with only spaces counts as empty. An untouched page looks as before.

The rows follow the body in the editor, not the published body. The rows update one second after you stop typing in the body. Click **Rescan headings** to update them at once. A new heading gets a new row with the automatic values. You do not need to save or publish first.

A row whose heading is no longer in the body shows "Missing heading". This row does nothing. Click **Remove** to delete them.

A changed heading text also changes its id, so its old settings show as "Missing heading". When one new heading came in with the same scan, the row also has a **Move row to "<new heading>"** button. Click it to give the settings to the new heading.

When two headings have the same text, the second gets the id `<id>-2`. Both rows then say "Heading used 2 times. The row follows the position." Settings stay with the place in the order, not with the text.

The Next stop row comes from the Next stop tile in Home. Its place and date change there. The row has no duck, because the Next stop has no section on the page. The tile has its own duck option.

When a "Place, years" heading names the Next stop's place, that heading shows the Next stop: the tile's date and the "Next stop" line. With two such headings, the last one does. The heading's row then edits that stop. If you hide that heading, the Next stop shows as its own line. If you hide the Next stop row, the heading shows as a plain stop. When the Next stop tile shows no stop, saved Next stop settings show as "Next stop row (no Next stop now)". If the tiles cannot load, the section says so and leaves the Next stop settings alone.

The settings are part of the page record (`data.timeline`). Publish, History and Discard work for them as for the body. The English and the Burmese About pages have their own settings.

## Media library

**Media** (`#/media`) lists every file that the site serves from PocketBase.

| Source | Public address | Examples |
|---|---|---|
| `files` records | The record's path | Work PDFs, icons, CV PDFs, the mascot |
| Post images (`posts.images`) | Next to the post: `<post address><stored name>` | Figures and photos in posts |
| Page images (`pages.images`) | Next to the page: `/blood/<stored name>` | Blood gallery photos and thumbnails |

Each item shows a thumbnail (images), the size, the public path, the status and **Used by**. **Used by** names each record that uses the file. Such a record can be a work PDF, a post body or cover, a gallery photo, a tile, a link or a redirect. A work in **Used by** links to that work. "(live)" means only the published version uses it. Paths outside `/docs/` are built into the site's pages (icons, manifest, CV, mascot), so they show **Site code**.

1. Type words in **Search**: a file name, a path, or the title of a record that uses the file.
2. Click **Filters (n)**. Pick a **Type** (image, PDF, other), an **Owner** (post, work, page, site) or a **Status**. **Not used** lists the files that nothing uses.
3. Click **Grid** or **List**.

The search and the filters cover every file and are in the address, for example `#/media?type=pdf&status=unused`. The screen shows 40 files at a time. Click **Show N more** or **Show all** for the rest.

On a phone, Media is a compact list: thumbnail, name, kind, size and the first "used by". The actions are behind the **⋯** button.

### Actions

| Action | What it does |
|---|---|
| **Replace** | A `files` record keeps its public path. The new content becomes live when you publish. A post image or gallery photo gets a new WebP file and a new thumbnail. The post body, the cover or the gallery photo then points at the new file. The old file stays, as **Not used**, so **Discard** can go back. |
| **Delete** | Always asks first. The dialog names the file, its path and where it is stored. A file in use cannot be deleted: the dialog lists its users. A `files` record becomes Leaving (a New record is deleted). A post or page image leaves PocketBase at once; the live site keeps its copy until Publish. |
| **Copy address** | Copies the address. |
| **Copy Markdown** | Copies a Markdown image or link for the file. |
| **Open** | Opens the stored file in a new tab. A Leaving image opens on the site. |
| **Upload file** | Stores a new `files` record (New) at the path that you type, `/docs/<file name>` by default. |

A deleted post or page image cannot come back with **Discard**: PocketBase no longer has its bytes. Until you publish, a rebuild copies such files from the live release (`HTB_LIVE_RELEASE`), so the live site never loses them.

## Upload images

Every image upload uses the same steps: **Upload cover**, **Upload photos** on the Blood page, and **Replace** in the media library. Images in a post's text ask for the alt text under the text instead (see "Write a post").

1. Pick the image. A file larger than 15 MB is refused with a message.
2. Type the alt text. Say what the image shows. The app suggests a text from the file name; click **Use and edit** to take it, then correct it.
3. Click **Insert** (or **Use as cover**, **Add to gallery**). The button stays off while the alt text is empty.
4. Wait for the progress bar. The browser turns the image upright (EXIF orientation). It scales the image to at most 2,000 px on the long side. It saves the image as WebP (quality 0.82). Gallery photos also get a 480 px thumbnail.

**Replace** keeps the alt text of the image, so it does not ask for it.

## Forms: sections, required fields and dates

Long forms fold into named sections. The browser keeps each section open or folded. A field error opens its section.

| Form | Sections |
|---|---|
| Post side panel | Save line, actions, **Publish at**, **Summary and tile** (open), **Cover image** (open), **Address and publishing** (folded), **History** |
| Work | **Content** (type, title, venue, date, authors, abstract), **Identifiers and links**, **PDF**, **Address and tile**, **Facts**, **Topics**. A new work shows **Identifiers and links** first. |

A "required" mark shows on each required field. The app makes a new record only when its required fields have values.

| Form | Required fields |
|---|---|
| Post | Title, Address, Cover alt text |
| Work | Title, Address |
| Page | Title |
| Person | Name, ID |
| CV entry | The main field of the section |
| Institution | Name, ID |
| Blood centre | Name |

Dates show as day-month-year ("3 Dec 2026") next to the date picker.

## Write a post

1. Click **Posts** in the menu, or press **c** on any screen (not while you type in a field).
2. Click **New post**. The title field has the focus.
3. Type the title, then press **Enter** to go to the text. The app makes the address from the date and the title. The post now exists and is New.
4. Write the text in Markdown. The status line above the text shows the save time and **Undo**. It also counts the words and the minutes to read.
5. Click the **Preview** tab to see the page as the site shows it. Click **Edit** to go back.
6. In **Summary and tile**, fill in the **Summary**, and pick the **Type**.
7. In **Cover image**, pick a cover from the post's images, or click **Upload cover**. A picked image brings the alt text that the text gives it.
8. Check the **Cover alt text**. A cover without it does not save.

### The text editor

The text editor has two forms. **Rich** shows the Markdown styled as you type: headings larger, bold text bold, links coloured, the marks pale. **Plain** is a simple text box. Both have the same keys, menus and image uploads.

| Setting **Editor on this device** | Editor |
|---|---|
| Automatic (default) | Plain for Burmese text on a phone or tablet; Rich everywhere else |
| Rich | Rich |
| Plain | Plain |

The setting is in the post editor's side panel, in **Editor on this device**. Each browser keeps its own choice. Automatic uses Plain for Burmese on an iPhone, iPad or Android device, because the Burmese keyboard there works only in a text box.

| Key | What it does |
|---|---|
| **Ctrl+B** / **Cmd+B** | Bold: `**text**`. Press again to take it off. |
| **Ctrl+I** / **Cmd+I** | Italic: `*text*` |
| **Ctrl+K** / **Cmd+K** | Link: `[text](https://)` with the address selected, so you can paste it |
| **Tab** / **Shift+Tab** in a list | Indent or outdent the list item |
| **Esc**, then **Tab** | Leave the text (Tab alone indents in a list) |
| **Ctrl+Z** / **Cmd+Z** | Undo your last typing in the text |
| **Ctrl+S** / **Cmd+S** | Save now |
| **Ctrl+Shift+V** | Paste as plain text: a URL stays a URL |

**Undo** on the status line goes back one save of the whole post. **Ctrl+Z** in the text undoes typing only.

The toolbar has **B**, **I**, **Link**, **Image** and **/**.

### Paste links

1. Select some words in the text.
2. Paste a web address. The words become a link: `[words](https://…)`.

A web address pasted on an empty line becomes a link too. An address of one of your posts gets the post's title as its text. Pasted text loses its zero-width spaces (U+200B); the site puts its own between Burmese syllables.

### Insert a block with "/"

1. Start an empty line.
2. Type **/**. A menu opens. You can also click the **/** button.
3. Type a few letters to filter the menu, for example `/tab`.
4. Press the arrow keys to choose, then **Enter**. Press **Esc** to close the menu.

| Item | What it inserts |
|---|---|
| Heading | `## Heading` |
| Image | Opens the file picker; the image uploads at the line |
| Gallery | `:::gallery{match="*"}` with all the post's images |
| Figure | A numbered figure with a caption |
| Pull quote | `:::pull` quote block |
| Math block | `$$ … $$`; it also turns on **Math** for the post |
| Mermaid | A diagram from text |
| Table | A table with two columns |
| YouTube | `::youtube{id="VIDEO_ID"}` |
| Link a work | Search your works by title, DOI or PubMed ID; inserts `[title](/works/…/)` |
| Link a post | Search your posts by title or address; inserts `[title](/posts/…/)` |

### Add images to the text

1. Paste an image, drag it onto the text, click **Image**, or choose **/** **Image**.
2. The text gets an "Uploading…" line at that place: `![Uploading…](pending-1)`. You can go on typing.
3. Under the text, type the alt text for the image. Say what the image shows. Click **Set**. You can do this before or after the upload ends.
4. When the upload ends, the line becomes `![alt text](stored name)`.

The browser turns the image upright and scales it to at most 2,000 px on the long side. It saves the image as WebP and drops the camera data (EXIF, GPS). If the upload fails, the "Uploading…" line goes and a message says why. If you leave the post while an image uploads, the app asks first. **Publish** warns while an upload runs, and about a post that still has an "Uploading…" line.

### Math and Mermaid

Mermaid diagrams need no setting: a post with a ` ```mermaid ` code block loads the diagram script by itself. Math needs the **Math** setting, because a dollar sign is often a price. When the text has math (`$$…$$`, or `$x$` with no space inside the dollars), a note under the toolbar offers **Show math**. The **/** **Math block** item also turns it on. To turn it off, untick **Show math ($…$) as formulas** in **Address and publishing**.

### Word count and reading time

The status line counts words for English and syllables for Burmese, by the rule that the site uses for Burmese line breaks. The minutes are the same as on the post page: 213 words or 300 Burmese syllables a minute, rounded up.

The site uses the cover as the post's link preview image (`og:image`, with the cover alt text as `og:image:alt`). A post without a cover uses the site image. On the Board, a Posts tile shows a small cover image next to a post's title where the entry is wide enough (desktop).

## Preview a page

Desktop editors of posts, works and pages have two tabs: **Edit** and **Preview**. The preview is the real site page, built from the form.

1. Click **Preview**.
2. Click **Make preview**. The waiting save runs first. The build takes about 2.5 seconds.
3. Read the page at **Phone** (390 px) and **Desktop** (1440 px), side by side.
4. Click **Open in a new tab** to see one width full size.
5. After more changes, click **Update preview**.

| Fact | Detail |
|---|---|
| Live site | Nothing is published. |
| Address | `/api/preview/<32-character token>/…`. Only the newest preview exists, for 30 minutes. Search engines do not index it, and it runs sandboxed. |
| One at a time | The server builds one preview at a time. It says "busy" when another preview or a publish runs. A publish waits up to 30 seconds for a preview. |
| Live tiles | Script links (`now.json`, tile data) point at the admin address, so live tiles can show empty. |
| Phone | A note says that the preview needs a wide screen. The post editor keeps its quick Markdown preview. |
| Language off | A preview of a Burmese post or page works while the Burmese site is off. The preview turns the record's language on for itself. |

## Publish at a set time

Posts and works have **Publish at** in the side panel.

1. Make a change to the post or the work. A Live record with nothing waiting cannot get a time.
2. Under **Publish at**, pick the day and the time in Bangkok time. A time in the past is refused.
3. Read the note, for example "Scheduled for 14:05, 5 Dec 2026 (Bangkok)."

Click **Clear** to remove the time. The app stores the time in UTC. Station and the Publish screen list the scheduled records.

| Part | Detail |
|---|---|
| Timer | `htb-schedule.timer` runs `site schedule run` every 5 minutes. |
| Run | Publishes only the due records (`--only`), then clears **Publish at**. |
| Another publish runs | The run waits for the next tick. |
| Failure | **Publish at** stays. The timer tries that record again after 1 hour. The error is in the publish history. |
| CLI | `site schedule list`, `site schedule run --dry-run` |
| Logs | `journalctl --user -u htb-schedule` |

## Add a work from a DOI or a PubMed ID

**Identifiers and links** in the work form holds the DOI and the PubMed ID. Both are optional. In a new work this section comes first, above **Content**.

1. Click **Works** in the menu.
2. Click **New work**.
3. Paste the DOI, for example `10.5646/ch.2026.32.e5`, or the PubMed ID, for example `41660672`. A pasted link (`https://doi.org/…` or a PubMed page) also works: the app keeps only the identifier.
4. Click **Fill from DOI** or **Fill from PubMed ID**. The app fills in the title, authors, journal, date and abstract. A DOI fill also fills an empty PubMed ID when PubMed has the paper. A PubMed fill also fills the DOI and writes the journal name as Crossref has it. It takes the electronic publication date when PubMed has one.
5. Check the author rows (see "Pick authors and their affiliations").
6. Check the other fields. Add a short title, the facts and a PDF if you have them (see "The work PDF").

The app matches each author with a person in **People** (ORCID first, then the name, also from initials). It makes the new people when the work saves, in one request. Some actions leave new people that no work uses. The app deletes them when you **Undo** the fill, fill again with other authors, discard the changes or delete the New work.

A fill never replaces a field that you typed. When the found value differs, the form asks "Replace title?" (or journal, date, DOI, authors). Click **Replace …** to take the found value, or **Keep mine** to keep yours.

Click **Open** next to a field to check the identifier in a new tab.

## The work PDF

The **PDF** section shows the current file: its name, its size and **Open**. Each action takes effect at once.

| You click | What happens |
|---|---|
| **Upload PDF** (no PDF yet) | The app uploads the file to `/docs/<file name>` as a New record. When another work or file already has that name, the app stores it as `/docs/<the work's address name>.pdf` (with `-2` if needed) and says so in the message. |
| **Replace** | The new content goes to the same public path. A note warns when the new file has another name; the public path stays. |
| **Remove** | The work has no PDF. The file record leaves the site when you publish, unless another record still uses it. |
| **Open in Media** | Opens Media, searched for this file. |

The app checks that the picked file starts with `%PDF-`. Another file type is refused with a message. **Open in Media** in the work editor also opens Media.

## Add a paper before its DOI is live

Some papers get a DOI or a PubMed ID only weeks after acceptance. You can publish the work without them.

1. Fill in the title, authors, journal and date by hand. Leave **DOI** and **PubMed ID** empty.
2. Publish as usual. The Publish screen shows no warning for a missing DOI.
3. When the DOI is live, open the work and paste the DOI.
4. Click **Open** to check it.
5. Publish.

| Part of the work page | Without DOI | With DOI |
|---|---|---|
| **Read at the publisher** button | Hidden | Shown |
| **Cite** button and panel | Hidden | Shown |
| Cited by box and list, citation count | Hidden | Shown after the next build |
| **PubMed** button | Shown when the PubMed ID is set | Shown when the PubMed ID is set |

The Works list marks papers that miss an identifier with **no DOI yet** or **no PMID**. A malformed value shows **check DOI** or **check PMID**, and the Publish screen lists it as a warning.

## Edit the links of a work

The links list the other buttons of the work page: PDF mirror, poster, slides, and other links with your own label (for example "code"). PubMed and the publisher link are not links here; they come from the PubMed ID and DOI fields.

1. Click **Add link**.
2. Pick the **Type**. For **Other**, type a label.
3. Type the **Link**: a full link (`https://…`) or an address (`/docs/poster.pdf`).
4. Click **↑** or **↓** to change the order, or **Remove** to delete a link.

Every work has its own page, also talks, posters and reports. The form has no "Render a page" box.

## Pick authors and their affiliations

A work has one author row per person. A person can have more than one affiliation, for example two universities. Each row shows a checkbox for every affiliation of that person. Tick the affiliations that this paper lists for that person.

| Mark on a row | Meaning | What to do |
|---|---|---|
| **Review** | The app matched the person or the affiliation by similar words, or it made a new person or affiliation from the DOI record. | Compare the row with the paper. |
| **Choose affiliation** | The DOI record has no affiliation for this author. | Tick the right affiliation. |
| Red note "No affiliation ticked" | No box is ticked. | Tick one, or leave it for a preprint that has none. The work still saves; Publish lists it as a warning. |

To change the author list:

1. To add a person, type a name in **Add author** and click the person. The list shows each person once.
2. If nobody matches, click **New person**. Type the name and, if you know it, the ORCID. Click **Add person**.
3. To add an affiliation to a person, click **+ New affiliation** in that row. Type the text. The app makes a short ID from the text; you can change the ID. Click **Add affiliation**.
4. To change the order, drag a row (desktop) or click **↑ Earlier** or **↓ Later** (phone).
5. Tick **Highlight** for your own name. The app ticks it by default for your own record.

New people and new affiliations are stored with the work, as changes.

## Forms for every content type

Every content type has a form. Each form has the same safety as the post editor. It has autosave with **Undo**, the local copy, the exit guard, **Ctrl+S**, the sign-in dialog, the conflict check and **History**.

| Menu item | Address | What it edits |
|---|---|---|
| **Pages** | `#/pages` | About, Blood, Credits, CV page, Works and Posts pages, the `/general/` documents, each with its Burmese twin under it |
| **Pages** → Blood page | `#/pages/blood`, `#/pages/centre/<id>` | Blood page fields, gallery, donation centres |
| **CV** | `#/cv` | CV entries by section: Research interests, Education, Experience, Projects, Skills, Awards, Additional experience |
| **People** | `#/people` | People (name, ORCID, "this is me", affiliations), **Merge into…** |
| **People** → Institutions | `#/people/institutions` | Institution name, ID, country, logo fit, logo notes |
| **Settings** | `#/settings`, `#/settings/<tab>` | Eleven tabs (see "Edit the site settings") |
| **Advanced** | `#/text` | Any record as YAML: the fields that no form shows |

A form shows the keys it does not know as read-only text and keeps them as they are. Click **Edit in Advanced** in a form to edit every field of that record as text. In **Advanced**, click **Open as a form** to go back.

### Edit the CV

1. Click **CV** in the menu.
2. Click an entry, or click **Add to <section>**.
3. Fill in the fields of the section. The **Preview** in the side panel shows the entry as the CV page shows it.
4. For a bullet with links, click **Add link** under the bullet.
5. Type the link text and the address.

In an Experience entry, **Department or unit** holds the department, for example "Department of Clinical Epidemiology and Biostatistics". It is not a city.

An Education or Experience entry can link to its PIN document page (since 8 December 2026):

| Field | What to type | Where it shows |
|---|---|---|
| **Proof page** | The address of a PIN document page, for example `/general/msc-transcript/` | A small text link after the row on /cv/, in both CV PDFs and in the Markdown CV |
| **Proof link text** | "Transcript" or "Certificate" | The text of that link. Empty: "Transcript" for a transcript page, else "Certificate" |

The PIN still protects the document. The link only makes the page easy to find.

To change the order in a section, go back to the CV list. Drag an entry, or click **↑ Earlier** or **↓ Later**. The order saves automatically, as in every other list. **Undo** puts the old order back. Each moved entry becomes a change. Research interests show in the CV PDF, not on the CV page.

### Edit a person and merge duplicates

1. Click **People** in the menu.
2. Type a name, an ID or an ORCID iD in **Search**.
3. Click the person.
4. Change the name, the ORCID iD or the affiliations. The app checks the ORCID check digit; **Open the ORCID page** opens it.

The side panel says **Used in N works**. An affiliation that a work ticks keeps its ID and cannot be removed. A new affiliation gets an ID from its text.

To merge a duplicate person:

1. Open the duplicate and click **Merge into…**.
2. Type the name of the person to keep and click it.
3. Check the affiliation mapping. Each affiliation goes to an affiliation of the kept person, or is added to the kept person.
4. Read the list of works that change.
5. Click **Merge into <name>**.

The works then name the kept person, with the mapped affiliation IDs. A work that names both people gets one author row. The kept person gets the added affiliations, and the duplicate becomes Leaving. All of these are changes until you publish.

### Edit the site settings

**Settings** has ten tabs. Each tab has its own address. IELTS and GitHub are under **More ▾**. A red dot on a tab means that its stored data has a warning (for example a contact entry that needs a look).

| Tab | Address | Notes |
|---|---|---|
| Topics | `#/settings` | Topics shown first: three ordered lists (Conditions, Data sources, Methods). Each row shows how many works use the topic. The suggestion chips are the topics that the works use, most used first. |
| Profile | `#/settings/profile` | Based in, working hours, QS rankings on the CV. The CV place line takes the city and the country of Based in (the country of the time zone), so a move changes both on its date. The Burmese name of /mm/ is the title of the /mm/ page (**Pages**). |
| Contacts | `#/settings/contacts` | Identity, the contact list, and where each entry shows (see "Contacts and the vCard") |
| Ducks | `#/settings/ducks` | Which duck the Name tile shows on which days |
| Words | `#/settings/words` | Norwegian words for the Dagens ord tile |
| Watches | `#/settings/watches` | Watches for the Watch of the day tile |
| Redirects | `#/settings/redirects` | Old address → new address. Select a row to edit it. |
| Languages | `#/settings/languages` | Show or hide the Burmese pages and the exhibition. **Search** › **Search description** (at most 160 characters) is the home page text for search results and link previews, and the owner's description for search engines. Empty: the home page uses the Name tile line. |
| IELTS (More) | `#/settings/ielts` | One row per sitting, for example "Sitting 1 · 19 Jan 2019". A band is 0 to 9 in steps of 0.5; another value does not save. |
| GitHub (More) | `#/settings/github` | Typed fields from the stored data. |

Every tab uses the same parts:

| Part | How it works |
|---|---|
| Section | The title and a one-line reason on the left, the fields on the right. On a phone the two stack. |
| List | Drag the ⋮⋮ handle, or press **Alt+↑** / **Alt+↓**, to move a row. Select a row to edit it under the row. The ⋯ menu holds **Remove** (it asks first) and other rare actions. |
| Add | Type in the box and press **Enter** or **Add**. A "+ name" chip adds a suggestion. |
| Status bar | The save state of the tab. See "Your work is safe". |

IELTS holds the results for the IELTS tile; no IELTS tile is on the board now. GitHub lists the repositories for the GitHub tile and its feed. Keys without a form are in the folded **Other settings (read-only)**. Edit them in Advanced.

### The old Hugo data

The import from the Hugo site left data that no page read. On 8 December 2026 the owner decided that it goes. Two one-off CLI tools (`site cv from-profile` and `site profile drop-legacy`) moved the old home page roles and the PIN document links to the CV and removed the rest. The work is complete, and the tools were removed on 18 December 2026. Git history keeps them.

Each publish makes the vCard and the CV files, so the site keeps them without the stored files. The migration `1700000043_drop_legacy_fields.js` removes the fields `works.render`, `works.scholar`, `blood_centres.city` and `blood_centres.country` when PocketBase restarts. The `versions` history and the backup keep every old value.

### Add a redirect

1. Click **Settings**, then **Redirects**, then **New redirect**.
2. Type the old address, for example `/posts/old-name/`.
3. Type the new address: an address on the site, or a full link (`https://…`).
4. Pick 301 (moved for good) or 302 (moved for now).

The app does not save a new address that no page, post, work or file has. A note warns when the old address is a live page: after publish, its visitors go to the new address.

## Edit other text as YAML (Advanced)

1. Click **Advanced** in the menu.
2. Click the content type, for example **Pages** or **CV entries**.
3. Click a record.
4. Edit it as YAML. A long text field also has a **Markdown** tab, with **Write** and **Preview** tabs.

The YAML saves by itself. While the YAML has an error, nothing saves, and the error names the line. Click **Compare with live** to see what you changed. The site's code (layouts, styles, tile designs) is not in the admin.

## Publish

The Publish screen has two tabs: **Changes (N)** and **History**. **Changes** lists every change that is not live, and each change is ticked. The button names the count of ticked changes, for example **Publish 5 changes**.

1. Click **Publish** in the menu or the top bar.
2. Read the list of changes.
3. Untick a change that must wait for a later publish.
4. Click **Publish N changes**.
5. Wait about 15 seconds.

Sometimes the last publish failed and nothing changed since then: the same code commit, and the same changes with the same save times. An amber note above the button then says so. It names the check that failed. A retry would fail the same way, so fix that first. The button still works.

With all changes ticked, the app publishes everything. With some unticked, it publishes the ticked changes and the changes that they need. The unticked changes stay as they are. If a check fails, the screen names the check. The site stays as it was, and your changes stay stored.

| Control | What it does |
|---|---|
| **Tick all** / **Untick all** | Ticks or unticks every change. |
| **Discard (N)** | Lists the ticked changes and asks first ("You cannot undo this."). |
| **Discard** on a row | Discards that change, after a question. |
| **Scheduled** section | Lists the records with **Publish at**. |
| **Beta site only** | The publish goes to beta.htunteza.com only. The main site keeps its release (`site publish --beta-only`). Use it for a design change that you want to see first. |
| **Send to main site** | Shows when the main site is on (`HTB_MAIN_ENABLED`). It asks first, then puts the release that beta shows on htunteza.com, with no rebuild (`site promote`). |
| **What goes out (N)** | Opens the list of what the ticked changes make: pages and redirects, lists and tiles, the CV page, the CV PDFs and the Markdown CV, the vCard, the place file, the GitHub list, and the working hours copy to the data server. Each line says when it reaches visitors: at publish, within 10 minutes (working hours), or when you publish after the 6-hour collector (citations, the GitHub tile). **Per change** names the outputs of each change. The rules are in `admin/src/screens/Publish/outputs.ts`. |

### Two sites: beta and main

As of 2026-12-05 (crossover plan R8), a publish has two targets: beta.htunteza.com (Worker `htunteza-beta`) and htunteza.com (Worker `htunteza-main`).

1. The publish builds one release and runs the checks.
2. It makes the release live on beta.
3. Only when beta worked, it makes the same release live on the main site.

| Result | What it means |
|---|---|
| Published to the beta site and the main site. | Both uploads worked. |
| Published to the beta site. | Main was skipped: **Beta site only**, or the main site is off. |
| Published to the beta site only | Beta worked and the main upload failed. Your changes are published and live on beta. The main site keeps its release. Select **Send to main site** to try again. |
| Publish failed | Beta failed. Nothing changed on either site. Under each failed check: **What it means**, **What to do** and **Who fixes it** (you, an agent, or you and then an agent). |

| Failed check | What to do | Who fixes it |
|---|---|---|
| Publish already running (lock) | Wait one minute and publish again. Scheduled items try again by themselves. | You |
| Page weight | Untick the change that adds the weight and publish the rest. Or ask an agent to make the page lighter. A higher budget is your decision. | You or an agent |
| Synced sources (a warning, never a failure) | You can publish. Ask an agent to run the sync script that the warning names. | An agent |
| Publishing stopped before the end | Publish again. If it stops again, ask an agent to read the log. | You, then an agent |
| A code error (for example `KeyError`) | Ask an agent to fix it. The same error comes back until then. | An agent |

The main site needs the line `HTB_MAIN_ENABLED=1` in `~/.config/duck_station/web.env`. Without it, no publish, **Send to main site** or rollback reaches `htunteza-main`. The main domain moved to this site on 2026-12-05 (`ops/switch.md`).

`releases/current-beta` and `releases/current-main` name the release each site serves. `releases/current` follows beta: beta gets every publish first, and the records match its release.

On a phone, a floating **Publish (N)** button shows at the bottom right for 20 seconds after a deliberate change. A deliberate change is a pick, a click or an upload. Saves while you type do not show it. It hides while a field has the focus or the keyboard is open. The "Saved" message also moves away from the field that you type in.

### Changes that need each other

Some changes need another change, so the app ticks and unticks them together. Ticking a change ticks what it needs ("Needed by …"). Unticking a change unticks what needs it ("Unticked: it needs …").

| A change | Needs (when it is not live) |
|---|---|
| A tile with a successor | The successor tile, when it is New |
| A Featured paper tile | Its work, when it is New or Leaving |
| A work | Its PDF file record; a new researcher in its authors; a researcher edit that added an affiliation the work uses |
| A Burmese post | Its English post, when it is New |
| A post or work with a new address | The redirect from the old address (and the other way round) |

A removal that an unticked change still uses blocks the button, with a red note that names the change. Tick that change too, or untick the removal. The server checks the selection again, so an old browser tab cannot publish half a pair.

The **Warnings** box lists things to look at, for example a work author with no affiliation. Warnings never stop a publish.

### Publish progress

While a publish runs, the screen shows a progress box above the list of changes. It updates as soon as the server writes a step (PocketBase realtime). Without realtime, it updates about every 2 seconds.

| Part | Meaning |
|---|---|
| Bar and percent | How far the publish is. Each step's part of the bar is its measured time (`SECONDS` in `py/htb/publish/progress.py`). The slow steps (accessibility with the tile layout, the site build, the upload) take the largest part. The bar reaches 100% only when the publish worked. |
| Step name | The step that runs now, for example **Making the site** or **Checking accessibility**. |
| Time | The time since the start. After the end, it shows the total time. |
| **Log** | Click it to see the last 50 lines from the server, with the time of each line. |
| Red bar | The publish failed. The bar stops at the failed step, and **Failed at** names it. The check messages are under the bar. |

The publish runs these steps in order:

1. Collect the changes.
2. Build the CV PDFs.
3. Build the site.
4. Run the checks.
5. Upload to Cloudflare.
6. Save the published state.
7. Switch to the new release.

After the switch, the publish also deletes the removed records and notes it in the log.

| Time (2026-12-05) | Before | Now |
|---|---|---|
| Whole publish (median) | 34 s | about 15 s |
| Checks | 23 s | about 4 s |
| Upload step | 7 s | about 3 s (expected) |

The upload starts while the checks run. It sends the release to the Cloudflare Worker that serves `beta.htunteza.com` as a new version that is not live yet. Only new or changed files go up. When all checks pass, the upload step makes that version live. When the checks fail, the publish stops the upload, and the version never becomes live. When the early upload fails, the upload step sends the release again in the old way. If that upload also fails, the publish fails: the site stays as it was, and your changes stay saved. See "The sites on Cloudflare" below.

A publish builds at the start of the day (00:00 UTC) as its clock. So a publish with no new content gives the same bytes for the home page and the CV PDFs, and the upload skips them. The time-based tiles use that clock for their build-time state. These are Clock, Working hours, Daylight, Cities, Countdown, Next stop, the red dot, and the "now" stop of the About timeline. The browser shows the real state at once, so only a visitor without JavaScript sees the build state. The CV file date is the UTC date of the same clock. When a tile starts or ends between 00:00 UTC and now, the build uses the real time.

A rollback shows a progress bar in its dialog too: upload, then switch.

### Publish builds from committed code

A publish builds the site only from code that is in a git commit. Uncommitted code in the project folder never reaches the site.

| Step | What happens |
|---|---|
| Export | `site publish` copies the commit `HEAD` (`web/`, `ops/`, `py/`, `check_urls.py`, `url-inventory.txt`) into `var/build-src/<sha12>/` with `git archive`. |
| Run | The same command runs again from that copy. The Python pipeline, the Astro build and all checks use the copy. |
| Record | The log shows "Code: commit abc1234". The sha goes into the `publishes` row and into `releases/<stamp>/.commit`. |
| Note | When the project folder has uncommitted code, the log says "Uncommitted code changes were not included" and names the files. The publish continues. |

The same rule applies to the Publish page, `site publish --rebuild-only`, the **Publish at** timer and the **Preview** tab. A rollback uploads an old release folder, so it builds nothing.

For the operator:

1. Commit the code change.
2. Run `site publish --rebuild-only` to put the change on the site.

The copy symlinks `web/node_modules` from the project folder, so a dependency change needs `npm install` in `web/` and a commit of the lock file. The server keeps the newest 2 copies (about 4 MB each, without `node_modules`). It never deletes a copy that a running build uses.

### What Publish checks

The quick checks (old addresses, PDFs, Burmese line breaks, security headers, page weight) run first, in about a second. Then the tile layout check and the accessibility check run at the same time. Each opens several pages at once in its browser. The browsers load only from the local test server: remote covers and photos do not load. When the old-address check fails, the accessibility check does not run. When the tile layout check fails, the accessibility check stops. The log then says "skipped: urls failed first" or "skipped: layout failed first".

| Check | What it tests |
|---|---|
| Old addresses | Every address in the URL inventory still answers, or redirects. |
| Tile layout | The home board has no empty cell and no tile content that is taller than its tile, at 7 widths from 390 to 1920 px. |
| PDFs | Each work PDF that the site links is in the release. |
| Burmese line breaks | Every page with Burmese text breaks lines only between syllables. The check always runs: English pages carry Burmese text too, also while the Burmese site is off. When the Burmese site is on, the layout and accessibility checks also test the Burmese pages. This adds time: 12 to 15 s before the parallel checks (not measured again). |
| Accessibility | pa11y and axe test the home page, the Works list, one work, the Posts list, one post and the CV. They also test the Burmese home when it is on. Each page is tested at phone width (390 px) and at desktop width (1440 px). An error names the width, for example `390px /: ...`. |
| Security headers | The release has a `_headers` file with a Content-Security-Policy. |
| Page weight | The gzip size of the HTML, CSS and JS of each page, as `ops/page_weight.py` measures it. Limits: the home page 38 KB, the heaviest post 24 KB, any other page 25 KB. A failure names the page and the file with the budgets (`PAGE_BUDGETS` in `py/htb/publish/checks.py`). |

## Publish history and roll back

**History** (`#/publish?view=history`) lists the last 30 publishes and rollbacks.

| Column | Meaning |
|---|---|
| Time and result | When the run started; OK, failed or running. |
| Changes | How many records it published; **Changes** lists them. |
| Checks | How many checks passed, the failed checks, the warnings. |
| Release | The release folder; "live on the beta site", "live on the main site", "kept" or "deleted". A **Send to main site** row sent the beta release to the main site. |
| Code | "code: abc1234": the commit of the site code that the publish built from. |
| Progress log | The step log of the run. |

The server keeps the last 10 releases (`swap.KEEP`). **Roll back to this release** shows on each good publish whose release is still on disk and is not live.

1. Select **Roll back to this release**.
2. Read the dialog: it names the release and lists the published changes that leave the site.
3. Select **Yes, roll back**.

A rollback from History rolls back beta. It uploads the old build to the Cloudflare Worker, then points `releases/current-beta` and `releases/current` at it. To roll back the main site, run `site rollback <release> --target main` on the server (or `POST /api/rollback {"release": "…", "target": "main"}`). If the upload fails, nothing changes. Your content stays as it is. Publish again to return to the newest content. The run is a `publishes` row with `kind: rollback`. On the server: `site rollback <release>`. The endpoint is `POST /api/rollback {"release": "…"}`. A rollback waits while a publish runs.

## Discard a change

1. Click **Publish**.
2. Find the change in the list.
3. Click **Discard**.
4. Click **Yes, discard**.

Discard deletes a New record. For a Changed or Leaving record, discard puts back the live version. In an editor, **Discard changes** does the same, and **Delete** deletes a New record.

To discard several changes, keep them ticked and click **Discard (N)**. The app also ticks the changes that break without them, with the note "Breaks without" and the change's name. Read the list, then click **Yes, discard N**.

## Change a published address

A published address is locked. Click **Unlock** to change it. When the new address saves, the app adds a redirect from the old address to the new one.

## Live tile data (now.json)

As of 2026-12-03, a server job on the VPS fetches the live tile data and writes one read-only file, `now.json`. Cloudflare serves it public at `https://now.htunteza.com/now.json`, with no Access login. The tiles Listening, Watching, Reading, Photos and the random Unsplash Photo read only this file. The browser calls no outside API and holds no key.

```mermaid
flowchart LR
  K[Koito, then ListenBrainz] -->|every 5 min| F[now.py on the VPS]
  S[Simkl, AniList, Unsplash] -->|hourly| F
  W["feeds aurora/aurora.json (one verdict: NOAA Kp and solar wind, Open-Meteo cloud)"] -->|file read, every 15 min| F
  F -->|tmp file + rename| N[now.json on the VPS]
  N --> C[Caddy origin duck-now]
  C -->|Cloudflare tunnel| E[Cloudflare edge cache, now.htunteza.com]
  E --> T[home tiles in the browser]
  E -->|every 5 min, htb-now-mirror| M[fib var/now.json]
  M --> A[admin hooks, build, beta /now.json fallback]
```

| Part | Where |
|---|---|
| Fetcher | `py/htb/now.py`, run on the VPS as a standalone script (needs only `httpx`). Example: `python now.py --env secrets/web.env --file public/now.json --only listening`. fib runs no fetcher. |
| VPS folder | One folder holds `now.py`, a venv (httpx only), `secrets/web.env` (mode 600), `public/now.json`, the `Caddyfile` and `compose.yaml`. |
| Keys | `secrets/web.env` on the VPS holds a copy of three lines of fib `~/.config/duck_station/web.env`: `HTB_SIMKL_CLIENT_ID`, `HTB_SIMKL_TOKEN`, `HTB_UNSPLASH_KEY` |
| Timers (VPS) | `htb-now-listening.timer` (every 5 minutes), `htb-now-hourly.timer` (Watching, Reading, Photos, Top artist), `htb-now-aurora.timer` (aurora, every 15 minutes: reads `~/feeds/aurora/aurora.json`, which the feeds collector `aurora_cache.py` writes for the current place (from this `now.json`) at minutes 13-59/15; no own fetch and no own rule since 2026-12-11: the site copies the file's `likely`); logs `journalctl --user -u 'htb-now-*'` |
| Origin (VPS) | Container `duck-now` (Caddy) on a local port. Only `GET`/`HEAD /now.json`; other methods 405, other paths 404. Headers: `Content-Type: application/json`, `Cache-Control: public, max-age=60`, `Vary: Origin`, CORS for the site origins only. |
| Edge | Tunnel route `now.htunteza.com` with no Access app. Cache rule "now: cache now.json" (TTL from the origin). The WAF rule `70604afe` (shared with music) blocks every method except GET and HEAD. Response header rules "now: CORS allow" / "now: CORS strip" set `Access-Control-Allow-Origin` per request after the cache. Setup: `ops/oslo-now/expose_now.py`. |
| CORS origins | `https://beta.htunteza.com`, `https://htunteza.com` and `https://www.htunteza.com` (`SITE_ORIGINS` in `ops/oslo-now/expose_now.py`, and the `Caddyfile`). |
| fib copy | `htb-now-mirror.timer` (every 5 minutes, `ops/now_mirror.sh`) downloads the public file into `var/now.json`. The admin hook `GET /api/now` (also the source of the board's random Photos), the build and the beta's `/now.json` symlink read that copy. No key is used on fib. |
| URL setting | `HTB_NOW_URL=https://now.htunteza.com/now.json` in `web.env`. The build writes it on the board as `data-now`. The CSP `connect-src` lists `now.htunteza.com`. |
| Watch | The uptime monitor on the VPS checks that the public URL answers 200 and that the file is less than an hour old. |

Each section (`listening`, `watching`, `reading`, `photos`, `top_artists`, `aurora`) has `ok`, `fetched_at`, `tried_at` and `data`. When a source fails, the section keeps its last good `data` and `fetched_at`, and `ok` is false. The `aurora` section then also sets `likely` to false: a failed source never shows the aurora duck.

The `aurora` section (2026-12-05) tells the Name tile when the northern lights are likely in Trondheim. Three conditions there make `likely` true. The sun is below −12°, the Kp index is 3 or more, and the cloud cover is below 60 %. The site shows the aurora duck only while the section is `ok`, `likely` and at most an hour old. With no data, Listening shows "Quiet for now." and the cover tiles keep their profile link.

Since 6 December 2026 `now.json` is version 2 (plan `docs/plans/done/2026-12-06-weather-ducks.md`). The feeds run (every 10 minutes) and the aurora run fetch `https://htunteza.com/data/place.json` (Based in; `HTB_PLACE_URL` in `secrets/web.env` changes the address). They keep the last good copy in `cache/place.json`. When the fetch fails, they use that copy; with no copy, the starting value (Bangkok, then Trondheim from 19 January 2027).

| Section | Fields | Notes |
|---|---|---|
| `place` | `city`, `zone`, `lat`, `lon`, `since` | The current city: a move counts from midnight in the zone before it. `since` is the move date (`null` for the base). |
| `weather` | `city`, `t`, `cond`, `day`, `sunrise`, `sunset`, `wind` | Open-Meteo at the city's position. `t` in whole °C, `cond` one of clear, partly, cloudy, fog, rain, sleet, snow, storm, `day` true between sunrise and sunset, `wind` in m/s (no wind: no key). A city without a position: `ok` false. |
| `aurora` | as before, `place` is the current city | Only while the current city is at 55° N or more. Further south, the run removes the section and fetches nothing. |

`ops/now_mirror.sh` accepts any whole `version` of 1 or more.

The edge keeps one cached copy for every `Origin`. For this reason the CORS header comes from the edge rules, not from the cached copy. The fetch in `tiles-covers.js` uses `credentials: "same-origin"`, so the cross-origin request carries no cookie.

### Build feeds: openalex.json and github.json (2026-12-05)

Two more public files on `now.htunteza.com` are for the build only. The browser never reads them. A separate feeds job on the VPS writes them into the folder that `duck-now` serves.

| File | Writer (VPS cron) | Content | Readers |
|---|---|---|---|
| `/openalex.json` | `openalex_cache.py`, `17 */6 * * *` | The Glance `impact.json` payload plus `version`, `updated_at`, `author_id`, `years_all` (citations by the citing year) and `per_work` (per DOI, else OpenAlex id: `cited_by_count` and `by_year`) | Works pages, Works "most cited", Featured paper, Cited by, Citations by year; `GET /api/citations` |
| `/github.json` | `github_cache.py`, `47 */6 * * *` | Every public repo of your own accounts (`GITHUB_SELF`). The repos of other owners that Settings, GitHub lists. Your newest repo by push and by creation. Pushes per week for 12 weeks. | GitHub tile; `GET /api/github` |

1. The collector writes the same payload to its feeds file and to the folder that `duck-now` serves. Each write is atomic, with mode 644.
2. A failed run writes nothing. Both copies keep the last good data, and their age shows the failure.
3. `ops/now_mirror.sh` copies both files into fib `var/` every 5 minutes, next to `now.json`.
4. The build reads only `var/openalex.json` and `var/github.json`. It makes no OpenAlex or GitHub request.
5. The build warns when `openalex.json` is older than 2 days, or when a site DOI is not in it.

Repos of other owners (2026-12-05): `github.json` holds a repo of another owner (for example a CEB or co-author repo) only when Settings, GitHub lists it. Each publish writes the list to `htunteza.com/data/github-list.json` (marked noindex; no page loads it), and the collector reads that file at each run. A repo that you add in Settings thus needs three steps to show on the GitHub tile. These are the next publish, the next collector run (every 6 hours) and the publish after that.

For one release, a build without `var/openalex.json` reads the old cache `web/.cache/openalex.json` (read only). Since 2026-12-18 the list of citing papers on a work page also comes from `openalex.json` at build (`per_work.<doi>.citing`); the browser calls no OpenAlex API.

To change the fetcher or the origin:

1. Edit `py/htb/now.py` or a file in `ops/oslo-now/`. The repo is the only source; never edit the copies on the VPS.
2. Run `ops/oslo-now/deploy.sh` on fib. It copies the files, updates the venv, restarts `duck-now` and enables the timers.
3. Run `ops/oslo-now/deploy.sh --keys` after a key changes in fib `web.env`.

The old fib fetch timers and the `site now fetch` command were removed on 2026-12-03. The VPS is the only fetcher.

## The sites on Cloudflare

Two Cloudflare Workers serve the site from Cloudflare's edge. Since 2026-12-03, `htunteza-beta` serves `beta.htunteza.com`. Since 2026-12-05, `htunteza-main` serves `htunteza.com`. The site works when fib is off. fib stays the build and publish host: PocketBase, the admin and the checks run there. The VPS serves only `now.json`.

```mermaid
flowchart LR
  A[Admin: Publish] --> B[fib: build + checks]
  B --> C[fib: wrangler deploy]
  C --> D[Worker htunteza-beta]
  D --> E[beta.htunteza.com behind Access]
  C -->|beta worked| G[Worker htunteza-main]
  G --> H[htunteza.com]
  F[VPS: now.htunteza.com/now.json] --> E
  F --> H
```

| Part | Setting |
|---|---|
| Worker | `htunteza-beta`, static assets only (no script). Config `ops/wrangler.jsonc`: `not_found_handling: "404-page"`, `html_handling: "auto-trailing-slash"` |
| Rules | `_headers` (CSP and cache) and `_redirects` of the release; Cloudflare applies them |
| Not uploaded | `now.json` (each release gets a `.assetsignore`); the site reads `now.htunteza.com` |
| Domain | Custom domain `beta.htunteza.com`, attached once with `ops/attach_beta_domain.py` |
| `workers.dev` and preview URLs | Off, so the site has no address outside Access |
| Access | App `beta`: owner email or Pocket ID group `duck_station` |
| Token | `~/.config/duck_station/cloudflare.env` (mode 600, not in git): account token `duck-station-deploy`, Workers Scripts Write only. Made by `ops/cf_deploy_token.py`. The same file holds `CLOUDFLARE_ACCOUNT_ID`; the wrangler files carry no account id. |
| Upload log | `releases/logs/<release>.deploy.log` (beta), `releases/logs/<release>.deploy-main.log` (main) |
| Main site | Worker `htunteza-main`, config `ops/wrangler-main.jsonc` (same assets settings, `workers_dev` and preview URLs off, no Access). On while `web.env` has `HTB_MAIN_ENABLED=1`. The domain `htunteza.com` was attached on 2026-12-05 with `ops/attach_domain.py` (`ops/switch.md`). |
| Visit counting | Every page loads `/js/count-main-v2.js`. It adds the GoatCounter tag only when the address is `htunteza.com`, so beta, the archive and local copies never count |

The upload runs inside the publish or rollback job (`py/htb/publish/deploy.py`). The job reads the token from the file and gives it to wrangler in the environment, never on the command line. Network errors get two more tries, after 10 and 30 seconds. Other errors, for example a bad token, fail at once.

A failure after the upload (saving the published state) uploads the release before it again, so the site matches the records.

For a local test without an upload, add `--no-deploy` to `site publish` or `site rollback`. The site on Cloudflare then stays as it was.

To see the site:

| From | Address |
|---|---|
| Any browser, also a phone | `https://beta.htunteza.com/`, after the Access login |
| fib, a local copy | `ops/accept.sh` starts its own `wrangler dev` on `releases/current`; `ops/compare_beta.py [--target main]` on the target's release |

The local beta server (`htb-site.service`, `wrangler dev`) was removed on 2026-12-03. **View beta** in the admin always opens `beta.htunteza.com`. On the tailnet admin, the Media previews of files that only the live site has need an Access session in the same browser.

To compare the Worker with a local `wrangler dev` of the same release, run this on fib from the repository root:

```bash
PATH=~/.config/nvm/versions/node/v25.9.0/bin:$PATH python3 ops/compare_beta.py
```

The script adds a temporary Access service token for 2 hours and removes it at the end.

To replace the token:

1. Delete the token `duck-station-deploy` in the Cloudflare dashboard (Manage account, Account API tokens).
2. Delete `~/.config/duck_station/cloudflare.env`.
3. From the repository root, run `PATH=~/.config/nvm/versions/node/v25.9.0/bin:$PATH python3 ops/cf_deploy_token.py`.
4. Copy the new token to your secrets backup.

The script reads the account id from `CLOUDFLARE_ACCOUNT_ID` (the environment, or `~/.config/duck_station/infra.env`). It writes the id into the new `cloudflare.env`.

## Server jobs

As of 2026-12-03, every publish and rollback that the admin starts runs as its own systemd user unit, `htb-publish-<row id>`, in `agents.slice`. The unit is not part of `htb-pocketbase.service`, so a PocketBase restart does not stop a publish. The hook helper `pb/pb_hooks/jobs_lib.js` starts it with `systemd-run` at nice 19 and idle I/O priority.

| Question | Where to look |
|---|---|
| Which jobs run now | `systemctl --user list-units 'htb-publish-*' --all` |
| Start, end and exit code of one job | `journalctl --user -u htb-publish-<row id>` |
| The job output | `releases/logs/publish-<row id>.log` or `releases/logs/rollback-<row id>.log` |
| Who holds the publish lock | `releases/.lock` holds "<pid> <row id>" while a job holds it (`py/htb/publish/swap.py`) |

A finished unit unloads at once (`--collect`), so the pattern `-u 'htb-publish-*'` finds only running units. Use the row id for an old job.

A job can stop without finishing, for example after a reboot. The reaper then finishes its `publishes` row as failed, with the log line "stopped: the publish process ended without finishing". The reaper runs when a publish or rollback starts and when the Station loads (`GET /api/station`). It marks a row only when the row is older than 3 minutes and no live process holds the lock for that row.

The units on fib, installed by `ops/install.sh` (linked from `ops/`):

| Unit | What it does |
|---|---|
| `htb-pocketbase.service` | PocketBase: content store, admin, hooks |
| `htb-schedule.timer` | Every 5 minutes: `site schedule run` (scheduled publish) |
| `htb-backup.timer` | Nightly backup of PocketBase to Google Drive |
| `htb-now-mirror.timer` | Every 5 minutes: copy `now.htunteza.com/now.json` into `var/now.json` |
| `htb-resync.timer` | Nightly at 00:53 Bangkok: `ops/resync.sh` syncs new ducks, the saver and the house style, runs the fast tests and commits on main. It never publishes or pushes. The log is `~/Sandbox/logs/duck-resync-history.log` |
