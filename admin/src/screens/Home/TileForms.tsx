/**
 * Settings forms of the v3 tile types (owner request 2026-12-03, "OsloMet pass"):
 *
 *   PhotoForm    The two Photo types (split 2026-12-05, lib/photo-type.ts), Source per type
 *                (lib/tile-options PHOTO_SOURCES). My photo: this image (from the media library or
 *                a new upload: WebP pipeline, a Draft files record at /docs/home/) or a random
 *                portrait (engraved portrait art). Unsplash: one photo (a pasted photo link) or
 *                random from a profile (a pasted profile link, empty = the owner); each link is
 *                checked (lib/unsplash-pick unsplashLinkError) and not saved while wrong; Style: full bleed or instant photo (default instant for Unsplash);
 *                alt text or "Decorative", tint and tint strength (full bleed only), caption, caption link, focus
 *   TextForm     title, light-Markdown text (Ctrl/Cmd+B, I, K and paste-a-URL, useMdKeys), and behind
 *                "Add a link" the title link, text link and whole-tile link
 *                (each a path, https, mailto: or tel:; a tile link turns the others off), live line
 *                (works count + featured work, or newest post), Burmese title and text
 * (The Watching / Reading covers select, CoversView, went in tile templates step 3: the
 * generated View in SchemaForm.tsx replaces it.)
 *
 * Each form edits the inspector's settings through `set(key, value)`: undefined or ""
 * removes the key, except alt, where "" means decorative.
 */
import { useRef, useState } from "preact/hooks";
import { handlePasteText, insertLink, textareaAdapter, toggleMark, type BodyAdapter } from "../../writing/adapter";
import { badMdLinks, safeHref, textHref, textHrefError, textLinks, textParts, type TextFeed } from "@site/lib/text-tile";
import { cutWords } from "@site/lib/tiles";
import { Field, toast } from "../../ui";
import { ImageDialog } from "../../media/ImageDialog";
import { UNSPLASH_CAPTION, freeHomePath, imageFiles, photoMode, photoUrl, uploadTilePhoto } from "./photo";
import type { TileText } from "@site/lib/tile-i18n";
import { PHOTO_SOURCES, photoSource } from "@site/lib/tile-options";
import { unsplashLinkError, unsplashPhotoId, unsplashUser } from "@site/lib/unsplash-pick";
import { INK_LABELS, PORTRAIT_INKS, portraitInks } from "@site/lib/portraits";
import { Help } from "../../ui/Help";
import type { FileRec, TileRec, WorkRec } from "../../records";

type Settings = Record<string, unknown>;
type Set = (key: string, value: unknown) => void;
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));

// ------------------------------------------------------------------ Photo

export const FOCUS_PRESETS: [string, string][] = [["Top", "50% 20%"], ["Centre", "50% 50%"], ["Bottom", "50% 80%"]];
export const FOCUS_OK = /^[0-9.]+% [0-9.]+%$/;

