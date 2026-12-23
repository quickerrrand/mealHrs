"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { CustomerContextProvider } from "./customer-context";
import type { ActiveArea } from "./customer-context";
import type { AreaId, VendorDashboardSnapshot } from "@mealhrs/domain";
import { MenuPreviewProvider } from "./menu-preview-context";
import { DeliveryPreviewProvider } from "./delivery-preview-context";
import { StorefrontPreviewProvider } from "./storefront-preview-context";
import { CustomerActivityProvider } from "./customer-activity-context";

export function Providers({
  children,
  initialAreaId,
  initialAreas,
  initialIsVendorCustomerView = false,
  live = false,
}: {
  children: ReactNode;
  initialAreaId: AreaId;
  initialAreas: readonly ActiveArea[];
  initialIsVendorCustomerView?: boolean;
  /** HTTP API mode: saves and follows persist through the API. */
  live?: boolean;
}) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
          mutations: { retry: 0 },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <CustomerContextProvider
        initialAreaId={initialAreaId}
        initialAreas={initialAreas}
        initialIsVendorCustomerView={initialIsVendorCustomerView}
      >
        <CustomerActivityProvider live={live}>
          {children}
        </CustomerActivityProvider>
      </CustomerContextProvider>
    </QueryClientProvider>
  );
}

/**
 * Vendor-workspace preview state (menu, delivery zones, storefront). Mount it only inside the
 * authenticated /vendor layout with that vendor's own dashboard; customer pages never see it (C-2).
 */
export function VendorPreviewProviders({ children, dashboard }: Readonly<{ children: ReactNode; dashboard: VendorDashboardSnapshot | null }>) {
  return (
    <StorefrontPreviewProvider dashboard={dashboard}>
      <DeliveryPreviewProvider dashboard={dashboard}>
        <MenuPreviewProvider dashboard={dashboard}>{children}</MenuPreviewProvider>
      </DeliveryPreviewProvider>
    </StorefrontPreviewProvider>
  );
}
