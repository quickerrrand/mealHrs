import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { and, eq, isNotNull } from "drizzle-orm";
import { getDb, vendorsTable } from "../db/index";
import { env } from "../env";

/*
 * Field encryption at rest (LEG-07): AES-256-GCM with DATA_ENCRYPTION_KEY.
 * Format: "v1.<iv b64>.<tag b64>.<ciphertext b64>". `context` is bound as AAD, so a ciphertext copied to
 * another row or field fails to decrypt.
 * shortcut: one key version (v1); add a key id + re-encrypt job when the key is first rotated.
 */

function key(): Buffer {
  if (!env.DATA_ENCRYPTION_KEY) throw new Error("DATA_ENCRYPTION_KEY is not configured.");
  return Buffer.from(env.DATA_ENCRYPTION_KEY, "base64");
}

export function encryptField(plaintext: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), body.toString("base64")].join(".");
}

/** Throws when the value was tampered with, encrypted under another key, or for another context. */
export function decryptField(value: string, context: string): string {
  const [version, iv, tag, body] = value.split(".");
  if (version !== "v1" || !iv || !tag || body === undefined) throw new Error("Unsupported ciphertext format.");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64")), decipher.final()]).toString("utf8");
}

export const accountNumberContext = (vendorId: string) => `vendors:${vendorId}:account_number`;

/** Ciphertext + last4 columns for a vendor's bank account number. */
export const encryptAccountNumber = (vendorId: string, accountNumber: string) => ({
  accountNumberCiphertext: encryptField(accountNumber, accountNumberContext(vendorId)),
  accountNumberLast4: /^\d{4,}$/.test(accountNumber) ? accountNumber.slice(-4) : null,
  accountNumber: null,
});

/**
 * One-off, idempotent step after 0021: encrypts any legacy plaintext vendors.account_number and clears it.
 * Run by runMigrations() after the SQL files (and therefore by the seed). Returns how many rows it changed.
 */
export async function encryptLegacyBankDetails(): Promise<number> {
  const db = getDb();
  const rows: { id: string; accountNumber: string | null }[] = await db
    .select({ id: vendorsTable.id, accountNumber: vendorsTable.accountNumber })
    .from(vendorsTable)
    .where(isNotNull(vendorsTable.accountNumber));
  let changed = 0;
  for (const row of rows) {
    if (!row.accountNumber) continue;
    // Conditional on the plaintext we read, so a concurrent runner cannot double-apply.
    const updated: unknown[] = await db
      .update(vendorsTable)
      .set(encryptAccountNumber(row.id, row.accountNumber))
      .where(and(eq(vendorsTable.id, row.id), eq(vendorsTable.accountNumber, row.accountNumber)))
      .returning({ id: vendorsTable.id });
    changed += updated.length;
  }
  return changed;
}
