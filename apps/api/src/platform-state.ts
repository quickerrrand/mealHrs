import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import type { PlatformStatus } from "@mealhrs/contracts";
import { auditLogsTable, getDb, platformFlagsTable } from "./db/index";

// Persisted platform killswitch (C-6): one platform_flags row, read on every checkout.
const CHECKOUT_FROZEN = "checkout_frozen";

export async function getPlatformStatus(): Promise<PlatformStatus> {
  const rows: (typeof platformFlagsTable.$inferSelect)[] = await getDb()
    .select()
    .from(platformFlagsTable)
    .where(eq(platformFlagsTable.key, CHECKOUT_FROZEN))
    .limit(1);
  const row = rows[0];
  return {
    checkoutFrozen: row?.enabled ?? false,
    reason: row?.enabled ? (row.reason ?? null) : null,
    updatedAt: (row?.updatedAt ?? new Date(0)).toISOString(),
  };
}

/** Used by the checkout path. Keep this name and signature stable. */
export async function isCheckoutFrozen(): Promise<{ frozen: boolean; reason: string | null }> {
  const status = await getPlatformStatus();
  return { frozen: status.checkoutFrozen, reason: status.reason };
}

/** Flips the killswitch and writes the audit entry in one transaction. The actor comes from the session. */
export async function setCheckoutFrozen(
  enabled: boolean,
  reason: string,
  actor: { id: string; name: string },
): Promise<PlatformStatus> {
  const now = new Date();
  await getDb().transaction(async (tx: ReturnType<typeof getDb>) => {
    await tx
      .insert(platformFlagsTable)
      .values({ key: CHECKOUT_FROZEN, enabled, reason, updatedBy: actor.id, updatedAt: now })
      .onConflictDoUpdate({ target: platformFlagsTable.key, set: { enabled, reason, updatedBy: actor.id, updatedAt: now } });
    await tx.insert(auditLogsTable).values({
      id: crypto.randomUUID(),
      adminName: actor.name,
      actorUserId: actor.id,
      action: enabled ? "emergency_platform_freeze_activated" : "emergency_platform_freeze_lifted",
      target: `platform_checkout: ${reason}`,
      category: "security",
    });
  });
  return getPlatformStatus();
}
