// @vitest-environment node
// @pb
/**
 * Round A item 7: migration 1700000009_rate_limits.js. Logins are limited to 10 a minute
 * per client IP (the rightmost X-Forwarded-For, as tailscale serve sends it); 127.0.0.1
 * (the `site` CLI, the publish hook, these tests) is never limited.
 */
import { describe, expect, inject, test } from "vitest";
import { EDITOR, SUPERUSER } from "./creds";

const url = () => inject("pbUrl");
const auth = (body: object, headers: Record<string, string> = {}) =>
  fetch(`${url()}/api/collections/editors/auth-with-password`, {
    method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
  });

describe("rate limits", () => {
  test("settings: on, local IPs excluded, X-Forwarded-For trusted", async () => {
    const r = await fetch(`${url()}/api/collections/_superusers/auth-with-password`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: SUPERUSER.email, password: SUPERUSER.password }),
    });
    const { token } = await r.json();
    const s = await (await fetch(`${url()}/api/settings`, { headers: { Authorization: token } })).json();
    expect(s.rateLimits.enabled).toBe(true);
    expect(s.rateLimits.excludedIPs).toEqual(expect.arrayContaining(["127.0.0.1", "::1"]));
    expect(s.rateLimits.rules).toEqual(expect.arrayContaining([expect.objectContaining({ label: "*:auth", duration: 60, maxRequests: 10 })]));
    expect(s.trustedProxy.headers).toEqual(["Cf-Connecting-Ip", "X-Forwarded-For"]);
  });

  test("a tailnet client gets 429 after 10 logins in a minute", async () => {
    const ip = { "X-Forwarded-For": `100.64.${Date.now() % 250}.7` };
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await auth({ identity: EDITOR.email, password: "wrong" }, ip)).status);
    expect(codes.slice(0, 10).every((c) => c === 400)).toBe(true);
    expect(codes[10]).toBe(429);
  });

  test("127.0.0.1 is never limited (CLI, publish hook)", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 15; i++) codes.push((await auth({ identity: EDITOR.email, password: "wrong" })).status);
    expect(codes).not.toContain(429);
    expect((await auth({ identity: EDITOR.email, password: EDITOR.password })).status).toBe(200);
  });
});
