/**
 * Small helpers for the Round C forms: nested JSON values and lists.
 *
 *   getIn(obj, ["identity", "name"])               value or undefined
 *   setIn(obj, ["identity", "name"], v)            a copy with the value set (objects made on the way)
 *   moveItem(list, from, to)                        a copy with one item moved (out of range: same list)
 *   blankLike(value)                                an empty value of the same shape (for "Add")
 */

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export function getIn(obj: unknown, path: (string | number)[]): any {
  let v: any = obj;
  for (const k of path) {
    if (v == null || typeof v !== "object") return undefined;
    v = v[k as any];
  }
  return v;
}

export function setIn<T>(obj: T, path: (string | number)[], value: unknown): T {
  if (!path.length) return value as T;
  const [k, ...rest] = path;
  const base: any = Array.isArray(obj) ? obj.slice() : obj && typeof obj === "object" ? { ...(obj as any) } : typeof k === "number" ? [] : {};
  base[k as any] = setIn(base[k as any], rest, value);
  return base;
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = list.slice();
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  return next;
}

/** "", 0, false, [] or an object of blanks: the shape of `v` without its values. */
export function blankLike(v: unknown): any {
  if (Array.isArray(v)) return [];
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blankLike(x)]));
  if (typeof v === "number") return 0;
  if (typeof v === "boolean") return false;
  return "";
}

/** Text of a PocketBase error, with the field messages when the server gave them. */
export function errText(err: any): string {
  const data = err?.response?.data;
  if (data && typeof data === "object") {
    const parts = Object.entries(data).map(([k, v]: [string, any]) => `${k}: ${v?.message ?? v}`);
    if (parts.length) return parts.join("; ");
  }
  return err?.message ?? String(err);
}

/** Drop keys whose value is "" or null (optional fields left empty are not stored). */
export function compact(o: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (v !== "" && v !== null && v !== undefined) out[k] = v;
  return out;
}
