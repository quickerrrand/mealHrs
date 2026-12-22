import { formatMoney, type Money } from "@mealhrs/domain";

export const NOT_AVAILABLE = "Not available yet";

/** Never render a full bank account number in admin views (C-2): keep only the last 4 digits. */
export function maskAccountNumber(value: string | null | undefined): string {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? `•••• ${digits.slice(-4)}` : "Not provided";
}

/** The API returns null for finance/analytics figures it cannot compute yet (M-5). */
export function formatMoneyOrNA(value: Money | null | undefined): string {
  return value ? formatMoney(value) : NOT_AVAILABLE;
}

export function formatCountOrNA(value: number | null | undefined, suffix = ""): string {
  return typeof value === "number" && Number.isFinite(value) ? `${value}${suffix}` : NOT_AVAILABLE;
}

/** Whole naira (display Money) → integer kobo for the refund API. */
export const nairaToKobo = (naira: number) => Math.round(naira * 100);
