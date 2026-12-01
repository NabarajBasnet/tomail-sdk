import { describe, expect, it } from "vitest";
import { Tomail, TomailError } from "../src";
import { fakeFetch, requestOf } from "./helpers";

const sent = { id: "e1", status: "QUEUED", createdAt: "2026-12-01T00:00:00Z" };
const input = {
  from: "App <hello@app.com>",
  to: "maya@example.com",
  subject: "Hi",
  html: "<p>Hi</p>",
};

function client(fetch: ReturnType<typeof fakeFetch>, maxRetries = 2) {
  return new Tomail({
    apiKey: "tm_test",
    baseUrl: "http://localhost:4000",
    fetch,
    maxRetries,
    timeoutMs: 50,
  });
}

describe("emails.send()", () => {
  it("POSTs the email with the API key and returns the result", async () => {
    const fetch = fakeFetch({ status: 202, body: sent });
    const result = await client(fetch).emails.send(input);

    expect(result).toEqual(sent);
    const req = requestOf(fetch);
    expect(req.url).toBe("http://localhost:4000/api/v1/emails");
    expect(req.method).toBe("POST");
    expect(req.headers.authorization).toBe("Bearer tm_test");
    expect(req.headers["content-type"]).toBe("application/json");
    expect(req.body).toEqual(input);
  });

  it("adds a new idempotency key to each call", async () => {
    const fetch = fakeFetch(
      { status: 202, body: sent },
      { status: 202, body: sent },
    );
    const tomail = client(fetch);
    await tomail.emails.send(input);
    await tomail.emails.send(input);

    const first = requestOf(fetch, 0).headers["idempotency-key"];
    const second = requestOf(fetch, 1).headers["idempotency-key"];
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).not.toBe(first);
  });

  it("uses the idempotency key you pass", async () => {
    const fetch = fakeFetch({ status: 202, body: sent });
    await client(fetch).emails.send(input, { idempotencyKey: "reset:42" });
    expect(requestOf(fetch).headers["idempotency-key"]).toBe("reset:42");
  });
});

describe("emails.get()", () => {
  it("GETs the email by id", async () => {
    const email = { ...sent, status: "SENT", events: [] };
    const fetch = fakeFetch({ body: email });
    const result = await client(fetch).emails.get("e1");

    expect(result).toEqual(email);
    const req = requestOf(fetch);
    expect(req.url).toBe("http://localhost:4000/api/v1/emails/e1");
    expect(req.method).toBe("GET");
    expect(req.body).toBeUndefined();
  });
});

describe("errors", () => {
  it("turns a 401 into a TomailError with the API's message", async () => {
    const fetch = fakeFetch({
      status: 401,
      body: { message: "Invalid API key", statusCode: 401 },
    });
    const error = await client(fetch)
      .emails.send(input)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TomailError);
    expect(error).toMatchObject({
      type: "api",
      status: 401,
      message: "Invalid API key (401)",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("joins validation messages", async () => {
    const fetch = fakeFetch({
      status: 400,
      body: { message: ["to must be an email", "subject should not be empty"] },
    });
    await expect(client(fetch).emails.send(input)).rejects.toThrow(
      "to must be an email; subject should not be empty (400)",
    );
  });

  it.each([400, 401, 403, 404, 409])("never retries %i", async (status) => {
    const fetch = fakeFetch({ status, body: { message: "no" } });
    await expect(client(fetch).emails.send(input)).rejects.toThrow(
      TomailError,
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("reports a timeout", async () => {
    const fetch = fakeFetch({ hang: true });
    await expect(client(fetch, 0).emails.get("e1")).rejects.toMatchObject({
      type: "timeout",
      message: "Request timed out after 50 ms",
    });
  });

  it("reports a network error", async () => {
    const fetch = fakeFetch({ error: new TypeError("fetch failed") });
    await expect(client(fetch, 0).emails.get("e1")).rejects.toMatchObject({
      type: "network",
      message: "Could not reach Tomail at http://localhost:4000/api/v1: fetch failed",
    });
  });
});

describe("retries", () => {
  it("retries a 500 with the same idempotency key", async () => {
    const fetch = fakeFetch(
      { status: 500, body: { message: "boom" } },
      { status: 503, body: { message: "busy" } },
      { status: 202, body: sent },
    );
    const result = await client(fetch).emails.send(input);

    expect(result).toEqual(sent);
    expect(fetch).toHaveBeenCalledTimes(3);
    const keys = [0, 1, 2].map(
      (i) => requestOf(fetch, i).headers["idempotency-key"],
    );
    expect(new Set(keys).size).toBe(1);
  });

  it("retries network errors and timeouts", async () => {
    const fetch = fakeFetch(
      { error: new TypeError("fetch failed") },
      { hang: true },
      { body: { id: "e1" } },
    );
    await expect(client(fetch).emails.get("e1")).resolves.toEqual({
      id: "e1",
    });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("gives up after maxRetries", async () => {
    const fetch = fakeFetch(
      { status: 500 },
      { status: 500 },
      { status: 500 },
    );
    await expect(client(fetch).emails.get("e1")).rejects.toMatchObject({
      status: 500,
    });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("does not retry when maxRetries is 0", async () => {
    const fetch = fakeFetch({ status: 500 }, { status: 200, body: {} });
    await expect(client(fetch, 0).emails.get("e1")).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("retries a 429 that says when to come back", async () => {
    const fetch = fakeFetch(
      { status: 429, headers: { "retry-after": "0" } },
      { status: 202, body: sent },
    );
    await expect(client(fetch).emails.send(input)).resolves.toEqual(sent);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not retry a 429 without Retry-After (e.g. daily limit)", async () => {
    const fetch = fakeFetch({
      status: 429,
      body: { message: "Daily limit reached" },
    });
    await expect(client(fetch).emails.send(input)).rejects.toMatchObject({
      status: 429,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not retry a 429 that asks to wait too long", async () => {
    const fetch = fakeFetch({ status: 429, headers: { "retry-after": "60" } });
    await expect(client(fetch).emails.send(input)).rejects.toMatchObject({
      status: 429,
      retryAfterMs: 60_000,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
