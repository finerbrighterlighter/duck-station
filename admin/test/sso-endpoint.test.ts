// @vitest-environment node
// @pb
/**
 * GET /api/sso on the throwaway PocketBase, with forged headers. A local JWKS server
 * stands in for the Cloudflare Access certs URL (sso.json `certs_url`, tests only).
 * The hook verifies RS256 in its own JS runtime, so these tests prove the goja path.
 */
import { generateKeyPairSync, sign } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, test } from "vitest";
import { EDITOR, SUPERUSER } from "./creds";

const url = () => inject("pbUrl");
const cfgFile = () => join(inject("pbData"), "sso.json");
const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
const KID = "testkid1";
const OWNER = "owner@example.com";
let server: Server;
let fetches = 0;
let certsUrl = "";

const now = () => Math.floor(Date.now() / 1000);
const claims = (aud: string) => ({ iss: "https://team.cloudflareaccess.com", aud: [aud], email: OWNER, exp: now() + 600, nbf: now() - 5, iat: now() - 5, type: "app" });
const AUD = "test-aud";
function jwt(c: object, key = privateKey, kid = KID) {
  const input = `${b64u(JSON.stringify({ alg: "RS256", kid, typ: "JWT" }))}.${b64u(JSON.stringify(c))}`;
  return `${input}.${b64u(sign("sha256", Buffer.from(input), key))}`;
}

const sso = (headers: Record<string, string> = {}) => fetch(`${url()}/api/sso`, { method: "POST", headers });
// a fresh tailnet client address per call, so the 10-a-minute limit does not mix tests
let n = 0;
const tip = () => ({ "X-Forwarded-For": `100.100.${Math.floor(Date.now() / 256) % 250}.${(n++ % 250) + 1}` });

beforeAll(async () => {
  server = createServer((_req, res) => {
    fetches++;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ keys: [{ ...(publicKey.export({ format: "jwk" }) as object), kid: KID, alg: "RS256", use: "sig" }] }));
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  certsUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/certs`;
});
// Each test writes its own sso.json: no test depends on what an earlier test (or another
// file on the same test PocketBase, such as sso-oauth.test.ts) left in the file.
const writeCfg = () => writeFileSync(cfgFile(), JSON.stringify({
  team: "team", aud: AUD, emails: [OWNER], tailnet_logins: [OWNER], editor: EDITOR.email, certs_url: certsUrl, tailnet_whois: false,
}));
beforeEach(writeCfg);
afterAll(() => {
  server?.close();
  rmSync(cfgFile(), { force: true });
});

describe("POST /api/sso", () => {
  test("GET /api/sso is rejected (auth minting is POST-only)", async () => {
    const r = await fetch(`${url()}/api/sso`, { headers: { "Tailscale-User-Login": OWNER, ...tip() } });
    expect([404, 405]).toContain(r.status);
  });

  test("unauthenticated guest cannot read content collections (GUEST_READ removed)", async () => {
    const r = await fetch(`${url()}/api/collections/settings/records`);
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.items).toEqual([]);
  });

  test("loopback with no identity header: 401", async () => {
    expect((await sso()).status).toBe(401);
  });

  test("path A: a valid Access token signs in the editor (not a superuser)", async () => {
    const r = await sso({ "Cf-Access-Jwt-Assertion": jwt(claims(AUD)), ...tip() });
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.token).toBeTruthy();
    expect(body.record.collectionName).toBe("editors");
    expect(body.record.email).toBe(EDITOR.email);
    // the token works for editor reads
    const me = await fetch(`${url()}/api/collections/editors/auth-refresh`, { method: "POST", headers: { Authorization: body.token } });
    expect(me.status).toBe(200);
    expect(fetches).toBe(1);
  });

  test("path A: the keys are cached", async () => {
    const before = fetches;
    expect((await sso({ "Cf-Access-Jwt-Assertion": jwt(claims(AUD)), ...tip() })).status).toBe(200);
    expect(fetches).toBe(before);
  });

  test.each([
    ["bad signature", () => jwt(claims(AUD), other.privateKey)],
    ["wrong aud", () => jwt(claims("other-aud"))],
    ["expired", () => jwt({ ...claims(AUD), exp: now() - 10 })],
    ["wrong email", () => jwt({ ...claims(AUD), email: "someone@example.com" })],
    ["unknown key id", () => jwt(claims(AUD), privateKey, "nokid")],
    ["garbage", () => "not.a.jwt"],
  ])("path A: %s -> 401", async (_name, make) => {
    expect((await sso({ "Cf-Access-Jwt-Assertion": make(), ...tip() })).status).toBe(401);
  });

  test("path B: the owner's tailnet login from a tailnet address signs in", async () => {
    const r = await sso({ "Tailscale-User-Login": OWNER, ...tip() });
    expect(r.status).toBe(200);
    expect((await r.json()).record.collectionName).toBe("editors");
  });

  test("path B: another tailnet user, a tagged device, or loopback without a tailnet address -> 401", async () => {
    expect((await sso({ "Tailscale-User-Login": "other@example.com", ...tip() })).status).toBe(401);
    expect((await sso({ "Tailscale-User-Login": "tagged-devices", ...tip() })).status).toBe(401);
    expect((await sso({ "Tailscale-User-Login": OWNER })).status).toBe(401);
  });

  test("a tunnel request (Cloudflare headers) uses path A only, never the tailnet header", async () => {
    const owner = { "Tailscale-User-Login": OWNER };
    expect((await sso({ ...owner, "Cf-Access-Jwt-Assertion": jwt(claims(AUD), other.privateKey), ...tip() })).status).toBe(401);
    expect((await sso({ ...owner, "Cf-Ray": "8f00000000000000-SIN", ...tip() })).status).toBe(401);
    expect((await sso({ ...owner, "Cf-Access-Jwt-Assertion": jwt(claims(AUD)), ...tip() })).status).toBe(200);
  });

  test("rate limit: 10 a minute per client, like the other login routes", async () => {
    const ip = { "X-Forwarded-For": "100.99.1.77" };
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await sso(ip)).status);
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes[10]).toBe(429);
    const r = await fetch(`${url()}/api/collections/_superusers/auth-with-password`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: SUPERUSER.email, password: SUPERUSER.password }),
    });
    const s = await (await fetch(`${url()}/api/settings`, { headers: { Authorization: (await r.json()).token } })).json();
    expect(s.rateLimits.rules).toEqual(expect.arrayContaining([expect.objectContaining({ label: "/api/sso", duration: 60, maxRequests: 10 })]));
  });

  test("no sso.json: SSO is off", async () => {
    rmSync(cfgFile(), { force: true });
    expect((await sso({ "Tailscale-User-Login": OWNER, ...tip() })).status).toBe(401);
  });
});
