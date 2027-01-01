import { describe, expect, it } from "vitest";
import { fetchWorker } from "./helpers";

const locked = { DEV_BYPASS_AUTH: "false" };

describe("auth", () => {
  it("rejects dashboard requests without an Access JWT", async () => {
    const response = await fetchWorker("/", {}, locked);
    expect(response.status).toBe(403);
    expect(await response.text()).toMatch(/Missing Cloudflare Access token/);
  });

  it("rejects API requests without an Access JWT", async () => {
    const response = await fetchWorker("/api/aliases", {}, locked);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Missing Cloudflare Access token" });
  });

  it("rejects an invalid Access JWT", async () => {
    const response = await fetchWorker(
      "/api/me",
      { headers: { "Cf-Access-Jwt-Assertion": "not-a-jwt" } },
      locked,
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Invalid Cloudflare Access token" });
  });

  it("rejects requests when Access is not configured", async () => {
    const response = await fetchWorker(
      "/api/me",
      { headers: { "Cf-Access-Jwt-Assertion": "anything" } },
      { DEV_BYPASS_AUTH: "false", CF_ACCESS_AUD: "", CF_ACCESS_TEAM_DOMAIN: "" },
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Cloudflare Access is not configured" });
  });
});
