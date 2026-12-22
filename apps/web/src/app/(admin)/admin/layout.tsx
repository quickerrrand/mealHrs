import type { ReactNode } from "react";
import { AdminShell } from "@/components/admin-shell";
import { getAdminDashboard, getPlatformStatus } from "@/features/admin/admin-data";
import { AdminActivityProvider } from "@/lib/admin-activity-context";
import { requireRole } from "@/lib/session";

export default async function AdminLayout({ children }: Readonly<{ children: ReactNode }>) {
  const user = await requireRole("admin");
  const [dashboard, status] = await Promise.all([getAdminDashboard(), getPlatformStatus()]);
  return (
    // Seeded from the server snapshot (H-17); pages render their own error state when it failed.
    <AdminActivityProvider
      adminName={user.name}
      snapshot={dashboard.ok ? dashboard.data : null}
      platformStatus={status.ok ? status.data : null}
    >
      <AdminShell adminName={user.name}>{children}</AdminShell>
    </AdminActivityProvider>
  );
}
