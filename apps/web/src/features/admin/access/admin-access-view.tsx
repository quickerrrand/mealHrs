"use client";

import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Status } from "@/components/ui/status";
import { useAdminActivity } from "@/lib/admin-activity-context";

/** Shows who is signed in (from the server session). No persona switching, MFA or IP claims (ADM-02). */
export function AdminAccessView() {
  const { adminName } = useAdminActivity();

  return (
    <div className="admin-access">
      <Link href="/admin" className="admin-access-brand">
        MealHrs <span>control room</span>
      </Link>

      <section className="admin-access-card">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
          <p className="admin-eyebrow">Admin access</p>
          <Status tone="neutral">Signed in</Status>
        </div>

        <h1>Welcome, {adminName.split(" ")[0]}</h1>
        <p>
          You are signed in as <strong>{adminName}</strong> with the admin role. Your access was checked on the server
          for this visit.
        </p>

        <Notice tone="warning" style={{ margin: "16px 0 20px" }}>
          Multi-factor authentication is not available yet. Sign out on shared devices.
        </Notice>

        <Button asChild block>
          <Link href="/admin">
            <ShieldCheck aria-hidden="true" />
            Enter control room
          </Link>
        </Button>
      </section>
    </div>
  );
}
