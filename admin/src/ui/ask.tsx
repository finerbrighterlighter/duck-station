/**
 * A question before an action that loses something, in the page's own dialog (never confirm()):
 *
 *   if (!(await ask({ title: "Delete this item?", body: "You cannot undo this.", yes: "Delete" }))) return;
 *
 * Cancel comes first and has the focus; Escape is Cancel. `yes` names the action. It renders into
 * its own element, so any code may ask. Tests answer it with `vi.spyOn(asker, "ask")`.
 */
import { render } from "preact";
import { Modal } from "./Modal";

export type Question = { title: string; body?: string; yes: string };

function show(q: Question): Promise<boolean> {
  return new Promise((done) => {
    const host = document.body.appendChild(document.createElement("div"));
    const answer = (ok: boolean) => { render(null, host); host.remove(); done(ok); };
    render(
      <Modal title={q.title} onCancel={() => answer(false)} class="ask-dialog">
        {q.body && <p>{q.body}</p>}
        <div class="modal-actions">
          <button type="button" class="btn" onClick={() => answer(false)}>Cancel</button>
          <button type="button" class="btn btn-danger" onClick={() => answer(true)}>{q.yes}</button>
        </div>
      </Modal>, host);
  });
}

export const asker = { ask: show };
export const ask = (q: Question): Promise<boolean> => asker.ask(q);

/** The three questions the editors share. */
export const askDelete = (what = "item") => ask({ title: `Delete this ${what}?`, body: "You cannot undo this.", yes: "Delete" });
export const askRemove = (what = "item") => ask({ title: `Remove this ${what}?`, body: "It leaves the site when you publish.", yes: "Remove" });
export const askDiscard = () => ask({ title: "Discard changes?", body: "The live version comes back.", yes: "Discard" });
