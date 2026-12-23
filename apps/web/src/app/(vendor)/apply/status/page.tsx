import { VendorApplicationStatus } from "@/features/vendor/onboarding/application-views";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

export const metadata = { title: "Kitchen application" };

export default async function ApplicationStatusPage() {
  await requireRole();
  const mine = await repositories.vendor.getMyApplication();
  if (!mine.ok) throw new Error(mine.error.message);
  return (
    <>
      <header className="stack" style={{ gap: 6 }}>
        <p className="vendor-eyebrow">Sell on MealHrs</p>
        <h1>Your kitchen application</h1>
      </header>
      <VendorApplicationStatus application={mine.data} />
    </>
  );
}
