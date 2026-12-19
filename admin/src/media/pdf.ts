/** PDF checks for the work PDF control and the media library (Round D). */

/** True when the file starts with the PDF magic bytes "%PDF-". */
export async function isPdf(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  return head.length === 5 && String.fromCharCode(...head) === "%PDF-";
}

/** Public path of a new work PDF: /docs/<file name>. */
export function docsPath(name: string): string {
  return `/docs/${name}`;
}

/** File name part of a public path. */
export function baseName(path: string): string {
  return path.split("/").pop() ?? path;
}

/**
 * The warning when a replacement's name differs from the current public path's name.
 * The public path stays; only the content changes.
 */
export function nameWarning(currentPath: string, file: { name: string }): string {
  if (!currentPath) return "";
  const cur = baseName(currentPath);
  return cur === file.name ? "" : `The new file keeps the address ${currentPath}.`;
}
