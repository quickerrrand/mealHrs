import { hideReviewAction } from "@/features/admin/actions";
import { loadAdminDashboard } from "@/features/admin/admin-data";
import { ReviewModerationSection } from "@/features/admin/operator/review-moderation";
import { ModerationView } from "@/features/admin/operations/admin-operations";
import { repositories } from "@/lib/repositories";

export default async function Page({ searchParams }: Readonly<{ searchParams: Promise<{ vendor?: string | string[] }> }>) {
  const [data, params] = await Promise.all([loadAdminDashboard(), searchParams]);
  const vendors = data.vendors.map(({ vendor }) => ({ id: vendor.id, name: vendor.name }));
  const selected = typeof params.vendor === "string" && vendors.some((vendor) => vendor.id === params.vendor) ? params.vendor : null;
  const reviews = selected ? await repositories.admin.listVendorReviews(selected) : null;
  if (reviews && !reviews.ok) throw new Error(reviews.error.message);
  return (
    <>
      <ModerationView items={data.moderation} />
      <ReviewModerationSection vendors={vendors} selectedVendorId={selected} reviews={reviews?.ok ? reviews.data : null} onHide={hideReviewAction} />
    </>
  );
}
