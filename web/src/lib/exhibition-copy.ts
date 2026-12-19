/** The exhibition copy on disk (lib/exhibition.ts stays pure: the admin imports it). */
import { existsSync } from "node:fs";
import { join } from "node:path";

/** True when this tree has the exhibition copy (a public clone has none: ops/export_public.py drops it). */
export function exhibitionShipped(cwd = process.cwd()): boolean {
  return [join(cwd, "public"), join(cwd, "web", "public")].some((p) => existsSync(join(p, "exhibition", "index.html")));
}
