import "server-only";

import { cache } from "react";
import { repositories } from "@/lib/repositories";

// React cache(): the layout and the page share one dashboard fetch per request (M-10).
export const getVendorDashboard = cache(() => repositories.vendor.getDashboard());
export const getPlatformStatus = cache(() => repositories.commerce.getPlatformStatus());

/** The vendor dashboard or a thrown error, so the (vendor) error.tsx shows a retry instead of a 404. */
export async function loadVendorDashboard() {
  const result = await getVendorDashboard();
  if (!result.ok) throw new Error(result.error.message);
  return result.data;
}
