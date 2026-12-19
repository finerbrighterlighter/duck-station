// @vitest-environment node
/**
 * Single sign-on rules (pb/pb_hooks/sso_lib.js), run in node with tokens signed by
 * node:crypto. The hook runs the same file in PocketBase (sso-endpoint.test.ts).
 */
import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { createRequire } from "node:module";
import { describe, expect, test, vi } from "vitest";

const lib = createRequire(import.meta.url)("../../pb/pb_hooks/sso_lib.js");

const sha256hex = (t: string) => createHash("sha256").update(t, "utf8").digest("hex");
const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");

const pair = () => generateKeyPairSync("rsa", { modulusLength: 2048 });
const { privateKey, publicKey } = pair();
const other = pair();
const jwk = (k: KeyObject, kid: string) => ({ ...(k.export({ format: "jwk" }) as object), kid, alg: "RS256", use: "sig" });
const KEYS = [jwk(publicKey, "k1")];

const NOW = 1_800_000_000;
const CFG = { team: "team", aud: "AUD", emails: ["owner@example.com"], tailnet_logins: ["owner@example.com"], editor: "e@x" };
const good = { iss: "https://team.cloudflareaccess.com", aud: ["AUD"], email: "owner@example.com", exp: NOW + 600, nbf: NOW - 5, iat: NOW - 5 };

function jwt(claims: object, key = privateKey, kid = "k1", alg = "RS256") {
  const input = `${b64u(JSON.stringify({ alg, kid, typ: "JWT" }))}.${b64u(JSON.stringify(claims))}`;
  return `${input}.${b64u(sign("sha256", Buffer.from(input), key))}`;
}

const deps = (keys = KEYS) => ({ now: () => NOW, sha256hex, keys: vi.fn((_refresh: boolean) => keys) });
const run = (headers: Record<string, string>, ip = "127.0.0.1", cfg: object | null = CFG, d = deps()) =>
  lib.decide((n: string) => headers[n] ?? "", ip, cfg, d);

describe("RS256 verify", () => {
  test("a node:crypto signature verifies; a changed payload or another key does not", () => {
    const t = jwt(good).split(".");
    // change one fully used character (the last one holds unused padding bits, so a change
    // there could decode to the same bytes): the signature always differs
    const tamper = (sig: string) => sig.slice(0, -3) + (sig.at(-3) === "A" ? "B" : "A") + sig.slice(-2);
    const input = `${t[0]}.${t[1]}`;
    expect(lib.verifyRS256(input, t[2], KEYS[0], sha256hex)).toBe(true);
    expect(lib.verifyRS256(`${t[0]}.${b64u(JSON.stringify({ ...good, email: "x@y" }))}`, t[2], KEYS[0], sha256hex)).toBe(false);
    expect(lib.verifyRS256(input, t[2], jwk(other.publicKey, "k1"), sha256hex)).toBe(false);
    expect(lib.verifyRS256(input, tamper(t[2]), KEYS[0], sha256hex)).toBe(false);
  });
  test("a key under 2048 bits is refused", () => {
    const small = generateKeyPairSync("rsa", { modulusLength: 1024 });
    const t = jwt(good, small.privateKey).split(".");
    expect(lib.verifyRS256(`${t[0]}.${t[1]}`, t[2], jwk(small.publicKey, "k1"), sha256hex)).toBe(false);
  });
});

