import { eq } from "drizzle-orm";
import type { OperatingHours } from "@mealhrs/contracts";
import { getDb, vendorOperatingHoursTable, vendorsTable } from "../db/index";
import { ApiFailure } from "./errors";
import type { Tx } from "./payments";

type Day = OperatingHours["days"][number];

// Africa/Lagos is UTC+1 all year (no daylight saving).
const LAGOS_OFFSET_MS = 60 * 60 * 1000;
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * Pure: is the kitchen open at `at` given its weekly hours (Lagos time)? No hours configured = no restriction
 * (open); once any day is configured, a missing day is closed. close <= open runs past midnight into the next day.
 */
export function isOpenAt(days: readonly Day[], at: Date): boolean {
  if (days.length === 0) return true;
  const local = new Date(at.getTime() + LAGOS_OFFSET_MS);
  const day = local.getUTCDay();
  const now = local.getUTCHours() * 60 + local.getUTCMinutes();
  const today = days.find((d) => d.day === day && !d.closed);
  if (today) {
    const [open, close] = [minutes(today.open), minutes(today.close)];
    if (open < close ? now >= open && now < close : now >= open) return true;
  }
  const yesterday = days.find((d) => d.day === (day + 6) % 7 && !d.closed);
  return Boolean(yesterday && minutes(yesterday.close) <= minutes(yesterday.open) && now < minutes(yesterday.close));
}

export async function getHours(vendorId: string, db: Tx = getDb()): Promise<OperatingHours> {
  const [rows, vendors]: [(typeof vendorOperatingHoursTable.$inferSelect)[], { note: string | null }[]] = await Promise.all([
    db.select().from(vendorOperatingHoursTable).where(eq(vendorOperatingHoursTable.vendorId, vendorId)).orderBy(vendorOperatingHoursTable.day),
    db.select({ note: vendorsTable.specialClosureNote }).from(vendorsTable).where(eq(vendorsTable.id, vendorId)).limit(1),
  ]);
  return {
    days: rows.map((r) => ({ day: r.day, open: r.openTime, close: r.closeTime, closed: r.closed })),
    specialClosureNote: vendors[0]?.note ?? null,
  };
}

/** Replaces the kitchen's weekly hours. */
export async function setHours(vendorId: string, hours: OperatingHours): Promise<OperatingHours> {
  await getDb().transaction(async (tx: Tx) => {
    const found: unknown[] = await tx
      .update(vendorsTable)
      .set({ specialClosureNote: hours.specialClosureNote })
      .where(eq(vendorsTable.id, vendorId))
      .returning({ id: vendorsTable.id });
    if (found.length === 0) throw new ApiFailure("not_found", "Kitchen not found.");
    await tx.delete(vendorOperatingHoursTable).where(eq(vendorOperatingHoursTable.vendorId, vendorId));
    if (hours.days.length > 0) {
      await tx.insert(vendorOperatingHoursTable).values(
        hours.days.map((d) => ({ vendorId, day: d.day, openTime: d.open, closeTime: d.close, closed: d.closed })),
      );
    }
  });
  return getHours(vendorId);
}

/** For the quote (immediate orders): is this kitchen within its operating hours at `at`? */
export async function isOpenNow(vendorId: string, at: Date = new Date()): Promise<boolean> {
  return isOpenAt((await getHours(vendorId)).days, at);
}
