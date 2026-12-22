import "server-only";

import { cache } from "react";
import { repositories } from "@/lib/repositories";

// React cache(): the layout and the page share one dashboard fetch per request (M-10).
export const getAdminDashboard = cache(() => repositories.admin.getDashboard());
export const getPlatformStatus = cache(() => repositories.commerce.getPlatformStatus());

/** The admin dashboard or a thrown error, so the (admin) error.tsx shows a retry. */
export async function loadAdminDashboard() {
  const result = await getAdminDashboard();
  if (!result.ok) throw new Error(result.error.message);
  return result.data;
}
