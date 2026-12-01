import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Tomail, TomailWebhookError } from "../src";

const secret = "whsec_test_secret";
const tomail = new Tomail({ apiKey: "tm_test", baseUrl: "http://x" });

const event = {
  id: "ev1",
  type: "email.bounced",
  createdAt: "2026-12-01T00:00:00.000Z",
  data: {
    emailId: "e1",
    from: "App <hello@app.com>",
    to: "maya@example.com",
    subject: "Hi",
    emailType: "TRANSACTIONAL",
    smtpCode: 550,
    smtpResponse: "550 5.1.1 No such user",
  },
};
const body = JSON.stringify(event);

function sign(
  payload: string,
  key = secret,
  t = Math.floor(Date.now() / 1000),
) {
  const v1 = createHmac("sha256", key).update(`${t}.${payload}`).digest("hex");
  return `t=${t},v1=${v1}`;
}

describe("webhooks.verify()", () => {
  it("returns the event for a valid signature", async () => {
    const result = await tomail.webhooks.verify({
      payload: body,
      signature: sign(body),
      secret,
    });
    expect(result).toEqual(event);
    if (result.type === "email.bounced") {
      expect(result.data.smtpCode).toBe(550);
    }
  });

  it("accepts the raw body as bytes (Buffer)", async () => {
    await expect(
      tomail.webhooks.verify({
        payload: Buffer.from(body),
        signature: sign(body),
        secret,
      }),
    ).resolves.toEqual(event);
  });

  it("accepts any matching v1 when several are sent", async () => {
    const good = sign(body).split(",v1=")[1];
    const signature = `t=${Math.floor(Date.now() / 1000)},v1=${"ab".repeat(32)},v1=${good}`;
    await expect(
      tomail.webhooks.verify({ payload: body, signature, secret }),
    ).resolves.toEqual(event);
  });

  it("rejects the wrong secret", async () => {
    await expect(
      tomail.webhooks.verify({
        payload: body,
        signature: sign(body, "whsec_other"),
        secret,
      }),
    ).rejects.toThrow("Signature does not match");
  });

  it("rejects a changed body", async () => {
    await expect(
      tomail.webhooks.verify({
        payload: body.replace("550", "250"),
        signature: sign(body),
        secret,
      }),
    ).rejects.toThrow(TomailWebhookError);
  });

  it("rejects re-parsed JSON (must be the raw body)", async () => {
    const pretty = JSON.stringify(event, null, 2);
    await expect(
      tomail.webhooks.verify({
        payload: pretty,
        signature: sign(body),
        secret,
      }),
    ).rejects.toThrow("raw body");
  });

  it("rejects an old timestamp", async () => {
    const old = Math.floor(Date.now() / 1000) - 600;
    await expect(
      tomail.webhooks.verify({
        payload: body,
        signature: sign(body, secret, old),
        secret,
      }),
    ).rejects.toThrow("more than the allowed 300s");
  });

  it("lets you change the time window", async () => {
    const old = Math.floor(Date.now() / 1000) - 600;
    await expect(
      tomail.webhooks.verify({
        payload: body,
        signature: sign(body, secret, old),
        secret,
        toleranceSeconds: 900,
      }),
    ).resolves.toEqual(event);
  });

  it.each([
    [undefined, "header is missing"],
    ["", "header is missing"],
    ["v1=abcd", "no valid timestamp"],
    ["t=abc,v1=abcd", "no valid timestamp"],
    [`t=${Math.floor(Date.now() / 1000)}`, "no v1 signature"],
    [`t=${Math.floor(Date.now() / 1000)},v1=zz`, "no v1 signature"],
  ])("rejects a bad header %j", async (signature, message) => {
    await expect(
      tomail.webhooks.verify({ payload: body, signature, secret }),
    ).rejects.toThrow(message);
  });

  it("rejects a missing secret", async () => {
    await expect(
      tomail.webhooks.verify({
        payload: body,
        signature: sign(body),
        secret: "",
      }),
    ).rejects.toThrow("secret is missing");
  });
});
