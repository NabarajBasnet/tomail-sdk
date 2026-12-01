import { createServer, type Server } from "node:http";
import { afterAll, describe, expect, it } from "vitest";
import { Tomail, TomailError, type WebhookEvent } from "../src";

const apiKey = process.env.TOMAIL_TEST_API_KEY;
const baseUrl = process.env.TOMAIL_TEST_API_URL ?? "http://localhost:4000";
const from = process.env.TOMAIL_TEST_FROM;
const to = process.env.TOMAIL_TEST_TO ?? "sdk-test@example.com";
const mailpitUrl =
  process.env.TOMAIL_TEST_MAILPIT_URL ?? "http://localhost:8025";
const webhookSecret = process.env.TOMAIL_TEST_WEBHOOK_SECRET;
const webhookPort = Number(process.env.TOMAIL_TEST_WEBHOOK_PORT ?? 4556);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.runIf(apiKey && from)("against a running Tomail", () => {
  const tomail = new Tomail({ apiKey: apiKey ?? "tm_unused", baseUrl });
  const received: WebhookEvent[] = [];
  const rejected: unknown[] = [];
  let server: Server | undefined;

  if (webhookSecret) {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", async () => {
        try {
          const event = await tomail.webhooks.verify({
            payload: Buffer.concat(chunks),
            signature: req.headers["tomail-signature"] as string | undefined,
            secret: webhookSecret,
          });
          received.push(event);
          res.writeHead(200).end("ok");
        } catch (error) {
          rejected.push(error);
          res.writeHead(400).end("bad signature");
        }
      });
    }).listen(webhookPort);
  }

  afterAll(() => {
    server?.close();
  });

  it("rejects a wrong API key with a clear error", async () => {
    const bad = new Tomail({ apiKey: "tm_wrong", baseUrl });
    const error = await bad.emails
      .get("00000000-0000-0000-0000-000000000000")
      .catch((e) => e);
    expect(error).toBeInstanceOf(TomailError);
    expect(error.status).toBe(401);
  });

  it("returns 404 for an unknown email", async () => {
    await expect(
      tomail.emails.get("00000000-0000-0000-0000-000000000000"),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("sends an email, sees it SENT, and finds it in Mailpit", async () => {
    const subject = `SDK integration ${Date.now()}`;
    const idempotencyKey = `sdk-test-${Date.now()}`;

    const sent = await tomail.emails.send(
      {
        from: from!,
        to,
        subject,
        html: "<p>Hello from the SDK</p>",
        text: "Hello from the SDK",
      },
      { idempotencyKey },
    );
    expect(sent.status).toBe("QUEUED");

    const again = await tomail.emails.send(
      { from: from!, to, subject, text: "duplicate" },
      { idempotencyKey },
    );
    expect(again.id).toBe(sent.id);

    let email = await tomail.emails.get(sent.id);
    for (let i = 0; i < 30 && email.status !== "SENT"; i++) {
      await sleep(500);
      email = await tomail.emails.get(sent.id);
    }
    expect(email.status).toBe("SENT");
    expect(email.idempotencyKey).toBe(idempotencyKey);
    expect(email.events.map((e) => e.type)).toEqual(["QUEUED", "SENT"]);

    const search = await fetch(
      `${mailpitUrl}/api/v1/search?query=${encodeURIComponent(`subject:"${subject}"`)}`,
    ).then((r) => r.json() as Promise<{ messages_count: number }>);
    expect(search.messages_count).toBe(1);

    if (webhookSecret) {
      for (let i = 0; i < 30 && received.length < 2; i++) await sleep(500);
      expect(rejected).toEqual([]);
      const forThisEmail = received.filter(
        (e) => e.type !== "webhook.test" && e.data.emailId === sent.id,
      );
      expect(forThisEmail.map((e) => e.type).sort()).toEqual([
        "email.queued",
        "email.sent",
      ]);
    }
  }, 40_000);
});
