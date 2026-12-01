import { vi } from "vitest";

export interface FakeResponse {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
  error?: Error;
  hang?: boolean;
}

export function fakeFetch(...responses: FakeResponse[]) {
  const queue = [...responses];
  return vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const next = queue.shift();
    if (!next) throw new Error("fakeFetch: no more responses");
    if (next.error) throw next.error;
    if (next.hang) {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      });
    }
    return new Response(
      next.body === undefined ? null : JSON.stringify(next.body),
      {
        status: next.status ?? 200,
        headers: { "content-type": "application/json", ...next.headers },
      },
    );
  });
}

export function requestOf(fetch: ReturnType<typeof fakeFetch>, call = 0) {
  const [url, init] = fetch.mock.calls[call]!;
  const headers = init?.headers as Record<string, string>;
  return {
    url: String(url),
    method: init?.method,
    headers,
    body: init?.body ? JSON.parse(init.body as string) : undefined,
  };
}
