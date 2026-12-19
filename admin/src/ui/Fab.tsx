/** Main action (the Publish screen, the tile inspector). The editors have no Save button since the
 *  UX redesign (Q3: every edit saves by itself). Phone: floating at bottom 1rem / right 1rem. Desktop: a normal primary button. */
import type { ComponentChildren } from "preact";

export function Fab(props: { label: string; onClick: () => void; disabled?: boolean; children?: ComponentChildren }) {
  return (
    <button type="button" class="btn btn-main fab" onClick={props.onClick} disabled={props.disabled}>
      {props.children ?? props.label}
    </button>
  );
}
