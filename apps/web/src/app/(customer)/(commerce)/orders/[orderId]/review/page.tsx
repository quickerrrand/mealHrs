import { asOrderId } from "@mealhrs/domain";
import { notFound } from "next/navigation";
import { ReviewView } from "@/features/reviews/review-view";
import { repositories, usesHttpApi } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

export default async function ReviewPage({ params }: { params: Promise<{ orderId: string }> }) {
  await requireRole("customer", "vendor", "admin");
  const { orderId } = await params;
  const result = await repositories.commerce.getOrder(asOrderId(orderId));
  if (!result.ok) {
    if (result.error.code === "not_found") notFound();
    throw new Error(result.error.message);
  }
  if (result.data.paymentStatus !== "paid" || result.data.fulfillmentStatus !== "delivered") notFound();
  return <ReviewView order={result.data} previewMode={!usesHttpApi} />;
}
