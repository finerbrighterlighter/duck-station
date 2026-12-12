/**
 * Duck pass (admin): a small decorative duck from admin/public/ducks/<v>.svg, copied from
 * the kit by ops/sync_ducks.py (ADMIN list). Owner rule: ducks only in empty states, status
 * moments and dialog headers; never inside forms or lists; at most 64 px; alt="".
 */
export const ADMIN_DUCKS = [
  "blueprint-white", "blueprint-yellow", "blueprint/duck", "party-hat", "sad",
  "writer", "grad-cap", "data-janitor", "photographer",
] as const;
/** Each one is in web/src/lib/ducks-used.json `admin` (the sync list; test/ducks-used.test.ts). */
export type AdminDuck = (typeof ADMIN_DUCKS)[number];

export const duckUrl = (v: AdminDuck) => `${import.meta.env.BASE_URL}ducks/${v}.svg`;

export function Duck({ v, size = 48, class: cls }: { v: AdminDuck; size?: number; class?: string }) {
  const s = Math.min(64, size);
  return <img class={cls ? `adm-duck ${cls}` : "adm-duck"} src={duckUrl(v)} alt="" width={s} height={s} aria-hidden="true" />;
}
