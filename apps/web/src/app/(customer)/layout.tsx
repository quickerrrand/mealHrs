import type { ReactNode } from "react";
import { CustomerShell } from "@/components/customer-shell";
import { repositories } from "@/lib/repositories";

export default async function CustomerLayout({ children }: Readonly<{ children: ReactNode }>) {
  const status = await repositories.commerce.getPlatformStatus();
  // An unreachable status endpoint must not block browsing; checkout re-checks the freeze server-side.
  const checkoutPause = status.ok && status.data.checkoutFrozen ? (status.data.reason ?? "") : null;
  return <CustomerShell checkoutPause={checkoutPause}>{children}</CustomerShell>;
}