describe("path A: Cloudflare Access", () => {
  const A = (token: string, extra: Record<string, string> = {}) => run({ "Cf-Access-Jwt-Assertion": token, ...extra });
  test("valid token", () => expect(A(jwt(good))).toEqual({ ok: true, via: "access", who: "owner@example.com" }));
  test("email compare ignores case", () => expect(A(jwt({ ...good, email: "Owner@Example.com" })).ok).toBe(true));
  test("bad signature", () => expect(A(jwt(good, other.privateKey)).reason).toBe("bad signature"));
  test("wrong aud", () => expect(A(jwt({ ...good, aud: ["OTHER"] })).reason).toBe("wrong audience"));
  test("wrong issuer", () => expect(A(jwt({ ...good, iss: "https://evil.cloudflareaccess.com" })).reason).toBe("wrong issuer"));
  test("expired", () => expect(A(jwt({ ...good, exp: NOW - 1 })).reason).toBe("expired"));
  test("not valid yet", () => expect(A(jwt({ ...good, nbf: NOW + 120 })).reason).toBe("not valid yet"));
  test("wrong email", () => expect(A(jwt({ ...good, email: "someone@example.com" })).reason).toBe("not the owner"));
  test("no email (service token)", () => expect(A(jwt({ ...good, email: undefined })).reason).toBe("not the owner"));
  test("alg none / HS256 is refused", () => {
    expect(A(jwt(good, privateKey, "k1", "HS256")).reason).toBe("unsupported token");
    const input = `${b64u(JSON.stringify({ alg: "none", kid: "k1" }))}.${b64u(JSON.stringify(good))}`;
    expect(A(`${input}.`).ok).toBe(false);
  });
  test("malformed token", () => expect(A("abc.def").reason).toBe("malformed Access token"));
  test("unknown kid: keys fetched again once, then refused", () => {
    const d = deps();
    const r = lib.decide((n: string) => (n === "Cf-Access-Jwt-Assertion" ? jwt(good, privateKey, "k9") : ""), "1.2.3.4", CFG, d);
    expect(r.reason).toBe("unknown signing key");
    expect(d.keys.mock.calls).toEqual([[false], [true]]);
  });
  test("a rotated key found by the refresh is used", () => {
    const d = { now: () => NOW, sha256hex, keys: (refresh: boolean) => (refresh ? [jwk(publicKey, "k2")] : KEYS) };
    expect(lib.decide((n: string) => (n === "Cf-Access-Jwt-Assertion" ? jwt(good, privateKey, "k2") : ""), "", CFG, d).ok).toBe(true);
  });
  test("a tunnel request with a bad token never falls back to the tailnet header", () => {
    const r = A(jwt(good, other.privateKey), { "Tailscale-User-Login": "owner@example.com" });
    expect(r.ok).toBe(false);
  });
  test("a Cloudflare request without a token is refused even with the tailnet header", () => {
    expect(run({ "Cf-Ray": "abc", "Tailscale-User-Login": "owner@example.com" }, "100.86.1.1").reason).toBe("Cloudflare request without an Access token");
    expect(run({ "Cf-Connecting-Ip": "9.9.9.9", "Tailscale-User-Login": "owner@example.com" }, "100.86.1.1").ok).toBe(false);
  });
});

describe("path B: tailnet", () => {
  const B = (login: string, ip = "100.87.154.20") => run({ "Tailscale-User-Login": login }, ip);
  test("owner from a tailnet address", () => expect(B("owner@example.com")).toEqual({ ok: true, via: "tailnet", who: "owner@example.com" }));
  test("IPv6 tailnet address", () => expect(B("owner@example.com", "fd7a:115c:a1e0::1").ok).toBe(true));
  test("another tailnet user", () => expect(B("other@example.com").reason).toBe("not the owner's tailnet login"));
  test("tagged device", () => expect(B("tagged-devices").reason).toBe("tagged device"));
  test("owner header from loopback (no tailscale serve)", () => expect(B("owner@example.com", "127.0.0.1").reason).toBe("not a tailnet address"));
  test("owner header from a non-tailnet 100.x address", () => expect(B("owner@example.com", "100.200.1.1").ok).toBe(false));
});

describe("no identity", () => {
  test("loopback with no header", () => expect(run({}).reason).toBe("no sign-in identity"));
  test("no config: SSO off", () => expect(run({ "Tailscale-User-Login": "owner@example.com" }, "100.87.0.1", null).ok).toBe(false));
  test("tailnetIP", () => {
    expect(lib.tailnetIP("100.64.0.1")).toBe(true);
    expect(lib.tailnetIP("100.127.255.255")).toBe(true);
    expect(lib.tailnetIP("100.63.0.1")).toBe(false);
    expect(lib.tailnetIP("10.0.0.1")).toBe(false);
  });
});
