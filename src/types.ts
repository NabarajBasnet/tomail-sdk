export type EmailType = "TRANSACTIONAL" | "MARKETING";

export type EmailStatus =
  | "QUEUED"
  | "SENDING"
  | "SENT"
  | "DEFERRED"
  | "BOUNCED"
  | "FAILED"
  | "SUPPRESSED";

export type EmailEventType =
  | "QUEUED"
  | "SENT"
  | "DEFERRED"
  | "BOUNCED"
  | "FAILED"
  | "SUPPRESSED"
  | "UNSUBSCRIBED"
  | "COMPLAINED";

interface SendEmailBase {
  from: string;
  to: string;
  subject: string;
  replyTo?: string;
  type?: EmailType;
}

export type SendEmailInput = SendEmailBase &
  ({ html: string; text?: string } | { text: string; html?: string });

export interface SendEmailOptions {
  idempotencyKey?: string;
}

export interface SentEmail {
  id: string;
  status: "QUEUED" | "SUPPRESSED";
  createdAt: string;
}

export interface EmailEvent {
  type: EmailEventType;
  smtpCode: number | null;
  smtpResponse: string | null;
  createdAt: string;
}

export interface Email {
  id: string;
  from: string;
  to: string;
  subject: string;
  type: EmailType;
  status: EmailStatus;
  attempts: number;
  lastError: string | null;
  idempotencyKey: string | null;
  sentAt: string | null;
  createdAt: string;
  events: EmailEvent[];
}

export type EmailWebhookEventType = `email.${Lowercase<EmailEventType>}`;

export interface EmailWebhookEvent {
  id: string;
  type: EmailWebhookEventType;
  createdAt: string;
  data: {
    emailId: string;
    from: string;
    to: string;
    subject: string;
    emailType: EmailType;
    smtpCode: number | null;
    smtpResponse: string | null;
  };
}

export interface TestWebhookEvent {
  id: string;
  type: "webhook.test";
  createdAt: string;
  data: { message: string };
}

export type WebhookEvent = EmailWebhookEvent | TestWebhookEvent;

export interface VerifyWebhookInput {
  payload: string | Uint8Array;
  signature: string | null | undefined;
  secret: string;
  toleranceSeconds?: number;
}
