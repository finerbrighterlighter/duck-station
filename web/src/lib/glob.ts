/** Hugo-style glob -> RegExp (`*`, `?`, `{a,b}`), case-insensitive, whole name.
 *  Its own module so the admin's media code does not load the Markdown renderer. */
export function globToRegExp(glob: string): RegExp {
  let re = "";
  let inBrace = false;
  for (const ch of glob) {
    if (ch === "*") re += ".*";
    else if (ch === "?") re += ".";
    else if (ch === "{") { re += "(?:"; inBrace = true; }
    else if (ch === "}" && inBrace) { re += ")"; inBrace = false; }
    else if (ch === "," && inBrace) re += "|";
    else re += ch.replace(/[.+^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "i");
}
