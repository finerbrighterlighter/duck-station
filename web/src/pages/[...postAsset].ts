/**
 * Post images, written next to their post: <post url><stored file name>,
 * e.g. /posts/I_was_a_dentist/bds_convo_1_piy5mm16n8.JPG (lib/posts.ts imageHref).
 * Page gallery files (pages.images, the Blood gallery) sit next to their page the
 * same way: /blood/blood_th1_full_iwp5fc2j6t.webp (lib/gallery.ts pageFileHref).
 * Bytes come from PocketBase (or the fixture blob store) at build time; bytes that
 * PocketBase no longer has come from the live release (lib/live-release.ts).
 */
import type { APIRoute } from "astro";
import { fileLocation, loadAll, type Base } from "../lib/pb";
import { storedBytes } from "../lib/live-release";
import { offPrefix } from "../i18n/languages";

export async function getStaticPaths() {
  const site = await loadAll();
  // a language that is off is not built, its images neither (localisation R5)
  return [...site.posts, ...site.pages].filter((p) => p.url && !offPrefix(site.settings, p.url)).flatMap((p) =>
    (p.images ?? []).map((file) => ({
      params: { postAsset: `${p.url.replace(/^\//, "")}${file}` },
      props: { post: p, file },
    })));
}

export const GET: APIRoute = async ({ props }) => {
  const { post, file } = props as { post: Base & { url: string }; file: string };
  const got = await storedBytes(fileLocation(post, file), `${post.url}${file}`);
  if (got.fromLive) console.warn(`image ${post.url}${file}: not in PocketBase, copied from the live release`);
  return new Response(new Uint8Array(got.bytes));
};
