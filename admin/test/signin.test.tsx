/**
 * Sign-in fixes (2026-12-06): the "logged out" memory expires after 12 hours, and Pocket ID
 * signs in with the OAuth2 code flow in the same tab (pb.ts startOAuth / finishOAuth).
 * PocketBase is mocked: no request leaves the test.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "../src/App";
import { Login } from "../src/Login";
import {
  OAUTH_MAX_MS, SIGNED_OUT_MS, callbackUrl, finishOAuth, isOAuthReturn, logout, markSignedOut, nav, pb, signedOut, startOAuth,
} from "../src/pb";

const PROVIDER = {
  name: "oidc", displayName: "Pocket ID", state: "STATE123", codeVerifier: "VERIFIER456", codeChallenge: "x", codeChallengeMethod: "S256",
  authURL: "https://id.example/authorize?client_id=c1&code_challenge=x&code_challenge_method=S256&response_type=code&scope=openid&state=STATE123&redirect_uri=",
};
const methods = (providers: object[] = [PROVIDER]) => ({
  mfa: { enabled: false, duration: 0 }, otp: { enabled: false, duration: 0 },
  password: { enabled: true, identityFields: ["email"] },
  oauth2: { enabled: true, providers },
}) as any;

let went: string[] = [];
beforeEach(() => {
  went = [];
  vi.spyOn(nav, "go").mockImplementation((u: string) => void went.push(u));
  sessionStorage.clear();
  logout();
  history.replaceState(null, "", "/admin/");
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); logout(); history.replaceState(null, "", "/admin/"); });

const stash = () => JSON.parse(sessionStorage.getItem("htb.oauth") ?? "null");
const back = (q: string) => `${location.origin}/admin/?${q}`;

describe("logged-out memory", () => {
  test("lasts 12 hours, then silent sign-on may run again", () => {
    const t0 = Date.UTC(2026, 11, 6, 8);
    markSignedOut(true, t0);
    expect(signedOut(t0 + 60_000)).toBe(true);
    expect(signedOut(t0 + SIGNED_OUT_MS - 1)).toBe(true);
    expect(signedOut(t0 + SIGNED_OUT_MS)).toBe(false);
    expect(sessionStorage.getItem("htb.signedOut")).toBeNull(); // dropped once old
  });

  test("the old flag '1' and a time in the future do not count", () => {
    sessionStorage.setItem("htb.signedOut", "1");
    expect(signedOut()).toBe(false);
    markSignedOut(true, Date.now() + 3_600_000);
    expect(signedOut()).toBe(false);
  });

  test("Log in clears it", () => {
    markSignedOut(true);
    expect(signedOut()).toBe(true);
    markSignedOut(false);
    expect(signedOut()).toBe(false);
  });
});

describe("startOAuth", () => {
  test("goes to the provider with redirect_uri = the admin, and keeps state and verifier in this tab", async () => {
    vi.spyOn(pb.collection("editors"), "listAuthMethods").mockResolvedValue(methods());
    history.replaceState(null, "", "/admin/#/posts/abc");
    await startOAuth({ coll: "editors", name: "oidc", label: "Pocket ID" });
    expect(went).toHaveLength(1);
    const u = new URL(went[0]);
    expect(u.origin + u.pathname).toBe("https://id.example/authorize");
    expect(u.searchParams.get("redirect_uri")).toBe(callbackUrl());
    expect(callbackUrl()).toBe(`${location.origin}/admin/`);
    expect(u.searchParams.get("state")).toBe("STATE123");
    expect(u.searchParams.get("code_challenge")).toBe("x");
    expect(u.searchParams.getAll("redirect_uri")).toHaveLength(1);
    expect(went[0]).not.toContain("VERIFIER456"); // the verifier never leaves the tab
    expect(stash()).toMatchObject({ state: "STATE123", verifier: "VERIFIER456", provider: "oidc", coll: "editors", redirect: callbackUrl(), hash: "#/posts/abc" });
  });

  test("no such provider on the server: an error, no page change", async () => {
    vi.spyOn(pb.collection("editors"), "listAuthMethods").mockResolvedValue(methods([]));
    await expect(startOAuth({ coll: "editors", name: "oidc", label: "Pocket ID" })).rejects.toThrow(/not set up/);
    expect(went).toHaveLength(0);
    expect(stash()).toBeNull();
  });
});

describe("finishOAuth", () => {
  const begin = async (hash = "#/works") => {
    vi.spyOn(pb.collection("editors"), "listAuthMethods").mockResolvedValue(methods());
    history.replaceState(null, "", `/admin/${hash}`);
    await startOAuth({ coll: "editors", name: "oidc", label: "Pocket ID" });
  };

  test("isOAuthReturn: only with state and a code or an error", () => {
    expect(isOAuthReturn(back("code=a&state=b"))).toBe(true);
    expect(isOAuthReturn(back("error=access_denied&state=b"))).toBe(true);
    expect(isOAuthReturn(back("code=a"))).toBe(false);
    expect(isOAuthReturn(`${location.origin}/admin/#/posts?code=a&state=b`)).toBe(false);
  });

  test("good return: trades the code with the verifier, cleans the address, back to the screen", async () => {
    await begin();
    markSignedOut(true);
    const trade = vi.spyOn(pb.collection("editors"), "authWithOAuth2Code").mockResolvedValue({} as any);
    history.replaceState(null, "", "/admin/?code=CODE9&state=STATE123");
    await finishOAuth(location.href);
    expect(trade).toHaveBeenCalledWith("oidc", "CODE9", "VERIFIER456", callbackUrl());
    expect(location.search).toBe("");
    expect(location.pathname + location.hash).toBe("/admin/#/works");
    expect(stash()).toBeNull();
    expect(signedOut()).toBe(false);
  });

  test("state does not match: refused, no trade, stash gone (one use)", async () => {
    await begin();
    const trade = vi.spyOn(pb.collection("editors"), "authWithOAuth2Code").mockResolvedValue({} as any);
    await expect(finishOAuth(back("code=CODE9&state=OTHER"))).rejects.toThrow("Could not sign in. Sign in again.");
    expect(trade).not.toHaveBeenCalled();
    expect(stash()).toBeNull();
    expect(location.search).toBe("");
  });

  test("no stash (another tab, or a reload of a used link): refused", async () => {
    const trade = vi.spyOn(pb.collection("editors"), "authWithOAuth2Code").mockResolvedValue({} as any);
    await expect(finishOAuth(back("code=CODE9&state=STATE123"))).rejects.toThrow("Could not sign in. Sign in again.");
    expect(trade).not.toHaveBeenCalled();
  });

  test("too old: refused", async () => {
    await begin();
    const trade = vi.spyOn(pb.collection("editors"), "authWithOAuth2Code").mockResolvedValue({} as any);
    await expect(finishOAuth(back("code=CODE9&state=STATE123"), Date.now() + OAUTH_MAX_MS + 1000)).rejects.toThrow("Could not sign in. Sign in again.");
    expect(trade).not.toHaveBeenCalled();
  });

  test("provider errors: cancelled, or its description as plain text", async () => {
    await begin();
    await expect(finishOAuth(back("error=access_denied&state=STATE123"))).rejects.toThrow("You cancelled the sign-in.");
    await begin();
    await expect(finishOAuth(back("error=access_denied&error_description=User+said+no&state=STATE123"))).rejects.toThrow("You cancelled the sign-in.");
    await begin();
    await expect(finishOAuth(back("error=server_error&error_description=%3Cb%3EBroken%3C%2Fb%3E&state=STATE123"))).rejects.toThrow("Could not sign in: <b>Broken</b>.");
  });

  test("the server refuses the account (sso.pb.js hook, 403): a clear message", async () => {
    await begin();
    vi.spyOn(pb.collection("editors"), "authWithOAuth2Code").mockRejectedValue(Object.assign(new Error("Forbidden"), { status: 403 }));
    await expect(finishOAuth(back("code=CODE9&state=STATE123"))).rejects.toThrow("This account cannot sign in to the admin.");
  });
});

describe("login screen", () => {
  const providers = () => {
    vi.spyOn(pb.collection("_superusers"), "listAuthMethods").mockResolvedValue(methods([]));
    vi.spyOn(pb.collection("editors"), "listAuthMethods").mockResolvedValue(methods());
  };

  test("no Access or tailnet identity: Pocket ID is the main button; it leaves for the provider", async () => {
    providers();
    render(<Login />);
    const btn = await screen.findByRole("button", { name: "Sign in with Pocket ID" });
    expect(btn.className).toContain("btn-main");
    expect(screen.queryByRole("button", { name: "Sign in again" })).toBeNull();
    await userEvent.click(btn);
    await waitFor(() => expect(went).toHaveLength(1));
    expect(stash()?.state).toBe("STATE123");
  });

  test("after Log out: Sign in again is the main button; when it fails, Pocket ID is", async () => {
    providers();
    vi.spyOn(pb, "send").mockRejectedValue(Object.assign(new Error("no"), { status: 401 }));
    markSignedOut(true);
    render(<Login />);
    const again = screen.getByRole("button", { name: "Sign in again" });
    expect(again.className).toContain("btn-main");
    const pid = await screen.findByRole("button", { name: "Sign in with Pocket ID" });
    expect(pid.className).not.toContain("btn-main");
    await userEvent.click(again);
    expect(await screen.findByText(/Could not sign in. Use another way below./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign in with Pocket ID" }).className).toContain("btn-main");
    expect(screen.getByRole("button", { name: "Sign in again" }).className).not.toContain("btn-main");
  });

  test("App: a good return opens the screen that was open before", async () => {
    providers();
    vi.spyOn(pb, "send").mockRejectedValue(Object.assign(new Error("no"), { status: 401 }));
    history.replaceState(null, "", "/admin/#/settings");
    await startOAuth({ coll: "editors", name: "oidc", label: "Pocket ID" });
    const token = `x.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }))}.y`;
    vi.spyOn(pb.collection("editors"), "authWithOAuth2Code").mockImplementation(async () => {
      pb.authStore.save(token, { id: "e1", collectionName: "editors" } as any);
      return {} as any;
    });
    history.replaceState(null, "", "/admin/?code=CODE9&state=STATE123");
    render(<App />);
    await waitFor(() => expect(document.querySelector('[data-screen-name="settings"]')).toBeTruthy());
    expect(location.search).toBe("");
    expect(location.hash).toBe("#/settings");
  });

  test("App: a bad return from Pocket ID shows its error on the login screen; no single sign-on call", async () => {
    providers();
    const send = vi.spyOn(pb, "send").mockRejectedValue(Object.assign(new Error("no"), { status: 401 }));
    history.replaceState(null, "", "/admin/?code=CODE9&state=FORGED");
    render(<App />);
    expect(await screen.findByText("Could not sign in. Sign in again.")).toBeTruthy();
    expect(send.mock.calls.some(([p]) => p === "/api/sso")).toBe(false);
    expect(location.search).toBe("");
  });
});
