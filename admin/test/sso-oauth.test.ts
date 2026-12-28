// @vitest-environment node
// @pb
/**
 * Pocket ID sign-in (OAuth2 provider "oidc" on `editors`) against the throwaway PocketBase.
 * A local fake OIDC server stands in for id.htunteza.com: the `code` names the user, the
 * token is the code, and userinfo answers for that user. The guard hook (sso.pb.js,
 * onRecordAuthWithOAuth2Request) lets in only the Pocket ID ids in sso.json, as the one editor.
 */
import PocketBase, { BaseAuthStore } from "pocketbase";
import { rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, test } from "vitest";
import { EDITOR, SUPERUSER } from "./creds";

const url = () => inject("pbUrl");
const cfgFile = () => join(inject("pbData"), "sso.json");
const su = new PocketBase(inject("pbUrl"), new BaseAuthStore());
const OWNER_SUB = "34a307a9-0000-4000-8000-000000000001";
let server: Server;

/** code = base64url JSON of the userinfo answer */
const code = (u: object) => Buffer.from(JSON.stringify(u)).toString("base64url");

beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url?.startsWith("/token")) {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const c = new URLSearchParams(body).get("code") ?? "";
        res.end(JSON.stringify({ access_token: c, token_type: "Bearer", expires_in: 3600 }));
      });
      return;
    }
    if (req.url?.startsWith("/userinfo")) {
      const tok = (req.headers.authorization ?? "").replace(/^Bearer /, "");
      res.end(Buffer.from(tok, "base64url").toString());
      return;
    }
    res.statusCode = 404;
    res.end("{}");
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
  await su.collections.update("editors", {
    oauth2: {
      enabled: true,
      providers: [{
        name: "oidc", displayName: "Pocket ID", clientId: "duck-station-admin", clientSecret: "test-secret", pkce: true,
        authURL: `${base}/authorize`, tokenURL: `${base}/token`, userInfoURL: `${base}/userinfo`,
      }],
    },
  });
});
// Each test writes its own sso.json: no test depends on what another file on the same test
// PocketBase (sso-endpoint.test.ts) or an earlier test left in the file.
beforeEach(() => {
  writeFileSync(cfgFile(), JSON.stringify({ editor: EDITOR.email, pocketid_subs: [OWNER_SUB], pocketid_group: "duck_station" }));
});

afterAll(async () => {
  // other test files expect no OAuth2 provider (the password form)
  await su.collections.update("editors", { oauth2: { enabled: false, providers: [] } });
  rmSync(cfgFile(), { force: true });
  server?.close();
});

const signIn = (u: object) =>
  fetch(`${url()}/api/collections/editors/auth-with-oauth2`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider: "oidc", code: code(u), codeVerifier: "v".repeat(43), redirectURL: "http://127.0.0.1/api/oauth2-redirect" }),
  });
const editorsCount = async () => (await su.collection("editors").getList(1, 1)).totalItems;

describe("Pocket ID sign-in", () => {
  test("the owner's Pocket ID account signs in as the one editor (any email), and is linked", async () => {
    const before = await editorsCount();
    const r = await signIn({ sub: OWNER_SUB, email: "owner@example.com", name: "Owner", groups: ["duck_station"] });
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.record.email).toBe(EDITOR.email);
    expect(body.record.collectionName).toBe("editors");
    expect(await editorsCount()).toBe(before);
    const links = await su.collection("_externalAuths").getFullList({ filter: `providerId = "${OWNER_SUB}"` });
    expect(links.map((l) => l.recordRef)).toEqual([body.record.id]);
    // a second sign-in uses the link
    expect((await signIn({ sub: OWNER_SUB, email: "owner@example.com", groups: ["duck_station"] })).status).toBe(200);
  });

  test("another Pocket ID account cannot sign up or sign in", async () => {
    const before = await editorsCount();
    const r = await signIn({ sub: "someone-else", email: "new@example.com", name: "New" });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(await editorsCount()).toBe(before);
  });

  test("another account with the editor's own email still cannot sign in", async () => {
    const r = await signIn({ sub: "someone-else-2", email: EDITOR.email });
    expect(r.status).toBeGreaterThanOrEqual(400);
  });

  test("the owner's account outside the admin group or missing groups is refused", async () => {
    expect((await signIn({ sub: OWNER_SUB, email: "owner@example.com", groups: ["wiki"] })).status).toBe(403);
    expect((await signIn({ sub: OWNER_SUB, email: "owner@example.com" })).status).toBe(403);
  });

  test("the auth methods list Pocket ID for the admin button", async () => {
    const m = await (await fetch(`${url()}/api/collections/editors/auth-methods`)).json();
    expect(m.oauth2.enabled).toBe(true);
    expect(m.oauth2.providers.map((p: { name: string }) => p.name)).toEqual(["oidc"]);
    const p = m.oauth2.providers[0];
    expect(p.authURL).toContain("client_id=duck-station-admin");
    expect(p.authURL).toContain("code_challenge_method=S256");
  });
});
