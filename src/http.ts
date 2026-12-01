import { TomailError } from "./errors";
import { VERSION } from "./version";

export interface HttpClientOptions {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  maxRetries: number;
  fetch: typeof fetch;
}

export interface RequestOptions {
  body?: unknown;
  headers?: Record<string, string>;
}

const RETRY_BASE_MS = 500;
const MAX_RETRY_AFTER_MS = 10_000;

export class HttpClient {
  readonly #options: HttpClientOptions;

  constructor(options: HttpClientOptions) {
    this.#options = options;
  }

  async request<T>(
    method: "GET" | "POST",
    path: string,
    options: RequestOptions = {},
  ): Promise<T> {
    let attempt = 0;
    for (;;) {
      try {
        return await this.send<T>(method, path, options);
      } catch (error) {
        const waitMs = this.retryDelay(error, attempt);
        if (waitMs === null) throw error;
        attempt += 1;
        await sleep(waitMs);
      }
    }
  }

  private retryDelay(error: unknown, attempt: number): number | null {
    if (attempt >= this.#options.maxRetries) return null;
    if (!(error instanceof TomailError)) return null;

    const backoff = RETRY_BASE_MS * 2 ** attempt;
    if (error.type === "timeout" || error.type === "network") return backoff;
    if (error.status !== undefined && error.status >= 500) return backoff;
    if (error.status === 429) {
      const retryAfterMs = error.retryAfterMs;
      if (retryAfterMs === undefined || retryAfterMs > MAX_RETRY_AFTER_MS) {
        return null;
      }
      return Math.max(retryAfterMs, backoff);
    }
    return null;
  }

  private async send<T>(
    method: string,
    path: string,
    options: RequestOptions,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#options.timeoutMs);

    try {
      let response: Response;
      try {
        response = await this.#options.fetch(
          `${this.#options.baseUrl}${path}`,
          {
            method,
            headers: {
              authorization: `Bearer ${this.#options.apiKey}`,
              accept: "application/json",
              "user-agent": `tomail-sdk/${VERSION}`,
              ...(options.body === undefined
                ? {}
                : { "content-type": "application/json" }),
              ...options.headers,
            },
            body:
              options.body === undefined
                ? undefined
                : JSON.stringify(options.body),
            signal: controller.signal,
          },
        );
      } catch (cause) {
        throw this.connectionError(controller, cause);
      }

      let text: string;
      try {
        text = await response.text();
      } catch (cause) {
        throw this.connectionError(controller, cause);
      }
      const body = parseJson(text);

      if (!response.ok) {
        throw new TomailError(
          `${errorMessage(body, response)} (${response.status})`,
          {
            type: "api",
            status: response.status,
            body,
            retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
          },
        );
      }

      return body as T;
    } finally {
      clearTimeout(timer);
    }
  }

  private connectionError(controller: AbortController, cause: unknown) {
    if (controller.signal.aborted) {
      return new TomailError(
        `Request timed out after ${this.#options.timeoutMs} ms`,
        { type: "timeout", cause },
      );
    }
    const reason = cause instanceof Error ? cause.message : String(cause);
    return new TomailError(
      `Could not reach Tomail at ${this.#options.baseUrl}: ${reason}`,
      { type: "network", cause },
    );
  }
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, date - Date.now());
}

function parseJson(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function errorMessage(body: unknown, response: Response): string {
  if (body && typeof body === "object" && "message" in body) {
    const message = (body as { message: unknown }).message;
    if (Array.isArray(message)) return message.join("; ");
    if (typeof message === "string" && message) return message;
  }
  return response.statusText || "Request failed";
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
