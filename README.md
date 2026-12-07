# @tomail/sdk

TypeScript client for the Tomail email API. Zero dependencies. Works in Node 20+, Bun, Deno, Vercel Edge and Cloudflare Workers.

> Use it **on your server only**. Your API key must never reach a browser.

## Install

```bash
pnpm add @tomail/sdk
```

## Setup

```ts
import { Tomail } from "@tomail/sdk";

const tomail = new Tomail({ apiKey: process.env.TOMAIL_API_KEY });
```

If you leave `apiKey` out, the client reads `TOMAIL_API_KEY` from the environment.

| Option       | Default                                         | Meaning                                                    |
| ------------ | ----------------------------------------------- | ---------------------------------------------------------- |
| `apiKey`     | `TOMAIL_API_KEY`                                | A project API key (`tm_...`)                               |
| `baseUrl`    | `TOMAIL_API_URL`, then `https://tomail-api.fitbinary.com` | Only needed to point at another server, e.g. local dev     |
| `timeoutMs`  | `30000`          | Give up on a request after this long                             |
| `maxRetries` | `2`              | Automatic retries for network errors, timeouts and 5xx           |
| `fetch`      | global `fetch`   | Your own fetch, e.g. for tests                                   |

## Send an email

```ts
const { id, status } = await tomail.emails.send({
  from: "YourApp <hello@yourapp.com>",
  to: "maya@example.com",
  subject: "Reset your password",
  html: "<p>Click the link to reset your password.</p>",
  text: "Click the link to reset your password.",
});
```

- `from` must use a domain that is added and verified in your Tomail project.
- Send `html`, `text`, or both. Optional: `replyTo`, `type` (`"TRANSACTIONAL"` or `"MARKETING"`).
- `status` is `"QUEUED"` (it will be delivered in the background) or `"SUPPRESSED"` (the address is on your suppression list, so it won't be sent).

### Never send the same email twice

Every `send()` gets a unique idempotency key, and retries reuse it, so a retry can't create a second email. To also protect against your own code running twice (e.g. a job that restarts), pass a key that describes the email:

```ts
await tomail.emails.send(email, {
  idempotencyKey: `password-reset:${user.id}:${token}`,
});
```

Sending again with the same key returns the first email instead of a new one.

## Check an email

```ts
const email = await tomail.emails.get(id);

email.status;
email.events;
```

`status` is one of `QUEUED`, `SENDING`, `SENT`, `DEFERRED` (will retry), `BOUNCED`, `FAILED`, `SUPPRESSED`. Each event has the receiving server's reply, e.g. `smtpCode: 250`.

## Errors

Every failed request throws a `TomailError`:

```ts
import { TomailError } from "@tomail/sdk";

try {
  await tomail.emails.send(email);
} catch (error) {
  if (error instanceof TomailError) {
    error.message;
    error.status;
    error.type;
    error.body;
  }
}
```

| `type`      | `status` | What happened                                            |
| ----------- | -------- | -------------------------------------------------------- |
| `"api"`     | `400`    | Something in the email is wrong; the message says what   |
| `"api"`     | `401`    | Missing or wrong API key                                 |
| `"api"`     | `403`    | Project paused, or the `from` domain isn't verified      |
| `"api"`     | `404`    | No email with that id in this project                    |
| `"api"`     | `429`    | Daily limit reached, or too many requests                |
| `"api"`     | `5xx`    | Tomail had a problem (already retried)                   |
| `"timeout"` | —        | No answer within `timeoutMs` (already retried)           |
| `"network"` | —        | Couldn't connect, e.g. wrong `baseUrl` (already retried) |

### Retries

The client retries by itself, waiting 0.5 s, then 1 s:

- **Retried:** network errors, timeouts, `5xx`, and `429` when the server says to come back within 10 s.
- **Not retried:** `400`, `401`, `403`, `404`, `409`, and `429` for the daily limit. Trying again wouldn't help.

## Webhooks

Tomail calls your app when something happens to an email. Check that the call really came from Tomail before trusting it:

```ts
import { TomailWebhookError } from "@tomail/sdk";

app.post(
  "/webhooks/tomail",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    try {
      const event = await tomail.webhooks.verify({
        payload: req.body,
        signature: req.header("tomail-signature"),
        secret: process.env.TOMAIL_WEBHOOK_SECRET!,
      });

      if (event.type === "email.bounced") {
        await markEmailInvalid(event.data.to);
      }

      res.sendStatus(200);
    } catch (error) {
      if (error instanceof TomailWebhookError) return res.sendStatus(400);
      throw error;
    }
  },
);
```

**Pass the raw body**, exactly as received. If your framework already parsed the JSON, re-stringifying it can change spacing and break the signature. In Express, use `express.raw()`. In Next.js route handlers, use `await request.text()`. In NestJS, enable `rawBody: true` and use `req.rawBody`.

`verify()` checks the HMAC-SHA256 signature and that the timestamp is less than 5 minutes old (change with `toleranceSeconds`). It returns the typed event, or throws `TomailWebhookError`.

Event types: `email.queued`, `email.sent`, `email.deferred`, `email.bounced`, `email.failed`, `email.suppressed`, `email.complained`, `email.unsubscribed`, and `webhook.test`.

Reply with any `2xx` within 10 seconds. Use `event.id` to skip duplicates; rarely, an event arrives twice.

## Types

Everything is exported: `SendEmailInput`, `SentEmail`, `Email`, `EmailStatus`, `EmailEvent`, `WebhookEvent`, `EmailWebhookEvent`, and more.

## Development

```bash
pnpm build
pnpm test
pnpm typecheck
```

The integration test runs only when these are set:

```bash
TOMAIL_TEST_API_KEY=tm_... \
TOMAIL_TEST_FROM="Test <test@your-verified-domain.com>" \
TOMAIL_TEST_WEBHOOK_SECRET=whsec_... \
pnpm vitest run test/integration.test.ts
```

It sends one email to Mailpit, waits for `SENT`, and, if a webhook secret is set, receives the webhooks on port 4556 (`TOMAIL_TEST_WEBHOOK_PORT`).
