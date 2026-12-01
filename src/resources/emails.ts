import type { HttpClient } from "../http";
import type {
  Email,
  SendEmailInput,
  SendEmailOptions,
  SentEmail,
} from "../types";

export class Emails {
  readonly #http: HttpClient;

  constructor(http: HttpClient) {
    this.#http = http;
  }

  send(input: SendEmailInput, options: SendEmailOptions = {}) {
    const idempotencyKey = options.idempotencyKey ?? crypto.randomUUID();
    return this.#http.request<SentEmail>("POST", "/emails", {
      body: input,
      headers: { "idempotency-key": idempotencyKey },
    });
  }

  get(id: string) {
    return this.#http.request<Email>(
      "GET",
      `/emails/${encodeURIComponent(id)}`,
    );
  }
}
