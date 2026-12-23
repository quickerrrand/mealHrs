import { env } from "../env";

const TERMII_SEND_URL = "https://api.ng.termii.com/api/sms/send";

/**
 * Sends one plain SMS. Returns false when no provider is configured or the provider refused it.
 * Uses global fetch so tests can stub it. Never log the message body (it holds the code).
 */
export async function sendSms(to: string, text: string): Promise<boolean> {
  if (env.SMS_PROVIDER !== "termii" || !env.TERMII_API_KEY) return false;
  try {
    const res = await fetch(TERMII_SEND_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_key: env.TERMII_API_KEY,
        to: to.replace(/^\+/, ""), // Termii wants 234XXXXXXXXXX
        from: env.TERMII_SENDER_ID,
        sms: text,
        type: "plain",
        channel: "generic",
      }),
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
