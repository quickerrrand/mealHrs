import Link from "next/link";
import { redirect } from "next/navigation";
import { Notice } from "@/components/ui/notice";
import { submitVendorApplicationAction } from "@/features/vendor/catalog-actions";
import { VendorApplicationForm } from "@/features/vendor/onboarding/application-views";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

export const metadata = { title: "Sell on MealHrs" };

export default async function ApplyPage() {
  const user = await requireRole();
  const [mine, areas] = await Promise.all([repositories.vendor.getMyApplication(), repositories.delivery.getAreas()]);
  if (!mine.ok) throw new Error(mine.error.message);
  if (mine.data && mine.data.status !== "changes_requested") redirect("/apply/status");
  const blocked = user.role === "admin" || user.vendorId !== null;
  return (
    <>
      <header className="stack" style={{ gap: 6 }}>
        <p className="vendor-eyebrow">Sell on MealHrs</p>
        <h1>Apply to open your kitchen</h1>
        <p>The MealHrs team reviews every kitchen before it can sell.</p>
      </header>
      {blocked ? (
        <Notice tone="info">
          This account already has a kitchen or is an admin account. <Link href="/vendor">Go to the kitchen workspace</Link>.
        </Notice>
      ) : (
        <VendorApplicationForm areas={areas.ok ? areas.data : []} previous={mine.data} onSubmit={submitVendorApplicationAction} />
      )}
    </>
  );
}
