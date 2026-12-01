export type TomailErrorType = "api" | "timeout" | "network";

export class TomailError extends Error {
  readonly type: TomailErrorType;
  readonly status: number | undefined;
  readonly body: unknown;
  readonly retryAfterMs: number | undefined;

  constructor(
    message: string,
    options: {
      type: TomailErrorType;
      status?: number;
      body?: unknown;
      retryAfterMs?: number;
      cause?: unknown;
    },
  ) {
    super(message, { cause: options.cause });
    this.name = "TomailError";
    this.type = options.type;
    this.status = options.status;
    this.body = options.body;
    this.retryAfterMs = options.retryAfterMs;
  }
}

export class TomailWebhookError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TomailWebhookError";
  }
}
