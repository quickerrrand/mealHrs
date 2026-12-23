import type { ReactNode } from "react";
import { VendorShell } from "@/components/vendor-shell";
import { getPlatformStatus, getVendorDashboard } from "@/features/vendor/vendor-data";
import { VendorWorkspaceProvider } from "@/features/vendor/vendor-workspace-context";
import { VendorPreviewProviders } from "@/lib/providers";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

// Every /vendor route, onboarding included, needs the vendor role: onboarding renders the vendor's own
// dashboard and there is no self-serve vendor sign-up API yet (vendor role comes from users.vendor_id).
export default async function VendorLayout({ children }: Readonly<{ children: ReactNode }>) {
  await requireRole("vendor");
  const [result, status, notifications] = await Promise.all([getVendorDashboard(), getPlatformStatus(), repositories.vendor.getNotifications()]);
  const dashboard = result.ok ? result.data : null;
  const initial = dashboard
    ? {
        displayName: dashboard.storefront.displayName,
        slug: dashboard.storefront.slug,
        publicArea: dashboard.storefront.publicArea,
        acceptsOrders: dashboard.storefront.acceptsOrders,
        pauseImmediate: dashboard.operatingSchedule.pauseImmediate,
        pausePreorders: dashboard.operatingSchedule.pausePreorders,
        unreadNotifications: notifications.ok ? notifications.data.filter((item) => item.readAt === null).length : 0,
      }
    : undefined;

  return (
    <VendorWorkspaceProvider {...(initial ? { initial } : {})}>
      <VendorPreviewProviders dashboard={dashboard}>
        <VendorShell platformStatus={status.ok ? status.data : null}>{children}</VendorShell>
      </VendorPreviewProviders>
    </VendorWorkspaceProvider>
  );
}