export function PhotoForm(p: { type: string; colour?: string; settings: Settings; set: Set; files: FileRec[]; onUploaded: (rec: FileRec) => void; busy: boolean }) {
  const s = p.settings;
  const src = str(s.src);
  const [picking, setPicking] = useState(!src);
  const [file, setFile] = useState<File | null>(null);
  const images = imageFiles(p.files);
  const url = photoUrl(src, p.files);
  const decorative = s.alt === "";
  const focus = str(s.focus);
  const badFocus = focus !== "" && !FOCUS_OK.test(focus.trim());
  const kind = p.type === "Unsplash" ? "Unsplash" : "MyPhoto";
  const sources = PHOTO_SOURCES[kind];
  const { random, portrait, instant } = photoMode(s, kind);
  const source = photoSource(s, kind);
  const image = kind === "MyPhoto" && !portrait;
  const style = s.style === "instant" || s.style === "bleed" ? String(s.style) : "";

  return (
    <div class="tf-photo">
      <fieldset class="field tf-radios">
        <legend class="label">Source</legend>
        {sources.map((c) => (
          <label class="tf-check"><input type="radio" name="tf-source" value={c.value} checked={source === c.value} onChange={() => p.set("source", c.value || undefined)} /> {c.label}</label>
        ))}
        <p class="hint">{sources.find((c) => c.value === source)?.help}</p>
      </fieldset>

      {portrait && (() => {
        // only inks that read on this tile (WCAG 4.5); a stored ink that no longer reads shows as Automatic
        const inks = portraitInks(p.colour ?? "yellow", instant);
        const stored = str(s.ink);
        const ok = inks.includes(stored);
        return (
          <Field label="Ink" hint={stored && !ok
            ? `${INK_LABELS[stored] ?? stored} is hard to read on this colour. The site uses Automatic.`
            : "Automatic: navy on light tiles, white on navy. The list shows only inks that read well."}>
            {(id) => (
              <select id={id} class="input tf-ink" value={ok ? stored : ""} onChange={(e) => p.set("ink", (e.currentTarget as HTMLSelectElement).value || undefined)}>
                <option value="">Automatic</option>
                {inks.map((k) => <option value={k}>{INK_LABELS[k]} ({PORTRAIT_INKS[k]})</option>)}
              </select>
            )}
          </Field>
        );
      })()}

      {kind === "Unsplash" && (random
        ? <Field label="Unsplash profile" value={str(s.user_url)} onInput={(v) => p.set("user_url", v.trim() || undefined)} placeholder="https://unsplash.com/@finerbrighterlighter"
            hint="Empty: your photos. The site fetches them when you publish."
            error={unsplashLinkError("unsplash", s.user_url) ? `${unsplashLinkError("unsplash", s.user_url)} Not saved until it is fixed.` : undefined} />
        : <Field label="Photo link" value={str(s.photo_url)} onInput={(v) => p.set("photo_url", v.trim() || undefined)} placeholder="https://unsplash.com/photos/…"
            hint="The photo's Unsplash page. The site fetches it when you publish."
            error={unsplashLinkError("", s.photo_url) || undefined} />)}

      <Field label="Style" hint={instant ? "Instant photo: a print with a white frame and the caption below." : "Full bleed: the photo fills the whole tile."}>
        {(id) => (
          <select id={id} class="input tf-style" value={style} onChange={(e) => p.set("style", (e.currentTarget as HTMLSelectElement).value || undefined)}>
            <option value="">Default ({kind === "Unsplash" ? "Instant photo" : "Full bleed"})</option>
            <option value="bleed">Full bleed</option>
            <option value="instant">Instant photo</option>
          </select>
        )}
      </Field>

      {image && <>
      <div class="field" role="group" aria-labelledby="tf-img-label">
        <span class="label" id="tf-img-label">Image</span>
        {src ? (
          <div class="tf-current">
            {url ? <img src={url} alt="" class="tf-thumb" style={{ objectPosition: FOCUS_OK.test(focus) ? focus : "50% 50%" }} /> : <span class="tf-thumb tf-none" aria-hidden="true" />}
            <code>{src}</code>
          </div>
        ) : (
          <p class="hint">No image. The tile is blank until you pick one.</p>
        )}
        <div class="row">
          <button type="button" class="btn btn-quiet" aria-expanded={picking ? "true" : "false"} onClick={() => setPicking(!picking)}>
            {picking ? "Hide Media images" : "Choose from Media"}
          </button>
          <label class="btn btn-quiet tf-upload">
            Upload image
            <input type="file" accept="image/*" class="tf-file" aria-label="Upload image" disabled={p.busy}
              onChange={(e) => { const f = (e.currentTarget as HTMLInputElement).files?.[0]; if (f) setFile(f); (e.currentTarget as HTMLInputElement).value = ""; }} />
          </label>
        </div>
        {picking && (
          images.length ? (
            <ul class="tf-pick" aria-label="Images in Media">
              {images.map((f) => (
                <li>
                  <button type="button" class="tf-pick-item" aria-pressed={f.path === src ? "true" : "false"} aria-label={`Use ${f.path}`}
                    onClick={() => { p.set("src", f.path); setPicking(false); }}>
                    <img src={photoUrl(f.path, p.files)} alt="" loading="lazy" />
                    <span>{String(f.path).split("/").pop()}{f.published == null ? " · New" : ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p class="hint">No images in Media. Upload one.</p>
        )}
      </div>

      <div class="field">
        <label class="label" for="tf-alt">Alt text</label>
        <textarea id="tf-alt" class="input" rows={2} value={decorative ? "" : str(s.alt)} disabled={decorative}
          aria-describedby="tf-alt-hint" onInput={(e) => p.set("alt", (e.currentTarget as HTMLTextAreaElement).value || undefined)} />
        <label class="tf-check">
          <input type="checkbox" checked={decorative} onChange={(e) => p.set("alt", (e.currentTarget as HTMLInputElement).checked ? "" : undefined)} />
          {" "}Decorative (no alt text)
        </label>
        <p class="hint" id="tf-alt-hint">Describe the image. Tick Decorative if it gives no information.</p>
      </div>
      </>}

      {!instant && !portrait && <Field label="Tint">
        {(id) => (
          <select id={id} class="input" value={s.tint === "navy" ? "navy" : ""} onChange={(e) => {
            const v = (e.currentTarget as HTMLSelectElement).value;
            p.set("tint", v || undefined);
            if (!v) p.set("tint_strength", undefined); // the strength means nothing without a tint
          }}>
            <option value="">None</option>
            <option value="navy">Navy</option>
          </select>
        )}
      </Field>}
      {!instant && !portrait && s.tint === "navy" && <Field label="Tint strength" hint="Strong and Texture make the photo a background.">
        {(id) => (
          <select id={id} class="input tf-strength" value={s.tint_strength === "strong" || s.tint_strength === "texture" ? String(s.tint_strength) : ""}
            onChange={(e) => p.set("tint_strength", (e.currentTarget as HTMLSelectElement).value || undefined)}>
            <option value="">Light</option>
            <option value="strong">Strong</option>
            <option value="texture">Texture</option>
          </select>
        )}
      </Field>}
      <Field label="Caption" value={str(s.caption)} onInput={(v) => p.set("caption", v)} placeholder={kind === "Unsplash" ? UNSPLASH_CAPTION : undefined}
        hint={kind === "Unsplash"
          ? `Empty: “${UNSPLASH_CAPTION}”${random ? " and the month" : ""}. Other photographers' photos show their credit.`
          : `Plain text${instant ? " under the print" : ", bottom left"}. Empty: no caption.`} />
      {!random && !portrait && <>
      <div class="field" role="group" aria-labelledby="tf-focus-label">
        <span class="label" id="tf-focus-label">Focus</span>
        <div class="row">
          {FOCUS_PRESETS.map(([name, v]) => (
            <button type="button" class="btn home-size" aria-pressed={(focus || "50% 50%") === v ? "true" : "false"} onClick={() => p.set("focus", v)}>{name}</button>
          ))}
          <input class="input tf-focus" aria-label="Focus point" placeholder="50% 38%" value={focus} onInput={(e) => p.set("focus", (e.currentTarget as HTMLInputElement).value)} />
        </div>
        <Help id="tf-focus" label="About the focus point">The point that stays in view, across then down. Example: 50% 38% is a bit above the centre.</Help>
        {badFocus && <p class="error">Type 2 percentages, for example 50% 38%. Until then the site uses the centre.</p>}
      </div>
      </>}

      {file && (
        <ImageDialog file={file} title="Upload tile image" action="Upload" askAlt={false}
          note={`Saves as ${freeHomePath(file.name, p.files)} (New). Type the alt text in tile settings.`}
          run={async (_alt, progress) => {
            const rec = await uploadTilePhoto(file, p.files, { onProgress: progress });
            p.onUploaded(rec);
            p.set("src", rec.path);
            setPicking(false);
            toast("Uploaded.");
          }}
          onClose={() => setFile(null)} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Text

const FEEDS: [TextFeed, string][] = [["", "None"], ["works", "Works count and featured work"], ["posts", "Newest post"]];
type LinkKey = "href" | "title_href" | "text_href";

/** The first Markdown link in `text` the site shows as plain text, as an inline error. */
function mdError(text: unknown): string | undefined {
  const bad = badMdLinks(text)[0];
  return bad ? `The link “${bad.text}” (${bad.url}) shows as plain text. ${bad.error}` : undefined;
}

/** Link settings the site would refuse: Text tile links (path, https, mailto:, tel:) and the Unsplash tile's pasted links. */
const LINK_CHECKS: Record<string, Record<string, (v: unknown) => boolean>> = {
  Text: { href: (v) => !textHrefError(v), title_href: (v) => !textHrefError(v), text_href: (v) => !textHrefError(v) },
  Unsplash: { photo_url: (v) => !str(v).trim() || !!unsplashPhotoId(v), user_url: (v) => !str(v).trim() || !!unsplashUser(v) },
};

/**
 * The settings to store (Phase 0 bug 10): an unsafe link is not saved; a Text title and text
 * lose their trailing white space (2026-12-06). The field keeps
 * what was typed and shows its error; the record keeps its stored value (or none).
 */
export function storableSettings(type: string, settings: Record<string, unknown>, stored: Record<string, unknown> | undefined): Record<string, unknown> {
  const checks = LINK_CHECKS[type];
  if (!checks) return settings;
  let out = type === "Text" ? trimTexts(settings) : settings;
  for (const [k, ok] of Object.entries(checks)) {
    if (k in settings && !ok(settings[k])) {
      out = out === settings ? { ...settings } : out;
      const keep = stored?.[k];
      if (keep !== undefined && ok(keep)) out[k] = keep;
      else delete out[k];
    }
  }
  return out;
}

/** The Text title and text without trailing white space (2026-12-06; the field keeps what was typed). Same object when nothing changes. */
export function trimTexts<T extends Record<string, unknown>>(s: T): T {
  let out = s;
  for (const k of ["title", "text"]) {
    const v = s[k];
    if (typeof v === "string" && v !== v.trimEnd()) {
      out = out === s ? { ...s } : out;
      (out as Record<string, unknown>)[k] = v.trimEnd();
    }
  }
  return out;
}

/** A link field's error, with what happens to the value: the record keeps the old link. */
const linkErr = (v: unknown): string | undefined => {
  const e = textHrefError(v);
  return e ? `${e} Not saved until it is fixed.` : undefined;
};

/**
 * The post editor's Plain-textarea rules for a Text tile text field (2026-12-06, writing/adapter.ts):
 * Ctrl/Cmd+B bold, Ctrl/Cmd+I italic, Ctrl/Cmd+K a link; a URL pasted over selected text becomes
 * [text](url). Edits go through the textarea, so its own Undo and the field's onInput keep them.
 */
export function useMdKeys(): { inputRef: (el: HTMLTextAreaElement | null) => void; onKeyDown: (e: KeyboardEvent) => void } {
  const ad = useRef<{ el: HTMLTextAreaElement; a: BodyAdapter } | null>(null);
  const inputRef = (el: HTMLTextAreaElement | null) => {
    if (!el || ad.current?.el === el) return;
    const a = textareaAdapter(el);
    ad.current = { el, a };
    el.addEventListener("paste", (e) => {
      const text = e.clipboardData?.getData("text/plain");
      if (text && handlePasteText(a, text)) e.preventDefault();
    });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const a = ad.current?.a;
    if (!a || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || a.composing()) return;
    const k = e.key.toLowerCase();
    const done = k === "b" ? toggleMark(a, "**", "bold text") : k === "i" ? toggleMark(a, "*", "italic text") : k === "k" ? insertLink(a) : false;
    if (done) e.preventDefault();
  };
  return { inputRef, onKeyDown };
}

/** `tr` / `setTr`: the Burmese title and text (tiles.i18n.mm, web/src/lib/tile-i18n.ts). */
export function TextForm(p: { settings: Settings; set: Set; works: WorkRec[]; tr?: TileText; setTr?: (key: "title" | "text", v: string) => void }) {
  const s = p.settings;
  const parts = textParts(s);
  const links = textLinks(s);
  /** the field value: as typed (untrimmed, so a space can follow) */
  const shown = (k: LinkKey) => str(s[k]);
  const setLink = (key: LinkKey, v: string) => p.set(key, v);
  const tileOn = !!textHref(links.href);
  const feed = (["works", "posts"].includes(str(s.feed)) ? s.feed : "") as TextFeed;
  const works = p.works.filter((w) => !w.unpublish).sort((a, b) => str(b.date).localeCompare(str(a.date)));
  const off = "Off: the whole tile is a link. Clear Whole-tile link to use this one.";
  // the three link fields behind "Add a link"; open from the start when a link is set (or has an error)
  const anyLink = !!(links.href || links.title_href || links.text_href || str(s.href) || str(s.title_href) || str(s.text_href));
  const [linksOpen, setLinksOpen] = useState(anyLink);
  const mdKeys = useMdKeys();
  const mdKeysMy = useMdKeys();
  return (
    <div class="tf-text">
      {parts.empty && (
        <p class="home-note" role="status">Blank tile: no title, text or data line. Screen readers skip it.</p>
      )}
      <Field label="Title" value={str(s.title)} onInput={(v) => p.set("title", v)} hint="Large text at the top. Empty: no title." />
      <Field label="Text" multiline rows={6} value={str(s.text)} onInput={(v) => p.set("text", v)} error={mdError(s.text)} {...mdKeys}
        hint={<>Markdown: *italic*, **bold**, [words](/address/).{feed === "works" ? " “{count}” becomes the number of works." : ""}{feed === "posts" ? " With Newest post, the post title replaces this text." : ""}</>} />
      <Help id="tf-md" label="More Markdown">A blank line starts a new paragraph. Start a line with “- ” or “1. ” for a list. Ctrl+B, Ctrl+I, Ctrl+K (Cmd on a Mac): bold, italic, link.</Help>
      <div class="field tf-links">
        <button type="button" class="btn btn-quiet tf-links-toggle" aria-expanded={linksOpen ? "true" : "false"} aria-controls="tf-links"
          onClick={() => setLinksOpen(!linksOpen)}>
          {linksOpen ? "Hide links" : anyLink ? "Links (set)" : "Add link"}
        </button>
      </div>
      <div id="tf-links" hidden={!linksOpen}>
        <Field label="Title link" value={shown("title_href")} onInput={(v) => setLink("title_href", v)} disabled={tileOn}
          placeholder="mailto:you@example.com"
          hint={tileOn ? off : <>Makes the title a link. Empty: no link.</>}
          error={tileOn ? undefined : linkErr(links.title_href)} />
        <Field label="Text link" value={shown("text_href")} onInput={(v) => setLink("text_href", v)} disabled={tileOn}
          placeholder="tel:+66 2 201 0833"
          hint={tileOn ? off : <>Makes the text a link; links in the text show as plain text. Empty: no link.{feed === "posts" ? " Not used with Newest post." : ""}</>}
          error={tileOn ? undefined : linkErr(links.text_href)} />
        <Field label="Whole-tile link" value={shown("href")} onInput={(v) => setLink("href", v)}
          hint="Makes the whole tile a link and turns off other links. Empty: no link."
          error={linkErr(links.href)} />
      </div>
      <Field label="Data line" hint="Filled in when you publish.">
        {(id) => (
          <select id={id} class="input" value={feed} onChange={(e) => p.set("feed", (e.currentTarget as HTMLSelectElement).value)}>
            {FEEDS.map(([k, name]) => <option value={k}>{name}</option>)}
          </select>
        )}
      </Field>
      {feed === "works" && (
        <>
          <Field label="Featured work" hint="Empty: the newest paper.">
            {(id) => (
              <select id={id} class="input" value={str(s.work)} onChange={(e) => p.set("work", (e.currentTarget as HTMLSelectElement).value)}>
                <option value="">Newest paper</option>
                {works.map((w) => <option value={w.id}>{str(w.date).slice(0, 4)} · {cutWords(str(w.title || w.id), 80)}</option>)}
                {!!s.work && !works.some((w) => w.id === s.work) && <option value={str(s.work)}>(missing work {str(s.work)})</option>}
              </select>
            )}
          </Field>
          <Field label="Featured headline" value={str(s.headline)} onInput={(v) => p.set("headline", v)} hint="Empty: the work's short title." />
          <Field label="Featured label" value={str(s.more)} onInput={(v) => p.set("more", v)} placeholder="Featured" hint="The word before the headline. Empty: “Featured”." />
        </>
      )}
      {p.setTr && (
        <>
          <Field label="Burmese title" value={str(p.tr?.title)} onInput={(v) => p.setTr!("title", v)} hint="Empty: the English title." />
          <Field label="Burmese text" multiline rows={6} value={str(p.tr?.text)} onInput={(v) => p.setTr!("text", v)} error={mdError(p.tr?.text)} {...mdKeysMy}
            hint="Empty: no text." />
        </>
      )}
    </div>
  );
}
