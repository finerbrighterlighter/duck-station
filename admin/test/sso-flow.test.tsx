// @pb
/**
 * Single sign-on in the admin (src/App.tsx, src/Login.tsx, src/session.ts). GET /api/sso
 * is mocked here: the hook itself is tested in sso-endpoint.test.ts. The token handed back
 * is a real editor token from the throwaway PocketBase.
 */
import PocketBase, { BaseAuthStore } from "pocketbase";
import { cleanup, render, screen, waitFor } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, inject, test, vi } from "vitest";
import { App } from "../src/App";
import { logout, markSignedOut, pb, signedOut } from "../src/pb";
import { requestLogin } from "../src/session";
import { EDITOR } from "./creds";

let editor: { token: string; record: any };
let ssoWorks = true;
let ssoCalls = 0;

beforeAll(async () => {
  const c = new PocketBase(inject("pbUrl"), new BaseAuthStore());
  const r = await c.collection("editors").authWithPassword(EDITOR.email, EDITOR.password);
  editor = { token: r.token, record: r.record };
});

beforeEach(() => {
  logout();
  markSignedOut(false);
  location.hash = "";
  ssoWorks = true;
  ssoCalls = 0;
  const send = pb.send.bind(pb);
  vi.spyOn(pb, "send").mockImplementation(async (path: string, opts: any) => {
    if (path !== "/api/sso") return send(path, opts);
    ssoCalls++;
    if (!ssoWorks) throw Object.assign(new Error("Single sign-on did not recognise you"), { status: 401 });
    return editor as any;
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); logout(); markSignedOut(false); });

const inShell = () => waitFor(() => expect(document.querySelector('[data-screen="station"]')).toBeTruthy());

describe("single sign-on", () => {
  test("on load: SSO gives a token, so the admin opens with no login form", async () => {
    render(<App />);
    await inShell();
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(pb.authStore.record?.collectionName).toBe("editors");
    expect(ssoCalls).toBe(1);
  });

  test("on load: SSO refused, so the password form shows (fallback)", async () => {
    ssoWorks = false;
    render(<App />);
    expect(await screen.findByLabelText("Password")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sign in again" })).toBeNull();
  });

  test("already logged in: no SSO call", async () => {
    pb.authStore.save(editor.token, editor.record);
    render(<App />);
    await inShell();
    expect(ssoCalls).toBe(0);
  });

  test("Log out shows the login screen with Sign in again, and does not sign in by itself", async () => {
    render(<App />);
    await inShell();
    await userEvent.click(screen.getAllByRole("button", { name: /^Sign out$/ })[0]);
    const again = await screen.findByRole("button", { name: "Sign in again" });
    expect(signedOut()).toBe(true);
    expect(ssoCalls).toBe(1); // only the first load

    // a reload after Log out stays on the login screen
    cleanup();
    render(<App />);
    expect(await screen.findByRole("button", { name: "Sign in again" })).toBeTruthy();
    expect(ssoCalls).toBe(1);
    expect(again).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Sign in again" }));
    await inShell();
    expect(ssoCalls).toBe(2);
    expect(signedOut()).toBe(false);
  });

  test("Sign in again that fails says so; the password form is still there", async () => {
    markSignedOut(true);
    ssoWorks = false;
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Sign in again" }));
    expect(await screen.findByText(/Could not sign in. Use another way below./)).toBeTruthy();
    expect(screen.getByLabelText("Password")).toBeTruthy();
    expect(ssoCalls).toBe(1);
  });

  test("session expiry: SSO is tried silently first; no dialog when it works", async () => {
    await expect(requestLogin()).resolves.toBeUndefined();
    expect(ssoCalls).toBe(1);
    expect(pb.authStore.isValid).toBe(true);
  });

  test("session expiry: SSO refused, so the dialog path runs (here: no Shell, so it fails)", async () => {
    ssoWorks = false;
    await expect(requestLogin()).rejects.toThrow(/Sign in again/);
    expect(ssoCalls).toBe(1);
  });
});
