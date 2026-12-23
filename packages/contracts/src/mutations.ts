export type PaystackWebhookPayload = Readonly<{
  event: "charge.success" | "transfer.success" | "transfer.failed" | (string & {});
  data: Readonly<{
    id?: number;
    reference: string;
    amount: number; // In kobo
    currency?: string;
    status: string;
    channel?: string;
    paid_at?: string;
    customer?: {
      email?: string;
      customer_code?: string;
    };
    metadata?: Record<string, unknown>;
  }>;
}>;
