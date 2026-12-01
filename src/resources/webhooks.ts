import { TomailWebhookError } from "../errors";
import type { VerifyWebhookInput, WebhookEvent } from "../types";

const DEFAULT_TOLERANCE_SECONDS = 300;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class Webhooks {
  async verify(input: VerifyWebhookInput): Promise<WebhookEvent> {
    const { payload, signature, secret } = input;
    const tolerance = input.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;

    if (!secret) throw new TomailWebhookError("Webhook secret is missing");
    if (!signature) {
      throw new TomailWebhookError("Tomail-Signature header is missing");
    }

    const { timestamp, signatures } = parseSignatureHeader(signature);
    const age = Math.abs(Math.floor(Date.now() / 1000) - timestamp);
    if (age > tolerance) {
      throw new TomailWebhookError(
        `Timestamp is ${age}s old, more than the allowed ${tolerance}s`,
      );
    }

    const body =
      typeof payload === "string" ? encoder.encode(payload) : payload;
    const signed = concat(encoder.encode(`${timestamp}.`), body);
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );

    for (const candidate of signatures) {
      if (await crypto.subtle.verify("HMAC", key, candidate, signed)) {
        return parseEvent(body);
      }
    }
    throw new TomailWebhookError(
      "Signature does not match. Check the secret, and pass the raw body before JSON parsing",
    );
  }
}

function parseSignatureHeader(header: string) {
  let timestamp = NaN;
  const signatures: Uint8Array<ArrayBuffer>[] = [];

  for (const part of header.split(",")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name === "t") timestamp = Number(value);
    if (name === "v1") {
      const bytes = hexToBytes(value);
      if (bytes) signatures.push(bytes);
    }
  }

  if (!Number.isInteger(timestamp) || timestamp <= 0) {
    throw new TomailWebhookError("Tomail-Signature has no valid timestamp");
  }
  if (signatures.length === 0) {
    throw new TomailWebhookError("Tomail-Signature has no v1 signature");
  }
  return { timestamp, signatures };
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function parseEvent(body: Uint8Array): WebhookEvent {
  try {
    return JSON.parse(decoder.decode(body)) as WebhookEvent;
  } catch {
    throw new TomailWebhookError("Webhook body is not valid JSON");
  }
}
