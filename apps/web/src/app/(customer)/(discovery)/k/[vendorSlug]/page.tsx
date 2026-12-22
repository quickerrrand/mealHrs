import { notFound } from "next/navigation";
import { VendorStorefrontProfile } from "@/features/discovery/vendor-storefront-profile";
import { areaName } from "@/features/location/area-copy";
import { getActiveAreaId } from "@/lib/active-area";
import { repositories } from "@/lib/repositories";

export default async function VendorPage({ params }: Readonly<{ params: Promise<{ vendorSlug: string }> }>) {
  const [{ vendorSlug }, activeAreaId] = await Promise.all([params, getActiveAreaId()]);
  const vendorResult = await repositories.catalog.getVendorBySlug(vendorSlug);
  if (!vendorResult.ok) {
    if (vendorResult.error.code === "not_found") notFound();
    throw new Error(vendorResult.error.message);
  }
  const vendor = vendorResult.data;
  const [menuResult, dropsResult, eligibility, reviewsResult] = await Promise.all([
    repositories.catalog.getVendorMenu(vendor.id),
    repositories.catalog.getVendorMealDrops(vendor.id),
    repositories.delivery.checkEligibility({ vendorId: vendor.id, areaId: activeAreaId }),
    repositories.customer.getVendorReviews(vendor.id),
  ]);
  if (!eligibility.ok) throw new Error(eligibility.error.message);
  if (!menuResult.ok) throw new Error(menuResult.error.message);
  if (!dropsResult.ok) throw new Error(dropsResult.error.message);
  const location = areaName(activeAreaId);
  const now = new Date().toISOString();

  return (
    <VendorStorefrontProfile
      vendor={vendor}
      eligibility={eligibility.data}
      initialMenu={menuResult.data.map(({ dish, offer }) => ({ dish, offer, vendor }))}
      initialDrops={dropsResult.data}
      now={now}
      location={location}
      // A failed reviews read shows a notice in the Reviews tab instead of failing the storefront.
      reviews={reviewsResult.ok ? reviewsResult.data : null}
    />
  );
}
