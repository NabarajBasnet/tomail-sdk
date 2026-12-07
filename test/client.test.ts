import { afterEach, describe, expect, it, vi } from "vitest";
import { Tomail } from "../src";

describe("new Tomail()", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("takes apiKey and baseUrl", () => {
    const tomail = new Tomail({
      apiKey: "tm_test",
      baseUrl: "http://localhost:4000/",
    });
    expect(tomail.baseUrl).toBe("http://localhost:4000");
  });

  it("accepts a baseUrl that already ends in /api/v1", () => {
    const tomail = new Tomail({
      apiKey: "tm_test",
      baseUrl: "http://localhost:4000/api/v1/",
    });
    expect(tomail.baseUrl).toBe("http://localhost:4000");
  });

  it("reads TOMAIL_API_KEY and TOMAIL_API_URL from the environment", () => {
    vi.stubEnv("TOMAIL_API_KEY", "tm_env");
    vi.stubEnv("TOMAIL_API_URL", "https://mail.example.com");
    expect(new Tomail().baseUrl).toBe("https://mail.example.com");
  });

  it("requires an apiKey", () => {
    vi.stubEnv("TOMAIL_API_KEY", "");
    expect(() => new Tomail({ baseUrl: "http://localhost:4000" })).toThrow(
      "apiKey is required",
    );
  });

  it("defaults to the hosted Tomail API when no baseUrl is given", () => {
    vi.stubEnv("TOMAIL_API_URL", "");
    expect(new Tomail({ apiKey: "tm_test" }).baseUrl).toBe(
      "https://tomail-api.fitbinary.com",
    );
  });

  it("does not expose the API key", () => {
    const tomail = new Tomail({
      apiKey: "tm_secret_value",
      baseUrl: "http://localhost:4000",
    });
    expect(JSON.stringify(tomail)).not.toContain("tm_secret_value");
  });
});
