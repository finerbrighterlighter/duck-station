/**
 * Quiet writes: an autosave after typing counts here while it runs (ui/autosave.tsx).
 * The phone's floating "Publish now" (ui/Shell.tsx) shows only after a write that is not
 * quiet: a pick, a click, an upload, a tile added (Phase 0 bug 5, 2026-12-04).
 */
export const quietWrites = { n: 0 };
