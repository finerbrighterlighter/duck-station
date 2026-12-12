/** Session expiry: the log-in dialog over the open form (session.ts requestLogin). */
import { useEffect, useState } from "preact/hooks";
import { LoginForm } from "../Login";
import { loginFinished, onLoginRequest } from "../session";
import { Modal } from "./Modal";

export function AuthDialog() {
  const [open, setOpen] = useState(false);
  useEffect(() => onLoginRequest(setOpen), []);
  if (!open) return null;
  return (
    <Modal title="Sign in to save" onCancel={() => loginFinished(false)} class="auth-dialog">
      <p class="hint">Session expired. Your changes are still here and save after you sign in.</p>
      <LoginForm onDone={() => loginFinished(true)} inDialog />
      <button type="button" class="btn btn-quiet" onClick={() => loginFinished(false)}>Cancel</button>
    </Modal>
  );
}
