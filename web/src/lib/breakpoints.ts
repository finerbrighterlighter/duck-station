/**
 * The phone/desktop breakpoint as media query strings (A-F15, streamline 2026-12-08), for
 * TypeScript that writes a `media` attribute or calls matchMedia (site and admin). CSS keeps its
 * own `@media (max-width: 760px)` literals: a custom property cannot sit in a media query
 * (styles/tokens.css). Phone is up to 760 px, desktop 761 px and up.
 */
export const PHONE_MEDIA = "(max-width: 760px)";
export const DESKTOP_MEDIA = "(min-width: 761px)";
