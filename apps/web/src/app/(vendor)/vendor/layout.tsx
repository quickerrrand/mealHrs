import type { ReactNode } from "react";
import { VendorShell } from "@/components/vendor-shell";
import { VendorWorkspaceProvider } from "@/features/vendor/vendor-workspace-context";
import { repositories } from "@/lib/repositories";
import { getServerSessionUser } from "@/lib/server-session";
import { redirect } from "next/navigation";

export default async function VendorLayout({ children }: Readonly<{ children: ReactNode }>) {
  if (process.env.USE_HTTP_API === "true" || process.env.NEXT_PUBLIC_USE_HTTP_API === "true") {
    const user = await getServerSessionUser();
    if (!user) redirect("/auth");
    if (user.role !== "vendor") redirect("/profile");
  }
  const result = await repositories.vendor.getDashboard();
  const initial =
    result.ok && result.data?.storefront
      ? {
          displayName: result.data.storefront.displayName,
          slug: result.data.storefront.slug,
          publicArea: result.data.storefront.publicArea,
          acceptsOrders: result.data.storefront.acceptsOrders,
          pauseImmediate: result.data.operatingSchedule?.pauseImmediate ?? false,
          pausePreorders: result.data.operatingSchedule?.pausePreorders ?? false,
          unreadNotifications: (result.data.notifications ?? []).filter((item) => item.unread).length,
        }
      : undefined;

  return (
    <VendorWorkspaceProvider {...(initial ? { initial } : {})}>
      <VendorShell>{children}</VendorShell>
    </VendorWorkspaceProvider>
  );
}
