"use client";

import { ChevronDown, ExternalLink } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Logo } from "@/components/ui/logo";
import { AdminNavigation } from "./admin-navigation";
import { useAdminActivity } from "@/lib/admin-activity-context";

export function AdminShell({ adminName = "Admin", children }: Readonly<{ adminName?: string; children: ReactNode }>) {
  const pathname = usePathname();
  const { emergencyKillSwitchEnabled, maintenanceBannerEnabled } = useAdminActivity();

  if (pathname === "/admin/access") return <main id="main-content" className="admin-access-main">{children}</main>;

  const initials = adminName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "A";

  return (
    <div className="admin-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <aside className="admin-sidebar">
        <Logo />
        <p className="admin-sidebar-label">Platform workspace</p>
        <AdminNavigation />
        <div className="admin-sidebar-footer">
          <Link href="/discover" target="_blank">
            <ExternalLink aria-hidden="true" />
            Customer view
          </Link>
          <Link href="/admin/access">
            <span className="admin-avatar" aria-hidden="true">{initials}</span>
            <span>
              {adminName}
              <small>Signed-in admin</small>
            </span>
            <ChevronDown aria-hidden="true" />
          </Link>
        </div>
      </aside>
      <div className="admin-main">
        <header className="admin-header">
          <div>
            <p className="admin-header-kicker">MealHrs control room</p>
            {emergencyKillSwitchEnabled ? (
              <span className="admin-header-status" style={{ color: "#b91c1c", fontWeight: 600 }}>
                <i style={{ background: "#b91c1c" }} aria-hidden="true" />
                Checkout paused
              </span>
            ) : maintenanceBannerEnabled ? (
              <span className="admin-header-status" style={{ color: "var(--color-green-700)", fontWeight: 600 }}>
                <i style={{ background: "var(--color-green-700)" }} aria-hidden="true" />
                Maintenance banner (preview, this tab only)
              </span>
            ) : (
              <span className="admin-header-status">
                <i aria-hidden="true" />
                Control Room Live
              </span>
            )}
          </div>
          <div className="admin-header-actions">
            <Link className="button button--secondary button--sm" href="/admin/audit">
              Audit log
            </Link>
          </div>
        </header>
        <main id="main-content" className="admin-content">
          {children}
        </main>
      </div>
      <AdminNavigation compact />
    </div>
  );
}
