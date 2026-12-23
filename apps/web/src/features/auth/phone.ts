/** Normalises a Nigerian mobile number typed as 0803…, 803…, 234803… or +234803… to E.164 (+234XXXXXXXXXX). */
export function normalizeNigerianPhone(input: string): string | null {
  const digits = input.replace(/[\s()-]/g, "");
  const match = /^(?:\+?234|0)?([789][01]\d{8})$/.exec(digits);
  return match ? `+234${match[1]}` : null;
}

/** Only same-site relative paths are allowed as post-sign-in destinations (no open redirect). */
export function safeNextPath(next: string | null | undefined, fallback = "/profile"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
