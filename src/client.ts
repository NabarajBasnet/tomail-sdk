import { HttpClient } from "./http";
import { Emails } from "./resources/emails";
import { Webhooks } from "./resources/webhooks";

export interface TomailOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
  fetch?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 2;

export class Tomail {
  readonly baseUrl: string;
  readonly emails: Emails;
  readonly webhooks: Webhooks;

  constructor(options: TomailOptions = {}) {
    const apiKey = options.apiKey ?? env("TOMAIL_API_KEY");
    const baseUrl = options.baseUrl ?? env("TOMAIL_API_URL");

    if (!apiKey) {
      throw new Error(
        "Tomail: apiKey is required. Pass it or set TOMAIL_API_KEY",
      );
    }
    if (!baseUrl) {
      throw new Error(
        "Tomail: baseUrl is required. Pass it or set TOMAIL_API_URL",
      );
    }

    this.baseUrl = baseUrl.replace(/\/+$/, "").replace(/\/api\/v1$/, "");

    const http = new HttpClient({
      apiKey,
      baseUrl: `${this.baseUrl}/api/v1`,
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      maxRetries: options.maxRetries ?? DEFAULT_MAX_RETRIES,
      fetch: options.fetch ?? globalThis.fetch.bind(globalThis),
    });

    this.emails = new Emails(http);
    this.webhooks = new Webhooks();
  }
}

function env(name: string): string | undefined {
  const value = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env?.[name];
  return value || undefined;
}
