
/** Never render a full bank account number in admin views (C-2): keep only the last 4 digits. */
export function maskAccountNumber(value: string | null | undefined): string {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? `•••• ${digits.slice(-4)}` : "Not provided";
}

/** Whole naira (display Money) → integer kobo for the refund API. */
export const nairaToKobo = (naira: number) => Math.round(naira * 100);
