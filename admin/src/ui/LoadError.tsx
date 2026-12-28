/** A list or a screen that could not load: what failed, the reason, and "Try again" beside it. */
export function LoadError(p: { what: string; error: string; onRetry?: () => void }) {
  return (
    <div class="load-error" role="alert">
      <p class="error">Could not load {p.what}: {p.error}</p>
      {p.onRetry && <button type="button" class="btn" onClick={p.onRetry}>Try again</button>}
    </div>
  );
}
