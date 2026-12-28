/**
 * Post images, written next to their post: <post url><stored file name>,
 * e.g. /posts/I_was_a_dentist/bds_convo_1_piy5mm16n8.JPG (lib/posts.ts imageHref).
 * Page gallery files (pages.images, the Blood gallery) sit next to their page the
 * same way: /blood/blood_th1_full_iwp5fc2j6t.webp (lib/gallery.ts pageFileHref).
 * Bytes come from PocketBase (or the fixture blob store) at build time; bytes that
 * PocketBase no longer has come from the live release (lib/live-release.ts).
 *
 * An oversized image is re-encoded at the same URL and in the same format (lib/image-fit.ts,
 * through lib/served-images.ts). A post image that a :::gallery shows also gets a small copy
 * next to it, <stem>.small.<ext> (image-fit.ts smallName), for the gallery's srcset.
 */
import type { APIRoute } from "astro";
import { loadAll, type Base } from "../lib/pb";
import { offPrefix } from "../i18n/languages";
import { gallerySmalls, served, small } from "../lib/served-images";
import { smallName } from "../lib/image-fit";

export async function getStaticPaths() {
  const site = await loadAll();
  // a language that is off is not built, its images neither (localisation R5)
  const on = (p: { url?: string }) => Boolean(p.url) && !offPrefix(site.settings, p.url!);
  const path = (url: string, file: string) => `${url.replace(/^\//, "")}${file}`;
  const files = [...site.posts, ...site.pages].filter(on).flatMap((p) =>
    (p.images ?? []).map((file) => ({
      params: { postAsset: path(p.url, file) },
      props: { post: p, file, small: false },
    })));
  const smalls = (await Promise.all(site.posts.filter(on).map(async (p) =>
    (await gallerySmalls(p)).map((file) => ({
      params: { postAsset: path(p.url, smallName(file)) },
      props: { post: p, file, small: true },
    }))))).flat();
  return [...files, ...smalls];
}

export const GET: APIRoute = async ({ props }) => {
  const { post, file, small: isSmall } = props as { post: Base & { url: string }; file: string; small: boolean };
  const got = isSmall ? await small(post, file) : await served(post, file);
  if (!got) throw new Error(`${post.url}${smallName(file)}: no small copy`);
  return new Response(new Uint8Array(got.bytes));
};
